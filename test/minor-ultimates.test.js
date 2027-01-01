import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignConfig } from '../scripts/validate-campaign.mjs';
import { GameSimulation } from '../src/simulation/game-simulation.js';
import { activateUltimate, beginCombatTick, updateCombat, requestAttack, cancelCurrentAttack, wallBlockedPosition, ultimateBlockedReason, separateCandidates } from '../src/simulation/combat.js';
import { nearestEnemy, hit, combatState, movementBlocked } from '../src/simulation/combat-state.js';
import { candidateTravelSpeed } from '../src/simulation/vehicles.js';
import { MINOR_ULTIMATES, pendingSatchel } from '../src/simulation/minor-ultimate-catalog.js';
import { barrierBlockedPosition } from '../src/simulation/minor-ultimates.js';
import { aiCombatCommands } from '../src/simulation/ai-combat.js';
import { debateModeTarget } from '../src/simulation/debate-mode.js';
import { candidateOpacity, flattenScale } from '../src/presentation/personnages/candidate-visibility.js';
import { drawMinorUltimateEffects } from '../src/presentation/effets/minor-ultimates.js';
import { minorUltimateAtlases } from '../src/presentation/effets/minor-ultimate-art.js';
import { visualManifest } from '../src/presentation/rendu/visual-manifest.js';
import { readPng } from '../scripts/lib/png.mjs';
import { CampaignPrediction } from '../src/network/campaign-prediction.js';
import { encodePresentationState } from '../src/network/state-stream.js';
import { retireMinorsForSecondRound } from '../src/simulation/minor-candidates.js';
import { DEBATE_ONLY_FACTIONS } from '../src/simulation/world.js';
import { DebateMatch, debateModeAICommands } from '../src/simulation/debate-mode.js';
import { minorUltimateGesture, minorBarrierPose } from '../src/presentation/effets/minor-ultimate-gestures.js';
import { withDeliveryUltimate } from './reserve-ultimates.js';
import { deliveryPlanePose, deliveryMissilePose } from '../src/presentation/effets/minor-delivery-flight.js';
import { sausageFlightPose, SAUSAGE_HELD_ANGLE } from '../src/presentation/effets/minor-sausage-flight.js';
import { candidateExtraPose } from '../src/presentation/personnages/candidate-extra-poses.js';
import { characterFrameScale, CHARACTER_HEIGHT_RATIO } from '../src/presentation/personnages/character-scale.js';

// Durif, Riner et Édouard Philippe remplacent Dupont-Aignan et Attal selon une chance : chaque test fixe qui est en campagne.
const configs = new Map();
const configFor = faction => {
  if (!configs.has(faction)) {
    const c = campaignConfig();
    c.balance.minor_candidates.appearance_chance = { durif: faction === 'durif' ? 1 : 0, riner: faction === 'riner' ? 1 : 0,
      edouard_philippe: faction === 'edouard_philippe' ? 1 : 0, villepin: faction === 'villepin' ? 1 : 0 };
    configs.set(faction, c);
  }
  return configs.get(faction);
};
const config = configFor('titulaires');
function setup(faction) {
  const config = configFor(faction);
  const sim = new GameSimulation(config, 42), owner = sim.state.candidates.find(c => c.faction_id === faction);
  const target = sim.state.candidates.find(c => c.faction_id === 'philippe');
  sim.state.tick = 120; sim.state.npcs = [];
  for (const c of sim.state.candidates) { c.x = 200; c.campaign_active = true; }
  owner.x = 100; owner.facing = 1; owner.special_charge = config.balance.special_charge.required_points;
  target.x = 104; target.resistance = 100;
  sim.state.local_candidate_id = owner.id;
  return { sim, owner, target };
}
function tick(sim, count = 1) {
  for (let n = 0; n < count; n++) { sim.state.tick++; beginCombatTick(sim); updateCombat(sim); }
}

// Macron n'a pas de place sur la carte : son ultime est vérifié en Débat télé plus bas.
for (const [faction, ultimate] of Object.entries(MINOR_ULTIMATES).filter(([f]) => !DEBATE_ONLY_FACTIONS.includes(f))) {
  test(`${faction} : ultime personnel, consommation unique et sauvegarde reproductible`, () => {
    const config = configFor(faction);
    const sim = new GameSimulation(config, 42), owner = sim.state.candidates.find(c => c.faction_id === faction);
    owner.special_charge = config.balance.special_charge.required_points;
    assert.equal(ultimateBlockedReason(sim, owner), null);
    activateUltimate(sim, owner); tick(sim, 3);
    assert.equal(owner.special_charge, 0);
    assert.equal(sim.state.powers.at(-1)?.kind, ultimate.kind);
    const copy = new GameSimulation(config, 42); copy.importSnapshot(sim.exportSnapshot());
    assert.deepEqual(copy.state, sim.state);
    tick(sim, 30); tick(copy, 30); assert.deepEqual(copy.state, sim.state);
  });
}

test('Roussel : pousse à l’aller, touche une fois par trajet et ramène au retour', () => {
  const { sim, owner, target } = setup('roussel'); target.x = 102;
  activateUltimate(sim, owner);
  while (!sim.state.hit_results.length) tick(sim);
  assert.ok(target.combat.knockback_velocity > 0);
  const firstHp = target.resistance; tick(sim, 4); assert.equal(target.resistance, firstHp);
  while (!sim.state.powers[0].returning) tick(sim);
  target.x = 105; const before = target.x;
  while (sim.state.powers.length) tick(sim);
  assert.equal(sim.state.hit_results.filter(h => h.target_id === target.id).length, 2);
  assert.ok(target.x < before && Math.abs(target.x - owner.x) <= 1.1);
});

