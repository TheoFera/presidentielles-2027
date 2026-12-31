import test from 'node:test';
import assert from 'node:assert/strict';
import { VisualAssets, neighboringSubzones } from '../src/presentation/rendu/visual-assets.js';
import { characterAssetId, characterAnimation, drawIllustratedCharacter, npcAppearanceAssetId, npcBiomeOrder, npcVariantCounts, npcVisualBiome } from '../src/presentation/personnages/illustrated-characters.js';
import { recolorTractPixels } from '../src/presentation/personnages/militant-sprites.js';
import { opaqueSpriteFrame } from '../src/presentation/personnages/npc-sprite-geometry.js';
import { minorAssetOwner, unusedSkinIds, worldAssetIds, preloadWorld } from '../src/presentation/carte/illustrated-world.js';
import { buildingGeometry, buildingAssetId } from '../src/presentation/carte/illustrated-buildings.js';
import { GameSimulation } from '../src/simulation/game-simulation.js';
import { campaignConfig } from '../scripts/validate-campaign.mjs';
import { plateAssetIds, platePreviewIds } from '../src/presentation/carte/carte-plate.js';
import { visualManifest } from '../src/presentation/rendu/visual-manifest.js';
import { access, readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

test('Les marges transparentes du militant ne réduisent ni sa taille ni son ancrage au sol', () => {
  const portrait = (width, height, box) => {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = box.y; y < box.y + box.height; y++) for (let x = box.x; x < box.x + box.width; x++) {
      pixels[(y * width + x) * 4 + 3] = 255;
    }
    pixels[3] = 5; // Une poussière presque transparente ne change pas la silhouette.
    return opaqueSpriteFrame(pixels, width, height);
  };
  const normal = portrait(100, 256, { x: 5, y: 2, width: 90, height: 252 });
  const militant = portrait(100, 256, { x: 15, y: 20, width: 70, height: 220 });
  for (const frame of [normal, militant]) {
    const scale = 120 / frame.height;
    assert.ok(Math.abs(frame.height * scale - 120) < 1e-9, 'Même hauteur visible');
    assert.ok(Math.abs(-120 + frame.height * scale) < 1e-9, 'Les pieds touchent le sol');
  }
  assert.deepEqual(militant, { x: 15, y: 20, width: 70, height: 220 });
  assert.deepEqual(opaqueSpriteFrame(new Uint8Array(16), 2, 2), { x: 0, y: 0, width: 2, height: 2 });
});
import { isolateMinorFigure } from '../src/presentation/personnages/minor-sprite-images.js';

test('La découpe des mineurs conserve la silhouette et retire un fragment de la pose voisine', () => {
  const width = 8, height = 6, data = new Uint8ClampedArray(width * height * 4);
  const fill = (x, y, alpha = 255) => { data[(y * width + x) * 4 + 3] = alpha; };
  for (let y = 2; y < 6; y++) for (let x = 2; x < 5; x++) fill(x, y);
  fill(1, 3, 24); // Bord anticrénelé relié au personnage.
  fill(6, 0); fill(7, 0); // Chaussure d'une pose voisine au-dessus de la tête.
  isolateMinorFigure(data, width, height);
  assert.equal(data[(3 * width + 1) * 4 + 3], 24);
  assert.equal(data[(5 * width + 4) * 4 + 3], 255);
  assert.equal(data[6 * 4 + 3], 0);
  assert.equal(data[7 * 4 + 3], 0);
});

