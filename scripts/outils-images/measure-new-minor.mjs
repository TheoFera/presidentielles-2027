// Mesure les planches d'UN candidat sans style (pose de base + combat, déplacement, actions)
// et met à jour seulement son entrée dans minor-animation-data.js et minor-sprite-atlases.js.
// Les autres candidats gardent leurs mesures (dont les réglages faits à la main).
// Ses chutes (MINOR_KNOCKOUT_FILES) et sa garde (measure-minor-locomotion.mjs) suivent le même chemin.
// Usage : node scripts/outils-images/measure-new-minor.mjs durif
import { readFileSync, writeFileSync } from 'node:fs';
import { readPng } from '../lib/png.mjs';
import { measureMinorSprites } from './measure-minor-sprites.mjs';
import { MINOR_ANIMATION_FILES, MINOR_KNOCKOUT_FILES } from '../../src/presentation/personnages/minor-animation-sprites.js';
import { MINOR_SPRITES } from '../../src/presentation/personnages/minor-sprites.js';
import { additionalExtraAtlases } from '../../src/presentation/personnages/candidate-extra-atlases.js';
import { additionalCombatAtlases } from '../../src/presentation/personnages/candidate-combat-atlases.js';

const faction = process.argv[2];
// Une tenue d'ultime (riner_kimono) n'a pas de pose de base : seules ses planches sont mesurées.
if (!MINOR_ANIMATION_FILES[faction]) throw new Error(`Candidat inconnu ou planches non déclarées : ${faction}`);

const sheets = Object.fromEntries(Object.entries(MINOR_ANIMATION_FILES[faction]).map(([sheet, file]) => {
  const atlas = measureMinorSprites(readPng(file), { count: sheet === 'actions' ? 12 : 16, columns: 4, koFrames: sheet === 'actions' ? [8, 9, 10, 11] : [] });
  // Même calage que measure-minor-animations.mjs : comparé à la même pose de Philippe.
  const reference = sheet === 'combat' ? additionalCombatAtlases.philippe : additionalExtraAtlases.philippe[sheet];
  const referenceHeight = reference.referenceHeight || 340;
  atlas.referenceHeight = atlas.frames[0][3] * referenceHeight / reference.frames[0][3];
  atlas.widthScale = reference.frames[0][2] / referenceHeight * atlas.referenceHeight / atlas.frames[0][2];
  console.log(`${faction} · ${sheet} : ${atlas.frames.length} poses mesurées.`);
  return [sheet, atlas];
}));
if (MINOR_KNOCKOUT_FILES[faction]) {
  sheets.knockout = measureMinorSprites(readPng(MINOR_KNOCKOUT_FILES[faction]), { count: 5, columns: 5, koFrames: [1, 2, 3, 4] });
  console.log(`${faction} · chutes : ${sheets.knockout.frames.length} poses mesurées.`);
}
const base = MINOR_SPRITES[faction] ? measureMinorSprites(readPng(MINOR_SPRITES[faction]), { count: 1, columns: 1, koFrames: [] }) : null;

/** Remplace (ou ajoute) l'entrée `faction` de l'objet exporté, en gardant le reste du fichier tel quel. */
function patch(file, name, value) {
  const text = readFileSync(file, 'utf8');
  const start = text.indexOf(`export const ${name} = `);
  const head = text.slice(0, start + `export const ${name} = `.length);
  const json = text.slice(head.length).replace(/;\s*$/, '');
  const data = JSON.parse(json);
  data[faction] = value;
  writeFileSync(file, head + JSON.stringify(data, null, 2) + ';\n');
}
patch('src/presentation/personnages/minor-animation-data.js', 'MINOR_ANIMATION_DATA', sheets);
if (base) {
  patch('src/presentation/personnages/minor-sprite-atlases.js', 'MINOR_ATLASES', base);
  console.log(`${faction} : pose de base ${base.frames[0][2]} × ${base.frames[0][3]} px.`);
}
