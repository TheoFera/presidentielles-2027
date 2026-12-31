import { MINOR_ANIMATION_DATA } from './minor-animation-data.js';
import { minorLocomotionAtlases } from './minor-locomotion-sprites.js';
import { DUPONT_AIGNAN_ATLASES } from './dupont-aignan-raccords.js';

// Même ordre de combat et de déplacement que les candidats principaux.
export const MINOR_ANIMATION_FILES = {
  glucksmann: { combat: 'assets/images/candidats/glucksmann/glucksmann-combat-v5.png', movement: 'assets/images/candidats/glucksmann/glucksmann-movement-v5.png', actions: 'assets/images/candidats/glucksmann/glucksmann-actions-v5.png' },
  roussel: { combat: 'assets/images/candidats/roussel/roussel-combat-v8.png', movement: 'assets/images/candidats/roussel/roussel-movement-v8.png', actions: 'assets/images/candidats/roussel/roussel-actions-v7.png' },
  arthaud: { combat: 'assets/images/candidats/arthaud/arthaud-combat-v4.png', movement: 'assets/images/candidats/arthaud/arthaud-movement-v4.png', actions: 'assets/images/candidats/arthaud/arthaud-actions-v4.png' },
  dupont_aignan: { combat: 'assets/images/candidats/dupont-aignan/dupont-aignan-combat-raccords-v2.png', movement: 'assets/images/candidats/dupont-aignan/dupont-aignan-movement-raccords-v2.png', actions: 'assets/images/candidats/dupont-aignan/dupont-aignan-actions-raccords-v2.png' },
  retailleau: { combat: 'assets/images/candidats/retailleau/retailleau-combat-v3.png', movement: 'assets/images/candidats/retailleau/retailleau-movement-v3.png', actions: 'assets/images/candidats/retailleau/retailleau-actions-v3.png' },
  attal: { combat: 'assets/images/candidats/attal/attal-combat-v6.png', movement: 'assets/images/candidats/attal/attal-movement-v6.png', actions: 'assets/images/candidats/attal/attal-actions-v6.png' },
  durif: { combat: 'assets/images/candidats/durif/durif-combat-v2.png', movement: 'assets/images/candidats/durif/durif-movement-v2.png', actions: 'assets/images/candidats/durif/durif-actions-v2.png' },
  macron: { combat: 'assets/images/candidats/macron/macron-combat-v2.png', movement: 'assets/images/candidats/macron/macron-movement-v2.png', actions: 'assets/images/candidats/macron/macron-actions-v2.png' },
  brigitte: { combat: 'assets/images/candidats/brigitte/brigitte-combat-v1.png', movement: 'assets/images/candidats/brigitte/brigitte-movement-v1.png', actions: 'assets/images/candidats/brigitte/brigitte-actions-v1.png' },
  riner: { combat: 'assets/images/candidats/riner/riner-combat-v3.png', movement: 'assets/images/candidats/riner/riner-movement-v3.png', actions: 'assets/images/candidats/riner/riner-actions-v3.png' },
  // Riner en kimono pendant son ultime : mêmes poses que ses planches en costume (voir minorSheetFaction).
  riner_kimono: { combat: 'assets/images/candidats/riner/riner-kimono-combat-v1.png', movement: 'assets/images/candidats/riner/riner-kimono-movement-v1.png', actions: 'assets/images/candidats/riner/riner-kimono-actions-v1.png' },
  edouard_philippe: { combat: 'assets/images/candidats/edouard-philippe/edouard-philippe-combat-v1.png', movement: 'assets/images/candidats/edouard-philippe/edouard-philippe-movement-v1.png', actions: 'assets/images/candidats/edouard-philippe/edouard-philippe-actions-v1.png' },
  villepin: { combat: 'assets/images/candidats/villepin/villepin-combat-v1.png', movement: 'assets/images/candidats/villepin/villepin-movement-v1.png', actions: 'assets/images/candidats/villepin/villepin-actions-v1.png' },
};
// Chutes jusqu'au K.-O. : cinq figures sur une rangée, la première debout sert d'étalon.
export const MINOR_KNOCKOUT_FILES = {
  attal: 'assets/images/candidats/attal/attal-chutes-v7.png',
  durif: 'assets/images/candidats/durif/durif-chutes-v2.png',
  riner: 'assets/images/candidats/riner/riner-chutes-v3.png',
  riner_kimono: 'assets/images/candidats/riner/riner-kimono-chutes-v1.png',
  edouard_philippe: 'assets/images/candidats/edouard-philippe/edouard-philippe-chutes-v1.png',
  villepin: 'assets/images/candidats/villepin/villepin-chutes-v1.png',
  macron: 'assets/images/candidats/macron/macron-chutes-v2.png',
  brigitte: 'assets/images/candidats/brigitte/brigitte-chutes-v1.png',
};

// Seules les poses debout se calent par la hauteur tête–chaussure au sol.
// Accroupissements, sauts et chutes conservent l'échelle du corps : leur boîte est naturellement plus basse.
const standingFrames = { combat: [0,1,2,3,4,5,6,7,9,10,11], movement: [0,1,2,3,4,5,6,7], actions: [0,1,4,5,6,7] };
const groundCorrections = { arthaud: { 10: 1.2, 11: 1.25 }, retailleau: { 10: 1.3, 11: 1.18 } };
// Planche entière dessinée plus petite que la garde (tête mesurée image par image dans la vidéo de contrôle,
// scripts/verifications/render-candidate-animations.mjs) : attente, persuasion, étourdi et réceptions.
export const MINOR_SHEET_CORRECTIONS = { durif: { actions: 1.1 }, riner: { actions: 1.14 }, riner_kimono: { actions: 1.14 }, edouard_philippe: { combat: .92, movement: .92 }, villepin: { movement: .9 } };
const sheetCorrections = MINOR_SHEET_CORRECTIONS;
const minorAtlas = (faction, sheet, atlas) => faction === 'dupont_aignan' ? DUPONT_AIGNAN_ATLASES[sheet] : ({
  ...atlas, frameScales: undefined, widthScale: 1, uniformCharacter: true,
  // Les attaques de Glucksmann reprennent le gabarit de sa garde fléchie.
  anatomicalScales: atlas.frames.map((frame, index) => (standingFrames[sheet].includes(index)
    ? atlas.frames[0][3] / frame[3] : (sheet === 'actions' ? groundCorrections[faction]?.[index] : null) ?? 1)
    * (faction === 'glucksmann' && sheet === 'combat' ? .92 : 1) * (sheetCorrections[faction]?.[sheet] ?? 1)),
  sprite: minorAnimationId(faction, sheet), isolated: true,
});

