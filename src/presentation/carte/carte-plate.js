import { ringDelta, zoneAt } from '../../simulation/world.js';

/**
 * Décor « Carte plate », décor par défaut du jeu : la fresque peinte d'un seul plan, découpée en 18 tuiles.
 * Une tuile = une sous-zone, 1 920 × 1 080 px pour 24 unités (80 px par unité).
 * Les pieds des personnages et le pied des façades sont à y = 1 004 px dans chaque tuile.
 * Les originaux et la chaîne de production des tuiles sont dans le dossier voisin « Presidentielles 2027 - fichiers retirés »
 * (docs/production/decor-v3/carte-plate/) : après une retouche, recopier les tuiles ici.
 */
const TILE_W = 1920, TILE_H = 1080, GROUND_Y = 1004;
// Panneau crème peint au-dessus de chaque porte (cahier des charges, chapitre 16).
const SIGN = { top: 764, bottom: 808, width: 220 };
// Panneaux des devantures restaurées : le texte suit l'image et ses proportions naturelles.
// Coordonnées en pixels dans leur tuile, sans modifier la position de gameplay des sites.
const NATURAL_SIGNS = {
  'site:paris_b': { x: 450, y: 710, w: 306, h: 39 },
  'site:banlieue_b': { x: 284, y: 715, w: 267, h: 32 },
  'site:periurbain_b': { x: 163, y: 760, w: 304, h: 41 },
  'site:campagne_a': { x: 1410, y: 740, w: 256, h: 35 },
  'site:retraites_b': { x: 255, y: 728, w: 211, h: 33 },
  'site:retraites_b:institut_sondage': { x: 1470, y: 728, w: 177, h: 32 },
  'site:retraites_c': { x: 1195, y: 758, w: 188, h: 30 },
  'site:riches_a': { x: 904, y: 683, w: 222, h: 42 },
  'site:riches_b': { x: 151, y: 614, w: 355, h: 52 },
  'site:riches_c': { x: 237, y: 686, w: 386, h: 42 },
  'site:riches_c:institut_sondage': { x: 825, y: 686, w: 441, h: 49 },
};

const TILE_COUNT = 18;
const tileId = index => `plate-${String(index + 1).padStart(2, '0')}`;
// Chemins écrits en entier : scripts/build-pages.mjs les repère pour l'export.
export const plateAssets = {
  'plate-01': { file: new URL('../../../assets/images/carte/tuile-01-paris-a.png', import.meta.url).href },
  'plate-02': { file: new URL('../../../assets/images/carte/tuile-02-paris-b.png', import.meta.url).href },
  'plate-03': { file: new URL('../../../assets/images/carte/tuile-03-paris-c.png', import.meta.url).href },
  'plate-04': { file: new URL('../../../assets/images/carte/tuile-04-banlieue-a.png', import.meta.url).href },
  'plate-05': { file: new URL('../../../assets/images/carte/tuile-05-banlieue-b.png', import.meta.url).href },
  'plate-06': { file: new URL('../../../assets/images/carte/tuile-06-banlieue-c.png', import.meta.url).href },
  'plate-07': { file: new URL('../../../assets/images/carte/tuile-07-periurbain-a.png', import.meta.url).href },
  'plate-08': { file: new URL('../../../assets/images/carte/tuile-08-periurbain-b.png', import.meta.url).href },
  'plate-09': { file: new URL('../../../assets/images/carte/tuile-09-periurbain-c.png', import.meta.url).href },
  'plate-10': { file: new URL('../../../assets/images/carte/tuile-10-campagne-a.png', import.meta.url).href },
  'plate-11': { file: new URL('../../../assets/images/carte/tuile-11-campagne-b.png', import.meta.url).href },
  'plate-12': { file: new URL('../../../assets/images/carte/tuile-12-campagne-c.png', import.meta.url).href },
  'plate-13': { file: new URL('../../../assets/images/carte/tuile-13-retraites-a.png', import.meta.url).href },
  'plate-14': { file: new URL('../../../assets/images/carte/tuile-14-retraites-b.png', import.meta.url).href },
  'plate-15': { file: new URL('../../../assets/images/carte/tuile-15-retraites-c.png', import.meta.url).href },
  'plate-16': { file: new URL('../../../assets/images/carte/tuile-16-riches-a.png', import.meta.url).href },
  'plate-17': { file: new URL('../../../assets/images/carte/tuile-17-riches-b.png', import.meta.url).href },
  'plate-18': { file: new URL('../../../assets/images/carte/tuile-18-riches-c.png', import.meta.url).href },
};
export const plateAssetIds = () => Object.keys(plateAssets);

