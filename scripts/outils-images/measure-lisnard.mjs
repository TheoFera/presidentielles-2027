// Mesure les planches de David Lisnard (camp « philippe ») et remplace seulement leurs rectangles
// et points d'appui dans candidate-combat-atlases.js et candidate-extra-atlases.js.
// Les hauteurs de référence (échelle à l'écran) de l'ancien Philippe sont conservées.
// Usage : node scripts/outils-images/measure-lisnard.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { readPng } from '../lib/png.mjs';
import { measureMinorSprites } from './measure-minor-sprites.mjs';

const dir = 'assets/images/candidats/philippe';
const measure = (sheet, koFrames, folder = dir) => measureMinorSprites(readPng(`${folder}/lisnard-${sheet}-v1.png`), { count: 16, columns: 4, koFrames }).frames;
const compact = frames => frames.map((f, i) => `${i % 2 ? ' ' : '\n      '}[${f.join(',')}],`).join('');

const combatFile = 'src/presentation/personnages/candidate-combat-atlases.js';
let text = readFileSync(combatFile, 'utf8');
const head = 'export const additionalCombatAtlases = ';
const data = JSON.parse(text.slice(text.indexOf(head) + head.length).replace(/;\s*$/, ''));
data.philippe.frames = measure('combat', []);
writeFileSync(combatFile, text.slice(0, text.indexOf(head) + head.length) + JSON.stringify(data, null, 2) + ';\n');

const extraFile = 'src/presentation/personnages/candidate-extra-atlases.js';
text = readFileSync(extraFile, 'utf8');
for (const [sheet, ko] of [['actions', [11, 12, 13]], ['movement', []]]) {
  const start = text.indexOf(`sprite: 'character-philippe-${sheet}-v1'`);
  const open = text.indexOf('frames: [', start) + 'frames: ['.length, close = text.indexOf('\n    ]}', open);
  text = text.slice(0, open) + compact(measure(sheet, ko)) + text.slice(close);
}
writeFileSync(extraFile, text);

// Styles « Maire de Cannes » (philippe_notable) et « Président des maires » (philippe_europeiste).
const skinFile = 'src/presentation/personnages/skin-animation-data.js';
text = readFileSync(skinFile, 'utf8');
const skinHead = 'export const skinAtlasData = ';
const skins = JSON.parse(text.slice(text.indexOf(skinHead) + skinHead.length).replace(/;\s*$/, ''));
for (const [style, name] of [['philippe_notable', 'cannes'], ['philippe_europeiste', 'maires']]) {
  const skin = skins[style];
  for (const [atlas, sheet, ko] of [[skin.combat, 'combat', []], [skin.extras.movement, 'movement', []], [skin.extras.actions, 'actions', [11, 12, 13]]]) {
    atlas.sprite = `character-skin-lisnard-${name}-${sheet}-v1`;
    atlas.frames = measure(`${name}-${sheet}`, ko, `${dir}/styles`);
    delete atlas.clips;
  }
}
writeFileSync(skinFile, text.slice(0, text.indexOf(skinHead) + skinHead.length) + JSON.stringify(skins) + ';\n');
console.log('Lisnard : combat, déplacement et actions mesurés, styles compris.');
