// Accords et voix : les candidates du jeu. Une nouvelle candidate s'ajoute ici.
const WOMEN = ['le_pen', 'arthaud', 'brigitte'];
export const candidateGender = faction => WOMEN.includes(faction) ? 'f' : 'h';
