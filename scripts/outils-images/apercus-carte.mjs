// Aperçus flous des 18 tuiles de la carte, affichés tant que la vraie tuile n'est pas arrivée (carte-plate.js).
// À relancer après toute retouche d'une tuile : node scripts/outils-images/apercus-carte.mjs (demande ffmpeg).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const tiles = fileURLToPath(new URL('../../assets/images/carte/', import.meta.url));
const previews = fileURLToPath(new URL('../../assets/images/carte-apercus/', import.meta.url));
mkdirSync(previews, { recursive: true });
for (const name of readdirSync(tiles).filter(file => /^tuile-\d\d-.*\.png$/.test(file))) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${tiles}${name}`,
    '-vf', 'scale=160:90:flags=area,gblur=sigma=0.8', '-pix_fmt', 'rgb24', '-map_metadata', '-1',
    `${previews}${name.replace('tuile-', 'apercu-')}`]);
}