test('Roussel : armement sans projectile actif, rattrapage visible puis rangement sans nouveau dégât', () => {
  for (const facing of [-1, 1]) {
    const { sim, owner, target } = setup('roussel'); owner.facing = facing; target.x = owner.x + facing * .6;
    activateUltimate(sim, owner); const p = sim.state.powers[0];
    while (sim.state.tick < p.launch_tick - 1) { tick(sim); assert.equal(p.x, owner.x); assert.equal(target.resistance, 100); }
    tick(sim); assert.equal(p.launched, true); assert.ok((p.x - owner.x) * facing > 0);
    while (p.caught_tick == null) tick(sim);
    assert.equal(p.x, owner.x); assert.ok(p.expires_tick > sim.state.tick);
    const copy = new GameSimulation(config, 42);
    const snapshot = JSON.parse(sim.exportSnapshot()); snapshot.local_candidate_id = 'candidate:philippe';
    copy.importSnapshot(JSON.stringify(snapshot));
    const hp = target.resistance, caught = p.caught_tick;
    owner.x += facing; target.x = owner.x; tick(sim);
    assert.equal(p.x, owner.x); assert.equal(p.caught_tick, caught); assert.equal(target.resistance, hp);
    tick(sim, sim.secondsToTicks(config.balance.minor_ultimates.sausage.catch_seconds));
    assert.equal(sim.state.powers.length, 0);
    tick(copy, sim.secondsToTicks(config.balance.minor_ultimates.sausage.catch_seconds));
    assert.equal(copy.state.powers.length, 0);
  }
});

test('Gestes : objet tenu avant le lâcher, mains ouvertes au départ et deux poses de récupération', () => {
  for (const faction of ['roussel', 'attal']) {
    const { sim, owner } = setup(faction); activateUltimate(sim, owner); const p = sim.state.powers[0];
    const pose = tick => minorUltimateGesture(p, tick, sim.hz, config.balance.minor_ultimates);
    assert.equal(pose(p.started_tick).held, true);
    assert.equal(pose(p.launch_tick - 1).held, true);
    assert.equal(pose(p.launch_tick).held, undefined); assert.equal(pose(p.launch_tick).index, 3);
    assert.equal(pose(p.launch_tick + sim.secondsToTicks(.15)).index, 4);
    if (faction === 'roussel') {
      p.returning = true;
      assert.equal(minorUltimateGesture(p, p.launch_tick + sim.hz, sim.hz, config.balance.minor_ultimates, .5).index, 5);
      p.caught_tick = p.launch_tick + sim.hz;
      assert.equal(pose(p.caught_tick).index, 6);
      assert.equal(pose(p.caught_tick + sim.secondsToTicks(.25)).index, 7);
      assert.equal(pose(p.caught_tick).held, true);
    }
  }
});

test('Roussel : raccord exact à la main au lâcher, au demi-tour et au rattrapage dans les deux sens', () => {
  const b = config.balance.minor_ultimates.sausage;
  for (const direction of [-1, 1]) for (const height of [80, 145, 220]) {
    const geometry = { x: 100, y: 180, release: { x: 84, y: 176 }, releaseOrigin: { x: 100, y: 180 },
      catchHand: { x: 210 + direction * height * .25, y: 160 }, ownerOrigin: { x: 210, y: 180 }, distance: 8, turnDistance: 8 };
    const p = { direction, launch_tick: 100, travelled: b.release_offset, returning: false };
    const release = sausageFlightPose(p, 100, 30, b, geometry);
    assert.equal(release.x, geometry.release.x); assert.equal(release.y, geometry.release.y);
    assert.equal(release.angle, SAUSAGE_HELD_ANGLE * direction);
    p.travelled = b.range;
    const outgoing = sausageFlightPose(p, 120, 30, b, geometry);
    p.returning = true;
    assert.deepEqual(sausageFlightPose(p, 120, 30, b, geometry), outgoing);
    p.catch_started_tick = 130; p.catch_start_distance = 2;
    geometry.x = geometry.ownerOrigin.x; geometry.distance = 0;
    const caught = sausageFlightPose(p, 136, 30, b, geometry);
    assert.equal(caught.x, geometry.catchHand.x); assert.equal(caught.y, geometry.catchHand.y);
    assert.ok(Math.abs(Math.sin(caught.angle - SAUSAGE_HELD_ANGLE * direction)) < 1e-10);
    const rotation = [2,1.5,1,.5,0].map(distance => sausageFlightPose(p, 136, 30, b, {...geometry,distance}).angle * direction);
    assert.ok(rotation.every((angle, i) => !i || angle >= rotation[i-1]), 'La rotation ne doit pas s’inverser avant la prise.');
  }
});

test('Roussel : la saucisse rejoint un lanceur mobile et la sauvegarde conserve les raccords du retour', () => {
  const { sim, owner, target } = setup('roussel'); target.x = 200;
  activateUltimate(sim, owner); const p = sim.state.powers[0];
  while (!p.returning) tick(sim);
  assert.equal(p.launch_x, 100); assert.equal(p.turn_x, p.x);
  owner.x = 98;
  const copy = new GameSimulation(config, 42);
  const snapshot = JSON.parse(sim.exportSnapshot()); snapshot.local_candidate_id = 'candidate:philippe';
  copy.importSnapshot(JSON.stringify(snapshot)); sim.state.local_candidate_id = 'candidate:philippe';
  for (let n = 0; n < 120 && p.caught_tick == null; n++) { tick(sim); tick(copy); assert.deepEqual(copy.state, sim.state); }
  assert.ok(p.caught_tick != null); assert.equal(p.x, owner.x);
});

