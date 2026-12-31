// Aperçu des ultimes de Durif (flûte, lézard) et de Riner (kimono, ippon) avec la vraie simulation et le vrai rendu.
// Sortie : artifacts/ultimes-mineurs/nouveaux-candidats.png. Chrome : CAMPAIGN_TEST_NODE_MODULES, CAMPAIGN_TEST_URL.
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
config.balance.minor_candidates.appearance_chance = { durif: 1, riner: 1, edouard_philippe: 0, villepin: 0 };
const scenes = [];
const run = (sim, seconds) => { for (let n = 0; n < Math.ceil(seconds * sim.hz); n++) { sim.state.tick++; beginCombatTick(sim); updateCombat(sim); } };
function scene(label, faction, age, finish = () => {}) {
  const sim = new GameSimulation(config, 42), s = sim.state;
  const owner = s.candidates.find(c => c.faction_id === faction), target = s.candidates.find(c => c.faction_id === 'philippe');
  s.tick = 120; s.npcs = []; s.candidates = [owner, target]; s.local_candidate_id = owner.id;
  owner.x = 100; owner.facing = 1; owner.campaign_active = true; owner.special_charge = 100; target.x = 103; target.facing = -1;
  target.current_campaign_style = 'philippe_gestionnaire'; target.resistance = 100;
  activateUltimate(sim, owner); run(sim, age); finish(sim, owner, target);
  scenes.push({ label, state: structuredClone(s) });
}
scene('Durif · joue', 'durif', .45);
scene('Durif · la mélodie part', 'durif', .8);
scene('Lisnard changé en lézard', 'durif', 1.4);
scene('Riner · kimono', 'riner', .9, (sim, o, t) => { t.x = 101.2; });
scene('Ippon · saisie', 'riner', .9, (sim, o, t) => { t.x = 101.2; requestAttack(sim, o); run(sim, .15); });
scene('Ippon · Riner se retourne', 'riner', .9, (sim, o, t) => { t.x = 101.2; requestAttack(sim, o); run(sim, .4); });
scene('Ippon · par-dessus l’épaule', 'riner', .9, (sim, o, t) => { t.x = 101.2; requestAttack(sim, o); run(sim, .55); });
scene('Ippon · à plat dos, K.-O.', 'riner', .9, (sim, o, t) => { t.x = 101.2; requestAttack(sim, o); run(sim, 1.1); assert.equal(t.is_ko, true, 'ippon = K.-O.'); });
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
    const loaded = new Map(await Promise.all(Object.entries(visualManifest).filter(([id]) => id.startsWith('minor-') || id.startsWith('character-minor-') || id.startsWith('ultimate-minor-') || id.startsWith('character-philippe') || id === 'character-style-philippe-gestionnaire').map(async ([id, e]) => { const image = new Image(); image.src = e.file; await image.decode(); return [id, image]; })));
    const ctx = document.querySelector('canvas').getContext('2d');
    for (const [i, { label, state }] of scenes.entries()) {
      const tile = document.createElement('canvas'); tile.width = 400; tile.height = 320; const t = tile.getContext('2d');
      t.fillStyle = '#e8dfca'; t.fillRect(0, 0, 400, 320); t.fillStyle = '#ceb58f'; t.fillRect(0, 275, 400, 45);
      const renderer = { ctx: t, config, p: config.prototype.presentation, width: 400, height: 320, metrics: { groundY: 270, characterHeight: 110, pixelsPerUnit: 40, groundOffsetRatio: .06 }, assets: { get: id => loaded.get(id), load: async () => {} }, screenX: x => 170 + (x - 100) * 40 };
      renderer.drawVisiblePerson = WorldRenderer.prototype.drawVisiblePerson; renderer.drawPerson = WorldRenderer.prototype.drawPerson;
      for (const entity of state.candidates) renderer.drawPerson(entity, renderer.screenX(entity.x), state);
      drawCombatEffects(renderer, state, false);
      t.fillStyle = '#223342'; t.textAlign = 'center'; t.font = 'bold 17px system-ui'; t.fillText(label, 200, 24);
      ctx.drawImage(tile, (i % 4) * 400, Math.floor(i / 4) * 320);
    }
  }, { config, scenes });
  assert.deepEqual(errors, []);
  await page.screenshot({ path: path.join(output, 'nouveaux-candidats.png') });
  console.log('Aperçu : artifacts/ultimes-mineurs/nouveaux-candidats.png');
} finally { await browser.close(); }
