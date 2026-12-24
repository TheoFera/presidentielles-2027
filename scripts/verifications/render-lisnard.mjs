// Aperçu de David Lisnard : ses trois styles et le Kärcher, avec la vraie simulation et le vrai rendu.
// Sortie : artifacts/ultimes-mineurs/lisnard.png. Chrome : CAMPAIGN_TEST_NODE_MODULES, CAMPAIGN_TEST_URL.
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
const scenes = [];
const run = (sim, seconds) => { for (let n = 0; n < Math.ceil(seconds * sim.hz); n++) { sim.state.tick++; beginCombatTick(sim); updateCombat(sim); } };
function scene(label, style, age, finish = () => {}) {
  const sim = new GameSimulation(config, 42), s = sim.state;
  const owner = s.candidates.find(c => c.faction_id === 'philippe'), target = s.candidates.find(c => c.faction_id === 'le_pen');
  s.tick = 120; s.npcs = []; s.candidates = [owner, target]; s.local_candidate_id = owner.id;
  owner.x = 100; owner.facing = 1; owner.campaign_active = true; owner.current_campaign_style = style; target.x = 103; target.facing = -1; target.resistance = 100;
  if (age != null) { owner.special_charge = 100; activateUltimate(sim, owner); run(sim, age); }
  finish(sim, owner, target);
  scenes.push({ label, state: structuredClone(s) });
}
scene('Libéral · garde', 'philippe_gestionnaire');
scene('Maire de Cannes · garde', 'philippe_notable');
scene('Président des maires · garde', 'philippe_europeiste');
scene('Maire de Cannes · coup', 'philippe_notable', null, (sim, o) => { requestAttack(sim, o); run(sim, .15); });
scene('Kärcher · masque', 'philippe_gestionnaire', .15);
scene('Kärcher · arrose', 'philippe_gestionnaire', .7);
scene('Kärcher · repousse', 'philippe_gestionnaire', 1.4);
scene('Kärcher · fin', 'philippe_gestionnaire', 1.78);
scene('Écharpe · retrait', 'philippe_notable', .15);
scene('Écharpe · retrait (2)', 'philippe_notable', .35);
scene('Écharpe · coup', 'philippe_notable', .9, (sim, o) => { requestAttack(sim, o); run(sim, .2); });
scene('Renforts de police', 'philippe_europeiste', 1);
const output = path.resolve('artifacts/ultimes-mineurs'); await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chrome' }), errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 } }); page.on('pageerror', e => errors.push(e.message));
  await page.route('**/ultimes-review', r => r.fulfill({ contentType: 'text/html', body: '<html lang="fr"><body style="margin:0"><canvas width="1600" height="960"></canvas></body></html>' }));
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
  await page.screenshot({ path: path.join(output, 'lisnard.png') });
  console.log('Aperçu : artifacts/ultimes-mineurs/lisnard.png');
} finally { await browser.close(); }
