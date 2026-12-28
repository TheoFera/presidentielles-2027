import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campaignConfig } from '../scripts/validate-campaign.mjs';
import { GameSimulation } from '../src/simulation/game-simulation.js';
import { CampaignStyleSystem, CAMPAIGN_STYLES, normalizeCampaignProfile, isCampaignStyleUnlocked, unlockCampaignStyle, styleInfluenceMultiplier, styleTagWeight, oppositeBiome } from '../src/simulation/campaign-styles.js';
import { captureSite } from '../src/simulation/strategic-sites.js';
import { combatState, hit } from '../src/simulation/combat-state.js';
import { beginCombatTick, activateUltimate, requestAttack, updateCombat } from '../src/simulation/combat.js';
import { updateCandidateResistance } from '../src/simulation/candidate-resistance.js';
import { CampaignEventDirector, resolveCampaignEvent } from '../src/simulation/campaign-events.js';
import { characterAssetId } from '../src/presentation/personnages/illustrated-characters.js';
import { saveCampaignProfile, loadCampaignProfile } from '../src/presentation/menus/campaign-profile.js';
import { withEuropeUltimate } from './reserve-ultimates.js';

const allUnlocked = () => ({ unlocked_campaign_styles: Object.fromEntries(Object.entries(CAMPAIGN_STYLES).map(([f, styles]) => [f, styles.map(s => s.id)])) });
const make = (profile = allUnlocked()) => new GameSimulation(campaignConfig(), 42, 'candidate:melenchon', profile);
function establish(sim, candidate = sim.state.candidates[0]) {
  const hq = sim.state.buildings.find(b => b.type === 'permanence' && !b.owner_id);
  candidate.x = hq.x; captureSite(sim, hq, candidate); return hq;
}
function choose(sim, candidate, id) {
  CampaignStyleSystem.open(sim, candidate, !candidate.current_campaign_style);
  assert.equal(CampaignStyleSystem.select(sim, candidate, id), true);
}
function tickCombat(sim, ticks = 1) {
  for (let i = 0; i < ticks; i++) { sim.state.tick++; beginCombatTick(sim); updateCombat(sim); }
}
function isolate(sim, faction, styleId) {
  sim.state.npcs = []; const actor = sim.state.candidates.find(c => c.faction_id === faction);
  actor.x = 100; actor.facing = 1;
  for (const c of sim.state.candidates) if (c !== actor) c.x = 250 + sim.state.candidates.indexOf(c) * 100;
  choose(sim, actor, styleId); return actor;
}
function supporter(sim, x = 101) {
  const zone = sim.state.world.subzones[0], npc = sim.spawn(zone, x);
  npc.role = 'SYMPATHISANT'; npc.faction_id = 'le_pen'; npc.hidden_durability = sim.config.balance.physical_units.sympathisant.hidden_durability;
  return npc;
}

test('Neuf styles, trois par candidat, trois déblocages persistants par défaut', () => {
  const profile = normalizeCampaignProfile();
  for (const [f, styles] of Object.entries(CAMPAIGN_STYLES)) {
    assert.equal(styles.length, 3); assert.equal(profile.unlocked_campaign_styles[f].length, 1);
    assert.equal(isCampaignStyleUnlocked(profile, f, styles[0].id), true);
    assert.equal(isCampaignStyleUnlocked(profile, f, styles[1].id), false);
  }
  const next = unlockCampaignStyle(profile, 'melenchon', 'melenchon_populiste');
  const storage = { value: null, setItem(_key, value) { this.value = value; }, getItem() { return this.value; } };
  saveCampaignProfile(next, storage);
  assert.deepEqual(loadCampaignProfile(storage), next);
  assert.equal(isCampaignStyleUnlocked(profile, 'melenchon', 'melenchon_populiste'), false);
});

test('Profil « betatest » : tous les styles débloqués en campagne', () => {
  const profile = { nickname: ' BetaTest ' };
  for (const [f, styles] of Object.entries(CAMPAIGN_STYLES)) for (const s of styles) assert.equal(isCampaignStyleUnlocked(profile, f, s.id), true);
  assert.equal(isCampaignStyleUnlocked(profile, 'melenchon', 'style_inconnu'), false);
});

