import { integratedBuildingGeometry } from './fixed-world.js';
import { biomeArtId } from '../personnages/illustrated-characters.js';
import { zoneAt } from '../../simulation/world.js';

const families = { garage_velo: 'campaign_local', garage_scooter: 'campaign_local', permanence: 'campaign_local', financement: 'financement', tour_communication: 'communication', faction: 'security_admin_slot', imprimerie: 'imprimerie', meeting: 'meeting_stage', institut_sondage: 'polling_institute' };
export function buildingAssetId(building, world) {
  return `building-${families[building.type]}-${biomeArtId(zoneAt(world, building.x).biome_id)}`;
}

export function buildingGeometry(renderer, building, sprite) {
  const integrated = integratedBuildingGeometry(renderer, building);
  if (integrated) return integrated;
  let h = renderer.metrics.characterHeight * (building.type === 'tour_communication' ? 2.85 : 2.4);
  const ratio = sprite ? sprite.naturalWidth / sprite.naturalHeight : 0.8;
  const w = Math.min(renderer.width * 0.21, h * ratio);
  h = w / ratio;
  return { w, h, top: renderer.metrics.groundY - h };
}