test('Glucksmann, Attal et Roussel : hauteur constante et échelle uniforme des nouvelles poses au sol', () => {
  for (const name of ['phone', 'satchelThrow', 'sausageThrow']) {
    const atlas = minorUltimateAtlases[name];
    for (const height of [80, 145, 220]) for (const [index, frame] of atlas.frames.entries()) {
      const scale = characterFrameScale(atlas, index, height);
      assert.ok(Math.abs(frame[3] * scale - height * CHARACTER_HEIGHT_RATIO * (name === 'phone' ? .92 : 1)) < 1e-9);
      assert.ok(frame[4] >= frame[0] && frame[4] <= frame[0] + frame[2]);
      assert.equal(frame[5], frame[1] + frame[3]);
    }
  }
});

test('Livraison (en réserve) : une seule pose et une seule oreille pendant toute la conversation', () => withDeliveryUltimate(() => {
  const { sim, owner } = setup('glucksmann'); activateUltimate(sim, owner); const p = sim.state.powers[0];
  const poses = Array.from({length: sim.secondsToTicks(config.balance.minor_ultimates.delivery.call_seconds)}, (_, n) => minorUltimateGesture(p, p.started_tick + n, sim.hz, config.balance.minor_ultimates));
  assert.equal(poses[0].index, 1); assert.equal(poses.at(-1).index, 3);
  assert.ok(poses.slice(Math.ceil(poses.length * .2), Math.ceil(poses.length * .82)).every(pose => pose.index === 2));
  assert.equal(minorUltimateAtlases.phone.frames.length, 4);
}));

test('Livraison (en réserve) : retour direct à la garde après l’appel pendant la récupération de l’ultime', () => withDeliveryUltimate(() => {
  for (const facing of [-1, 1]) {
    const { sim, owner } = setup('glucksmann'); owner.facing = facing;
    activateUltimate(sim, owner); const power = sim.state.powers[0];
    const callTicks = sim.secondsToTicks(config.balance.minor_ultimates.delivery.call_seconds);
    tick(sim, callTicks);
    let recoveryFrames = 0;
    while (owner.combat.attack_id) {
      assert.equal(minorUltimateGesture(power, sim.state.tick, sim.hz, config.balance.minor_ultimates), null);
      const pose = candidateExtraPose(owner, sim.state, config, true);
      assert.equal(pose?.name, 'combat_idle'); assert.equal(pose.sheet, 'guardIdle');
      assert.equal(pose.direction, facing);
      recoveryFrames++; tick(sim);
    }
    assert.ok(recoveryFrames > 0, 'La récupération doit être couverte par le contrôle du raccord.');
  }
}));

test('Retailleau : longueur constante à l’apparition, debout et pendant toute la bascule', () => {
  const { sim, owner } = setup('retailleau'); activateUltimate(sim, owner); const p = sim.state.powers[0];
  const b = config.balance.minor_ultimates.barrier;
  for (const height of [80, 150, 220]) for (let tick = p.started_tick; tick <= p.expires_tick; tick++) {
    const pose = minorBarrierPose(p, tick, sim.hz, b, height);
    assert.equal(pose.height, b.height * height); assert.ok(pose.reveal >= 0 && pose.reveal <= 1);
    assert.ok(pose.progress >= 0 && pose.progress <= 1);
  }
});

test('NDA : disparition progressive, joueur visible, IA aveugle et attaques de zone toujours possibles', () => {
  const { sim, owner, target } = setup('dupont_aignan'); target.x = 101;
  target.combat.target_id = owner.id; activateUltimate(sim, owner);
  assert.equal(target.combat.target_id, null);
  assert.equal(candidateOpacity(owner, sim.state, config), 1);
  tick(sim, sim.secondsToTicks(.35));
  assert.equal(candidateOpacity(owner, sim.state, config), .28);
  const otherView = { ...sim.state, local_candidate_id: target.id };
  assert.equal(candidateOpacity(owner, otherView, config), 0);
  assert.equal(nearestEnemy(sim.state, target, 3), null);
  assert.equal(debateModeTarget(sim.state, config, target)?.id === owner.id, false);
  const bubble = { id: 'projectile:test', kind: 'BUBBLE', owner_id: target.id, faction_id: target.faction_id,
    target_id: owner.id, x: 97, direction: -1, speed: 8, remaining_range: 5, hit_ids: [], damage: 1, knockback: 0, electoral_damage: 0 };
  sim.state.projectiles.push(bubble); tick(sim);
  assert.equal(bubble.direction, -1, 'Une bulle déjà lancée cesse de suivre une cible devenue invisible.');
  assert.ok(hit(sim, target, owner, { damage: 1, knockback: 0, area_height: .5, area_radius: 1 }, 'zone'));
  owner.combat = combatState(); cancelCurrentAttack(sim, owner); requestAttack(sim, owner); tick(sim);
  assert.equal(owner.ultimate_effect, null);
  assert.equal(candidateOpacity(owner, { ...sim.state, local_candidate_id: target.id }, config), 0);
  tick(sim, sim.secondsToTicks(.35));
  assert.equal(candidateOpacity(owner, { ...sim.state, local_candidate_id: target.id }, config), 1);
});

test('NDA : réapparition après cinq secondes, même sans attaque', () => {
  const { sim, owner } = setup('dupont_aignan'); activateUltimate(sim, owner);
  tick(sim, sim.secondsToTicks(5)); assert.equal(owner.ultimate_effect, null);
  assert.equal(owner.reveal_tick, sim.state.tick);
});