test('Premier QG : choix obligatoire, monde figé, styles verrouillés refusés', () => {
  const sim = make({}), c = sim.state.candidates[0];
  assert.equal(c.current_campaign_style, null); establish(sim);
  assert.equal(sim.state.campaign_style_selection.mandatory, true);
  sim.applyCommand({ type: 'CancelCampaignStyle', candidateId: c.id });
  const before = sim.state.tick; sim.step(); assert.equal(sim.state.tick, before);
  sim.applyCommand({ type: 'SelectCampaignStyle', candidateId: c.id, styleId: 'melenchon_populiste' });
  assert.equal(c.current_campaign_style, null);
  sim.applyCommand({ type: 'SelectCampaignStyle', candidateId: c.id, styleId: 'melenchon_universaliste' });
  assert.equal(sim.state.campaign_style_selection, null); assert.equal(c.current_campaign_style, 'melenchon_universaliste');
});

test('Changer remplace le bonus, vide la charge et conserve scores, bâtiments et PNJ', () => {
  const sim = make(), c = sim.state.candidates[0]; establish(sim); choose(sim, c, 'melenchon_universaliste');
  assert.equal(styleInfluenceMultiplier(sim.config, c, 'paris_19e'), 1.1);
  const npcs = structuredClone(sim.state.npcs), buildings = structuredClone(sim.state.buildings), scores = structuredClone(sim.state.electorate);
  const art = sim.state.npcs.map(n => characterAssetId(n, sim.state)); c.special_charge = 100;
  choose(sim, c, 'melenchon_populiste');
  assert.equal(c.special_charge, 0); assert.equal(styleInfluenceMultiplier(sim.config, c, 'paris_19e'), 1);
  assert.equal(styleInfluenceMultiplier(sim.config, c, 'periurbain_usine'), 1.1);
  assert.deepEqual(sim.state.npcs, npcs); assert.deepEqual(sim.state.buildings, buildings); assert.deepEqual(sim.state.electorate, scores);
  assert.deepEqual(sim.state.npcs.map(n => characterAssetId(n, sim.state)), art);
});

test('Style définitif : rester au QG ne rouvre jamais le choix', () => {
  const sim = make(), c = sim.state.candidates[0]; establish(sim); choose(sim, c, 'melenchon_universaliste');
  sim.applyCommand({ type: 'HoldCampaignStyle', candidateId: c.id, active: true });
  for (let i = 0; i < sim.secondsToTicks(20); i++) { sim.state.tick++; CampaignStyleSystem.update(sim); }
  assert.equal(sim.state.campaign_style_selection, null); assert.equal(c.current_campaign_style, 'melenchon_universaliste');
});

test('Un événement garde ses multiplicateurs après changement de style', () => {
  const config = campaignConfig(); config.balance.campaign_events.event_enabled = true;
  const sim = new GameSimulation(config, 42, 'candidate:melenchon', allUnlocked()), c = sim.state.candidates[0]; choose(sim, c, 'melenchon_universaliste');
  const event = CampaignEventDirector.start(sim, { family: 'RASSEMBLEMENT', biomeId: 'paris_19e' }); assert.ok(event);
  const frozen = structuredClone(event.style_snapshot); choose(sim, c, 'melenchon_populiste');
  assert.deepEqual(event.style_snapshot, frozen); assert.equal(frozen.melenchon.biome_multipliers.paris_19e, 1.1);
  assert.equal(styleTagWeight(sim.config, c, ['industry']), 1.5);
  resolveCampaignEvent(sim, event, 'RESOLVED', c.faction_id);
  assert.deepEqual(event.style_snapshot, frozen);
});

