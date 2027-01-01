import { isPress } from './press-rules.js';
import { combatActors, findCombatActor, enemies, hit, nearestEnemy, canBeHit } from './combat-state.js';
import { combatDelta, combatPosition } from './combat-geometry.js';
import { MINOR_ULTIMATE_KINDS, pendingSatchel, invisibleToEnemies } from './minor-ultimate-catalog.js';
import { cancelCharge, landingHeight, surfaceBelow, verticalHit } from './combat-actions.js';

const settings = sim => sim.config.balance.minor_ultimates;
const seconds = (sim, value) => sim.secondsToTicks(value);
const delta = (sim, a, b) => combatDelta(sim.state, a, b);

// Même priorité que le cocktail : candidat visible, puis unité ennemie, sinon devant soi.
function aim(sim, owner, range) {
  const target = nearestEnemy(sim.state, owner, range, t => t.role === 'CANDIDAT') || nearestEnemy(sim.state, owner, range);
  return { target_id: target?.id ?? null, target_x: target?.x ?? combatPosition(sim.state, owner.x + owner.facing * range) };
}

export function revealCandidate(sim, actor) {
  if (!invisibleToEnemies(actor, sim.state.tick)) return;
  actor.ultimate_effect = null;
  actor.reveal_tick = sim.state.tick;
  for (const p of sim.state.powers) if (p.owner_id === actor.id && p.kind === 'INVISIBLE') p.expires_tick = sim.state.tick + seconds(sim, settings(sim).invisible.transition_seconds);
  sim.emit('CandidateRevealed', { candidate_id: actor.id });
}

