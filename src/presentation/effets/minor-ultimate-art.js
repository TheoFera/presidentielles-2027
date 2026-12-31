export const minorUltimateAssets = {
  'ultimate-minor-accessoires': { file: new URL('../../../assets/images/pouvoirs/accessoires-ultimes-mineurs-v2.png', import.meta.url).href },
  'ultimate-minor-arthaud-outils': { file: new URL('../../../assets/images/pouvoirs/arthaud-outils-v1.png', import.meta.url).href },
  'ultimate-minor-arthaud-levee-outils': { file: new URL('../../../assets/images/pouvoirs/arthaud-levee-outils-v4.png', import.meta.url).href },
  'ultimate-minor-glucksmann-appel': { file: new URL('../../../assets/images/pouvoirs/glucksmann-appel-v4.png', import.meta.url).href },
  'ultimate-minor-attal-lancer': { file: new URL('../../../assets/images/pouvoirs/attal-lancer-cartable-v2.png', import.meta.url).href },
  'ultimate-minor-roussel-lancer': { file: new URL('../../../assets/images/pouvoirs/roussel-lancer-rattraper-v3.png', import.meta.url).href },
  'ultimate-minor-saucisse': { file: new URL('../../../assets/images/pouvoirs/roussel-saucisse-nature-v1.png', import.meta.url).href },
  'ultimate-minor-rafale': { file: new URL('../../../assets/images/pouvoirs/glucksmann-rafale-v1.png', import.meta.url).href },
  'ultimate-minor-missile': { file: new URL('../../../assets/images/pouvoirs/glucksmann-missile-democratie-v1.png', import.meta.url).href },
  'ultimate-minor-barriere': { file: new URL('../../../assets/images/pouvoirs/retailleau-barriere-v1.png', import.meta.url).href },
  'ultimate-minor-lezard': { file: new URL('../../../assets/images/pouvoirs/durif-lezard-v1.png', import.meta.url).href },
  'ultimate-minor-durif-flute': { file: new URL('../../../assets/images/pouvoirs/durif-flute-v3.png', import.meta.url).href },
  'ultimate-minor-macron-poudre': { file: new URL('../../../assets/images/pouvoirs/macron-poudre-v1.png', import.meta.url).href },
  'ultimate-minor-poudre-effets': { file: new URL('../../../assets/images/pouvoirs/poudre-effets-v1.png', import.meta.url).href },
  'ultimate-minor-villepin-general': { file: new URL('../../../assets/images/pouvoirs/villepin-de-gaulle-v4.png', import.meta.url).href },
  'ultimate-minor-riner-ippon': { file: new URL('../../../assets/images/pouvoirs/riner-ippon-v3.png', import.meta.url).href },
};

