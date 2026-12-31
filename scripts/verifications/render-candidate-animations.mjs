// Vidéo de contrôle d'un candidat : toutes ses animations à la suite (marche, garde, coups, saut, esquive, chutes, ultime).
// Usage : node scripts/verifications/render-candidate-animations.mjs <durif|riner|edouard_philippe|philippe|macron>
// Sortie : artifacts/animations-candidats/<faction>.mp4 (+ .gif). Chrome : CAMPAIGN_TEST_NODE_MODULES ; ffmpeg : CAMPAIGN_FFMPEG.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';
import { campaignConfig } from '../validate-campaign.mjs';
import { GameSimulation } from '../../src/simulation/game-simulation.js';
import { combatState } from '../../src/simulation/combat-state.js';
import { activateUltimate, beginCombatTick, updateCombat, requestAttack } from '../../src/simulation/combat.js';
import { requestDash } from '../../src/simulation/mobile-combat.js';

const faction = process.argv[2] || 'durif';
const NAMES = { durif: 'Sylvain Durif', riner: 'Teddy Riner', edouard_philippe: 'Édouard Philippe', philippe: 'David Lisnard', villepin: 'Dominique de Villepin', macron: 'Emmanuel Macron' };
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CAMPAIGN_TEST_NODE_MODULES ? path.join(process.env.CAMPAIGN_TEST_NODE_MODULES, 'playwright') : 'playwright');
const config = campaignConfig(), hz = config.balance.simulation_architecture.fixed_tick_hz;
config.balance.minor_candidates.appearance_chance = { durif: 1, riner: faction === 'edouard_philippe' ? 0 : 1, edouard_philippe: faction === 'edouard_philippe' ? 1 : 0, ...(faction === 'villepin' ? { durif: 0, villepin: 1 } : { villepin: 0 }) };
const balance = config.balance.candidate_combat, fps = 15;
const output = path.resolve('artifacts/animations-candidats'), images = path.join(output, `images-${faction}`);
await rm(images, { recursive: true, force: true }); await mkdir(images, { recursive: true });
const initial = new GameSimulation(config, 42).state;
const original = initial.candidates.find(c => c.faction_id === faction);
assert.ok(original, `Candidat introuvable : ${faction}`);
const reference = initial.candidates.find(c => c.faction_id === (faction === 'philippe' ? 'melenchon' : 'philippe'));
for (const actor of [original, reference]) Object.assign(actor, { x: 100, facing: 1, moving: false, axis: 0, combat: combatState(), persuasion_target_ids: [], campaign_active: true });
if (original.faction_id === 'philippe') original.current_campaign_style = 'philippe_gestionnaire';
if (reference.faction_id === 'philippe') reference.current_campaign_style = 'philippe_gestionnaire';
reference.x = 112; reference.facing = -1;
const frames = [];
function base(age = 0) {
  const state = structuredClone(initial);
  Object.assign(state, { tick: 600 + Math.round(age * hz), candidates: [structuredClone(original), structuredClone(reference)], npcs: [], temporary_units: [], buildings: [], powers: [], attacks: [], projectiles: [], hit_results: [], local_candidate_id: original.id });
  return state;
}
function chapter(label, seconds, update) {
  for (let i = 0; i < Math.ceil(seconds * fps); i++) {
    const age = i / fps, state = base(age);
    update?.(state.candidates[0], state, age, i / (seconds * fps));
    frames.push({ state, label });
  }
}
const guard = state => { state.previewGuard = true; };
chapter('Attente', 1.2);
chapter('Marche', 1.6, (a, s, t) => { a.moving = true; a.axis = 1; a.x += t * 1.5; });
chapter('Marche vers la gauche', 1.6, (a, s, t) => { a.moving = true; a.axis = -1; a.facing = -1; a.x -= t * 1.5; });
chapter('Garde de combat', 1.2, (a, s) => guard(s));
chapter('Avancée en garde', 1.6, (a, s, t) => { guard(s); a.moving = true; a.axis = 1; a.x += t * 2; });
chapter('Recul en garde', 1.6, (a, s, t) => { guard(s); a.moving = true; a.axis = -1; a.x -= t * 2; });
chapter('Persuasion', 1.8, a => { a.persuasion_target_ids = ['pnj']; });
function attack(a, s, t, kind, step = 1) {
  guard(s);
  const windup = Math.ceil((step === 3 ? balance.finisher_windup_seconds : balance.light_windup_seconds) * hz);
  const active = Math.ceil(balance.active_seconds * hz) || 4;
  const recovery = Math.ceil((step === 3 ? balance.finisher_recovery_seconds : balance.light_recovery_seconds) * hz);
  const elapsed = Math.floor(t * hz);
  if (elapsed >= windup + active + recovery) return;
  const action = { id: 'apercu-coup', owner_id: a.id, kind, step, direction: 1, elapsed_ticks: elapsed, windup_ticks: windup, active_ticks: active, recovery_ticks: recovery };
  s.attacks = [action]; a.combat.attack_id = action.id;
}
for (const [step, label] of [[1, 'Premier coup'], [2, 'Deuxième coup'], [3, 'Coup final du combo']]) chapter(label, .9, (a, s, t) => attack(a, s, t, 'CANDIDATE', step));
chapter('Coup chargé (préparation)', 1, (a, s) => { guard(s); a.combat.charge_active = true; a.combat.press_tick = 600; });
chapter('Coup chargé', 1, (a, s, t) => attack(a, s, t, 'CHARGED'));
const jumpSeconds = balance.jump_duration_seconds;
function jump(a, s, t) { guard(s); if (t < jumpSeconds) { a.combat.jump_tick = 600; a.combat.height = Math.sin(Math.PI * t / jumpSeconds) * balance.jump_height_ratio; } }
chapter('Saut', jumpSeconds + .4, jump);
chapter('Coup en l’air', jumpSeconds + .4, (a, s, t) => { jump(a, s, t); if (t > .2 && t < .6) attack(a, s, t - .2, 'CANDIDATE'); });
chapter('Attaque plongeante', jumpSeconds + .4, (a, s, t) => { jump(a, s, t); if (t > .3 && t < .8) attack(a, s, t - .3, 'DIVE'); });
const dash = config.balance.dash.duration_seconds;
chapter('Esquive vers l’avant', .8, (a, s, t) => { guard(s); if (t <= dash) Object.assign(a, { dash_active: true, dash_direction: 1, dash_until_tick: 600 + Math.ceil(dash * hz) }); });
chapter('Esquive vers l’arrière', .8, (a, s, t) => { guard(s); if (t <= dash) Object.assign(a, { dash_active: true, dash_direction: -1, dash_until_tick: 600 + Math.ceil(dash * hz) }); });
for (const [mode, label] of [['light', 'Touché (coup léger)'], ['heavy', 'Touché (coup fort)'], ['back', 'Projeté en arrière'], ['stun', 'Étourdi']]) {
  chapter(label, .9, (a, s, t) => {
    guard(s); if (t > .6) return;
    a.combat.stun_ticks = 10;
    a.combat.last_hit = { tick: mode === 'stun' ? 590 : 600, strong: mode !== 'light', knockback: mode === 'back', target_id: a.id };
    if (mode === 'back') a.combat.knockback_velocity = -1;
  });
}
const downSeconds = balance.knockdown_fall_seconds + balance.knockdown_ground_seconds + balance.knockdown_rise_seconds;
chapter('Chute puis relevé', downSeconds + .5, (a, s) => { guard(s); a.combat.knockdown_tick = 600; });
chapter('K.-O.', 1.5, a => { a.is_ko = true; a.ko_started_tick = 600; });