export function startMinorUltimate(sim, owner, power) {
  if (!MINOR_ULTIMATE_KINDS.includes(power.kind)) return false;
  const b = settings(sim), tick = sim.state.tick;
  Object.assign(power, { x: owner.x, direction: owner.facing });
  switch (power.kind) {
    case 'SAUSAGE':
      Object.assign(power, { height: (owner.combat.height || 0) + b.sausage.height, returning: false,
        launch_tick: tick + seconds(sim, b.sausage.launch_seconds), launched: false,
        travelled: 0, hit_ids: [], return_hit_ids: [], carried_ids: [] });
      power.expires_tick = tick + seconds(sim, 6); break;
    case 'INVISIBLE':
      power.expires_tick = tick + seconds(sim, b.invisible.duration_seconds);
      owner.reveal_tick = null;
      owner.ultimate_effect = { kind: power.kind, started_tick: tick, expires_tick: power.expires_tick };
      // Une cible mémorisée avant la disparition ne permet pas de suivre l'invisible.
      for (const actor of combatActors(sim.state)) if (actor.combat.target_id === owner.id) actor.combat.target_id = null;
      break;
    case 'DELIVERY':
      power.impacts = [0, 1, 2].map(index => {
        const launch_tick = tick + seconds(sim, b.delivery.call_seconds) + seconds(sim, b.delivery.entry_seconds) + index * seconds(sim, b.delivery.interval_seconds);
        const x = combatPosition(sim.state, owner.x + owner.facing * b.delivery.spacing * (index + 1));
        // Arène : le colis frappe la surface la plus haute à cet endroit (balcon ou scène).
        const surface = sim.state.platforms?.length ? { height: surfaceBelow(sim.state, x, Infinity)?.height ?? 0 } : {};
        return { x, launch_tick, tick: launch_tick + seconds(sim, b.delivery.warning_seconds), done: false, ...surface };
      });
      power.expires_tick = power.impacts.at(-1).tick + seconds(sim, .8); break;
    case 'TOOLS':
      power.expires_tick = tick + seconds(sim, b.tools.duration_seconds);
      owner.ultimate_effect = { kind: power.kind, expires_tick: power.expires_tick }; break;
    case 'BARRIER': {
      const target = aim(sim, owner, sim.config.prototype.world.units_per_screen / 2);
      const d = delta(sim, owner.x, target.target_x);
      power.direction = Math.sign(d) || owner.facing;
      power.x = combatPosition(sim.state, owner.x + power.direction * Math.min(b.barrier.max_distance, Math.max(.85, Math.abs(d) / 2)));
      power.base_height = Math.max(0, owner.combat.jump_tick != null ? owner.combat.jump_base || 0 : owner.combat.height || 0);
      power.fall_tick = tick + seconds(sim, b.barrier.duration_seconds);
      power.expires_tick = power.fall_tick + seconds(sim, b.barrier.fall_seconds + .6);
      power.hit_ids = []; break;
    }
    case 'SATCHEL':
      Object.assign(power, { ...aim(sim, owner, b.satchel.range), launch_tick: tick + seconds(sim, b.satchel.launch_seconds),
        launched: false, landed: false, remaining_range: b.satchel.range, initial_range: b.satchel.range, height: b.satchel.height });
      power.direction = Math.sign(delta(sim, owner.x, power.target_x)) || owner.facing;
      power.expires_tick = tick + seconds(sim, b.satchel.lifetime_seconds); break;
    case 'FLUTE':
      // Durif joue d'abord quelques notes sur place, puis la mélodie part devant lui.
      Object.assign(power, { launch_tick: tick + seconds(sim, b.flute.play_seconds), launched: false, travelled: 0,
        height: (owner.combat.height || 0) + b.flute.height, hit_ids: [] });
      power.expires_tick = power.launch_tick + seconds(sim, b.flute.range / b.flute.speed) + 1;
      // Il reste planté sur place tant qu'il porte la flûte à la bouche, jusqu'à l'avoir abaissée.
      owner.combat.rooted_until_tick = power.launch_tick + seconds(sim, b.flute.lower_seconds);
      owner.combat.rooted = true; break;
    case 'POWDER':
      // Macron souffle sur sa paume, puis le nuage de poudre part devant lui (même principe que la flûte).
      Object.assign(power, { launch_tick: tick + seconds(sim, b.powder.blow_seconds), launched: false, travelled: 0,
        height: (owner.combat.height || 0) + b.powder.height, hit_ids: [] });
      power.expires_tick = power.launch_tick + seconds(sim, b.powder.range / b.powder.speed) + 1;
      owner.combat.rooted_until_tick = power.launch_tick + seconds(sim, b.powder.lower_seconds);
      owner.combat.rooted = true; break;
    case 'SILENCE': {
      // Villepin devient le Général : lui parle, les adversaires déjà proches l'écoutent sans bouger.
      // Celui qui était resté loin peut venir le frapper et couper le discours.
      power.speech_end_tick = tick + seconds(sim, b.silence.speech_seconds);
      power.expires_tick = power.speech_end_tick + seconds(sim, b.silence.return_seconds);
      power.healed = 0;
      power.frozen_ids = combatActors(sim.state).filter(t => enemies(owner, t) && !isPress(t) && !['KARCHER', 'CHAINSAW'].includes(t.ultimate_effect?.kind)
        && Math.abs(delta(sim, owner.x, t.x)) <= b.silence.radius).map(t => t.id);
      owner.combat.frozen = true;
      for (const id of power.frozen_ids) freeze(sim, findCombatActor(sim.state, id));
      break;
    }
    case 'IPPON':
      power.expires_tick = tick + seconds(sim, b.ippon.duration_seconds);
      owner.ultimate_effect = { kind: power.kind, expires_tick: power.expires_tick }; break;
    default: return false;
  }
  return true;
}

/** Figé debout : il lâche son coup, sa charge ou son esquive en cours. */
function freeze(sim, actor) {
  cancelCharge(actor);
  sim.state.attacks = sim.state.attacks.filter(a => a.owner_id !== actor.id);
  Object.assign(actor.combat, { frozen: true, attack_id: null, buffer_until_tick: -1, requested_direction: null });
  if (actor.role !== 'CANDIDAT') return;
  actor.dash_active = false; actor.dash_until_tick = 0; actor.dash_invulnerable_until_tick = 0;
  actor.dash_buffer_direction = 0; actor.dash_buffer_until_tick = -1; actor.purchase_hold = null;
}