test('Livraison (en réserve) : appel sans dégâts puis trois livraisons annoncées, chacune une seule fois', () => withDeliveryUltimate(() => {
  const { sim, owner, target } = setup('glucksmann'); activateUltimate(sim, owner);
  const power = sim.state.powers[0];
  tick(sim, sim.secondsToTicks(config.balance.minor_ultimates.delivery.call_seconds));
  assert.equal(target.resistance, 100);
  for (const drop of power.impacts) {
    target.x = drop.x; target.combat = combatState();
    while (sim.state.tick < drop.tick) tick(sim);
    assert.equal(drop.done, true);
  }
  assert.equal(sim.state.hit_results.filter(h => h.target_id === target.id).length, 3);
  assert.equal(target.resistance, 46);
}));

test('Livraison (en réserve) : trois missiles plus rapides, mêmes centres et mêmes rayons d’impact', () => withDeliveryUltimate(() => {
  const b = config.balance.minor_ultimates.delivery;
  assert.equal(b.spacing, 2.4); assert.equal(b.radius, 1.5); assert.equal(b.damage, 18);
  for (const facing of [-1, 1]) {
    const { sim, owner, target } = setup('glucksmann'); owner.facing = facing;
    activateUltimate(sim, owner); const p = sim.state.powers[0];
    p.impacts.forEach((drop, index) => assert.ok(Math.abs(drop.x - (owner.x + facing * 2.4 * (index + 1))) < 1e-9));
    for (const [index, drop] of p.impacts.entries()) {
      assert.equal(drop.tick - drop.launch_tick, sim.secondsToTicks(b.warning_seconds));
      assert.ok((drop.tick - drop.launch_tick) / sim.hz <= .18);
      assert.ok((p.impacts[0].tick - p.started_tick) / sim.hz <= 1, 'Premier impact en moins d’une seconde.');
      assert.ok((p.impacts.at(-1).tick - p.started_tick) / sim.hz <= 1.1, 'Salve complète en moins de 1,1 seconde.');
      if (index) assert.equal(drop.launch_tick - p.impacts[index - 1].launch_tick, sim.secondsToTicks(b.interval_seconds));
      target.x = drop.x; target.combat = combatState();
      while (sim.state.tick < drop.tick - 1) tick(sim);
      const hp = target.resistance; tick(sim); assert.equal(target.resistance, hp - b.damage);
    }
    assert.equal(sim.state.hit_results.filter(hit => hit.target_id === target.id).length, 3);
  }
}));

test('Livraison (en réserve) : Rafale hors écran au début et à la fin, missiles reliés aux tirs et aux impacts', () => withDeliveryUltimate(() => {
  const b = config.balance.minor_ultimates.delivery;
  for (const facing of [-1, 1]) for (const h of [80, 145, 220]) {
    const { sim, owner } = setup('glucksmann'); owner.facing = facing; activateUltimate(sim, owner);
    const p = sim.state.powers[0], m = { characterHeight: h, groundY: h * 2.7, groundOffsetRatio: .06, pixelsPerUnit: h / 3 };
    const project = x => 400 + (x - 100) * m.pixelsPerUnit;
    const plane = tick => deliveryPlanePose(p, tick, sim.hz, b, m, project);
    const planeBottom = tick => {
      const pose = plane(tick), atlas = minorUltimateAtlases.plane, [, , w, h] = atlas.frames[0];
      const angle = pose.angle - facing * atlas.headingAngle;
      return pose.y + pose.width / 2 * (Math.abs(Math.sin(angle)) + h / w * Math.abs(Math.cos(angle)));
    };
    const entry = p.started_tick + sim.secondsToTicks(b.call_seconds), exit = p.impacts.at(-1).launch_tick + sim.secondsToTicks(b.exit_seconds);
    assert.equal(plane(entry - 1).visible, false); assert.ok(planeBottom(entry) < 0);
    assert.equal(plane(exit + 1).visible, false); assert.ok(planeBottom(exit) < 0);
    for (const drop of p.impacts) {
      const atLaunch = plane(drop.launch_tick);
      // Même le bord avant du rectangle du Rafale reste derrière la verticale du lanceur.
      assert.ok((atLaunch.x - project(p.x)) * facing + atLaunch.width * .5 < 0,
        'Les trois missiles doivent partir avant que le Rafale dépasse Glucksmann.');
      const missile = tick => deliveryMissilePose(p, drop, tick, sim.hz, b, m, project);
      assert.equal(missile(drop.launch_tick - 1).visible, false);
      assert.equal(missile(drop.launch_tick).visible, true);
      const fx = facing * Math.cos(atLaunch.angle), fy = facing * Math.sin(atLaunch.angle);
      assert.equal(missile(drop.launch_tick).x, atLaunch.x - fx * atLaunch.width * .18 - Math.sin(atLaunch.angle) * h * .65);
      assert.equal(missile(drop.launch_tick).y, atLaunch.y - fy * atLaunch.width * .18 + Math.cos(atLaunch.angle) * h * .65);
      const start = missile(drop.launch_tick), early = missile(drop.launch_tick + 1);
      assert.ok(Math.abs(Math.cos(start.angle) * fy - Math.sin(start.angle) * fx) < 1e-9);
      assert.ok(Math.abs((early.x - start.x) * fy - (early.y - start.y) * fx) < 1e-8, 'Le missile prolonge le cap du Rafale avant de tourner.');
      assert.ok(Math.hypot(early.x - start.x, early.y - start.y) * sim.hz > Math.hypot(atLaunch.velocity.x, atLaunch.velocity.y));
      const middle = missile((drop.launch_tick + drop.tick) / 2);
      assert.ok((middle.x - middle.from.x) * facing > 0 && (middle.target.x - middle.x) * facing > 0);
      assert.ok(middle.y > middle.from.y && middle.y < middle.target.y);
      assert.equal(missile(drop.tick).x, project(drop.x));
      assert.equal(missile(drop.tick).y, m.groundY + h * .06);
      assert.equal(missile(drop.tick).visible, false);
      const join = drop.launch_tick + (drop.tick - drop.launch_tick) * .3, epsilon = .0001;
      const before = missile(join - epsilon), after = missile(join + epsilon), atJoin = missile(join);
      assert.ok(Math.abs(after.angle - before.angle) < .001);
      const vxBefore = (atJoin.x - before.x) / epsilon, vxAfter = (after.x - atJoin.x) / epsilon;
      const vyBefore = (atJoin.y - before.y) / epsilon, vyAfter = (after.y - atJoin.y) / epsilon;
      assert.ok(Math.abs(vxAfter - vxBefore) < .02 && Math.abs(vyAfter - vyBefore) < .02, 'La courbure conserve la vitesse au raccord.');
    }
    for (const join of [p.impacts[0].launch_tick, p.impacts.at(-1).launch_tick]) {
      const before = plane(join - .0001), after = plane(join + .0001);
      const velocity = plane(join).velocity;
      assert.ok(Math.abs(after.x - before.x - velocity.x * .0002 / sim.hz) < 1e-8);
      assert.ok(Math.abs(after.y - before.y - velocity.y * .0002 / sim.hz) < 1e-8);
      assert.ok(Math.abs(after.angle - before.angle) < .001);
    }
    for (let tick = entry; tick <= exit; tick++) {
      const pose = plane(tick), before = plane(tick - .0001), after = plane(tick + .0001);
      assert.ok(Math.abs(pose.angle) <= .52 + 1e-9);
      const direction = Math.atan2(after.y - before.y, Math.abs(after.x - before.x));
      assert.ok(Math.abs(direction - facing * pose.angle) < 1e-8, 'Le nez suit la tangente réelle de la courbe.');
    }
    // Avec le vol raccourci, les trois missiles coexistent dès le départ du dernier.
    const together = p.impacts.at(-1).launch_tick;
    assert.ok(p.impacts.every(drop => deliveryMissilePose(p, drop, together, sim.hz, b, m, project).visible), 'Les trois missiles doivent voler ensemble pendant la salve.');
  }
}));

