// Le pouvoir « Super Européiste » (EUROPE) n'est plus porté par un style depuis que Lisnard a remplacé Philippe.
// Il reste en réserve dans le moteur : ces tests le prêtent le temps d'un test au troisième style de Lisnard.
import { CAMPAIGN_STYLES } from '../src/simulation/campaign-styles.js';

export function withLisnardUltimate(lent, run) {
  const style = CAMPAIGN_STYLES.philippe[2], kind = style.ultimate.kind;
  style.ultimate.kind = lent;
  try { return run(); } finally { style.ultimate.kind = kind; }
}
export const withEuropeUltimate = run => withLisnardUltimate('EUROPE', run);
// La Protection CRS (WALL) appartient maintenant à Édouard Philippe : ces tests la prêtent aussi à Lisnard.
export const withWallUltimate = run => withLisnardUltimate('WALL', run);

// La Livraison express (DELIVERY), ancien ultime de Glucksmann, reste aussi en réserve :
// ces tests la lui rendent le temps d'un test.
import { MINOR_ULTIMATES } from '../src/simulation/minor-ultimate-catalog.js';
export function withDeliveryUltimate(run) {
  const kind = MINOR_ULTIMATES.glucksmann.kind;
  MINOR_ULTIMATES.glucksmann.kind = 'DELIVERY';
  try { return run(); } finally { MINOR_ULTIMATES.glucksmann.kind = kind; }
}