/** Le Général parle : la vie remonte peu à peu ; un coup reçu coupe le discours et la guérison. */
function updateSilence(sim, owner, p) {
  const b = settings(sim).silence, tick = sim.state.tick;
  if (tick > p.speech_end_tick) return;
  if (owner.combat.stun_ticks > 0) {
    p.speech_end_tick = tick; p.expires_tick = tick + seconds(sim, b.return_seconds);
    sim.emit('SpeechInterrupted', { candidate_id: owner.id });
    return;
  }
  const due = b.heal * (tick - p.started_tick) / Math.max(1, p.speech_end_tick - p.started_tick), gain = due - p.healed;
  p.healed = due;
  if (sim.state.debate_bounds) owner.debate_hp = Math.min(owner.debate_initial_hp, owner.debate_hp + gain);
  else owner.resistance = Math.min(sim.config.balance.candidate_combat.resistance_max, owner.resistance + gain);
}

/** Qui est figé maintenant : recalculé à chaque pas, donc personne ne le reste si le discours disparaît. */
function refreshFrozen(state) {
  const frozen = new Set();
  for (const p of state.powers) if (p.kind === 'SILENCE' && state.tick < p.speech_end_tick) { frozen.add(p.owner_id); for (const id of p.frozen_ids) frozen.add(id); }
  for (const actor of combatActors(state)) if (actor.combat && (actor.combat.frozen || frozen.size)) actor.combat.frozen = frozen.has(actor.id);
}

function impact(sim, owner, target, power, damage, knockback, extra = {}) {
  return hit(sim, owner, target, { kind: power.kind, ultimate: true, ranged: true, exact_damage: true,
    damage, knockback, electoral_damage: 0, no_hitstop: true, ...extra }, power.id);
}

export function detonateSatchel(sim, owner) {
  const p = pendingSatchel(sim.state, owner);
  if (!p || !p.launched || sim.state.tick <= p.started_tick || owner.is_ko || owner.eliminated || !owner.campaign_active || owner.combat.stun_ticks) return false;
  const b = settings(sim).satchel;
  p.detonated_tick = sim.state.tick;
  p.expires_tick = sim.state.tick + seconds(sim, .7);
  for (const target of combatActors(sim.state)) if (enemies(owner, target) && Math.abs(delta(sim, p.x, target.x)) <= b.radius) {
    impact(sim, owner, target, p, b.damage, b.knockback, { area_height: p.height, area_radius: b.radius,
      direction: Math.sign(delta(sim, p.x, target.x)) || p.direction, strong: true });
  }
  sim.emit('SatchelDetonated', { candidate_id: owner.id, power_id: p.id });
  return true;
}

