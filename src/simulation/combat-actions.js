import { combatPosition } from './combat-geometry.js';
import { barrierBlockedPosition } from './minor-ultimates.js';
import { pressMoveFactor, pressAttackFactor } from './press-rules.js';

// All durations and heights belong to the authoritative simulation, never the browser.
export const actionState = () => ({ press_tick: null, charge_active: false, press_airborne: false, jump_tick: null, height: 0, dive_tick: null });
export function cancelCharge(actor) {
  Object.assign(actor.combat, { press_tick: null, press_delay_ticks: 0, charge_active: false, press_airborne: false });
}
export const airborne = actor => actor.combat?.jump_tick != null;
export const charging = actor => !!actor.combat?.charge_active;
export const diving = actor => actor.combat?.dive_tick != null;
export function armored(state, actor) {
  if (charging(actor)) return true;
  const attack = state.attacks.find(a => a.id === actor.combat.attack_id);
  return attack?.kind === 'CHARGED' && attack.elapsed_ticks < attack.windup_ticks + attack.active_ticks;
}
/** Champs de position verticale : un K.-O. ou une relève ne doivent pas ramener le corps au niveau 0. */
const FOOTING_KEYS = ['height', 'jump_tick', 'jump_base', 'jump_delay_ticks', 'dive_tick', 'drop_through_id'];
export const footing = combat => Object.fromEntries(FOOTING_KEYS.filter(k => combat[k] !== undefined).map(k => [k, combat[k]]));
/** Pupitre ou scène la plus haute sous x, sans dépasser height (null au-dessus du vide). */
export function surfaceBelow(state, x, height) {
  let best = null;
  for (const p of state.platforms || []) if (onPlatform(p, x) && p.height <= height + 1e-6 && (!best || p.height > best.height)) best = p;
  return best;
}
/** Arène : une invocation (CRS, encapuchonnés, Zemmour) apparaît au niveau de son candidat,
 * puis suit la même physique que lui (elle tombe si elle sort du balcon). */
export function placeSummon(sim, unit, owner) {
  if (!sim.state.platforms?.length) return;
  unit.combat.height = owner.combat.height || 0;
  const support = platformUnder(sim.state, unit.x, unit.combat.height);
  if (support) unit.platform_id = support.id;
  else startPlatformFall(sim, unit);
}
/** Arène : hauteur de la surface où se pose ce qui part de height au-dessus de x (0 par défaut, hors arène). */
export function landingHeight(state, x, height) {
  if (!state.platforms?.length) return 0;
  return surfaceBelow(state, x, height)?.height ?? Math.min(0, height);
}
/** K.-O. : on reste couché là où l’on est tombé (pupitre du débat, promontoire), pas sur la ligne de marche.
 * Mis K.-O. en l’air (campagne), on retombe au sol. */
function knockoutHeight(actor) {
  return airborne(actor) || diving(actor) ? 0 : actor.combat.height || 0;
}
/** Arène : le corps K.-O. suit la même chute que les vivants, jusqu’au pupitre en dessous, ou dans le vide. */
function updateKnockedOutOnPlatforms(sim, actor) {
  const c = actor.combat, wasDiving = diving(actor);
  Object.assign(c, actionState(), { height: c.height, jump_tick: c.jump_tick, jump_base: c.jump_base, drop_through_id: c.drop_through_id });
  // Le plongeon s’arrête : le corps retombe depuis là où il était.
  if (wasDiving) startPlatformFall(sim, actor, c.drop_through_id ?? null);
  // Le K.-O. efface platform_id : retrouver le pupitre sous le corps, sinon il chute.
  else if (!airborne(actor)) actor.platform_id = platformUnder(sim.state, actor.x, c.height)?.id ?? null;
  updatePlatformHeight(sim, actor);
}
export function updateActions(sim, actor) {
  const c = actor.combat, b = sim.config.balance.candidate_combat;
  if (actor.is_ko && sim.state.platforms?.length && !actor.eliminated && !actor.campaign_debate_id) { updateKnockedOutOnPlatforms(sim, actor); return; }
  if (actor.is_ko || actor.eliminated || actor.campaign_debate_id) { Object.assign(c, actionState(), { height: actor.is_ko ? knockoutHeight(actor) : 0 }); return; }
  if (c.press_tick != null) c.press_delay_ticks = (c.press_delay_ticks || 0) + 1 - pressAttackFactor(sim.state, sim.config, actor);
  if (c.press_tick != null && !c.press_airborne && !airborne(actor) && !c.attack_id && !c.stun_ticks && Math.abs(c.knockback_velocity) <= 0.02 && !actor.dash_active
    && sim.state.tick - c.press_tick - (c.press_delay_ticks || 0) >= sim.secondsToTicks(b.charge_activation_seconds)) {
    c.charge_active = true; actor.purchase_hold = null; actor.style_hold = null; actor.style_interaction_held = false;
  }
  if (diving(actor)) { updateDive(sim, actor); return; }
  if (sim.state.platforms?.length) { updatePlatformHeight(sim, actor); return; }
  if (airborne(actor)) {
    const previousHeight = c.height;
    c.jump_delay_ticks = (c.jump_delay_ticks || 0) + 1 - pressMoveFactor(sim.state, sim.config, actor);
    const t = (sim.state.tick - c.jump_tick - c.jump_delay_ticks) / sim.secondsToTicks(b.jump_duration_seconds);
    c.height = (c.jump_base || 0) + b.jump_height_ratio * 4 * t * (1 - t);
    if (t >= 0.5 && podiumLanding(sim, actor, previousHeight, c.height)) return;
    // Parti de l'estrade, on continue de descendre sous la hauteur de départ jusqu'au sol.
    if (t >= 0.5 && c.height <= 0) { c.jump_tick = null; c.height = 0; c.jump_base = 0; }
  }
}
/** Campagne : en quittant le promontoire à pied, on tombe jusqu’au sol.
 * La chute reprend la descente du saut, à partir de la hauteur du promontoire. */
