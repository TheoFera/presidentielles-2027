// Boss final Macron : dessin des trois décors, du flashball, du tampon 49.3, de l’hélicoptère,
// et interface HTML (barre de vie du boss, répliques, reprises, écran de fin).
// Décors et personnages du boss sont dessinés au canevas en attendant leurs illustrations.
import { drawCombatEffects } from '../effets/combat-effects.js';
import { nameTagHeight } from '../effets/silence-speech.js';
import { bossTagOpacity } from '../debat/name-tags.js';
import { arenaSupportHeight } from '../debat/debate-arenas.js';
import { portraitContent, hydrateSelectionPortraits } from '../debat/debate-selection.js';
import { isOutfitSheet } from '../carte/illustrated-world.js';
import { BossPause } from './boss-pause.js';
import { drawJupiterBack, drawJupiterFront } from './boss-jupiter.js';
import { setClass, setHidden, setStyle } from '../interface/dom-updates.js';
import { BOSS_DOOR_X, BOSS_FACTIONS, BOSS_HIDE_X, BOSS_IDS, BOSS_MAPS, screenFadeAt } from '../../simulation/boss-macron.js';

const IMPACT = "'Lilita One', Impact, 'Arial Black', sans-serif";
const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// Brigitte n’a pas encore de portrait de sélection : celui de Macron en attendant.
// Médaillon de Brigitte : découpé dans sa pose debout, comme ceux des candidats secondaires (debate-selection.js).
const BOSS_PORTRAITS = { brigitte: true };
const NAMES = { macron: 'Macron', brigitte: 'Brigitte Macron' };

/** Macron et Brigitte n’existent pas en campagne : leurs couleurs rejoignent celles des candidats. */
export function ensureBossFactions(config) {
  const factions = config.prototype.presentation.factions;
  for (const [id, faction] of Object.entries(BOSS_FACTIONS)) factions[id] ??= { name: faction.name, symbol: faction.symbol, color: faction.color };
}

// ——— Décors ———

// ——— Décors peints et planches du boss ———

// Planches mesurées (x, y, largeur, hauteur, appui x, appui y), même méthode que measure-minor-sprites.mjs.
const MACRON_LANCEUR = [[99,13,194,333,184.5,346],[434,22,218,323,522.5,345],[776,22,253,324,869,346],[1112,18,255,328,1249,346],[90,375,204,336,169.5,711],[434,375,214,337,518,712],[792,373,197,338,879,711],[1158,374,196,337,1246.5,711]];
const MACRON_CACHE = [[92,105,177,245,183,350],[448,69,190,281,529.5,350],[789,92,232,258,871,350],[1160,108,215,242,1260,350],[82,452,197,260,172.5,712],[425,466,236,246,519.5,712],[805,445,200,267,893.5,712],[1146,441,242,271,1248.5,712]];
// Hauteur à l’écran de la pose debout de ces planches, en hauteurs de personnage (comme les autres candidats).
const SHEET_STANDING = 333, SHEET_SCREEN_HEIGHT = 0.95;
// Grand vase du haut du perron, dans le décor (px) : redessiné par-dessus Macron caché.
const HIDE_POT = { x: 1183, y: 636, w: 190, h: 158 };
const HELI = { body: [78, 28, 2072, 676], mast: 800, rotors: [[33, 341, 658, 34], [754, 341, 664, 34], [1481, 343, 658, 31]] };

