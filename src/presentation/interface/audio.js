/* Son du jeu : musiques, bruitages et ambiances entièrement synthétisés (Web Audio), sans fichier audio.
   Le navigateur n'autorise le son qu'après un premier geste (clic, toucher, touche) : unlock() s'en charge.
   Pour rester léger sur téléphone, presque tout est calculé une seule fois (OfflineAudioContext, hors du
   fil du jeu) puis rejoué comme un enregistrement : un lecteur par son au lieu de plusieurs générateurs.
   Le son ne lit que l'état affiché : il ne change jamais la simulation. */
import { ringDelta } from '../../simulation/world.js';

export const SOUND_KEY = 'presidentielles2027:sound:v1';

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// « C#5 » → numéro MIDI (La 4 = 69).
export function midi(name) {
  const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!match) throw new Error(`Note inconnue : ${name}`);
  return 12 * (Number(match[3]) + 1) + NOTE[match[1]] + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0);
}
const frequency = note => 440 * 2 ** ((note - 69) / 12);

// Une mélodie s'écrit en doubles croches : note, « - » prolonge, « . » silence.
export function parseMelody(text) {
  const notes = [];
  text.trim().split(/\s+/).filter(token => token !== '|').forEach((token, step) => {
    if (token === '-') { if (notes.at(-1)) notes.at(-1).length++; return; }
    if (token === '.') return;
    notes.push({ step, note: midi(token), length: 1 });
  });
  return notes;
}
// Accord « Am » : fondamentale entre La 2 et Sol# 3 pour une basse toujours audible.
function chord(name) {
  const [, root, minor] = /^([A-G][#b]?)(m?)$/.exec(name);
  const base = midi(`${root}3`);
  const note = base < 45 ? base + 12 : base > 56 ? base - 12 : base;
  return { root: note, tones: minor ? [0, 3, 7] : [0, 4, 7] };
}

/*
 * Morceaux. group : 'debate' ou 'boss' = calculé seulement quand ce mode commence, puis libéré au mode
 * suivant (mémoire du téléphone). layer : couche « tension » calculée à part et jouée en même temps que le
 * morceau, dont le volume monte avec l'enjeu (fin de campagne, boss affaibli, candidat presque KO).
 *   pad : accord tenu à chaque mesure ; shaker : maracas en doubles croches ; perc : « x » tom, « c » claquement ;
 *   echo : mélodie doublée une octave plus haut.
 */
export const TRACKS = {
  menu: { bpm: 126, chords: ['C', 'Am', 'F', 'G'], lead: 0.1,
    melody: 'E5 - G5 - C6 - - - B5 - G5 - E5 - - - | A5 - - - C6 - B5 - A5 - E5 - - - . . | F5 - A5 - C6 - - - D6 - C6 - A5 - - - | G5 - B5 - D6 - - - B5 - A5 - G5 - D5 -',
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.' },
  campaign: { bpm: 104, chords: ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G'], lead: 0.08, restingLoops: true,
    melody: 'A4 - C5 - E5 - - - D5 - C5 - B4 - C5 - | A4 - - - F4 - A4 - C5 - - - . . . . | G4 - C5 - E5 - G5 - E5 - D5 - C5 - - - | D5 - - - B4 - - - G4 - - - . . . . | E5 - - - E5 - D5 - C5 - - - A4 - - - | C5 - - - A4 - C5 - F5 - - - E5 - - - | E5 - G5 - - - E5 - C5 - D5 - E5 - - - | D5 - - - - - - - B4 - - - G4 - - -',
    kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
    layer: { pad: true, shaker: true, perc: '..........c...xx' } },
  sprint: { bpm: 160, chords: ['Dm', 'Bb', 'C', 'A'], lead: 0.09, drivingBass: true,
    melody: 'D5 . D5 . F5 . D5 . A5 - - - G5 - F5 - | F5 . F5 . D5 . F5 . Bb5 - - - A5 - G5 - | E5 . E5 . G5 . E5 . C6 - - - Bb5 - G5 - | A5 - - - C#6 - - - E6 - - - C#6 - A5 -',
    kick: 'x...x...x...x...', snare: '....x.......x.x.', hat: 'xxxxxxxxxxxxxxxx' },
  // En campagne, quand notre candidat se met en garde : riff mineur tendu, basse pulsée, batterie syncopée.
  combat: { bpm: 144, chords: ['Em', 'C', 'D', 'B'], lead: 0.085, drivingBass: true,
    melody: 'E5 . E5 . G5 . E5 . B5 - - - A5 - G5 - | E5 . E5 . G5 . E5 . C6 - - - B5 - G5 - | F#5 . F#5 . A5 . F#5 . D6 - - - C6 - A5 - | B5 - - - A5 - - - G5 - - - F#5 - D#5 -',
    kick: 'x..x..x.x..x..x.', snare: '....x.......x...', hat: 'x.xxx.xxx.xxx.xx' },
  // Soirée électorale, pendant le dépouillement : tic-tac d'horloge et mélodie suspendue, jusqu'au jingle.
  results: { bpm: 92, chords: ['Am', 'F', 'Dm', 'E'], lead: 0.06,
    melody: 'A4 - - - - - - - C5 - - - B4 - - - | A4 - - - - - - - F4 - - - . . . . | D5 - - - - - - - C5 - - - A4 - - - | B4 - - - - - - - G#4 - - - E4 - - -',
    kick: 'x.......x.......', snare: '................', hat: 'x...x...x...x...' },
  // Débat télévisé : générique de plateau, nerveux et cuivré.
  debate: { bpm: 150, chords: ['Gm', 'Eb', 'F', 'D'], lead: 0.085, drivingBass: true, group: 'debate',
    melody: 'G5 - D5 - G5 - A5 - Bb5 - - - A5 - G5 - | Eb5 - G5 - Bb5 - C6 - D6 - - - C6 - Bb5 - | C6 - A5 - F5 - A5 - C6 - D6 - Eb6 - D6 - | D6 - - - A5 - F#5 - D5 - - - . . . .',
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
    layer: { shaker: true, perc: 'c.......c.....xx', echo: true } },
  // Boss final, une musique par phase : marche du perron, palais aux doubles, duel contre Brigitte.
  boss_perron: { bpm: 138, chords: ['Dm', 'C', 'Bb', 'A'], lead: 0.085, drivingBass: true, group: 'boss',
    melody: 'D5 - - - A4 - D5 - F5 - - - E5 - D5 - | C5 - - - G4 - C5 - E5 - - - D5 - C5 - | Bb4 - D5 - F5 - Bb5 - A5 - G5 - F5 - E5 - | A4 - C#5 - E5 - A5 - G5 - - - E5 - C#5 -',
    kick: 'x...x...x...x...', snare: '....x.......x..x', hat: 'x.x.x.x.x.x.x.x.',
    layer: { pad: true, shaker: true, perc: '............xxxx' } },
  boss_palais: { bpm: 120, chords: ['Em', 'Am', 'Em', 'B'], lead: 0.08, group: 'boss',
    melody: 'E5 . G5 . B5 . G5 . E5 . . . D#5 . E5 . | A5 . C6 . E6 . C6 . A5 . . . G5 . A5 . | E5 . G5 . B5 . E6 . D6 . B5 . G5 . E5 . | F#5 - - - D#5 - - - B4 - - - . . . .',
    kick: 'x.....x...x.....', snare: '....x.......x...', hat: '..x...x...x...x.',
    layer: { pad: true, shaker: true, echo: true } },
  boss_brigitte: { bpm: 156, chords: ['Am', 'G', 'F', 'E'], lead: 0.085, drivingBass: true, group: 'boss',
    melody: 'A5 . A5 . E5 . A5 . C6 - B5 - A5 - G5 - | G5 . G5 . D5 . G5 . B5 - A5 - G5 - F5 - | F5 . F5 . C5 . F5 . A5 - G5 - F5 - E5 - | E5 - G#5 - B5 - E6 - D6 - C6 - B5 - G#5 -',
    kick: 'x...x..xx...x...', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx',
    layer: { pad: true, perc: 'c...c...c...cxxx' } },
};
for (const track of Object.values(TRACKS)) { track.notes = parseMelody(track.melody); track.harmony = track.chords.map(chord); }

/** Joue une double croche du morceau (step compté depuis le début, loop = numéro de boucle) avec voice. */
function playStep(voice, track, step, loop, time, bus) {
  const sixteenth = 60 / track.bpm / 4, bar = Math.floor(step / 16), beat = step % 16;
  const harmony = track.harmony[bar];
  // Basse : rebond d'octave en croches, ou pulsation fondamentale/quinte en doubles croches pour le sprint.
  if (track.drivingBass) voice.tone(frequency(harmony.root - 12 + (beat % 4 === 2 ? 7 : 0)), time, sixteenth * 0.8, 'triangle', 0.3, bus);
  else if (beat % 2 === 0) voice.tone(frequency(harmony.root - 12 + (beat % 4 === 2 ? 12 : 0)), time, sixteenth * 1.6, 'triangle', 0.3, bus);
  // Arpège discret des notes de l'accord.
  const tone = harmony.tones[[0, 1, 2, 1][beat % 4]];
  voice.tone(frequency(harmony.root + 12 + tone), time, sixteenth * 0.7, 'square', 0.025, bus, 1800);
  // Mélodie ; en campagne, une boucle sur deux laisse respirer (arpège seul).
  if (!(track.restingLoops && loop % 2 === 1)) {
    for (const note of track.notes) if (note.step === step) voice.tone(frequency(note.note), time, note.length * sixteenth * 0.92, 'square', track.lead, bus, 2600);
  }
  if (track.kick[beat] === 'x') voice.kick(time, bus, 0.5);
  if (track.snare[beat] === 'x') voice.snare(time, bus, 0.22);
  if (track.hat[beat] === 'x') voice.hat(time, bus, beat % 4 === 0 ? 0.08 : 0.05);
}
/** Une double croche de la couche « tension » (voir TRACKS). */
function playLayerStep(voice, track, step, time, bus) {
  const sixteenth = 60 / track.bpm / 4, beat = step % 16, harmony = track.harmony[Math.floor(step / 16)], layer = track.layer;
  if (layer.pad && beat === 0) for (const tone of harmony.tones) voice.tone(frequency(harmony.root + 12 + tone), time, sixteenth * 15.5, 'sawtooth', 0.018, bus, 1100);
  if (layer.shaker) voice.burst(time, 0.03, beat % 2 ? 0.045 : 0.028, bus, 'highpass', 8500);
  if (layer.perc?.[beat] === 'x') voice.tone(frequency(harmony.root - 12 + (beat % 2 ? 0 : 7)), time, 0.16, 'sine', 0.32, bus, 0, frequency(harmony.root - 24));
  if (layer.perc?.[beat] === 'c') { voice.burst(time, 0.09, 0.16, bus, 'bandpass', 1500); voice.burst(time + 0.012, 0.08, 0.12, bus, 'bandpass', 1700); }
  if (layer.echo) for (const note of track.notes) if (note.step === step) voice.tone(frequency(note.note + 12), time, note.length * sixteenth * 0.8, 'triangle', 0.035, bus);
}
// Un cycle complet : deux boucles quand une sur deux est sans mélodie.
const cycleSteps = track => track.harmony.length * 16 * (track.restingLoops ? 2 : 1);

function offlineContext(length, sampleRate) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  return new Offline(1, length, sampleRate);
}
/** Voix de synthèse qui joue dans un contexte de calcul hors ligne (mêmes méthodes que GameAudio). */
function offlineVoice(ctx, noise) {
  const voice = Object.create(GameAudio.prototype);
  voice.ctx = ctx; voice.noise = noise;
  return voice;
}
/** Replie la traîne (sons qui dépassent la fin) sur le début : la boucle s'enchaîne sans coupure. */
function foldLoop(ctx, rendered, loopLength) {
  const loop = ctx.createBuffer(1, loopLength, rendered.sampleRate);
  const data = loop.getChannelData(0), source = rendered.getChannelData(0);
  data.set(source.subarray(0, loopLength));
  for (let i = loopLength; i < source.length; i++) data[i - loopLength] += source[i];
  return loop;
}

/**
 * Musique précalculée : synthétiser chaque note en direct crée une trentaine d'oscillateurs et de filtres
 * par seconde, recalculés en continu par le téléphone. Chaque morceau est donc calculé une fois, hors du
 * fil du jeu (OfflineAudioContext), avec exactement les mêmes notes, puis lu en boucle par un seul lecteur.
 * part 'layer' : la couche « tension », d'une boucle de grille (la moitié du cycle quand une boucle sur deux
 * respire) ; les longueurs sont des multiples exacts l'une de l'autre pour rester synchronisées.
 */
async function renderTrack(track, sampleRate, noise, part = 'base') {
  const sixteenth = 60 / track.bpm / 4, bars = track.harmony.length;
  const steps = part === 'layer' ? bars * 16 : cycleSteps(track);
  const loopLength = Math.round(bars * 16 * sixteenth * sampleRate) * steps / (bars * 16);
  const ctx = offlineContext(loopLength + Math.round(sampleRate * 0.5), sampleRate);
  const voice = offlineVoice(ctx, noise);
  const scheduleBar = bar => {
    for (let step = bar * 16; step < (bar + 1) * 16; step++) {
      if (part === 'layer') playLayerStep(voice, track, step % (bars * 16), step * sixteenth, ctx.destination);
      else playStep(voice, track, step % (bars * 16), Math.floor(step / (bars * 16)), step * sixteenth, ctx.destination);
    }
  };
  // Comme en direct, les notes sont créées une mesure à l'avance : peu de filtres actifs à la fois.
  if (typeof ctx.suspend === 'function') {
    scheduleBar(0);
    for (let bar = 1; bar < steps / 16; bar++) {
      ctx.suspend(Math.max(0, bar * 16 - 4) * sixteenth).then(() => { scheduleBar(bar); return ctx.resume(); });
    }
  } else for (let bar = 0; bar < steps / 16; bar++) scheduleBar(bar);
  return foldLoop(ctx, await ctx.startRendering(), loopLength);
}

/*
 * Applaudissements : une salle de 40 personnes qui tapent chacune dans leurs mains à leur propre rythme
 * (4 à 5 fois par seconde), avec des mains plus ou moins sonores, sur un léger fond de salle. Des claquements
 * nombreux, mats et assez graves : trop rares ou trop aigus, ils sonnent comme de la pluie sur une vitre.
 * level(t) donne le volume de la salle à l'instant t (0 à 1).
 */
function clapCrowd(v, bus, start, seconds, level = () => 1, people = 40) {
  const claps = [];
  for (let person = 0; person < people; person++) {
    const period = 0.19 + Math.random() * 0.09, hz = 550 + Math.random() * 800, loudness = 0.03 + Math.random() * 0.04;
    for (let t = Math.random() * period; t < seconds; t += period * (0.94 + Math.random() * 0.12)) {
      const volume = loudness * (0.7 + Math.random() * 0.3) * level(t);
      if (volume >= 0.002) claps.push([t, hz, volume]);
    }
  }
  claps.sort((a, b) => a[0] - b[0]);
  const draw = (from, to) => {
    for (const [t, hz, volume] of claps) if (t >= from && t < to) v.burst(start + t, 0.05, volume, bus, 'bandpass', hz, 0.0015);
    // Fond de salle : souffle continu dans le médium, sous les claquements.
    for (let t = Math.ceil(from / 0.3) * 0.3; t < to && t < seconds; t += 0.3) if (level(t) > 0.05) v.burst(start + t, 0.9, 0.035 * level(t), bus, 'bandpass', 1000, 0.3);
  };
  return { draw, claps };
}
const AMBIENCES = {
  // Calcul par tranches d'une demi-seconde : des milliers de claquements créés d'un coup ralentiraient beaucoup le calcul.
  meeting: { seconds: 6, chunk: 0.5, draw(v, bus, seconds) { return clapCrowd(v, bus, 0, seconds).draw; } },
};
// Applaudissements sans très hauts aigus : calculés à 22 kHz, deux fois moins de mémoire, sans différence audible.
const AMBIENCE_RATE = 22050;
async function renderAmbience(name, noise) {
  const ambience = AMBIENCES[name], sampleRate = AMBIENCE_RATE, loopLength = Math.round(ambience.seconds * sampleRate);
  const ctx = offlineContext(loopLength + Math.round(sampleRate * 1), sampleRate);
  const draw = ambience.draw(offlineVoice(ctx, noise), ctx.destination, ambience.seconds), step = ambience.chunk;
  if (typeof ctx.suspend === 'function') {
    draw(0, step);
    for (let from = step; from < ambience.seconds; from += step) ctx.suspend(from - step / 2).then(() => { draw(from, from + step); return ctx.resume(); });
  } else draw(0, ambience.seconds);
  return foldLoop(ctx, await ctx.startRendering(), loopLength);
}

const JINGLES = {
  victory: { bpm: 150, melody: 'G4 . C5 . E5 . G5 - - - E5 . G5 - - - - - - - - - - -', bass: ['C', 'C', 'G', 'C'] },
  qualified: { bpm: 150, melody: 'E5 . G5 . C6 - - - D6 . E6 - - - - -', bass: ['C', 'G'] },
  defeat: { bpm: 96, melody: 'G4 - - F#4 - - F4 - - E4 - - - - - -', bass: ['C', 'C'] },
  eliminated: { bpm: 110, melody: 'C5 - A4 - F4 - - - D4 - - - - - - -', bass: ['F', 'Dm'] },
};
for (const jingle of Object.values(JINGLES)) jingle.notes = parseMelody(jingle.melody);

/** Corps de chaque bruitage, joué à l'instant t sur bus par la voix v (en direct ou hors ligne). */
function playCue(v, name, t, bus) {
  const f = frequency, n = midi;
  if (name.startsWith('jingle:')) {
    const jingle = JINGLES[name.slice(7)], sixteenth = 60 / jingle.bpm / 4;
    for (const note of jingle.notes) v.tone(f(note.note), t + note.step * sixteenth, note.length * sixteenth * 0.95, 'square', 0.16, bus, 3200);
    const barLength = jingle.notes.at(-1).step + jingle.notes.at(-1).length;
    jingle.bass.forEach((chordName, i, all) => {
      const harmony = chord(chordName), time = t + i * barLength / all.length * sixteenth;
      v.tone(f(harmony.root - 12), time, barLength / all.length * sixteenth, 'triangle', 0.35, bus);
      if (i === all.length - 1) for (const tone of harmony.tones) v.tone(f(harmony.root + 12 + tone), time, barLength / all.length * sixteenth * 1.4, 'square', 0.04, bus, 2200);
    });
    return;
  }
  switch (name) {
    case 'ui': v.tone(660, t, 0.05, 'square', 0.08, bus, 3000, 990); break;
    case 'coin': v.tone(f(n('B5')), t, 0.06, 'square', 0.07, bus, 4000); v.tone(f(n('E6')), t + 0.06, 0.16, 'square', 0.07, bus, 4000); break;
    case 'cash': ['C6', 'E6', 'G6', 'C7'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.05, 0.12, 'square', 0.06, bus, 5000)); break;
    case 'recruit': ['C5', 'E5', 'G5'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.055, 0.14, 'triangle', 0.22, bus)); break;
    case 'build': v.kick(t, bus, 0.5); ['C5', 'G5', 'C6'].forEach((note, i) => v.tone(f(n(note)), t + 0.05 + i * 0.07, 0.3, 'square', 0.06, bus, 3000)); break;
    case 'purchase': v.tone(f(n('C5')), t, 0.06, 'square', 0.07, bus, 3000); v.tone(f(n('G5')), t + 0.06, 0.12, 'square', 0.07, bus, 3000); break;
    case 'poll': v.tone(f(n('E5')), t, 0.3, 'sine', 0.2, bus); v.tone(f(n('C5')), t + 0.22, 0.45, 'sine', 0.2, bus); break;
    case 'cheer': v.burst(t, 0.9, 0.12, bus, 'bandpass', 1300, 0.15); ['G4', 'C5', 'E5'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.09, 0.25, 'square', 0.06, bus, 2800)); break;
    case 'hit': v.burst(t, 0.07, 0.25, bus, 'bandpass', 900); v.tone(220, t, 0.08, 'square', 0.06, bus, 1500, 110); break;
    case 'hurt': v.tone(330, t, 0.2, 'square', 0.1, bus, 1600, 90); v.burst(t, 0.1, 0.18, bus, 'lowpass', 700); break;
    // Dash sans charge : petit bruit sourd et descendant, « à vide ».
    case 'dash-empty': v.tone(160, t, 0.09, 'square', 0.06, bus, 900, 90); break;
    case 'ko': v.tone(440, t, 0.7, 'sawtooth', 0.09, bus, 1800, 55); break;
    case 'ultimate': v.tone(200, t, 0.4, 'sawtooth', 0.08, bus, 2500, 1200); v.burst(t + 0.1, 0.4, 0.12, bus, 'highpass', 3000, 0.1); break;
    // Ultime débloqué : montée d'énergie, arpège éclatant puis accord scintillant, pour ne pas passer à côté.
    case 'ultimate-ready':
      v.tone(180, t, 0.32, 'sawtooth', 0.07, bus, 2200, 900);
      ['C6', 'E6', 'G6', 'C7'].forEach((note, i) => v.tone(f(n(note)), t + 0.26 + i * 0.055, 0.12, 'square', 0.08, bus, 5000));
      ['C6', 'E6', 'G6'].forEach(note => v.tone(f(n(note)), t + 0.5, 0.55, 'triangle', 0.13, bus));
      v.burst(t + 0.48, 0.45, 0.07, bus, 'highpass', 6000, 0.03); break;
    // Jingle « flash info » : arpège montant puis double accord, façon générique de journal télévisé.
    case 'news': ['G5', 'C6', 'E6'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.07, 0.09, 'square', 0.07, bus, 4000)); v.kick(t + 0.22, bus, 0.35); [0.22, 0.42].forEach(delay => ['C5', 'G5', 'C6'].forEach(note => v.tone(f(n(note)), t + delay, 0.16, 'square', 0.045, bus, 3200))); break;
    // Carte d'un candidat à débloquer qui surgit : arpège montant joyeux et petite clameur.
    case 'reveal': ['C5', 'E5', 'G5', 'C6', 'E6'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.06, 0.14, 'square', 0.065, bus, 4200)); v.burst(t + 0.28, 0.5, 0.08, bus, 'bandpass', 1400, 0.12); break;
    // Déclic d'appareil photo (scène d'ouverture) : clic sec puis petit retour du rideau.
    case 'shutter': v.burst(t, 0.025, 0.14, bus, 'highpass', 5200); v.burst(t + 0.045, 0.04, 0.08, bus, 'bandpass', 2400); break;
    // Rotor d’hélicoptère : battements sourds qui enflent puis s’éloignent (2,6 s).
    case 'rotor': for (let i = 0; i < 26; i++) { const k = Math.sin(Math.PI * (i + 1) / 27); v.burst(t + i * 0.1, 0.07, 0.05 + 0.16 * k, bus, 'lowpass', 260); } break;
    case 'tick': v.tone(1000, t, 0.05, 'sine', 0.16, bus); break;
    case 'tick-final': v.tone(1500, t, 0.08, 'sine', 0.2, bus); break;
    // Sirène « pin-pon » des CRS (fermeture de local, renforts du boss).
    case 'siren': [488, 435, 488, 435].forEach((hz, i) => v.tone(hz, t + i * 0.36, 0.34, 'triangle', 0.09, bus, 2000)); break;
    // Coup de sifflet : raid de militants, renforts.
    case 'whistle': v.tone(2600, t, 0.1, 'sine', 0.07, bus, 0, 2900); v.tone(2700, t + 0.15, 0.32, 'sine', 0.08, bus, 0, 3000); v.burst(t + 0.15, 0.3, 0.02, bus, 'highpass', 6000); break;
    // Rideau métallique qui tombe : local fermé.
    case 'slam': v.kick(t + 0.18, bus, 0.25); v.burst(t, 0.22, 0.07, bus, 'bandpass', 3000, 0.02); v.burst(t + 0.18, 0.3, 0.15, bus, 'lowpass', 600); break;
    case 'explosion': v.kick(t, bus, 0.7); v.burst(t, 0.6, 0.35, bus, 'lowpass', 900, 0.005); v.burst(t + 0.05, 0.9, 0.25, bus, 'lowpass', 300, 0.01); break;
    // Ippon : le corps tombe sur le tatami, puis la salle applaudit.
    case 'ippon': v.tone(90, t, 0.25, 'sine', 0.5, bus, 0, 45); v.burst(t, 0.2, 0.3, bus, 'lowpass', 400); playCue(v, 'cheer', t + 0.15, bus); break;
    // Flûte qui change en lézard : petite gamme magique puis coassement.
    case 'lizard': ['C6', 'E6', 'G#6', 'C7'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.05, 0.1, 'sine', 0.09, bus)); v.tone(800, t + 0.22, 0.3, 'square', 0.06, bus, 1500, 200); break;
    // Boss final.
    case 'flashball': v.burst(t, 0.05, 0.3, bus, 'bandpass', 1200); v.tone(300, t, 0.08, 'square', 0.08, bus, 1200, 120); v.sweep(t, 0.3, 0.06, bus, 'highpass', 1500, 4000, 0.05); break;
    case 'windup': v.tone(300, t, 0.4, 'sawtooth', 0.05, bus, 1800, 1200); break;
    case 'slap': v.burst(t, 0.06, 0.35, bus, 'highpass', 2500, 0.001); v.burst(t, 0.04, 0.2, bus, 'bandpass', 1200, 0.001); break;
    case 'split': ['E6', 'B6', 'E7'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.03, 0.25, 'sine', 0.06, bus)); v.sweep(t, 0.35, 0.04, bus, 'bandpass', 5000, 1500, 0.02); break;
    case 'pop': v.tone(600, t, 0.07, 'sine', 0.15, bus, 0, 1400); v.burst(t, 0.05, 0.1, bus, 'bandpass', 2000); break;
    case 'shockwave': v.tone(70, t, 0.6, 'sine', 0.5, bus, 0, 35); v.burst(t, 0.7, 0.3, bus, 'lowpass', 250, 0.02); break;
    // Coups des candidats : souffle du geste, plus grave et plus long pour un coup fort.
    case 'swing': v.sweep(t, 0.12, 0.12, bus, 'bandpass', 900, 2600, 0.03); break;
    case 'swing-heavy': v.sweep(t, 0.22, 0.16, bus, 'bandpass', 500, 1800, 0.06); v.tone(140, t + 0.04, 0.12, 'sine', 0.12, bus, 0, 70); break;
    case 'swing-small': v.sweep(t, 0.09, 0.07, bus, 'bandpass', 1200, 3000, 0.02); break;
    case 'hit-heavy': v.kick(t, bus, 0.45); v.burst(t, 0.12, 0.3, bus, 'bandpass', 700); v.tone(180, t, 0.14, 'square', 0.07, bus, 1200, 70); break;
    // Échauffourée entre militants : coups sourds et brefs.
    case 'scuffle': v.burst(t, 0.06, 0.18, bus, 'lowpass', 500); v.burst(t + 0.07, 0.05, 0.12, bus, 'bandpass', 800); break;
    case 'thud': v.tone(110, t, 0.2, 'sine', 0.4, bus, 0, 50); v.burst(t, 0.15, 0.2, bus, 'lowpass', 350); break;
    case 'dash': v.sweep(t, 0.2, 0.09, bus, 'highpass', 1500, 5000, 0.04); break;
    // Persuasion : le candidat parle, une petite phrase en charabia de dessin animé (pas de vraie voix).
    case 'talk': [[0, 220, 260], [0.09, 280, 240], [0.17, 250, 300], [0.27, 300, 200]].forEach(([d, from, to]) => {
      v.tone(from, t + d, 0.075, 'square', 0.05, bus, 1300, to); v.burst(t + d, 0.06, 0.02, bus, 'bandpass', 1800 + from * 2);
    }); break;
    // Militants : petite fanfare quand un groupe se forme, équipement (déclic) ; don qui tombe.
    case 'rally': v.snare(t, bus, 0.15); v.snare(t + 0.1, bus, 0.12); ['G4', 'C5', 'E5', 'G5'].forEach((note, i) => v.tone(f(n(note)), t + 0.18 + i * 0.08, i === 3 ? 0.3 : 0.1, 'sawtooth', 0.05, bus, 2200)); break;
    case 'equip': v.burst(t, 0.03, 0.15, bus, 'highpass', 3500); v.tone(1300, t + 0.04, 0.05, 'square', 0.04, bus, 3000); break;
    case 'coin-drop': [0, 0.09, 0.15, 0.19].forEach((d, i) => v.tone(f(n('E6')) * (1 + i * 0.02), t + d, 0.05, 'square', 0.05 / (i + 1), bus, 5000)); break;
    // Véhicules : sonnette du vélo, moteur du scooter qui démarre.
    case 'bell': v.tone(2100, t, 0.25, 'sine', 0.08, bus); v.tone(2100, t + 0.12, 0.35, 'sine', 0.07, bus); v.tone(5300, t, 0.15, 'sine', 0.02, bus); break;
    case 'scooter': v.tone(70, t, 0.5, 'sawtooth', 0.07, bus, 700, 160); v.tone(140, t + 0.1, 0.4, 'square', 0.03, bus, 900, 220); break;
    // Journalistes : rafale de flashs.
    case 'press': [0, 0.12, 0.2].forEach(d => { v.burst(t + d, 0.025, 0.12, bus, 'highpass', 5200); v.burst(t + d + 0.04, 0.04, 0.06, bus, 'bandpass', 2400); }); break;
    case 'respawn': ['C5', 'G5', 'C6'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.08, 0.2, 'triangle', 0.12, bus)); break;
    case 'special': v.tone(500, t, 0.3, 'triangle', 0.08, bus, 0, 1500); v.burst(t, 0.3, 0.06, bus, 'highpass', 5000, 0.05); break;
    // Applaudissements du public du débat.
    case 'applause': clapCrowd(v, bus, t, 1.4, d => Math.min(1, d / 0.08) * (1 - d / 1.4), 24).draw(0, 1.4); break;
    default: break;
  }
}
// Durée à calculer pour chaque bruitage (la fin silencieuse est retirée).
const CUE_SECONDS = { applause: 1.4, rotor: 2.8, siren: 1.6, ippon: 1.3, explosion: 1.1, cheer: 1.1, reveal: 1, 'ultimate-ready': 1.2, news: 0.7, ko: 0.8, poll: 0.8 };
export const CUES = ['ui', 'coin', 'cash', 'recruit', 'build', 'purchase', 'poll', 'cheer', 'hit', 'hurt', 'dash-empty', 'ko', 'ultimate', 'ultimate-ready', 'news', 'reveal', 'shutter', 'rotor', 'tick', 'tick-final',
  'siren', 'whistle', 'slam', 'explosion', 'ippon', 'lizard', 'flashball', 'windup', 'slap', 'split', 'pop', 'shockwave',
  'swing', 'swing-heavy', 'swing-small', 'hit-heavy', 'scuffle', 'thud', 'dash', 'talk', 'rally', 'equip', 'coin-drop', 'bell', 'scooter', 'press', 'respawn', 'special', 'applause', ...Object.keys(JINGLES).map(name => `jingle:${name}`)];