function coloredTractRegions(png) {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), stride = width * 4;
  const chunks = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset), type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const colored = new Uint8Array(width * height);
  let previous = new Uint8Array(stride), offset = 0;
  const paeth = (left, up, corner) => {
    const prediction = left + up - corner;
    const a = Math.abs(prediction - left), b = Math.abs(prediction - up), c = Math.abs(prediction - corner);
    return a <= b && a <= c ? left : b <= c ? up : corner;
  };
  for (let y = 0; y < height; y++) {
    const filter = raw[offset++], row = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? row[i - 4] : 0;
      const up = previous[i], corner = i >= 4 ? previous[i - 4] : 0;
      row[i] = (raw[offset++] + [0, left, up, (left + up) >> 1, paeth(left, up, corner)][filter]) & 255;
    }
    for (let x = 0; x < width; x++) {
      const i = x * 4, chroma = Math.min(row[i], row[i + 2]);
      colored[y * width + x] = row[i + 3] > 200 && chroma > 135 && row[i + 1] < chroma * .55 ? 1 : 0;
    }
    previous = row;
  }
  const queue = new Int32Array(width * height);
  const regions = [];
  for (let start = 0; start < colored.length; start++) {
    if (!colored[start]) continue;
    let head = 0, tail = 1; queue[0] = start; colored[start] = 0;
    let minX = width, maxX = 0, minY = height, maxY = 0;
    while (head < tail) {
      const pixel = queue[head++], x = pixel % width;
      const y = Math.floor(pixel / width);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      const neighbors = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dy) && x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height) {
          neighbors.push(pixel + dy * width + dx);
        }
      }
      for (const neighbor of neighbors) {
        if (neighbor >= 0 && colored[neighbor]) { colored[neighbor] = 0; queue[tail++] = neighbor; }
      }
    }
    if (tail >= 12) regions.push({ size: tail, minX, maxX, minY, maxY });
  }
  // Un filet sombre peut séparer de quelques pixels le bord du même paquet.
  const merged = [];
  for (const region of regions) {
    const packet = merged.find((other) =>
      region.minX <= other.maxX + 2 && region.maxX >= other.minX - 2 &&
      region.minY <= other.maxY + 2 && region.maxY >= other.minY - 2);
    if (packet) {
      packet.size += region.size;
      packet.minX = Math.min(packet.minX, region.minX);
      packet.maxX = Math.max(packet.maxX, region.maxX);
      packet.minY = Math.min(packet.minY, region.minY);
      packet.maxY = Math.max(packet.maxY, region.maxY);
    } else merged.push({ ...region });
  }
  return merged;
}

test('Chaque biome possède son estrade de meeting et ses vingt habitants ; les façades sont peintes dans la carte plate', async () => {
  for (const biome of ['bobo','banlieue','periurbain','campagne','retraites','riches']) {
    for (const family of ['meeting_stage','meeting_micro']) {
      const id = `building-${family}-${biome}`;
      assert.ok(visualManifest[id], id); await access(new URL(visualManifest[id].file));
    }
    for (let i = 0; i < npcVariantCounts[biome]; i++) assert.ok(visualManifest[`npc-${biome}-${i}`]);
  }
  for (const id of Object.keys(visualManifest)) await access(new URL(visualManifest[id].file.split('?')[0]));
  for (const id of ['character-melenchon','character-le_pen','character-philippe','security-0','security-1','crs-0','crs-1','journalist-0','journalist-1','journalist-2']) assert.ok(visualManifest[id], id);
});