test('Arthaud : portée accrue, faucille qui attire, marteau qui aplatit plusieurs adversaires', () => {
  const { sim, owner, target } = setup('arthaud'); target.x = 102;
  activateUltimate(sim, owner); cancelCurrentAttack(sim, owner); requestAttack(sim, owner);
  while (!sim.state.hit_results.length) tick(sim);
  assert.ok(target.combat.knockback_velocity < 0);
  assert.equal(sim.state.attacks[0].tool, 'SICKLE');
  cancelCurrentAttack(sim, owner); owner.combat.hitstop_ticks = 0;
  target.combat = combatState(); target.x = 102;
  const other = sim.state.candidates.find(c => c.faction_id === 'le_pen'); other.x = 102.1;
  requestAttack(sim, owner);
  while (target.combat.flatten_tick == null) tick(sim);
  assert.equal(other.combat.flatten_tick, target.combat.flatten_tick);
  tick(sim, 4); assert.ok(flattenScale(target, sim.state.tick).y < .4);
  tick(sim, sim.secondsToTicks(config.balance.minor_ultimates.tools.flatten_seconds));
  assert.deepEqual(flattenScale(target, sim.state.tick), { x: 1, y: 1 });
});

test('Retailleau : mur entre les candidats, obstacle dans les deux sens et saut suffisamment haut', () => {
  const { sim, owner, target } = setup('retailleau'); activateUltimate(sim, owner);
  const wall = sim.state.powers[0]; assert.ok(wall.x > owner.x && wall.x < target.x);
  assert.ok(wallBlockedPosition(sim, owner, 106) < wall.x);
  assert.ok(barrierBlockedPosition(sim, target, 100) > wall.x);
  const rival = sim.state.candidates.find(c => c.faction_id === 'le_pen');
  cancelCurrentAttack(sim, owner); owner.x = wall.x - .76; rival.x = owner.x - .2;
  separateCandidates(sim); assert.ok(owner.x <= wall.x - .75);
  rival.x = 200; owner.x = 100;
  owner.combat.height = config.balance.minor_ultimates.barrier.height - .01;
  assert.ok(wallBlockedPosition(sim, owner, 106) < wall.x);
  owner.combat.height += .02;
  assert.equal(wallBlockedPosition(sim, owner, 106), 106);
  owner.combat.height = 0; target.x = wall.x + 1;
  while (sim.state.tick < wall.fall_tick) tick(sim);
  assert.equal(wallBlockedPosition(sim, owner, 106), 106);
  tick(sim, sim.secondsToTicks(.65));
  assert.equal(sim.state.hit_results.filter(h => h.target_id === target.id).length, 1);
  assert.ok(target.combat.knockback_velocity > 0);
});

