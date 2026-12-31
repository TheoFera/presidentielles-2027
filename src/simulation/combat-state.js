import { actionState, armored, cancelCharge, charging, footing, verticalHit } from './combat-actions.js';
import { clearCampaignUltimate } from './campaign-styles.js';
import { tryBardellisation } from './style-ultimates.js';
import { combatDelta, combatPosition } from './combat-geometry.js';
import { stableIdOrder } from './territory.js';
import { leadership, refreshElectoralState } from './electoral-state.js';
import { applyOpinionDelta } from './npc-votes.js';
import { localUnitDamageMultiplier } from './strategic-sites.js';
import { npcHomeX, random } from './world.js';
import { releaseDonation, dropCandidateMoney, dropMinorMoney } from './money.js';
import { dismountVehicle } from './vehicles.js';
import { hitTakenCharge } from './mobile-combat.js';
import { ownKnockout, recordKnockout } from './unlock-catalog.js';
import { recordFeat } from './campaign-feats.js';
import { invisibleToEnemies } from './minor-ultimate-catalog.js';
import { visitNearbyNpcs } from './npc-proximity.js';
import { isPress, pressHit } from './press-rules.js';

export const combatState = () => ({ ...actionState(), attack_id: null, stun_ticks: 0, hitstop_ticks: 0, cooldown_ticks: 0, knockback_velocity: 0,
  combo_step: 0, combo_expires_tick: 0, buffer_until_tick: -1, requested_direction: null, target_id: null, engaged: false, last_hit: null,
  knockdown_tick: null, invulnerable_until_tick: -1 });
export const combatActors = state => [...state.candidates.filter(c => !c.eliminated && !c.campaign_debate_id), ...state.npcs, ...state.temporary_units];
/** Présélection locale ; les règles de touche et le tri restent à la charge de l'appelant. */
export function visitNearbyCombatActors(state, x, radius, consider) {
  for (const candidate of state.candidates) if (!candidate.eliminated && !candidate.campaign_debate_id) consider(candidate);
  visitNearbyNpcs(state, x, radius, consider);
  for (const unit of state.temporary_units) consider(unit);
}
/** Recherche sans recopier toute la population ; conserve l'ordre de combatActors. */
export function findCombatActor(state, id) {
  for (const c of state.candidates) if (c.id === id && !c.eliminated && !c.campaign_debate_id) return c;
  for (const npc of state.npcs) if (npc.id === id) return npc;
  for (const unit of state.temporary_units) if (unit.id === id) return unit;
}
export const canBeHit = actor => actor && actor.faction_id && !actor.boss_hidden && !actor.eliminated && !actor.campaign_debate_id && !actor.is_ko && !['NEUTRE', 'DEMOBILISE'].includes(actor.role) && !actor.expired
  && !(actor.task?.phase === 'INSIDE' && ['JOIN_GUARD', 'JOIN_RAID'].includes(actor.task.kind)) && (!isPress(actor) || actor.press_ready);
// En mode Débat, deux copies d’un même candidat s’affrontent : chacune a sa propre équipe.
const team = actor => actor.team_id ?? actor.faction_id;
// Les hologrammes de Mélenchon ne sont que des images : personne ne peut les viser ni les toucher.
export const targetable = actor => canBeHit(actor) && actor.role !== 'HOLOGRAMME';
// Les journalistes ne répondent qu'aux candidats (et à leurs hologrammes) : militants, service d'ordre, CRS
// et habitants ne les visent ni ne les touchent.
const mayHitPress = actor => actor.role === 'CANDIDAT' || actor.role === 'HOLOGRAMME';
export const enemies = (a, b) => a.id !== b.id && canBeHit(a) && targetable(b) && team(a) !== team(b) && (!isPress(b) || mayHitPress(a));
export const chainsawActive = (state, c) => c?.ultimate_effect?.kind === 'CHAINSAW' && c.ultimate_effect.expires_tick > state.tick;
export const europeActive = (state, c) => c.ultimate_effect?.kind === 'EUROPE' && c.ultimate_effect.expires_tick > state.tick;
export const interrupted = actor => actor.combat && (actor.combat.frozen || charging(actor) || actor.dash_active || actor.combat.stun_ticks > 0 || actor.combat.hitstop_ticks > 0 || !!actor.combat.attack_id);
export const movementBlocked = actor => actor.combat && (actor.combat.rooted || actor.combat.frozen || actor.combat.charge_active || actor.dash_active || actor.combat.stun_ticks > 0 || actor.combat.hitstop_ticks > 0 || !!actor.combat.attack_id && actor.combat.jump_tick == null || actor.combat.dive_tick != null);
// Un coup léger bloque les pas, mais laisse choisir de quel côté regarder.
export const canTurnDuringLightStun = (actor, tick) => actor.combat?.stun_ticks > 0 && actor.combat.last_hit?.strong === false
  && (actor.combat.knockdown_tick == null || tick >= actor.combat.invulnerable_until_tick) && !actor.combat.hitstop_ticks && !actor.combat.charge_active
  && !actor.dash_active && !actor.combat.attack_id && actor.combat.dive_tick == null;