function updateSausage(sim, owner, p) {
  const b = settings(sim).sausage, radius = sim.config.balance.candidate_combat.target_radius;
  if (p.caught_tick != null) { p.x = owner.x; return; }
  if (sim.state.tick < (p.launch_tick ?? p.started_tick)) { p.x = owner.x; return; }
  const releasing = !p.launched;
  if (releasing) {
    p.launched = true; p.x = owner.x;
    p.launch_x = owner.x; p.launch_height = owner.combat.height || 0;
    p.height = p.launch_height + b.height;
  }
  const d = delta(sim, p.x, owner.x), remaining = b.range - p.travelled;
  // Freiner au bout de l'aller, puis reprendre de la vitesse au retour.
  const speed = p.returning ? Math.min(1, .25 + (sim.state.tick - (p.turn_tick ?? sim.state.tick)) / (sim.hz * .15))
    : Math.max(.25, Math.min(1, remaining / (b.range * .2)));
  const step = Math.min(releasing ? b.release_offset : b.speed * speed / sim.hz, p.returning ? Math.abs(d) : remaining);
  if (p.returning) p.catch_direction = Math.sign(delta(sim, owner.x, p.x)) || p.catch_direction || p.direction;
  if (p.returning && p.catch_started_tick == null && Math.abs(d) < b.speed * .2) {
    p.catch_started_tick = sim.state.tick; p.catch_start_distance = Math.abs(d);
  }
  const direction = p.returning ? Math.sign(d) || p.direction : p.direction;
  const hits = p.returning ? p.return_hit_ids : p.hit_ids;
  for (const target of combatActors(sim.state)) {
    const along = delta(sim, p.x, target.x) * direction;
    if (!enemies(owner, target) || hits.includes(target.id) || along < -radius || along > step + radius) continue;
    const result = impact(sim, owner, target, p, b.damage, p.returning ? b.pull : b.push,
      { area_height: p.height, area_radius: .4, direction: p.returning ? Math.sign(delta(sim, target.x, owner.x)) || direction : direction });
    if (result) { hits.push(target.id); if (p.returning) p.carried_ids.push(target.id); }
  }
  p.x = combatPosition(sim.state, p.x + direction * step);
  if (p.returning) {
    const progress = 1 - Math.min(1, Math.abs(delta(sim, p.x, owner.x)) / Math.max(.001, Math.abs(delta(sim, p.turn_x ?? p.x, owner.x))));
    p.height = (p.launch_height || 0) * (1 - progress) + (owner.combat.height || 0) * progress + b.height + .12 * Math.sin(Math.PI * progress);
    for (const id of p.carried_ids) {
      const target = findCombatActor(sim.state, id);
      if (canBeHit(target) && Math.abs(delta(sim, owner.x, target.x)) > sim.config.balance.candidate_combat.body_width) {
        const distance = Math.max(sim.config.balance.candidate_combat.body_width, Math.abs(delta(sim, owner.x, p.x)) + .25);
        target.x = barrierBlockedPosition(sim, target, combatPosition(sim.state, owner.x - direction * distance));
        target.combat.knockback_velocity = 0;
      }
    }
    if (Math.abs(delta(sim, p.x, owner.x)) < .000001) {
      p.x = owner.x; p.caught_tick = sim.state.tick;
      p.expires_tick = sim.state.tick + seconds(sim, b.catch_seconds);
      sim.emit('SausageCaught', { candidate_id: owner.id, power_id: p.id });
    }
  } else {
    p.travelled += step;
    const progress = Math.max(0, (p.travelled - b.release_offset) / (b.range - b.release_offset));
    p.height = (p.launch_height || 0) + b.height - .08 * Math.sin(Math.PI * progress);
    if (p.travelled >= b.range || sim.state.debate_bounds && (p.x <= sim.state.debate_bounds.min || p.x >= sim.state.debate_bounds.max)) {
      p.returning = true; p.turn_tick = sim.state.tick; p.turn_x = p.x;
    }
  }
}

function updateSatchel(sim, owner, p) {
  if (p.detonated_tick || p.landed || sim.state.tick < p.launch_tick) return;
  const b = settings(sim).satchel;
  if (!p.launched) {
    // L'adversaire a pu bouger pendant l'animation de lancer.
    const target = findCombatActor(sim.state, p.target_id);
    if (target && enemies(owner, target) && !invisibleToEnemies(target, sim.state.tick) && Math.abs(delta(sim, owner.x, target.x)) <= b.range) p.target_x = target.x;
    const d = delta(sim, owner.x, p.target_x);
    p.direction = Math.sign(d) || owner.facing;
    const offset = Math.min(b.release_offset, Math.max(0, Math.abs(d) - .1));
    p.x = combatPosition(sim.state, owner.x + p.direction * offset);
    p.remaining_range = p.initial_range = Math.max(.1, Math.min(b.range, Math.abs(d)) - offset);
    p.launch_height = Math.max(0, owner.combat.height || 0); p.launched = true;
    // Arène : la sacoche retombe sur la surface visée (balcon ou scène), pas au niveau 0.
    if (sim.state.platforms?.length) { p.launch_height = owner.combat.height || 0; p.landing_height = landingHeight(sim.state, p.x + p.direction * p.remaining_range, p.launch_height + b.height); }
  }
  const step = Math.min(p.remaining_range, b.speed / sim.hz);
  p.x = combatPosition(sim.state, p.x + p.direction * step); p.remaining_range -= step;
  const progress = 1 - p.remaining_range / p.initial_range;
  const landing = p.landing_height || 0;
  p.height = (1 - progress) * (b.height + p.launch_height) + 4 * progress * (1 - progress) * .65 + (landing && progress * landing);
  if (p.remaining_range <= 0) { p.landed = true; p.height = landing; }
}