function cueSeconds(name) {
  if (!name.startsWith('jingle:')) return CUE_SECONDS[name] ?? 0.6;
  const jingle = JINGLES[name.slice(7)], last = jingle.notes.at(-1);
  return (last.step + last.length) * 60 / jingle.bpm / 4 * 1.45 + 0.1;
}
/** Tous les bruitages d'un coup, chacun à sa place dans un seul calcul, puis découpés et rognés. */
async function renderCues(sampleRate, noise) {
  const starts = []; let length = 0;
  for (const name of CUES) { starts.push(length); length += Math.round((cueSeconds(name) + 0.05) * sampleRate); }
  const ctx = offlineContext(length, sampleRate), voice = offlineVoice(ctx, noise);
  CUES.forEach((name, i) => playCue(voice, name, starts[i] / sampleRate, ctx.destination));
  const rendered = (await ctx.startRendering()).getChannelData(0), buffers = new Map();
  CUES.forEach((name, i) => {
    const from = starts[i], to = i + 1 < CUES.length ? starts[i + 1] : length;
    let end = to; while (end > from + 1 && Math.abs(rendered[end - 1]) < 1e-4) end--;
    const buffer = ctx.createBuffer(1, end - from, sampleRate);
    buffer.getChannelData(0).set(rendered.subarray(from, end));
    buffers.set(name, buffer);
  });
  return buffers;
}

