// Boss final Macron : dessin des trois décors, du flashball, du tampon 49.3, de l’hélicoptère,
// et interface HTML (barre de vie du boss, répliques, reprises, écran de fin).
// Décors et personnages du boss sont dessinés au canevas en attendant leurs illustrations.
import { drawCombatEffects } from '../effets/combat-effects.js';
import { arenaSupportHeight } from '../debat/debate-arenas.js';
import { portraitContent, hydrateSelectionPortraits } from '../debat/debate-selection.js';
import { setClass, setHidden, setStyle } from '../interface/dom-updates.js';
import { BOSS_DOOR_X, BOSS_FACTIONS, BOSS_IDS, BOSS_MAPS } from '../../simulation/boss-macron.js';

const IMPACT = "Impact, 'Arial Black', sans-serif";
const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// Brigitte n’a pas encore de portrait de sélection : celui de Macron en attendant.
const BOSS_PORTRAITS = { brigitte: false };
const NAMES = { macron: 'Macron', brigitte: 'Brigitte Macron' };

/** Macron et Brigitte n’existent pas en campagne : leurs couleurs rejoignent celles des candidats. */
export function ensureBossFactions(config) {
  const factions = config.prototype.presentation.factions;
  for (const [id, faction] of Object.entries(BOSS_FACTIONS)) factions[id] ??= { name: faction.name, symbol: faction.symbol, color: faction.color };
}

// ——— Décors ———