function drawBackground(renderer, state) {
  const { ctx, width, height } = renderer, asset = BOSS_MAPS[state.map_id].asset;
  const image = renderer.assets.get(asset);
  if (image) { ctx.drawImage(image, 0, 0, width, height); return; }
  ctx.fillStyle = '#2a1a22'; ctx.fillRect(0, 0, width, height);
  void renderer.assets.load(asset);
}
/** Dessine une figure de planche, pieds sur (x, feetY), tournée vers `facing`. */
function drawSheetFrame(renderer, asset, frame, x, feetY, facing) {
  const image = renderer.assets.get(asset);
  if (!image) { void renderer.assets.load(asset); return false; }
  const { ctx, metrics: m } = renderer, [sx, sy, w, h, ax, ay] = frame;
  const k = m.characterHeight * SHEET_SCREEN_HEIGHT / SHEET_STANDING;
  ctx.save(); ctx.translate(x, feetY); ctx.scale(facing < 0 ? -k : k, k);
  ctx.drawImage(image, sx, sy, w, h, sx - ax, sy - ay, w, h);
  ctx.restore();
  return true;
}
/** Phase 1 : Macron vise, tire puis recharge avec son lanceur (planche dessinée comme les autres). */
function lanceurFrame(state) {
  const gun = state.boss.gun;
  if (!gun || state.stage !== 'perron' || state.phase !== 'FIGHT') return null;
  if (gun.reload_until != null && state.tick < gun.reload_until) return 4 + Math.floor(state.tick / 6) % 3;
  // Il ne tient le lanceur qu’en visée (épaulé) : pas de pose « arme à la hanche ».
  if (gun.firing) return 1;
  // Juste après un tir : flamme, puis recul.
  if (gun.last_shot_tick != null && state.tick - gun.last_shot_tick < 10) return state.tick - gun.last_shot_tick < 4 ? 2 : 3;
  return null;
}
/** Phase 3 : Macron accroupi derrière le grand vase, qui jette des coups d’œil (planche « cache »). */
function drawHiddenMacron(renderer, state, macron, time) {
  const { ctx, metrics: m, width, height } = renderer;
  const x = renderer.screenX(BOSS_HIDE_X), feetY = m.groundY;
  // Accroupi, coup d’œil, « chut », se penche, coup d’œil, regarde au loin… en boucle.
  const order = [0, 0, 1, 2, 1, 0, 4, 4, 3, 0, 5, 6, 0, 0];
  const frame = order[Math.floor(time / 0.55) % order.length];
  drawSheetFrame(renderer, 'boss-macron-cache', MACRON_CACHE[frame], x, feetY, -1);
  const image = renderer.assets.get(BOSS_MAPS.perron_haut.asset);
  if (image) {
    const kx = width / image.width, ky = height / image.height;
    ctx.drawImage(image, HIDE_POT.x, HIDE_POT.y, HIDE_POT.w, HIDE_POT.h, HIDE_POT.x * kx, HIDE_POT.y * ky, HIDE_POT.w * kx, HIDE_POT.h * ky);
  }
  return { x: x - m.characterHeight * 0.2, y: feetY - m.characterHeight * 0.85 };
}

const TAG_NAMES = { [BOSS_IDS.macron]: 'Macron', [BOSS_IDS.double]: 'Macron', [BOSS_IDS.attal]: 'Attal', [BOSS_IDS.retailleau]: 'Retailleau', [BOSS_IDS.brigitte]: 'Brigitte' };
function drawTags(renderer, state, tags, alpha) {
  const { ctx, metrics: m, config } = renderer, placed = [];
  const hz = config.balance.simulation_architecture.fixed_tick_hz, memory = renderer.bossTags ??= {};
  ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const [fighter, feetX, feetY] of tags.sort((a, b) => a[1] - b[1])) {
    const opacity = bossTagOpacity(memory, state, fighter, hz, alpha);
    if (!opacity) continue;
    const local = fighter.id === state.local_candidate_id;
    const faction = config.prototype.presentation.factions[fighter.faction_id];
    const text = local ? `VOUS · ${faction?.name ?? ''}` : TAG_NAMES[fighter.id] ?? faction?.name ?? '';
    const width = ctx.measureText(text).width + 14;
    const x = Math.max(width / 2 + 4, Math.min(renderer.width - width / 2 - 4, feetX));
    let y = feetY - m.characterHeight * nameTagHeight(state, fighter);
    while (placed.some(p => Math.abs(p.x - x) < (p.width + width) / 2 + 2 && Math.abs(p.y - y) < 20)) y -= 21;
    placed.push({ x, y, width });
    ctx.globalAlpha = opacity;
    ctx.fillStyle = local ? '#ffe275' : '#0b1030dd'; ctx.fillRect(x - width / 2, y - 9, width, 18);
    ctx.fillStyle = local ? faction?.color ?? '#fff' : fighter.faction_id === 'brigitte' ? '#d23663' : '#e2342e'; ctx.fillRect(x - width / 2, y + 7, width, 3);
    ctx.fillStyle = local ? '#14162e' : '#ffffff'; ctx.fillText(text, x, y);
  }
  ctx.globalAlpha = 1;
}

// ——— Effets du boss ———