const PARTISAN_EVENTS = new Set(['NpcConverted']);
const HEAVY_ATTACKS = new Set(['CHARGED', 'DIVE']);
const eventNumber = event => Number(String(event.id).slice(6));
// Traduit les nouveaux événements de la simulation en bruitages pour le joueur local.
export function soundCues(events = [], since, localId, faction) {
  const cues = []; let last = since;
  for (const event of events) {
    const number = eventNumber(event);
    if (!(number > since)) continue;
    last = Math.max(last, number);
    const mine = event.candidate_id === localId;
    if (event.type === 'MoneyPickedUp' && mine) cues.push('coin');
    else if (event.type === 'FundingCollected' && mine) cues.push('cash');
    else if (PARTISAN_EVENTS.has(event.type) && event.faction_id === faction) cues.push('recruit');
    else if (['SiteCaptured', 'HeadquartersEstablished'].includes(event.type) && mine) cues.push('build');
    else if (['BuildingUpgraded', 'TractOrdered'].includes(event.type) && mine) cues.push('purchase');
    else if (event.type === 'PollPurchased' && event.faction_id === faction) cues.push('poll');
    else if (event.type === 'MeetingStarted' && mine) cues.push('cheer');
    // Coup d'annonce de la scène d'ouverture : la foule acclame, les journalistes détalent.
    else if (event.type === 'CampaignIntroStrike' && mine) cues.push('hit', 'cheer');
    else if (event.type === 'HitResolved' && event.source_id === localId) cues.push(event.strong ? 'hit-heavy' : 'hit');
    else if (event.type === 'HitResolved' && event.target_id === localId) cues.push('hurt');
    else if (event.type === 'DashUnavailable' && mine) cues.push('dash-empty');
    else if (event.type === 'AttackStarted' && event.actor_id === localId) cues.push(HEAVY_ATTACKS.has(event.kind) || event.combo_step >= 3 ? 'swing-heavy' : 'swing');
    else if (event.type === 'DashStarted' && mine) cues.push('dash');
    else if (event.type === 'CandidateKnockedDown' && mine) cues.push('thud');
    else if (event.type === 'MilitantGroupFormed' && event.faction_id === faction) cues.push('rally');
    else if (event.type === 'MilitantEquipped' && event.faction_id === faction) cues.push('equip');
    else if (event.type === 'DonationDropped' && mine) cues.push('coin-drop');
    else if (event.type === 'VehicleMounted' && mine) cues.push(event.vehicle_type === 'scooter' ? 'scooter' : 'bell');
    else if (event.type === 'PressTeamArrived' && mine) cues.push('press');
    else if (event.type === 'CandidateRespawned' && mine) cues.push('respawn');
    else if (event.type === 'SpecialTriggered' && mine) cues.push('special');
    else if (event.type === 'CandidateKO' && mine) cues.push('ko');
    else if (event.type === 'DebateKnockout') cues.push('ko', 'applause');
    else if (event.type === 'DebateFightStarted') cues.push('tick-final');
    // Boss final : l’hélicoptère de Macron arrive, puis repart.
    else if (event.type === 'BossHelicopter') cues.push('rotor');
    else if (event.type === 'DebateRoundStarted') cues.push('news');
    else if (event.type === 'UltimateActivated' && mine) cues.push('ultimate');
    else if (event.type === 'UltimateReady' && mine) cues.push('ultimate-ready');
    else if (event.type === 'StartCampaignEvent') cues.push('news');
    else if (event.type === 'DayChanged' && event.days_remaining > 0 && event.days_remaining <= 5) cues.push('tick');
  }
  return { cues, last };
}

