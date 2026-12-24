// Planche de contrôle : toutes les poses des nouveaux candidats dessinées à l'échelle du jeu, pieds alignés,
// avec la hauteur de la garde en repère. Sortie : artifacts/ultimes-mineurs/tailles-<candidat>.png.
// Chrome : CAMPAIGN_TEST_NODE_MODULES, CAMPAIGN_TEST_URL. Argument : durif, riner, macron ou lisnard.
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.CAMPAIGN_TEST_NODE_MODULES ? path.join(process.env.CAMPAIGN_TEST_NODE_MODULES, 'playwright') : 'playwright');
const who = process.argv[2] || 'riner';
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1800, height: 1000 } });
  await page.route('**/tailles-review', r => r.fulfill({ contentType: 'text/html', body: '<html><body style="margin:0"></body></html>' }));
  await page.goto((process.env.CAMPAIGN_TEST_URL || 'http://localhost:2027') + '/tailles-review');
  const data = await page.evaluate(async who => {
    const load = p => import(p);
    const [{ visualManifest }, art, loco, anim, karcher, scarf, ult, skins, scale] = await Promise.all([
      load('/src/presentation/rendu/visual-manifest.js'), load('/src/presentation/effets/minor-ultimate-art.js'),
      load('/src/presentation/personnages/minor-locomotion-sprites.js'), load('/src/presentation/personnages/minor-animation-sprites.js'),
      load('/src/presentation/effets/karcher.js'), load('/src/presentation/effets/scarf-transition.js'),
      load('/src/presentation/effets/ultimate-sprite-data.js'), load('/src/presentation/personnages/skin-animation-atlases.js'),
      load('/src/presentation/personnages/character-scale.js')]);
    const files = { ...visualManifest, ...art.minorUltimateAssets, ...loco.minorLocomotionAssets, ...anim.minorCorrectionAssets };
    for (const [faction, sheets] of Object.entries(anim.MINOR_ANIMATION_FILES)) for (const [sheet, file] of Object.entries(sheets)) files[anim.minorAnimationId(faction, sheet)] = { file: '/' + file };
    const atlases = [];
    const walk = (name, value, depth = 0) => {
      if (!value || typeof value !== 'object' || depth > 4) return;
      if (Array.isArray(value.frames) && typeof value.sprite === 'string') atlases.push({ name, atlas: value });
      for (const [k, v] of Object.entries(value)) if (k !== 'frames') walk(`${name}.${k}`, v, depth + 1);
    };
    walk('combat', anim.minorCombatAtlases); walk('extras', anim.minorExtraAtlases); walk('ultimes', art.minorUltimateAtlases);
    walk('karcher', karcher.karcherAtlas); walk('echarpe-retrait', scarf.scarfTransitionAtlas); walk('ultimes-styles', ult.ultimateAtlases);
    walk('styles', skins.skinAnimationAtlases);
    const pattern = who === 'lisnard' ? /lisnard|karcher/ : new RegExp(who);
    const list = atlases.filter(({ atlas }) => pattern.test(files[atlas.sprite]?.file || files[atlas.sprite] || '') && !/europeiste/.test(atlas.sprite));
    const H = 90, cellW = 70, perRow = 24, rowH = 150;
    const total = list.reduce((n, { atlas }) => n + atlas.frames.length, 0);
    const canvas = document.createElement('canvas'); canvas.width = perRow * cellW + 20; canvas.height = Math.ceil(total / perRow) * rowH + 20;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#e8dfca'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    let n = 0; const labels = [];
    for (const { name, atlas } of list) {
      const img = new Image(); img.src = files[atlas.sprite].file || files[atlas.sprite]; await img.decode();
      atlas.frames.forEach((_, i) => {
        const col = n % perRow, row = Math.floor(n / perRow), x = 10 + col * cellW + cellW / 2, ground = 10 + row * rowH + rowH - 20;
        // Repère : hauteur d'un personnage debout dans le jeu.
        ctx.strokeStyle = '#c0392b55'; ctx.beginPath(); ctx.moveTo(x - cellW / 2, ground - H * scale.CHARACTER_HEIGHT_RATIO); ctx.lineTo(x + cellW / 2, ground - H * scale.CHARACTER_HEIGHT_RATIO); ctx.stroke();
        ctx.save(); ctx.translate(x, ground); scale.drawCharacterAtlasFrame(ctx, img, atlas, i, scale.characterFrameScale(atlas, i, H)); ctx.restore();
        ctx.fillStyle = '#333'; ctx.font = '9px sans-serif'; ctx.fillText(`${name.replace(/^(extras|combat|ultimes|styles)\.?/, '').slice(-14)} ${i}`, x - cellW / 2 + 2, ground + 12);
        n++;
      });
    }
    return canvas.toDataURL('image/png');
  }, who);
  const out = path.resolve('artifacts/ultimes-mineurs'); await mkdir(out, { recursive: true });
  await writeFile(path.join(out, `tailles-${who}.png`), Buffer.from(data.split(',')[1], 'base64'));
  console.log(`Planche : artifacts/ultimes-mineurs/tailles-${who}.png`);
} finally { await browser.close(); }