/**
 * Aperçus flous des mêmes tuiles (160 × 90 px, une trentaine de Kio chacun), attendus par l'écran de chargement :
 * ils tiennent la place d'une tuile pas encore arrivée. Refaits par scripts/outils-images/apercus-carte.mjs.
 */
export const platePreviewAssets = {
  'plate-preview-01': { file: new URL('../../../assets/images/carte-apercus/apercu-01-paris-a.png', import.meta.url).href },
  'plate-preview-02': { file: new URL('../../../assets/images/carte-apercus/apercu-02-paris-b.png', import.meta.url).href },
  'plate-preview-03': { file: new URL('../../../assets/images/carte-apercus/apercu-03-paris-c.png', import.meta.url).href },
  'plate-preview-04': { file: new URL('../../../assets/images/carte-apercus/apercu-04-banlieue-a.png', import.meta.url).href },
  'plate-preview-05': { file: new URL('../../../assets/images/carte-apercus/apercu-05-banlieue-b.png', import.meta.url).href },
  'plate-preview-06': { file: new URL('../../../assets/images/carte-apercus/apercu-06-banlieue-c.png', import.meta.url).href },
  'plate-preview-07': { file: new URL('../../../assets/images/carte-apercus/apercu-07-periurbain-a.png', import.meta.url).href },
  'plate-preview-08': { file: new URL('../../../assets/images/carte-apercus/apercu-08-periurbain-b.png', import.meta.url).href },
  'plate-preview-09': { file: new URL('../../../assets/images/carte-apercus/apercu-09-periurbain-c.png', import.meta.url).href },
  'plate-preview-10': { file: new URL('../../../assets/images/carte-apercus/apercu-10-campagne-a.png', import.meta.url).href },
  'plate-preview-11': { file: new URL('../../../assets/images/carte-apercus/apercu-11-campagne-b.png', import.meta.url).href },
  'plate-preview-12': { file: new URL('../../../assets/images/carte-apercus/apercu-12-campagne-c.png', import.meta.url).href },
  'plate-preview-13': { file: new URL('../../../assets/images/carte-apercus/apercu-13-retraites-a.png', import.meta.url).href },
  'plate-preview-14': { file: new URL('../../../assets/images/carte-apercus/apercu-14-retraites-b.png', import.meta.url).href },
  'plate-preview-15': { file: new URL('../../../assets/images/carte-apercus/apercu-15-retraites-c.png', import.meta.url).href },
  'plate-preview-16': { file: new URL('../../../assets/images/carte-apercus/apercu-16-riches-a.png', import.meta.url).href },
  'plate-preview-17': { file: new URL('../../../assets/images/carte-apercus/apercu-17-riches-b.png', import.meta.url).href },
  'plate-preview-18': { file: new URL('../../../assets/images/carte-apercus/apercu-18-riches-c.png', import.meta.url).href },
};
export const platePreviewIds = () => Object.keys(platePreviewAssets);
const previewId = index => `plate-preview-${String(index + 1).padStart(2, '0')}`;

/** Échelle écran : une tuile couvre exactement la largeur de sa sous-zone. */
const tileScale = (renderer, zone) => zone.width * renderer.metrics.pixelsPerUnit / TILE_W;

