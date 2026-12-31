// Aperçu des ultimes de Lisnard (écharpe, tronçonneuse), du Super Européiste de Glucksmann et des CRS d'Édouard Philippe,
// avec la vraie simulation et le vrai rendu. Sortie : artifacts/ultimes-mineurs/nouveaux-ultis.png.
// Chrome : CAMPAIGN_TEST_NODE_MODULES, CAMPAIGN_TEST_URL.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { campaignConfig } from '../../scripts/validate-campaign.mjs';
import { GameSimulation } from '../../src/simulation/game-simulation.js';
import { activateUltimate, beginCombatTick, updateCombat, requestAttack } from '../../src/simulation/combat.js';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CAMPAIGN_TEST_NODE_MODULES ? path.join(process.env.CAMPAIGN_TEST_NODE_MODULES, 'playwright') : 'playwright');
const config = campaignConfig();
config.balance.minor_candidates.appearance_chance = { durif: 0, riner: 0, edouard_philippe: 1, villepin: 0 };
const scenes = [];
const run = (sim, seconds) => { for (let n = 0; n < Math.ceil(seconds * sim.hz); n++) { sim.state.tick++; beginCombatTick(sim); updateCombat(sim); } };
function scene(label, faction, style, ulti, act = () => {}) {
  const sim = new GameSimulation(config, 42), s = sim.state;
  const owner = s.candidates.find(c => c.faction_id === faction), target = s.candidates.find(c => c.faction_id === 'le_pen');
  s.tick = 120; s.npcs = []; s.candidates = [owner, target]; s.local_candidate_id = owner.id;
  owner.x = 100; owner.facing = 1; owner.campaign_active = true; owner.current_campaign_style = style; target.x = 104; target.facing = -1; target.resistance = 100; target.campaign_active = true;
  if (ulti) { owner.special_charge = 100; activateUltimate(sim, owner); }
  act(sim, owner, target);
  scenes.push({ label, state: structuredClone({ ...s, temporary_units: s.temporary_units }) });
}
const scarf = (sim, o) => { run(sim, .6); requestAttack(sim, o); run(sim, 1 / sim.hz); };
scene('Notable local · garde', 'philippe', 'philippe_notable', true, sim => run(sim, .6));
scene('Écharpe · armé', 'philippe', 'philippe_notable', true, (sim, o) => { scarf(sim, o); run(sim, .05); });
scene('Écharpe · frappe', 'philippe', 'philippe_notable', true, (sim, o) => { scarf(sim, o); const a = sim.state.attacks.find(a => a.id === o.combat.attack_id); run(sim, (a.windup_ticks + 1) / sim.hz); });
scene('Écharpe · retour', 'philippe', 'philippe_notable', true, (sim, o) => { scarf(sim, o); const a = sim.state.attacks.find(a => a.id === o.combat.attack_id); run(sim, (a.windup_ticks + a.active_ticks + 3) / sim.hz); });
scene('Tronçonneuse · démarrage', 'philippe', 'philippe_europeiste', true, sim => run(sim, .15));
scene('Tronçonneuse · charge', 'philippe', 'philippe_europeiste', true, (sim, o, t) => { t.x = 110; run(sim, .55); });
scene('Tronçonneuse · charge 2', 'philippe', 'philippe_europeiste', true, (sim, o, t) => { t.x = 110; run(sim, .62); });
scene('Tronçonneuse · freinage', 'philippe', 'philippe_europeiste', true, (sim, o, t) => { t.x = 120; run(sim, 1.25); });
scene('Glucksmann · garde', 'glucksmann', null, false);
scene('Super Européiste · garde', 'glucksmann', null, true, sim => run(sim, .5));
scene('Super Européiste · marche', 'glucksmann', null, true, (sim, o) => { run(sim, .5); o.axis = 1; o.moving = true; });
scene('Super Européiste · coup', 'glucksmann', null, true, (sim, o) => { run(sim, .5); requestAttack(sim, o); run(sim, .12); });
scene('Édouard Philippe · garde', 'edouard_philippe', null, false);
scene('Protection CRS', 'edouard_philippe', null, true, sim => run(sim, .8));
const output = path.resolve('artifacts/ultimes-mineurs'); await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chrome' }), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1280 } }); page.on('pageerror', e => errors.push(e.message));
  await page.route('**/ultimes-review', r => r.fulfill({ contentType: 'text/html', body: '<html lang="fr"><body style="margin:0"><canvas width="1600" height="1280"></canvas></body></html>' }));
  await page.goto((process.env.CAMPAIGN_TEST_URL || 'http://localhost:2027') + '/ultimes-review');
  await page.evaluate(async ({ config, scenes }) => {
    const { visualManifest } = await import('/src/presentation/rendu/visual-manifest.js');
    const { WorldRenderer } = await import('/src/presentation/rendu/renderer.js');
    const { drawCombatEffects } = await import('/src/presentation/effets/combat-effects.js');
    const { drawStyleEffects } = await import('/src/presentation/effets/style-effects.js');
    const loaded = new Map(await Promise.all(Object.entries(visualManifest).filter(([id]) => id.startsWith('character-') || id.startsWith('ultimate-')).map(async ([id, e]) => { const image = new Image(); image.src = e.file; await image.decode(); return [id, image]; })));
    const ctx = document.querySelector('canvas').getContext('2d');
    for (const [i, { label, state }] of scenes.entries()) {
      const tile = document.createElement('canvas'); tile.width = 400; tile.height = 320; const t = tile.getContext('2d');
      t.fillStyle = '#e8dfca'; t.fillRect(0, 0, 400, 320); t.fillStyle = '#ceb58f'; t.fillRect(0, 275, 400, 45);
      const owner = state.candidates.find(c => c.id === state.local_candidate_id);
      const renderer = { ctx: t, config, p: config.prototype.presentation, width: 400, height: 320, metrics: { groundY: 270, characterHeight: 110, pixelsPerUnit: 30, groundOffsetRatio: .06 }, assets: { get: id => loaded.get(id), load: async () => {} }, screenX: x => 110 + (x - owner.x) * 30 };
      renderer.drawVisiblePerson = WorldRenderer.prototype.drawVisiblePerson; renderer.drawPerson = WorldRenderer.prototype.drawPerson;
      for (const entity of [...state.candidates, ...state.temporary_units]) renderer.drawPerson(entity, renderer.screenX(entity.x), state);
      drawCombatEffects(renderer, state, false); drawStyleEffects(renderer, state);
      t.fillStyle = '#223342'; t.textAlign = 'center'; t.font = 'bold 17px system-ui'; t.fillText(label, 200, 24);
      ctx.drawImage(tile, (i % 4) * 400, Math.floor(i / 4) * 320);
    }
  }, { config, scenes });
  assert.deepEqual(errors, []);
  await page.screenshot({ path: path.join(output, 'nouveaux-ultis.png') });
  console.log('Aperçu : artifacts/ultimes-mineurs/nouveaux-ultis.png');
} finally { await browser.close(); }