function sky(ctx, w, h, top, bottom) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, top); g.addColorStop(1, bottom);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}
/** Façade de pierre claire : fenêtres hautes à balustres, pilastres, corniche et drapeau. */
function facade(renderer, left, top, bottom, doorX, time, { closeUp = false } = {}) {
  const { ctx, width: w } = renderer, ink = '#3b3226';
  const stone = ctx.createLinearGradient(0, top, 0, bottom);
  stone.addColorStop(0, '#f1e9d8'); stone.addColorStop(1, '#d9ceb7');
  ctx.fillStyle = stone; ctx.fillRect(left, top, w - left, bottom - top);
  // Corniche et toit d’ardoise.
  ctx.fillStyle = '#5d6a78'; ctx.fillRect(left - 6, top - (bottom - top) * 0.12, w - left + 12, (bottom - top) * 0.12);
  ctx.fillStyle = '#c8bca3'; ctx.fillRect(left - 10, top - 6, w - left + 20, 10);
  ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.strokeRect(left - 10, top - 6, w - left + 20, 10);
  // Drapeau au sommet, qui ondule.
  const fx = doorX, fy = top - (bottom - top) * 0.12;
  ctx.fillStyle = '#4a4036'; ctx.fillRect(fx - 2, fy - 70, 4, 70);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = ['#2a4fb5', '#f7f5ef', '#d8323f'][i];
    ctx.beginPath();
    for (let k = 0; k <= 8; k++) { const x = fx + 2 + i * 16 + k * 2, y = fy - 68 + Math.sin(time * 4 + (i * 16 + k * 2) * 0.12) * 3; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    for (let k = 8; k >= 0; k--) { const x = fx + 2 + i * 16 + k * 2, y = fy - 38 + Math.sin(time * 4 + (i * 16 + k * 2) * 0.12) * 3; ctx.lineTo(x, y); }
    ctx.closePath(); ctx.fill();
  }
  // Fenêtres régulières, la porte au centre.
  const bay = closeUp ? 150 : 96, winW = bay * 0.46, winH = (bottom - top) * 0.5;
  for (let x = doorX - Math.ceil((doorX - left) / bay) * bay; x < w + bay; x += bay) {
    if (Math.abs(x - doorX) < bay * 0.6 || x - winW / 2 < left + 6) continue;
    ctx.fillStyle = '#e6dcc6'; ctx.fillRect(x - bay / 2 + 4, top, 6, bottom - top);
    const wy = top + (bottom - top) * 0.18;
    ctx.fillStyle = '#2f3c4c'; ctx.fillRect(x - winW / 2, wy, winW, winH);
    ctx.fillStyle = '#5f7a93'; ctx.fillRect(x - winW / 2 + 4, wy + 4, winW / 2 - 6, winH - 8); ctx.fillRect(x + 2, wy + 4, winW / 2 - 6, winH - 8);
    ctx.fillStyle = '#f7f1e2'; ctx.fillRect(x - winW / 2 - 6, wy - 10, winW + 12, 8);
    ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.strokeRect(x - winW / 2, wy, winW, winH);
    // Balustrade sous la fenêtre.
    ctx.fillStyle = '#efe6d2'; ctx.fillRect(x - winW / 2 - 4, wy + winH, winW + 8, 14);
    ctx.strokeStyle = '#b8ab90'; ctx.lineWidth = 1.5;
    for (let b = x - winW / 2; b <= x + winW / 2; b += 7) { ctx.beginPath(); ctx.moveTo(b, wy + winH + 2); ctx.lineTo(b, wy + winH + 12); ctx.stroke(); }
  }
}
/** Porte d’honneur et sa marquise de verre. */
function door(renderer, x, floorY, height, open = 0) {
  const { ctx } = renderer, w = height * 0.62, ink = '#2d241b';
  ctx.fillStyle = '#efe6d2'; ctx.fillRect(x - w / 2 - 14, floorY - height - 16, w + 28, height + 16);
  ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.strokeRect(x - w / 2 - 14, floorY - height - 16, w + 28, height + 16);
  ctx.fillStyle = '#121418'; ctx.fillRect(x - w / 2, floorY - height, w, height);
  // Battants : ils s’écartent quand quelqu’un sort.
  const leaf = w / 2 * (1 - open * 0.75);
  for (const side of [-1, 1]) {
    const lx = side < 0 ? x - w / 2 : x + w / 2 - leaf;
    ctx.fillStyle = '#4a2f1f'; ctx.fillRect(lx, floorY - height, leaf, height);
    ctx.fillStyle = '#8fa8bd88'; ctx.fillRect(lx + leaf * 0.18, floorY - height * 0.92, leaf * 0.64, height * 0.55);
    ctx.strokeStyle = '#c9a24c'; ctx.lineWidth = 2; ctx.strokeRect(lx + 2, floorY - height + 2, leaf - 4, height - 4);
  }
  // Marquise : auvent de verre en éventail, armature noire.
  const my = floorY - height - 26, mw = w * 1.9;
  ctx.fillStyle = '#9fc1d655'; ctx.strokeStyle = '#1d1f24'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(x - mw / 2, my + 18); ctx.lineTo(x - w / 2, my - 6); ctx.lineTo(x + w / 2, my - 6); ctx.lineTo(x + mw / 2, my + 18); ctx.closePath(); ctx.fill(); ctx.stroke();
  for (let k = -4; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(x + k * w / 8, my - 6); ctx.lineTo(x + k * mw / 8, my + 18); ctx.stroke(); }
}
/** Marches et palier de pierre, avec le tapis rouge. */
function stoneSteps(renderer, state) {
  const { ctx, metrics: m } = renderer;
  for (const p of [...state.platforms].sort((a, b) => b.height - a.height)) {
    const top = m.groundY - p.height * m.characterHeight, x0 = renderer.screenX(p.x - p.half_width), x1 = renderer.screenX(p.x + p.half_width) + (p.id === 'palier' ? 40 : 0);
    const g = ctx.createLinearGradient(0, top, 0, m.groundY);
    g.addColorStop(0, '#e5dcc7'); g.addColorStop(1, '#bfb398');
    ctx.fillStyle = g; ctx.fillRect(x0, top, x1 - x0, m.groundY - top + 4);
    ctx.fillStyle = '#f6f0e2'; ctx.fillRect(x0 - 4, top - 4, x1 - x0 + 8, 9);
    ctx.strokeStyle = '#6e6250'; ctx.lineWidth = 2; ctx.strokeRect(x0 - 4, top - 4, x1 - x0 + 8, 9);
    // Tapis rouge.
    ctx.fillStyle = '#b3162b'; ctx.fillRect(x0 + 6, top - 4, x1 - x0 - 12, 5);
  }
}
function gravel(renderer, y, h, tone = '#cdbf9e') {
  const { ctx, width: w } = renderer;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, tone); g.addColorStop(1, '#a8987a');
  ctx.fillStyle = g; ctx.fillRect(0, y, w, h);
  ctx.fillStyle = '#00000014';
  for (let i = 0; i < 90; i++) { const r = ((i * 2654435761) >>> 0) / 4294967296, q = ((i * 40503) % 997) / 997; ctx.fillRect(r * w, y + 6 + q * (h - 8), 3, 2); }
}

