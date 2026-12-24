import { prepareAtlasFrames } from '../personnages/minor-sprite-images.js';
import { LIZARD_ATLAS } from './minor-ultimate-art.js';

/**
 * Flûte cosmique de Durif : l'adversaire touché est dessiné en lézard tant que dure l'effet.
 * Le lézard garde la position, la direction et les sauts de la simulation ; il ne frappe pas.
 */
export const lizardActive = (entity, tick) => (entity.combat?.lizard_until_tick ?? -1) > tick;

export function drawLizard(renderer, entity, x, state) {
  if (!lizardActive(entity, state.tick) || entity.is_ko) return false;
  const { ctx, metrics: m } = renderer;
  const hz = renderer.config.balance.simulation_architecture.fixed_tick_hz;
  const ground = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06) - (entity.combat?.height || 0) * m.characterHeight;
  const length = m.characterHeight * .78, direction = entity.facing < 0 ? -1 : 1;
  // Petit nuage d'apparition, puis un « pouf » quand il redevient humain.
  const left = (entity.combat.lizard_until_tick - state.tick) / hz;
  const image = LIZARD_ATLAS.frames ? renderer.assets.get(LIZARD_ATLAS.sprite) : null;
  if (LIZARD_ATLAS.frames && !image) void renderer.assets.load(LIZARD_ATLAS.sprite);
  const index = entity.combat.stun_ticks ? 3 : entity.moving ? 1 + Math.floor(state.tick / (hz * .16)) % 2 : 0;
  ctx.save();
  ctx.fillStyle = '#26313230'; ctx.beginPath(); ctx.ellipse(x, ground, length * .45, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.translate(x, ground); ctx.scale(direction, 1);
  if (left < .25) ctx.globalAlpha = Math.max(.2, left / .25);
  if (image) {
    const frame = prepareAtlasFrames(image, LIZARD_ATLAS)[index];
    const [sx, sy, sw, sh, px, py] = LIZARD_ATLAS.frames[index];
    const k = length / LIZARD_ATLAS.referenceWidth;
    ctx.drawImage(frame, (sx - px) * k, (sy - py) * k, sw * k, sh * k);
  } else drawLizardShape(ctx, length, index, state.tick / hz);
  ctx.restore();
  return true;
}

/** Dessin de secours tant que la planche n'est pas chargée. */
function drawLizardShape(ctx, length, index, time) {
  const h = length * .22, wiggle = index ? Math.sin(time * 18) * .08 : 0;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.strokeStyle = '#23201e'; ctx.lineWidth = 2.5;
  ctx.fillStyle = '#5cbf3d';
  ctx.beginPath();
  ctx.moveTo(-length * .5, -h * .35);
  ctx.quadraticCurveTo(-length * .2, -h * (1.1 + wiggle), length * .18, -h * .9);
  ctx.quadraticCurveTo(length * .5, -h * 1.05, length * .5, -h * .55);
  ctx.quadraticCurveTo(length * .45, -h * .2, length * .15, -h * .25);
  ctx.quadraticCurveTo(-length * .2, -h * .1, -length * .5, -h * .35);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  for (const [lx, phase] of [[-.12, 0], [.18, Math.PI]]) {
    ctx.beginPath(); ctx.moveTo(length * lx, -h * .3);
    ctx.lineTo(length * (lx + .05 * Math.sin(time * 18 + phase) * (index ? 1 : 0)), 0); ctx.stroke();
  }
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(length * .38, -h * .85, h * .18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#23201e'; ctx.beginPath(); ctx.arc(length * .41, -h * .85, h * .08, 0, Math.PI * 2); ctx.fill();
}