export function updateMinorUltimates(sim) {
  const b = settings(sim), state = sim.state;
  for (const p of [...state.powers]) {
    if (!MINOR_ULTIMATE_KINDS.includes(p.kind)) continue;
    const owner = state.candidates.find(c => c.id === p.owner_id);
    if (!owner || owner.eliminated || owner.is_ko) { p.expires_tick = state.tick; continue; }
    if (p.kind === 'SAUSAGE') updateSausage(sim, owner, p);
    if (p.kind === 'SATCHEL') updateSatchel(sim, owner, p);
    if (p.kind === 'FLUTE') updateFlute(sim, owner, p);
    if (p.kind === 'POWDER') updatePowder(sim, owner, p);
    if (p.kind === 'SILENCE') updateSilence(sim, owner, p);
    if (p.kind === 'DELIVERY') for (const drop of p.impacts) {
      if (drop.done || state.tick < drop.tick) continue;
      drop.done = true;
      for (const target of combatActors(state)) if (enemies(owner, target) && Math.abs(delta(sim, drop.x, target.x)) <= b.delivery.radius) {
        impact(sim, owner, target, p, b.delivery.damage, b.delivery.knockback, { area_height: .5 + (drop.height || 0), area_radius: 1.2, direction: p.direction });
      }
    }
    if (p.kind === 'BARRIER' && state.tick >= p.fall_tick) {
      const progress = Math.min(1, (state.tick - p.fall_tick) / seconds(sim, b.barrier.fall_seconds));
      // La zone frappée suit la bascule : le mur ne touche pas toute sa longueur dès le départ.
      const reach = Math.sin(progress * Math.PI / 2) * b.barrier.fall_range;
      for (const target of combatActors(state)) {
        const along = delta(sim, p.x, target.x) * p.direction;
        if (!enemies(owner, target) || p.hit_ids.includes(target.id) || along < -.2 || along > reach || progress < .35) continue;
        if (impact(sim, owner, target, p, b.barrier.damage, b.barrier.knockback,
          { area_height: p.base_height, area_radius: b.barrier.height * (1 - progress) + .3, direction: p.direction, strong: true })) p.hit_ids.push(target.id);
      }
    }
  }
  for (const actor of combatActors(state)) {
    // Lézard : drapeau tenu à jour pour les vitesses, qui ne connaissent pas l'horloge.
    if (actor.combat) actor.combat.lizard = (actor.combat.lizard_until_tick ?? -1) > state.tick;
    // Durif qui joue de la flûte : planté sur place (même principe, lu par movementBlocked).
    if (actor.combat) actor.combat.rooted = (actor.combat.rooted_until_tick ?? -1) > state.tick;
    if (actor.ultimate_effect?.kind === 'INVISIBLE' && actor.ultimate_effect.expires_tick <= state.tick) revealCandidateAtExpiry(actor, state.tick);
  }
  state.powers = state.powers.filter(p => p.expires_tick > state.tick);
  refreshFrozen(state);
}

function revealCandidateAtExpiry(actor, tick) { actor.ultimate_effect = null; actor.reveal_tick = tick; }

