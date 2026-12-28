// Une seule piste mono. Début et durée de chaque prise en millisecondes.
// Les 50 ms de silence entre deux prises absorbent les débordements du MP3.
export const combatClips = {
  hit: [[50, 180], [280, 180]],
  'hit-second': [[510, 210], [770, 200]],
  'hit-heavy': [[1020, 340], [1410, 360]],
  hurt: [[1820, 230], [2100, 230]],
  'hit-charged': [[2380, 700]],
  ko: [[3130, 740]],
  thud: [[3920, 370], [4340, 320]],
  land: [[4710, 247]],
  swing: [[5007, 153], [5210, 150]],
  'swing-heavy': [[5410, 210]],
  dash: [[5670, 310]],
  jump: [[6030, 155]],
  dive: [[6235, 230]],
  clank: [[6515, 400]],
  charge: [[6965, 800]],
  'effort-f': [[7815, 280], [8145, 280], [8475, 270]],
  'effort-h': [[8795, 440], [9285, 291]],
  'charged-f': [[9626, 410]],
  'charged-h': [[10086, 577]],
  'pain-f': [[10713, 295], [11058, 413], [11521, 420]],
  'pain-h': [[11991, 351], [12392, 353]],
  crowd: [[12805, 600]],
  cheer: [[13455, 1350]],
};

// Certains décodeurs conservent le délai d'encodage. On se cale sur le premier
// claquement (pic à 74 ms) une seule fois, sans recopier la piste à chaque son.
export function combatBank(buffer) {
  if (buffer.duration < 14.805 || buffer.duration > 15) throw new Error('Piste de combat incomplète');
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 1; i < buffer.sampleRate * .17; i++) {
    if (Math.abs(data[i]) > Math.abs(data[peak])) peak = i;
  }
  const offset = Math.max(0, peak / buffer.sampleRate - .074);
  const positions = new Map();
  return {
    buffer,
    start(source, name, time) {
      const clips = combatClips[name];
      const index = positions.get(name) ?? 0;
      if (clips.length > 1) positions.set(name, (index + 1) % clips.length);
      const [start, duration] = clips[index];
      source.start(time, offset + start / 1000, duration / 1000);
    },
  };
}

export async function loadCombatBank(context) {
  const response = await fetch(new URL('../../../assets/audio/duel-arcade.mp3', import.meta.url));
  if (!response.ok) throw new Error('Piste de combat indisponible');
  const bytes = await response.arrayBuffer();
  // Ne pas doubler la mémoire de la piste sur les téléphones à 48 kHz.
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (Offline) {
    try { return combatBank(await new Offline(1, 1, 24000).decodeAudioData(bytes)); }
    catch (error) { if (!bytes.byteLength) throw error; }
  }
  return combatBank(await context.decodeAudioData(bytes));
}
