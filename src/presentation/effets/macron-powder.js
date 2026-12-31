// « Poudre de perlimpinpin » de Macron : le nuage doré qui avance, puis la tête qui tourne de ceux qui l'ont respiré.
import { isConfused } from '../../simulation/minor-ultimate-catalog.js';
import { prepareAtlasFrames } from '../personnages/minor-sprite-images.js';
import { minorUltimateAtlases } from './minor-ultimate-art.js';

const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function frameOf(renderer, index) {
  const atlas = minorUltimateAtlases.powderEffects, image = renderer.assets.get(atlas.sprite);
  if (!image) { void renderer.assets.load(atlas.sprite); return null; }
  return prepareAtlasFrames(image, atlas)[index];
}

/** Le nuage grossit en avançant et s'efface en fin de course ; deux bouffées plus petites le suivent. */
export function drawPowder(renderer, p, state, ground, balance) {
  if (!p.launched) return;
  const { ctx, metrics: m } = renderer, h = m.characterHeight;
  const owner = state.candidates.find(c => c.id === p.owner_id), mouth = owner ? renderer.screenX(owner.x) + p.direction * h * .3 : -Infinity * p.direction;
  const progress = Math.min(1, p.travelled / balance.range), x = renderer.screenX(p.x), y = ground - (p.height ?? balance.height) * h;
  const time = state.tick / renderer.config.balance.simulation_architecture.fixed_tick_hz;
  ctx.save();
  for (let i = 2; i >= 0; i--) {
    const puffX = x - p.direction * i * h * (.3 + progress * .12);
    // La traîne ne repasse pas sur Macron.
    if ((puffX - mouth) * p.direction < 0) continue;
    const frame = frameOf(renderer, Math.max(0, Math.min(2, Math.floor(progress * 3 + .6)) - i));
    if (!frame) break;
    const width = h * (.42 + progress * .5) * (1 - i * .22), height = width * frame.height / frame.width;
    ctx.save(); ctx.globalAlpha = Math.min(1, (1 - progress) * 4 + .25) * (1 - i * .15);
    ctx.translate(puffX, y + Math.sin(time * 7 + i * 1.7) * h * .04); ctx.scale(p.direction, 1);
    ctx.drawImage(frame, -width / 2, -height / 2, width, height); ctx.restore();
  }
  ctx.restore();
}

/** Étourdi par la poudre : couronne d'étoiles autour de la tête et deux flèches croisées (gauche et droite inversées). */
export function drawConfusedCandidates(renderer, state, ground) {
  const { ctx, metrics: m } = renderer, hz = renderer.config.balance.simulation_architecture.fixed_tick_hz;
  for (const c of state.candidates) {
    if (!isConfused(c, state.tick) || c.is_ko || c.eliminated) continue;
    const h = m.characterHeight, x = renderer.screenX(c.x), feet = ground - (c.combat.height || 0) * h, time = state.tick / hz;
    const left = (c.combat.confused_until_tick - state.tick) / hz, sway = reducedMotion() ? 0 : Math.sin(time * 6);
    // Les dernières fractions de seconde clignotent : le joueur sait que ses commandes vont revenir.
    if (left < .8 && Math.floor(time * 8) % 2) continue;
    const frame = frameOf(renderer, 3);
    ctx.save();
    if (frame) {
      const width = h * .62, height = width * frame.height / frame.width;
      ctx.save(); ctx.translate(x, feet - h * .98); ctx.rotate(sway * .09); ctx.drawImage(frame, -width / 2, -height / 2, width, height); ctx.restore();
    }
    const size = h * .13, y = feet - h * 1.42;
    ctx.lineJoin = 'round'; ctx.strokeStyle = '#23201e'; ctx.lineWidth = Math.max(2, h * .035);
    for (const [side, color] of [[-1, '#ff6a5c'], [1, '#5fb0ff']]) {
      // Les flèches se croisent sans cesse : la gauche devient la droite.
      const offset = side * (reducedMotion() ? 1 : Math.cos(time * 4)) * size * 1.3;
      ctx.save(); ctx.translate(x + offset, y + side * size * .55); ctx.scale(side, 1); ctx.beginPath();
      for (const [px, py] of [[-1, -.3], [.1, -.3], [.1, -.8], [1.1, 0], [.1, .8], [.1, .3], [-1, .3]]) ctx.lineTo(px * size, py * size);
      ctx.closePath(); ctx.stroke(); ctx.fillStyle = color; ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }
}