function drawPerron(renderer, state, time) {
  const { ctx, width: w, metrics: m } = renderer;
  sky(ctx, w, m.groundY, '#6f9bd1', '#f3d7b2');
  const doorX = renderer.screenX(BOSS_DOOR_X.perron), left = renderer.screenX(14.2);
  facade(renderer, left, m.groundY * 0.28, m.groundY - 1.5 * m.characterHeight, doorX, time);
  // Grille d’entrée à gauche, pointes dorées.
  ctx.strokeStyle = '#191b1f'; ctx.lineWidth = 3;
  const gateTop = m.groundY - m.characterHeight * 1.9;
  for (let x = 6; x < renderer.screenX(5.4); x += 13) { ctx.beginPath(); ctx.moveTo(x, m.groundY); ctx.lineTo(x, gateTop); ctx.stroke(); ctx.fillStyle = '#d6a93c'; ctx.beginPath(); ctx.moveTo(x - 4, gateTop); ctx.lineTo(x, gateTop - 10); ctx.lineTo(x + 4, gateTop); ctx.fill(); }
  ctx.fillRect(0, gateTop + 10, renderer.screenX(5.4), 4); ctx.fillStyle = '#191b1f'; ctx.fillRect(0, gateTop + 10, renderer.screenX(5.4), 4);
  // Lampadaires de la cour.
  for (const ux of [7.2, 11]) {
    const x = renderer.screenX(ux);
    ctx.fillStyle = '#1f2125'; ctx.fillRect(x - 2.5, m.groundY - m.characterHeight * 1.7, 5, m.characterHeight * 1.7);
    ctx.fillStyle = '#ffeaa8'; ctx.beginPath(); ctx.arc(x, m.groundY - m.characterHeight * 1.75, 9, 0, Math.PI * 2); ctx.fill();
  }
  gravel(renderer, m.groundY, renderer.height - m.groundY);
  door(renderer, doorX, m.groundY - 1.5 * m.characterHeight, m.characterHeight * 1.25, state.boss.scene?.id === 'intro' ? 1 : 0);
  stoneSteps(renderer, state);
}
function drawPalais(renderer, state, time) {
  const { ctx, width: w, height: h, metrics: m } = renderer;
  // Murs blanc et or, grandes glaces, rideaux pourpres, lustre.
  sky(ctx, w, m.groundY, '#f6efdf', '#e4d6b9');
  ctx.strokeStyle = '#c9a24c'; ctx.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const x = w * (0.08 + i * 0.17), pw = w * 0.12, top = m.groundY * 0.18, bottom = m.groundY - 18;
    ctx.strokeRect(x, top, pw, bottom - top);
    if (i % 2) { const g = ctx.createLinearGradient(x, top, x + pw, bottom); g.addColorStop(0, '#c9dbe6'); g.addColorStop(1, '#8aa4b6'); ctx.fillStyle = g; ctx.fillRect(x + 6, top + 6, pw - 12, bottom - top - 12); }
  }
  for (const x of [0, w - w * 0.06]) {
    ctx.fillStyle = '#7d1230'; ctx.fillRect(x, 0, w * 0.06, m.groundY);
    ctx.fillStyle = '#a61f45'; for (let k = 0; k < 4; k++) ctx.fillRect(x + k * w * 0.015, 0, w * 0.006, m.groundY);
  }
  ctx.fillStyle = '#c9a24c'; ctx.fillRect(0, m.groundY * 0.1, w, 8);
  // Lustre.
  const cx = w / 2, cy = m.groundY * 0.2 + Math.sin(time) * 2;
  ctx.strokeStyle = '#a7832f'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, cy); ctx.stroke();
  ctx.fillStyle = '#e8c66a'; ctx.beginPath(); ctx.ellipse(cx, cy, 70, 16, 0, 0, Math.PI * 2); ctx.fill();
  for (let k = -3; k <= 3; k++) { ctx.fillStyle = '#fff6cf'; ctx.beginPath(); ctx.arc(cx + k * 20, cy - 12, 5, 0, Math.PI * 2); ctx.fill(); }
  // Portes latérales : entrées d’Attal (gauche) et de Retailleau (droite).
  for (const x of [renderer.screenX(1.2), renderer.screenX(26.8)]) {
    ctx.fillStyle = '#efe4c8'; ctx.fillRect(x - 34, m.groundY - m.characterHeight * 1.5, 68, m.characterHeight * 1.5);
    ctx.fillStyle = '#5a3a22'; ctx.fillRect(x - 26, m.groundY - m.characterHeight * 1.4, 52, m.characterHeight * 1.4);
    ctx.strokeStyle = '#c9a24c'; ctx.strokeRect(x - 26, m.groundY - m.characterHeight * 1.4, 52, m.characterHeight * 1.4);
  }
  // Parquet à chevrons et tapis rouge.
  ctx.fillStyle = '#9a6a3c'; ctx.fillRect(0, m.groundY, w, h - m.groundY);
  ctx.strokeStyle = '#7a4f2a'; ctx.lineWidth = 1.5;
  for (let x = -40; x < w + 40; x += 26) { ctx.beginPath(); ctx.moveTo(x, m.groundY); ctx.lineTo(x + 20, h); ctx.moveTo(x + 13, m.groundY); ctx.lineTo(x - 7, h); ctx.stroke(); }
  ctx.fillStyle = '#b3162b'; ctx.fillRect(0, m.groundY + 6, w, (h - m.groundY) * 0.36);
  ctx.fillStyle = '#d6a93c'; ctx.fillRect(0, m.groundY + 6, w, 3); ctx.fillRect(0, m.groundY + 6 + (h - m.groundY) * 0.36, w, 3);
}
function drawPerronHaut(renderer, state, time) {
  const { ctx, width: w, height: h, metrics: m } = renderer;
  sky(ctx, w, h, '#5d86c4', '#f2c99a');
  const doorX = renderer.screenX(BOSS_DOOR_X.perron_haut);
  facade(renderer, 0, m.groundY * 0.18, m.groundY, doorX, time, { closeUp: true });
  const open = state.boss.heli || state.boss.scene?.id === 'brigitte' ? 1 : 0;
  door(renderer, doorX, m.groundY, m.characterHeight * 1.35, open);
  // Le perron : une dalle de pierre ; de chaque côté, la cour, loin en contrebas.
  const p = state.platforms[0], x0 = renderer.screenX(p.x - p.half_width), x1 = renderer.screenX(p.x + p.half_width);
  ctx.fillStyle = '#00000030'; ctx.fillRect(0, m.groundY, w, h - m.groundY);
  for (const [a, b] of [[0, x0], [x1, w]]) {
    const g = ctx.createLinearGradient(0, m.groundY, 0, h);
    g.addColorStop(0, '#8d806a'); g.addColorStop(1, '#4b4234');
    ctx.fillStyle = g; ctx.fillRect(a, m.groundY + 22, b - a, h - m.groundY);
  }
  const slab = ctx.createLinearGradient(0, m.groundY, 0, h);
  slab.addColorStop(0, '#efe7d4'); slab.addColorStop(1, '#a99c80');
  ctx.fillStyle = slab; ctx.fillRect(x0, m.groundY, x1 - x0, h - m.groundY);
  ctx.fillStyle = '#f7f1e3'; ctx.fillRect(x0 - 5, m.groundY - 4, x1 - x0 + 10, 10);
  ctx.strokeStyle = '#6e6250'; ctx.lineWidth = 2; ctx.strokeRect(x0 - 5, m.groundY - 4, x1 - x0 + 10, 10);
  ctx.fillStyle = '#b3162b'; ctx.fillRect(x0 + 10, m.groundY - 4, x1 - x0 - 20, 5);
  // Bords : marches qui plongent vers la cour.
  ctx.strokeStyle = '#8a7c63'; ctx.lineWidth = 2;
  for (let k = 1; k < 6; k++) { const y = m.groundY + k * (h - m.groundY) / 6; ctx.beginPath(); ctx.moveTo(x0 - k * 6, y); ctx.lineTo(x0, y); ctx.moveTo(x1, y); ctx.lineTo(x1 + k * 6, y); ctx.stroke(); }
}