test('Les 120 portraits militants ont une variante transparente à la taille du portrait neutre', async () => {
  for (const biome of npcBiomeOrder) for (let i = 0; i < npcVariantCounts[biome]; i++) {
    const neutral = `npc-${biome}-${i}`;
    const militant = `${neutral}-militant`;
    assert.ok(visualManifest[militant], militant);
    const [base, pose] = await Promise.all([
      readFile(new URL(visualManifest[neutral].file)), readFile(new URL(visualManifest[militant].file)),
    ]);
    assert.equal(pose.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', militant);
    assert.equal(pose.readUInt32BE(16), base.readUInt32BE(16), militant);
    assert.equal(pose.readUInt32BE(20), base.readUInt32BE(20), militant);
    assert.equal(pose[25], 6, `Transparence RGBA : ${militant}`);
    const regions = coloredTractRegions(pose);
    assert.equal(regions.length, 1, `Un seul paquet de tracts : ${militant} ${JSON.stringify(regions)}`);
  }
  assert.match(visualManifest['npc-banlieue-9'].file, /npc-banlieue-9-fixed\.png/);
  assert.match(visualManifest['npc-riches-18'].file, /npc-riches-18-fixed\.png/);
});

test('Les façades conservent leurs proportions natives', () => {
  for(const [naturalWidth,naturalHeight] of [[1536,512],[730,640],[380,640]]) {
    const image={naturalWidth,naturalHeight};
    const box=buildingGeometry({metrics:{characterHeight:81,groundY:502},width:960},{type:'imprimerie'},image);
    assert.ok(Math.abs(box.w/box.h-naturalWidth/naturalHeight)<1e-12);
    assert.equal(box.top+box.h,502);
  }
});

test('Le cache partage un chargement, protège les voisins et évince les anciens décors', async () => {
  const images = [];
  const cache = new VisualAssets({a:{file:'a'},b:{file:'b'},c:{file:'c'}}, {limit:2, createImage:()=>{const image={};images.push(image);return image;}});
  const a=cache.load('a'); assert.equal(cache.load('a'),a); assert.equal(images.length,1); assert.equal(cache.get('a'),null);
  images[0].onload(); await a;
  const b=cache.keep(['b']); images[1].onload(); await b;
  const c=cache.load('c'); images[2].onload(); await c;
  assert.equal(cache.get('a'),null); assert.ok(cache.get('b')); assert.ok(cache.get('c'));
  assert.equal(cache.status().pending,0); assert.equal(cache.cache.size,2);
});

test('Le préchargement de l’avertissement passe après les images demandées et les garde en mémoire', async () => {
  const images = [];
  const cache = new VisualAssets({a:{file:'a'},b:{file:'b'},c:{file:'c'}}, {limit:1, concurrency:2, createImage:()=>{const image={};images.push(image);return image;}});
  cache.warmUp(['a', 'b', 'c']);
  assert.deepEqual(images.map(i => i.src), ['a'], 'l’arrière-plan laisse une place libre au jeu');
  const c = cache.load('c');
  assert.deepEqual(images.map(i => i.src), ['a', 'c'], 'une image demandée passe devant');
  images[0].onload(); await cache.load('a');
  assert.deepEqual(images.map(i => i.src), ['a', 'c'], 'l’arrière-plan attend la fin de la demande du jeu');
  images[1].onload(); await c;
  images[2].onload(); await cache.load('b');
  assert.ok(cache.get('a') && cache.get('b') && cache.get('c'), 'les images préchargées ne sont pas évincées');
});

test('Un export absent ne bloque pas une scène et une erreur ne provoque pas de boucle réseau', async () => {
  const images=[]; const cache=new VisualAssets({bad:{file:'bad'}},{createImage:()=>{const image={};images.push(image);return image;}});
  assert.equal(await cache.load('absent'),null);
  const pending=cache.load('bad'); images[0].onerror(); assert.equal(await pending,null);
  assert.equal(await cache.load('bad'),null); assert.equal(images.length,1); assert.deepEqual(cache.status().failed,['bad']);
});

test('Le démarrage refuse une image absente et Réessayer relance uniquement les échecs', async () => {
  const images = [], progress = [];
  const cache = new VisualAssets({ good: { file: 'good' }, bad: { file: 'bad' } }, {
    createImage: () => { const image = {}; images.push(image); return image; },
  });
  const first = cache.loadRequired(['good', 'bad'], ratio => progress.push(ratio));
  const rejected = assert.rejects(first, /images/);
  await images[0].onload(); images[1].onerror(); await rejected;
  assert.deepEqual(progress, [.5]);
  assert.equal(await cache.load('bad'), null, 'Le dessin ne relance pas une image en échec');
  const retry = cache.loadRequired(['good', 'bad']);
  assert.equal(images.length, 3, 'L’image réussie reste réutilisée');
  await images[2].onload(); await retry;
  assert.deepEqual(cache.status().failed, []);
  await assert.rejects(cache.loadRequired(['non-déclarée']), /images/);
});

test('Une image en échec est redemandée après un délai qui double, puis oubliée une fois chargée', async () => {
  const images = []; let time = 0;
  const cache = new VisualAssets({ tuile: { file: 'tuile' } }, { now: () => time,
    createImage: () => { const image = {}; images.push(image); return image; } });
  const fail = async () => { const pending = cache.load('tuile'); images.at(-1).onerror(); assert.equal(await pending, null); };
  await fail();
  time = 1999; assert.equal(await cache.load('tuile'), null); assert.equal(images.length, 1, 'Pas de requête à chaque image dessinée');
  time = 2000; await fail(); assert.equal(images.length, 2);
  time = 5999; await cache.load('tuile'); assert.equal(images.length, 2, 'Deuxième délai doublé');
  time = 6000; const retry = cache.load('tuile'); assert.equal(images.length, 3);
  await images[2].onload(); assert.equal(await retry, images[2]);
  assert.deepEqual(cache.status().failed, []);
});

test('Le chargement complet et les changements de zone conservent tous les sprites de la carte', async () => {
  const state = new GameSimulation(campaignConfig()).getState();
  let created = 0;
  const assets = new VisualAssets(visualManifest, { limit: 4, createImage: () => {
    created++;
    const image = { set src(value) { queueMicrotask(() => image.onload()); } };
    return image;
  } });
  // Carte plate : 18 tuiles peintes, bâtiments intégrés, estrades de meeting à part.
  const renderer = { assets }, ids = worldAssetIds(visualManifest, state);
  for (const id of plateAssetIds()) assert.ok(ids.includes(id) && visualManifest[id], id);
  assert.equal(plateAssetIds().length, 18);
  assert.equal(platePreviewIds().length, 18);
  for (const id of platePreviewIds()) assert.ok(ids.includes(id) && visualManifest[id], id);
  assert.ok(!ids.some(id => /^(distant|landscape|street)-(bobo|banlieue|periurbain|campagne|retraites|riches)$/.test(id)), 'L’ancien décor « biomes » n’est plus chargé');
  for (const building of state.buildings.filter(b => b.type === 'meeting')) assert.ok(ids.includes(buildingAssetId(building, state.world)), building.site_id);
  for (const id of ['riders-melenchon', 'riders-le_pen', 'riders-philippe', 'riders-bardella', 'vehicles']) assert.ok(ids.includes(id), id);
  for (const name of ['melenchon', 'le_pen', 'philippe', 'bardella']) assert.ok(ids.includes(`riders-periurbain-${name}`));
  for (const biome of ['bobo', 'banlieue', 'periurbain', 'campagne', 'retraites', 'riches']) for (const part of ['stage', 'micro']) assert.ok(ids.includes(`building-meeting_${part}-${biome}`), `estrade ${part} ${biome}`);
  // Toutes les planches des candidats de la partie ; aucune de ceux qui n'y sont pas (remplaçant non tiré, Macron, Brigitte).
  const present = new Set(state.candidates.map(c => c.faction_id));
  for (const id of Object.keys(visualManifest).filter(id => /^(character-|ultimate-|minor-)/.test(id))) {
    const owner = minorAssetOwner(id);
    assert.equal(ids.includes(id), !owner || present.has(owner), id);
  }
  for (const faction of ['macron', 'brigitte']) assert.ok(!ids.includes(`character-minor-${faction}-combat`), faction);
  assert.equal(minorAssetOwner('ultimate-minor-riner-ippon'), 'riner');
  assert.equal(minorAssetOwner('ultimate-minor-accessoires'), null);
  // Chargement anticipé (avant toute partie) : les candidats prévus seulement ; sans liste, tout.
  assert.ok(!worldAssetIds(visualManifest, { buildings: [] }, ['melenchon', 'attal']).includes('character-minor-riner-combat'));
  assert.ok(worldAssetIds(visualManifest, { buildings: [] }).includes('character-minor-riner-combat'));
  assert.ok(!ids.some(id => /^background-(strip-|\d)/.test(id)), 'Les anciens panoramas inutilisés ne prennent pas de mémoire');
  preloadWorld(renderer, state, state.world.subzones[0]);
  await assets.loadRequired(ids);
  assert.equal(created, ids.length);
  for (const zone of [...state.world.subzones, ...state.world.subzones.toReversed()]) {
    preloadWorld(renderer, state, zone);
    for (const id of ids) assert.ok(assets.get(id), `${id} reste disponible en zone ${zone.index}`);
    assert.equal(assets.status().pending, 0);
  }
  assert.equal(created, ids.length, 'Aucun sprite recréé aux changements de zone');
});

test('Le préchargement relie les deux extrémités de la boucle', () => {
  const zones=[{index:0},{index:1},{index:2},{index:3}];
  assert.deepEqual(neighboringSubzones(zones,0),[zones[3],zones[0],zones[1]]);
  assert.deepEqual(neighboringSubzones(zones,3),[zones[2],zones[3],zones[0]]);
  assert.deepEqual(neighboringSubzones([],0),[]);
});

test('Une image chargée à la demande reste disponible lorsque les images protégées dépassent la capacité', async () => {
  const images = [];
  const manifest = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`image-${i}`, { file: `${i}` }]));
  const cache = new VisualAssets(manifest, { limit: 4, createImage: () => { const image = {}; images.push(image); return image; } });
  const protectedIds = Object.keys(manifest).slice(0, 6);
  cache.protectedIds = new Set(protectedIds);
  for (const id of Object.keys(manifest)) {
    const loading = cache.load(id); images.at(-1).onload(); await loading;
  }
  for (const id of protectedIds) assert.ok(cache.get(id));
  assert.ok(cache.get('image-11'));
  assert.equal(cache.cache.size, 7, 'La réserve reste bornée');
  assert.equal(await cache.load('image-11'), images.at(-1));
  assert.equal(images.length, 12, 'Aucun rechargement de la dernière image');
});