// Ultime : vraie simulation, adversaire tout près ; les deux sont dessinés à leur place réelle.
function ultimate(label, seconds, setup = () => {}, during = () => {}) {
  const sim = new GameSimulation(config, 42); sim.state = base();
  const [owner, target] = sim.state.candidates;
  Object.assign(owner, { special_charge: 100, campaign_active: true, x: 100, facing: 1 });
  Object.assign(target, { x: 103, facing: -1, campaign_active: true });
  setup(sim, owner, target);
  let triggered = false;
  for (let i = 0; i < seconds * fps; i++) {
    const until = 600 + Math.floor(i / fps * hz);
    while (sim.state.tick < until) {
      sim.state.tick++; beginCombatTick(sim);
      if (!triggered && sim.state.tick >= 600 + Math.round(.3 * hz)) { owner.special_charge = 100; activateUltimate(sim, owner); triggered = true; if (!owner.active_ultimate_id) console.warn("Ultime non déclenché (style de campagne ?)"); }
      during(sim, owner, target, (sim.state.tick - 600) / hz);
      updateCombat(sim);
    }
    const state = structuredClone(sim.state); state.previewGuard = true; state.live = true;
    frames.push({ state, label });
  }
}
if (faction === 'riner') ultimate('Ultime : Ippon', 3.2, (sim, o, t) => { t.x = 101.2; }, (sim, o, t, age) => { if (Math.abs(age - 1.3) < .5 / hz) requestAttack(sim, o); });
// Super Européiste : esquive à travers l'adversaire (elle frappe), retour, puis un coup.
else if (faction === 'edouard_philippe') ultimate('Ultime : Super Européiste', 4.6, () => {}, (sim, o, t, age) => {
  const at = moment => Math.abs(age - moment) < .5 / hz;
  if (at(1.2)) requestDash(sim, o, 1); if (at(2.3)) requestDash(sim, o, -1); if (at(3.3)) requestAttack(sim, o);
});
else if (faction === 'durif') ultimate('Ultime : Flûte cosmique (lézard 4 s)', 6, () => {}, (sim, o, t, age) => {
  // Le lézard rampe vers la droite puis revient : on voit sa marche.
  const lizard = t.combat?.lizard;
  t.moving = !!lizard && age > 1.3; t.axis = age < 3 ? 1 : -1; if (t.moving) { t.facing = t.axis; t.x += t.axis * config.prototype.movement.candidate_speed_units_per_second * config.balance.minor_ultimates.flute.lizard_speed_multiplier / hz; }
});
else if (faction === 'philippe') for (const [style, name] of [['philippe_gestionnaire', 'Kärcher'], ['philippe_notable', 'Écharpe du maire'], ['philippe_europeiste', 'Renforts de police']])
  ultimate(`Ultime : ${name}`, 4, (sim, o) => { o.current_campaign_style = style; }, (sim, o, t, age) => { if (style !== 'philippe_gestionnaire' && Math.abs(age - 1.2) < .5 / hz) requestAttack(sim, o); });