export function startPodiumFall(sim, actor) {
  const c = actor.combat, b = sim.config.balance.candidate_combat;
  c.jump_tick = sim.state.tick - Math.round(sim.secondsToTicks(b.jump_duration_seconds) / 2);
  c.jump_delay_ticks = 0;
  c.jump_base = c.height - b.jump_height_ratio;
}
/** Campagne : on se pose sur le promontoire d’un meeting actif en redescendant. */
function podiumLanding(sim, actor, previousHeight, height) {
  if (actor.role !== 'CANDIDAT' || !sim.state.buildings?.length) return false;
  const meeting = sim.config.balance.buildings.meeting, length = sim.state.world.length;
  const platform = sim.state.buildings.find(site => site.type === 'meeting' && site.state === 'ACTIVE'
    && Math.abs(((actor.x - site.x + length / 2 + length) % length) - length / 2) <= meeting.podium_half_width
    && previousHeight >= meeting.podium_height && height <= meeting.podium_height);
  if (!platform) return false;
  Object.assign(actor.combat, { jump_tick: null, dive_tick: null, height: meeting.podium_height });
  actor.podium_site_id = platform.id;
  return true;
}
/** Coup plongeant : Frapper en l’air. Descente en diagonale vers l’avant, sans contrôle,
 * jusqu’au sol, à un pupitre (débat) ou à un promontoire (campagne). */
export function startDive(sim, actor) {
  actor.combat.dive_tick = sim.state.tick;
}
function updateDive(sim, actor) {
  const c = actor.combat, b = sim.config.balance.candidate_combat, state = sim.state, hz = sim.config.balance.simulation_architecture.fixed_tick_hz;
  const previousHeight = c.height;
  const speed = pressMoveFactor(state, sim.config, actor);
  const nextHeight = c.height - b.dive_vertical_speed * speed / hz;
  c.height = state.fall_death_height != null ? nextHeight : Math.max(0, nextHeight);
  // Figé par la minute de silence en plein plongeon : il retombe droit, sans avancer.
  const x = c.frozen ? actor.x : actor.x + actor.facing * b.dive_horizontal_speed * speed / hz;
  actor.x = barrierBlockedPosition(sim, actor, combatPosition(state, x));
  let landed = false;
  if (state.platforms?.length) {
    const landing = state.platforms.filter(p => p.id !== c.drop_through_id && onPlatform(p, actor.x)
      && previousHeight >= p.height && c.height <= p.height).sort((a, b) => b.height - a.height)[0];
    if (landing) { c.height = landing.height; actor.platform_id = landing.id; landed = true; }
  } else landed = podiumLanding(sim, actor, previousHeight, c.height);
  if (!landed && (state.fall_death_height != null || c.height > 0)) return;
  Object.assign(c, { jump_tick: null, dive_tick: null, drop_through_id: null });
  if (!state.platforms?.length && !actor.podium_site_id) c.height = 0;
  // À l’atterrissage, le coup s’arrête et laisse place au temps de récupération.
  const attack = state.attacks.find(a => a.id === c.attack_id && a.kind === 'DIVE');
  if (attack) attack.active_ticks = Math.max(0, attack.elapsed_ticks - attack.windup_ticks);
}
/** Mode Débat : pupitres traversables par le bas, où l’on reste debout.
 * Le saut suit une parabole qui part de la hauteur courante et continue sous
 * son point de départ jusqu’à retrouver un pupitre ou le sol. */