test('Attal : priorité au candidat, aucun dégât à l’atterrissage, second appui manuel ou IA', () => {
  const { sim, owner, target } = setup('attal');
  sim.state.npcs = [{ id: 'npc:proche', role: 'MILITANT', faction_id: 'philippe', x: 101, combat: combatState(), hidden_durability: 100 }];
  activateUltimate(sim, owner); const bag = pendingSatchel(sim.state, owner);
  assert.equal(bag.target_id, target.id); activateUltimate(sim, owner); assert.equal(bag.detonated_tick, undefined);
  while (!bag.landed) tick(sim);
  assert.equal(target.resistance, 100); assert.equal(owner.special_charge, 0);
  assert.equal(ultimateBlockedReason(sim, owner), null);
  cancelCurrentAttack(sim, owner);
  assert.ok(aiCombatCommands(sim.state, config, owner, target).some(c => c.type === 'ActivateUltimate'));
  activateUltimate(sim, owner);
  assert.equal(target.resistance, 75); const hp = target.resistance;
  activateUltimate(sim, owner); tick(sim, 5); assert.equal(target.resistance, hp);
});

test('Vague : le corps derrière le front touche dans les deux directions, sans double dégât', () => {
  for (const direction of [-1, 1]) {
    const { sim, target } = setup('roussel');
    const owner = sim.state.candidates.find(c => c.faction_id === 'le_pen');
    owner.x = 100; owner.facing = direction; owner.current_campaign_style = 'le_pen_souverainiste'; owner.special_charge = 100;
    activateUltimate(sim, owner); const wave = sim.state.projectiles[0];
    sim.state.tick = wave.launch_tick; wave.launched = true; wave.x = 105;
    target.x = 105 - direction * 1.8;
    updateCombat(sim); assert.ok(target.resistance < 100);
    const hp = target.resistance; tick(sim, 5); assert.equal(target.resistance, hp);
  }
});

test('Images des ultimes : transparence, découpes complètes et costume de Philippe cohérent', () => {
  for (const atlas of Object.values(minorUltimateAtlases)) {
    const image = readPng(new URL(visualManifest[atlas.sprite].file));
    assert.ok(image.data.some((value, index) => index % 4 === 3 && value === 0));
    for (const [x,y,w,h] of atlas.frames) assert.ok(x >= 0 && y >= 0 && x+w <= image.width && y+h <= image.height);
  }
  assert.equal(visualManifest['character-style-philippe-gestionnaire'].file, visualManifest['character-philippe'].file);
});

test('Invité : le mur bloque aussi les déplacements prédits et l’invisibilité traverse le réseau', () => {
  const { sim, owner, target } = setup('retailleau'); activateUltimate(sim, owner);
  const wall = sim.state.powers[0], prediction = new CampaignPrediction(config, target.id);
  target.x = wall.x + 1; sim.state.input_acks = { [target.id]: 0 };
  prediction.authoritative(encodePresentationState(sim.state));
  for (let i = 0; i < 20; i++) prediction.step([{ type: 'Move', axis: -1 }]);
  assert.ok(prediction.x > wall.x);
  const hidden = setup('dupont_aignan'); activateUltimate(hidden.sim, hidden.owner); tick(hidden.sim, 15);
  const network = encodePresentationState(hidden.sim.state); network.local_candidate_id = hidden.target.id;
  assert.equal(candidateOpacity(network.candidates.find(c => c.id === hidden.owner.id), network, config), 0);
});

test('Retrait au second tour : aucun cartable, mur ou effet temporaire orphelin', () => {
  const sim = new GameSimulation(config, 42);
  for (const owner of sim.state.candidates.filter(c => c.minor)) { owner.special_charge = 100; activateUltimate(sim, owner); }
  assert.equal(sim.state.powers.length, 6);
  retireMinorsForSecondRound(sim);
  assert.equal(sim.state.powers.length, 0);
  assert.ok(sim.state.candidates.filter(c => c.minor).every(c => !c.ultimate_effect && !c.combat.attack_id));
});

test('Sauvegarde de cartable malformée : rejet atomique', () => {
  const sim = new GameSimulation(config, 42), owner = sim.state.candidates.find(c => c.faction_id === 'attal');
  owner.special_charge = 100; activateUltimate(sim, owner); tick(sim, 12);
  const before = sim.exportSnapshot(), invalid = JSON.parse(before);
  invalid.powers.find(p => p.kind === 'SATCHEL').height = -1;
  assert.throws(() => sim.importSnapshot(invalid));
  assert.equal(sim.exportSnapshot(), before);
});

test('Durif : la flûte change l’adversaire touché en lézard, sans coups, puis il redevient humain', () => {
  const { sim, owner, target } = setup('durif');
  const before = target.resistance;
  activateUltimate(sim, owner);
  let ticks = 0;
  while (!target.combat.lizard && ticks++ < sim.hz * 3) tick(sim);
  assert.equal(target.combat.lizard, true);
  assert.ok(target.resistance < before);
  const special = sim.config.balance.minor_ultimates.flute;
  target.current_campaign_style = 'philippe_gestionnaire'; target.special_charge = sim.config.balance.special_charge.required_points;
  assert.match(ultimateBlockedReason(sim, target) || '', /lézard/);
  tick(sim, Math.ceil(sim.hz * special.lizard_seconds) + 1);
  assert.equal(target.combat.lizard, false);
});

test('Durif reste planté pendant qu’il joue, et le lézard avance aussi vite qu’un candidat', () => {
  const { sim, owner, target } = setup('durif');
  const special = sim.config.balance.minor_ultimates.flute;
  activateUltimate(sim, owner);
  assert.equal(movementBlocked(owner), true, 'arrêté dès le lancement');
  tick(sim, Math.ceil(sim.hz * (special.play_seconds + special.lower_seconds)) - 1);
  assert.equal(movementBlocked(owner), true, 'toujours arrêté jusqu’à la flûte abaissée');
  tick(sim, 2);
  assert.equal(movementBlocked(owner), false);
  for (let n = 0; n < sim.hz * 2 && !target.combat.lizard; n++) tick(sim);
  assert.equal(target.combat.lizard, true);
  assert.equal(candidateTravelSpeed(sim.config, target), sim.config.prototype.movement.candidate_speed_units_per_second);
});

