import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignConfig } from '../scripts/validate-campaign.mjs';
import { GameSimulation } from '../src/simulation/game-simulation.js';
import { AIController } from '../src/simulation/controllers.js';
import { buildingOffers } from '../src/simulation/economy.js';
import { captureSite } from '../src/simulation/strategic-sites.js';
import { hit } from '../src/simulation/combat-state.js';
import { convertNeutral } from '../src/simulation/npc-votes.js';
import { completePopulation } from '../src/simulation/spawns.js';
import { refreshElectoralState } from '../src/simulation/electoral-state.js';
import { startDebate, finishDebate } from '../src/simulation/match-lifecycle.js';
import { minorTerritory, minorSympathisantCount, minorLineup } from '../src/simulation/minor-candidates.js';
import { MINOR_FACTIONS, zoneAt } from '../src/simulation/world.js';
import { electionModel } from '../src/presentation/menus/election-results.js';

// Attal reste à sa place (ses remplaçants Riner et Édouard Philippe ne sont pas tirés) : les tests suivent Attal.
const make = (seed = 42) => {
  const config = campaignConfig(); config.balance.campaign_events.event_enabled = false;
  Object.assign(config.balance.minor_candidates.appearance_chance, { riner: 0, edouard_philippe: 0, villepin: 0 });
  return new GameSimulation(config, seed);
};
const minor = (sim, faction) => sim.state.candidates.find(c => c.faction_id === faction);
const knockOut = (sim, target) => {
  const attacker = sim.state.candidates.find(c => c.faction_id === 'le_pen'); attacker.x = target.x;
  for (let i = 0; i < 10 && !target.is_ko; i++) hit(sim, attacker, target, { damage: 40, electoral_damage: 0, knockback: 0 }, `test:ko:${i}`);
  assert.equal(target.is_ko, true);
};

test('Six candidats mineurs : QG imprenable de leur vivant, contrôle de leur sous-zone, ni argent ni style', () => {
  const sim = make(), config = sim.config;
  assert.deepEqual(sim.state.candidates.filter(c => c.minor).map(c => c.faction_id), minorLineup(config, sim.state.seed).map(e => e.faction_id));
  for (const entry of minorLineup(config, sim.state.seed)) {
    const c = minor(sim, entry.faction_id), hq = sim.state.buildings.find(b => b.id === entry.site_id);
    assert.equal(hq.owner_id, c.faction_id); assert.ok(hq.headquarters && hq.controls_zone); assert.equal(c.headquarters_site_id, hq.id);
    assert.equal(zoneAt(sim.state.world, c.x).id, entry.subzone_id);
    assert.equal(sim.state.electorate.find(z => z.subzone_id === entry.subzone_id).controller, c.faction_id);
    const rival = sim.state.candidates[0]; rival.x = hq.x; rival.money = 100;
    assert.deepEqual(buildingOffers(sim.state, config, rival, hq), [], 'QG d’un mineur imprenable');
  }
  for (let i = 0; i < sim.secondsToTicks(5); i++) sim.step();
  assert.ok(sim.state.candidates.filter(c => c.minor).every(c => c.money === 0 && c.current_campaign_style === null));
});

test('L’IA d’un mineur reste sur son territoire et plafonne à 10 sympathisants', () => {
  const sim = make(7), ai = new AIController(sim.config);
  completePopulation(sim);
  for (let i = 0; i < sim.secondsToTicks(90); i++) {
    sim.step(sim.state.candidates.filter(c => c.minor).flatMap(c => ai.commands(sim.state, c.id)));
    for (const c of sim.state.candidates.filter(c => c.minor && !c.eliminated)) {
      assert.ok(minorTerritory(sim.state, sim.config, c).inside(c.x), `${c.faction_id} hors de son territoire`);
      assert.ok(minorSympathisantCount(sim.state, c.faction_id) <= sim.config.balance.minor_candidates.max_sympathisants);
    }
  }
  assert.ok(sim.state.candidates.filter(c => c.minor).some(c => minorSympathisantCount(sim.state, c.faction_id) > 0), 'les mineurs recrutent');
});