// Tuiles décodées à l'avance autour du joueur. Le navigateur peut jeter de sa mémoire une image déjà
// décodée et la décoder de nouveau au moment de la dessiner : plus de 100 ms pour une tuile, un gel visible.
// Cela arrive surtout dans l'application Android (WebView), qui garde beaucoup moins d'images décodées que Chrome.
// Les tuiles visibles et leurs voisines sont donc décodées hors du fil du jeu (createImageBitmap), gardées
// telles quelles, puis libérées quand le joueur s'éloigne. Les 18 tuiles décodées pèseraient environ 150 Mo.
const decodedTiles = new Map();
const NEIGHBOR_TILES = 2; // de chaque côté des tuiles visibles
function keepNearbyTilesDecoded(visibleIndexes) {
  if (typeof createImageBitmap !== 'function' || typeof fetch !== 'function') return;
  const wanted = new Set();
  for (const index of visibleIndexes) for (let d = -NEIGHBOR_TILES; d <= NEIGHBOR_TILES; d++) wanted.add((index + d + TILE_COUNT) % TILE_COUNT);
  for (const [index, entry] of decodedTiles) if (!wanted.has(index)) { entry.dropped = true; entry.bitmap?.close(); decodedTiles.delete(index); }
  for (const index of wanted) {
    if (decodedTiles.has(index)) continue;
    const entry = { bitmap: null, dropped: false };
    decodedTiles.set(index, entry);
    fetch(plateAssets[tileId(index)].file).then(response => response.blob()).then(blob => createImageBitmap(blob))
      .then(bitmap => { if (entry.dropped) bitmap.close(); else entry.bitmap = bitmap; })
      // En cas d'échec, la tuile reste dessinée depuis l'image chargée par le jeu.
      // Nouvel essai seulement après quelques secondes, pour ne pas relancer une requête à chaque image sans réseau.
      .catch(() => setTimeout(() => { if (decodedTiles.get(index) === entry) decodedTiles.delete(index); }, 5000));
  }
}

/**
 * Tuiles qui peuvent arriver après le lancement d'une campagne : toutes sauf celle du point de départ et ses
 * NEIGHBOR_TILES voisines de chaque côté (un écran couvre au plus deux tuiles). Triées de la plus proche à la plus
 * lointaine, pour être chargées dans cet ordre. Sans tuile chargée, une sous-zone montre son aperçu flou.
 */
export function deferredPlateTiles(world, x) {
  const count = world.subzones.length, here = zoneAt(world, x).index;
  const distance = index => { const d = Math.abs(index - here) % count; return Math.min(d, count - d); };
  const zones = world.subzones.map(z => z.index).filter(index => distance(index) > NEIGHBOR_TILES);
  return [...new Set(zones.sort((a, b) => distance(a) - distance(b)).map(index => tileId(index % TILE_COUNT)))];
}

/**
 * Image d'une tuile pour un dessin de détail (premier plan remis devant un rideau) : la copie déjà décodée
 * hors du fil du jeu si elle existe. L'image chargée par le jeu peut avoir été jetée de la mémoire par le
 * navigateur (surtout dans l'application) : la redessiner forcerait un décodage complet de la tuile en pleine partie.
 */
export function plateTileImage(renderer, tile) {
  const index = Number(tile.slice(6)) - 1;
  return decodedTiles.get(index)?.bitmap || renderer.assets.get(tile);
}

/** Bord gauche d'une tuile à l'écran, avant l'arrondi au pixel entier. */
function tileLeft(renderer, world, zone) {
  return renderer.metrics.anchorX + (ringDelta(renderer.cameraX, zone.center, world.length) - zone.width / 2) * renderer.metrics.pixelsPerUnit;
}

/**
 * Décalage (moins d'un pixel) que l'arrondi applique à la tuile d'une sous-zone.
 * En l'ajoutant à sa position, un objet posé sur la tuile avance exactement avec elle.
 */
export function plateSnapOffset(renderer, world, zoneId) {
  const zone = world.subzones.find(z => z.id === zoneId);
  if (!renderer.fixedWorldActive || !zone) return 0;
  const left = tileLeft(renderer, world, zone);
  return Math.round(left) - left;
}