// Rectangles mesurés dans les PNG originaux, conservés sans retouche.
export const minorUltimateAtlases = {
  plane: { sprite: 'ultimate-minor-rafale', headingAngle: .22, frames: [[54,14,1697,757,902.5,771]] },
  missile: { sprite: 'ultimate-minor-missile', frames: [[40,118,2100,487,1090,605]] },
  barrier: { sprite: 'ultimate-minor-barriere', frames: [[187,11,660,1482,517,1493]] },
  sausage: { sprite: 'ultimate-minor-saucisse', frames: [[47,239,1443,575,768.5,814]] },
  props: { sprite: 'ultimate-minor-accessoires', frames: [[45,142,422,292,318.5,434],[486,128,629,381,943,509],[1184,46,308,497,1339,543],[73,609,439,359,203,968],[689,583,334,392,721.5,975],[1148,582,315,395,1200.5,977]] },
  tools: { sprite: 'ultimate-minor-arthaud-outils', referenceHeight: 377, frames: [[49,50,333,377,192.5,427],[468,53,335,374,617.5,427],[907,70,523,357,1168,427],[1396,54,304,373,1542,427],[36,441,354,420,187,861],[461,535,379,326,609,861],[927,560,400,298,960.5,858],[1450,497,285,310,1550.5,807]] },
  // Hauteur du corps mesurée du sommet des cheveux aux chaussures : les outils dépassent au-dessus.
  toolsRaise: { sprite: 'ultimate-minor-arthaud-levee-outils', standingHeight: 487,
    anatomicalScales: [1,1,487/488],
    frames: [[304,178,396,511,483,689],[926,29,357,660,1104,689],[1524,193,375,496,1704,689]] },
  // Même posture fléchie et même gabarit que la garde de Glucksmann.
  phone: { sprite: 'ultimate-minor-glucksmann-appel', referenceHeight: 651, standingHeight: 651 / .92,
    anatomicalScales: [1,651/654,651/652,651/652],
    frames: [[28,40,489,651,272,691],[569,37,492,654,814.5,691],[1111,39,493,652,1357,691],[1653,39,493,652,1899,691]] },
  satchelThrow: { sprite: 'ultimate-minor-attal-lancer', referenceHeight: 494,
    anatomicalScales: [1,1,494/496,494/487,494/485,494/486],
    frames: [[115,18,294,494,261.5,512],[534,19,379,494,755.5,513],[1129,19,308,496,1282.5,515],[99,522,407,487,254,1009],[608,523,398,485,764,1008],[1151,523,303,486,1302,1009]],
    hands: [null,[563,302],[1348,333],[454,726],null,null] },
  sausageThrow: { sprite: 'ultimate-minor-roussel-lancer', referenceHeight: 409,
    anatomicalScales: [1,409/408,409/406,409/407,409/410,1,409/411,409/410],
    frames: [[76,37,304,409,227.5,446],[476,38,339,408,653.5,446],[937,39,323,406,1098,445],[1375,39,364,407,1536.5,446],[54,456,338,410,222.5,866],[491,457,347,409,659,866],[938,456,333,411,1104,867],[1373,457,329,410,1537,867]],
    hands: [null,[500,174],[1215,240],[1692,220],null,[790,670],[1224,673],[1537,649]] },
  // Flûte de Durif : porter à la bouche, jouer en arrière, jouer penché, abaisser. Hauteur debout de sa planche.
  // Planche v3 : mêmes proportions que la base de Durif (la v2 avait la tête trop petite).
  flute: { sprite: 'ultimate-minor-durif-flute', standingHeight: 738, anatomicalScales: [1, 738/730, 1, 1],
    frames: [[12,15,350,738,145,753],[339,23,392,730,498.5,753],[751,46,399,707,836.5,753],[1156,15,324,738,1281,753]] },
  // Poudre de Macron : la sortir de la veste, gonfler les joues, souffler, s'épousseter les mains.
  powder: { sprite: 'ultimate-minor-macron-poudre', standingHeight: 701 * .94, // même tête qu'en garde
    frames: [[122,12,289,701,290,713],[648,15,344,698,783,713],[1128,32,473,681,1287,713],[1752,15,319,698,1887,713]] },
  // Ippon de Riner : saisir, tirer en pivotant, projeter, finir accroupi. La garde en kimono sert d'étalon.
  ippon: { sprite: 'ultimate-minor-riner-ippon', standingHeight: 657 * .8, // même tête qu'en costume
    frames: [[14,127,450,657,207.5,784],[432,146,378,641,602.5,787],[828,168,533,619,1031,787],[1295,307,479,481,1482,788]] },
  // Kimono : même carrure que la garde en costume et que la prise.
};

// Lézard de la flûte de Durif : repos, deux pas, surprise. Découpes mesurées, appui au centre du corps.
export const LIZARD_ATLAS = { sprite: 'ultimate-minor-lezard', referenceWidth: 353,
  frames: [[15,201,353,139,191.5,340],[398,187,349,154,572.5,341],[784,188,346,153,957,341],[1166,162,338,181,1335,343]] };

// Trois bouffées de poudre de Macron, de la plus serrée à la plus dissipée, puis la couronne d'étoiles des étourdis.
// À part des autres planches : ses grains sont dessinés depuis l'image entière. Dans `minorUltimateAtlases`, l'image
// serait libérée après découpe sur téléphone, et la dessiner arrêterait la partie.
export const POWDER_EFFECTS = { sprite: 'ultimate-minor-poudre-effets',
  frames: [[138,264,267,196],[623,214,383,296],[1126,175,463,374],[1677,223,447,277]] };

// Villepin devenu le Général : quatre poses (feuille, parle, bras levé, main sur le cœur) et son micro, détaché d'elles.
// À part, comme la poudre : dessinés depuis l'image entière. `head` aligne les quatre têtes, le micro ne bouge pas.
export const GENERAL_ATLAS = { sprite: 'ultimate-minor-villepin-general', standingHeight: 697, feet: 713,
  mic: [367, 150, 112, 559], center: 246,
  frames: [[96, 16, 273, 697], [625, 16, 300, 696], [1119, 16, 351, 696], [1700, 16, 302, 696]], head: [0, 529, 1070, 1610] };
