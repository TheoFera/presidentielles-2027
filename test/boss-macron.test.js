import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignConfig } from '../scripts/validate-campaign.mjs';
import { validateConfig } from '../src/config.js';
import { characterFrameScale } from '../src/presentation/personnages/character-scale.js';
import { minorCombatAtlases } from '../src/presentation/personnages/minor-animation-sprites.js';
import { slapPose, slapScale } from '../src/presentation/boss/boss-slap.js';
import { BossMatch, PERRON_RAMP, BOSS_IDS, BOSS_DOOR_X, bossEligible } from '../src/simulation/boss-macron.js';
import { DebateSimulation } from '../src/simulation/debate-simulation.js';
import { backHitLean, creditsLine } from '../src/presentation/boss/boss-mode.js';
import { hit } from '../src/simulation/combat-state.js';

const config = validateConfig(campaignConfig());
const player = { faction: 'le_pen', style: 'le_pen_souverainiste' };
const hz = config.balance.simulation_architecture.fixed_tick_hz;
const run = (match, ticks, commands = () => []) => { for (let i = 0; i < ticks; i++) match.step(commands(match.state)); };
// Jusqu'au combat ; le combat attend le premier geste du joueur (au moins une seconde) : on le lance comme ce geste.
const untilFight = match => { let guard = 0; while (match.state.phase !== 'FIGHT' && guard++ < hz * 20) match.step(); assert.equal(match.state.phase, 'FIGHT'); if (match.state.boss.waiting) match.beginFight(match.state.boss.waiting.next); };
const me = match => match.state.candidates.find(c => c.id === match.state.local_candidate_id);
const find = (match, id) => match.state.candidates.find(c => c.id === id);
/** Coup direct d’un personnage sur un autre (exactement comme un coup du jeu). */
const strike = (match, source, target, damage) => hit(new DebateSimulation(match.config, match.state), source, target, { kind: 'CANDIDATE', step: 1, damage, knockback: 0, stun_seconds: 0.1, area_height: (target.combat.height || 0) + 0.5, area_radius: 1 }, `test:${match.state.tick}`);

test('Phase 1 : réplique d’ouverture, puis ligne de CRS qui bloque la marche mais se traverse en dash', () => {
  const match = new BossMatch(config, player, { seed: 3 });
  assert.equal(match.state.phase, 'SCENE');
  assert.match(match.state.boss.scene.lines[1].text, /Tu croyais que j’allais laisser l’Élysée comme ça/);
  untilFight(match);
  const crs = () => match.state.temporary_units.filter(u => u.role === 'CRS');
  assert.equal(crs().length, config.balance.boss_macron.crs_waves[0]);
  run(match, hz * 2);
  const line = Math.min(...crs().map(u => u.x));
  const p = me(match);
  // À pied : bloqué devant les boucliers.
  p.x = line - 2.5;
  run(match, hz * 2, s => [{ type: 'Move', candidateId: s.local_candidate_id, axis: 1 }]);
  assert.ok(me(match).x < line, 'la marche traverse la ligne');
  // En dash depuis un peu plus loin : de l’autre côté.
  Object.assign(me(match), { x: line - 1.9 }); Object.assign(me(match).combat, { stun_ticks: 0, knockback_velocity: 0, attack_id: null });
  me(match).dash_charges = 3;
  run(match, 1, s => [{ type: 'Dash', candidateId: s.local_candidate_id, direction: 1 }]);
  run(match, hz);
  assert.ok(me(match).x > Math.max(...crs().map(u => u.x)), `le dash reste coincé (${me(match).x})`);
});

test('Phase 1 : perron en pente douce, les pieds la suivent en montée, en descente et au dash, sans tomber', () => {
  const match = new BossMatch(config, player, { seed: 2 });
  untilFight(match);
  const p = me(match);
  match.state.temporary_units = [];
  const ramp = PERRON_RAMP, slope = x => Math.max(0, Math.min(ramp.height, ramp.height * (x - ramp.from) / (ramp.to - ramp.from)));
  const check = () => {
    assert.equal(p.combat.jump_tick, null, `en l’air à x = ${p.x}`);
    assert.ok(Math.abs((p.combat.height || 0) - slope(p.x)) < 0.03, `pieds à ${p.combat.height} au lieu de ${slope(p.x)} (x = ${p.x})`);
  };
  find(match, BOSS_IDS.macron).x = 27; match.state.boss.gun = null;
  p.x = 5;
  for (const axis of [1, -1]) for (let i = 0; i < hz * 4; i++) { run(match, 1, () => [{ type: 'Move', candidateId: p.id, axis }]); check(); }
  p.x = 17;
  for (let i = 0; i < hz; i++) { run(match, 1, () => i === 0 ? [{ type: 'Dash', candidateId: p.id, direction: -1 }] : []); check(); }
  // Une vague (ultime au ras du sol) suit la pente elle aussi.
  for (const x of [6, 10, 14, 18, 22]) {
    match.state.projectiles = [{ kind: 'WAVE', x, surface_height: 0 }];
    match.perronFooting();
    assert.ok(Math.abs(match.state.projectiles[0].surface_height - slope(x)) < 0.03, `vague à ${x}`);
  }
});

