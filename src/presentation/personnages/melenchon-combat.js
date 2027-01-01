import { additionalCombatAtlases } from './candidate-combat-atlases.js';
import { extraAtlasesFor, candidateExtraPose } from './candidate-extra-poses.js';
import { skinAnimationFor } from './skin-animation-atlases.js';
import { MelenchonMotionTracker, knockdownPose } from './melenchon-extra-poses.js';
import { combatDelta } from '../../simulation/combat-geometry.js';
import { enemies } from '../../simulation/combat-state.js';
import { minorCombatAtlases } from './minor-animation-sprites.js';
import { invisibleToEnemies } from '../../simulation/minor-ultimate-catalog.js';
import { characterFrameScale, drawCharacterAtlasFrame } from './character-scale.js';
import { minorGuardIdleFrame } from './minor-locomotion-sprites.js';
import { usesScarfWeapon, scarfCostumeActor } from './scarf-costume.js';

export const MELENCHON_SPRITE = 'character-melenchon-combat-v4';
// Source bounds and body pivots for independently drawn poses.
export const MELENCHON_FRAMES = [
 [49,7,213,301,159,306], [351,30,204,278,455,306],
 [658,10,221,297,770,305], [960,7,265,300,1065,305],
 [34,323,243,298,159,619], [340,322,278,299,456,619],
 [699,313,153,306,765,617], [964,321,270,300,1038,619],
 [29,675,233,256,150,929], [378,620,154,309,455,927],
 [647,633,266,297,742,928], [1013,625,155,305,1080,928],
 [41,1010,218,231,148,1239], [366,933,186,263,464,1194],
 [668,929,183,311,757,1238], [935,938,306,217,1058,1153],
];
// One anatomical scale for all poses: calibrate head size against the original,
// rather than stretching each bent silhouette to the standing character height.
export const MELENCHON_REFERENCE_HEIGHT = 340;
export const MELENCHON_HEIGHT_STRETCH = 1.1236;

export const combatAtlases = { melenchon: { sprite: MELENCHON_SPRITE, frames: MELENCHON_FRAMES, style: 'melenchon_universaliste' }, ...additionalCombatAtlases, ...minorCombatAtlases };
export const combatAtlasFor = entity => skinAnimationFor(entity)?.combat || combatAtlases[entity.faction_id];
export function usesCandidateCombat(entity, state) {
  const atlas = combatAtlases[entity.faction_id];
  return !!atlas && (entity.role === 'CANDIDAT' || entity.role === 'HOLOGRAMME' && entity.faction_id === 'melenchon') && !entity.bardella_form && !entity.presentation_name
    && (!entity.current_campaign_style || entity.current_campaign_style === atlas.style || !!skinAnimationFor(entity))
    && !(entity.ultimate_effect && !['SCARF', 'INVISIBLE', 'TOOLS', 'IPPON'].includes(entity.ultimate_effect.kind) && entity.ultimate_effect.expires_tick > state.tick);
}
export const usesMelenchonCombat = (entity,state) => entity.faction_id === 'melenchon' && usesCandidateCombat(entity,state);

// Visual memory only: does not block persuasion, change facing, or modify saved state.
const dangerousRoles = new Set(['CANDIDAT', 'MILITANT', 'SERVICE_D_ORDRE', 'HOLOGRAMME', 'CRS', 'ENCAPUCHONNE', 'ZEMMOUR']);
export class CombatPoseTracker {
  constructor() { this.actors = new Map(); }
  clear() { this.actors.clear(); }
  active(entity, state, config) {
    const previous = this.actors.get(entity.id);
    const entry = previous && previous.tick <= state.tick ? previous : { until: -1, tick: state.tick };
    const active = state.tick <= entry.until;
    const radius = config.balance.candidate_combat.ai_detection_range * (active ? 1.3 : 1);
    // La distance d'abord : la plupart des personnages sont loin (mêmes tests, sans effet de bord).
    // Tri rapide par simple soustraction, comme nearestEnemy : seuls les proches passent au calcul exact.
    const x = entity.x, length = state.debate_bounds ? Infinity : state.world.length, far = radius + 1e-6;
    const threatens = target => {
      const gap = Math.abs(target.x - x);
      return (gap <= far || length - gap <= far) && Math.abs(combatDelta(state, x, target.x)) <= radius
        && dangerousRoles.has(target.role) && enemies(entity, target) && !invisibleToEnemies(target, state.tick);
    };
    const threat = state.candidates.some(threatens) || state.npcs.some(threatens) || state.temporary_units.some(threatens);
    const attack = state.attacks.some(a => a.owner_id === entity.id);
    const recentHit = entity.combat?.last_hit?.tick === state.tick;
    // scripted_guard : une scène du boss met le personnage en garde avant que l'adversaire soit à portée.
    if (threat || attack || recentHit || entity.combat?.charge_active || entity.scripted_guard) entry.until = state.tick + Math.ceil(2 * config.balance.simulation_architecture.fixed_tick_hz);
    entry.tick = state.tick; this.actors.set(entity.id, entry);
    return state.tick <= entry.until;
  }
}

