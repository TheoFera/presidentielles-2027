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

/**
 * Halo de soin : une colonne de lumière verte naît à ses pieds, des anneaux et de petites croix montent.
 * Le code habituel des jeux pour « il regagne de la vie », sans texte. `front` : la moitié qui passe devant lui.
 */
function drawRecovery(ctx, x, feet, h, progress, time, front) {
  const strength = Math.min(1, progress * 5, (1 - progress) * 7), still = reducedMotion(), half = h * .38, top = h * 1.2;
  if (strength <= 0) return;
  ctx.save(); ctx.lineCap = 'round';
  if (!front) {
    const column = ctx.createLinearGradient(0, feet, 0, feet - top);
    column.addColorStop(0, '#4dff8ac0'); column.addColorStop(.45, '#4dff8a60'); column.addColorStop(1, '#4dff8a00');
    ctx.globalAlpha *= strength; ctx.fillStyle = column;
    // Bords adoucis : trois colonnes emboîtées, sans rectangle visible.
    for (const size of [1, .8, .6]) {
      const w = half * size; ctx.globalAlpha = strength * .42;
      ctx.beginPath(); ctx.ellipse(x, feet, w, h * .07 * size, 0, 0, Math.PI); ctx.lineTo(x - w * .82, feet - top); ctx.lineTo(x + w * .82, feet - top); ctx.closePath(); ctx.fill();
    }
  }
  // Anneaux qui s'élèvent : l'arrière est dessiné avant lui, l'avant par-dessus.
  for (let i = 0; i < 3; i++) {
    const rise = still ? (i + .5) / 3 : (time * .8 + i / 3) % 1, fade = Math.sin(Math.PI * rise);
    ctx.globalAlpha = strength * fade * (front ? .85 : .6); ctx.strokeStyle = '#8dffb4'; ctx.lineWidth = Math.max(1.5, h * .022);
    ctx.beginPath(); ctx.ellipse(x, feet - rise * h * 1.02, half * (1 - rise * .15), h * .075, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); ctx.stroke();
  }
  if (front) for (let i = 0; i < 5; i++) {
    const rise = still ? (i + .5) / 5 : (time * .6 + i * .37) % 1, side = [-.42, .4, -.3, .47, -.5][i] * h, size = h * (.03 + (i % 3) * .008);
    const cx = x + side, cy = feet - h * (.1 + rise * 1.05);
    ctx.globalAlpha = strength * Math.min(1, Math.sin(Math.PI * rise) * 1.6);
    for (const [color, width] of [['#0e6b35', size * 1.15], ['#7dffa6', size * .7]]) {
      ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(cx - size, cy); ctx.lineTo(cx + size, cy); ctx.moveTo(cx, cy - size); ctx.lineTo(cx, cy + size); ctx.stroke();
    }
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
  const time = state.tick / renderer.config.balance.simulation_architecture.fixed_tick_hz;
  drawRecovery(ctx, x, feet, h, progress, time, false);
  ctx.save(); ctx.fillStyle = '#26313230'; ctx.beginPath(); ctx.ellipse(x, ground, h * .28, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.translate(x, feet); ctx.scale(power.direction < 0 ? -1 : 1, 1);
  ctx.drawImage(image, sx, sy, sw, sh, (sx - atlas.head[index] - atlas.center) * k, (sy - atlas.feet) * k, sw * k, sh * k);
  ctx.drawImage(image, mx, my, mw, mh, (mx + 10 - atlas.center) * k, (my + 4 - atlas.feet) * k, mw * k, mh * k);
  ctx.restore();
  drawRecovery(ctx, x, feet, h, progress, time, true);
  return true;
}