const BOSS_CUES = { BossFlashball: 'flashball', BossSlapWindup: 'windup', BossSlap: 'slap', BossSplit: 'split', BossDoublePopped: 'pop', BossShockwave: 'shockwave', BossCrsWave: 'siren', BossReinforcements: 'whistle' };
/**
 * Bruitages du monde autour du joueur (combats des autres, sirènes, meetings adverses, ultimes, boss),
 * placés à gauche ou à droite selon leur position et plus faibles au loin. Hors de portée : ignorés.
 * Renvoie [{ cue, pan (-1 à 1), volume (0 à 1) }].
 */
export function spatialCues(events = [], since, state, { listenerX = 0, screenUnits = 24 } = {}) {
  const out = [], localId = state.local_candidate_id;
  const candidate = id => state.candidates.find(c => c.id === id);
  const building = id => state.buildings?.find(b => b.id === id);
  const bounds = state.debate_bounds, half = bounds ? Math.max(1, (bounds.max - bounds.min) / 2) : screenUnits / 2;
  const place = (cue, x, volume = 1) => {
    if (x == null || !Number.isFinite(x)) { out.push({ cue, pan: 0, volume }); return; }
    // Arène du débat ou du boss : tout s'entend, placé par rapport au centre. Campagne : par rapport au joueur.
    const delta = bounds ? x - (bounds.min + bounds.max) / 2 : ringDistance(listenerX, x, state.world?.length);
    const distance = Math.abs(delta), fade = bounds ? 1 : Math.max(0, Math.min(1, (2.5 * half - distance) / (1.5 * half)));
    if (fade <= 0) return;
    out.push({ cue, pan: Math.max(-1, Math.min(1, delta / (bounds ? half : 1.5 * half))) * 0.8, volume: volume * fade });
  };
  for (const event of events) {
    if (!(eventNumber(event) > since)) continue;
    const mine = event.candidate_id === localId;
    switch (event.type) {
      case 'HitResolved': {
        if (event.source_id === localId || event.target_id === localId) break;
        if (candidate(event.source_id) || candidate(event.target_id)) place(event.strong ? 'hit-heavy' : 'hit', event.x, 0.7);
        else place('scuffle', event.x, 0.4);
        break;
      }
      case 'AttackStarted': {
        if (event.actor_id === localId) break;
        const actor = candidate(event.actor_id);
        if (actor) place(HEAVY_ATTACKS.has(event.kind) ? 'swing-heavy' : 'swing', actor.x, 0.5);
        else place('swing-small', state.npcs?.find(npc => npc.id === event.actor_id)?.x, 0.25);
        break;
      }
      case 'CandidateKnockedDown': if (!mine) place('thud', candidate(event.candidate_id)?.x, 0.7); break;
      case 'SiteNeutralized': place('pop', building(event.target_id)?.x, 0.6); break;
      case 'CandidateKO': if (!mine && !bounds) place('ko', candidate(event.candidate_id)?.x, 0.8); break;
      case 'MeetingStarted': if (!mine) place('cheer', building(event.target_id)?.x, 0.6); break;
      case 'UltimateActivated': if (!mine) place('ultimate', candidate(event.candidate_id)?.x, 0.7); break;
      case 'ClosureSquadSent': place('siren', building(event.target_id)?.x, 0.9); break;
      case 'RaidStarted': place('whistle', building(event.target_id)?.x, 0.8); break;
      case 'BuildingClosed': place('slam', building(event.target_id)?.x, 0.8); break;
      case 'SatchelDetonated': place('explosion', candidate(event.candidate_id)?.x); break;
      case 'Ippon': place('ippon', candidate(event.candidate_id)?.x); break;
      case 'LizardTransformed': place('lizard', (candidate(event.target_id) ?? state.npcs?.find(npc => npc.id === event.target_id) ?? candidate(event.candidate_id))?.x, 0.9); break;
      default: if (BOSS_CUES[event.type]) place(BOSS_CUES[event.type], event.x); break;
    }
  }
  return out;
}
const ringDistance = (from, to, length) => length ? ringDelta(from, to, length) : to - from;

