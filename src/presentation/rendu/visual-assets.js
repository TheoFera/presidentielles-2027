// Presentation-only image cache. Missing images always leave the existing renderer usable.

// Une image en échec peut être redemandée après ce délai, doublé à chaque nouvel échec : une coupure de réseau
// ne prive plus d'une image jusqu'à la fin de la partie, sans relancer une requête à chaque image dessinée.
const RETRY_FIRST_MS = 2000, RETRY_MAX_MS = 30000;

export class VisualAssets {
  // loadImage remplace les images ordinaires ; prepareImage peut rendre les repères d'une planche libérée.
  constructor(manifest = {}, { createImage = () => new Image(), limit = 64, concurrency = 8, prepareImage = null, loadImage = null, now = () => performance.now() } = {}) {
    this.manifest = manifest;
    this.createImage = createImage;
    this.loadImage = loadImage;
    this.limit = limit;
    this.cache = new Map();
    // Échecs : identifiant → { retryAt, delay }.
    this.failures = new Map();
    this.now = now;
    this.protectedIds = new Set();
    // Images du combat en cours (débat, boss final), en plus de celles gardées pour la campagne.
    this.combatIds = new Set();
    this.concurrency = Math.max(1, concurrency);
    this.prepareImage = prepareImage;
    this.queue = [];
    // Images chargées en avance (pendant l'avertissement) : elles passent après les demandes du jeu.
    this.backgroundQueue = [];
    this.backgroundPaused = false;
    this.deferred = new Set();
    this.active = 0;
  }

  get(id) {
    const entry = this.cache.get(id);
    if (!entry?.ready) return null;
    this.cache.delete(id);
    this.cache.set(id, entry);
    return entry.image;
  }

  preload(ids) {
    return Promise.all([...new Set(ids)].map(id => this.load(id)));
  }

  async loadRequired(ids, onProgress = () => {}) {
    const required = [...new Set(ids)];
    // Only an explicit loading-screen attempt retries failures. Draw calls keep
    // their fallback and only retry after a delay, avoiding a network loop during gameplay.
    for (const id of required) this.failures.delete(id);
    let completed = 0;
    await Promise.all(required.map(async id => {
      const image = await this.load(id);
      if (!image) throw new Error('Certaines images n’ont pas pu être chargées. Réessayez.');
      onProgress(++completed / required.length);
    }));
  }

  load(id) {
    if (this.cache.has(id)) {
      // Une image attendue en arrière-plan devient prioritaire dès que le jeu la demande.
      const waiting = this.backgroundQueue.findIndex(task => task.id === id);
      if (waiting >= 0) { this.queue.push(...this.backgroundQueue.splice(waiting, 1)); this.pump(); }
      return this.cache.get(id).promise;
    }
    const task = this.task(id);
    if (!task) return Promise.resolve(null);
    this.queue.push(task);
    this.pump();
    return task.entry.promise;
  }

  /** Charge des images en avance, sans ralentir celles que le jeu demande, et les garde en mémoire. */
  warmUp(ids) {
    for (const id of new Set(ids)) {
      if (!this.manifest[id] || this.blocked(id)) continue;
      this.protectedIds.add(id);
      if (!this.cache.has(id)) this.backgroundQueue.push(this.task(id));
    }
    this.pump();
  }

  /** En échec, et pas encore l'heure de réessayer. */
  blocked(id) {
    const failure = this.failures.get(id);
    return !!failure && this.now() < failure.retryAt;
  }

  task(id) {
    const source = this.manifest[id];
    if (!source || this.blocked(id)) return null;
    const entry = { image: null, ready: false, promise: null, resolve: null };
    entry.promise = new Promise(resolve => { entry.resolve = resolve; });
    this.cache.set(id, entry);
    return { id, source, entry };
  }

  /** Met en attente les images préparées en avance (ex. celles de la campagne pendant le boss final) : leur
   * décodage et leur découpe occupent le fil principal et feraient saccader une scène animée.
   * Utile surtout pour l’essai direct `?boss`, lancé pendant le préchargement de la campagne. */
  setBackgroundPaused(paused) {
    this.backgroundPaused = !!paused;
    // Les demandes déjà en file (préchargement de la campagne) attendent aussi ; les nouvelles passent.
    if (paused) { this.held = [...(this.held || []), ...this.queue]; this.queue = []; return; }
    this.queue = [...(this.held || []), ...this.queue]; this.held = [];
    this.pump();
  }