export function melenchonPose(entity, state, config, guard = false) {
  if (!usesCandidateCombat(entity, state) || entity.is_ko || entity.debate_hp <= 0
    || entity.combat?.stun_ticks > 0 || entity.dash_active || knockdownPose(entity, state, config)) return null;
  const c = entity.combat, hz = config.balance.simulation_architecture.fixed_tick_hz;
  const attack = state.attacks.find(a => a.id === c.attack_id);
  // Un hologramme imite le coup de Mélenchon : même pose que le coup copié.
  const kind = attack?.mirror_kind || attack?.kind;
  const inAir = c.jump_tick != null;
  const result = (frame, name, phase = null) => ({ frame, name, phase, direction: attack?.direction || entity.facing });
  if (attack) {
    if (!['CANDIDATE', 'CHARGED', 'HOLOGRAM', 'DIVE'].includes(kind)) return null;
    const phase = attack.elapsed_ticks < attack.windup_ticks ? 'windup'
      : attack.elapsed_ticks < attack.windup_ticks + attack.active_ticks ? 'active' : 'recovery';
    const earlyRecovery = attack.elapsed_ticks < attack.windup_ticks + attack.active_ticks + Math.ceil(attack.recovery_ticks * .35);
    if (inAir) return result(phase === 'recovery' && !earlyRecovery ? 14 : 15, 'jump_attack', phase);
    if (kind === 'CHARGED') return result(phase === 'windup' ? 9 : phase === 'active' || earlyRecovery ? 10 : 11, 'charged_kick', phase);
    if (kind === 'HOLOGRAM') {
      const second=Number(attack.id.split(':').at(-1))%2===0;
      return result(phase==='windup'?(second?4:2):phase==='active'||earlyRecovery?(second?5:3):0,second?'attack_2':'attack_1',phase);
    }
    const frames = attack.step === 3 ? [6,7] : attack.step === 2 ? [4,5] : [2,3];
    return result(phase === 'windup' ? frames[0] : phase === 'active' || earlyRecovery ? frames[1] : 0,
      attack.step === 3 ? 'attack_3_finisher' : `attack_${attack.step}`, phase);
  }
  if (c.charge_active) {
    const ready = state.tick - c.press_tick - (c.press_delay_ticks || 0) >= Math.ceil(config.balance.candidate_combat.charge_ready_seconds * hz - 1e-9);
    return result(ready ? 9 : 8, ready ? 'charge_ready' : 'charge_focus');
  }
  if (inAir) {
    const elapsed = state.tick - c.jump_tick;
    const duration = Math.ceil(config.balance.candidate_combat.jump_duration_seconds * hz - 1e-9);
    return result(elapsed <= 2 ? 12 : elapsed < duration / 2 ? 13 : 14, 'jump');
  }
  if (entity.purchase_hold || entity.style_hold || !entity.moving && !entity.axis && entity.persuasion_target_ids?.length) return null;
  if (guard) return result(Math.floor(state.tick / (hz * .35)) % 2, entity.moving ? 'combat_walk' : 'combat_idle');
  return null;
}