test('Phase 1 : à la fin du générique, le candidat attend au pied du perron ; la relève le repousse hors de portée', () => {
  const match = new BossMatch(config, player, { seed: 3 });
  let guard = 0;
  while (match.state.boss.scene?.id === 'intro' && match.state.tick < hz * 9 && guard++ < hz * 20) match.step();
  assert.ok(me(match).x + 0.5 < PERRON_RAMP.from, `le candidat mord sur le perron (${me(match).x})`);
  untilFight(match);
  const reach = config.balance.specials.philippe_crs_wall.attack_range + config.balance.candidate_combat.target_radius;
  const crs = match.state.temporary_units.filter(u => u.role === 'CRS' && !u.expired);
  assert.ok(Math.min(...crs.map(u => u.x)) - me(match).x > reach, 'le joueur doit être hors de portée des CRS');
});

test('Phase 1 : les CRS dépassés se retournent et poursuivent le joueur', () => {
  const match = new BossMatch(config, player, { seed: 4 });
  untilFight(match);
  const crs = match.state.temporary_units.filter(u => u.role === 'CRS' && !u.expired);
  const start = crs.map(u => u.x);
  me(match).x = Math.max(...start) + 2.5;
  find(match, BOSS_IDS.macron).x = 27; match.state.boss.gun = null;
  run(match, hz * 2);
  crs.forEach((u, i) => assert.ok(u.x > start[i] + 1, `le CRS ${i} est resté à son poste (${start[i]} → ${u.x})`));
  assert.ok(crs.every(u => u.x < me(match).x), 'ils restent derrière le joueur');
});

test('Phase 1 : on saute aussi par-dessus le mur de boucliers des CRS', () => {
  const match = new BossMatch(config, player, { seed: 3 });
  untilFight(match);
  const crs = () => match.state.temporary_units.filter(u => u.role === 'CRS' && !u.expired);
  run(match, hz * 2);
  const line = Math.min(...crs().map(u => u.x)), last = Math.max(...crs().map(u => u.x));
  Object.assign(me(match), { x: line - 1.6 }); Object.assign(me(match).combat, { stun_ticks: 0, knockback_velocity: 0, attack_id: null });
  for (const u of crs()) u.attack_cooldown_until_tick = match.state.tick + hz * 5;
  run(match, 1, s => [{ type: 'Jump', candidateId: s.local_candidate_id }, { type: 'Move', candidateId: s.local_candidate_id, axis: 1 }]);
  run(match, hz * 1.4, s => [{ type: 'Move', candidateId: s.local_candidate_id, axis: 1 }]);
  assert.ok(me(match).x > last, `le saut ne passe pas la ligne (${me(match).x.toFixed(2)} pour un dernier CRS à ${last.toFixed(2)})`);
});

test('Phase 1 : le flashball touche un joueur immobile, pas un joueur qui saute', () => {
  for (const jump of [false, true]) {
    const match = new BossMatch(config, player, { seed: 4 });
    untilFight(match);
    match.state.temporary_units = [];
    const p = me(match); p.x = 5;
    const before = p.debate_hp;
    let guard = 0;
    while (match.state.projectiles.length === 0 && guard++ < hz * 5) run(match, 1);
    assert.equal(match.state.projectiles[0].kind, 'FLASHBALL');
    // Sauter quand la balle arrive (à 4 unités, un quart de seconde avant).
    let jumped = false;
    for (let i = 0; i < hz * 2; i++) {
      const ball = match.state.projectiles[0];
      const jumpNow = jump && !jumped && ball && Math.abs(ball.x - me(match).x) < 4;
      if (jumpNow) jumped = true;
      run(match, 1, s => jumpNow ? [{ type: 'Jump', candidateId: s.local_candidate_id }] : []);
    }
    if (jump) assert.equal(me(match).debate_hp, before, 'le saut n’esquive pas');
    else assert.ok(me(match).debate_hp < before, 'le flashball ne touche pas');
  }
});

test('Phase 1 en trois vagues : Macron remonte d’une marche, les CRS aussi, le joueur est remis devant la ligne', () => {
  const match = new BossMatch(config, player, { seed: 5 });
  untilFight(match);
  const waves = config.balance.boss_macron.crs_waves;
  const macron = () => find(match, BOSS_IDS.macron);
  let height = macron().combat.height;
  for (let wave = 1; wave < waves.length; wave++) {
    // Le joueur a franchi la ligne et frappe Macron sur sa marche.
    const before = match.state.temporary_units.filter(u => u.role === 'CRS' && !u.expired).map(u => u.id);
    me(match).x = macron().x - 1;
    macron().combat.invulnerable_until_tick = -1;
    strike(match, me(match), macron(), 1);
    run(match, 1);
    assert.equal(match.state.boss.wave, wave);
    assert.equal(match.state.boss.scene?.id, 'vague');
    assert.ok(Math.abs(match.state.boss.segments.perron - (waves.length - wave) / waves.length) < 1e-6, 'la barre baisse d’un tiers dès le coup');
    assert.ok(Math.abs(macron().debate_hp - macron().debate_initial_hp * (waves.length - wave) / waves.length) < 1e-6);
    let guard = 0;
    while (match.state.phase !== 'FIGHT' && guard++ < hz * 20) match.step();
    // Pendant l’attente du premier geste, chaque CRS reste sur la marche sous ses pieds.
    run(match, hz);
    for (const u of match.state.temporary_units.filter(c => c.role === 'CRS' && !c.expired)) {
      const top = match.state.platforms.filter(p => Math.abs(u.x - p.x) <= p.half_width).sort((a, b) => b.height - a.height)[0];
      assert.equal(u.combat.height || 0, top?.height ?? 0, `CRS en ${u.x} sur la mauvaise marche`);
    }
    untilFight(match);
    const crs = match.state.temporary_units.filter(u => u.role === 'CRS' && !u.expired);
    assert.equal(crs.length, waves[wave]);
    // La relève s’ajoute : les CRS déjà là restent dans la nouvelle ligne.
    assert.ok(before.every(id => crs.some(u => u.id === id)), 'les CRS déjà présents doivent rester');
    const line = Math.min(...crs.map(u => u.hold_x));
    assert.ok(me(match).x < line, `le joueur doit être remis devant la ligne (${me(match).x} ≥ ${line})`);
    assert.ok(macron().combat.height > height, 'Macron doit être monté d’une marche');
    height = macron().combat.height;
  }
  macron().combat.invulnerable_until_tick = -1;
  strike(match, me(match), macron(), 1);
  run(match, 1);
  assert.equal(match.state.boss.segments.perron, 0);
  assert.equal(match.state.boss.scene?.id, 'vers_palais');
  assert.equal(match.state.boss.segments.perron, 0);
  assert.ok(macron().debate_hp > 0, 'Macron reste debout pour rentrer dans le palais');
  let guard = 0;
  while (match.state.stage !== 'palais' && guard++ < hz * 12) run(match, 1);
  assert.equal(match.state.stage, 'palais');
  assert.equal(match.state.phase, 'SCENE');
  untilFight(match);
});

