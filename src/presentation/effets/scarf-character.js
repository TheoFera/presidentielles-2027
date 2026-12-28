import { combatAtlasFor, MELENCHON_REFERENCE_HEIGHT, MELENCHON_HEIGHT_STRETCH } from '../personnages/melenchon-combat.js';
import { scarfCostumeActor } from '../personnages/scarf-costume.js';

// Même corps et même échelle que les coups ordinaires : garde, armé, bras tendu, retour.
export function scarfBody(entity, gesture, height) {
  const atlas = combatAtlasFor(scarfCostumeActor(entity)), frame = [0, 2, 3, 2][gesture];
  const scale = height / (atlas.referenceHeight || MELENCHON_REFERENCE_HEIGHT) * (atlas.frameScales?.[frame] ?? 1) * MELENCHON_HEIGHT_STRETCH;
  return { atlas, frame, scale };
}

// Centre du poing avant de Lisnard, mesuré sur ses planches de combat (garde, garde, armé, bras tendu) :
// l'écharpe part exactement de sa main. Les autres gestes gardent une estimation proportionnelle.
const SCARF_HANDS = {
  'character-philippe-combat-v1': [[219,134],[529,153],[842,145],[1214,114]],
  'character-skin-lisnard-cannes-combat-v1': [[227,134],[529,150],[845,146],[1213,111]],
};

export function scarfGrip(atlas, frame, scale) {
  const [sx, sy, sw, sh, px, py] = atlas.frames[frame];
  const hand = SCARF_HANDS[atlas.sprite]?.[frame];
  return { x: ((hand?.[0] ?? sx + sw * .77) - px) * scale, y: ((hand?.[1] ?? sy + sh * .38) - py) * scale };
}

export function scarfHand(entity, height, gesture = 2) {
  const { atlas, frame, scale } = scarfBody(entity, gesture, height);
  return scarfGrip(atlas, frame, scale);
}