export const platformJump = state => state.platform_jump;
/** Les pieds dépassent du centre du personnage : on tient sur un pupitre tant qu’un pied le touche. */
export const PLATFORM_FOOTING = 0.3;
export const onPlatform = (p, x) => Math.abs(x - p.x) <= p.half_width + PLATFORM_FOOTING;
const platformJumpHeight = (sim, c) => {
  const t = (sim.state.tick - c.jump_tick) / sim.secondsToTicks(platformJump(sim.state).duration_seconds);
  const height = c.jump_base + platformJump(sim.state).height * 4 * t * (1 - t);
  return sim.state.fall_death_height != null ? height : Math.max(0, height);
};
export const platformUnder = (state, x, height, ignoreId = null) => state.platforms.find(p => p.id !== ignoreId
  && onPlatform(p, x) && Math.abs(p.height - height) < 1e-6) || null;
/** Faire tomber depuis le haut de la parabole : marche dans le vide, ↓ ou coup reçu. */
export function startPlatformFall(sim, actor, ignoreId = null) {
  const c = actor.combat;
  c.jump_tick = sim.state.tick - Math.round(sim.secondsToTicks(platformJump(sim.state).duration_seconds) / 2);
  c.jump_base = c.height - platformJump(sim.state).height;
  c.drop_through_id = ignoreId; actor.platform_id = null;
}
function updatePlatformHeight(sim, actor) {
  const c = actor.combat;
  if (!airborne(actor)) {
    // Debout sur un pupitre : quitter son bord déclenche la chute.
    if ((actor.platform_id || sim.state.fall_death_height != null) && !platformUnder(sim.state, actor.x, c.height)) startPlatformFall(sim, actor);
    else { if (!actor.platform_id) c.height = 0; return; }
  }
  const previousHeight = c.height;
  c.height = platformJumpHeight(sim, c);
  if (c.height >= previousHeight) return;
  const landing = sim.state.platforms.filter(p => p.id !== c.drop_through_id && onPlatform(p, actor.x)
    && previousHeight >= p.height && c.height <= p.height).sort((a, b) => b.height - a.height)[0];
  if (landing) { c.jump_tick = null; c.height = landing.height; c.drop_through_id = null; actor.platform_id = landing.id; return; }
  if (sim.state.fall_death_height == null && c.height <= 0) { c.jump_tick = null; c.height = 0; c.drop_through_id = null; actor.platform_id = null; }
}
export function verticalHit(config, source, target, spec) {
  if (spec.kind === 'BURN' || spec.retaliation) return true;
  // La copie d’un hologramme frappe à la même hauteur que le coup de Mélenchon qu’elle imite.
  const kind = spec.mirror_kind || spec.kind;
  const height = actor => actor.role === 'CANDIDAT' ? 1 : config.prototype.presentation.npc_height_multiplier ?? 0.8;
  const bottom = target.combat?.height || 0, top = bottom + height(target);
  let low, high;
  if (Number.isFinite(spec.area_height)) { low = Math.max(0, spec.area_height - spec.area_radius); high = spec.area_height + spec.area_radius; }
  // Arène : la vague et les bulles partent du niveau où se tient leur lanceur (balcon, scène), pas du niveau 0.
  else if (kind === 'WAVE') { low = spec.surface_height || 0; high = low + 1.65; }
  else if (kind === 'BUBBLE') { low = (spec.surface_height || 0) + config.balance.specials.zemmour.bubble_bottom; high = low + config.balance.specials.zemmour.bubble_height; }
  else if (kind === 'VERBAL') { low = 0.65; high = 0.9; }
  // La tronçonneuse tranche au ras du sol, à hauteur de taille : un saut passe par-dessus.
  else if (kind === 'CHAINSAW') { low = source.combat?.height || 0; high = low + config.balance.specials.chainsaw.height; }
  else if (kind === 'SURGE') { low = source.combat?.height || 0; high = low + 1; }
  // Le plongeon frappe sous les pieds et à leur niveau : jamais un adversaire resté plus haut (pupitre non atteint).
  else if (kind === 'DIVE') { low = Math.max(0, (source.combat?.height || 0) - 0.4); high = (source.combat?.height || 0) + 0.15; }
  else { low = (source.combat?.height || 0) + height(source) * 0.3; high = low + height(source) * 0.65; }
  return bottom <= high && top >= low;
}
