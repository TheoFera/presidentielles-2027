// « La minute de silence » de Villepin : le Général parle à son micro et reprend des forces.
import { GENERAL_ATLAS } from './minor-ultimate-art.js';

const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// Un peu plus grand que les autres candidats, comme son modèle.
const GENERAL_SIZE = 1.1;

export const speaking = (power, tick) => power?.kind === 'SILENCE' && tick < power.speech_end_tick;

/** Hauteur de l'étiquette du nom, en tailles de personnage : elle monte pour laisser voir le képi du Général. */
export const nameTagHeight = (state, fighter) =>
  state.powers?.some(power => power.owner_id === fighter.id && speaking(power, state.tick)) ? 1.24 : 1.08;

/** Pose du discours : il lit sa feuille, parle, lève le bras, reparle, puis la main sur le cœur. */
export function generalPose(progress) {
  return progress < .17 ? 0 : progress < .42 ? 1 : progress < .62 ? 2 : progress < .78 ? 1 : 3;
}

/** Lueur dorée qui s'installe dans son dos et quelques éclats qui montent : on comprend qu'il se remet, sans texte. */
function drawRecovery(ctx, x, feet, h, progress, time) {
  const strength = Math.min(1, progress * 4, (1 - progress) * 6), still = reducedMotion();
  const pulse = still ? 1 : .9 + .1 * Math.sin(time * 5), radius = h * .72 * pulse, y = feet - h * .55;
  const glow = ctx.createRadialGradient(x, y, h * .08, x, y, radius);
  glow.addColorStop(0, '#ffe9a6cc'); glow.addColorStop(.55, '#ffd76a55'); glow.addColorStop(1, '#ffd76a00');
  ctx.save(); ctx.globalAlpha *= strength; ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
  if (!still) for (let i = 0; i < 7; i++) {
    const rise = (time * .55 + i * .37) % 1, side = Math.sin(i * 2.4) * h * .42, size = h * (.016 + (i % 3) * .005);
    ctx.globalAlpha = strength * Math.sin(Math.PI * rise) * .9; ctx.fillStyle = '#fff0b8';
    ctx.beginPath(); ctx.arc(x + side + Math.sin(time * 2 + i) * h * .02, feet - h * (.05 + rise * 1.05), size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export function drawGeneral(renderer, entity, x, state, power) {
  const atlas = GENERAL_ATLAS, image = renderer.assets.get(atlas.sprite);
  if (!image) { void renderer.assets.load(atlas.sprite); return false; }
  const { ctx, metrics: m } = renderer, h = m.characterHeight * GENERAL_SIZE, k = h / atlas.standingHeight;
  const ground = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06), feet = ground - (entity.combat?.height || 0) * m.characterHeight;
  const progress = (state.tick - power.started_tick) / Math.max(1, power.speech_end_tick - power.started_tick);
  const index = generalPose(progress), [sx, sy, sw, sh] = atlas.frames[index], [mx, my, mw, mh] = atlas.mic;
  drawRecovery(ctx, x, feet, h, progress, state.tick / renderer.config.balance.simulation_architecture.fixed_tick_hz);
  ctx.save(); ctx.fillStyle = '#26313230'; ctx.beginPath(); ctx.ellipse(x, ground, h * .28, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.translate(x, feet); ctx.scale(power.direction < 0 ? -1 : 1, 1);
  ctx.drawImage(image, sx, sy, sw, sh, (sx - atlas.head[index] - atlas.center) * k, (sy - atlas.feet) * k, sw * k, sh * k);
  ctx.drawImage(image, mx, my, mw, mh, (mx + 10 - atlas.center) * k, (my + 4 - atlas.feet) * k, mw * k, mh * k);
  ctx.restore();
  return true;
}