test('Riner : en kimono, la prochaine prise réussie est un ippon : l’adversaire passe par-dessus lui, K.-O.', () => {
  const { sim, owner, target } = setup('riner');
  target.x = 101.2;
  activateUltimate(sim, owner);
  tick(sim, Math.ceil(sim.hz));
  assert.equal(owner.ultimate_effect?.kind, 'IPPON');
  requestAttack(sim, owner);
  tick(sim, Math.ceil(sim.hz));
  assert.equal(target.is_ko, true);
  assert.ok(target.x < owner.x, `Projeté par-dessus Riner, il retombe derrière lui : ${target.x} / ${owner.x}`);
  assert.ok(target.ippon_throw.from_offset > 2, 'L’arc part de devant Riner');
  assert.equal(owner.ultimate_effect, null);
  assert.equal(sim.state.powers.some(p => p.kind === 'IPPON'), false);
});

const macronDuel = (options = {}) => {
  const match = new DebateMatch(config, { format: '1v1', map: 'remue_menage', seed: 5, ...options,
    fighters: [{ faction: 'macron', style: 'macron_standard' }, { faction: 'le_pen', style: 'le_pen_souverainiste' }] });
  while (match.state.phase === 'COUNTDOWN') match.step();
  const s = match.state; s.ai_enabled = false;
  const macron = s.candidates.find(c => c.faction_id === 'macron'), lePen = s.candidates.find(c => c.faction_id === 'le_pen');
  macron.x = 10; macron.facing = 1; lePen.x = 13; lePen.facing = -1; macron.special_charge = config.balance.special_charge.required_points;
  return { match, s, macron, lePen };
};

test('Macron : la poudre de perlimpinpin inverse gauche et droite, frapper et sauter, puis l’effet s’arrête', () => {
  const { match, s, macron, lePen } = macronDuel(), b = config.balance.minor_ultimates.powder, hp = lePen.debate_hp;
  const move = (candidate, axis) => ({ type: 'Move', candidateId: candidate.id, axis });
  match.step([{ type: 'ActivateUltimate', candidateId: macron.id }]);
  assert.equal(s.powers[0].kind, 'POWDER');
  match.step([move(macron, 1)]);
  match.step([move(macron, 0)]);
  assert.equal(macron.x, 10, 'Il reste planté pendant qu’il souffle');
  for (let i = 0; i < match.hz * 2 && !lePen.combat.confused_until_tick; i++) match.step();
  assert.ok(lePen.combat.confused_until_tick > s.tick);
  assert.equal(lePen.debate_hp, hp, 'la poudre ne fait aucun dégât');
  assert.equal(lePen.combat.stun_ticks, 0);
  while (lePen.combat.stun_ticks || lePen.combat.hitstop_ticks) match.step();
  let x = lePen.x;
  for (let i = 0; i < 5; i++) match.step([move(lePen, -1)]);
  assert.ok(lePen.x > x, 'Elle veut aller à gauche, elle part à droite');
  assert.equal(lePen.facing, 1);
  const press = type => ({ type, candidateId: lePen.id });
  match.step([press('Jump')]);
  assert.equal(s.attacks.find(a => a.owner_id === lePen.id)?.kind, 'CANDIDATE', 'Sauter la fait frapper');
  assert.equal(lePen.combat.jump_tick, null);
  while (lePen.combat.attack_id) match.step();
  match.step([press('PressAttack')]);
  assert.notEqual(lePen.combat.jump_tick, null, 'Frapper la fait sauter');
  match.step([press('ReleaseAttack')]);
  assert.equal(lePen.combat.attack_id, null);
  assert.equal(lePen.combat.press_tick, null, 'Aucun coup chargé ne reste en attente');
  while (s.tick < lePen.combat.confused_until_tick || lePen.combat.attack_id || lePen.combat.jump_tick != null) match.step([move(lePen, 0)]);
  x = lePen.x;
  for (let i = 0; i < 5; i++) match.step([move(lePen, -1)]);
  assert.ok(lePen.x < x, 'Commandes normales après l’effet');
  match.step([press('PressAttack')]);
  assert.ok(lePen.combat.attack_id && lePen.combat.jump_tick == null, 'Frapper frappe de nouveau');
});

test('Macron : la poudre s’évite en esquivant et ne touche rien derrière lui', () => {
  const { match, s, macron, lePen } = macronDuel();
  lePen.x = 8;
  match.step([{ type: 'ActivateUltimate', candidateId: macron.id }]);
  for (let i = 0; i < match.hz * 2; i++) match.step();
  assert.equal(lePen.combat.confused_until_tick, undefined);
  assert.equal(s.powers.length, 0);
});

test('Poudre : l’ordinateur se trompe de sens puis s’habitue, sans tomber d’une arène', () => {
  const { match, s, macron, lePen } = macronDuel({ map: 'elysee' });
  s.ai_enabled = true; macron.x = 14; lePen.x = 16;
  lePen.combat.confused_tick = s.tick; lePen.combat.confused_until_tick = s.tick + match.hz * 4;
  const x = lePen.x, away = [];
  for (let i = 0; i < match.hz * 4; i++) {
    macron.debate_hp = lePen.debate_hp = 100;
    match.step([...debateModeAICommands(s, config, lePen.id), { type: 'Move', candidateId: macron.id, axis: 0 }]);
    away.push(lePen.x);
  }
  assert.ok(Math.max(...away.slice(0, match.hz)) > x + .3, 'Elle s’éloigne au début au lieu d’approcher');
  assert.ok(away.at(-1) < Math.max(...away), 'Puis elle revient vers son adversaire');
  assert.equal(lePen.is_ko, false);
});