  pump() {
    // L'arrière-plan n'occupe que la moitié des téléchargements simultanés.
    const backgroundSlots = Math.max(1, Math.floor(this.concurrency / 2));
    while (this.active < this.concurrency && (this.queue.length || this.backgroundQueue.length && !this.backgroundPaused && this.active < backgroundSlots)) {
      const { id, source, entry } = this.queue.length ? this.queue.shift() : this.backgroundQueue.shift();
      this.active++;
      let finished = false;
      const finish = failed => {
        if (finished) return;
        finished = true;
        if (failed) {
          const delay = Math.min(RETRY_MAX_MS, (this.failures.get(id)?.delay || RETRY_FIRST_MS / 2) * 2);
          this.failures.set(id, { delay, retryAt: this.now() + delay });
          this.cache.delete(id);
          console.warn(`Visuel indisponible : ${id}. Nouvel essai plus tard.`);
        } else { entry.ready = true; this.failures.delete(id); }
        entry.resolve(failed ? null : entry.image);
        this.active--;
        this.trim();
        this.pump();
      };
      if (this.loadImage) {
        this.loadImage(id, source.file).then(async image => {
          entry.image = image;
          if (this.prepareImage) {
            try { entry.image = await this.prepareImage(id, image) || image; }
            catch { /* Drawing still has its original lazy preparation path. */ }
          }
          finish(false);
        }, () => finish(true));
        continue;
      }
      try {
        const image = entry.image = this.createImage();
        image.decoding = 'async';
        image.onload = async () => {
          // Decode before the first draw, outside the animation frame. Some
          // browsers reject decode() for an otherwise usable loaded image.
          try { await image.decode?.(); } catch { /* Keep the loaded image. */ }
          if (this.prepareImage) {
            try { entry.image = await this.prepareImage(id, image) || image; }
            catch { /* Drawing still has its original lazy preparation path. */ }
          }
          finish(false);
        };
        image.onerror = () => finish(true);
        image.src = source.file;
      } catch { finish(true); }
    }
  }

  keep(ids) {
    const next = new Set(ids);
    // Images gardées jusqu'ici qui ne serviront plus dans cette partie (costumes des styles écartés, candidats
    // absents) : libérées tout de suite, au lieu de rester dans la réserve des images demandées au dessin.
    for (const id of this.protectedIds) if (!next.has(id) && !this.combatIds.has(id) && this.cache.get(id)?.ready) this.cache.delete(id);
    this.protectedIds = next;
    this.trim();
    return this.preload(ids.filter(id => !this.deferred.has(id)));
  }

  /**
   * Images d'un débat ou du boss final : gardées pendant tout le combat, même si elles dépassent la petite réserve
   * à côté des images de la campagne. Sinon des poses sont jetées puis rechargées en plein combat.
   * holdCombat([]) les rend à la réserve ordinaire.
   */
  holdCombat(ids) {
    this.combatIds = new Set([...ids].filter(id => this.manifest[id]));
    this.trim();
  }

  /**
   * Images gardées en mémoire mais qui passent après toutes les autres (tuiles éloignées pendant le chargement
   * d'une campagne) : keep() ne les rend plus prioritaires. defer([]) lève ce report ; load() les demande alors.
   */
  defer(ids) {
    this.deferred = new Set(ids);
    const later = this.backgroundQueue.filter(task => this.deferred.has(task.id));
    this.backgroundQueue = [...this.backgroundQueue.filter(task => !this.deferred.has(task.id)), ...later];
  }

  trim() {
    // Protected artwork may exceed the nominal limit. Keep a small bounded
    // working set alongside it so on-demand images are not immediately evicted.
    const pinned = id => this.protectedIds.has(id) || this.combatIds.has(id);
    let kept = this.protectedIds.size;
    for (const id of this.combatIds) if (!this.protectedIds.has(id)) kept++;
    const capacity = Math.max(this.limit, kept + Math.min(16, Math.floor(this.limit / 4)));
    let loaded = 0;
    for (const entry of this.cache.values()) if (entry.ready) loaded++;
    for (const [id, entry] of this.cache) {
      if (loaded <= capacity) break;
      if (entry.ready && !pinned(id)) { this.cache.delete(id); loaded--; }
    }
  }

  status() {
    return { loaded: [...this.cache.values()].filter(e => e.ready).length,
      pending: [...this.cache.values()].filter(e => !e.ready).length,
      failed: [...this.failures.keys()] };
  }
}

export function neighboringSubzones(subzones, index) {
  if (!subzones.length) return [];
  const count = subzones.length;
  return [...new Set([-1, 0, 1].map(offset => subzones[((index + offset) % count + count) % count]))];
}