/** Rectangle peint transformé exactement comme la tuile, arrondis compris. */
export function plateFeatureFrame(renderer, building, feature) {
  const world = renderer.fixedWorldState?.world;
  const zone = world?.subzones.find(z => z.id === building.subzone_id);
  if (!zone) return null;
  const left = tileLeft(renderer, world, zone), k = tileScale(renderer, zone);
  const x0 = Math.round(left), x1 = Math.round(left + zone.width * renderer.metrics.pixelsPerUnit);
  const y0 = Math.round(renderer.metrics.groundY - GROUND_Y * k);
  const y1 = Math.round(renderer.metrics.groundY + (TILE_H - GROUND_Y) * k);
  const scaleX = (x1 - x0) / TILE_W, scaleY = (y1 - y0) / TILE_H;
  return { left: x0 + feature.x * scaleX, top: y0 + feature.y * scaleY,
    w: feature.w * scaleX, h: feature.h * scaleY, scaleX, scaleY, x0, y0, tile: tileId(zone.index % TILE_COUNT) };
}

/** Dessine les tuiles visibles, bord à bord à des positions entières. Une tuile qui manque est redemandée ; son aperçu flou la remplace. */
export function drawPlateWorld(renderer, state) {
  const { ctx, metrics: m, width, height } = renderer, world = state.world;
  const visible = [];
  let complete = true;
  for (const zone of world.subzones) {
    const k = tileScale(renderer, zone);
    const left = tileLeft(renderer, world, zone);
    const x0 = Math.round(left), x1 = Math.round(left + zone.width * m.pixelsPerUnit);
    if (x1 < 0 || x0 > width) continue;
    const index = zone.index % TILE_COUNT, tile = renderer.assets.get(tileId(index));
    // Demande au dessin : la tuile passe devant les autres, ou est retentée après un échec (visual-assets.js).
    if (!tile) { complete = false; void renderer.assets.load(tileId(index)); }
    const image = tile || renderer.assets.get(previewId(index));
    visible.push({ index, image, x0, x1, k, preview: !tile });
  }
  if (complete) keepNearbyTilesDecoded(visible.map(tile => tile.index));
  ctx.save();
  for (const { index, image: loaded, x0, x1, k, preview } of visible) {
    ctx.imageSmoothingEnabled = preview;
    // Tuile déjà décodée hors du fil du jeu si possible : rien à préparer au passage d'une sous-zone.
    const source = decodedTiles.get(index)?.bitmap || loaded;
    const top = Math.round(m.groundY - GROUND_Y * k), bottom = Math.round(m.groundY + (TILE_H - GROUND_Y) * k);
    // Ni tuile ni aperçu (outils sans écran de chargement) : un ciel uni.
    if (!source) { ctx.fillStyle = '#a9d3ec'; ctx.fillRect(x0, 0, x1 - x0, height); continue; }
    const sw = source.width, sh = source.height;
    ctx.drawImage(source, 0, 0, sw, sh, x0, top, x1 - x0, bottom - top);
    // Au-dessus et en dessous de la tuile : on prolonge sa première et sa dernière ligne (ciel, chaussée).
    if (top > 0) ctx.drawImage(source, 0, 0, sw, 1, x0, 0, x1 - x0, top);
    if (bottom < height) ctx.drawImage(source, 0, sh - 1, sw, 1, x0, bottom, x1 - x0, height - bottom);
  }
  ctx.restore();
}

/** Panneau crème peint au-dessus de la porte du bâtiment : le jeu n'y ajoute que le texte. */
export function plateSignFrame(renderer, building) {
  const zone = renderer.fixedWorldState?.world.subzones.find(z => z.id === building.subzone_id);
  if (!zone) return null;
  const k = tileScale(renderer, zone), m = renderer.metrics;
  const natural = NATURAL_SIGNS[building.site_id];
  if (natural) return {
    x: renderer.screenX(zone.center - zone.width / 2 + (natural.x + natural.w / 2) / TILE_W * zone.width),
    y: m.groundY - (GROUND_Y - natural.y - natural.h / 2) * k,
    w: natural.w * k, h: natural.h * k, painted: true,
  };
  return {
    x: renderer.screenX(building.x),
    y: m.groundY - (GROUND_Y - (SIGN.top + SIGN.bottom) / 2) * k,
    w: SIGN.width * k, h: (SIGN.bottom - SIGN.top) * k, painted: true,
  };
}
