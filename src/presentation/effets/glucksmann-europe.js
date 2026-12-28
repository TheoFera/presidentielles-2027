// Super Européiste de Glucksmann : planches calquées par Codex sur celles d'Édouard Philippe
// (mêmes 12 gestes que europe-v1 sans la rangée des anneaux, mêmes 8 pas de garde que europe-guard-v2).
// Rectangles et points d'appui mesurés sur les PNG ; découpe isolée car les capes se touchent d'une case à l'autre.
export const glucksmannEuropeAtlas = { sprite: 'ultimate-europe-glucksmann-v1', isolated: true, referenceHeight: 351,
  frames: [[23,5,273,351,173,356],[369,5,277,350,518,355],[731,5,245,349,861.5,354],[1048,40,354,315,1090,355],[20,362,293,348,168.5,710],[345,362,376,348,524.5,710],[750,360,233,348,863.5,708],[1056,361,355,348,1211.5,709],[7,714,334,354,187.5,1068],[357,727,357,342,435,1069],[725,715,292,299,892,1014],[1055,748,384,246,1250,994]] };
export const glucksmannEuropeGuardAtlas = { sprite: 'character-ultimate-europe-glucksmann-guard-v1', isolated: true, referenceHeight: 427,
  frames: [[37,12,365,427,233.5,439],[475,12,371,428,677,440],[906,12,399,428,1111,440],[1348,15,361,426,1548.5,441],[27,453,378,415,237,868],[485,453,323,416,670.5,869],[917,454,330,416,1121,870],[1358,453,383,416,1561.5,869]] };
/** Planche de super-héros du candidat : Glucksmann a la sienne, les autres gardent celle de Philippe. */
export const europeSheet = entity => entity?.faction_id === 'glucksmann' ? 'europe_glucksmann' : 'europe';