test('Coup dans le vide : zéro charge ; contact normal : charge configurée', () => {
  const sim = make(), c = isolate(sim, 'melenchon', 'melenchon_universaliste');
  requestAttack(sim, c); tickCombat(sim, sim.hz); assert.equal(c.special_charge, 0);
  c.combat = combatState(); supporter(sim); requestAttack(sim, c); tickCombat(sim, sim.hz);
  assert.equal(c.special_charge, sim.config.balance.special_charge.points_per_light_hit);
});

for (const [faction, styles] of Object.entries(CAMPAIGN_STYLES)) for (const style of styles) {
  test(`${style.ultimate.name} : activation selon le mode du style`, () => {
    const sim = make(), c = isolate(sim, faction, style.id); c.special_charge = sim.config.balance.special_charge.required_points;
    activateUltimate(sim, c); tickCombat(sim);
    if (style.ultimate.kind === 'BARDELLA') { assert.equal(c.special_charge, 0); assert.equal(c.bardella_guardian_armed, true); assert.equal(sim.state.powers.length, 0); }
    else { assert.equal(c.special_charge, 0); assert.equal(sim.state.powers[0].kind, style.ultimate.kind); }
  });
  test(`${style.ultimate.name} : sauvegarde pendant l’ultime`, () => {
    const sim = make(), c = sim.state.candidates.find(c => c.faction_id === faction);
    choose(sim, c, style.id); c.special_charge = sim.config.balance.special_charge.required_points;
    if (style.ultimate.kind === 'BARDELLA') {
      activateUltimate(sim, c);
      const enemy = sim.state.candidates.find(other => other !== c);
      activateUltimate(sim, c);
  hit(sim, enemy, c, { damage: 999, knockback: 0 }, 'test:save-ko');
    } else { activateUltimate(sim, c); tickCombat(sim); }
    const restored = make(); restored.importSnapshot(sim.exportSnapshot());
    assert.deepEqual(restored.state, sim.state);
    tickCombat(sim, 30); tickCombat(restored, 30);
    assert.deepEqual(restored.state, sim.state);
  });
}

test('Vague : dommages d’ultime sans recharge', () => {
  const sim = make(), c = isolate(sim, 'le_pen', 'le_pen_souverainiste');
  const n = supporter(sim, 102); n.faction_id = 'melenchon'; c.special_charge = sim.config.balance.special_charge.required_points;
  activateUltimate(sim, c); tickCombat(sim, sim.hz); assert.equal(n.role, 'DEMOBILISE'); assert.equal(c.special_charge, 0);
});

test('Déferlante : sept silhouettes, apparition puis disparition complète', () => {
  const sim = make(), c = isolate(sim, 'melenchon', 'melenchon_communautariste');
  c.special_charge = sim.config.balance.special_charge.required_points; activateUltimate(sim, c); tickCombat(sim);
  assert.equal(sim.state.temporary_units.length, 7);
  const first = sim.state.temporary_units[0], x = first.x;
  tickCombat(sim); assert.equal(first.x, x);
  tickCombat(sim, sim.secondsToTicks(5)); assert.equal(sim.state.temporary_units.length, 0); assert.equal(c.special_charge, 0);
});

test('Écharpe : allonge, plusieurs cibles et retour au mouvement normal', () => {
  const sim = make(), c = isolate(sim, 'philippe', 'philippe_notable');
  c.special_charge = sim.config.balance.special_charge.required_points; activateUltimate(sim, c); tickCombat(sim, sim.hz);
  const a = supporter(sim, 102.4), b = supporter(sim, 103.1);
  const before = a.hidden_durability;
  c.combat = combatState(); requestAttack(sim, c); tickCombat(sim, sim.hz);
  assert.ok(a.hidden_durability < before); assert.ok(b.hidden_durability < before); assert.equal(c.special_charge, 0);
  tickCombat(sim, sim.secondsToTicks(4)); assert.equal(c.ultimate_effect, null);
  c.combat = combatState(); requestAttack(sim, c); tickCombat(sim); assert.equal(sim.state.attacks.find(a => a.owner_id === c.id).kind, 'CANDIDATE');
});