/** Entre au palais et passe l’attente du premier geste. */
const enterPalais = match => { let guard = 0; while ((match.state.phase !== 'FIGHT' || match.state.boss.waiting) && guard++ < hz * 20) match.step(match.state.phase === 'FIGHT' ? [{ type: 'Jump', candidateId: match.state.local_candidate_id }] : []); };
/** Les deux ministres battus : Macron redescend de son nuage. */
const beatMinisters = match => { for (const id of [BOSS_IDS.attal, BOSS_IDS.retailleau]) find(match, id).debate_hp = 0; for (let i = 0; i < hz * 8 && match.state.boss.jupiter; i++) { match.playerFighter.debate_hp = 100; match.step(); } assert.equal(match.state.boss.jupiter, null);
  enterPalais(match); };

test('Phase 2 : sur « En même temps », Attal et Retailleau arrivent de chaque côté et Macron monte sur son nuage, sans double', () => {
  const match = new BossMatch(config, player, { seed: 6, startAt: 'palais' });
  let guard = 0; while (!find(match, BOSS_IDS.attal) && guard++ < hz * 10) match.step();
  const line = match.state.boss.scene.lines[0];
  assert.match(line.text, /En même temps/);
  assert.ok(match.state.tick >= line.from && match.state.tick < line.to, 'ils arrivent pendant la réplique');
  assert.equal(find(match, BOSS_IDS.attal).boss_alpha < 0.2, true, 'ils sortent de l’ombre des portes');
  untilFight(match);
  const p = me(match), macron = find(match, BOSS_IDS.macron), attal = find(match, BOSS_IDS.attal), retailleau = find(match, BOSS_IDS.retailleau);
  assert.ok(Math.abs(p.x - 14) < 0.5, 'le joueur commence au centre');
  assert.ok(attal.x < p.x - 3 && attal.boss_alpha === 1, 'Attal à gauche');
  assert.ok(retailleau.x > p.x + 3 && retailleau.boss_alpha === 1, 'Retailleau à droite');
  assert.ok(match.state.boss.jupiter && macron.boss_hidden, 'Macron est déjà sur son nuage');
  assert.equal(macron.debate_hp, macron.debate_initial_hp, 'sans avoir perdu de vie');
  // Il y reste tant que les ministres sont debout, et il n’y a jamais qu’un seul Macron.
  for (let i = 0; i < hz * 20; i++) { p.debate_hp = 100; attal.debate_hp = retailleau.debate_hp = 100; match.step(); assert.equal(match.state.candidates.filter(c => c.faction_id === 'macron').length, 1); }
  assert.ok(match.state.boss.jupiter && macron.boss_hidden, 'toujours sur son nuage');
  // Un seul battu ne suffit pas.
  attal.debate_hp = 0;
  for (let i = 0; i < hz * 6; i++) { p.debate_hp = 100; retailleau.debate_hp = 100; match.step(); }
  assert.ok(attal.is_ko && match.state.boss.jupiter, 'il attend la défaite des deux');
  beatMinisters(match);
  assert.equal(macron.boss_hidden, false);
  // Attal et Retailleau ont autant de vie que leur candidat de campagne mais frappent moins fort.
  for (const c of [attal, retailleau]) {
    assert.equal(c.debate_initial_hp, config.balance.candidate_combat.resistance_max);
    assert.equal(c.debate_damage_multiplier, config.balance.boss_macron.minister_damage_ratio);
  }
});