// Au-delà, les bruitages lointains sont ignorés ; au-delà du maximum, plus aucun (garde-fou téléphone).
const MAX_VOICES = 16, MAX_DISTANT_VOICES = 10;
const MUSIC_LEVEL = 0.24, MUSIC_DUCKED = 0.09, AMBIENCE_LEVEL = 1;

export class GameAudio {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage; this.ctx = null; this.track = null; this.wanted = null; this.ducked = false; this.lastPlayed = new Map();
    this.voices = 0; this.renderMs = 0; this.level = 0; this.queue = []; this.ambienceWanted = { meeting: 0 }; this.ambiencePlayers = new Map();
    try { this.muted = !!JSON.parse(storage?.getItem(SOUND_KEY) || '{}').muted; } catch { this.muted = false; }
  }
  /** À appeler lors d'un geste de l'utilisateur. */
  unlock() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return;
    if (!this.ctx) {
      try { this.ctx = new Context(); } catch { return; }
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.8; this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = this.ducked ? MUSIC_DUCKED : MUSIC_LEVEL; this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = 0.55; this.sfxBus.connect(this.master);
      this.ambienceBus = this.ctx.createGain(); this.ambienceBus.gain.value = AMBIENCE_LEVEL * (this.ducked ? 0.35 : 1); this.ambienceBus.connect(this.master);
      const length = this.ctx.sampleRate; this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0); for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.timer = setInterval(() => this.schedule(), 25);
      document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx.suspend(); else if (!this.held) void this.ctx.resume(); });
      if (this.wanted) this.music(this.wanted, true);
      void this.prepareLoops();
    }
    if (this.ctx.state === 'suspended' && !document.hidden && !this.held) void this.ctx.resume();
  }
  /** Silence complet pendant une publicité, sans changer le réglage du son du joueur. */
  hold(held) {
    this.held = held;
    if (!this.ctx) return;
    if (held) void this.ctx.suspend();
    else if (!document.hidden) void this.ctx.resume();
  }
  setMuted(muted) {
    this.muted = muted;
    try { this.storage?.setItem(SOUND_KEY, JSON.stringify({ muted })); } catch { /* Stockage indisponible : réglage pour cette session seulement. */ }
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }
  toggle() { this.setMuted(!this.muted); return this.muted; }
  /** Musique et ambiance plus discrètes pendant la pause. */
  duck(ducked) {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(ducked ? MUSIC_DUCKED : MUSIC_LEVEL, this.ctx.currentTime, 0.2);
    this.ambienceBus.gain.setTargetAtTime(AMBIENCE_LEVEL * (ducked ? 0.35 : 1), this.ctx.currentTime, 0.2);
  }
  /** Change de morceau : un nom de TRACKS, ou null pour le silence. Fondu enchaîné entre deux morceaux. */
  music(name, force = false) {
    if (this.wanted === name && !force) return;
    this.wanted = name; this.endAt = null;
    if (!this.ctx) return;
    const time = this.ctx.currentTime + 0.08;
    this.stopLoop(time);
    this.track = TRACKS[name] || null; this.step = 0; this.loop = 0;
    this.nextStep = time;
    // Morceau déjà précalculé : un seul lecteur en boucle remplace la synthèse note par note.
    if (this.loops?.has(name)) { this.startLoop(name, time, 0, true); this.track = null; }
    else if (this.track) this.request(name);
  }
  /** Couche « tension » du morceau : 0 (absente) à 1 (pleine). */
  intensity(value) {
    const level = Math.max(0, Math.min(1, value || 0));
    if (Math.abs(level - this.level) < 0.02) return;
    this.level = level;
    if (this.player?.layer) this.player.layer.gain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.8);
  }
  /** Volume de chaque ambiance (0 à 1), par exemple { meeting: 0.4 }. */
  ambience(levels) {
    for (const name of Object.keys(AMBIENCES)) {
      const level = Math.max(0, Math.min(1, levels[name] || 0));
      if (Math.abs(level - this.ambienceWanted[name]) < 0.02) continue;
      this.ambienceWanted[name] = level;
      const player = this.ambiencePlayers.get(name);
      if (player) player.gain.gain.setTargetAtTime(level, this.ctx.currentTime, 0.6);
    }
  }
  /** Calcule à l'avance les morceaux d'un mode ('debate', 'boss') et libère ceux d'un autre mode. */
  prepare(group) {
    for (const [name, track] of Object.entries(TRACKS)) {
      if (track.group === group) this.request(name, false);
      else if (track.group && this.loops?.has(name) && name !== this.wanted) { this.loops.delete(name); this.layers.delete(name); }
    }
  }
  request(name, first = true) {
    if (this.loops?.has(name) || this.queue.includes(name)) { if (first && this.queue.includes(name)) this.queue = [name, ...this.queue.filter(n => n !== name)]; return; }
    if (first) this.queue.unshift(name); else this.queue.push(name);
    if (this.loops && !this.rendering) void this.drain();
  }
  /** Calcule morceaux, bruitages et ambiances un par un, le morceau demandé d'abord (synthèse en direct en attendant). */
  async prepareLoops() {
    const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    if (!Offline || this.loops) return;
    this.loops = new Map(); this.layers = new Map();
    const core = Object.keys(TRACKS).filter(name => !TRACKS[name].group);
    this.queue = [...new Set([this.wanted, ...this.queue, 'cues', 'ambience', 'campaign', 'combat', 'results', 'sprint', ...core].filter(name => name && (TRACKS[name] || name === 'cues' || name === 'ambience')))];
    await this.drain();
  }
  async drain() {
    if (this.rendering) return;
    this.rendering = true;
    try {
      while (this.queue.length) {
        const name = this.queue.shift(), start = performance.now(), rate = this.ctx.sampleRate;
        if (name === 'cues') this.cues = await renderCues(rate, this.noise);
        else if (name === 'ambience') { for (const kind of Object.keys(AMBIENCES)) this.startAmbience(kind, await renderAmbience(kind, this.noise)); }
        else {
          const track = TRACKS[name];
          const buffer = await renderTrack(track, rate, this.noise);
          const layer = track.layer ? await renderTrack(track, rate, this.noise, 'layer') : null;
          // Morceau d'un mode déjà quitté pendant le calcul : inutile de le garder.
          if (track.group && TRACKS[this.wanted]?.group !== track.group && !this.queue.some(n => TRACKS[n]?.group === track.group)) { this.renderMs += performance.now() - start; continue; }
          this.loops.set(name, buffer); if (layer) this.layers.set(name, layer);
          // Morceau en cours de synthèse : relais par la boucle à la prochaine double croche, au même endroit.
          if (this.track === track && this.wanted === name) {
            const steps = track.harmony.length * 16;
            const position = (this.loop % (track.restingLoops ? 2 : 1)) * steps + this.step % steps;
            this.startLoop(name, Math.max(this.nextStep, this.ctx.currentTime), position * 60 / track.bpm / 4);
            this.track = null;
          }
        }
        this.renderMs += performance.now() - start;
      }
    } catch { /* Calcul impossible : la synthèse en direct reste en place. */ } finally { this.rendering = false; }
  }
  startLoop(name, time, offset, fadeIn = false) {
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    source.buffer = this.loops.get(name); source.loop = true;
    source.connect(gain); gain.connect(this.musicBus);
    if (fadeIn) { gain.gain.setValueAtTime(0, time); gain.gain.linearRampToValueAtTime(1, time + 0.06); }
    source.start(time, offset);
    this.player = { source, gain };
    const layerBuffer = this.layers?.get(name);
    if (layerBuffer) {
      // Couche « tension » lue en même temps, à la même position dans sa propre boucle.
      const layer = this.ctx.createBufferSource(), layerGain = this.ctx.createGain();
      layer.buffer = layerBuffer; layer.loop = true; layerGain.gain.value = this.level;
      layer.connect(layerGain); layerGain.connect(gain);
      layer.start(time, offset % layerBuffer.duration);
      this.player.layer = { source: layer, gain: layerGain };
    }
  }
  stopLoop(time) {
    if (!this.player) return;
    // Fondu : l'ancien morceau s'efface pendant que le nouveau commence.
    this.player.gain.gain.setTargetAtTime(0, time, 0.12);
    this.player.source.stop(time + 0.7);
    this.player.layer?.source.stop(time + 0.7);
    this.player = null;
  }
  startAmbience(name, buffer) {
    const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    source.buffer = buffer; source.loop = true; gain.gain.value = this.ambienceWanted[name];
    source.connect(gain); gain.connect(this.ambienceBus);
    source.start(this.ctx.currentTime, Math.random() * buffer.duration);
    this.ambiencePlayers.set(name, { source, gain, buffer });
  }
  schedule() {
    if (!this.track || this.ctx.state !== 'running') return;
    const track = this.track, sixteenth = 60 / track.bpm / 4, bars = track.harmony.length;
    // Après une longue pause de l'onglet, on repart de maintenant au lieu de rattraper.
    if (this.nextStep < this.ctx.currentTime - 0.2) this.nextStep = this.ctx.currentTime + 0.05;
    while (this.nextStep < this.ctx.currentTime + 0.12) {
      if (this.endAt != null && this.nextStep >= this.endAt) { this.track = null; return; }
      playStep(this, track, this.step % (bars * 16), this.loop, this.nextStep, this.musicBus);
      this.nextStep += sixteenth; this.step++;
      if (this.step % (bars * 16) === 0) this.loop++;
    }
  }
  tone(freq, time, duration, type, volume, destination, cutoff = 0, slideTo = 0) {
    const ctx = this.ctx, osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, time);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, time + duration);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    let output = osc;
    if (cutoff) { const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = cutoff; osc.connect(filter); output = filter; }
    output.connect(gain); gain.connect(destination);
    osc.start(time); osc.stop(time + duration + 0.02);
  }
  burst(time, duration, volume, destination, type, freq, attack = 0.002, sweepTo = 0) {
    const ctx = this.ctx, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = this.noise; filter.type = type; filter.frequency.setValueAtTime(freq, time);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, time + duration);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter); filter.connect(gain); gain.connect(destination);
    source.start(time, Math.random() * 0.5); source.stop(time + duration + 0.02);
  }
  /** Souffle dont le filtre glisse de from à to (voiture qui passe, sifflement). */
  sweep(time, duration, volume, destination, type, from, to, attack) { this.burst(time, duration, volume, destination, type, from, attack, to); }
  kick(time, destination, volume) { this.tone(150, time, 0.14, 'sine', volume, destination, 0, 42); }
  snare(time, destination, volume) { this.burst(time, 0.12, volume, destination, 'bandpass', 1800); this.tone(190, time, 0.06, 'triangle', volume * 0.5, destination); }
  hat(time, destination, volume) { this.burst(time, 0.035, volume, destination, 'highpass', 7000); }

  /** Petite musique de fin (victoire, qualification, défaite, élimination), après un délai en secondes ; la musique s'arrête à ce moment. */
  jingle(name, delay = 0) {
    if (!JINGLES[name] || !this.ctx) return;
    const start = this.ctx.currentTime + delay;
    this.stopLoop(start); this.endAt = start; this.wanted = null;
    this.play(`jingle:${name}`, { at: start });
  }
  /**
   * Bruitage court. pan : -1 (gauche) à 1 (droite) ; volume : 0 à 1 ; distant : son du monde, moins prioritaire.
   * Un même son répété trop vite est ignoré pour ne pas saturer.
   */
  play(name, { pan = 0, volume = 1, distant = false, at = null } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.voices >= (distant ? MAX_DISTANT_VOICES : MAX_VOICES)) return;
    const now = this.ctx.currentTime, key = distant ? `~${name}` : name, previous = this.lastPlayed.get(key) ?? -1;
    if (at == null && now - previous < 0.07) return;
    this.lastPlayed.set(key, now);
    const t = at ?? now + 0.005;
    let destination = this.sfxBus;
    if (pan && this.ctx.createStereoPanner) { const panner = this.ctx.createStereoPanner(); panner.pan.value = pan; panner.connect(destination); destination = panner; }
    if (volume !== 1) { const gain = this.ctx.createGain(); gain.gain.value = volume; gain.connect(destination); destination = gain; }
    const buffer = this.cues?.get(name);
    if (!buffer) { playCue(this, name, t, destination); return; }
    // Bruitage précalculé : un seul lecteur, avec une légère variation de hauteur pour éviter la répétition.
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    if (name === 'talk') source.playbackRate.value = 0.85 + Math.random() * 0.3;
    else if (!name.startsWith('jingle:') && name !== 'tick' && name !== 'tick-final') source.playbackRate.value = 1 + (Math.random() - 0.5) * 0.06;
    source.connect(destination);
    this.voices++; source.onended = () => { this.voices--; };
    source.start(t);
  }
  /** Mesures pour l'affichage `?perf` : voix en cours, mémoire des sons calculés, temps de calcul. */
  stats() {
    let samples = 0;
    for (const map of [this.loops, this.layers, this.cues]) for (const buffer of map?.values() ?? []) samples += buffer.length;
    for (const player of this.ambiencePlayers.values()) samples += player.buffer.length;
    return { voices: this.voices, mebibytes: samples * 4 / 1048576, renderMs: this.renderMs, ready: !!this.cues };
  }
}

