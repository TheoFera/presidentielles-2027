// La baffe de Brigitte (phase 3) : le bras part loin derrière, balaie en arc, et la tête du joueur qui part avec la main.
// La simulation (updateBrigitte dans boss-macron.js) décide de tout ; ici on ne fait que dessiner.

import { characterFrameScale } from '../personnages/character-scale.js';
import { minorCombatAtlases } from '../personnages/minor-animation-sprites.js';

const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// Planche mesurée (x, y, largeur, hauteur, appui x, appui y).
const FRAMES = [[32,54,298,369,218.0,420.0], [428,40,230,383,541.3,420.7], [746,49,316,373,867.3,420.0], [1136,52,262,371,1267.3,420.7], [39,534,284,371,160.0,902.7], [398,534,290,371,568.0,902.7], [763,554,284,351,916.7,902.7], [1116,536,302,369,1247.3,902.7]];
const POSE = { armed: 0, swing: 1, hit: 2, end: 3, backHit: 4, backEnd: 5, coiled: 6, missed: 7 };
// Tête de 140 px ici, contre 112 sur sa planche de combat : même taille à l’écran que dans ses autres poses.
// On part donc de l’échelle exacte de sa garde, celle de characterFrameScale.
export const slapScale = height => characterFrameScale(minorCombatAtlases.brigitte, 0, height) * 0.795;

/** Pose de la baffe en cours, ou null. Quand elle les enchaîne, la seconde baffe est un revers. */
export function slapPose(state, brigitte, config) {
  const slap = state.boss.slap, attack = slap && state.attacks.find(a => a.id === slap.attack_id && brigitte.combat.attack_id === a.id);
  if (!attack || brigitte.is_ko || brigitte.combat.stun_ticks > 0) return null;
  const hz = config.balance.simulation_architecture.fixed_tick_hz, age = attack.elapsed_ticks, windup = attack.windup_ticks, active = attack.active_ticks;
  const back = slap.backhand, missed = !attack.hit_ids.length;
  if (age < windup) return back ? POSE.end : age < windup * 0.45 ? POSE.armed : POSE.coiled;
  const strike = age - windup;
  if (strike < active) return strike < active * 0.35 && missed ? (back ? POSE.hit : POSE.swing) : back ? POSE.backHit : POSE.hit;
  if (missed && strike > active + hz * 0.1) return POSE.missed;
  return strike < active + hz * 0.08 && !missed ? (back ? POSE.backHit : POSE.hit) : back ? POSE.backEnd : POSE.end;
}

/** Brigitte pendant sa baffe ; renvoie false si la pose habituelle convient. */
export function drawSlapper(renderer, state, brigitte, x, feetY) {
  const index = slapPose(state, brigitte, renderer.config);
  if (index == null) return false;
  const image = renderer.assets.get('boss-brigitte-baffe');
  if (!image) { void renderer.assets.load('boss-brigitte-baffe'); return false; }
  const { ctx, metrics: m } = renderer, [sx, sy, w, h, ax, ay] = FRAMES[index], k = slapScale(m.characterHeight), facing = brigitte.facing < 0 ? -1 : 1;
  ctx.save(); ctx.translate(x, feetY); ctx.scale(facing, 1);
  // Une fois la joue touchée, la traînée s’efface : elle ne doit pas rester figée à côté de la pose.
  const hz = renderer.config.balance.simulation_architecture.fixed_tick_hz, landed = state.boss.slap.hit ? (state.tick - state.boss.slap_mark.tick) / hz : 0;
  if ((index === POSE.swing || index === POSE.hit || index === POSE.backHit) && landed < 0.15) { ctx.globalAlpha = 1 - landed / 0.15; drawSweep(ctx, m.characterHeight); ctx.globalAlpha = 1; }
  ctx.drawImage(image, sx, sy, w, h, (sx - ax) * k, (sy - ay) * k, w * k, h * k);
  ctx.restore();
  return true;
}
/** Traînée du bras : un croissant à hauteur de joue, du dos de Brigitte vers l’avant. */
function drawSweep(ctx, h) {
  ctx.save(); ctx.translate(0, -h * 0.78); ctx.scale(1, 0.4);
  const light = ctx.createLinearGradient(-h * 0.6, 0, h * 0.6, 0);
  light.addColorStop(0, 'rgba(255, 244, 214, 0)'); light.addColorStop(1, 'rgba(255, 250, 232, 1)');
  ctx.fillStyle = light; ctx.beginPath(); ctx.arc(0, 0, h * 0.62, Math.PI, 0, true); ctx.arc(0, -h * 0.24, h * 0.56, 0, Math.PI, false); ctx.closePath(); ctx.fill();
  ctx.restore();
}

/** Joueur tout juste giflé : sa tête et son buste partent avec la main (angle en radians), ou 0. */
export function slappedLean(state, entity, hz) {
  const mark = state.boss.slap_mark;
  if (!mark || entity.id !== state.local_candidate_id || entity.is_ko || reducedMotion()) return 0;
  const since = (state.tick - mark.tick) / hz;
  return since < 0.35 ? mark.direction * 0.24 * (1 - since / 0.35) : 0;
}