test('Feu : zone temporaire, brûlure rafraîchie et nettoyage au changement', () => {
  const sim = make(), c = isolate(sim, 'melenchon', 'melenchon_populiste'), enemy = sim.state.candidates[1]; enemy.x = 103;
  c.special_charge = sim.config.balance.special_charge.required_points; activateUltimate(sim, c); tickCombat(sim, sim.hz);
  const power = sim.state.powers.find(p => p.kind === 'FIRE'); assert.ok(power.fire_zone);
  const firstExpiry = power.burns[enemy.id].expires_tick;
  tickCombat(sim, sim.hz); assert.ok(power.burns[enemy.id].expires_tick > firstExpiry); assert.equal(c.special_charge, 0);
  choose(sim, c, 'melenchon_universaliste'); assert.equal(sim.state.powers.length, 0); assert.equal(sim.state.projectiles.length, 0); assert.equal(c.ultimate_effect, null);
});

test('Zemmour : un PNJ intercepte la bulle et quatre coups légers suffisent', () => {
  const sim = make(), c = isolate(sim, 'le_pen', 'le_pen_zemmouriste'); c.special_charge = sim.config.balance.special_charge.required_points;
  const target = sim.state.candidates[0]; target.x = 110;
  const n = supporter(sim, 103); n.faction_id = 'melenchon'; const hp = target.resistance;
  activateUltimate(sim, c); tickCombat(sim, sim.hz); assert.ok(n.hidden_durability < sim.config.balance.physical_units.sympathisant.hidden_durability); assert.equal(target.resistance, hp);
  const summon = sim.state.temporary_units.find(t => t.role === 'ZEMMOUR');
  for (let i = 0; i < 4; i++) hit(sim, target, summon, { damage: sim.config.balance.candidate_combat.light_hit_hidden_damage, knockback: 0 }, `test:${i}`);
  assert.equal(summon.expired, true);
});

test('Bardellisation : une seule relève ; KO suivant et respawn sous forme Marine', () => {
  const sim = make(), c = isolate(sim, 'le_pen', 'le_pen_gouvernement'), enemy = sim.state.candidates[0];
  c.special_charge = sim.config.balance.special_charge.required_points;
  activateUltimate(sim, c);
  hit(sim, enemy, c, { damage: 999, knockback: 1 }, 'test:ko');
  assert.equal(c.is_ko, false); assert.equal(c.bardella_form, true); assert.equal(c.resistance, sim.config.balance.candidate_combat.resistance_max * sim.config.balance.specials.bardella.revive_resistance_ratio); assert.equal(c.special_charge, 0);
  choose(sim, c, 'le_pen_souverainiste'); choose(sim, c, 'le_pen_gouvernement'); c.special_charge = sim.config.balance.special_charge.required_points;
  activateUltimate(sim, c);
  sim.state.tick += sim.secondsToTicks(sim.config.balance.specials.bardella.revive_invulnerable_seconds);
  hit(sim, enemy, c, { damage: 999, knockback: 1 }, 'test:second-ko'); assert.equal(c.is_ko, true);
  sim.state.tick = c.respawn_tick; updateCandidateResistance(sim); assert.equal(c.is_ko, false); assert.equal(c.bardella_form, false);
});

test('Super Européiste : riposte en mêlée et aux militants, aucun renvoi à distance d’un candidat, nettoyage au KO', () => withEuropeUltimate(() => {
  const sim = make(), c = isolate(sim, 'philippe', 'philippe_europeiste'), enemy = sim.state.candidates[0];
  c.special_charge = sim.config.balance.special_charge.required_points; activateUltimate(sim, c); tickCombat(sim);
  const before = enemy.resistance; hit(sim, enemy, c, { damage: 7, knockback: 1 }, 'test:melee'); assert.equal(enemy.resistance, before - 7); assert.ok(c.resistance < sim.config.balance.candidate_combat.resistance_max);
  const after = enemy.resistance; hit(sim, enemy, c, { ranged: true, damage: 1, knockback: 1 }, 'test:ranged'); assert.equal(enemy.resistance, after);
  const militant = supporter(sim, 140); militant.role = 'MILITANT'; militant.hidden_durability = 100; const durability = militant.hidden_durability;
  hit(sim, militant, c, { kind: 'VERBAL', ranged: true, damage: 1, knockback: 1 }, 'test:militant'); assert.ok(militant.hidden_durability < durability, 'La pique d’un militant est renvoyée');
  hit(sim, enemy, c, { ranged: true, damage: 999, knockback: 1 }, 'test:ko'); assert.equal(c.ultimate_effect, null); assert.equal(sim.state.powers.length, 0);
}));

