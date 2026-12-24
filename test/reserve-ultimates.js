// Le pouvoir « Super Européiste » (EUROPE) n'est plus porté par un style depuis que Lisnard a remplacé Philippe.
// Il reste en réserve dans le moteur : ces tests le prêtent le temps d'un test au troisième style de Lisnard.
import { CAMPAIGN_STYLES } from '../src/simulation/campaign-styles.js';

export function withEuropeUltimate(run) {
  const style = CAMPAIGN_STYLES.philippe[2], kind = style.ultimate.kind;
  style.ultimate.kind = 'EUROPE';
  try { return run(); } finally { style.ultimate.kind = kind; }
}