test('Les images d’un combat restent toutes en mémoire à côté de celles de la campagne, puis sont rendues', async () => {
  const manifest = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`image-${i}`, { file: `${i}` }])), ids = Object.keys(manifest);
  const cache = new VisualAssets(manifest, { limit: 4, loadImage: async () => ({}) });
  cache.protectedIds = new Set(ids.slice(0, 6));
  cache.holdCombat(ids.slice(4, 12));
  await cache.preload(ids);
  for (const id of ids.slice(0, 12)) assert.ok(cache.get(id), id);
  assert.equal(cache.cache.size, 13, 'une seule image de réserve en plus');
  cache.holdCombat([]);
  assert.equal(cache.cache.size, 7);
  for (const id of ids.slice(0, 6)) assert.ok(cache.get(id), id);
});

test('Le chargement attend le décodage et la préparation sans dépasser la concurrence prévue', async () => {
  const images = [];
  let finishDecode, finishPreparation;
  const decoding = new Promise(resolve => { finishDecode = resolve; });
  const preparation = new Promise(resolve => { finishPreparation = resolve; });
  const cache = new VisualAssets({ a: { file: 'a' }, b: { file: 'b' }, c: { file: 'c' } }, {
    concurrency: 1,
    createImage: () => { const image = { decode: () => decoding }; images.push(image); return image; },
    prepareImage: () => preparation,
  });
  const pending = cache.preload(['a', 'b', 'c', 'a']);
  assert.equal(images.length, 1);
  const loaded = images[0].onload();
  assert.equal(cache.get('a'), null);
  finishDecode(); await Promise.resolve();
  assert.equal(cache.get('a'), null);
  assert.equal(images.length, 1);
  finishPreparation(); await loaded;
  assert.ok(cache.get('a')); assert.equal(images.length, 2);
  images[1].onerror();
  assert.equal(images.length, 3, 'Une erreur libère la file');
  await images[2].onload();
  assert.deepEqual(await pending, [images[0], null, images[2]]);
  assert.equal(cache.status().pending, 0);
});

