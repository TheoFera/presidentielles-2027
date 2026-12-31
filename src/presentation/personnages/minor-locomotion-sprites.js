import { MINOR_LOCOMOTION_DATA } from './minor-locomotion-data.js';
import { DUPONT_AIGNAN_ATLASES } from './dupont-aignan-raccords.js';
import { MINOR_GUARD_STEP_DATA } from './minor-guard-step-data.js';

export const minorLocomotionAssets = {
  'character-minor-attal-locomotion': { file: new URL('../../../assets/images/candidats/attal/attal-garde-v7.png', import.meta.url).href },
  'character-minor-dupont_aignan-locomotion': { file: new URL('../../../assets/images/candidats/dupont-aignan/dupont-aignan-locomotion-raccords-v2.png', import.meta.url).href },
  'character-minor-glucksmann-locomotion': { file: new URL('../../../assets/images/candidats/glucksmann/glucksmann-garde-v6.png', import.meta.url).href },
  'character-minor-durif-locomotion': { file: new URL('../../../assets/images/candidats/durif/durif-garde-v2.png', import.meta.url).href },
  'character-minor-riner-locomotion': { file: new URL('../../../assets/images/candidats/riner/riner-garde-v3.png', import.meta.url).href },
  'character-minor-riner_kimono-locomotion': { file: new URL('../../../assets/images/candidats/riner/riner-kimono-garde-v1.png', import.meta.url).href },
  'character-minor-edouard_philippe-locomotion': { file: new URL('../../../assets/images/candidats/edouard-philippe/edouard-philippe-garde-v1.png', import.meta.url).href },
  'character-minor-villepin-locomotion': { file: new URL('../../../assets/images/candidats/villepin/villepin-garde-v1.png', import.meta.url).href },
  'character-minor-macron-locomotion': { file: new URL('../../../assets/images/candidats/macron/macron-garde-v2.png', import.meta.url).href },
  'character-minor-brigitte-locomotion': { file: new URL('../../../assets/images/candidats/brigitte/brigitte-garde-v1.png', import.meta.url).href },
  'character-minor-attal-guard-step': { file: new URL('../../../assets/images/candidats/attal/attal-pas-garde-v1.png', import.meta.url).href },
  'character-minor-glucksmann-guard-step': { file: new URL('../../../assets/images/candidats/glucksmann/glucksmann-pas-garde-v1.png', import.meta.url).href },
  'character-minor-riner-guard-step': { file: new URL('../../../assets/images/candidats/riner/riner-pas-garde-v1.png', import.meta.url).href },
  'character-minor-riner_kimono-guard-step': { file: new URL('../../../assets/images/candidats/riner/riner-kimono-pas-garde-v1.png', import.meta.url).href },
  'character-minor-durif-guard-step': { file: new URL('../../../assets/images/candidats/durif/durif-pas-garde-v1.png', import.meta.url).href },
  'character-minor-edouard_philippe-guard-step': { file: new URL('../../../assets/images/candidats/edouard-philippe/edouard-philippe-pas-garde-v1.png', import.meta.url).href },
  'character-minor-villepin-guard-step': { file: new URL('../../../assets/images/candidats/villepin/villepin-pas-garde-v1.png', import.meta.url).href },
  'character-minor-macron-guard-step': { file: new URL('../../../assets/images/candidats/macron/macron-pas-garde-v1.png', import.meta.url).href },
  'character-minor-brigitte-guard-step': { file: new URL('../../../assets/images/candidats/brigitte/brigitte-pas-garde-v1.png', import.meta.url).href },
};

// Aller-retour de 0,7 seconde : relâchée → intermédiaire → resserrée → intermédiaire.
// La pose très accroupie de la planche n'appartient pas à la respiration de garde.
export const MINOR_GUARD_FRAME_SECONDS = .175;
export const minorGuardIdleFrame = (tick, hz) => [0, 1, 2, 1][Math.floor(tick / (hz * MINOR_GUARD_FRAME_SECONDS)) % 4];

export const minorLocomotionAtlases = Object.fromEntries(Object.entries(MINOR_LOCOMOTION_DATA).map(([faction, data]) => {
  if (faction === 'dupont_aignan') return [faction, { guardIdle: DUPONT_AIGNAN_ATLASES.guardIdle, guardWalk: DUPONT_AIGNAN_ATLASES.guardWalk }];
  // Glucksmann fléchit les jambes : sa garde doit être plus basse que sa pose droite,
  // sans agrandir son visage pour compenser cette différence de posture.
  const standingHeight = data.referenceHeight / (faction === 'glucksmann' ? .92 : 1);
  const base = { sprite: `character-minor-${faction}-locomotion`, isolated: true, uniformCharacter: true, standingHeight };
  return [faction, {
    guardIdle: { ...base, frames: [0, 1, 3].map(i => data.frames[i]) },
    // Huit vrais appuis (planche dessinée sur le pas de Mélenchon) ; sinon les quatre appuis
    // de la planche de garde, chacun tenu sur deux des huit phases de distance du moteur.
    guardWalk: MINOR_GUARD_STEP_DATA[faction]
      ? { ...base, sprite: `character-minor-${faction}-guard-step`, ...MINOR_GUARD_STEP_DATA[faction] }
      : { ...base, frames: [4, 4, 5, 5, 6, 6, 7, 7].map(i => data.frames[i]) },
  }];
}));