function drawGun(renderer, state, macron, x, feetY, sheet = false) {
  const { ctx, metrics: m } = renderer, gun = state.boss.gun;
  if (!gun || state.stage !== 'perron' || macron.combat?.attack_id || state.phase !== 'FIGHT') return;
  const dir = macron.facing || -1, hand = { x: x + dir * m.characterHeight * 0.3, y: feetY - m.characterHeight * 0.62 };
  if (sheet) { hand.x = x + dir * m.characterHeight * 0.32; hand.y = feetY - m.characterHeight * 0.6; }
  if (!gun.firing || gun.aim_x == null) return;
  const muzzle = sheet ? hand : { x: hand.x + dir * 30, y: hand.y - 1 };
  const target = { x: renderer.screenX(gun.aim_x), y: m.groundY - m.characterHeight * gun.aim_height };
  const locked = gun.lock_tick != null && state.tick >= gun.lock_tick;
  // Visée façon dessin animé : trait encré en pointillés puis réticule cerclé, comme les contours des personnages.
  const ink = '#14162e', hot = locked ? '#ff5a3c' : '#ffd24a', blink = locked && Math.floor(state.tick / 3) % 2;
  ctx.save(); ctx.lineCap = 'round'; ctx.setLineDash([7, 6]); ctx.lineDashOffset = -state.tick * 0.8;
  ctx.globalAlpha = locked ? 1 : 0.75;
  ctx.strokeStyle = ink; ctx.lineWidth = 4.5; ctx.beginPath(); ctx.moveTo(muzzle.x, muzzle.y); ctx.lineTo(target.x, target.y); ctx.stroke();
  ctx.strokeStyle = hot; ctx.lineWidth = 2; ctx.stroke();
  ctx.setLineDash([]); ctx.globalAlpha = 1;
  const r = locked ? 8 : 8 + Math.min(6, Math.max(0, (gun.lock_tick ?? state.tick) - state.tick) * 0.25);
  ctx.translate(target.x, target.y);
  for (const [width, color] of [[5, ink], [2.4, blink ? '#ffffff' : hot]]) {
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(dx * (r - 4), dy * (r - 4)); ctx.lineTo(dx * (r + 5), dy * (r + 5)); }
    ctx.stroke();
  }
  ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = blink ? '#ffffff' : hot; ctx.beginPath(); ctx.arc(0, 0, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawHelicopter(renderer, state, alpha) {
  const heli = state.boss.heli;
  if (!heli) return null;
  const { ctx, metrics: m, width: w } = renderer, hz = renderer.config.balance.simulation_architecture.fixed_tick_hz;
  const t = (state.tick + alpha - heli.start) / hz;
  const hover = m.groundY + m.characterHeight * 0.04;
  let x = renderer.screenX(heli.x), y = hover;
  if (t < 2) y = hover - (1 - t / 2) ** 2 * m.groundY * 1.2;
  const takeoff = ((heli.takeoff ?? heli.start + 5.2 * hz) - heli.start) / hz;
  if (t < 0) return null;
  if (t > takeoff) { const u = t - takeoff; y = hover - u * u * 60; x += u * u * 90; }
  const body = renderer.assets.get('boss-helico'), rotor = renderer.assets.get('boss-rotor');
  if (!body || !rotor) { void renderer.assets.load('boss-helico'); void renderer.assets.load('boss-rotor'); return { x, y }; }
  // Super Puma de profil, nez vers la gauche (vers le perron) ; roues posées à `hover`.
  const [bx, by, bw, bh] = HELI.body, k = m.characterHeight * 1.7 / bh;
  const bob = t < 2 || t > takeoff ? Math.sin(t * 9) * 2 : 0;
  ctx.save(); ctx.translate(x, y + bob); ctx.scale(k, k);
  ctx.drawImage(body, bx, by, bw, bh, -bw / 2, -bh, bw, bh);
  // Pales : trois images floues qui alternent, étirées au diamètre du rotor.
  const [rx, ry, rw, rh] = HELI.rotors[Math.floor(t * 30) % 3];
  ctx.drawImage(rotor, rx, ry, rw, rh, HELI.mast - bx - bw / 2 - rw * 1.3, -bh - rh / 2 + 22, rw * 2.6, rh);
  ctx.restore();
  return { x, y };
}
/** Coupe une réplique en deux lignes équilibrées, jamais devant une ponctuation ni à l’intérieur des guillemets « ». */
export function shoutLines(text, measure, maxWidth = 230) {
  if (measure(text) <= maxWidth) return [text];
  let best = null;
  for (let i = text.indexOf(' '); i > 0; i = text.indexOf(' ', i + 1)) {
    const before = text[i - 1], after = text[i + 1];
    if ('!?:;»'.includes(after) || before === '«') continue;
    const lines = [text.slice(0, i), text.slice(i + 1)], width = Math.max(...lines.map(measure));
    if (!best || width < best.width) best = { lines, width };
  }
  return best ? best.lines : [text];
}
/** Petite bulle de cri au-dessus de celui qui parle : deux lignes au plus, pour rester étroite. */
function drawShout(renderer, text, x, y) {
  const { ctx } = renderer;
  ctx.font = `900 18px ${IMPACT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const lines = shoutLines(text, t => ctx.measureText(t).width), lineHeight = 21;
  const w = Math.max(...lines.map(t => ctx.measureText(t).width)) + 22, h = 9 + lines.length * lineHeight;
  const bx = Math.max(w / 2 + 6, Math.min(renderer.width - w / 2 - 6, x));
  ctx.fillStyle = '#fffdf3'; ctx.strokeStyle = '#1a1715'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(bx - w / 2, y - 4 - h, w, h, 10); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 6, y - 5); ctx.lineTo(x, y + 6); ctx.lineTo(x + 6, y - 5); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#1a1715';
  lines.forEach((t, i) => ctx.fillText(t, bx, y - 4 - h + 4.5 + lineHeight * (i + 0.5)));
}

/** Frappé dans le dos ? Le joueur garde le sens qu'il a choisi. L'image de recul le pencherait en arrière alors
 * qu'il est poussé en avant : on rend plutôt l'angle dont il bascule vers l'avant (radians), ou null sinon.
 * Cela dure tant qu'il est étourdi ou encore poussé. */
export function backHitLean(entity, hz) {
  const c = entity.combat, h = c?.last_hit;
  if (entity.role !== 'CANDIDAT' || entity.is_ko || !(c.stun_ticks > 0 || Math.abs(c.knockback_velocity) > 0.02) || c.attack_id || entity.dash_active || c.knockdown_tick != null || c.jump_tick != null
    || h?.target_id !== entity.id || h.direction !== entity.facing) return null;
  return entity.facing * 0.24 * Math.min(1, c.stun_ticks / (hz * 0.15));
}
function drawStruck(renderer, entity, x, state) {
  const lean = backHitLean(entity, renderer.config.balance.simulation_architecture.fixed_tick_hz);
  if (lean == null) { renderer.drawPerson(entity, x, state); return; }
  const { ctx, metrics: m } = renderer, feet = m.groundY + m.characterHeight * ((m.groundOffsetRatio ?? .06) - (entity.combat.height || 0));
  ctx.save();
  ctx.translate(x, feet); ctx.rotate(lean); ctx.translate(-x, -feet);
  try { renderer.drawPerson({ ...entity, moving: entity.moving && !entity.combat.stun_ticks, combat: { ...entity.combat, stun_ticks: 0, knockback_velocity: 0 } }, x, state); } finally { ctx.restore(); }
}

/** Images à charger : planches des candidats du boss (Attal, Retailleau, le joueur), CRS et ultimes. */
export function bossAssetIds(manifest, faction, style) {
  return Object.keys(manifest).filter(id => id.startsWith('boss-') || id.startsWith('ultimate-') || id.startsWith('character-ultimate-') || id.startsWith('crs-')
    || ['macron', 'attal', 'retailleau', 'brigitte', faction].some(f => id === `minor-${f}` || id.startsWith(`character-minor-${f}-`) || id === `character-${f}` || id.startsWith(`character-${f.replace(/_/g, '-')}-`))
    || !!style && id.includes(style.replace(/_/g, '-')) || isOutfitSheet(id, faction, style));
}

/** Dessin complet d’une image du boss final. */
export function drawBossMode(renderer, state, previous, alpha) {
  const { ctx, canvas, width, height } = renderer;
  const original = renderer.metrics, originalScreenX = renderer.screenX;
  const map = BOSS_MAPS[state.map_id], unitsWide = state.world.length;
  renderer.metrics = { ...original, groundY: height * map.ground_y_ratio, groundOffsetRatio: 0, characterHeight: original.characterHeight * 1.2, pixelsPerUnit: width / unitsWide };
  renderer.screenX = x => x * width / unitsWide;
  const m = renderer.metrics, hz = renderer.config.balance.simulation_architecture.fixed_tick_hz, time = (state.tick + alpha) / hz;
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0); ctx.imageSmoothingEnabled = true;
  // Tremblement : onde de choc de Macron, tampon qui tombe.
  const shock = state.boss.shockwave_tick != null ? (state.tick + alpha - state.boss.shockwave_tick) / hz : 9;
  const shake = reducedMotion() ? 0 : Math.max(0, 1 - shock / 0.35) * 7;
  if (shake) ctx.translate(Math.sin(time * 90) * shake, Math.cos(time * 77) * shake * 0.6);
  drawBackground(renderer, state);
  drawJupiterBack(renderer, state, previous, alpha);
  // Macron caché derrière le grand vase (redessiné sur lui) passe juste après le décor : le vase ne couvre ni l'hélicoptère ni personne.
  const heads = new Map(), tags = [];
  const hiddenMacron = state.stage === 'brigitte' && state.candidates.find(c => c.id === BOSS_IDS.macron && c.boss_hidden);
  if (hiddenMacron) heads.set(hiddenMacron.id, drawHiddenMacron(renderer, state, hiddenMacron, time));
  const heli = drawHelicopter(renderer, state, alpha);
  const olds = new Map([...(previous?.candidates || []), ...(previous?.temporary_units || [])].map(e => [e.id, e]));
  const entities = [...state.temporary_units, ...state.candidates].sort((a, b) => Number(!a.is_ko) - Number(!b.is_ko));
  for (const entity of entities) {
    if (entity.disappeared || entity.expired || entity.boss_hidden || entity.boss_aboard) continue;
    // Personnage qui sort de l’ombre d’une porte (ou y rentre) : fondu.
    const fade = entity.boss_alpha ?? 1;
    const old = olds.get(entity.id) || entity;
    const x = Math.abs(old.x - entity.x) > 3 ? entity.x : old.x + (entity.x - old.x) * alpha;
    const h = (old.combat?.height ?? 0) + ((entity.combat?.height ?? 0) - (old.combat?.height ?? 0)) * alpha;
    const support = state.platforms.length ? arenaSupportHeight(state, x, h) ?? Math.min(0, h) : 0;
    renderer.metrics = { ...m, groundY: m.groundY - support * m.characterHeight };
    // Le double de « En même temps » est un peu translucide… mais à peine.
    ctx.globalAlpha = fade * (entity.boss_double ? 0.9 : 1);
    const lanceur = entity.id === BOSS_IDS.macron && !entity.combat?.attack_id && !entity.combat?.stun_ticks && !entity.moving ? lanceurFrame(state) : null;
    if (lanceur == null || !drawSheetFrame(renderer, 'boss-macron-lanceur', MACRON_LANCEUR[lanceur], renderer.screenX(x), m.groundY - h * m.characterHeight, entity.facing || -1))
      drawStruck(renderer, { ...entity, x, combat: entity.combat && { ...entity.combat, height: Math.max(0, h - support) } }, renderer.screenX(x), state);
    ctx.globalAlpha = 1;
    renderer.metrics = m;
    const feetY = m.groundY - h * m.characterHeight;
    if (entity.id === BOSS_IDS.macron) drawGun(renderer, state, entity, renderer.screenX(x), feetY, lanceur != null);
    if (entity.role === 'CANDIDAT') heads.set(entity.id, { x: renderer.screenX(x), y: feetY - m.characterHeight * 1.12 });
    if (entity.role === 'CANDIDAT' && !entity.is_ko && fade > 0.5) tags.push([entity, renderer.screenX(x), feetY]);
  }
  // Étiquettes au-dessus des têtes : 3 secondes à la première apparition de chacun.
  if (state.phase === 'FIGHT') drawTags(renderer, state, tags, alpha);
  drawCombatEffects(renderer, state, false);
  const jupiterHead = drawJupiterFront(renderer, state, previous, alpha);
  if (jupiterHead) heads.set(BOSS_IDS.macron, jupiterHead);
  // Cris de combat et répliques des scènes, au-dessus de la tête de celui qui parle.
  const speakerHead = speaker => speaker === 'macron' && heli && state.boss.scene?.id === 'escape' && !heads.has(BOSS_IDS.macron) ? { x: heli.x - 20, y: heli.y - m.characterHeight * 0.9 }
    : heads.get(speaker === 'macron' ? BOSS_IDS.macron : BOSS_IDS.brigitte) ?? (speaker === 'macron' ? { x: renderer.screenX(BOSS_DOOR_X[state.map_id] ?? 20), y: m.groundY - m.characterHeight * 1.6 } : null);
  const shout = state.boss.shout && state.tick < state.boss.shout.until ? state.boss.shout : null;
  if (shout && state.phase === 'FIGHT') { const at = speakerHead(shout.speaker); if (at) drawShout(renderer, shout.text, at.x, at.y); }
  const scene = state.boss.scene;
  const line = scene?.lines.find(l => state.tick >= l.from && state.tick < l.to);
  if (line) { const at = speakerHead(line.speaker); if (at) drawShout(renderer, line.text, at.x, at.y); }
  // Changement de décor : fondu au noir.
  const black = screenFadeAt(state, state.tick + alpha);
  if (black > 0.001) { ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0); ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, black)})`; ctx.fillRect(0, 0, width, height); }
  renderer.metrics = original; renderer.screenX = originalScreenX;
}

