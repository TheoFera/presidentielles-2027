// Aperçu de Teddy Riner en kimono : tous ses gestes pendant l'Ippon, avec la vraie simulation et le vrai rendu.
// Sortie : artifacts/ultimes-mineurs/riner-kimono.png. Chrome : CAMPAIGN_TEST_NODE_MODULES, CAMPAIGN_TEST_URL.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { campaignConfig } from '../../scripts/validate-campaign.mjs';
import { GameSimulation } from '../../src/simulation/game-simulation.js';
import { activateUltimate, beginCombatTick, updateCombat, requestAttack } from '../../src/simulation/combat.js';
import { requestDash } from '../../src/simulation/mobile-combat.js';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CAMPAIGN_TEST_NODE_MODULES ? path.join(process.env.CAMPAIGN_TEST_NODE_MODULES, 'playwright') : 'playwright');
const config = campaignConfig();
const scenes = [];
config.balance.minor_candidates.appearance_chance = { durif: 0, riner: 1, edouard_philippe: 0, villepin: 0 };
const run = (sim, seconds) => { for (let n = 0; n < Math.ceil(seconds * sim.hz); n++) { sim.state.tick++; beginCombatTick(sim); updateCombat(sim); } };
function scene(label, kimono, act = () => {}) {
  const sim = new GameSimulation(config, 42), s = sim.state;
  const owner = s.candidates.find(c => c.faction_id === 'riner'), target = s.candidates.find(c => c.faction_id === 'le_pen');
  s.tick = 120; s.npcs = []; s.candidates = [owner, target]; s.local_candidate_id = owner.id;
  owner.x = 100; owner.facing = 1; owner.campaign_active = true; target.x = 104; target.facing = -1; target.resistance = 100;
  if (kimono) { owner.special_charge = 100; activateUltimate(sim, owner); run(sim, .6); }
  act(sim, owner, target);
  scenes.push({ label, state: structuredClone(s) });
}
scene('Costume · garde', false);
scene('Kimono · garde', true);
scene('Kimono · marche', true, (sim, o) => { o.axis = 1; o.moving = true; });
scene('Kimono · coup de poing', true, (sim, o) => { o.combat.special_attack_ready = false; requestAttack(sim, o); run(sim, .12); });
scene('Kimono · touché', true, (sim, o, t) => { o.combat.stun_ticks = 20; o.combat.hurt_tick = sim.state.tick; });
scene('Kimono · esquive', true, (sim, o) => { requestDash(sim, o, -1); run(sim, .08); });
scene('Kimono · saut', true, (sim, o) => { o.combat.jump_tick = sim.state.tick - 8; o.combat.height = .6; });
scene('Kimono · K.-O.', true, (sim, o) => { o.is_ko = true; o.ko_started_tick = sim.state.tick - 60; });
const output = path.resolve('artifacts/ultimes-mineurs'); await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chrome' }), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 640 } }); page.on('pageerror', e => errors.push(e.message));
  await page.route('**/ultimes-review', r => r.fulfill({ contentType: 'text/html', body: '<html lang="fr"><body style="margin:0"><canvas width="1600" height="640"></canvas></body></html>' }));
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
      const renderer = { ctx: t, config, p: config.prototype.presentation, width: 400, height: 320, metrics: { groundY: 270, characterHeight: 110, pixelsPerUnit: 40, groundOffsetRatio: .06 }, assets: { get: id => loaded.get(id), load: async () => {} }, screenX: x => 80 + (x - 100) * 40 };
      renderer.drawVisiblePerson = WorldRenderer.prototype.drawVisiblePerson; renderer.drawPerson = WorldRenderer.prototype.drawPerson;
      for (const entity of state.candidates) renderer.drawPerson(entity, renderer.screenX(entity.x), state);
      drawCombatEffects(renderer, state, false); drawStyleEffects(renderer, state);
      t.fillStyle = '#223342'; t.textAlign = 'center'; t.font = 'bold 17px system-ui'; t.fillText(label, 200, 24);
      ctx.drawImage(tile, (i % 4) * 400, Math.floor(i / 4) * 320);
    }
  }, { config, scenes });
  assert.deepEqual(errors, []);
  await page.screenshot({ path: path.join(output, 'riner-kimono.png') });
  console.log('Aperçu : artifacts/ultimes-mineurs/riner-kimono.png');
} finally { await browser.close(); }