export const canCampaign = actor => actor.combat?.jump_tick == null && !actor.style_hold && !actor.style_interaction_held && !actor.campaign_debate_id && !actor.crisis_meeting_id && !actor.is_ko && !interrupted(actor) && !actor.combat?.engaged && !['COLLECT_EQUIPMENT', 'JOIN_GUARD', 'JOIN_RAID'].includes(actor.task?.kind);

export function controlledZones(state, config, faction) {
  return state.electorate.filter(e => e.controller === faction);
}

export function electoralDamage(sim, faction, amount) {
  if (!sim.state.npcs?.length) return 0;
  const changed = applyOpinionDelta(sim, faction, -amount, { source: 'COMBAT' });
  refreshElectoralState(sim.state);
  return changed * 100 / sim.config.layout.total_electors;
}

export function demobilizeUnit(sim, npc) {
  if (!['SYMPATHISANT', 'MILITANT', 'SERVICE_D_ORDRE'].includes(npc.role)) return;
  releaseDonation(sim, npc);
  const oldFaction = npc.faction_id;
  const velocity = npc.combat?.knockback_velocity || 0;
  npc.role = 'DEMOBILISE'; npc.faction_id = null; npc.hidden_durability = 0; npc.persuasion = null;
  npc.task = null; npc.raid = null; npc.persuasion_target_ids = []; npc.combat = combatState();
  npc.combat.knockback_velocity = velocity; npc.demobilized_tick = sim.state.tick;
  // Sample once, using the saved RNG, and keep the destination throughout the return.
  const homeX = npcHomeX(sim.state, npc);
  const zone = sim.state.world.subzones.find(z => z.id === npc.origin_subzone_id);
  const margin = sim.config.prototype.world.arrival_epsilon_units;
  const spread = sim.config.prototype.world.respawn_spread_units;
  const min = Math.max(zone.start + margin, homeX - spread), max = Math.min(zone.end - margin, homeX + spread);
  npc.roam_target_x = min + random(sim.state) * (max - min);
  for (const building of sim.state.buildings) for (const order of building.queue) if (order.assigned_npc_id === npc.id) order.assigned_npc_id = null;
  for (const neutral of sim.state.npcs) if (neutral.persuasion?.actor_id === npc.id) neutral.persuasion = null;
  for (const actor of combatActors(sim.state)) actor.persuasion_target_ids = actor.persuasion_target_ids?.filter(id => id !== npc.id) || [];
  sim.state.attacks = sim.state.attacks.filter(a => a.owner_id !== npc.id);
  sim.emit('NpcDemobilized', { npc_id: npc.id, previous_faction_id: oldFaction });
}

/** Remise à zéro d’un K.-O. sans téléporter le corps : il reste à sa hauteur (balcon, promontoire, saut). */
function keepFooting(target, reset) {
  const kept = footing(target.combat);
  reset();
  Object.assign(target.combat, kept);
}