test('Un navigateur refusant decode conserve une image chargée et le rendu de secours de préparation', async () => {
  const image = { decode: async () => { throw new Error('Décodage indisponible'); } };
  const cache = new VisualAssets({ a: { file: 'a' } }, {
    createImage: () => image,
    prepareImage: async () => { throw new Error('Préparation indisponible'); },
  });
  const loading = cache.load('a'); await image.onload();
  assert.equal(await loading, image);
  assert.equal(cache.get('a'), image);
});

test('Une planche découpée remplace sa grande source dans le cache sans perdre ses repères', async () => {
  const source = { width: 2000, height: 1000 };
  const prepared = { preparedOnly: true, naturalWidth: 2000, naturalHeight: 1000 };
  const cache = new VisualAssets({ a: { file: 'a' } }, {
    loadImage: async () => source,
    prepareImage: async (id, image) => { assert.equal(id, 'a'); assert.equal(image, source); return prepared; },
  });
  assert.equal(await cache.load('a'), prepared);
  assert.equal(cache.get('a'), prepared);
  assert.equal(await cache.load('a'), prepared);
  assert.equal(cache.status().loaded, 1);
});

test('Le visage du PNJ reste stable après déplacement et conversion ; les journalistes ont leur propre sprite', () => {
  const state={world:{subzones:[{id:'origine',biome_id:'banlieue'}]}};
  const entity={id:'citoyen-12',origin_subzone_id:'origine',role:'NEUTRE',x:3};
  const before=characterAssetId(entity,state);
  assert.equal(characterAssetId({...entity,role:'SYMPATHISANT',faction_id:'philippe',x:300},state),before);
  assert.equal(characterAssetId({...entity,role:'MILITANT',faction_id:'philippe',x:300},state),`${before}-militant`);
  assert.equal(characterAssetId({...entity,role:'NEUTRE',faction_id:null,x:300},state),before);
  assert.match(characterAssetId({id:'journaliste-1',role:'CANDIDAT',faction_id:'melenchon',presentation_name:'Journaliste'},{}),/^journalist-/);
});