// Sons de nos propres gestes, joués dès la prédiction chez un invité.
const EARLY_CUES = new Set(['hit', 'hit-heavy', 'swing', 'swing-heavy', 'dash', 'ultimate', 'dash-empty']);

/* Choisit la musique, sa tension et l'ambiance selon l'écran et la phase, et déclenche bruitages et jingles. */
export class SoundDirector {
  constructor(audio, hz, { screenUnits = 24 } = {}) { this.audio = audio; this.hz = hz; this.screenUnits = screenUnits; this.reset(); }
  reset() { this.lastEvent = null; this.phase = null; this.second = null; this.combatUntil = -1; this.early = []; this.mode = null; this.crowd = 0; this.frame = 0; }
  /**
   * Invité en débat : les sons de nos propres gestes (coup porté, ultime, saut rapide indisponible)
   * partent dès la prédiction, sans attendre l'hôte. Le même son confirmé par l'hôte dans les
   * 0,8 s qui suivent n'est pas rejoué.
   */
  predicted(events, state, { now = performance.now() } = {}) {
    if (!events?.length) return;
    const faction = state.candidates.find(c => c.id === state.local_candidate_id)?.faction_id;
    const { cues } = soundCues(events, -1, state.local_candidate_id, faction);
    for (const cue of cues) if (EARLY_CUES.has(cue)) { this.audio.play(cue); this.early.push({ cue, at: now }); }
  }
  /** combat : notre candidat est en position de combat (même détection que l'animation de garde). */
  update(state, { menu = false, paused = false, combat = false } = {}) {
    const audio = this.audio;
    if (menu) { audio.duck(false); audio.music('menu'); audio.intensity?.(0); audio.ambience?.({}); if (this.mode) audio.prepare?.(null); this.reset(); return; }
    const boss = state.mode === 'BOSS', debate = state.mode === 'DEBATE';
    if (state.mode !== this.mode) { this.mode = state.mode; audio.prepare?.(boss ? 'boss' : debate ? 'debate' : null); }
    audio.duck(paused || !!state.campaign_style_selection || (boss && state.phase !== 'FIGHT' && state.phase !== 'OVER'));
    const local = state.candidates.find(c => c.id === state.local_candidate_id), faction = local?.faction_id;
    if (state.phase !== this.phase) {
      const previous = this.phase; this.phase = state.phase;
      if (debate) {
        // Mode Débat : générique de plateau pendant le combat, jingle à la fin.
        if (state.phase === 'OVER') { audio.music(null); if (previous !== null) audio.jingle(state.winner_id === state.local_candidate_id ? 'victory' : 'defeat', 0.4); }
        else audio.music('debate');
      } else if (boss) {
        if (state.phase === 'OVER') { audio.music(null); if (previous !== null) audio.jingle(state.boss?.outcome === 'WON' ? 'victory' : 'defeat', 0.4); }
      } else if (state.phase === 'SECOND_ROUND_SPRINT') audio.music(local?.eliminated ? 'campaign' : 'sprint');
      else if (['FIRST_ROUND_RESULTS', 'RESULTS'].includes(state.phase)) {
        // Le jingle tombe avec le tampon « Qualifié / Élu » de la soirée électorale, après « Place au vote… » (resultsLead) :
        // jusque-là, musique de dépouillement.
        const delay = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0.2 : 3.2 + (this.resultsLead ?? 0);
        const success = state.phase === 'FIRST_ROUND_RESULTS' ? state.first_round_result?.ranking.slice(0, 2).includes(faction) : state.result?.winner === faction;
        if (previous !== null) { audio.music('results'); audio.jingle(state.phase === 'FIRST_ROUND_RESULTS' ? success ? 'qualified' : 'eliminated' : success ? 'victory' : 'defeat', delay); }
        else audio.music(null);
      }
    }
    if (boss && state.phase !== 'OVER') audio.music(`boss_${state.stage}`);
    if (!debate && !boss && state.phase === 'CAMPAIGN') {
      // Musique de combat tant qu'on est en garde, gardée 2 s de plus pour ne pas alterner à chaque esquive.
      if (combat) this.combatUntil = state.tick + 2 * this.hz;
      audio.music(state.tick <= this.combatUntil ? 'combat' : 'campaign');
    }
    this.atmosphere(state, local, { boss, debate }, paused);
    const newest = Math.max(0, ...(state.events || []).map(e => eventNumber(e) || 0));
    // Nouvelle partie ou premier affichage : on ne rejoue pas les anciens événements.
    if (this.lastEvent === null || newest < this.lastEvent) this.lastEvent = newest;
    const since = this.lastEvent;
    const { cues, last } = soundCues(state.events, since, state.local_candidate_id, faction);
    this.lastEvent = last;
    const now = performance.now();
    this.early = this.early.filter(e => now - e.at < 800);
    if (!paused) {
      for (const cue of cues) {
        // Déjà joué par la prédiction : pas de doublon.
        const early = this.early.findIndex(e => e.cue === cue);
        if (early >= 0) { this.early.splice(early, 1); continue; }
        audio.play(cue);
      }
      for (const sound of spatialCues(state.events, since, state, { listenerX: local?.x ?? 0, screenUnits: this.screenUnits })) {
        audio.play(sound.cue, { pan: sound.pan, volume: sound.volume, distant: true });
      }
    }
    if (debate && state.phase === 'COUNTDOWN' && !paused) {
      // Pendant l’annonce du thème, pas de tic : seulement sur 3, 2, 1.
      const second = Math.ceil(state.countdown_ticks / this.hz);
      if (second !== this.second && second > 0 && state.countdown_ticks <= (state.countdown_digit_ticks ?? Infinity)) audio.play('tick');
      this.second = second;
    }
    if (state.phase === 'SECOND_ROUND_SPRINT' && !paused) {
      const second = Math.ceil((state.sprint_remaining_ticks || 0) / this.hz);
      if (second !== this.second && second > 0 && second <= 10) audio.play(second <= 3 ? 'tick-final' : 'tick');
      this.second = second;
    }
  }
  /** Tension de la musique, applaudissements des meetings proches et voix du candidat qui convainc, quelques fois par seconde. */
  atmosphere(state, local, { boss, debate }, paused) {
    if (!this.audio.intensity) return;
    const audio = this.audio, now = performance.now();
    // Persuasion : tant que notre candidat convainc des habitants, il « parle » par petites phrases.
    if (!paused && !boss && !debate && local?.persuasion_target_ids?.length && now - (this.talkAt ?? -Infinity) > 650 + Math.random() * 400) { this.talkAt = now; audio.play('talk'); }
    if (this.frame++ % 6) return;
    const hpRatio = c => c.debate_initial_hp ? Math.max(0, c.debate_hp / c.debate_initial_hp) : 1;
    if (boss) audio.intensity((0.7 - (state.boss?.segments?.[state.stage] ?? 1)) / 0.4);
    else if (debate) audio.intensity((0.6 - Math.min(1, ...state.candidates.filter(c => !c.is_ko).map(hpRatio))) / 0.4);
    // La tension monte sur les trois derniers mois de campagne.
    else audio.intensity(state.phase === 'CAMPAIGN' ? (90 - (state.days_remaining ?? 365)) / 60 : 0);
    let meeting = 0;
    if (!boss && !debate && (state.phase === 'CAMPAIGN' || state.phase === 'SECOND_ROUND_SPRINT') && local?.x != null) {
      // Meetings en cours à portée d'oreille : la salle applaudit, plus fort en s'approchant.
      const half = this.screenUnits / 2;
      for (const building of state.buildings || []) {
        if (!building.meeting_candidate_id) continue;
        const distance = Math.abs(ringDistance(local.x, building.x, state.world?.length));
        meeting = Math.max(meeting, Math.min(1, (2.5 * half - distance) / (1.5 * half)));
      }
    }
    audio.ambience({ meeting });
  }
}