export const minorAnimationId = (faction, sheet) => `character-minor-${faction}-${sheet}`;
export const minorCombatAtlases = Object.fromEntries(Object.entries(MINOR_ANIMATION_DATA).map(([faction, sheets]) => [faction, { ...minorAtlas(faction, 'combat', sheets.combat), minor: true }]));
export const minorExtraAtlases = Object.fromEntries(Object.entries(MINOR_ANIMATION_DATA).map(([faction, sheets]) => [faction, Object.fromEntries(['movement', 'actions'].map(sheet => [sheet, minorAtlas(faction, sheet, sheets[sheet])]))]));
for (const [faction, atlases] of Object.entries(minorLocomotionAtlases)) Object.assign(minorExtraAtlases[faction], atlases);

// Une référence dessinée en plein pas ne doit pas rester figée à l'arrêt.
// Ces poses neutres ont les deux pieds posés ; le déplacement ordinaire conserve le même dessin.
export const minorStandingAtlases = Object.fromEntries(['attal', 'dupont_aignan', 'glucksmann', 'durif', 'riner', 'riner_kimono', 'edouard_philippe', 'villepin', 'macron', 'brigitte'].filter(faction => minorExtraAtlases[faction]).map(faction => {
  const actions = minorExtraAtlases[faction].actions;
  return [faction, { sprite: actions.sprite, frames: [actions.frames[6]], isolated: true, uniformCharacter: true,
    ...(actions.standingHeight ? { standingHeight: actions.standingHeight,
      anatomicalScales: [actions.anatomicalScales[6]], headHeights: [actions.headHeights[6]] }
      : { anatomicalScales: [sheetCorrections[faction]?.actions ?? 1] }) }];
}));

export const minorCorrectionAssets = {
  'character-minor-dupont_aignan-persuasion': { file: new URL('../../../assets/images/candidats/dupont-aignan/dupont-aignan-persuasion-raccords-v3.png', import.meta.url).href },
  'character-minor-attal-knockout': { file: new URL('../../../assets/images/candidats/attal/attal-chutes-v7.png', import.meta.url).href },
  'character-minor-durif-knockout': { file: new URL('../../../assets/images/candidats/durif/durif-chutes-v2.png', import.meta.url).href },
  'character-minor-riner-knockout': { file: new URL('../../../assets/images/candidats/riner/riner-chutes-v3.png', import.meta.url).href },
  'character-minor-riner_kimono-knockout': { file: new URL('../../../assets/images/candidats/riner/riner-kimono-chutes-v1.png', import.meta.url).href },
  'character-minor-edouard_philippe-knockout': { file: new URL('../../../assets/images/candidats/edouard-philippe/edouard-philippe-chutes-v1.png', import.meta.url).href },
  'character-minor-villepin-knockout': { file: new URL('../../../assets/images/candidats/villepin/villepin-chutes-v1.png', import.meta.url).href },
  'character-minor-macron-knockout': { file: new URL('../../../assets/images/candidats/macron/macron-chutes-v2.png', import.meta.url).href },
  'character-minor-brigitte-knockout': { file: new URL('../../../assets/images/candidats/brigitte/brigitte-chutes-v1.png', import.meta.url).href },
};
// Proposition 3 validée : explication avec les deux mains, appuis mesurés dans le PNG.
minorExtraAtlases.dupont_aignan.persuasion = DUPONT_AIGNAN_ATLASES.persuasion;
// La première figure debout fournit l'étalon anatomique de ces quatre chutes.
minorExtraAtlases.attal.knockout = { sprite: 'character-minor-attal-knockout', isolated: true, uniformCharacter: true,
  frames: [[64,126,187,508,133,634],[330,188,407,428,533,616],[769,274,419,340,978,614],[1207,324,474,270,1443.5,594],[1709,342,444,249,1930.5,591]] };
// Durif, Riner, Édouard Philippe et Macron reprennent les mêmes chutes, mesurées par measure-new-minor.mjs.
for (const faction of ['durif', 'riner', 'riner_kimono', 'edouard_philippe', 'villepin', 'macron', 'brigitte']) if (MINOR_ANIMATION_DATA[faction]?.knockout && minorExtraAtlases[faction])
  minorExtraAtlases[faction].knockout = { sprite: `character-minor-${faction}-knockout`, isolated: true, uniformCharacter: true, frames: MINOR_ANIMATION_DATA[faction].knockout.frames };

// Planches dessinées pour une tenue d'ultime : Riner garde son kimono dans tous ses gestes tant que l'Ippon dure.
export const MINOR_SHEET_OWNERS = { riner_kimono: 'riner' };
export const minorSheetFaction = entity => entity?.faction_id === 'riner' && entity.ultimate_effect?.kind === 'IPPON' && minorCombatAtlases.riner_kimono ? 'riner_kimono' : entity?.faction_id;