// ——— Interface HTML ———

/** Barre de vie du boss, carte du joueur, bandeaux, reprises et écran de fin. */
export class BossModeDisplay {
  constructor(config, actions) {
    this.config = config; this.actions = actions;
    const game = document.getElementById('game') || document.body;
    this.layer = document.createElement('div'); this.layer.id = 'boss-layer'; this.layer.hidden = true;
    // Même bandeau que le Débat télé : le joueur à gauche, le boss à droite. Une seule barre de vie en trois sous-barres,
    // qui se vide d'un bloc de droite à gauche : la phase 1 est la partie droite, la phase 3 la partie gauche.
    this.layer.innerHTML = `<div class="boss-hud">
        <div class="boss-player"></div>
        <div class="debate-fighter boss-card" style="--fighter-color:#e2342e;--camp-color:#1f3b73" aria-label="Vie du boss">
          <span class="boss-portrait"></span>
          <div class="debate-fighter-name boss-title"><strong></strong></div><output></output>
          <div class="debate-fighter-hp boss-hp" role="img"><i data-segment="brigitte"><b></b></i><i data-segment="palais"><b></b></i><i data-segment="perron"><b></b></i></div>
        </div>
      </div>
      <button type="button" class="boss-pause-button" aria-label="Pause" hidden></button>
      <div class="boss-continues" aria-label="Reprises restantes"></div>
      <div class="boss-cinema" aria-hidden="true"><i></i><i></i></div>
      <div class="boss-banner" role="status" hidden></div>
      <section class="boss-result" hidden aria-label="Fin du boss final"></section>
      <div class="boss-credits" hidden aria-hidden="true"></div>`;
    game.append(this.layer);
    this.hpBar = this.layer.querySelector('.boss-hp'); this.segments = ['perron', 'palais', 'brigitte'].map(key => this.layer.querySelector(`.boss-hp [data-segment='${key}'] b`));
    this.title = this.layer.querySelector('.boss-title strong');
    this.player = this.layer.querySelector('.boss-player'); this.bossValue = this.layer.querySelector('.boss-card output'); this.bossPortrait = this.layer.querySelector('.boss-portrait'); this.bossCard = this.layer.querySelector('.boss-card'); this.continues = this.layer.querySelector('.boss-continues');
    this.banner = this.layer.querySelector('.boss-banner'); this.result = this.layer.querySelector('.boss-result');
    this.cinema = this.layer.querySelector('.boss-cinema'); this.credits = this.layer.querySelector('.boss-credits');
    this.result.addEventListener('click', event => { if (event.target.closest('[data-boss-action="summary"]')) this.actions.summary?.(); });
    // Pause : bouton entre les deux barres de vie (ou Échap, P), post-it du combat, abandon confirmé.
    this.pauseButton = this.layer.querySelector('.boss-pause-button');
    this.pauseButton.addEventListener('click', () => this.actions.pause?.());
    this.pause = new BossPause(this.layer, { resume: () => this.actions.resume?.(), abandon: () => this.actions.abandon?.() });
    this.reset();
  }
  reset() { this.pause?.hide(); if (this.pauseButton) this.pauseButton.hidden = true; this.signature = null; this.bannerKey = null; this.resultShown = false; this.lastStage = null; this.layer.hidden = true; this.result.hidden = true; this.result.replaceChildren(); this.banner.hidden = true; }
  /** Le générique de la fausse fin est-il à l'écran ? (pas de pause pendant ce temps : il suit sa propre horloge) */
  creditsShowing() { return !this.credits.hidden; }
  /** Affiche le bouton pause quand la pause est possible et pas déjà ouverte. */
  setPauseAvailable(on) { setHidden(this.pauseButton, !on); }
  hide() { this.reset(); clearTimeout(this.creditsTimer); this.creditsDone = null; this.credits.hidden = true; this.layer.classList.remove('credits-only'); }
  buildPlayer(state) {
    const fighter = state.candidates.find(c => c.id === state.local_candidate_id);
    const faction = this.config.prototype.presentation.factions[fighter.faction_id];
    this.player.innerHTML = `<div class="debate-fighter local" style="--fighter-color:${faction.color};--camp-color:${faction.color}">${portraitContent(fighter.faction_id)}<div class="debate-fighter-name"><strong></strong></div><output></output><div class="debate-fighter-hp"><i class="lag"></i><i class="life"></i></div><div class="debate-fighter-ultimate" title="Ultime"><i></i></div></div>`;
    this.player.querySelector('strong').textContent = faction.name;
    hydrateSelectionPortraits(this.player);
    this.playerParts = { life: this.player.querySelector('.life'), lag: this.player.querySelector('.lag'), value: this.player.querySelector('output'), ultimate: this.player.querySelector('.debate-fighter-ultimate i'), lagRatio: 1 };
  }
  update(state, elapsed = 0) {
    const hz = this.config.balance.simulation_architecture.fixed_tick_hz, b = state.boss;
    if (this.signature !== state.seed) { this.reset(); this.signature = state.seed; this.buildPlayer(state); this.title.textContent = ""; }
    setHidden(this.layer, false);
    // Macron coupe le générique au moment précis où il lance « … Pas si vite. ».
    if (this.creditsDone && b.scene?.id === 'intro' && b.scene.lines[0] && state.tick >= b.scene.lines[0].from) this.interruptCredits();
    for (const [i, key] of ['perron', 'palais', 'brigitte'].entries()) setStyle(this.segments[i], 'width', `${Math.max(0, b.segments[key]) * 100}%`);
    const brigitte = state.stage === 'brigitte' && state.phase !== 'OVER' && !b.heli;
    if (this.title.textContent !== (brigitte ? NAMES.brigitte : NAMES.macron)) {
      this.title.textContent = brigitte ? NAMES.brigitte : NAMES.macron;
      const holder = document.createElement('div'); holder.innerHTML = brigitte && BOSS_PORTRAITS.brigitte ? '<span class="select-portrait" data-portrait="brigitte"></span>' : portraitContent('macron');
      const portrait = holder.firstElementChild; this.bossPortrait.replaceWith(portrait); this.bossPortrait = portrait;
      hydrateSelectionPortraits(this.bossCard);
      this.bossCard.style.setProperty('--fighter-color', brigitte ? '#d23663' : '#e2342e');
    }
    const boss = state.candidates.find(c => c.id === (brigitte ? BOSS_IDS.brigitte : BOSS_IDS.macron));
    const bossValue = boss && state.stage !== 'brigitte' || brigitte ? String(Math.max(0, Math.ceil(boss?.debate_hp ?? 0))) : '';
    if (this.bossValue.textContent !== bossValue) this.bossValue.textContent = bossValue;
    setClass(this.hpBar, 'brigitte', brigitte);
    const fighter = state.candidates.find(c => c.id === state.local_candidate_id);
    const ratio = Math.max(0, fighter.debate_hp / fighter.debate_initial_hp), parts = this.playerParts;
    setStyle(parts.life, 'width', `${ratio * 100}%`);
    parts.lagRatio = Math.max(ratio, parts.lagRatio - elapsed * 0.45); setStyle(parts.lag, 'width', `${parts.lagRatio * 100}%`);
    const value = String(Math.ceil(fighter.debate_hp)); if (parts.value.textContent !== value) parts.value.textContent = value;
    setStyle(parts.ultimate, 'width', `${Math.min(1, fighter.special_charge / this.config.balance.special_charge.required_points) * 100}%`);
    // Un seul essai (continues = 0) : pas de cœurs à l’écran.
    const lives = this.config.balance.boss_macron.continues > 0 ? '♥'.repeat(b.continues_left + (state.phase === 'CONTINUE' ? 0 : 1)) : '';
    if (this.continues.textContent !== lives) { this.continues.textContent = lives; this.continues.setAttribute('aria-label', `${b.continues_left} reprise${b.continues_left > 1 ? 's' : ''} restante${b.continues_left > 1 ? 's' : ''}`); }
    setClass(this.cinema, 'on', state.phase === 'SCENE' && !!b.scene?.cinema);
    // Bandeau central.
    let text = null;
    if (b.scene?.id === 'defaite') text = fighter.ko_reason === 'FALL' ? 'CHUTE !' : 'K.O. !';
    if (b.scene?.id === 'escape' && state.tick - b.scene.started_tick < hz * 1.2) text = 'K.O. !';
    if (state.phase === 'FIGHT' && b.fight_started_tick != null && state.tick - b.fight_started_tick < hz * 1.1) text = { perron: 'PHASE 1', palais: 'PHASE 2', brigitte: 'PHASE 3' }[state.stage];
    if (state.phase === 'CONTINUE') text = fighter.ko_reason === 'FALL' ? 'CHUTE !' : 'K.O. !';
    if (state.phase === 'CONTINUE' && b.continue_tick - state.tick < hz * 1.3) text = `REPRISE · encore ${b.continues_left}`;
    if (text !== this.bannerKey) {
      this.bannerKey = text; this.banner.hidden = !text;
      if (text) { this.banner.textContent = text; this.banner.dataset.kind = /^PHASE/.test(text) ? 'fight' : /K\.O\.|CHUTE/.test(text) ? 'ko' : ''; if (!reducedMotion()) this.banner.animate([{ transform: 'translate(-50%, -50%) scale(1.8)', opacity: 0 }, { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,1.4,.4,1)' }); }
    }
    if (state.phase === 'OVER' && !this.resultShown && state.tick - b.finished_tick >= hz * 1.2) this.showResult(state);
  }
  showResult(state) {
    this.resultShown = true; this.banner.hidden = true;
    const won = state.boss.outcome === 'WON';
    // Titre court et médaillon de Macron (en couleur après la victoire, grisé et cadenassé sinon). Le déblocage s'affiche au bilan, comme pour les autres candidats.
    const panel = document.createElement('div'); panel.className = 'boss-result-panel';
    panel.dataset.won = String(won);
    panel.innerHTML = `<div class="boss-result-portrait">${portraitContent('macron')}<span class="boss-result-lock" aria-hidden="true">${won ? '' : '🔒'}</span></div><h2></h2>${won ? '<p class="boss-result-thanks">Merci d’avoir joué !</p>' : ''}<div class="boss-result-actions"><button class="debate-primary" data-boss-action="summary">Voir le bilan <span aria-hidden="true">➜</span></button></div>`;
    panel.querySelector('h2').textContent = won ? 'Victoire !' : state.boss.abandoned ? 'Combat abandonné' : 'Battu par Macron';
    hydrateSelectionPortraits(panel);
    this.result.replaceChildren(panel); this.result.hidden = false;
    panel.querySelector('button').focus({ preventScroll: true });
  }
  /** Fausse fin : le générique défile par-dessus la cour de l’Élysée, jusqu’à ce que Macron le coupe en plein défilement
   * avec « … Pas si vite. » (interruptCredits, appelé par update au début de cette réplique). */
  fakeEnding() {
    const credits = this.credits;
    this.layer.hidden = false;
    this.layer.classList.add('credits-only');
    credits.innerHTML = `<div class="boss-credits-roll"><h2>FIN</h2><p>Présidentielle 2027</p><p>Merci d’avoir joué !</p><p class="small">Le nouveau président entre à l’Élysée…</p></div>`;
    credits.classList.remove('stopped');
    credits.hidden = false;
    return new Promise(resolve => {
      this.creditsDone = resolve;
      // Filet de sécurité si la réplique n’arrive jamais (onglet en arrière-plan…).
      this.creditsTimer = setTimeout(() => this.interruptCredits(), 9000);
    });
  }
  /** « … Pas si vite. » : le générique se fige d’un coup, se brouille, puis disparaît. */
  interruptCredits() {
    if (!this.creditsDone) return;
    const credits = this.credits, done = this.creditsDone;
    this.creditsDone = null; clearTimeout(this.creditsTimer);
    credits.classList.add('stopped');
    setTimeout(() => { credits.hidden = true; credits.classList.remove('stopped'); this.layer.classList.remove('credits-only'); done(); }, reducedMotion() ? 150 : 450);
  }
}
