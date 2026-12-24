// Contrôle des découpes des nouveaux candidats (Durif, Riner, Macron, Lisnard) : signale toute figure
// coupée par le bord de son rectangle (bras, pied tranchés), et toute pose dont la tête affichée en jeu
// n'a pas la même taille que dans les autres poses du même candidat (écart de plus de 12 %).
// Chrome : CAMPAIGN_TEST_NODE_MODULES, CAMPAIGN_TEST_URL. Code de sortie 1 si un défaut est trouvé.
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CAMPAIGN_TEST_NODE_MODULES ? path.join(process.env.CAMPAIGN_TEST_NODE_MODULES, 'playwright') : 'playwright');
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
let problems;
try {
  const page = await browser.newPage();
  await page.route('**/decoupes-review', r => r.fulfill({ contentType: 'text/html', body: '<html><body></body></html>' }));
  await page.goto((process.env.CAMPAIGN_TEST_URL || 'http://localhost:2027') + '/decoupes-review');
  problems = await page.evaluate(async ([pattern, verbose]) => {
    const load = p => import(p);
    const [{ visualManifest }, art, loco, anim, karcher, scarf, ult, skins, minorSprites] = await Promise.all([
      load('/src/presentation/rendu/visual-manifest.js'), load('/src/presentation/effets/minor-ultimate-art.js'),
      load('/src/presentation/personnages/minor-locomotion-sprites.js'), load('/src/presentation/personnages/minor-animation-sprites.js'),
      load('/src/presentation/effets/karcher.js'), load('/src/presentation/effets/scarf-transition.js'),
      load('/src/presentation/effets/ultimate-sprite-data.js'), load('/src/presentation/personnages/skin-animation-atlases.js'),
      load('/src/presentation/personnages/minor-sprites.js')]);
    const { characterFrameScale } = await import('/src/presentation/personnages/character-scale.js');
    const heads = [];
    const files = { ...visualManifest, ...art.minorUltimateAssets, ...loco.minorLocomotionAssets, ...anim.minorCorrectionAssets };
    for (const [faction, sheets] of Object.entries(anim.MINOR_ANIMATION_FILES)) for (const [sheet, file] of Object.entries(sheets)) files[anim.minorAnimationId(faction, sheet)] = { file: '/' + file };
    const fileOf = id => files[id]?.file || files[id];
    const atlases = [];
    const walk = (name, value, depth = 0) => {
      if (!value || typeof value !== 'object' || depth > 4) return;
      if (Array.isArray(value.frames) && typeof value.sprite === 'string') atlases.push({ name, ...value });
      for (const [k, v] of Object.entries(value)) if (k !== 'frames') walk(`${name}.${k}`, v, depth + 1);
    };
    walk('ultimes', art.minorUltimateAtlases); walk('locomotion', loco.minorLocomotionAtlases); walk('combat', anim.minorCombatAtlases);
    walk('extras', anim.minorExtraAtlases); walk('karcher', karcher.karcherAtlas); walk('echarpe-retrait', scarf.scarfTransitionAtlas);
    walk('ultimes-styles', ult.ultimateAtlases); walk('styles', skins.skinAnimationAtlases);
    const wanted = new RegExp(pattern);
    const images = new Map(), found = [];
    for (const atlas of atlases) {
      const file = fileOf(atlas.sprite);
      if (!file || !wanted.test(file)) continue;
      if (!images.has(file)) {
        const img = new Image(); img.src = file; await img.decode();
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0);
        images.set(file, { w: c.width, h: c.height, a: ctx.getImageData(0, 0, c.width, c.height).data });
      }
      const { w, h, a } = images.get(file), alpha = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : a[(y * w + x) * 4 + 3];
      atlas.frames.forEach(([sx, sy, sw, sh], index) => {
        sx = Math.round(sx); sy = Math.round(sy); sw = Math.round(sw); sh = Math.round(sh);
        // Plus grande tache opaque du rectangle = la figure dessinée.
        const label = new Int32Array(sw * sh).fill(-1), sizes = [];
        for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
          if (label[y * sw + x] >= 0 || alpha(sx + x, sy + y) < 40) continue;
          const id = sizes.length, stack = [y * sw + x]; label[y * sw + x] = id; let size = 0;
          while (stack.length) {
            const p = stack.pop(), px = p % sw, py = (p - px) / sw; size++;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
              const nx = px + dx, ny = py + dy, q = ny * sw + nx;
              if (nx < 0 || ny < 0 || nx >= sw || ny >= sh || label[q] >= 0 || alpha(sx + nx, sy + ny) < 40) continue;
              label[q] = id; stack.push(q);
            }
          }
          sizes.push(size);
        }
        const main = sizes.indexOf(Math.max(...sizes));
        const solid = (x, y, dx, dy) => [0, 1, 2].every(n => alpha(x + dx * n, y + dy * n) >= 160);
        // Bord coupé : la figure touche le bord et continue juste derrière, hors du rectangle.
        let cut = { gauche: 0, droite: 0, haut: 0, bas: 0 };
        for (let y = 0; y < sh; y++) {
          if (label[y * sw] === main && solid(sx - 1, sy + y, -1, 0)) cut.gauche++;
          if (label[y * sw + sw - 1] === main && solid(sx + sw, sy + y, 1, 0)) cut.droite++;
        }
        for (let x = 0; x < sw; x++) {
          if (label[x] === main && solid(sx + x, sy - 1, 0, -1)) cut.haut++;
          if (label[(sh - 1) * sw + x] === main && solid(sx + x, sy + sh, 0, 1)) cut.bas++;
        }
        const edges = Object.entries(cut).filter(([, n]) => n > 2).map(([side, n]) => `${side} ${n} px`);
        // Taille de la tête : largeur du crâne un peu sous son sommet, à l'échelle du jeu (bras levés ignorés :
        // on prend la plage opaque continue qui contient le milieu du crâne).
        if (sh > sw * 1.05) {
          const k = characterFrameScale(atlas, index, 100);
          let top = 0; const any = y => { for (let x = 0; x < sw; x++) if (label[y * sw + x] === main) return x; return -1; };
          while (top < sh && any(top) < 0) top++;
          const y = Math.min(sh - 1, top + Math.round(9 / k));
          let left = any(top), right = left; while (right < sw && label[top * sw + right] === main) right++;
          let x0 = Math.round((left + right) / 2), x1 = x0;
          while (x0 > 0 && label[y * sw + x0 - 1] === main) x0--;
          while (x1 < sw - 1 && label[y * sw + x1 + 1] === main) x1++;
          heads.push({ who: file.split('/').pop().replace(/[-_].*/, ''), where: `${atlas.name} [${index}] ${file.split('/').pop()}`, head: (x1 - x0 + 1) * k });
        }
        if (edges.length) found.push(`${atlas.name} [${index}] ${file.split('/').pop()} : figure coupée (${edges.join(', ')})`);
      });
    }
    for (const who of new Set(heads.map(h => h.who))) {
      const list = heads.filter(h => h.who === who), sorted = list.map(h => h.head).sort((a, b) => a - b), median = sorted[sorted.length >> 1];
      // Rapport médian de chaque planche à la taille habituelle (CHECK_VERBOSE=1).
      if (verbose) for (const name of new Set(list.map(h => h.where.replace(/ \[\d+\].*/, '')))) {
        const r = list.filter(h => h.where.startsWith(name + ' [')).map(h => h.head / median).sort((a, b) => a - b);
        found.push(`  ${who} · ${name} : ${Math.round(r[r.length >> 1] * 100)} %`);
      }
      for (const h of list) if (Math.abs(h.head / median - 1) > .12) found.push(`${h.where} : tête affichée à ${Math.round(h.head / median * 100)} % de la taille habituelle de ${who}`);
    }
    return { checked: atlases.filter(a => wanted.test(fileOf(a.sprite) || '')).reduce((n, a) => n + a.frames.length, 0), found };
  }, [process.env.CHECK_PATTERN || 'durif|riner|macron|lisnard|karcher', !!process.env.CHECK_VERBOSE]);
} finally { await browser.close(); }
console.log(`${problems.checked} découpes contrôlées.`);
for (const line of problems.found) console.log(line);
if (problems.found.length) process.exitCode = 1;