test('Phase 2, Jupiter : trois éclairs qu’on esquive en bougeant, puis une pause, puis ça recommence', () => {
  const r = config.balance.boss_macron.jupiter;
  const storm = dodge => {
    const match = new BossMatch(config, player, { seed: 6, startAt: 'palais' }), s = match.state;
    enterPalais(match);
    const p = match.playerFighter, hp = p.debate_hp, strikes = []; let away = 0;
    // Seul l'orage est mesuré : les ministres sont immobiles, loin du joueur.
    for (let i = 0; i < hz * 20; i++) {
      [BOSS_IDS.attal, BOSS_IDS.retailleau].forEach((id, k) => { const c = find(match, id); c.x = k ? 27 : 1; c.debate_hp = 100; c.combat.stun_ticks = 5; });
      const j = s.boss.jupiter, locked = j.strike_tick != null && s.tick >= j.lock_tick, last = j.last_strike_tick;
      away = locked ? away || (p.x < 14 ? 1 : -1) : 0;
      match.step([{ type: 'Move', candidateId: p.id, axis: dodge ? away : 0 }]);
      if (s.boss.jupiter.last_strike_tick !== last) strikes.push(s.tick);
    }
    assert.ok(strikes.length > r.bolts, 'les éclairs recommencent');
    assert.ok(strikes[3] - strikes[2] > strikes[1] - strikes[0] + hz, 'une pause après le troisième');
    return hp - p.debate_hp;
  };
  assert.equal(storm(true), 0, 'en bougeant, aucun éclair ne touche');
  assert.ok(storm(false) >= r.damage * 2, 'immobile, on les prend');
});

test('Phase 2, duel : 10 s de commandes inversées, 6 s normales, puis il recommence', () => {
  for (const dodge of [false, true]) {
    const match = new BossMatch(config, player, { seed: 6, startAt: 'palais' }), s = match.state;
    enterPalais(match); beatMinisters(match);
    const p = match.playerFighter, macron = find(match, BOSS_IDS.macron);
    // Trois cycles : chaque seconde, le sens réellement suivi quand on tient la droite.
    const turns = []; let confused = true, since = s.tick;
    for (let i = 0; i < hz * 50; i++) {
      p.debate_hp = macron.debate_hp = 95; p.x = 14; macron.x = 20; p.combat.stun_ticks = 0;
      if (dodge) p.combat.invulnerable_until_tick = s.tick + 5;
      match.step([{ type: 'Move', candidateId: p.id, axis: 1 }]);
      const now = p.combat.confused_until_tick > s.tick;
      if (now !== confused) { turns.push(Math.round((s.tick - since) / hz)); confused = now; since = s.tick; }
      else assert.equal(p.axis, now ? -1 : 1);
    }
    assert.deepEqual([turns[0], turns[2]], [10, 10]);
    assert.ok([turns[1], turns[3]].every(rest => rest >= 6 && rest <= 9), `répit : ${turns}`);
    // Macron ne remonte plus sur son nuage ; battu, il s’enfuit et les commandes reviennent.
    macron.combat.invulnerable_until_tick = -1; macron.debate_hp = 0.5; match.step();
    assert.equal(s.boss.jupiter, null);
    macron.debate_hp = 0; match.step();
    assert.equal(s.boss.scene?.id, 'sortie_palais');
    match.step();
    assert.ok(p.combat.confused_until_tick <= s.tick, 'la poudre se dissipe');
  }
});

test('Phase 2, Jupiter : le nuage rejoint le joueur, s’arrête, charge, puis lance l’éclair', () => {
  const match = new BossMatch(config, player, { seed: 6, startAt: 'palais' }), s = match.state, r = config.balance.boss_macron.jupiter;
  enterPalais(match);
  const p = match.playerFighter; let charges = 0;
  for (let i = 0; i < hz * 12; i++) {
    p.debate_hp = 100; [BOSS_IDS.attal, BOSS_IDS.retailleau].forEach((id, k) => { const c = find(match, id); c.x = k ? 27 : 1; c.debate_hp = 100; c.combat.stun_ticks = 5; });
    const { x, strike_tick: strike } = s.boss.jupiter;
    match.step([{ type: 'Move', candidateId: p.id, axis: i % 120 < 60 ? 1 : -1 }]);
    const j = s.boss.jupiter;
    if (strike != null) assert.equal(j.x, x, 'immobile pendant la charge');
    if (strike == null && j.strike_tick != null) { charges++; assert.ok(Math.abs(j.x - p.x) < 0.3, 'arrêté au-dessus du joueur'); assert.ok(j.strike_tick - s.tick >= Math.ceil(r.charge_seconds * hz) - 1); }
  }
  assert.ok(charges >= 3);
});

