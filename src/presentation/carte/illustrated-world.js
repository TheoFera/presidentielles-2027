import { plateAssetIds } from './carte-plate.js';
import { MINOR_FACTIONS } from '../../simulation/world.js';

// Images propres à un seul petit candidat (ou à Brigitte, boss final) en plus de ses planches `character-minor-<id>-*`.
const MINOR_ONLY_ASSETS = {
  attal: ['ultimate-minor-attal-lancer'],
  durif: ['ultimate-minor-lezard', 'ultimate-minor-durif-flute'],
  riner: ['ultimate-minor-riner-ippon', 'ultimate-minor-riner-kimono'],
};
const OPTIONAL_FACTIONS = [...MINOR_FACTIONS, 'brigitte'];

/** Petit candidat (ou Brigitte) à qui l'image appartient seule, sinon null (image commune à tous). */
export function minorAssetOwner(id) {
  const match = /^(?:character-)?minor-([a-z_]+?)(?:-|$)/.exec(id);
  if (match && OPTIONAL_FACTIONS.includes(match[1])) return match[1];
  return Object.keys(MINOR_ONLY_ASSETS).find(f => MINOR_ONLY_ASSETS[f].includes(id)) || null;
}

const biomeNames = ['bobo','banlieue','periurbain','campagne','retraites','riches'];
/**
 * Images gardées en mémoire pendant une campagne. Les petits candidats absents de cette partie (remplaçant non tiré,
 * Macron réservé au débat, Brigitte au boss final) ne sont pas chargés : jusqu'à ~150 Mo décodés de moins sur
 * téléphone. Sans liste de candidats (chargement anticipé), `factions` dit lesquels prévoir ; sinon tout est gardé.
 */
export function worldAssetIds(manifest, state, factions = null) {
  const present = state.candidates?.length ? new Set(state.candidates.map(c => c.faction_id)) : factions && new Set(factions);
  const wanted = new Set(['vehicles', 'riders-melenchon', 'riders-le_pen', 'riders-philippe', 'riders-bardella', 'rally-placards', 'rally-biome-placards']);
  for (const id of Object.keys(manifest)) if (id.startsWith('riders-periurbain-')) wanted.add(id);
  for (const biome of biomeNames) wanted.add(`building-meeting_stage-${biome}`).add(`building-meeting_micro-${biome}`);
  // La carte plate peint déjà ciel, nuages, arbres et façades.
  wanted.add('building-shutter-metal');
  wanted.add('building-barn-doors').add('building-barn-door-backdrop');
  for (const id of plateAssetIds()) wanted.add(id);
  for (const id of Object.keys(manifest)) {
    if (!/^(character-|ultimate-|npc-|security-|crs-|journalist-|fx-|ui-|minor-)/.test(id)) continue;
    const owner = present && minorAssetOwner(id);
    if (!owner || present.has(owner)) wanted.add(id);
  }
  return [...wanted];
}

export function preloadWorld(renderer, state, zone) {
  if (renderer.artZone === zone.index && renderer.artWorld === state.world) return;
  renderer.artZone = zone.index;
  renderer.artWorld = state.world;
  // Pin the complete playable map, including remote buildings and animation
  // variants, before play. Crossing a boundary no longer evicts visible art.
  void renderer.assets.keep(worldAssetIds(renderer.assets.manifest, state));
}