test('Le maintien et les styles se sauvegardent ; une sauvegarde invalide est atomiquement rejetée', () => {
  const a = make(), c = a.state.candidates[0]; choose(a, c, 'melenchon_universaliste');
  const b = make(); b.importSnapshot(a.exportSnapshot()); assert.deepEqual(a.state, b.state);
  const bad = JSON.parse(a.exportSnapshot()); bad.candidates[0].current_campaign_style = 'le_pen_souverainiste';
  assert.throws(() => a.importSnapshot(bad)); assert.deepEqual(a.state, b.state);
});

test('Le style divise par 4 la persuasion dans son biome et la double dans le biome opposé, militants compris', () => {
  const sim = make(), c = sim.state.candidates[0]; establish(sim); choose(sim, c, 'melenchon_universaliste');
  sim.state.buildings = [];
  const persuasion = sim.config.balance.persuasion, base = persuasion.candidate_base_seconds * persuasion.melenchon_personal_time_multiplier;
  const centre = biome => sim.state.world.subzones.find(z => z.biome_id === biome).center;
  const ticks = (actor, biome) => sim.persuasionTicks({ ...actor, x: centre(biome) });
  assert.equal(ticks(c, 'paris_19e'), sim.secondsToTicks(base / 4));
  assert.equal(ticks(c, 'campagne'), sim.secondsToTicks(base * 2));
  assert.equal(ticks(c, 'banlieue'), sim.secondsToTicks(base));
  const militant = { id: 'test:militant', role: 'MILITANT', faction_id: 'melenchon' };
  assert.equal(ticks(militant, 'paris_19e'), sim.secondsToTicks(persuasion.militant_base_seconds / 4));
  assert.equal(ticks(militant, 'campagne'), sim.secondsToTicks(persuasion.militant_base_seconds * 2));
});

test('Biomes opposés sur la carte', () => {
  const config = campaignConfig();
  assert.deepEqual(['paris_19e', 'quartiers_riches', 'banlieue'].map(b => oppositeBiome(config, b)), ['campagne', 'periurbain_usine', 'retraites']);
  assert.equal(oppositeBiome(config, 'campagne'), 'paris_19e');
});

test('Les coups de Le Pen font plus de dégâts aux sympathisants', () => {
  const sim = make(); sim.state.buildings = [];
  const damage = sim.config.balance.candidate_combat.light_hit_hidden_damage;
  const strike = faction => {
    const source = sim.state.candidates.find(c => c.faction_id === faction);
    const target = sim.state.npcs.find(n => n.role === 'NEUTRE');
    Object.assign(target, { role: 'SYMPATHISANT', faction_id: 'melenchon', x: source.x, hidden_durability: 30, combat: combatState() });
    return hit(sim, source, target, { damage, knockback: 0 }, `test:${faction}`).damage;
  };
  assert.equal(strike('le_pen'), damage * sim.config.balance.candidate_combat.le_pen_sympathisant_damage_multiplier);
  assert.equal(strike('philippe'), damage);
});

