import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../scripts/game-config.mjs';
import { GameSimulation } from '../src/simulation/game-simulation.js';
import { ringDelta } from '../src/simulation/world.js';
import { plateSignFrame, deferredPlateTiles, plateAssetIds, platePreviewIds, plateAssets, platePreviewAssets, drawPlateWorld } from '../src/presentation/carte/carte-plate.js';
import { readPng } from '../scripts/lib/png.mjs';

test('Les textes des devantures restaurées restent dans leurs panneaux peints, au zoom et sur la boucle', () => {
  const { state } = new GameSimulation(structuredClone(config), 42);
  const tiles = new Map([
    ['paris_b', readPng(new URL('../assets/images/carte/tuile-02-paris-b.png', import.meta.url))],
    ['banlieue_b', readPng(new URL('../assets/images/carte/tuile-05-banlieue-b.png', import.meta.url))],
    ['periurbain_b', readPng(new URL('../assets/images/carte/tuile-08-periurbain-b.png', import.meta.url))],
    ['campagne_a', readPng(new URL('../assets/images/carte/tuile-10-campagne-a.png', import.meta.url))],
    ['retraites_b', readPng(new URL('../assets/images/carte/tuile-14-retraites-b.png', import.meta.url))],
    ['retraites_c', readPng(new URL('../assets/images/carte/tuile-15-retraites-c.png', import.meta.url))],
    ['riches_a', readPng(new URL('../assets/images/carte/tuile-16-riches-a.png', import.meta.url))],
    ['riches_b', readPng(new URL('../assets/images/carte/tuile-17-riches-b.png', import.meta.url))],
    ['riches_c', readPng(new URL('../assets/images/carte/tuile-18-riches-c.png', import.meta.url))],
  ]);
  for (const id of ['site:paris_b', 'site:banlieue_b', 'site:periurbain_b', 'site:campagne_a', 'site:retraites_b', 'site:retraites_b:institut_sondage', 'site:retraites_c', 'site:riches_a', 'site:riches_b', 'site:riches_c', 'site:riches_c:institut_sondage']) {
    const building = state.buildings.find(b => b.site_id === id);
    const zone = state.world.subzones.find(z => z.id === building.subzone_id);
    const image = tiles.get(zone.id), position = building.x;
    for (const k of [0.5, 1.25]) {
      const pixelsPerUnit = k * 1920 / zone.width;
      const renderer = {
        fixedWorldState: state, metrics: { groundY: 700, pixelsPerUnit },
        screenX: x => 400 + ringDelta(1, x, state.world.length) * pixelsPerUnit,
      };
      const frame = plateSignFrame(renderer, building);
      const x = (frame.x - renderer.screenX(zone.center - zone.width / 2)) / k;
      const y = 1004 + (frame.y - renderer.metrics.groundY) / k;
      // Échantillonne la vraie peinture : un ancien placement tombe dans la vitrine.
      for (const offset of [-0.25, 0, 0.25]) {
        const px = Math.round(x + frame.w / k * offset), py = Math.round(y);
        const p = (py * image.width + px) * 4;
        assert.ok(image.data[p] > 200 && image.data[p + 1] > 180 && image.data[p + 2] > 130,
          `${id} : texte hors du panneau crème (${px}, ${py})`);
        assert.equal(image.data[p + 3], 255);
      }
      assert.equal(frame.painted, true);
      assert.equal(building.x, position, 'La restauration ne déplace pas le site de gameplay');
    }
  }
});

test('Les autres bâtiments conservent leur placement de panneau habituel', () => {
  const { state } = new GameSimulation(structuredClone(config), 42);
  const building = state.buildings.find(b => b.site_id === 'site:paris_a');
  const zone = state.world.subzones.find(z => z.id === building.subzone_id);
  const renderer = {
    fixedWorldState: state, metrics: { groundY: 700, pixelsPerUnit: 1920 / zone.width },
    screenX: x => x * 10,
  };
  assert.deepEqual(plateSignFrame(renderer, building), {
    x: renderer.screenX(building.x), y: 482, w: 220, h: 44, painted: true,
  });
});

test('Au lancement, seules les tuiles du départ et de ses voisines sont attendues ; les autres suivent, des plus proches aux plus lointaines', () => {
  const { world } = new GameSimulation(structuredClone(config), 42).state;
  const later = deferredPlateTiles(world, world.subzones[0].center);
  assert.deepEqual(plateAssetIds().filter(id => !later.includes(id)), ['plate-01', 'plate-02', 'plate-03', 'plate-17', 'plate-18']);
  assert.equal(later.length, 13);
  assert.deepEqual(later.slice(0, 2).sort(), ['plate-04', 'plate-16']);
  assert.equal(later.at(-1), 'plate-10');
  // Bord de la boucle : la dernière sous-zone a pour voisines les premières.
  const end = deferredPlateTiles(world, world.length - 0.1);
  for (const id of ['plate-16', 'plate-17', 'plate-18', 'plate-01', 'plate-02']) assert.ok(!end.includes(id));
});

test('Chaque tuile a son aperçu flou, attendu par l’écran de chargement', () => {
  const { world } = new GameSimulation(structuredClone(config), 42).state;
  const later = deferredPlateTiles(world, world.subzones[0].center);
  plateAssetIds().forEach((id, index) => {
    const preview = platePreviewIds()[index];
    assert.equal(platePreviewAssets[preview].file.split('/').at(-1).replace('apercu-', 'tuile-'), plateAssets[id].file.split('/').at(-1));
    const image = readPng(new URL(platePreviewAssets[preview].file));
    assert.deepEqual([image.width, image.height], [160, 90]);
    assert.ok(!later.includes(preview));
  });
});

test('Une tuile absente est remplacée par son aperçu et redemandée ; ses voisines restent nettes', () => {
  const { state } = new GameSimulation(structuredClone(config), 42), zone = state.world.subzones[4];
  const drawn = [], asked = [];
  const ctx = { save() {}, restore() {}, fillRect() {}, drawImage(image) { drawn.push(`${image.id}:${this.imageSmoothingEnabled}`); } };
  const renderer = { ctx, width: 1000, height: 1080, cameraX: zone.start,
    metrics: { anchorX: 500, groundY: 1004, pixelsPerUnit: 80 },
    assets: { get: id => id === 'plate-05' ? null : { id, width: 160, height: 90 }, load: async id => { asked.push(id); } } };
  drawPlateWorld(renderer, state);
  assert.deepEqual([...new Set(drawn)], ['plate-04:false', 'plate-preview-05:true']);
  assert.deepEqual(asked, ['plate-05']);
});
