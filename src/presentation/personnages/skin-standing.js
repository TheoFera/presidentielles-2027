import { extraAtlasesFor } from './candidate-extra-poses.js';
import { MELENCHON_HEIGHT_STRETCH } from './melenchon-combat.js';
import { drawCharacterAtlasFrame } from './character-scale.js';
import { standingSpriteMotion } from './standing-sprite-motion.js';
import { characterAnimation } from './illustrated-characters.js';

// Lisnard : son portrait debout de face a une tête bien plus petite que ses poses de combat.
// À l'arrêt et en marche, il reprend la pose debout de sa propre planche d'actions (même dessin, même taille de tête).
const STANDING_FROM_ACTIONS = { philippe: 0 };

export function drawSkinStanding(renderer, entity, x, state) {
  const frame = STANDING_FROM_ACTIONS[entity.faction_id];
  if (frame == null || entity.role !== 'CANDIDAT' || entity.is_ko) return false;
  const atlas = extraAtlasesFor(entity)?.actions;
  if (!atlas) return false;
  const image = renderer.assets.get(atlas.sprite);
  if (!image) { void renderer.assets.load(atlas.sprite); return false; }
  const { ctx, metrics: m } = renderer, hz = renderer.config.balance.simulation_architecture.fixed_tick_hz;
  const motion = standingSpriteMotion(characterAnimation(entity, state), state.tick / hz);
  const ground = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06);
  const scale = m.characterHeight / (atlas.referenceHeight || 360) * (atlas.frameScales?.[frame] ?? 1) * MELENCHON_HEIGHT_STRETCH;
  ctx.save(); ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = '#26313230'; ctx.beginPath(); ctx.ellipse(x, ground, m.characterHeight * .2, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.translate(x, ground - (entity.combat?.height || 0) * m.characterHeight); ctx.scale(entity.facing < 0 ? -1 : 1, 1);
  if (motion.walking) ctx.rotate(motion.stride * .025);
  drawCharacterAtlasFrame(ctx, image, atlas, frame, scale);
  ctx.restore();
  return true;
}