/** Phase 3 : Macron reste à l’écran, caché derrière un grand vase près de la porte ; il en sort la tête de temps en temps. */
function drawHiddenMacron(renderer, state, macron, time) {
  const { ctx, metrics: m } = renderer;
  const x = renderer.screenX(BOSS_DOOR_X.perron_haut + 1.7), feetY = m.groundY, ch = m.characterHeight;
  const potTop = feetY - ch * 0.6, potW = ch * 0.58;
  // Coup d’œil : il se relève par moments, sinon seuls ses cheveux dépassent.
  const cycle = (time % 3) / 3, peek = cycle < 0.5 ? 0 : Math.sin((cycle - 0.5) / 0.5 * Math.PI);
  const sink = (1 - peek) * ch * 0.28;
  ctx.save();
  ctx.beginPath(); ctx.rect(x - ch, 0, ch * 2, potTop + 2); ctx.clip();
  renderer.metrics = { ...m, groundY: feetY + sink };
  renderer.drawPerson({ ...macron, boss_hidden: false, is_ko: false, x: BOSS_DOOR_X.perron_haut + 1.7, facing: -1, moving: false, combat: { ...macron.combat, height: 0, stun_ticks: 0, attack_id: null } }, x, state);
  renderer.metrics = m;
  ctx.restore();
  // Le grand vase de pierre.
  const g = ctx.createLinearGradient(x - potW / 2, 0, x + potW / 2, 0);
  g.addColorStop(0, '#cfc4ab'); g.addColorStop(0.45, '#f3ecdb'); g.addColorStop(1, '#a59877');
  ctx.fillStyle = g; ctx.strokeStyle = '#6e6250'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x - potW / 2, potTop); ctx.lineTo(x + potW / 2, potTop);
  ctx.quadraticCurveTo(x + potW * 0.42, feetY - ch * 0.2, x + potW * 0.22, feetY); ctx.lineTo(x - potW * 0.22, feetY);
  ctx.quadraticCurveTo(x - potW * 0.42, feetY - ch * 0.2, x - potW / 2, potTop); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#e8dfca'; ctx.fillRect(x - potW * 0.56, potTop - 4, potW * 1.12, 9); ctx.strokeRect(x - potW * 0.56, potTop - 4, potW * 1.12, 9);
}