/** Mur solide pour les deux camps, tant que les pieds n'ont pas dépassé le sommet. */
export function barrierBlockedPosition(sim, actor, desired, origin = actor.x) {
  const movement = delta(sim, origin, desired), b = settings(sim)?.barrier;
  if (!movement || !b) return desired;
  let allowed = Math.abs(movement);
  for (const p of sim.state.powers) {
    if (p.kind !== 'BARRIER' || sim.state.tick >= p.fall_tick || (actor.combat?.height || 0) >= p.base_height + b.height) continue;
    if ((actor.combat?.height || 0) + 1 < p.base_height) continue;
    const side = Math.sign(movement), ahead = delta(sim, origin, p.x) * side;
    const radius = b.half_width + sim.config.balance.candidate_combat.body_width / 2;
    if (ahead >= 0 && ahead <= allowed + radius) allowed = Math.max(0, ahead - radius);
  }
  return combatPosition(sim.state, origin + Math.sign(movement) * allowed);
}

export function toolsAttack(sim, actor, spec) {
  if (actor.ultimate_effect?.kind !== 'TOOLS' || actor.ultimate_effect.expires_tick <= sim.state.tick) return spec;
  const b = settings(sim).tools, hammer = spec.strong || spec.step === 2;
  return { ...spec, tool: hammer ? 'HAMMER' : 'SICKLE', range: b.range,
    damage: hammer ? b.hammer_damage : b.sickle_damage, knockback: hammer ? 0 : b.pull,
    strong: hammer, exact_damage: true };
}

export function applyToolHit(sim, actor, target, attack) {
  if (attack.tool === 'SICKLE') target.combat.knockback_velocity = -(attack.direction || actor.facing) * settings(sim).tools.pull;
  if (attack.tool === 'HAMMER' && attack.step !== 3) {
    target.combat.flatten_tick = sim.state.tick;
    target.combat.flatten_until_tick = sim.state.tick + seconds(sim, settings(sim).tools.flatten_seconds);
    target.combat.stun_ticks = Math.max(target.combat.stun_ticks, seconds(sim, .35));
  }
}

/** Souffle sans dégât (poudre) : ni coup, ni étourdissement, mais il s'évite comme un coup (esquive, saut, relevé). */
function touches(sim, owner, target, p, shape) {
  const { tick } = sim.state;
  if (!canBeHit(target) || tick < (target.combat.invulnerable_until_tick ?? -1) || !verticalHit(sim.config, owner, target, { kind: p.kind, ...shape })) return false;
  if (!target.dash_active || tick > target.dash_invulnerable_until_tick) return true;
  sim.emit('DashEvadedHit', { candidate_id: target.id, attack_id: p.id });
  return false;
}

/** Souffle qui avance en ligne droite devant son lanceur (mélodie, poudre) ; chaque adversaire n'est touché qu'une fois. */
function advanceBreath(sim, owner, p, b, onHit) {
  const radius = sim.config.balance.candidate_combat.target_radius;
  if (sim.state.tick < p.launch_tick) { p.x = owner.x; p.direction = owner.facing; return; }
  if (!p.launched) { p.launched = true; p.x = owner.x; }
  const step = Math.min(b.speed / sim.hz, b.range - p.travelled);
  if (step <= 0) { p.expires_tick = Math.min(p.expires_tick, sim.state.tick + 1); return; }
  for (const target of combatActors(sim.state)) {
    const along = delta(sim, p.x, target.x) * p.direction;
    if (!enemies(owner, target) || p.hit_ids.includes(target.id) || along < -radius || along > step + radius) continue;
    const shape = { area_height: p.height, area_radius: .9, direction: p.direction };
    if (b.damage ? impact(sim, owner, target, p, b.damage, 0, shape) : touches(sim, owner, target, p, shape)) { p.hit_ids.push(target.id); onHit(target); }
  }
  p.x = combatPosition(sim.state, p.x + p.direction * step); p.travelled += step;
  if (sim.state.debate_bounds && (p.x <= sim.state.debate_bounds.min || p.x >= sim.state.debate_bounds.max)) p.travelled = b.range;
}

