import { CANDIDATES, homeContent, playersContent, resumeChoiceContent, candidatesContent, tutorialContent, loadingHints } from './arcade-content.js';
import { enterLandscape, syncOrientation, toggleFullscreen } from '../interface/landscape.js';
import { profileButton, profileContent, cleanNickname, collectionCardContent } from './player-profile.js';
import { hydrateMedallions, playerCard, rememberTitle } from './player-card.js';
import { isBetatestProfile } from '../../simulation/campaign-styles.js';
import { DEBATE_FORMATS } from '../../simulation/debate-mode.js';
import { fighterCardContent, hydrateSelectionPortraits } from '../debat/debate-selection.js';
import { showDebateSetup, defaultDebateSetup, emptyDebateSetup } from '../debat/debate-menu.js';
import { APP_BUILD } from '../../app-build.js';
import { GAME_VERSION } from '../../version.js';
const SOUND_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path class="wave" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/></svg>';
const SOUND_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path class="wave" d="M16.5 9.5l5 5m0-5l-5 5"/></svg>';
export { CANDIDATES } from './arcade-content.js';
// L'application Android est déjà en plein écran et en paysage.
// Jeu ouvert depuis l'icône de l'écran d'accueil : déjà sans barres, le bouton plein écran est inutile.
const installed = () => window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
const mobileLandscape =() => { if (!APP_BUILD && window.matchMedia('(any-pointer: coarse)').matches) void enterLandscape(); };

/**
 * Agrandissement des menus sur grand écran. Les menus sont dessinés pour un téléphone en paysage
 * (environ 850 × 400) ; sur ordinateur, ils seraient minuscules au milieu de l'écran.
 * 1 sur téléphone et tablette, puis grandit avec la fenêtre (1,3 sur 1366 × 768, 1,8 sur 1920 × 1080), au plus 2,2.
 */
export const menuZoom = (width, height) => Math.round(Math.min(2.2, Math.max(1, Math.min(width / 1060, height / 600))) * 100) / 100;

const ILLUSTRATED_SCREENS = new Set(['home', 'players', 'candidates', 'loading', 'profile', 'debate', 'debate-lobby', 'debate-loading']);

