/**
 * Planches ImageGen des six candidats secondaires, dans le style des candidats principaux.
 * Tant qu'une planche manque, le jeu dessine le candidat par le code (minor-characters.js).
 *
 * Planches transparentes, regard vers la droite ; les skins validés utilisent une pose de base unique.
 * Le cadrage final est mesuré individuellement dans minor-sprite-atlases.js.
 * MINOR_SHEET conserve le format de secours pour les anciennes planches non calibrées.
 */
export const MINOR_SPRITES = {
  glucksmann: 'assets/images/candidats/glucksmann/glucksmann-base-v5.png',
  roussel: 'assets/images/candidats/roussel/roussel-v7.png',
  arthaud: 'assets/images/candidats/arthaud/arthaud-v3.png',
  dupont_aignan: 'assets/images/candidats/dupont-aignan/dupont_aignan-base-v6.png',
  retailleau: 'assets/images/candidats/retailleau/retailleau-v2.png',
  attal: 'assets/images/candidats/attal/attal-base-v6.png',
  durif: 'assets/images/candidats/durif/durif-base-v2.png',
  riner: 'assets/images/candidats/riner/riner-base-v3.png',
  edouard_philippe: 'assets/images/candidats/edouard-philippe/edouard-philippe-base-v1.png',
  villepin: 'assets/images/candidats/villepin/villepin-base-v2.png',
  macron: 'assets/images/candidats/macron/macron-base-v2.png',
  brigitte: 'assets/images/candidats/brigitte/brigitte-base-v1.png',
};

/** Ordre des cases, de gauche à droite puis de haut en bas. */
export const MINOR_SHEET_POSES = ['idle', 'walk_a', 'walk_b', 'run', 'attack_light_1', 'attack_light_2', 'attack_heavy', 'charged_attack', 'hurt', 'knockback', 'ko', 'persuade'];
export const MINOR_SHEET = Object.freeze({ width: 1536, height: 1024, columns: 4, rows: 3, feet: 320, figure: 280 });

/** Case de la planche pour une animation du jeu (la marche alterne deux cases). */
export function minorSheetCell(animation, time, airborne = false) {
  if (airborne && !animation.startsWith('attack')) return MINOR_SHEET_POSES.indexOf('run');
  if (animation === 'walk' || animation === 'demobilised_return') return Math.floor(time * 6) % 2 ? 2 : 1;
  const index = MINOR_SHEET_POSES.indexOf(animation === 'special_start' || animation === 'special_recovery' ? 'attack_heavy' : animation === 'persuade_listen' ? 'persuade' : animation);
  return index >= 0 ? index : 0;
}