test('Battu, un secondaire lâche ses billets, sa permanence ferme, puis il revient 80 jours plus tard et la rouvre', () => {
  const sim = make(), c = minor(sim, 'attal'), hq = sim.state.buildings.find(b => b.owner_id === 'attal');
  completePopulation(sim);
  const fans = sim.state.npcs.filter(n => n.role === 'NEUTRE').slice(0, 3); fans.forEach(n => convertNeutral(sim, n, 'attal'));
  const before = sim.state.money_pickups.reduce((sum, p) => sum + p.amount_cents, 0);
  knockOut(sim, c);
  assert.equal(sim.state.money_pickups.reduce((sum, p) => sum + p.amount_cents, 0) - before, 5 * 100000, '5 k€ lâchés par Attal');
  for (let i = 0; i < sim.secondsToTicks(8); i++) sim.step();
  assert.equal(c.eliminated, false); assert.equal(hq.owner_id, null); assert.equal(hq.state, 'NEUTRAL');
  assert.ok(fans.every(n => n.faction_id === 'attal'), 'ses sympathisants restent les siens');
  const rival = sim.state.candidates[0]; rival.x = hq.x; rival.money = 100;
  assert.ok(buildingOffers(sim.state, sim.config, rival, hq).some(o => o.kind === 'CAPTURE'), 'la permanence fermée s’achète');
  const days = sim.config.balance.minor_candidates.respawn_days * sim.config.balance.time.real_seconds_per_game_day;
  while (c.is_ko && sim.state.tick < c.ko_started_tick + sim.secondsToTicks(days + 1)) sim.step();
  assert.equal(c.is_ko, false, 'réapparition'); assert.equal(c.x, hq.x);
  assert.equal(hq.owner_id, 'attal'); assert.equal(hq.state, 'ACTIVE'); assert.equal(c.headquarters_site_id, hq.id);
  assert.ok(sim.state.tick - c.ko_started_tick >= sim.secondsToTicks(days) - 1);
  const copy = make(); copy.importSnapshot(sim.exportSnapshot());
  for (let i = 0; i < 30; i++) { sim.step(); copy.step(); }
  assert.deepEqual(copy.state, sim.state);
});

test('Permanence d’un secondaire achetée pendant son absence : retrait définitif', () => {
  const sim = make(), c = minor(sim, 'arthaud'), hq = sim.state.buildings.find(b => b.owner_id === 'arthaud');
  completePopulation(sim);
  const before = sim.state.money_pickups.reduce((sum, p) => sum + p.amount_cents, 0);
  knockOut(sim, c);
  assert.equal(sim.state.money_pickups.reduce((sum, p) => sum + p.amount_cents, 0) - before, 1.5 * 100000, '1,5 k€ lâchés par Arthaud');
  sim.step();
  assert.equal(hq.owner_id, null, 'fermée dès la chute');
  const buyer = sim.state.candidates.find(x => x.faction_id === 'le_pen');
  captureSite(sim, hq, buyer);
  for (let i = 0; i < sim.secondsToTicks(20) && !c.eliminated; i++) sim.step();
  assert.equal(c.eliminated, true, 'aucune réapparition'); assert.equal(hq.owner_id, 'le_pen'); assert.equal(hq.state, 'ACTIVE');
});