export class StartMenu {
  /** `saved()` : résumé de la campagne sauvegardée, ou `null` (voir menus/saved-campaign.js). */
  constructor({ prepare, play, multiplayer, combat, audio = null, account = null, ads = null, debate = null, arrivalSeconds = 0, saved = () => null }) {
    Object.assign(this, { prepare, play, multiplayer, combat, audio, account, ads, debateMode: debate, arrivalSeconds, saved, selected: null, generation: 0 });
    this.element = document.getElementById('start-menu');
    this.game = document.getElementById('game');
    const resize = () => {
      const height = window.visualViewport?.height || window.innerHeight;
      document.documentElement.style.setProperty('--menu-height', `${height}px`);
      document.documentElement.style.setProperty('--menu-zoom', String(menuZoom(window.innerWidth, height)));
      const field = document.activeElement?.tagName === 'INPUT' && !document.activeElement.readOnly ? document.activeElement : null;
      const typing = !!field && height < window.innerHeight * .78;
      // Le bloc qui contient le champ reste affiché : masqué, il perdrait le focus et refermerait le clavier.
      const block = typing ? field.closest('.menu-shell > *') : null;
      this.element.querySelectorAll('.keyboard-field').forEach(element => element !== block && element.classList.remove('keyboard-field'));
      block?.classList.add('keyboard-field');
      document.body.classList.toggle('menu-keyboard', typing);
    };
    window.visualViewport?.addEventListener('resize', resize); window.addEventListener('resize', resize);
    this.element.addEventListener('focusin', resize); this.element.addEventListener('focusout', () => setTimeout(resize, 0)); resize();
    this.element.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.screen !== 'home') { event.preventDefault(); this.back(); }
      event.stopPropagation();
    });
    this.home();
  }
  // Pendant son effacement, le menu ne compte plus : la partie tourne déjà derrière lui.
  get active() { return !this.element.hidden && !this.fading; }
  page(screen, title, content, back = () => this.home()) {
    this.cleanup?.(); this.cleanup = null;
    this.stopFading();
    this.back = back;
    this.screen = screen; this.generation++; this.element.dataset.screen = screen;
    // Écrans sans illustration (multijoueur, compte) : feuilles de papier sur une rue floutée, voir panneaux.css.
    this.element.toggleAttribute('data-papier', !ILLUSTRATED_SCREENS.has(screen));
    this.element.hidden = false; this.game.inert = true;
    const left = screen !== 'home' ? '<button id="menu-back" aria-label="Retour" title="Retour"></button>' : this.account ? profileButton(this.account.get()) : '<span></span>';
    const sound = this.audio ? '<button id="menu-sound" aria-pressed="false"></button>' : '';
    this.element.innerHTML = `<div class="menu-shell"><header class="menu-header">${left}<span class="menu-tools">${sound}${APP_BUILD || installed() ? '' : '<button id="menu-fullscreen" aria-label="Passer en plein écran" title="Plein écran">⛶</button>'}</span></header>${title ? `<h1 ${screen === 'candidates' ? 'class="visually-hidden"' : ''} tabindex="-1">${title}</h1>` : ''}${content}</div>${screen === 'home' ? `<p class="menu-version">v${GAME_VERSION}</p>` : ''}`;
    this.element.querySelector('#menu-back')?.addEventListener('click', back);
    this.element.querySelector('#menu-profile')?.addEventListener('click', () => this.profile());
    const fullscreenButton = this.element.querySelector('#menu-fullscreen');
    if (fullscreenButton) fullscreenButton.onclick = async () => {
      if (await toggleFullscreen()) return;
      this.element.querySelector('.menu-toast')?.remove();
      const toast = document.createElement('p'); toast.className = 'menu-toast'; toast.setAttribute('role', 'status');
      toast.textContent = 'Plein écran indisponible dans ce navigateur. Sur iPhone : Partager → « Sur l’écran d’accueil », puis ouvrez le jeu depuis l’icône.';
      this.element.append(toast); setTimeout(() => toast.remove(), 6000);
    };
    const soundButton = this.element.querySelector('#menu-sound');
    if (soundButton) {
      const paint = () => {
        const muted = this.audio.muted;
        soundButton.innerHTML = muted ? SOUND_OFF : SOUND_ON;
        soundButton.setAttribute('aria-pressed', String(muted));
        soundButton.setAttribute('aria-label', muted ? 'Activer le son' : 'Couper le son');
        soundButton.title = muted ? 'Son coupé' : 'Son activé';
      };
      soundButton.onclick = () => { this.audio.unlock(); this.audio.toggle(); paint(); };
      paint();
    }
    hydrateMedallions(this.element);
    syncOrientation();
    (this.element.querySelector('h1') || this.element.querySelector('button'))?.focus({ preventScroll: true });
    this.element.scrollTop = 0;
  }
  volumeControls() {
    const audio = this.audio;
    const tools = this.element.querySelector('.menu-tools');
    tools.insertAdjacentHTML('afterbegin', `<button id="menu-mix" aria-label="Régler les volumes" title="Régler les volumes">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d="M3 6h18M3 12h18M3 18h18M8 3v6m8 0v6M10 15v6"/>
      </svg></button>`);
    this.element.insertAdjacentHTML('beforeend', `<dialog id="sound-levels" aria-labelledby="sound-title">
      <h2 id="sound-title">Volumes</h2>
      <label>Musique <output></output><input type="range" min="0" max="100" value="${Math.round(audio.musicLevel * 100)}"></label>
      <label>Bruitages <output></output><input type="range" min="0" max="100" value="${Math.round(audio.effectsLevel * 100)}"></label>
      <form method="dialog"><button>Fermer</button></form>
    </dialog>`);
    const panel = this.element.querySelector('#sound-levels');
    const [music, effects] = panel.querySelectorAll('input');
    const paint = () => {
      for (const control of [music, effects]) control.previousElementSibling.value = control.value + ' %';
    };
    tools.querySelector('#menu-mix').onclick = () => { paint(); panel.showModal(); };
    panel.oninput = () => {
      paint();
      audio.setLevels(music.valueAsNumber / 100, effects.valueAsNumber / 100);
    };
    panel.onchange = () => audio.saveLevels();
    effects.onchange = () => audio.play('hit');
  }
  home() {
    this.leave?.();
    this.page('home', '', homeContent());
    if (this.audio) this.volumeControls();
    this.element.querySelector('#campaign').onclick = () => { mobileLandscape(); this.players('campaign'); };
    this.element.querySelector('#debate').onclick = () => { mobileLandscape(); this.players('debate'); };
  }
  /** « Avec qui ? » : seul contre l’IA, ou entre amis, pour la campagne comme pour le débat. */
  players(mode) {
    this.page('players', '', playersContent(mode));
    this.element.querySelector('#solo').onclick = () => { mobileLandscape(); if (mode === 'debate') this.debate(emptyDebateSetup(this.debateMode.config)); else this.soloCampaign(); };
    this.element.querySelector('#multiplayer').onclick = () => { mobileLandscape(); this.multiplayer(this, mode); };
  }
  /** Campagne solo : s'il y a une partie sauvegardée, choix « Reprendre » ou « Nouvelle partie » ; sinon le choix du candidat. */
  soloCampaign() {
    const saved = this.saved();
    if (!saved) { this.candidates(); return; }
    this.page('players', '', resumeChoiceContent(saved), () => this.players('campaign'));
    this.element.querySelector('#resume').onclick = () => { this.selected = saved.candidate_id.split(':')[1]; void this.loading({ resume: true }); };
    this.element.querySelector('#new-game').onclick = () => this.candidates();
  }
  /** Mode Débat : réglages du combat. Le dernier réglage est gardé pour la revanche. */
  debate(setup = this.debateSetup) {
    const { config } = this.debateMode;
    this.debateSetup = setup || defaultDebateSetup(config, this.account?.get() || {}, this.selected || 'melenchon');
    showDebateSetup(this, { config, profile: this.account?.get() || {}, setup: this.debateSetup, start: chosen => void this.debateLoading(chosen), back: () => this.players('debate') });
  }
  /** Chargement du combat. En multijoueur, l’appareil confirme seul qu’il est prêt, puis attend les autres. */
  async debateLoading(setup, { multiplayer = null } = {}) {
    const { config } = this.debateMode, fighters = setup.fighters.slice(0, DEBATE_FORMATS[setup.format]);
    const versus = fighters.slice(1).map((_, i) => `<span class="select-versus${i ? ' select-versus-second' : ''}" aria-hidden="true">VS</span>`).join('');
    this.page('debate-loading', 'Direction le plateau !', `<div class="select-stage" data-count="${fighters.length}" aria-hidden="true">${fighters.map((f, i) => fighterCardContent(config, f, i)).join('')}${versus}</div>
      <div class="debate-loading"><p id="loading-status" role="status">Direction le plateau !</p><progress class="menu-loading" max="1" value="0" aria-label="Chargement du combat"></progress><span id="loading-percent" aria-hidden="true">0 %</span><button id="start-campaign" class="menu-primary arcade-button" disabled>Chargement…</button></div>`, () => multiplayer ? this.home() : this.debate());
    hydrateSelectionPortraits(this.element);
    const generation = this.generation;
    const button = this.element.querySelector('#start-campaign');
    try {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (generation !== this.generation) return;
      await this.debateMode.prepare(setup, ratio => {
        if (generation !== this.generation) return;
        this.element.querySelector('progress').value = ratio;
        this.element.querySelector('#loading-percent').textContent = `${Math.round(ratio * 100)} %`;
      }, multiplayer);
      if (generation !== this.generation) return;
      if (multiplayer) {
        // La partie démarre quand l’hôte reçoit la confirmation de tous les appareils.
        this.element.querySelector('#loading-status').textContent = 'Prêt ! En attente des autres joueurs…';
        button.textContent = 'En attente…';
        await multiplayer.ready();
        return;
      }
      // Pas d'écran intermédiaire : le compte à rebours démarre aussitôt.
      this.close(); this.debateMode.play();
    } catch (error) {
      if (generation !== this.generation) return;
      this.element.querySelector('#loading-status').textContent = error.message || 'Chargement interrompu.';
      button.disabled = false; button.textContent = 'Réessayer';
      button.onclick = () => void this.debateLoading(setup, { multiplayer });
    }
  }
  profile(tab = this.profileTab || 'collection') {
    this.profileTab = tab;
    // Meilleur titre atteint sur cet appareil : gardé même si de nouveaux candidats arrivent.
    this.account.save(rememberTitle(this.account.get()));
    this.page('profile', 'Mon profil', profileContent(this.account.get(), { tab }));
    this.onProfile?.(this);
    // Appli en Europe : le joueur peut revoir son accord pour les annonces (obligation RGPD).
    // Connecté, le bouton est dans « Mon compte » ; sans compte, il reste ici pour rester accessible.
    if (this.ads?.privacyRequired() && !this.element.querySelector('#profile-account')) {
      const privacy = document.createElement('button');
      privacy.type = 'button'; privacy.id = 'profile-ad-privacy'; privacy.textContent = 'Confidentialité';
      privacy.title = 'Revoir votre accord pour les annonces';
      privacy.onclick = () => this.ads.openPrivacy();
      this.element.querySelector('.profile-account-actions')?.append(privacy);
    }
    const tabs = [...this.element.querySelectorAll('[data-profile-tab]')];
    tabs.forEach(button => button.onclick = () => {
      this.profileTab = button.dataset.profileTab;
      tabs.forEach(b => b.setAttribute('aria-selected', String(b === button)));
      this.element.querySelectorAll('.profile-panel').forEach(panel => { panel.hidden = panel.id !== `profile-panel-${this.profileTab}`; });
    });
    // Collection : une carte par candidat. Losanges : montrer un autre de ses styles (sur place).
    // Portrait : un style débloqué devient l'avatar ; un style verrouillé montre comment le gagner.
    const grid = this.element.querySelector('.collection-groups');
    grid?.addEventListener('click', event => {
      const card = event.target.closest('.collection-card');
      if (!card) return;
      const pip = event.target.closest('[data-show]');
      if (pip) {
        const shown = pip.dataset.show, focus = `[data-show="${shown}"]`;
        card.outerHTML = collectionCardContent(playerCard(this.account.get()), card.dataset.candidate, shown);
        const next = grid.querySelector(`[data-candidate="${card.dataset.candidate}"]`);
        hydrateMedallions(next); next.querySelector(focus)?.focus({ preventScroll: true });
        return;
      }
      if (!event.target.closest('.collection-pick')) return;
      if (card.hasAttribute('data-locked')) {
        grid.querySelectorAll('.collection-card.show-hint').forEach(other => other !== card && other.classList.remove('show-hint'));
        card.classList.toggle('show-hint');
        return;
      }
      if (card.classList.contains('is-avatar')) return;
      void Promise.resolve(this.onAvatar?.(card.dataset.style)).finally(() => { if (this.screen === 'profile') this.profile(); });
    });
    const input = this.element.querySelector('#profile-nickname');
    // Un long pseudo est écrit plus petit pour tenir sur la carte électorale.
    input?.addEventListener('input', () => input.closest('.profile-name').style.setProperty('--letters', input.value.length || 1));
    // Connecté à un compte : le pseudo se change dans « Mon compte ».
    if (!input) return;
    const save = () => { const nickname = cleanNickname(input.value); this.account.save({ nickname }); return nickname; };
    const betatest = isBetatestProfile(this.account.get());
    input.addEventListener('input', save);
    // La collection du profil « betatest » ne s'affiche qu'une fois le pseudo validé, pour ne pas couper la saisie.
    input.addEventListener('change', () => { input.value = save(); if (isBetatestProfile(this.account.get()) !== betatest) this.profile(); });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') input.blur(); });
  }
  candidates() {
    this.selected = null;
    this.page('candidates', 'Choisissez votre candidat', candidatesContent(this.selected), () => this.saved() ? this.soloCampaign() : this.players('campaign'));
    this.element.querySelectorAll('[data-candidate]').forEach(button => {
      button.onclick = () => {
        this.selected = button.dataset.candidate;
        this.element.querySelector('#prepare-game').disabled = false;
        this.element.querySelectorAll('[data-candidate]').forEach(card => {
          const selected = card.dataset.candidate === this.selected;
          card.setAttribute('aria-pressed', String(selected));
        });
      };
    });
    this.element.querySelector('#prepare-game').onclick = () => { if (this.selected) void this.loading(); };
  }
  /** Écran de chargement. `resume` : reprise de la campagne sauvegardée au lieu d'une nouvelle partie. */
  async loading({ multiplayer = false, ready = null, resume = false } = {}) {
    const candidate = CANDIDATES.find(c => c.id === this.selected);
    this.page('loading', '', tutorialContent(candidate), () => multiplayer ? this.home() : resume ? this.soloCampaign() : this.candidates());
    if (multiplayer) this.element.querySelector('.loading-round').textContent = 'Multijoueur';
    const generation = this.generation;
    // Une astuce au hasard, puis la suivante toutes les 7 secondes tant que l’écran reste affiché.
    const hints = loadingHints(candidate), tip = this.element.querySelector('#loading-tip');
    let hint = Math.floor(Math.random() * hints.length);
    tip.textContent = hints[hint];
    const rotation = setInterval(() => { hint = (hint + 1) % hints.length; tip.textContent = hints[hint]; }, 7000);
    this.cleanup = () => clearInterval(rotation);
    const strip = this.element.querySelector('.loading-strip'), bar = strip.querySelector('.loading-bar');
    const show = ratio => {
      const percent = Math.round(ratio * 100);
      bar.style.setProperty('--progress', `${percent}%`); bar.setAttribute('aria-valuenow', String(percent));
      strip.querySelector('#loading-percent').textContent = `${percent} %`;
    };
    const phases = { images: 'Les militants collent les affiches…', gpu: 'Installation de l’estrade…' };
    try {
      // Let the loading screen paint before constructing the world.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (generation !== this.generation) return;
      await this.prepare(`candidate:${this.selected}`, (ratio, phase) => {
        if (generation !== this.generation) return;
        show(ratio);
        if (phases[phase]) this.element.querySelector('#loading-status').textContent = phases[phase];
      }, { resume });
      if (generation !== this.generation) return;
      show(1);
      // À 100 %, la barre laisse sa place au bouton « Jouer ».
      strip.classList.add('is-ready');
      this.element.querySelector('#loading-status').textContent = 'Prêt !';
      const button = this.element.querySelector('#start-campaign'); button.disabled = false; button.textContent = resume ? 'Reprendre ➜' : 'Jouer ➜';
      button.onclick = async () => {
        if (!ready) { this.close({ fade: this.arrivalSeconds }); this.play(); return; }
        button.disabled = true; button.textContent = 'En attente…';
        try { await ready(); } catch (error) {
          if (generation !== this.generation) return;
          button.disabled = false; button.textContent = 'Réessayer'; this.element.querySelector('#loading-status').textContent = error.message;
        }
      };
      if (multiplayer) button.textContent = 'Je suis prêt →';
    } catch (error) {
      if (generation !== this.generation) return;
      this.element.querySelector('#loading-status').textContent = error.message || 'Chargement interrompu.';
      const button = this.element.querySelector('#start-campaign'); button.disabled = false;
      // Sauvegarde illisible (autre version du jeu) : réessayer ne changerait rien, retour à l'accueil.
      button.textContent = resume ? 'Accueil' : 'Réessayer';
      button.onclick = () => resume ? this.home() : void this.loading({ multiplayer, ready });
    }
  }
  /** `fade` (secondes) : le menu s'efface en douceur sur la partie déjà dessinée derrière lui. */
  close({ fade = 0 } = {}) {
    this.cleanup?.(); this.cleanup = null; this.generation++; this.stopFading();
    const element = this.element;
    if (!fade || element.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { element.hidden = true; syncOrientation(); return; }
    element.classList.add('is-leaving'); syncOrientation();
    const fading = this.fading = element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fade * 1000, easing: 'ease-in', fill: 'forwards' });
    // Minuterie plutôt que la fin de l'animation : le menu se ferme même si l'onglet ne dessine plus.
    fading.timer = setTimeout(() => { if (this.fading !== fading) return; this.stopFading(); element.hidden = true; syncOrientation(); }, fade * 1000);
  }
  stopFading() {
    const fading = this.fading; this.fading = null;
    if (fading) { clearTimeout(fading.timer); fading.cancel(); }
    this.element.classList.remove('is-leaving');
  }
}