test('Avant le duel : face à face, deux répliques, la poudre, + 30 PV, puis rien ne bouge avant un nouveau geste du joueur', () => {
  for (const [x, hp] of [[4, 20], [14, 50], [26, 90]]) {
    const match = new BossMatch(config, player, { seed: 6, startAt: 'palais' }), s = match.state, r = config.balance.boss_macron;
    enterPalais(match);
    const p = match.playerFighter, macron = find(match, BOSS_IDS.macron), hold = { type: 'Move', candidateId: p.id, axis: 1 };
    for (const id of [BOSS_IDS.attal, BOSS_IDS.retailleau]) find(match, id).debate_hp = 0;
    p.x = x; let guard = 0, powder = false; const lines = [];
    while (s.boss.scene?.id !== 'duel' && guard++ < hz * 5) { p.debate_hp = hp; match.step(); }
    // Il martèle Frapper et garde la flèche enfoncée : la scène se joue quand même en entier.
    while (!s.boss.waiting && guard++ < hz * 15) {
      match.step([hold, { type: 'PressAttack', candidateId: p.id }]);
      const line = s.boss.scene?.lines.find(l => s.tick >= l.from && s.tick < l.to)?.text;
      if (line && !lines.includes(line)) lines.push(line);
      powder ||= s.powers.some(q => q.kind === 'POWDER' && q.owner_id === macron.id);
    }
    assert.deepEqual(lines, ['La droite, la gauche après tout…', 'C’est de la poudre de perlimpinpin !']);
    assert.ok(powder, 'on voit la poudre'); assert.equal(Math.round(p.debate_hp), Math.min(100, hp + r.duel_heal));
    assert.ok(Math.abs(Math.abs(macron.x - p.x) - 2 * r.jupiter.landing_distance_units) < 0.2, `écart ${macron.x - p.x}`);
    assert.equal(p.facing, Math.sign(macron.x - p.x)); assert.equal(macron.facing, -p.facing); assert.equal(macron.boss_hidden, false);
    const at = macron.x;
    for (let i = 0; i < hz * 3; i++) match.step([hold]);
    assert.ok(s.boss.waiting, 'une flèche restée enfoncée ne lance pas le combat');
    run(match, hz * 20);
    assert.ok(s.boss.waiting && macron.x === at && !s.powers.length);
    match.step([hold]);
    assert.equal(s.boss.waiting, null);
    assert.ok(Math.abs(p.combat.confused_until_tick - s.tick - r.powder_confused_seconds * hz) <= 1, 'les 10 s partent du premier geste');
  }
});

test('Phase 2, Jupiter : l’éclair touche aussi Attal s’il est sous le nuage', () => {
  const match = new BossMatch(config, player, { seed: 6, startAt: 'palais' }), s = match.state;
  enterPalais(match);
  const attal = find(match, BOSS_IDS.attal), p = match.playerFighter;
  const hp = attal.debate_hp;
  for (let i = 0; i < hz * 6 && attal.debate_hp === hp; i++) { p.debate_hp = 100; if (s.boss.jupiter) attal.x = s.boss.jupiter.x + .5; match.step(); }
  assert.ok(attal.debate_hp < hp);
});

test('Phase 3 : la baffe de Brigitte jette du perron ; une chute = défaite, élection gagnée sans Macron', () => {
  const match = new BossMatch(config, player, { seed: 8, startAt: 'brigitte' });
  assert.equal(match.state.map_id, 'perron_haut');
  for (let life = 0; life <= config.balance.boss_macron.continues; life++) {
    untilFight(match);
    const brigitte = find(match, BOSS_IDS.brigitte);
    assert.ok(find(match, BOSS_IDS.macron).boss_hidden, 'Macron doit être caché');
    // Le joueur au bord gauche du perron, Brigitte à sa droite : la baffe le pousse dans le vide.
    const edge = match.state.platforms[0].x - match.state.platforms[0].half_width;
    Object.assign(me(match), { x: edge + 1.2 }); brigitte.x = edge + 3.4;
    let guard = 0;
    while (match.state.phase === 'FIGHT' && guard++ < hz * 12) run(match, 1);
    assert.ok(match.state.events.some(e => e.type === 'BossSlap'), 'pas de baffe');
    // La baffe est un vrai coup du moteur (poses d’attaque des candidats).
    assert.ok(match.state.events.some(e => e.type === 'AttackStarted' && e.actor_id === BOSS_IDS.brigitte), 'la baffe doit être un coup animé');
    assert.equal(me(match).ko_reason, 'FALL');
    if (life < config.balance.boss_macron.continues) assert.equal(match.state.phase, 'CONTINUE');
  }
  assert.equal(match.state.boss.scene?.id, 'defaite');
  run(match, hz * 3);
  assert.equal(match.state.phase, 'OVER');
  assert.equal(match.state.boss.outcome, 'LOST');
});

test('Brigitte battue : l’hélicoptère se pose, « on se reverra ! », puis victoire', () => {
  const match = new BossMatch(config, player, { seed: 9, startAt: 'brigitte' });
  untilFight(match);
  const brigitte = find(match, BOSS_IDS.brigitte);
  me(match).x = brigitte.x - 1;
  strike(match, me(match), brigitte, 999);
  run(match, 1);
  assert.equal(match.state.boss.scene.id, 'escape');
  assert.deepEqual(match.state.boss.scene.lines.map(l => l.text), ['Qui aurait pu prédire…', 'Tu as gagné pour cette fois, mais on se reverra !']);
  assert.ok(match.state.boss.heli);
  assert.ok(find(match, BOSS_IDS.macron).boss_hidden, 'Macron reste caché pendant que l’hélicoptère descend');
  let ran = false;
  for (let i = 0; i < hz * 5; i++) { run(match, 1); const m = find(match, BOSS_IDS.macron); ran ||= !m.boss_hidden && m.moving; }
  assert.ok(ran, 'Macron doit courir vers l’hélicoptère');
  // L’hélicoptère se pose entièrement dans l’écran (28 unités), et le joueur reste à gauche de son nez.
  assert.ok(match.state.boss.heli.x + 4.4 <= 28);
  assert.ok(me(match).x <= match.state.boss.heli.x - 4.4);
  let guard = 0;
  while (match.state.phase !== 'OVER' && guard++ < hz * 12) run(match, 1);
  assert.equal(match.state.boss.outcome, 'WON');
  assert.ok(find(match, BOSS_IDS.macron).boss_aboard, 'Macron n’est pas monté dans l’hélicoptère');
});