test('Styles de Lisnard : Notable local offert, Kärcher favorisé chez les Retraités et les Riches, Tronçonneuse chez les Riches', () => {
  const [notable, karcher, chainsaw] = CAMPAIGN_STYLES.philippe;
  assert.deepEqual([notable.id, notable.name, notable.ultimate.kind], ['philippe_notable', 'Notable local', 'SCARF']);
  assert.deepEqual(normalizeCampaignProfile({}).unlocked_campaign_styles.philippe, ['philippe_notable']);
  assert.deepEqual(notable.style_biomes, ['retraites']);
  assert.deepEqual([karcher.name, karcher.ultimate.kind, karcher.style_biomes], ['Kärcher', 'KARCHER', ['quartiers_riches', 'retraites']]);
  assert.deepEqual([chainsaw.name, chainsaw.ultimate.name, chainsaw.ultimate.kind, chainsaw.style_biomes], ['Tronçonneuse', 'Tronçonneuse administrative', 'CHAINSAW', ['quartiers_riches']]);
  const sim = make(), c = isolate(sim, 'philippe', 'philippe_gestionnaire'), config = sim.config;
  for (const biome of ['quartiers_riches', 'retraites']) assert.ok(styleInfluenceMultiplier(config, c, biome) > 1, biome);
});

test('Tronçonneuse de Lisnard : il fonce droit devant, taille une fois chaque adversaire, un saut l’esquive mais pas un dash', () => {
  const s = campaignConfig().balance.specials.chainsaw;
  const charge = (setupTarget) => {
    const sim = make(), c = isolate(sim, 'philippe', 'philippe_europeiste'), enemy = sim.state.candidates.find(x => x.faction_id === 'melenchon');
    enemy.x = c.x + 4; enemy.resistance = sim.config.balance.candidate_combat.resistance_max;
    c.special_charge = sim.config.balance.special_charge.required_points; activateUltimate(sim, c);
    assert.equal(c.ultimate_effect?.kind, 'CHAINSAW');
    const x0 = c.x, hp0 = enemy.resistance;
    for (let i = 0; i < Math.ceil(sim.hz * (s.windup_seconds + s.charge_seconds + s.recovery_seconds)) + 2; i++) {
      setupTarget?.(sim, enemy, c); tickCombat(sim);
    }
    return { lost: hp0 - enemy.resistance, travelled: c.x - x0, c, enemy };
  };
  const plain = charge();
  assert.ok(plain.travelled > 8, `Charge de ${plain.travelled} unités`);
  assert.equal(plain.lost, s.damage, 'Une seule entaille par adversaire');
  assert.equal(plain.c.ultimate_effect, null);
  // Un adversaire en l'air au moment où la lame passe n'est pas touché.
  const jumped = charge((sim, enemy) => { enemy.combat.jump_tick ??= sim.state.tick; enemy.combat.height = 1; });
  assert.equal(jumped.lost, 0, 'Le saut passe par-dessus la lame');
  // Le dash ne protège pas de la tronçonneuse.
  const dashed = charge((sim, enemy) => { enemy.dash_active = true; enemy.dash_invulnerable_until_tick = sim.state.tick + 100; });
  assert.equal(dashed.lost, s.damage, 'Le dash ne l’esquive pas');
});

test('Kärcher de Lisnard : il arrose droit devant, repousse et touche par rafales, sans frapper en même temps', () => {
  const sim = make(), c = isolate(sim, 'philippe', 'philippe_gestionnaire'), enemy = sim.state.candidates.find(x => x.faction_id === 'melenchon');
  const s = sim.config.balance.specials.karcher;
  enemy.x = c.x + 1.5; enemy.resistance = sim.config.balance.candidate_combat.resistance_max;
  const behind = sim.state.candidates.find(x => x.faction_id === 'le_pen'); behind.x = c.x - 1.5; const behindHp = behind.resistance;
  c.special_charge = sim.config.balance.special_charge.required_points; activateUltimate(sim, c);
  assert.equal(c.ultimate_effect?.kind, 'KARCHER');
  const x0 = enemy.x, hp0 = enemy.resistance;
  for (let i = 0; i < Math.ceil(sim.hz * (s.windup_seconds + s.spray_seconds)) + 2; i++) tickCombat(sim);
  const lost = hp0 - enemy.resistance;
  assert.ok(lost >= 40 && lost <= 60, `Dégâts du jet : ${lost}`);
  assert.ok(enemy.x > x0 + 2, 'Le jet repousse');
  assert.equal(behind.resistance, behindHp, 'Rien derrière lui');
  assert.equal(c.ultimate_effect, null);
});
