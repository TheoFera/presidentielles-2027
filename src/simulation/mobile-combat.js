import { airborne } from './combat-actions.js';
import { pressMoveFactor } from './press-rules.js';
import { attackInput, cancelCurrentAttack } from './combat.js';
import { chainsawActive, combatActors, enemies, europeActive, hit, interrupted } from './combat-state.js';
import { activeCampaignStyle } from './campaign-styles.js';
import { combatDelta, combatPosition } from './combat-geometry.js';
import { wallBlockedPosition } from './combat.js';

export function initializeMobileCombat(sim, c) {
  Object.assign(c, { dash_charges: sim.config.balance.dash.max_charges, dash_max_charges: sim.config.balance.dash.max_charges,
    dash_recharge_progress: 0, dash_recharge_disabled: false, dash_active: false, dash_direction: 1, dash_until_tick: 0, dash_invulnerable_until_tick: 0, dash_buffer_direction: 0, dash_buffer_until_tick: -1,
    special_threshold: sim.config.balance.special_charge.required_points, last_successful_hit_tick: 0, special_decay_started: false,
    special_decay_origin: 0, active_ultimate_id: null, bardella_guardian_armed: false });
}
export function actionAllowed(sim, c, allowCharge = false, ignorePurchase = false) {
  const attack = c && sim.state.attacks.find(a => a.id === c.combat.attack_id);
  const recovering = attack && attack.kind !== 'SPECIAL' && attack.elapsed_ticks >= attack.windup_ticks + attack.active_ticks;
  return !!c && !c.eliminated && !c.is_ko && c.campaign_active && !c.campaign_debate_id && !c.crisis_meeting_id
    && !sim.state.campaign_style_selection && !c.style_hold && !c.style_interaction_held && (ignorePurchase || !c.purchase_hold) && !c.interaction_locked
    && !(allowCharge ? c.combat.frozen || c.dash_active || c.combat.stun_ticks || c.combat.attack_id && !recovering : interrupted(c)) && Math.abs(c.combat.knockback_velocity) <= 0.02;
}
const clearDashBuffer = c => { c.dash_buffer_direction = 0; c.dash_buffer_until_tick = -1; };
export function requestDash(sim, c, direction, buffered = false) {
  const d = sim.config.balance.dash;
  if (!c || ![-1, 1].includes(direction) || sim.state.debate_bounds && !d.allowed_in_debate || c.eliminated || c.is_ko) return;
  // Pas de dash sur un véhicule : un double appui involontaire ne doit pas faire tomber.
  if (c.vehicle || chainsawActive(sim.state, c)) { clearDashBuffer(c); return; }
  // Plus de charge : un petit son « à vide » prévient le joueur.
  // Super Européiste : dash illimité pendant l’ultime.
  const free = europeActive(sim.state, c);
  if (c.dash_charges <= 0 && !free) { clearDashBuffer(c); if (!buffered) sim.emit('DashUnavailable', { candidate_id: c.id }); return; }
  const meeting = sim.state.buildings.find(b => b.id === c.interaction_chain_site_id && b.type === 'meeting' && b.meeting_faction_id === c.faction_id && b.meeting_until_tick > sim.state.tick);
  if (meeting && Math.abs(combatDelta(sim.state, c.x, meeting.x)) <= sim.config.balance.buildings.meeting.interaction_radius) { clearDashBuffer(c); return; }
  // Le dash passe avant un achat en cours ; demandé pendant un coup ou un étourdissement,
  // il est gardé en mémoire un court instant, comme les frappes.
  if (!actionAllowed(sim, c, true, true) || airborne(c)) {
    if (!buffered) { c.dash_buffer_direction = direction; c.dash_buffer_until_tick = sim.state.tick + sim.secondsToTicks(d.input_buffer_seconds); }
    return;
  }
  clearDashBuffer(c); c.purchase_hold = null;
  cancelCurrentAttack(sim, c);
  if (!free) c.dash_charges--;
  c.dash_active = true; c.dash_direction = direction; c.facing = direction;
  c.dash_delay_fraction = 0;
  c.dash_until_tick = sim.state.tick + sim.secondsToTicks(d.duration_seconds);
  c.dash_invulnerable_until_tick = sim.state.tick + sim.secondsToTicks(d.invulnerability_seconds);
  c.combat.buffer_until_tick = -1;
  sim.emit('DashStarted', { candidate_id: c.id, direction });
  if (!free) sim.emit('DashChargeConsumed', { candidate_id: c.id, charges: c.dash_charges });
}
/** Super Européiste : traverser un adversaire en dash le repousse et le blesse. */
function europeDashHits(sim, c, from) {
  const s = sim.config.balance.specials.europe, dir = c.dash_direction;
  const power = sim.state.powers.find(p => p.owner_id === c.id && p.kind === 'EUROPE'), ready = power ? (power.dash_hit_ticks ??= {}) : {};
  for (const target of combatActors(sim.state)) {
    if (!enemies(c, target) || sim.state.tick < (ready[target.id] ?? 0)) continue;
    if (combatDelta(sim.state, from, target.x) * dir >= 0 && combatDelta(sim.state, c.x, target.x) * dir < 0
      && (ready[target.id] = sim.state.tick + sim.secondsToTicks(s.dash_target_cooldown_seconds)))
      hit(sim, c, target, { kind: 'EUROPE_DASH', ultimate: true, exact_damage: true, damage: s.dash_damage, knockback: s.knockback,
        stun_seconds: s.stun_seconds, direction: -dir, no_hitstop: true }, `europe-dash:${sim.state.tick}:${target.id}`);
  }
}
export function changeCharge(sim, c, value) {
  const before = c.special_charge, threshold = sim.config.balance.special_charge.required_points;
  c.special_charge = Math.max(0, Math.min(threshold, value));
  if (before !== c.special_charge) sim.emit('UltimateChargeChanged', { candidate_id: c.id, charge: c.special_charge });
  if (before < threshold && c.special_charge >= threshold) sim.emit('UltimateReady', { candidate_id: c.id });
  if (before > 0 && c.special_charge === 0) sim.emit('UltimateChargeLost', { candidate_id: c.id });
  if (!c.special_charge) { c.special_decay_started = false; c.special_decay_origin = 0; }
}
export function successfulNormalHit(sim, c, target, attack) {
  const b = sim.config.balance.special_charge;
  // Victims may already be demobilized by hit(); allegiance was validated before damage.
  if (c.is_ko || c.eliminated || !activeCampaignStyle(sim.config, c) || c.bardella_form || c.bardella_guardian_armed
    || target.temporary && !b.enemy_summons_charge) return;
  c.last_successful_hit_tick = sim.state.tick; c.special_decay_started = false;
  changeCharge(sim, c, c.special_charge + (attack.strong ? b.points_per_finisher_hit : attack.step === 2 ? b.points_per_second_hit : b.points_per_light_hit));
  c.special_decay_origin = c.special_charge;
  sim.emit('SuccessfulCombatHit', { candidate_id: c.id, target_id: target.id, combo_step: attack.step });
}
/** Encaisser remplit aussi la jauge d’ultime : un candidat malmené peut renverser le combat. */
export function hitTakenCharge(sim, c, strong) {
  const b = sim.config.balance.special_charge;
  if (c.is_ko || c.eliminated || !activeCampaignStyle(sim.config, c) || c.bardella_form || c.bardella_guardian_armed) return;
  c.last_successful_hit_tick = sim.state.tick; c.special_decay_started = false;
  changeCharge(sim, c, c.special_charge + (strong ? b.points_per_strong_hit_taken : b.points_per_hit_taken));
  c.special_decay_origin = c.special_charge;
}
export function updateMobileCombat(sim) {
  const d = sim.config.balance.dash, b = sim.config.balance.special_charge, tick = sim.state.tick;
  for (const c of sim.state.candidates) {
    if (c.dash_buffer_until_tick >= tick && !c.dash_active) requestDash(sim, c, c.dash_buffer_direction, true);
    else if (c.dash_buffer_until_tick >= 0 && c.dash_buffer_until_tick < tick) clearDashBuffer(c);
    if (c.dash_active) {
      if (c.is_ko || c.eliminated || c.combat.stun_ticks || tick > c.dash_until_tick) {
        c.dash_active = false; c.dash_invulnerable_until_tick = 0; sim.emit('DashEnded', { candidate_id: c.id });
      } else {
        const from = c.x;
        const speed = pressMoveFactor(sim.state, sim.config, c);
        c.dash_delay_fraction = (c.dash_delay_fraction || 0) + 1 - speed;
        if (c.dash_delay_fraction >= 1) { c.dash_until_tick++; c.dash_delay_fraction--; }
        c.x = wallBlockedPosition(sim, c, combatPosition(sim.state, c.x + c.dash_direction * d.distance * speed / sim.secondsToTicks(d.duration_seconds)));
        c.moving = true;
        if (europeActive(sim.state, c)) europeDashHits(sim, c, from);
      }
    }
    if (!c.dash_recharge_disabled && c.dash_charges < c.dash_max_charges && ++c.dash_recharge_progress >= sim.secondsToTicks(d.recharge_seconds)) {
      c.dash_charges++; c.dash_recharge_progress = 0; sim.emit('DashChargeRecovered', { candidate_id: c.id, charges: c.dash_charges });
    }
    if (c.special_charge > 0) {
      const elapsed = tick - c.last_successful_hit_tick - sim.secondsToTicks(b.decay_delay_seconds);
      if (elapsed > 0) {
        if (!c.special_decay_started) { c.special_decay_started = true; c.special_decay_origin = c.special_charge; sim.emit('UltimateDecayStarted', { candidate_id: c.id }); }
        changeCharge(sim, c, c.special_decay_origin * Math.max(0, 1 - elapsed / sim.secondsToTicks(b.decay_duration_seconds)));
      }
    }
    if (c.active_ultimate_id && !c.bardella_guardian_armed && !c.ultimate_effect && !sim.state.powers.some(p => p.owner_id === c.id && p.expires_tick > tick)) c.active_ultimate_id = null;
  }
}
export function mobileCommand(sim, c, command, activate) {
  if (!c) return false;
  if (['PressAttack', 'ReleaseAttack', 'CancelAttack', 'Jump'].includes(command.type)) { attackInput(sim, c, command.type); return true; }
  if (command.type === 'Dash') { requestDash(sim, c, command.direction); return true; }
  if (command.type === 'ActivateUltimate') { activate(sim, c); return true; }
  if (!sim.config.prototype.debug.commands_enabled) return false;
  switch (command.type) {
    case 'DebugSetDashCharges': if (Number.isInteger(command.value)) { c.dash_charges = Math.max(0, Math.min(c.dash_max_charges, command.value)); c.dash_recharge_progress = 0; } break;
    case 'DebugRefillDashCharges': c.dash_charges = c.dash_max_charges; c.dash_recharge_progress = 0; break;
    case 'DebugDisableDashRecharge': c.dash_recharge_disabled = command.disabled !== false; break;
    case 'DebugFillSpecial': case 'DebugSetUltimateCharge': case 'DebugEmptyUltimateCharge':
      if (command.type === 'DebugSetUltimateCharge' && !Number.isFinite(command.value)) break;
      changeCharge(sim, c, command.type === 'DebugFillSpecial' ? c.special_threshold : command.type === 'DebugEmptyUltimateCharge' ? 0 : command.value);
      c.last_successful_hit_tick = sim.state.tick; c.special_decay_started = false; c.special_decay_origin = c.special_charge; break;
    case 'DebugForceUltimateDecay': c.last_successful_hit_tick = sim.state.tick - sim.secondsToTicks(sim.config.balance.special_charge.decay_delay_seconds); c.special_decay_started = false; break;
    case 'DebugArmBardella': if (activeCampaignStyle(sim.config, c)?.ultimate.kind === 'BARDELLA') { changeCharge(sim, c, c.special_threshold); activate(sim, c); } break;
    case 'DebugDisarmBardella': c.bardella_guardian_armed = false; c.active_ultimate_id = null; break;
    default: return false;
  }
  return true;
}
