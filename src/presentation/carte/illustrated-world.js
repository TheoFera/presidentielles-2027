import { plateAssetIds, platePreviewIds } from './carte-plate.js';
import { MINOR_FACTIONS } from '../../simulation/world.js';
import { MINOR_SHEET_OWNERS } from '../personnages/minor-animation-sprites.js';
import { skinAtlasData } from '../personnages/skin-animation-data.js';

// Planches de costume de chaque style de campagne (tenue, déplacements, coups).
const sheetsOf = node => !node || typeof node !== 'object' ? [] : [...(typeof node.sprite === 'string' ? [node.sprite] : []), ...Object.values(node).flatMap(sheetsOf)];
const STYLE_SKINS = Object.entries(skinAtlasData).map(([style, data]) => ({ style, faction: data.faction, ids: new Set(sheetsOf(data)) }));

/**
 * Costumes qui ne serviront plus : le style de campagne est définitif une fois choisi (campaign-styles.js), donc
 * quand chaque candidat d'un parti a le sien, les costumes des autres styles de ce parti peuvent quitter la mémoire.
 */
export function unusedSkinIds(state) {
  const unused = new Set();
  for (const skin of STYLE_SKINS) {
    const owners = (state.candidates || []).filter(c => c.faction_id === skin.faction);
    if (owners.length && owners.every(c => c.current_campaign_style && c.current_campaign_style !== skin.style)) for (const id of skin.ids) unused.add(id);
  }
  return unused;
}

// Images propres à un seul petit candidat (ou à Brigitte, boss final) en plus de ses planches `character-minor-<id>-*`.
const MINOR_ONLY_ASSETS = {
  attal: ['ultimate-minor-attal-lancer'],
  durif: ['ultimate-minor-lezard', 'ultimate-minor-durif-flute'],
  riner: ['ultimate-minor-riner-ippon'],
  macron: ['ultimate-minor-macron-poudre', 'ultimate-minor-poudre-effets'],
  villepin: ['ultimate-minor-villepin-general'],
};
const OPTIONAL_FACTIONS = [...MINOR_FACTIONS, 'brigitte'];

/** Petit candidat (ou Brigitte) à qui l'image appartient seule, sinon null (image commune à tous). */
export function minorAssetOwner(id) {
  const match = /^(?:character-)?minor-([a-z_]+?)(?:-|$)/.exec(id);
  const owner = match && (MINOR_SHEET_OWNERS[match[1]] ?? match[1]);
  if (owner && OPTIONAL_FACTIONS.includes(owner)) return owner;
  return Object.keys(MINOR_ONLY_ASSETS).find(f => MINOR_ONLY_ASSETS[f].includes(id)) || null;
}

/**
 * Planche propre à la tenue d'un combattant, dont le nom ne suit pas celui du candidat ou du style : les costumes
 * de David Lisnard (camp « philippe ») et le kimono de Riner. Pour les charger avant un débat ou le boss final.
 */
export const isOutfitSheet = (id, faction, style) => STYLE_SKINS.some(skin => skin.style === style && skin.ids.has(id))
  || Object.entries(MINOR_SHEET_OWNERS).some(([sheet, owner]) => owner === faction && id.startsWith(`character-minor-${sheet}-`));

const biomeNames = ['bobo','banlieue','periurbain','campagne','retraites','riches'];
/**
 * Images gardées en mémoire pendant une campagne. Les petits candidats absents de cette partie (remplaçant non tiré,
 * Macron réservé au débat, Brigitte au boss final) ne sont pas chargés : jusqu'à ~150 Mo décodés de moins sur
 * téléphone. Sans liste de candidats (chargement anticipé), `factions` dit lesquels prévoir ; sinon tout est gardé.
 */
export function worldAssetIds(manifest, state, factions = null) {
  const unusedSkins = unusedSkinIds(state);
  const present = state.candidates?.length ? new Set(state.candidates.map(c => c.faction_id)) : factions && new Set(factions);
  const wanted = new Set(['vehicles', 'riders-melenchon', 'riders-le_pen', 'riders-philippe', 'riders-bardella', 'rally-placards', 'rally-biome-placards']);
  for (const id of Object.keys(manifest)) if (id.startsWith('riders-periurbain-')) wanted.add(id);
  for (const biome of biomeNames) wanted.add(`building-meeting_stage-${biome}`).add(`building-meeting_micro-${biome}`);
  // La carte plate peint déjà ciel, nuages, arbres et façades.
  wanted.add('building-shutter-metal');
  wanted.add('building-barn-doors').add('building-barn-door-backdrop');
  for (const id of [...platePreviewIds(), ...plateAssetIds()]) wanted.add(id);
  for (const id of Object.keys(manifest)) {
    if (!/^(character-|ultimate-|npc-|security-|crs-|journalist-|fx-|ui-|minor-)/.test(id)) continue;
    const owner = present && minorAssetOwner(id);
    if ((!owner || present.has(owner)) && !unusedSkins.has(id)) wanted.add(id);
  }
  return [...wanted];
}

export function preloadWorld(renderer, state, zone) {
  const styles = (state.candidates || []).map(c => c.current_campaign_style || '').join();
  if (renderer.artZone === zone.index && renderer.artWorld === state.world && renderer.artStyles === styles) return;
  renderer.artZone = zone.index;
  renderer.artWorld = state.world;
  renderer.artStyles = styles;
  // Pin the complete playable map, including remote buildings and animation
  // variants, before play. Crossing a boundary no longer evicts visible art.
  void renderer.assets.keep(worldAssetIds(renderer.assets.manifest, state));
}