/** Mélodie de Durif : chaque adversaire touché devient lézard quelques secondes. */
function updateFlute(sim, owner, p) {
  const b = settings(sim).flute;
  advanceBreath(sim, owner, p, b, target => {
    target.combat.lizard_until_tick = sim.state.tick + seconds(sim, b.lizard_seconds);
    target.combat.lizard = true;
    // Un lézard lâche ce qu'il était en train de faire.
    if (target.combat.attack_id) { sim.state.attacks = sim.state.attacks.filter(a => a.id !== target.combat.attack_id); target.combat.attack_id = null; }
    sim.emit('LizardTransformed', { candidate_id: owner.id, target_id: target.id });
  });
}

/** Poudre de Macron : chaque adversaire touché confond sa gauche et sa droite quelques secondes (voir mirrorCommand). */
function updatePowder(sim, owner, p) {
  const b = settings(sim).powder;
  advanceBreath(sim, owner, p, b, target => {
    target.combat.confused_tick = sim.state.tick;
    target.combat.confused_until_tick = sim.state.tick + seconds(sim, b.confused_seconds);
    // Une direction tenue ou gardée en mémoire avant la poudre ne compte plus.
    target.axis = 0; target.dash_buffer_direction = 0; target.dash_buffer_until_tick = -1;
    sim.emit('CandidateConfused', { candidate_id: owner.id, target_id: target.id });
  });
}

/** Riner en kimono : son coup devient une prise lente et courte ; réussie, c'est l'ippon (K.-O. immédiat). */
export function ipponAttack(sim, actor, spec, kind) {
  if (actor.ultimate_effect?.kind !== 'IPPON' || actor.ultimate_effect.expires_tick <= sim.state.tick || kind === 'DIVE') return spec;
  const b = settings(sim).ippon;
  return { ...spec, ippon: true, one_shot: true, strong: true, range: b.range, knockback: b.knockback, stun_seconds: b.stun_seconds,
    exact_damage: true, damage: sim.config.balance.candidate_combat.resistance_max,
    windup_ticks: seconds(sim, b.windup_seconds), recovery_ticks: seconds(sim, b.recovery_seconds) };
}

/** Après l'ippon, le kimono a fait son œuvre : l'effet s'arrête.
 * Comme un seoi-nage : Riner se retourne, charge l'adversaire sur son dos et le fait passer par-dessus son épaule ;
 * l'adversaire retombe à plat dos de l'autre côté, devant Riner qui garde le contrôle. */
export function applyIpponHit(sim, actor, attack, target = null) {
  if (!attack.ippon || actor.ultimate_effect?.kind !== 'IPPON') return;
  if (target) {
    const b = settings(sim).ippon, bounds = sim.state.debate_bounds, behind = actor.x - attack.direction * b.throw_distance;
    const landing = bounds ? Math.min(bounds.max, Math.max(bounds.min, behind)) : combatPosition(sim.state, behind);
    // Le jeu dessine l'arc à partir de cet écart ; la simulation pose tout de suite l'adversaire à l'arrivée.
    target.ippon_throw = { from_offset: delta(sim, landing, target.x), start_tick: sim.state.tick, end_tick: sim.state.tick + seconds(sim, b.throw_seconds) };
    target.x = landing; target.combat.knockback_velocity = 0;
    // Chargé sur le dos de Riner, l'adversaire regarde du même côté que lui : il retombe la tête vers l'arrivée.
    actor.facing = -attack.direction; target.facing = attack.direction;
    // L'impact se montre à l'arrivée sur le dos, pas au moment de la saisie.
    const result = sim.state.hit_results.findLast(r => r.target_id === target.id && r.source_id === actor.id);
    if (result) Object.assign(result, { x: landing, height: 0, landing_tick: target.ippon_throw.end_tick });
  }
  actor.ultimate_effect = null;
  sim.state.powers = sim.state.powers.filter(p => !(p.owner_id === actor.id && p.kind === 'IPPON'));
  sim.emit('Ippon', { candidate_id: actor.id });
}