test('Élection : scores des mineurs affichés, seuls les principaux se qualifient, report libre au second tour', () => {
  const sim = make();
  completePopulation(sim);
  const fans = sim.state.npcs.filter(n => n.role === 'NEUTRE').slice(0, 4); fans.forEach(n => convertNeutral(sim, n, 'attal'));
  refreshElectoralState(sim.state);
  assert.ok(sim.state.actualGameState.national_support.attal > 0);
  startDebate(sim);
  assert.deepEqual([...sim.state.first_round_result.ranking].sort(), ['le_pen', 'melenchon', 'philippe']);
  assert.ok(sim.state.first_round_result.scores.attal > 0, 'score du mineur publié au premier tour');
  const model = electionModel({ ...sim.state, local_candidate_id: 'candidate:melenchon' });
  assert.equal(model.minors.length, 6); assert.ok(model.minors.find(x => x.f === 'attal').value > 0);
  const total = [...model.ranking, ...MINOR_FACTIONS].reduce((sum, f) => sum + (model.scores?.[f] ?? 0), 0);
  assert.ok(!model.scores || Math.abs(total - 100) < 1e-9, 'pourcentages sur toutes les voix exprimées');
  finishDebate(sim);
  assert.ok(sim.state.candidates.filter(c => c.minor).every(c => c.eliminated));
  assert.ok(fans.every(n => n.role === 'NEUTRE' && n.faction_id === null), 'électeurs libres au second tour');
  const copy = make(); copy.importSnapshot(sim.exportSnapshot());
  assert.deepEqual(copy.state.candidates.map(c => c.eliminated), sim.state.candidates.map(c => c.eliminated));
});

test('Tirage des remplaçants à part : il varie sans changer le reste de la partie, et une reprise garde son équipe', () => {
  const config = campaignConfig();
  const lineup = sim => sim.state.candidates.filter(c => c.minor).map(c => c.faction_id).join();
  const fixed = new GameSimulation(config, 2027), seen = new Set();
  let other = null;
  for (let s = 1; s <= 40; s++) {
    const sim = new GameSimulation(config, 2027, 'candidate:melenchon', {}, { lineupSeed: s });
    seen.add(lineup(sim));
    if (!other && lineup(sim) !== lineup(fixed)) other = sim;
  }
  assert.ok(seen.size >= 4, 'plusieurs équipes possibles');
  assert.equal(lineup(new GameSimulation(config, 2027, 'candidate:melenchon', {}, { lineupSeed: 2027 })), lineup(fixed), 'même graine, même équipe');
  // Le reste (PNJ, billets) ne dépend pas du tirage.
  assert.deepEqual(other.state.npcs.map(n => [n.id, n.x]), fixed.state.npcs.map(n => [n.id, n.x]));
  assert.deepEqual(other.state.money_pickups.map(p => p.x), fixed.state.money_pickups.map(p => p.x));
  // Reprise : une simulation neuve (autre tirage) reprend l'équipe de la sauvegarde.
  const resumed = new GameSimulation(config, 2027);
  resumed.importSnapshot(other.exportSnapshot());
  assert.equal(lineup(resumed), lineup(other));
});

test('Listes de candidats : du plus au moins probable en campagne, Macron en dernier', async () => {
  const { orderByAppearance } = await import('../src/simulation/minor-candidates.js');
  const { ALL_FACTIONS } = await import('../src/simulation/world.js');
  const { DEBATE_CANDIDATES, orderDebateCandidates } = await import('../src/presentation/debat/debate-selection.js');
  const config = campaignConfig();
  assert.deepEqual(orderByAppearance(config, ALL_FACTIONS), ['melenchon', 'le_pen', 'philippe', 'glucksmann', 'roussel', 'arthaud', 'retailleau',
    'dupont_aignan', 'attal', 'durif', 'riner', 'edouard_philippe', 'villepin', 'macron']);
  // Les chances réglées décident : un remplaçant plus probable que son titulaire passe devant lui.
  config.balance.minor_candidates.appearance_chance.durif = .8;
  orderDebateCandidates(config);
  const ids = DEBATE_CANDIDATES.map(c => c.id);
  assert.ok(ids.indexOf('durif') < ids.indexOf('dupont_aignan'));
  assert.equal(ids.at(-1), 'macron');
  orderDebateCandidates(campaignConfig());
});
