// Aperçu d'Emmanuel Macron en Débat télé et de son ultime « En même temps », avec la vraie simulation et le vrai rendu.
// Sortie : artifacts/ultimes-mineurs/macron.png. Chrome : CAMPAIGN_TEST_NODE_MODULES, CAMPAIGN_TEST_URL.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import { campaignConfig } from '../../scripts/validate-campaign.mjs';
import { validateConfig } from '../../src/config.js';
import { DebateMatch } from '../../src/simulation/debate-mode.js';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CAMPAIGN_TEST_NODE_MODULES ? path.join(process.env.CAMPAIGN_TEST_NODE_MODULES, 'playwright') : 'playwright');
const config = validateConfig(campaignConfig());
const scenes = [];
function scene(label, setup) {
  const match = new DebateMatch(config, { format: '1v1', map: 'remue_menage', seed: 5, fighters: [{ faction: 'macron', style: 'macron_standard' }, { faction: 'le_pen', style: 'le_pen_souverainiste' }] });
  while (match.state.phase === 'COUNTDOWN') match.step();
  const s = match.state; s.ai_enabled = false;
  const m = s.candidates.find(c => c.faction_id === 'macron'), l = s.candidates.find(c => c.faction_id === 'le_pen');
  m.x = 10; m.facing = 1; l.x = 11.5; l.facing = -1;
  setup(match, m, l);
  const state = structuredClone(s); state.candidates = state.candidates.map(c => ({ ...c, x: 100 + (c.x - 10) }));
  state.temporary_units = state.temporary_units.map(u => ({ ...u, x: 100 + (u.x - 10) }));
  state.attacks = state.attacks.map(a => ({ ...a, x: a.x == null ? a.x : 100 + (a.x - 10) }));
  scenes.push({ label, state });
}
const steps = (match, n, cmd = () => []) => { for (let i = 0; i < n; i++) match.step(cmd()); };
scene('Macron · garde', () => {});
scene('Macron · marche', (match, m) => steps(match, 6, () => [{ type: 'Move', candidateId: m.id, axis: 1 }]));
scene('Macron · coup', (match, m) => { match.step([{ type: 'Attack', candidateId: m.id }]); steps(match, 4); });
scene('Macron · K.-O.', (match, m) => { m.debate_hp = 1; m.is_ko = true; m.ko_started_tick = match.state.tick - 60; });
const ulti = (match, m) => { m.special_charge = 100; match.step([{ type: 'ActivateUltimate', candidateId: m.id }]); };
scene('En même temps · apparition', (match, m) => { ulti(match, m); steps(match, 3); });
scene('En même temps · en place', (match, m) => { ulti(match, m); steps(match, 20); });
scene('En même temps · double coup', (match, m) => { ulti(match, m); steps(match, 20); match.step([{ type: 'Attack', candidateId: m.id }]); steps(match, 4); });
scene('En même temps · Macron recule', (match, m) => { ulti(match, m); steps(match, 20); steps(match, 8, () => [{ type: 'Move', candidateId: m.id, axis: -1 }]); });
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
      for (const entity of [...state.candidates, ...state.temporary_units]) renderer.drawPerson(entity, renderer.screenX(entity.x), state);
      drawCombatEffects(renderer, state, false); drawStyleEffects(renderer, state);
      t.fillStyle = '#223342'; t.textAlign = 'center'; t.font = 'bold 17px system-ui'; t.fillText(label, 200, 24);
      ctx.drawImage(tile, (i % 4) * 400, Math.floor(i / 4) * 320);
    }
  }, { config, scenes });
  assert.deepEqual(errors, []);
  await page.screenshot({ path: path.join(output, 'macron.png') });
  console.log('Aperçu : artifacts/ultimes-mineurs/macron.png');
} finally { await browser.close(); }