test('Poudre : sur téléphone, le nuage et les étoiles se dessinent avec de vraies images, pas des planches libérées', () => {
  // Sur téléphone, toute planche de `minorUltimateAtlases` est découpée puis libérée : assets.get rend alors de simples repères.
  const prepared = new Set(Object.values(minorUltimateAtlases).map(atlas => atlas.sprite));
  let drawn = 0;
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] : key === 'drawImage'
    ? image => { assert.ok(!image.preparedOnly, 'planche libérée envoyée à drawImage'); drawn++; } : () => {}, set: (target, key, value) => { target[key] = value; return true; } });
  const renderer = { ctx, config, metrics: { characterHeight: 100, groundY: 300, groundOffsetRatio: 0 }, screenX: x => x * 40,
    assets: { get: id => ({ preparedOnly: prepared.has(id) }), load: () => {} } };
  const { match, s, macron } = macronDuel();
  match.step([{ type: 'ActivateUltimate', candidateId: macron.id }]);
  for (let i = 0; i < match.hz * 2; i++) { match.step(); drawMinorUltimateEffects(renderer, s); }
  assert.ok(drawn > 20);
});

// « La minute de silence » de Villepin.
test('Villepin : les adversaires proches se figent, il reprend 35 points de vie, puis tout redevient normal', () => {
  const { sim, owner, target } = setup('villepin'), b = configFor('villepin').balance.minor_ultimates.silence;
  target.x = 102; owner.resistance = 40; target.axis = -1; requestAttack(sim, target, -1);
  activateUltimate(sim, owner);
  assert.equal(owner.combat.frozen, true); assert.equal(target.combat.frozen, true);
  assert.ok(movementBlocked(target)); assert.ok(movementBlocked(owner));
  tick(sim, 15);
  assert.ok(owner.resistance > 40 && owner.resistance < 75, 'La vie remonte peu à peu');
  requestAttack(sim, target, -1); tick(sim);
  assert.equal(sim.state.attacks.some(a => a.owner_id === target.id), false, 'Figé, il ne peut pas frapper');
  tick(sim, Math.ceil(b.speech_seconds * sim.hz) - 16);
  assert.ok(Math.abs(owner.resistance - 75) < 1e-6);
  assert.equal(owner.combat.frozen, false); assert.equal(target.combat.frozen, false);
  tick(sim, 30); assert.equal(sim.state.powers.length, 0);
});

test('Villepin : un adversaire resté loin peut venir le frapper et coupe le discours', () => {
  const { sim, owner, target } = setup('villepin'), near = sim.state.candidates.find(c => c.faction_id === 'melenchon');
  target.x = 112; near.x = 98; owner.resistance = 40;
  activateUltimate(sim, owner); tick(sim, 20);
  assert.ok(!target.combat.frozen); assert.equal(near.combat.frozen, true);
  target.x = 101; const before = owner.resistance;
  assert.ok(hit(sim, target, owner, { kind: 'CANDIDATE', step: 1, damage: 5, knockback: 0 }, 'attack:test'));
  tick(sim);
  assert.equal(owner.combat.frozen, false); assert.equal(near.combat.frozen, false, 'Les autres sont libérés aussi');
  tick(sim, 40); assert.equal(owner.resistance, before - 5, 'Plus aucune guérison après le coup');
});

test('Villepin : battu en plein discours, il ne laisse personne figé', () => {
  const { sim, owner, target } = setup('villepin'); target.x = 102;
  activateUltimate(sim, owner); tick(sim, 5); assert.equal(target.combat.frozen, true);
  hit(sim, sim.state.candidates.find(c => c.faction_id === 'melenchon'), owner, { kind: 'CANDIDATE', ranged: true, one_shot: true, damage: 100, knockback: 0 }, 'attack:test');
  tick(sim, 2); assert.equal(owner.is_ko, true); assert.equal(target.combat.frozen, false);
});

test('Villepin : l’ordinateur garde la minute de silence pour quand il est blessé', () => {
  const { sim, owner, target } = setup('villepin'), wants = () => {
    for (let t = 0; t < 60; t++) { sim.state.tick++; if (aiCombatCommands(sim.state, configFor('villepin'), owner, target).some(c => c.type === 'ActivateUltimate')) return true; }
    return false;
  };
  owner.resistance = 100; assert.equal(wants(), false);
  owner.resistance = 50; assert.equal(wants(), true);
});

test('Villepin : figé, on ne fait plus éclater un cartable déjà lancé et un plongeon retombe droit', () => {
  const { sim, owner, target } = setup('villepin'), attal = sim.state.candidates.find(c => c.faction_id === 'attal');
  attal.x = 104; attal.facing = -1; attal.special_charge = config.balance.special_charge.required_points;
  activateUltimate(sim, attal); tick(sim, 12);
  assert.equal(ultimateBlockedReason(sim, attal), null, 'Le cartable est prêt à éclater');
  Object.assign(target.combat, { jump_tick: sim.state.tick - 5, jump_base: 0, height: .9, dive_tick: sim.state.tick }); target.x = 103; target.facing = -1;
  activateUltimate(sim, owner);
  assert.match(ultimateBlockedReason(sim, attal), /silence/);
  tick(sim, 20); assert.equal(target.x, 103); assert.equal(target.combat.height, 0);
});