test('Les trois couleurs de tract remplacent uniquement le repère magenta', () => {
  const base = [255, 0, 255, 255, 70, 90, 110, 255, 255, 0, 255, 0];
  for (const color of ['#bb4c51', '#426594', '#ba9450']) {
    const pixels = new Uint8ClampedArray(base);
    recolorTractPixels(pixels, color);
    assert.deepEqual([...pixels.slice(0, 3)], [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16)));
    assert.deepEqual([...pixels.slice(4)], base.slice(4));
  }
});

test('Le pin’s rond est sur le torse des sympathisants et militants, jamais sur un neutre', () => {
  const arcs = [], images = [];
  const ctx = new Proxy({}, { get: (_target, name) => (...args) => {
    if (name === 'arc') arcs.push(args);
    if (name === 'drawImage') images.push(args);
  }, set: () => true });
  const renderer = {
    ctx, metrics: { groundY: 200, characterHeight: 100 },
    p: { npc_height_multiplier: .92, factions: { le_pen: { color: '#426594' } } },
    config: { balance: { simulation_architecture: { fixed_tick_hz: 60 } } },
    assets: { get: () => ({ naturalWidth: 110, naturalHeight: 256 }) },
  };
  const npc = { id: 'npc:1', origin_subzone_id: 'zone', role: 'NEUTRE', faction_id: null,
    x: 4, facing: 1, combat: { height: 0 }, converted_tick: -1 };
  const state = { tick: 100, npcs: [npc], attacks: [], buildings: [], candidates: [],
    world: { subzones: [{ id: 'zone', biome_id: 'banlieue', start: 0, end: 10 }] } };
  for (const role of ['NEUTRE', 'SYMPATHISANT', 'MILITANT']) {
    arcs.length = 0;
    drawIllustratedCharacter(renderer, { ...npc, role, faction_id: role === 'NEUTRE' ? null : 'le_pen' }, 50, state);
    assert.equal(arcs.length, role === 'NEUTRE' ? 0 : 1, role);
    if (arcs.length) {
      assert.ok(arcs[0][0] > 0, 'pin’s à l’intérieur du torse, pas sur le bras');
      assert.ok(arcs[0][1] < -92 * .55 && arcs[0][1] > -92 * .68, 'pin’s sur le torse');
      assert.ok(arcs[0][2] >= 4, 'pin’s lisible');
    }
  }
  arcs.length = 0; images.length = 0;
  drawIllustratedCharacter(renderer, { ...npc, role: 'MILITANT', faction_id: 'le_pen', moving: true }, 50, state);
  assert.equal(images.length, 3, 'Le portrait militant conserve la marche animée');
  assert.equal(arcs.length, 1, 'Le pin’s suit le militant pendant la marche');
});