/** The simulation computes every hit; the renderer never chooses a victim. */
export function hit(sim, source, target, spec, attackId) {
  if (!enemies(source, target) || sim.state.debate_bounds && sim.state.eliminated_faction) return null;
  if (!verticalHit(sim.config, source, target, spec)) return null;
  const { state, config } = sim;
  // Au sol après une chute, puis pendant le relevé : intouchable.
  if (state.tick < (target.combat?.invulnerable_until_tick ?? -1)) return null;
  if (target.dash_active && state.tick <= target.dash_invulnerable_until_tick && !spec.ignore_dash) { sim.emit('DashEvadedHit', { candidate_id: target.id, attack_id: attackId }); return null; }
  if (target.role === 'CANDIDAT') dismountVehicle(target);
  // Le coup d’un hologramme compte comme le coup de Mélenchon qu’il imite.
  if (spec.mirror_kind) spec = { ...spec, kind: spec.mirror_kind };
  const protectedHit = armored(state, target) && !(spec.step === 3 && ['CANDIDATE', 'SCARF'].includes(spec.kind));
  // Super Européiste : renvoie les coups de corps à corps, et aussi les piques des PNJ (militants), qui ne frappent qu’à distance.
  const retaliate = target.role === 'CANDIDAT' && europeActive(state, target) && (!spec.ranged || source.role !== 'CANDIDAT') && !spec.retaliation;
  let revived = false, attackDamage = spec.damage || 0;
  const direction = spec.direction || Math.sign(combatDelta(state, source.x, target.x)) || source.facing;
  const result = { id: `hit:${state.next_hit_id++}`, tick: state.tick, attack_id: attackId,
    source_id: source.id, target_id: target.id, damage: 0, electoral_damage: 0, knockback: spec.knockback, direction, x: target.x, height: target.combat.height || 0, strong: !!spec.strong };
  if (target.role === 'CANDIDAT' && state.debate_bounds) {
    const damage = config.balance.first_round_debate.damage;
    const key = spec.kind === 'CHARGED' ? 'charged' : spec.kind === 'WAVE' ? 'wave' : spec.kind === 'HOLOGRAM' ? 'hologram' : spec.kind === 'CRS' ? 'crs' : spec.strong ? 'heavy' : spec.step === 2 ? 'light_2' : 'light_1';
    // Mode Débat : mêmes dégâts qu’en campagne ; premier tour et débats : barème du débat.
    const scale = spec.retaliation || state.campaign_hit_damage ? 1 : damage.light_1 / config.balance.candidate_combat.light_hit_hidden_damage * (state.campaign_damage_multiplier || 1);
    // Ippon de Riner : la prise réussie met K.-O. d'un coup.
    const dealt = spec.one_shot ? target.debate_hp : spec.exact_damage ? (spec.damage || 0) * scale : source.presentation_name === 'Journaliste' ? (source.journalist_damage ?? 1)
      : (state.campaign_hit_damage ? spec.damage || 0 : damage[key] * (state.campaign_damage_multiplier || 1)) * (source.debate_damage_multiplier ?? 1);
    result.damage = Math.min(target.debate_hp, dealt); attackDamage = dealt;
    result.score_damage = result.damage; result.debate_hp_before = target.debate_hp;
    target.debate_hp = Math.max(0, target.debate_hp - dealt); result.debate_hp_after = target.debate_hp;
    target.hits_received++; state.candidate_hit_count++;
    if (target.debate_hp === 0) { revived = tryBardellisation(sim, target); if (!revived) { keepFooting(target, () => clearCampaignUltimate(sim,target,true)); state.eliminated_faction = target.faction_id; } }
  } else if (target.role === 'CANDIDAT') {
    const before = controlledZones(state, config, target.faction_id).map(e => ({ subzone_id: e.subzone_id, support: { ...e.support }, controller: leadership(e.support, config).controller }));
    // Frapper un candidat mineur ne lui fait pas perdre de sympathisants : il faut les battre un par un.
    result.electoral_damage = target.minor ? 0 : electoralDamage(sim, target.faction_id, spec.electoral_damage || 0);
    result.electoral_changes = before.map(e => { const after = state.electorate.find(z => z.subzone_id === e.subzone_id);
      return { subzone_id: e.subzone_id, before: e.support, after: { ...after.support }, controller_before: e.controller, controller_after: after.controller }; });
    target.electoral_damage_received += result.electoral_damage;
    target.hits_received++;
    result.damage = Math.min(target.resistance, spec.one_shot ? target.resistance : spec.damage || 0);
    target.resistance = Math.max(0, target.resistance - result.damage); target.last_damage_tick = state.tick;
    if (target.resistance === 0 && !target.is_ko) revived = tryBardellisation(sim, target);
    if (target.resistance === 0 && !target.is_ko && !revived) {
      keepFooting(target, () => clearCampaignUltimate(sim, target, true));
      const koLoss = target.minor ? 0 : electoralDamage(sim, target.faction_id, config.balance.candidate_combat.ko_electoral_damage_percent_points);
      result.electoral_damage += koLoss; target.electoral_damage_received += koLoss;
      target.is_ko = true; target.axis = 0; target.campaign_active = false; target.interaction_active = false; target.purchase_hold = null;
      // Noté pour les déblocages, validés seulement en fin de partie.
      recordKnockout(state, source, target);
      target.ko_started_tick = state.tick; target.disappear_tick = state.tick + sim.secondsToTicks(config.balance.candidate_combat.ko_fall_seconds + config.balance.candidate_combat.ko_ground_seconds);
      const progress = Math.max(0, Math.min(1, state.campaign_progress_01));
      const combat = config.balance.candidate_combat;
      // Un candidat secondaire revient après un nombre fixe de jours de campagne, si sa permanence tient encore.
      const respawnSeconds = target.minor ? config.balance.minor_candidates.respawn_days * config.balance.time.real_seconds_per_game_day
        : combat.ko_respawn_min_seconds + (combat.ko_respawn_max_seconds - combat.ko_respawn_min_seconds) * Math.pow(progress, combat.ko_respawn_progress_exponent);
      target.respawn_tick = state.tick + sim.secondsToTicks(respawnSeconds);
      const dropped_cents = target.minor ? dropMinorMoney(sim, target) : dropCandidateMoney(sim, target);
      sim.emit('CandidateKO', { candidate_id: target.id, electoral_damage: koLoss, dropped_cents });
    }
  } else {
    // Avantage de départ de Le Pen : ses propres coups démobilisent plus vite les sympathisants et les militants.
    const lePen = source.role === 'CANDIDAT' && source.faction_id === 'le_pen' && ['SYMPATHISANT', 'MILITANT'].includes(target.role)
      ? config.balance.candidate_combat.le_pen_sympathisant_damage_multiplier : 1;
    const multiplier = localUnitDamageMultiplier(state, config, target) * lePen;
    result.damage = Math.min(target.hidden_durability, spec.damage * multiplier);
    target.hidden_durability = Math.max(0, target.hidden_durability - result.damage);
  }
  if (!protectedHit && spec.knockback > 0) target.combat.knockback_velocity = direction * Math.max(Math.abs(target.combat.knockback_velocity), spec.knockback);
  if (!protectedHit) target.combat.stun_ticks = Math.max(target.combat.stun_ticks, sim.secondsToTicks(spec.stun_seconds ?? config.balance.candidate_combat.hit_stun_seconds));
  const stop = spec.no_hitstop ? 0 : sim.secondsToTicks(spec.strong ? config.balance.candidate_combat.finisher_hitstop_seconds : config.balance.candidate_combat.light_hitstop_seconds);
  if (!protectedHit) target.combat.hitstop_ticks = Math.max(target.combat.hitstop_ticks, stop);
  // Chute au sol : coup final du combo ou coup chargé sur un candidat encore debout.
  if (!protectedHit && target.role === 'CANDIDAT' && !target.is_ko && !revived && !(state.debate_bounds && target.debate_hp <= 0)
    && (spec.kind === 'CHARGED' && !spec.partial || spec.step === 3 && ['CANDIDATE', 'SCARF'].includes(spec.kind) || ['WAVE', 'BARRIER', 'CHAINSAW'].includes(spec.kind))) knockDown(sim, target);
  // Encaisser un coup d’un candidat (ou de ses invocations) remplit aussi l’ultime.
  if (target.role === 'CANDIDAT' && result.damage > 0 && !target.is_ko && (source.role === 'CANDIDAT' || source.temporary)) hitTakenCharge(sim, target, !!spec.strong);
  source.combat.hitstop_ticks = Math.max(source.combat.hitstop_ticks, stop);
  source.combat.last_hit = result; target.combat.last_hit = result;
  source.combat.target_id = target.id;
  if (!protectedHit && spec.kind !== 'BURN' && !spec.no_interrupt) {
    target.combat.attack_id = null; target.combat.buffer_until_tick = -1;
    // Les coups légers (1 et 2 du combo) n’interrompent pas la charge ; le coup 3 et les coups forts, si.
    if (spec.strong || spec.step === 3) cancelCharge(target);
  }
  if (protectedHit) result.knockback = 0;
  if (target.role === 'CANDIDAT') { target.purchase_hold = null; target.style_hold = null; target.style_interaction_held = false; }
  if (revived) { target.combat = { ...combatState(), ...footing(target.combat), invulnerable_until_tick: target.combat.invulnerable_until_tick }; target.axis = 0; }
  pressHit(sim, target);
  if (target.role !== 'CANDIDAT' && target.hidden_durability <= 0 && !isPress(target)) {
    if (target.temporary) { target.expired = true; target.combat.attack_id = null; }
    else {
      // Sympathisant ou militant adverse mis K.-O. par le candidat lui-même (ou son ultime) : objectif du tutoriel.
      if (['SYMPATHISANT', 'MILITANT'].includes(target.role) && ownKnockout(source) && target.faction_id && target.faction_id !== source.faction_id)
        recordFeat(state, source.faction_id, 'supporters_ko');
      demobilizeUnit(sim, target);
    }
  }
  state.hit_results.push(result);
  if (state.debate_bounds) state.hit_count++;
  if (state.hit_results.length > config.balance.debug.combat_history_limit) state.hit_results.shift();
  sim.emit('HitResolved', result);
  if (retaliate && !target.is_ko && canBeHit(source)) {
    const s = config.balance.specials.europe;
    hit(sim, target, source, { kind: 'RETALIATION', retaliation: true, ultimate: true, ranged: true, exact_damage: true, damage: attackDamage, knockback: s.knockback, stun_seconds: s.stun_seconds }, `riposte:${result.id}`);
  }
  return result;
}