export function drawMelenchonCombat(renderer, entity, x, state) {
  const scarfWeapon = usesScarfWeapon(entity, state);
  if (scarfWeapon) entity = scarfCostumeActor(entity);
  if (!usesCandidateCombat(entity, state)) return false;
  if(entity.role==='HOLOGRAMME' && state.tick < (entity.ready_tick || 0)) return false;
  renderer.combatPoseTracker ??= new CombatPoseTracker();
  // Un hologramme se met en garde en même temps que Mélenchon.
  const owner = entity.role === 'HOLOGRAMME' && state.candidates.find(c => c.id === entity.owner_id);
  // Marche scriptée d’une scène du boss (entrée, sortie) : vraie marche jusqu’à l’arrêt, pas quelques pas de garde
  // au moment où l’adversaire arrive à portée (sauf si la scène demande une entrée en garde).
  const guard = renderer.combatPoseTracker.active(owner || entity, state, renderer.config) && !(entity.script_to && entity.moving && !entity.script_to.guard)
    // Figé par la minute de silence de Villepin : il écoute debout, sans garde.
    && !entity.combat?.frozen || scarfWeapon;
  let extra=null;
  if(extraAtlasesFor(entity)) {
    renderer.melenchonMotionTracker ??= new MelenchonMotionTracker();
    const landing=renderer.melenchonMotionTracker.landing(entity,state,renderer.config);
    const c=entity.combat;
    const walking=guard && entity.moving && !entity.is_ko && !entity.dash_active && !c.attack_id && !c.charge_active && c.jump_tick==null && !c.stun_ticks && Math.abs(c.knockback_velocity)<=.02;
    const frame=renderer.melenchonMotionTracker.walk(entity,state,renderer.config,walking);
    extra=candidateExtraPose(entity,state,renderer.config,guard,landing,frame);
  }
  const pose = extra || melenchonPose(entity, state, renderer.config, guard);
  if (!pose) return false;
  const idle = pose.name === 'combat_idle' && extraAtlasesFor(entity)?.guardIdle;
  const definition = idle || (extra ? extraAtlasesFor(entity)[extra.sheet] : combatAtlasFor(entity));
  const frame = idle ? minorGuardIdleFrame(state.tick, renderer.config.balance.simulation_architecture.fixed_tick_hz) : pose.frame;
  const atlas = renderer.assets.get(definition.sprite);
  if (!atlas) { void renderer.assets.load(definition.sprite); return false; }
  const { ctx, metrics: m } = renderer;
  // Même sol que la pose d’attente : décalage de la campagne, nul sur les plateaux peints du débat.
  const floor = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06);
  const feet = floor - (entity.combat.height || 0) * m.characterHeight;
  const breathing = pose.name === 'combat_idle' && !idle ? Math.sin(state.tick / 6) * m.characterHeight * .006 : 0;
  const step = !extra && pose.name === 'combat_walk' ? Math.sin(state.tick * .65) * m.characterHeight * .02 : 0;
  ctx.save(); ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = '#26313230'; ctx.beginPath(); ctx.ellipse(x, floor, m.characterHeight * .24, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.translate(x, feet + breathing + step); ctx.scale(pose.direction < 0 ? -1 : 1, 1);
  // Balancement rigide autour des appuis : garde vivante sans étirer la tête ni le costume.
  if (idle) ctx.rotate(Math.sin(state.tick / renderer.config.balance.simulation_architecture.fixed_tick_hz * Math.PI * 2 / .7) * .018);
  const scale = definition.uniformCharacter ? characterFrameScale(definition, frame, m.characterHeight)
    : m.characterHeight / (definition.referenceHeight || (extra ? 360 : MELENCHON_REFERENCE_HEIGHT)) * (definition.frameScales?.[frame] ?? 1) * MELENCHON_HEIGHT_STRETCH;
  if (scarfWeapon) {
    renderer.scarfHands ??= new Map();
    renderer.scarfHands.set(entity.id, { tick: state.tick, atlas: definition, frame, scale, x, y: feet + breathing + step, direction: pose.direction });
  }
  if(entity.role==='HOLOGRAMME') { ctx.globalAlpha=.48; ctx.shadowColor='#6edbff';ctx.shadowBlur=8; }
  drawCharacterAtlasFrame(ctx, atlas, definition, frame, scale);
  if (pose.name === 'charge_ready') {
    ctx.strokeStyle = '#a9e9f0'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, -m.characterHeight*.4, m.characterHeight*.28, -.7, .7); ctx.stroke();
  }
  ctx.restore();
  return true;
}

// Generic names for the shared candidate renderer; legacy exports remain compatible.
export const candidateCombatPose = melenchonPose;
export const drawCandidateCombat = drawMelenchonCombat;