test('Abandon depuis la pause : défaite immédiate, Macron non débloqué', () => {
  const match = new BossMatch(config, player, { seed: 5, startAt: 'palais' });
  untilFight(match);
  match.abandon();
  assert.equal(match.state.phase, 'OVER');
  assert.equal(match.state.boss.outcome, 'LOST');
  assert.equal(match.state.boss.abandoned, true);
  const tick = match.state.tick; match.abandon(); run(match, 3);
  assert.equal(match.state.boss.outcome, 'LOST');
  assert.equal(match.state.tick, tick + 3);
});

test('Phase 3 : joueur à gauche, Brigitte au milieu, Macron caché à droite ; une charge en cours ne reste pas bloquée', () => {
  const match = new BossMatch(config, player, { seed: 4, startAt: 'brigitte' });
  me(match).combat.charge_active = true; me(match).combat.press_tick = match.state.tick;
  match.startScene('brigitte');
  assert.equal(me(match).combat.charge_active, false, 'la scène annule la charge');
  // Brigitte est déjà là et ne bouge pas ; le joueur n'apparaît qu'une fois Macron caché, puis marche jusqu'à sa place.
  const start = find(match, BOSS_IDS.brigitte).x; let seen = false;
  match.step();
  while (match.state.phase === 'SCENE') {
    assert.equal(find(match, BOSS_IDS.brigitte).x, start);
    if (me(match).boss_alpha > 0) { seen = true; assert.ok(find(match, BOSS_IDS.macron).boss_hidden, 'Macron est caché avant l’arrivée du joueur'); }
    if (match.state.boss.scene?.lines.some(l => match.state.tick >= l.from)) assert.equal(me(match).script_to, null, 'elle parle une fois le joueur en place');
    match.step();
  }
  assert.ok(seen);
  assert.equal(me(match).x, 11);
  assert.equal(find(match, BOSS_IDS.brigitte).facing, -1);
  untilFight(match);
  const p = me(match), brigitte = find(match, BOSS_IDS.brigitte), macron = find(match, BOSS_IDS.macron);
  assert.ok(p.x < brigitte.x && brigitte.x < macron.x, `ordre ${p.x} < ${brigitte.x} < ${macron.x}`);
  assert.ok(macron.boss_hidden);
  assert.equal(p.facing, 1);
});

test('Boss proposé seulement après une élection gagnée en solo', () => {
  const state = { phase: 'RESULTS', result: { winner: 'le_pen' }, local_candidate_id: 'candidate:le_pen' };
  assert.equal(bossEligible(state), true);
  assert.equal(bossEligible(state, { multiplayer: true }), false);
  assert.equal(bossEligible({ ...state, result: { winner: 'melenchon' } }), false);
  assert.equal(bossEligible({ ...state, phase: 'FIRST_ROUND_RESULTS' }), false);
});

test('Phase 1 gagnée en frappant sans arrêt : la sortie vers le palais se joue en entier', () => {
  const match = new BossMatch(config, player, { seed: 3 });
  untilFight(match);
  const p = me(match), macron = find(match, BOSS_IDS.macron), s = match.state;
  s.boss.wave = config.balance.boss_macron.crs_waves.length - 1; s.boss.gun = null;
  p.x = macron.x - 0.8; p.facing = 1; p.debate_hp = 999; macron.debate_hp = 0.5;
  const xs = [];
  let spoken = 0;
  for (let i = 0; i < hz * 12 && s.stage === 'perron'; i++) { match.step(i % 2 ? [] : [{ type: 'Attack', candidateId: p.id }]); if (s.boss.scene?.id === 'vers_palais') { xs.push(macron.x); const line = s.boss.scene.lines[0]; if (s.tick >= line.from && s.tick < line.to) spoken++; } }
  assert.ok(xs.length > hz * 4, 'la scène ne doit pas être sautée');
  assert.ok(spoken >= hz * 2.3, `réplique coupée après ${(spoken / hz).toFixed(1)} s`);
  // Macron marche vers la porte pas à pas (pas de téléportation).
  for (let i = 1; i < xs.length; i++) assert.ok(Math.abs(xs[i] - xs[i - 1]) < 0.5);
});

test('Phase 1 : frappé dans le dos, le candidat ne se tourne pas tout seul ; K.-O., il reste sur la pente', () => {
  const match = new BossMatch(config, player, { seed: 3 });
  untilFight(match);
  const p = me(match), s = match.state, crs = s.temporary_units.find(u => u.role === 'CRS');
  s.boss.gun = null; find(match, BOSS_IDS.macron).x = 27; s.temporary_units = [crs];
  p.x = 12; crs.x = 11.3; p.facing = 1; match.perronFooting();
  hit(new DebateSimulation(match.config, s), crs, p, { kind: 'CRS', step: 1, damage: 1, knockback: 6.5, stun_seconds: 0.4, area_height: (p.combat.height || 0) + 0.5, area_radius: 1 }, 'test:dos');
  run(match, 3, () => [{ type: 'Move', candidateId: p.id, axis: 1 }]);
  assert.equal(p.facing, 1);
  assert.ok(backHitLean(p, hz) > 0, 'il bascule vers l’avant');
  assert.equal(backHitLean({ ...p, facing: -1 }, hz), null, 'frappé de face : l’image de recul habituelle');
  p.debate_hp = 0.1; crs.x = 13;
  hit(new DebateSimulation(match.config, s), crs, p, { kind: 'CRS', step: 1, damage: 9, knockback: 6.5, stun_seconds: 0.4, area_height: (p.combat.height || 0) + 0.5, area_radius: 1 }, 'test:ko');
  run(match, hz);
  assert.ok(p.is_ko);
  assert.ok(Math.abs((p.combat.height || 0) - match.surfaceAt(p.x)) < 0.02, `corps à ${p.combat.height} pour un sol à ${match.surfaceAt(p.x)}`);
});