const TAG_NAMES = { [BOSS_IDS.macron]: 'BOSS · Macron', [BOSS_IDS.double]: 'BOSS · Macron', [BOSS_IDS.attal]: 'Attal', [BOSS_IDS.retailleau]: 'Retailleau', [BOSS_IDS.brigitte]: 'BOSS · Brigitte' };
function drawTags(renderer, state, tags) {
  const { ctx, metrics: m, config } = renderer, placed = [];
  ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const [fighter, feetX, feetY] of tags.sort((a, b) => a[1] - b[1])) {
    const local = fighter.id === state.local_candidate_id;
    const faction = config.prototype.presentation.factions[fighter.faction_id];
    const text = local ? `VOUS · ${faction?.name ?? ''}` : TAG_NAMES[fighter.id] ?? faction?.name ?? '';
    const width = ctx.measureText(text).width + 14;
    const x = Math.max(width / 2 + 4, Math.min(renderer.width - width / 2 - 4, feetX));
    let y = feetY - m.characterHeight * 1.08;
    while (placed.some(p => Math.abs(p.x - x) < (p.width + width) / 2 + 2 && Math.abs(p.y - y) < 20)) y -= 21;
    placed.push({ x, y, width });
    ctx.fillStyle = local ? '#ffe275' : '#0b1030dd'; ctx.fillRect(x - width / 2, y - 9, width, 18);
    ctx.fillStyle = local ? faction?.color ?? '#fff' : fighter.faction_id === 'brigitte' ? '#d23663' : '#e2342e'; ctx.fillRect(x - width / 2, y + 7, width, 3);
    ctx.fillStyle = local ? '#14162e' : '#ffffff'; ctx.fillText(text, x, y);
  }
}

// ——— Effets du boss ———