else ultimate('Ultime', 4);
chapter('Retour à l’attente', 1);

const browserHTML = '<!doctype html><html lang="fr"><meta charset="utf-8"><body style="margin:0"><canvas width="1000" height="560"></canvas></body></html>';
const root = process.cwd();
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/') { res.setHeader('Content-Type', 'text/html'); res.end(browserHTML); return; }
  const file = path.resolve(root, '.' + decodeURIComponent(url.pathname)), relative = path.relative(root, file);
  if (relative.startsWith('..') || path.isAbsolute(relative) || !['src', 'assets', 'donnees-jeu'].includes(relative.split(path.sep)[0])) { res.writeHead(404).end(); return; }
  try { res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : 'image/png'); res.end(await readFile(file)); } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true, channel: 'chrome' }), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.evaluate(async ({ config, title, refName }) => {
    const { visualManifest } = await import('/src/presentation/rendu/visual-manifest.js');
    const { WorldRenderer } = await import('/src/presentation/rendu/renderer.js');
    const { drawCombatEffects } = await import('/src/presentation/effets/combat-effects.js');
    const loaded = new Map();
    const assets = { get: id => loaded.get(id), load: async id => { const entry = visualManifest[id]; if (!entry || loaded.has(id)) return; const image = new Image(); image.src = entry.file; loaded.set(id, null); await image.decode(); loaded.set(id, image); } };
    const canvas = document.querySelector('canvas'), ctx = canvas.getContext('2d');
    const renderer = { ctx, config, p: config.prototype.presentation, width: 1000, height: 560, metrics: { groundY: 460, characterHeight: 170, pixelsPerUnit: 60, groundOffsetRatio: 0 }, assets,
      screenX: x => 380 + (x - 100) * 60, drawVisiblePerson: WorldRenderer.prototype.drawVisiblePerson, drawPerson: WorldRenderer.prototype.drawPerson,
      combatPoseTracker: { active: (entity, state) => !!state.previewGuard } };
    let calls = null, drawn = [];
    const native = ctx.drawImage.bind(ctx);
    ctx.drawImage = (image, ...args) => { if (calls && args.length >= 4) { const full = args.length === 8, m = ctx.getTransform(); calls.push({ w: image.width, h: image.height, sx: full ? Math.round(args[0]) : 0, sy: full ? Math.round(args[1]) : 0, dw: Math.round(Math.hypot(m.a, m.b) * (full ? args[6] : args[2])), dh: Math.round(Math.hypot(m.c, m.d) * (full ? args[7] : args[3])), sprite: image.src?.split('/').pop() || '' }); } native(image, ...args); };
    const draw = (state, label) => {
      drawn = [];
      ctx.reset(); ctx.fillStyle = '#ede8df'; ctx.fillRect(0, 0, 1000, 560); ctx.fillStyle = '#d8cbb8'; ctx.fillRect(0, 461, 1000, 99);
      ctx.textAlign = 'center'; ctx.fillStyle = '#263b45'; ctx.font = 'bold 26px system-ui'; ctx.fillText(label, 500, 40);
      ctx.font = '17px system-ui'; ctx.fillText(title, 500, 68);
      const [actor, ref] = state.candidates;
      if (state.live) { for (const e of [...(state.temporary_units || []).filter(u => !u.expired), ref, actor]) renderer.drawPerson(e, renderer.screenX(e.x), state); drawCombatEffects(renderer, state, false); }
      else {
        const still = { ...ref, combat: { ...ref.combat, attack_id: null, stun_ticks: 0, height: 0 }, moving: false, axis: 0 };
        renderer.drawPerson(still, 820, { ...state, tick: 0, attacks: [], powers: [] });
        calls = []; renderer.drawPerson(actor, renderer.screenX(actor.x), state); drawn = calls; calls = null;
        ctx.font = '15px system-ui'; ctx.fillStyle = '#5b6b70'; ctx.fillText(refName + ' (repère de taille)', 820, 500);
      }
      return { image: canvas.toDataURL('image/png').split(',')[1], drawn };
    };
    // Deux passes : la première charge les images demandées, la seconde dessine.
    window.renderBatch = async (frames) => { for (const f of frames) draw(f.state, f.label); await Promise.all([...loaded.keys()].map(id => assets.load(id))); await new Promise(r => setTimeout(r, 0)); return frames.map(f => draw(f.state, f.label)); };
  }, { config, title: NAMES[faction] || faction, refName: reference.faction_id === 'philippe' ? 'Lisnard' : 'Mélenchon' });
  // Préchargement : un premier passage sur toutes les images, puis attente des chargements.
  for (let i = 0; i < frames.length; i += 20) await page.evaluate(b => window.renderBatch(b), frames.slice(i, i + 20));
  await page.waitForTimeout(1500);
  for (let i = 0; i < frames.length; i += 20) {
    const batch = await page.evaluate(b => window.renderBatch(b), frames.slice(i, i + 20));
    await Promise.all(batch.map(({ image, drawn }, j) => { frames[i + j].drawn = drawn; return writeFile(path.join(images, `image-${String(i + j).padStart(4, '0')}.png`), Buffer.from(image, 'base64')); }));
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); server.close(); }
function ffmpeg(args) { const r = spawnSync(process.env.CAMPAIGN_FFMPEG || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); }
const video = path.join(output, `${faction}.mp4`);
ffmpeg(['-framerate', String(fps), '-i', path.join(images, 'image-%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', video]);
await writeFile(path.join(output, `${faction}-images.json`), JSON.stringify(frames.map(f => ({ label: f.label, drawn: f.drawn }))));
console.log(`Vidéo : ${path.relative(root, video)} (${(frames.length / fps).toFixed(1)} s)`);