test('Fin de la phase 1 : les CRS restent figés, et un joueur déjà près de la porte entre après Macron', () => {
  const match = new BossMatch(config, player, { seed: 3 });
  untilFight(match);
  const p = me(match), macron = find(match, BOSS_IDS.macron), s = match.state;
  s.boss.wave = config.balance.boss_macron.crs_waves.length - 1; s.boss.gun = null;
  p.x = 23; p.debate_hp = 999; macron.debate_hp = 0;
  const crs = s.temporary_units.filter(u => u.role === 'CRS');
  let macronGone = null, playerGone = null, start = null, macronX = null;
  for (let i = 0; i < hz * 12 && s.stage === 'perron'; i++) {
    match.step();
    if (s.boss.scene?.id !== 'vers_palais') continue;
    // Macron rejoint la porte, puis dit sa réplique à l’arrêt, face au joueur, avant de disparaître.
    const line = s.boss.scene.lines[0];
    if (s.tick >= line.from && s.tick < line.to) {
      macronX ??= macron.x; assert.equal(macronX, BOSS_DOOR_X.perron);
      assert.equal(macron.x, macronX); assert.equal(macron.moving, false); assert.equal(macron.boss_alpha ?? 1, 1);
      assert.equal(macron.facing, Math.sign(p.x - macron.x)); assert.ok(p.x < macron.x - 1, 'le joueur lui laisse la place');
    }
    start ??= crs.map(u => u.x);
    assert.deepEqual(crs.map(u => u.x), start);
    if (macronGone == null && (macron.boss_alpha ?? 1) < 0.05) macronGone = i;
    if (playerGone == null && (p.boss_alpha ?? 1) < 0.05) playerGone = i;
  }
  assert.ok(macronGone != null && playerGone != null && playerGone > macronGone, `Macron ${macronGone}, joueur ${playerGone}`);
});

test('Phase 1 : Macron ne frappe jamais au corps à corps, il ne fait que tirer au lanceur', () => {
  const match = new BossMatch(config, player, { seed: 6 });
  untilFight(match);
  const p = me(match), macron = find(match, BOSS_IDS.macron), s = match.state;
  s.temporary_units = []; p.debate_hp = 999; p.x = macron.x - 0.8; p.facing = 1;
  match.perronFooting();
  let melee = 0;
  for (let i = 0; i < hz * 6; i++) {
    match.step();
    if (s.phase !== 'FIGHT') break;
    if (macron.combat.attack_id) melee++;
    p.x = macron.x - 0.8;
  }
  assert.equal(melee, 0);
  assert.ok(s.boss.gun?.shots > 0 || s.projectiles.some(pr => pr.kind === 'FLASHBALL') || s.boss.gun?.reload_until != null, 'il tire même de près');
});

test('Phase 1 : en marchant vers les CRS et en frappant, le joueur en bat un sans y laisser sa vie', () => {
  for (const period of [12, 15, 24]) {
    const match = new BossMatch(config, player, { seed: 1 });
    untilFight(match);
    const id = me(match).id, standing = () => match.state.temporary_units.filter(u => u.role === 'CRS' && !u.expired).length, total = standing();
    let tick = 0;
    for (; tick < hz * 12 && standing() === total && match.state.phase === 'FIGHT'; tick++) match.step([{ type: 'Move', candidateId: id, axis: 1 },
      ...(tick % period === 0 ? [{ type: 'PressAttack', candidateId: id }] : tick % period === 4 ? [{ type: 'ReleaseAttack', candidateId: id }] : [])]);
    assert.ok(standing() < total, `aucun CRS battu en frappant tous les ${period} pas`);
    assert.ok(me(match).debate_hp > 40, `il ne reste que ${me(match).debate_hp} PV`);
  }
});

test('Phase 1 : sur toute la pente, un CRS se fait toucher aussi bien de droite à gauche que de gauche à droite', () => {
  for (const x of [8, 13, 18, 20]) for (const side of [1, -1]) {
    const match = new BossMatch(config, player, { seed: 1 }), s = match.state;
    untilFight(match); match.step();
    const [crs, other] = s.temporary_units.filter(u => u.role === 'CRS'), p = me(match);
    other.expired = true; crs.combat.cooldown_ticks = 999; match.macron.x = 27; s.boss.gun = null;
    crs.x = crs.hold_x = crs.post_x = x - side; p.x = x;
    run(match, 5);
    crs.x = p.x - side; match.supportActor(crs);
    const before = crs.hidden_durability;
    match.step([{ type: 'Move', candidateId: p.id, axis: -side }, { type: 'PressAttack', candidateId: p.id }]);
    run(match, 12);
    assert.ok(crs.hidden_durability < before, `coup dans le vide en x ${x}, CRS ${side > 0 ? 'en contrebas' : 'au-dessus'}`);
  }
});