export const knockdownTicks = sim => {
  const k = sim.config.balance.candidate_combat;
  return sim.secondsToTicks(k.knockdown_fall_seconds + k.knockdown_ground_seconds + k.knockdown_rise_seconds);
};
function knockDown(sim, target) {
  const down = knockdownTicks(sim);
  target.combat.knockdown_tick = sim.state.tick;
  target.combat.stun_ticks = Math.max(target.combat.stun_ticks, down);
  target.combat.invulnerable_until_tick = sim.state.tick + down + sim.secondsToTicks(sim.config.balance.candidate_combat.wakeup_invulnerability_seconds);
  sim.emit('CandidateKnockedDown', { candidate_id: target.id });
}

/** Ennemi le plus proche à portée (à égalité de distance : le plus petit identifiant). Sans tableau ni tri : appelé très souvent. */
export function nearestEnemy(state, actor, range, predicate = null) {
  if (!canBeHit(actor)) return null;
  // La distance (un simple calcul) est testée avant tout le reste : la plupart des personnages sont loin
  // et sont écartés tout de suite. Les règles d'équipe ne sont vérifiées que pour les quelques proches.
  const x = actor.x, length = state.debate_bounds ? Infinity : state.world.length, far = range + 1e-6;
  let best = null, bestDistance = Infinity;
  const consider = target => {
    // Tri rapide par simple soustraction (la carte fait le tour : on regarde aussi « par l'autre côté »).
    const gap = Math.abs(target.x - x);
    if (gap > far && length - gap > far) return;
    const d = Math.abs(combatDelta(state, x, target.x));
    if (d > range || d > bestDistance || d === bestDistance && stableIdOrder(target, best) >= 0) return;
    if (!enemies(actor, target) || invisibleToEnemies(target, state.tick) || predicate && !predicate(target)) return;
    best = target; bestDistance = d;
  };
  for (const c of state.candidates) if (!c.eliminated && !c.campaign_debate_id) consider(c);
  visitNearbyNpcs(state, x, far, consider);
  for (const u of state.temporary_units) consider(u);
  return best;
}