function drawGun(renderer, state, macron, x, feetY) {
  const { ctx, metrics: m } = renderer, gun = state.boss.gun;
  if (!gun || state.stage !== 'perron' || macron.combat?.attack_id || state.phase !== 'FIGHT') return;
  const dir = macron.facing || -1, hand = { x: x + dir * m.characterHeight * 0.3, y: feetY - m.characterHeight * 0.62 };
  ctx.save();
  ctx.fillStyle = '#1e1f22'; ctx.strokeStyle = '#0c0c0d'; ctx.lineWidth = 2;
  ctx.translate(hand.x, hand.y); ctx.scale(dir, 1);
  ctx.beginPath(); ctx.roundRect(-8, -6, 34, 11, 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ff9d2e'; ctx.fillRect(24, -4, 6, 7);
  ctx.fillStyle = '#1e1f22'; ctx.fillRect(-2, 4, 7, 10);
  ctx.restore();
  if (!gun.firing || gun.aim_x == null) return;
  const muzzle = { x: hand.x + dir * 30, y: hand.y - 1 };
  const target = { x: renderer.screenX(gun.aim_x), y: m.groundY - m.characterHeight * gun.aim_height };
  const locked = gun.lock_tick != null && state.tick >= gun.lock_tick;
  ctx.strokeStyle = locked ? '#ff2340' : '#ff234099'; ctx.lineWidth = locked ? 2.5 : 1.5;
  ctx.beginPath(); ctx.moveTo(muzzle.x, muzzle.y); ctx.lineTo(target.x, target.y); ctx.stroke();
  const blink = locked && Math.floor(state.tick / 2) % 2;
  ctx.fillStyle = blink ? '#ffffff' : '#ff2340'; ctx.beginPath(); ctx.arc(target.x, target.y, locked ? 7 : 5, 0, Math.PI * 2); ctx.fill();
}
/** Brigitte charge sa baffe : sa main brille de plus en plus. */
function drawSlapCharge(renderer, state, brigitte, x, feetY) {
  const slap = state.boss.slap;
  if (!slap || slap.phase !== 'windup') return;
  const { ctx, metrics: m } = renderer, hz = renderer.config.balance.simulation_architecture.fixed_tick_hz;
  const k = Math.min(1, (state.tick - slap.start) / (renderer.config.balance.boss_macron.slap.windup_seconds * hz));
  const hx = x - slap.direction * m.characterHeight * 0.22, hy = feetY - m.characterHeight * 0.95;
  const glow = ctx.createRadialGradient(hx, hy, 2, hx, hy, 14 + k * 26);
  glow.addColorStop(0, '#fffbe0'); glow.addColorStop(0.4, '#ffcf3acc'); glow.addColorStop(1, '#ff7a1a00');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(hx, hy, 14 + k * 26, 0, Math.PI * 2); ctx.fill();
}
function drawHelicopter(renderer, state, alpha) {
  const heli = state.boss.heli;
  if (!heli) return null;
  const { ctx, metrics: m, width: w } = renderer, hz = renderer.config.balance.simulation_architecture.fixed_tick_hz;
  const t = (state.tick + alpha - heli.start) / hz;
  const hover = m.groundY - m.characterHeight * 0.15;
  let x = renderer.screenX(heli.x), y = hover;
  if (t < 2) y = hover - (1 - t / 2) ** 2 * m.groundY * 1.2;
  if (t > 5.2) { const u = t - 5.2; y = hover - u * u * 60; x += u * u * 90; }
  const s = m.characterHeight / 100;
  ctx.save(); ctx.translate(x, y + Math.sin(t * 9) * 2); ctx.scale(s, s);
  // Fuselage bleu nuit, cocarde, patins.
  ctx.fillStyle = '#1d2b4f'; ctx.strokeStyle = '#0d1020'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(0, -55, 78, 42, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(60, -70); ctx.lineTo(190, -80); ctx.lineTo(190, -62); ctx.lineTo(60, -40); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#9cc9e6'; ctx.beginPath(); ctx.ellipse(-38, -62, 30, 22, -0.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  for (const [r, c] of [[13, '#d8323f'], [9, '#f7f5ef'], [5, '#2a4fb5']]) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(20, -50, r, 0, Math.PI * 2); ctx.fill(); }
  ctx.strokeStyle = '#222'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-60, 0); ctx.lineTo(50, 0); ctx.moveTo(-40, -15); ctx.lineTo(-40, 0); ctx.moveTo(30, -15); ctx.lineTo(30, 0); ctx.stroke();
  // Rotors.
  const spin = Math.cos(t * 40) * 150;
  ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-spin, -102); ctx.lineTo(spin, -102); ctx.stroke();
  ctx.fillStyle = '#222'; ctx.fillRect(-6, -104, 12, 10);
  ctx.save(); ctx.translate(190, -72); ctx.rotate(t * 30); ctx.fillRect(-20, -3, 40, 6); ctx.restore();
  ctx.restore();
  return { x, y };
}
/** Petite bulle de cri au-dessus de celui qui parle. */
function drawShout(renderer, text, x, y) {
  const { ctx } = renderer;
  ctx.font = `900 18px ${IMPACT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 22;
  const bx = Math.max(w / 2 + 6, Math.min(renderer.width - w / 2 - 6, x));
  ctx.fillStyle = '#fffdf3'; ctx.strokeStyle = '#1a1715'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(bx - w / 2, y - 34, w, 30, 10); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - 6, y - 5); ctx.lineTo(x, y + 6); ctx.lineTo(x + 6, y - 5); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#1a1715'; ctx.fillText(text, bx, y - 19);
}

/** Images à charger : planches des candidats du boss (Attal, Retailleau, le joueur), CRS et ultimes. */
export function bossAssetIds(manifest, faction, style) {
  return Object.keys(manifest).filter(id => id.startsWith('ultimate-') || id.startsWith('character-ultimate-') || id.startsWith('crs-')
    || ['macron', 'attal', 'retailleau', faction].some(f => id === `minor-${f}` || id.startsWith(`character-minor-${f}-`) || id === `character-${f}` || id.startsWith(`character-${f.replace(/_/g, '-')}-`))
    || !!style && id.includes(style.replace(/_/g, '-')));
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
  if (state.map_id === 'perron') drawPerron(renderer, state, time);
  else if (state.map_id === 'palais') drawPalais(renderer, state, time);
  else drawPerronHaut(renderer, state, time);
  const heli = drawHelicopter(renderer, state, alpha);
  const olds = new Map([...(previous?.candidates || []), ...(previous?.temporary_units || [])].map(e => [e.id, e]));
  const entities = [...state.temporary_units, ...state.candidates].sort((a, b) => Number(!a.is_ko) - Number(!b.is_ko));
  const heads = new Map(), tags = [];
  for (const entity of entities) {
    if (entity.boss_hidden && entity.id === BOSS_IDS.macron && state.stage === 'brigitte') { drawHiddenMacron(renderer, state, entity, time); heads.set(entity.id, { x: renderer.screenX(BOSS_DOOR_X.perron_haut + 1.7), y: m.groundY - m.characterHeight * 0.95 }); continue; }
    if (entity.disappeared || entity.expired || entity.boss_hidden || entity.boss_aboard) continue;
    const old = olds.get(entity.id) || entity;
    const x = Math.abs(old.x - entity.x) > 3 ? entity.x : old.x + (entity.x - old.x) * alpha;
    const h = (old.combat?.height ?? 0) + ((entity.combat?.height ?? 0) - (old.combat?.height ?? 0)) * alpha;
    const support = state.platforms.length ? arenaSupportHeight(state, x, h) ?? Math.min(0, h) : 0;
    renderer.metrics = { ...m, groundY: m.groundY - support * m.characterHeight };
    // Le double de « En même temps » est un peu translucide… mais à peine.
    if (entity.boss_double) ctx.globalAlpha = 0.9;
    renderer.drawPerson({ ...entity, x, combat: entity.combat && { ...entity.combat, height: Math.max(0, h - support) } }, renderer.screenX(x), state);
    ctx.globalAlpha = 1;
    renderer.metrics = m;
    const feetY = m.groundY - h * m.characterHeight;
    if (entity.id === BOSS_IDS.macron) drawGun(renderer, state, entity, renderer.screenX(x), feetY);
    if (entity.id === BOSS_IDS.brigitte) drawSlapCharge(renderer, state, entity, renderer.screenX(x), feetY);
    if (entity.role === 'CANDIDAT') heads.set(entity.id, { x: renderer.screenX(x), y: feetY - m.characterHeight * 1.12 });
    if (entity.role === 'CANDIDAT' && !entity.is_ko) tags.push([entity, renderer.screenX(x), feetY]);
  }
  // Étiquettes au-dessus des têtes, comme au Débat télé (pendant le combat seulement).
  if (state.phase === 'FIGHT') drawTags(renderer, state, tags);
  drawCombatEffects(renderer, state, false);
  // Cris de combat et répliques des scènes, au-dessus de la tête de celui qui parle.
  const speakerHead = speaker => speaker === 'macron' && heli && state.boss.scene?.id === 'escape' && !heads.has(BOSS_IDS.macron) ? { x: heli.x - 20, y: heli.y - m.characterHeight * 0.9 }
    : heads.get(speaker === 'macron' ? BOSS_IDS.macron : BOSS_IDS.brigitte) ?? (speaker === 'macron' ? { x: renderer.screenX(BOSS_DOOR_X[state.map_id] ?? 20), y: m.groundY - m.characterHeight * 1.6 } : null);
  const shout = state.boss.shout && state.tick < state.boss.shout.until ? state.boss.shout : null;
  if (shout && state.phase === 'FIGHT') { const at = speakerHead(shout.speaker); if (at) drawShout(renderer, shout.text, at.x, at.y); }
  // Fuite : « On se reverra ! » reste affiché jusqu’au départ de l’hélicoptère.
  const scene = state.boss.scene, escaping = scene?.id === 'escape';
  const line = escaping ? (state.boss.heli && (state.tick - state.boss.heli.start) / hz > 3.6 ? scene.lines[0] : null) : scene?.lines.find(l => state.tick >= l.from && state.tick < l.to);
  if (line) { const at = speakerHead(line.speaker); if (at) drawShout(renderer, line.text, at.x, at.y); }
  renderer.metrics = original; renderer.screenX = originalScreenX;
}

// ——— Interface HTML ———

/** Barre de vie du boss, carte du joueur, bandeaux, reprises et écran de fin. */
export class BossModeDisplay {
  constructor(config, actions) {
    this.config = config; this.actions = actions;
    const game = document.getElementById('game') || document.body;
    this.layer = document.createElement('div'); this.layer.id = 'boss-layer'; this.layer.hidden = true;
    // Même bandeau que le Débat télé : le joueur à gauche, le boss à droite (sa barre de vie est coupée en trois phases).
    this.layer.innerHTML = `<div class="boss-hud">
        <div class="boss-player"></div>
        <div class="debate-fighter boss-card" style="--fighter-color:#e2342e;--camp-color:#1f3b73" aria-label="Vie du boss">
          <span class="boss-portrait"></span>
          <div class="debate-fighter-name boss-title"><strong></strong><small></small></div><output></output>
          <div class="debate-fighter-hp boss-hp" role="img"><i data-segment="perron"><b></b></i><i data-segment="palais"><b></b></i><i data-segment="brigitte"><b></b></i></div>
          <div class="boss-hp-labels" aria-hidden="true"><span>Le perron</span><span>Le palais</span><span>Brigitte</span></div>
        </div>
      </div>
      <div class="boss-continues" aria-label="Reprises restantes"></div>
      <div class="boss-cinema" aria-hidden="true"><i></i><i></i></div>
      <div class="boss-banner" role="status" hidden></div>
      <section class="boss-result" hidden aria-label="Fin du boss final"></section>
      <div class="boss-credits" hidden aria-hidden="true"></div>`;
    game.append(this.layer);
    this.hpBar = this.layer.querySelector('.boss-hp'); this.segments = [...this.layer.querySelectorAll('.boss-hp b')];
    this.title = this.layer.querySelector('.boss-title strong'); this.subtitle = this.layer.querySelector('.boss-title small');
    this.player = this.layer.querySelector('.boss-player'); this.bossValue = this.layer.querySelector('.boss-card output'); this.bossPortrait = this.layer.querySelector('.boss-portrait'); this.bossCard = this.layer.querySelector('.boss-card'); this.continues = this.layer.querySelector('.boss-continues');
    this.banner = this.layer.querySelector('.boss-banner'); this.result = this.layer.querySelector('.boss-result');
    this.cinema = this.layer.querySelector('.boss-cinema'); this.credits = this.layer.querySelector('.boss-credits');
    this.result.addEventListener('click', event => { if (event.target.closest('[data-boss-action="summary"]')) this.actions.summary?.(); });
    this.reset();
  }
  reset() { this.signature = null; this.bannerKey = null; this.resultShown = false; this.lastStage = null; this.layer.hidden = true; this.result.hidden = true; this.result.replaceChildren(); this.banner.hidden = true; this.credits.hidden = true; }
  hide() { this.reset(); }
  buildPlayer(state) {
    const fighter = state.candidates.find(c => c.id === state.local_candidate_id);
    const faction = this.config.prototype.presentation.factions[fighter.faction_id];
    this.player.innerHTML = `<div class="debate-fighter local" style="--fighter-color:${faction.color};--camp-color:${faction.color}">${portraitContent(fighter.faction_id)}<div class="debate-fighter-name"><strong></strong><small>Président élu</small></div><output></output><div class="debate-fighter-hp"><i class="lag"></i><i class="life"></i></div><div class="debate-fighter-ultimate" title="Ultime"><i></i></div></div>`;
    this.player.querySelector('strong').textContent = faction.name;
    hydrateSelectionPortraits(this.player);
    this.playerParts = { life: this.player.querySelector('.life'), lag: this.player.querySelector('.lag'), value: this.player.querySelector('output'), ultimate: this.player.querySelector('.debate-fighter-ultimate i'), lagRatio: 1 };
  }
  update(state, elapsed = 0) {
    const hz = this.config.balance.simulation_architecture.fixed_tick_hz, b = state.boss;
    if (this.signature !== state.seed) { this.reset(); this.signature = state.seed; this.buildPlayer(state); this.title.textContent = ""; }
    setHidden(this.layer, false);
    for (const [i, key] of ['perron', 'palais', 'brigitte'].entries()) setStyle(this.segments[i], 'width', `${Math.max(0, b.segments[key]) * 100}%`);
    const brigitte = state.stage === 'brigitte' && state.phase !== 'OVER' && !b.heli;
    if (this.title.textContent !== (brigitte ? NAMES.brigitte : NAMES.macron)) {
      this.title.textContent = brigitte ? NAMES.brigitte : NAMES.macron;
      this.subtitle.textContent = brigitte ? 'Défend l’Élysée' : 'Président sortant';
      const holder = document.createElement('div'); holder.innerHTML = portraitContent(brigitte && BOSS_PORTRAITS.brigitte ? 'brigitte' : 'macron');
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
    setClass(this.cinema, 'on', state.phase === 'SCENE');
    // Bandeau central.
    let text = null;
    if (b.scene?.id === 'intro' && state.tick - b.scene.started_tick < hz * 1.6) text = 'BOSS FINAL';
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
    const panel = document.createElement('div'); panel.className = 'boss-result-panel';
    panel.dataset.won = String(won);
    panel.innerHTML = `<p class="boss-result-eyebrow">Boss final · Élysée</p><h2></h2><p class="boss-result-text"></p><p class="boss-result-unlock"></p><div class="boss-result-actions"><button class="debate-primary" data-boss-action="summary">Voir le bilan <span aria-hidden="true">➜</span></button></div>`;
    panel.querySelector('h2').textContent = won ? 'Macron a fui !' : 'Macron vous a battu';
    panel.querySelector('.boss-result-text').textContent = won ? 'L’Élysée est enfin à vous… pour l’instant. « On se reverra ! »'
      : 'Vous restez président élu, mais Macron court toujours : la campagne n’est pas vraiment achevée.';
    panel.querySelector('.boss-result-unlock').textContent = won ? 'Macron débloqué !' : 'Macron n’est pas débloqué. Gagnez une autre élection pour l’affronter de nouveau.';
    this.result.replaceChildren(panel); this.result.hidden = false;
    panel.querySelector('button').focus({ preventScroll: true });
  }
  /** Fausse fin : un générique démarre… puis se fige. Résolu quand le boss peut commencer. */
  fakeEnding() {
    const credits = this.credits;
    this.layer.hidden = false; this.player.replaceChildren(); this.signature = null;
    this.layer.classList.add('credits-only');
    credits.innerHTML = `<div class="boss-credits-roll"><h2>FIN</h2><p>Présidentielle 2027</p><p>Merci d’avoir joué !</p><p class="small">Le nouveau président entre à l’Élysée…</p></div><p class="boss-credits-stop">… pas si vite.</p>`;
    credits.hidden = false;
    const quick = reducedMotion();
    return new Promise(resolve => {
      setTimeout(() => credits.classList.add('stopped'), quick ? 200 : 3200);
      setTimeout(() => { credits.hidden = true; credits.classList.remove('stopped'); this.layer.classList.remove('credits-only'); resolve(); }, quick ? 900 : 5200);
    });
  }
}