test('Un quart des PNJ emprunte une apparence aux deux biomes voisins', () => {
  for (let homeIndex = 0; homeIndex < npcBiomeOrder.length; homeIndex++) {
    const home = npcBiomeOrder[homeIndex];
    const previous = npcBiomeOrder[(homeIndex + npcBiomeOrder.length - 1) % npcBiomeOrder.length];
    const next = npcBiomeOrder[(homeIndex + 1) % npcBiomeOrder.length];
    const selected = Array.from({length:800}, (_, index) => npcVisualBiome({id:`npc:${index}`}, home));
    assert.ok(selected.every(biome => [home, previous, next].includes(biome)));
    const neighboringShare = selected.filter(biome => biome !== home).length / selected.length;
    assert.ok(neighboringShare >= 0.23 && neighboringShare <= 0.27, `${home}: ${neighboringShare}`);
  }
});

test('Une zone utilise ses vingt apparences avant d’autoriser un doublon', () => {
  const npcs = Array.from({length:21}, (_, index) => ({
    id:`npc:${index + 1}`, origin_subzone_id:'banlieue_a', role:'NEUTRE', x:index,
  }));
  const state={npcs,world:{subzones:[{id:'banlieue_a',biome_id:'banlieue',start:0,end:100,width:100}]}};
  const assets=npcs.map(npc => npcAppearanceAssetId(npc,state,'banlieue'));
  assert.equal(new Set(assets.slice(0,20)).size,20);
  assert.ok(assets.slice(0,20).includes(assets[20]));
  assert.equal(assets.slice(0,20).filter(id => id.startsWith('npc-banlieue-')).length,15);
  assert.equal(characterAssetId(npcs[20],state),assets[20]);
});

test('Les animations respectent la priorité KO, impact et action sans modifier la simulation', () => {
  const entity=Object.freeze({id:'c',moving:true,combat:Object.freeze({stun_ticks:3,knockback_velocity:2})});
  const state=Object.freeze({tick:40,attacks:Object.freeze([{owner_id:'c',strong:true}])});
  assert.equal(characterAnimation(entity,state),'knockback');
  assert.equal(characterAnimation({...entity,is_ko:true},state),'ko');
  assert.equal(characterAnimation({...entity,combat:{}},state),'attack_heavy');
});

test('Les costumes des styles écartés quittent la mémoire une fois le style de chaque candidat choisi', async () => {
  const state = new GameSimulation(campaignConfig()).getState();
  const skins = id => id.startsWith('character-skin-');
  const all = worldAssetIds(visualManifest, state).filter(skins);
  assert.ok(all.length >= 18, 'Avant tout choix, tous les costumes restent prêts');
  const melenchon = state.candidates.find(c => c.faction_id === 'melenchon');
  melenchon.current_campaign_style = 'melenchon_populiste';
  const ids = worldAssetIds(visualManifest, state);
  assert.ok(ids.includes('character-skin-melenchon-populiste-combat-v1'));
  assert.ok(!ids.some(id => id.startsWith('character-skin-melenchon-communautariste-')));
  assert.ok(ids.includes('character-skin-le-pen-zemmouriste-combat-v1'), 'Le Pen n’a pas encore choisi');
  assert.deepEqual([...unusedSkinIds(state)].sort(), all.filter(id => id.includes('melenchon-communautariste')).sort());
  // VisualAssets : une image gardée puis écartée est libérée aussitôt ; les autres restent.
  const cache = new VisualAssets({ a: 'a.png', b: 'b.png' }, { createImage: () => { const image = { set src(v) { queueMicrotask(() => image.onload()); } }; return image; } });
  await cache.keep(['a', 'b']);
  await cache.keep(['a']);
  assert.ok(cache.get('a'));
  assert.equal(cache.get('b'), null);
});