test('Phase 2, Jupiter : Attal et Retailleau continuent d’attaquer pendant l’orage', () => {
  const match = new BossMatch(config, player, { seed: 6, startAt: 'palais' }), s = match.state;
  enterPalais(match);
  assert.ok(s.boss.jupiter);
  const attackers = new Set();
  for (let i = 0; i < hz * 12 && s.boss.jupiter; i++) { match.playerFighter.debate_hp = 100; match.step(); for (const a of s.attacks) attackers.add(a.owner_id); }
  assert.ok(attackers.has(BOSS_IDS.attal) && attackers.has(BOSS_IDS.retailleau), [...attackers].join());
});

test('le générique de la fausse fin s’accorde avec la personne élue', () => {
  for (const faction of ['le_pen', 'arthaud']) assert.match(creditsLine(faction), /^La nouvelle présidente /);
  for (const faction of ['melenchon', 'philippe', 'villepin']) assert.match(creditsLine(faction), /^Le nouveau président /);
});

test('Baffe de Brigitte : le bras s’arme, balaie, touche ; l’enchaînement finit en revers', () => {
  const poses = [];
  for (const weak of [false, true]) {
    const match = new BossMatch(config, player, { seed: 8, startAt: 'brigitte' }), s = match.state, seen = [];
    untilFight(match);
    const p = me(match), brigitte = find(match, BOSS_IDS.brigitte);
    if (weak) brigitte.debate_hp = brigitte.debate_initial_hp * 0.2;
    for (let i = 0; i < hz * 4 && !(s.boss.slap_mark && !s.boss.slap); i++) {
      p.debate_hp = 100; if (!s.boss.slap) p.x = brigitte.x - 2;
      // Affaiblie, elle rate la première : la seconde part en revers.
      if (weak && !s.boss.slap?.backhand) p.combat.invulnerable_until_tick = s.tick + 2;
      match.step();
      const pose = slapPose(s, brigitte, match.config);
      if (pose != null && pose !== seen.at(-1)) seen.push(pose);
    }
    assert.ok(s.boss.slap_mark, 'la baffe a touché');
    poses.push(seen);
  }
  assert.deepEqual(poses[0].slice(0, 2), [0, 6], 'elle s’arme puis s’enroule');
  assert.ok(poses[0].includes(2) && poses[0].at(-1) === 3, `impact puis fin du geste : ${poses[0]}`);
  assert.ok(poses[1].includes(4) && poses[1].at(-1) === 5, `revers : ${poses[1]}`);
});

test('Baffe de Brigitte : même taille de tête que dans sa garde', () => {
  // Têtes mesurées sur les planches : 112 px en garde, 140 px sur la planche de la baffe.
  const guard = 112 * characterFrameScale(minorCombatAtlases.brigitte, 0, 100), slap = 140 * slapScale(100);
  assert.ok(Math.abs(slap / guard - 1) < 0.02, `écart de ${Math.round((slap / guard - 1) * 100)} %`);
});

test('Phase 1 : franchir les CRS en dash, se retourner et frapper vers la gauche, sans perdre de coup', () => {
  const match = new BossMatch(config, player, { seed: 3 }), s = match.state;
  untilFight(match);
  const p = match.playerFighter, crs = s.temporary_units.filter(u => u.role === 'CRS');
  const go = (...commands) => { p.debate_hp = 100; s.boss.gun = null; match.step(commands.map(c => ({ candidateId: p.id, ...c }))); };
  const swings = () => s.attacks.filter(a => a.owner_id === p.id);
  p.x = Math.min(...crs.map(u => u.x)) - 1.1; match.supportActor(p);
  go({ type: 'Move', axis: 1 }, { type: 'Dash', direction: 1 });
  assert.ok(p.dash_active);
  go({ type: 'Move', axis: -1 }, { type: 'PressAttack' }); go({ type: 'Move', axis: -1 }, { type: 'ReleaseAttack' });
  let guard = 0; while (!swings().length && guard++ < hz) go({ type: 'Move', axis: -1 });
  assert.ok(p.x > Math.max(...crs.map(u => u.x)), 'de l’autre côté de la ligne');
  assert.equal(swings()[0]?.direction, -1, 'l’appui fait pendant le dash part vers la gauche');
  // Un coup de matraque blesse, mais n’annule pas le coup du joueur.
  const blow = swings()[0].id, hp = p.debate_hp;
  hit(new DebateSimulation(config, s), crs[0], p, { kind: 'CRS', damage: 4, knockback: 3, no_interrupt: crs[0].no_interrupt }, 'matraque');
  assert.ok(p.debate_hp < hp); assert.equal(p.combat.attack_id, blow);
});

test('Fuite : Macron est sorti de sa cachette avant que l’hélicoptère ne se pose, et ne change plus de place', () => {
  const match = new BossMatch(config, player, { seed: 2, startAt: 'fuite' }), s = match.state, macron = match.macron;
  const at = sec => { while (s.tick - s.boss.scene.started_tick < sec * hz) match.step(); };
  at(0.5); assert.equal(macron.boss_hidden, true);
  at(1.8); const x = macron.x; assert.equal(macron.boss_hidden, false); assert.ok(!macron.script_to, 'arrivé devant le vase');
  for (const [sec, facing] of [[1.9, 1], [2.9, 1], [3.3, -1], [5.5, -1]]) { at(sec); assert.equal(macron.facing, facing, 'vers l’hélicoptère, puis vers le joueur pour sa dernière réplique'); assert.equal(macron.x, x); assert.equal(macron.boss_hidden, false); }
});
