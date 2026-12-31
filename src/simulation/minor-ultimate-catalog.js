// Pouvoirs personnels : les mineurs n'ont pas à choisir de style de campagne.
export const MINOR_ULTIMATES = {
  roussel: { kind: 'SAUSAGE', name: 'Saucisse boomerang', summary: 'Lance puis rattrape sa saucisse. Repousse à l’aller, ramène au retour.' },
  dupont_aignan: { kind: 'INVISIBLE', name: 'Sous les radars', summary: 'Disparaît pendant 5 secondes. Attaquer révèle sa position.' },
  glucksmann: { kind: 'EUROPE', name: 'Super Européiste', summary: 'Devient un super-héros européen : ses esquives frappent les adversaires qu’il traverse.' },
  arthaud: { kind: 'TOOLS', name: 'Les outils de la lutte', summary: 'La faucille rapproche, le marteau aplatit.' },
  retailleau: { kind: 'BARRIER', name: 'Le mur républicain', summary: 'Un mur à franchir en sautant, qui finit par tomber sur les adversaires.' },
  attal: { kind: 'SATCHEL', name: 'Changement de programme', summary: 'Lance un cartable. Appuie à nouveau sur Ultime pour le faire éclater.' },
  durif: { kind: 'FLUTE', name: 'Flûte cosmique', summary: 'Une mélodie qui change les adversaires en lézards : ils ne peuvent plus frapper.' },
  riner: { kind: 'IPPON', name: 'Ippon', summary: 'Revêt son kimono : sa prochaine prise réussie met K.-O. d’un coup.' },
  edouard_philippe: { kind: 'WALL', name: 'Protection CRS', summary: 'Deux CRS l’encadrent et tiennent la ligne.' },
  villepin: { kind: 'SILENCE', name: 'La minute de silence', summary: 'Devient le Général à son micro : les adversaires proches se figent pendant qu’il reprend des forces.' },
  macron: { kind: 'POWDER', name: 'Poudre de perlimpinpin', summary: 'Souffle une poudre dorée : l’adversaire touché a ses commandes inversées (gauche et droite, frapper et sauter).' },
};

// Le Super Européiste de Glucksmann et la Protection CRS d'Édouard Philippe reprennent des pouvoirs de style
// (EUROPE dans style-ultimates.js, WALL dans combat.js) : ce ne sont pas des pouvoirs propres.
// La Livraison express (DELIVERY), ancien ultime de Glucksmann, reste en réserve dans le moteur.
const STYLE_KINDS = ['EUROPE', 'WALL'];
export const MINOR_ULTIMATE_KINDS = [...new Set([...Object.values(MINOR_ULTIMATES).map(p => p.kind).filter(kind => !STYLE_KINDS.includes(kind)), 'DELIVERY'])];
export const ULTIMATE_KINDS = ['HOLOGRAMS', 'WAVE', 'WALL', 'SURGE', 'FIRE', 'ZEMMOUR', 'BARDELLA', 'SCARF', 'EUROPE', 'KARCHER', 'CHAINSAW', ...MINOR_ULTIMATE_KINDS];
export const TEMPORARY_ULTIMATES = ['FIRE', 'SCARF', 'EUROPE', 'KARCHER', 'CHAINSAW', 'INVISIBLE', 'TOOLS', 'IPPON'];

export const invisibleToEnemies = (actor, tick) => actor?.ultimate_effect?.kind === 'INVISIBLE' && actor.ultimate_effect.expires_tick > tick;
export const pendingSatchel = (state, actor) => state.powers.find(p => p.owner_id === actor?.id && p.kind === 'SATCHEL' && !p.detonated_tick && p.expires_tick > state.tick);

/** Transformé en lézard par la flûte de Durif : ne peut ni frapper ni lancer d'ultime, avance lentement. */
export const isLizard = (actor, tick) => (actor?.combat?.lizard_until_tick ?? -1) > tick;

/** Pendant « La minute de silence » de Villepin : figé debout (les adversaires proches) ou au micro (lui-même). */
export const isFrozen = actor => !!actor?.combat?.frozen;

/** Aveuglé par la poudre de perlimpinpin de Macron : sa gauche et sa droite sont inversées, et frapper et sauter aussi. */
export const isConfused = (actor, tick) => (actor?.combat?.confused_until_tick ?? -1) > tick;
/** Commande telle qu'elle est vraiment exécutée sous la poudre : gauche et droite inversées, frapper et sauter échangés.
 * Le bouton Sauter donne un coup léger (jamais chargé) ; relâcher le bouton Frapper, qui a fait sauter, ne fait rien. */
export function mirrorCommand(command) {
  if (command.type === 'Move' && command.axis) return { ...command, axis: -command.axis };
  const mirrored = command.direction ? { ...command, direction: -command.direction } : command;
  if (['Attack', 'PressAttack'].includes(command.type)) return { ...mirrored, type: 'Jump' };
  if (command.type === 'Jump') return { ...mirrored, type: 'Attack' };
  return command.type === 'Dash' ? mirrored : command;
}
