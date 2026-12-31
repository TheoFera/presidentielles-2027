/* Son du jeu : prises de combat enregistrées et synthèse Web Audio.
   Le navigateur n'autorise le son qu'après un premier geste (clic, toucher, touche) : unlock() s'en charge.
   Pour rester léger sur téléphone, presque tout est calculé une seule fois (OfflineAudioContext, hors du
   fil du jeu) puis rejoué comme un enregistrement : un lecteur par son au lieu de plusieurs générateurs.
   Le son ne lit que l'état affiché : il ne change jamais la simulation. */
import { ringDelta } from '../../simulation/world.js';
import { npcGender } from '../../simulation/npc-appearance.js';
import { serviceOrderPose } from '../personnages/service-order-sprites.js';
import { combatClips, crowdClips, loadCombatBank, loadCrowdBank, meetingLoop } from './combat-sounds.js';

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
    case 'crowd': v.burst(t, 0.55, 0.18, bus, 'bandpass', 1150, 0.09); break;
    case 'cheer': case 'ovation': case 'ovation-ultimate': case 'ovation-ko': v.burst(t, 0.9, 0.12, bus, 'bandpass', 1300, 0.15); ['G4', 'C5', 'E5'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.09, 0.25, 'square', 0.06, bus, 2800)); break;
    case 'hit': case 'hit-second': case 'hit-heavy': case 'hurt': v.impact(name, t, bus); break;
    case 'hit-charged': v.impact('hit-heavy', t, bus); break;
    case 'ko': v.impact('hit-heavy', t, bus); v.tone(440, t + 0.05, 0.65, 'sawtooth', 0.09, bus, 1800, 55); break;
    // Dash sans charge : petit bruit sourd et descendant, « à vide ».
    case 'dash-empty': v.tone(160, t, 0.09, 'square', 0.06, bus, 900, 90); break;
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
    // Poudre de perlimpinpin : long souffle et grelots ; puis tête qui tourne (notes qui montent et redescendent).
    case 'powder': v.sweep(t, 0.55, 0.16, bus, 'bandpass', 900, 3200, 0.2); ['B6', 'E7', 'G#7', 'B7'].forEach((note, i) => v.tone(f(n(note)), t + 0.35 + i * 0.05, 0.16, 'sine', 0.05, bus)); break;
    case 'confused': [520, 700, 520, 700, 460].forEach((hz, i) => v.tone(hz, t + i * 0.08, 0.1, 'triangle', 0.1, bus, 0, hz * 0.8)); break;
    // Minute de silence : les quatre coups de timbale de la radio de Londres, sur un léger souffle de poste.
    case 'speech': [[0, .16], [.24, .16], [.48, .16], [.72, .5]].forEach(([d, length]) => { v.tone(98, t + d, length, 'sine', 0.4, bus, 0, 88); v.burst(t + d, 0.05, 0.12, bus, 'lowpass', 500); }); v.burst(t, 1.3, 0.025, bus, 'bandpass', 2400, 0.1); break;
    // Éclair de Jupiter : claquement sec, puis grondement.
    case 'thunder': v.burst(t, 0.09, 0.4, bus, 'highpass', 2200, 0.001); v.kick(t + 0.02, bus, 0.5); v.burst(t + 0.05, 0.8, 0.28, bus, 'lowpass', 420, 0.01); break;
    // Boss final.
    case 'flashball': v.burst(t, 0.05, 0.3, bus, 'bandpass', 1200); v.tone(300, t, 0.08, 'square', 0.08, bus, 1200, 120); v.sweep(t, 0.3, 0.06, bus, 'highpass', 1500, 4000, 0.05); break;
    case 'windup': v.tone(300, t, 0.4, 'sawtooth', 0.05, bus, 1800, 1200); break;
    case 'slap': v.burst(t, 0.06, 0.35, bus, 'highpass', 2500, 0.001); v.burst(t, 0.04, 0.2, bus, 'bandpass', 1200, 0.001); break;
    case 'split': ['E6', 'B6', 'E7'].forEach((note, i) => v.tone(f(n(note)), t + i * 0.03, 0.25, 'sine', 0.06, bus)); v.sweep(t, 0.35, 0.04, bus, 'bandpass', 5000, 1500, 0.02); break;
    case 'pop': v.tone(600, t, 0.07, 'sine', 0.15, bus, 0, 1400); v.burst(t, 0.05, 0.1, bus, 'bandpass', 2000); break;
    case 'shockwave': v.tone(70, t, 0.6, 'sine', 0.5, bus, 0, 35); v.burst(t, 0.7, 0.3, bus, 'lowpass', 250, 0.02); break;
    // Coups des candidats : souffle du geste, plus grave et plus long pour un coup fort.
    case 'swing': v.burst(t, 0.12, 0.31, bus, 'bandpass', 1650, 0.041); v.tone(420, t, 0.1, 'triangle', 0.11, bus, 0, 120); break;
    case 'swing-heavy': v.sweep(t, 0.22, 0.16, bus, 'bandpass', 500, 1800, 0.06); v.tone(140, t + 0.04, 0.12, 'sine', 0.12, bus, 0, 70); break;
    case 'swing-small': v.sweep(t, 0.09, 0.07, bus, 'bandpass', 1200, 3000, 0.02); break;
    case 'dive': v.burst(t, 0.24, 0.24, bus, 'bandpass', 1200, 0.09); v.tone(540, t, 0.23, 'triangle', 0.13, bus, 0, 105); break;
    // Charge : pulsations qui montent, puis note claire à pleine puissance.
    case 'charge': for (let i = 0; i < 10; i++) v.tone(145 + 5 * i * i, t + 0.11 * i - 0.0037 * i * i, 0.11, 'triangle', 0.08 + 0.011 * i, bus); break;
    case 'ready': v.tone(1175, t, 0.19, 'triangle', 0.17, bus, 0, 1520); break;
    case 'dodge': v.tone(820, t, 0.17, 'sine', 0.14, bus, 0, 1940); break;
    case 'jump': v.tone(165, t, 0.14, 'triangle', 0.12, bus, 0, 450); break;
    case 'land': v.kick(t, bus, 0.27); v.burst(t, 0.1, 0.32, bus, 'lowpass', 1250); v.burst(t + 0.044, 0.09, 0.12, bus, 'bandpass', 2100); break;
    case 'fall': v.tone(850, t, 0.43, 'triangle', 0.18, bus, 0, 80); break;
    // Bouclier, garde qui s'équipe, coup de micro : choc métallique. Descente de véhicule : froissement. Alerte : deux notes montantes.
    case 'clank': for (const hz of [432, 977, 2115]) v.tone(hz, t, 0.28, 'sine', 0.09, bus); break;
    case 'rustle': for (const d of [0, 0.09]) v.burst(t + d, 0.12, 0.09, bus, 'highpass', 2900, 0.034); break;
    case 'warning': for (const d of [0, 0.15]) v.tone(590, t + d, 0.14, 'square', 0.08, bus, 1900, 890); break;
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
    default: break;
  }
}
// Durée à calculer pour chaque bruitage (la fin silencieuse est retirée).
const CUE_SECONDS = { rotor: 2.8, thunder: 1, powder: 0.8, speech: 1.6, siren: 1.6, ippon: 1.3, explosion: 1.1, cheer: 1.1, reveal: 1, 'ultimate-ready': 1.2, news: 0.7, ko: 0.8, poll: 0.8, charge: 0.9 };
export const CUES = ['ui', 'coin', 'cash', 'recruit', 'build', 'purchase', 'poll', 'cheer', 'crowd', 'ovation', 'ovation-ultimate', 'ovation-ko', 'hit', 'hit-second', 'hit-heavy', 'hurt', 'dash-empty', 'ko', 'ultimate', 'ultimate-ready', 'news', 'reveal', 'shutter', 'rotor', 'tick', 'tick-final',
  'siren', 'whistle', 'slam', 'explosion', 'ippon', 'lizard', 'powder', 'confused', 'speech', 'thunder', 'flashball', 'windup', 'slap', 'split', 'pop', 'shockwave',
  'swing', 'swing-heavy', 'swing-small', 'dive', 'charge', 'ready', 'dodge', 'jump', 'land', 'fall', 'clank', 'rustle', 'warning', 'hit-charged', 'charged-h', 'charged-f', 'effort-h', 'effort-f', 'pain-h', 'pain-f', 'scuffle', 'thud', 'dash', 'talk', 'rally', 'equip', 'coin-drop', 'bell', 'scooter', 'press', 'respawn', 'special', ...Object.keys(JINGLES).map(name => `jingle:${name}`)];
function cueSeconds(name) {
  if (!name.startsWith('jingle:')) return CUE_SECONDS[name] ?? 0.6;
  const jingle = JINGLES[name.slice(7)], last = jingle.notes.at(-1);
  return (last.step + last.length) * 60 / jingle.bpm / 4 * 1.45 + 0.1;
}
// Les petits coups réutilisent les mêmes prises à un volume plus bas.
const sharedClips = { 'swing-small': 'swing', scuffle: 'hit', dodge: 'clank' };
const syntheticCues = CUES.filter(name => !combatClips[name] && !crowdClips[name] && !sharedClips[name]);
/** Chaque bruitage synthétique est calculé une seule fois, puis découpé et rogné. */
async function renderCues(sampleRate, noise) {
  const starts = []; let length = 0;
  for (const name of syntheticCues) { starts.push(length); length += Math.round((cueSeconds(name) + 0.05) * sampleRate); }
  const ctx = offlineContext(length, sampleRate), voice = offlineVoice(ctx, noise);
  // Quelques bruitages à la fois, pour ne pas créer tous les générateurs d'un coup au premier toucher.
  const batch = 5, schedule = from => { for (let i = from; i < Math.min(from + batch, syntheticCues.length); i++) playCue(voice, syntheticCues[i], starts[i] / sampleRate, ctx.destination); };
  for (let from = 0; from < syntheticCues.length; from += batch) {
    if (!from || typeof ctx.suspend !== 'function') schedule(from);
    else ctx.suspend(starts[from] / sampleRate - 0.04).then(() => { schedule(from); return ctx.resume(); });
  }
  const rendered = (await ctx.startRendering()).getChannelData(0), buffers = new Map();
  syntheticCues.forEach((name, i) => {
    const from = starts[i], to = i + 1 < syntheticCues.length ? starts[i + 1] : length;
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
// Événements du joueur local traduits directement en un bruitage (les autres cas sont dans soundCues).
const OWN_CUES = {
  DashStarted: 'dash', DashEvadedHit: 'dodge', CandidateKnockedDown: 'thud', CandidateRespawned: 'respawn', DonationDropped: 'coin-drop', SpecialTriggered: 'special',
  PressTeamWarning: 'warning', PressTeamArrived: 'press', MeetingValidated: 'ovation', MeetingCancelled: 'dash-empty', UltimateDecayStarted: 'dash-empty',
  BardellaGuardianTriggered: 'clank', CandidateTeleported: 'split',
};
// Ultimes qui ont leur propre bruitage ; les autres gardent le son commun.
const POWER_CUES = { HOLOGRAMS: 'split', WAVE: 'shockwave', FIRE: 'explosion', KARCHER: 'dash', CHAINSAW: 'dash', BARDELLA: 'clank', BARRIER: 'clank', POWDER: 'powder', SILENCE: 'speech' };
// Les prises de voix suivent la silhouette affichée, transformation comprise.
const fighterVoice = actor => !actor.bardella_form && ['le_pen', 'arthaud', 'brigitte'].includes(actor.faction_id) ? 'f' : 'h';
/**
 * Traduit les nouveaux événements de la simulation en bruitages pour le joueur local.
 * state (facultatif) ajoute les cris et distingue le deuxième coup d'un enchaînement.
 */
export function soundCues(events = [], since, localId, faction, state = null) {
  const cues = []; let last = since;
  const shout = type => { const actor = state?.candidates.find(c => c.id === localId); if (actor) cues.push(`${type}-${fighterVoice(actor)}`); };
  const attack = event => state?.attacks?.find(a => a.id === event.attack_id);
  for (const event of events) {
    const number = eventNumber(event);
    if (!(number > since)) continue;
    last = Math.max(last, number);
    const mine = event.candidate_id === localId;
    if (event.type === 'MoneyPickedUp' && mine) cues.push('coin');
    else if (mine && OWN_CUES[event.type]) cues.push(OWN_CUES[event.type]);
    else if (event.type === 'FundingCollected' && mine) cues.push('cash');
    else if (PARTISAN_EVENTS.has(event.type) && event.faction_id === faction) cues.push('recruit');
    else if (['SiteCaptured', 'HeadquartersEstablished'].includes(event.type) && mine) cues.push('build');
    else if (['BuildingUpgraded', 'TractOrdered'].includes(event.type) && mine) cues.push('purchase');
    else if (event.type === 'PollPurchased' && event.faction_id === faction) cues.push('poll');
    else if (event.type === 'MeetingStarted' && mine) cues.push('ovation');
    // Coup d'annonce de la scène d'ouverture : la foule acclame, les journalistes détalent.
    else if (event.type === 'CampaignIntroStrike' && mine) cues.push('hit', 'cheer');
    else if (event.type === 'HitResolved' && event.source_id === localId) {
      const current = attack(event);
      const full = current?.kind === 'CHARGED' && !current.partial;
      cues.push(full ? 'hit-charged' : event.strong ? 'hit-heavy' : current?.step === 2 ? 'hit-second' : 'hit');
    }
    else if (event.type === 'HitResolved' && event.target_id === localId) {
      const current = attack(event);
      cues.push(current?.kind === 'CHARGED' && !current.partial ? 'hit-charged' : 'hurt');
      if (event.strong) shout('pain');
      if (current?.kind === 'MICROPHONE') cues.push('clank');
    }
    else if (event.type === 'DashUnavailable' && mine) cues.push('dash-empty');
    else if (event.type === 'AttackStarted' && event.actor_id === localId) {
      const heavy = HEAVY_ATTACKS.has(event.kind) || event.combo_step >= 3;
      cues.push(event.kind === 'DIVE' ? 'dive' : heavy ? 'swing-heavy' : 'swing');
      if (heavy) shout(event.kind === 'CHARGED' && !attack(event)?.partial ? 'charged' : 'effort');
    }
    // Pertes de notre camp : entendues même de loin.
    else if (event.type === 'BuildingClosed' && event.owner_id === faction) cues.push('slam');
    else if (event.type === 'SiteNeutralized' && event.previous_owner_id === faction) cues.push('dash-empty');
    else if (event.type === 'NpcNeutralized' && event.previous_faction_id === faction) cues.push('dash-empty');
    else if (event.type === 'MilitantGroupFormed' && event.faction_id === faction) cues.push('rally');
    else if (event.type === 'MilitantEquipped' && event.faction_id === faction) cues.push('equip');
    else if (event.type === 'VehicleMounted' && mine) cues.push(event.vehicle_type === 'velo' ? 'bell' : 'scooter');
    else if (event.type === 'CandidateKO' && mine) cues.push('ko');
    else if (event.type === 'DebateKnockout') {
      cues.push('ko');
      if (state?.mode === 'BOSS') cues.push('cheer');
    }
    else if (event.type === 'DebateFightStarted') cues.push('tick-final');
    // Boss final : l’hélicoptère de Macron arrive, puis repart.
    else if (event.type === 'BossHelicopter') cues.push('rotor');
    else if (event.type === 'DebateRoundStarted') cues.push('news');
    else if (event.type === 'UltimateActivated' && mine) cues.push(POWER_CUES[event.kind] ?? 'ultimate');
    else if (event.type === 'UltimateReady' && mine) cues.push('ultimate-ready');
    else if (event.type === 'StartCampaignEvent') cues.push('news');
    else if (event.type === 'DayChanged' && event.days_remaining > 0 && event.days_remaining <= 5) cues.push('tick');
  }
  return { cues, last };
}

const BOSS_CUES = { BossFlashball: 'flashball', BossSlapWindup: 'windup', BossSlap: 'slap', BossSplit: 'split', BossDoublePopped: 'pop', BossShockwave: 'shockwave', BossCrsWave: 'siren', BossReinforcements: 'whistle', BossContinue: 'ready', BossJupiter: 'split', BossJupiterAim: 'windup', BossLightning: 'thunder', BossJupiterLanded: 'land' };
/**
 * Bruitages du monde autour du joueur (combats des autres, sirènes, meetings adverses, ultimes, boss),
 * placés à gauche ou à droite selon leur position et plus faibles au loin. Hors de portée : ignorés.
 * Renvoie [{ cue, pan (-1 à 1), volume (0 à 1) }].
 */
export function spatialCues(events = [], since, state, { listenerX = 0, screenUnits = 24, localId = state.local_candidate_id } = {}) {
  const out = [];
  const candidate = id => state.candidates.find(c => c.id === id);
  const building = id => state.buildings?.find(b => b.id === id);
  const bounds = state.debate_bounds, half = bounds ? Math.max(1, (bounds.max - bounds.min) / 2) : screenUnits / 2;
  const faction = candidate(localId)?.faction_id;
  // Cri d'un personnage touché, dans le registre de sa silhouette.
  const pain = (id, direct = false) => {
    const fighter = candidate(id), npc = fighter ? null : state.npcs?.find(n => n.id === id);
    if (fighter || npc) place(`pain-${fighter ? fighterVoice(fighter) : npc.so_assignment?.gender ?? npcGender(npc, state)}`, (fighter ?? npc).x, fighter ? 0.82 : 0.5, direct);
  };
  const place = (cue, x, volume = 1, direct = false) => {
    if (x == null || !Number.isFinite(x)) { out.push({ cue, pan: 0, volume }); return; }
    // Arène du débat ou du boss : tout s'entend, placé par rapport au centre. Campagne : par rapport au joueur.
    const delta = bounds ? x - (bounds.min + bounds.max) / 2 : ringDistance(listenerX, x, state.world?.length);
    const distance = Math.abs(delta), fade = bounds ? 1 : Math.max(0, Math.min(1, (2.5 * half - distance) / (1.5 * half)));
    if (fade <= 0) return;
    const sound = { cue, pan: Math.max(-1, Math.min(1, delta / (bounds ? half : 1.5 * half))) * 0.8, volume: volume * fade };
    if (direct) sound.direct = true;
    out.push(sound);
  };
  for (const event of events) {
    if (!(eventNumber(event) > since)) continue;
    const mine = event.candidate_id === localId;
    switch (event.type) {
      case 'HitResolved': {
        if (event.source_id === localId && event.strong) pain(event.target_id, true);
        if (event.source_id === localId || event.target_id === localId) break;
        if (candidate(event.source_id) || candidate(event.target_id)) place(event.strong ? 'hit-heavy' : 'hit', event.x, 0.7);
        else place('scuffle', event.x, 0.4);
        break;
      }
      case 'AttackStarted': {
        if (event.actor_id === localId) break;
        const actor = candidate(event.actor_id);
        if (actor) {
          const heavy = HEAVY_ATTACKS.has(event.kind) || event.combo_step >= 3;
          place(heavy ? 'swing-heavy' : 'swing', actor.x, 0.5);
          if (heavy) place(`effort-${fighterVoice(actor)}`, actor.x, 0.68);
        } else place('swing-small', state.npcs?.find(npc => npc.id === event.actor_id)?.x, 0.25);
        break;
      }
      case 'CandidateKnockedDown':
        if (!mine) {
          // La chute est annoncée juste avant l'impact dans le journal.
          const direct = events.some(e => e.type === 'HitResolved' && e.source_id === localId && e.target_id === event.candidate_id && e.tick === event.tick);
          place('thud', candidate(event.candidate_id)?.x, 0.7, direct);
        }
        break;
      case 'NpcDemobilized': pain(event.npc_id); break;
      case 'GuardEquipped': place('clank', state.npcs?.find(npc => npc.id === event.npc_id)?.x, 0.4); break;
      case 'DebateFall': place('fall', candidate(event.candidate_id)?.x, 0.8); break;
      case 'SiteNeutralized': if (event.previous_owner_id !== faction) place('pop', building(event.target_id)?.x, 0.6); break;
      case 'CandidateKO': if (!mine && !bounds) place('ko', candidate(event.candidate_id)?.x, 0.8); break;
      case 'MeetingStarted': case 'MeetingValidated': if (!mine) place('ovation', building(event.target_id)?.x, 0.6); break;
      case 'UltimateActivated': if (!mine) place(POWER_CUES[event.kind] ?? 'ultimate', candidate(event.candidate_id)?.x, 0.7); break;
      case 'ClosureSquadSent': place('siren', building(event.target_id)?.x, 0.9); break;
      case 'RaidStarted': place('whistle', building(event.target_id)?.x, 0.8); break;
      case 'BuildingClosed': if (event.owner_id !== faction) place('slam', building(event.target_id)?.x, 0.8); break;
      case 'SatchelDetonated': place('explosion', candidate(event.candidate_id)?.x); break;
      case 'Ippon': place('ippon', candidate(event.candidate_id)?.x); break;
      case 'CandidateConfused': place('confused', candidate(event.target_id)?.x, 0.9); break;
      case 'LizardTransformed': place('lizard', (candidate(event.target_id) ?? state.npcs?.find(npc => npc.id === event.target_id) ?? candidate(event.candidate_id))?.x, 0.9); break;
      default: if (BOSS_CUES[event.type]) place(BOSS_CUES[event.type], event.x); break;
    }
  }
  return out;
}
const ringDistance = (from, to, length) => length ? ringDelta(from, to, length) : to - from;

// Au-delà, les bruitages lointains sont ignorés ; au-delà du maximum, plus aucun (garde-fou téléphone).
const desktopLimits = { total: 16, common: 12, distant: 10 };
const mobileLimits = { total: 8, common: 5, distant: 3 };
const PRIORITY = new Set(['hit', 'hit-second', 'hit-heavy', 'hit-charged', 'hurt', 'ko', 'dodge', 'ready', 'warning', 'ultimate', 'ultimate-ready', 'slap', 'windup', 'explosion', 'shockwave', 'tick-final', 'cheer', 'ovation', 'ovation-ultimate', 'ovation-ko']);
// Délai minimal (s) avant de rejouer le même son ; 0,07 s pour les autres. Les cris partagent leur délai.
const INTERVALS = { recruit: 0.32, rustle: 0.35, cheer: 0.8, ovation: 0.8, clank: 0.18, land: 0.15, swing: 0.12, 'dash-empty': 0.2 };
const isVoice = name => name.startsWith('effort-') || name.startsWith('pain-') || name.startsWith('charged-');
const MUSIC_LEVEL = 0.24, MUSIC_DUCKED = 0.09, SFX_LEVEL = 0.55;
// Fond de meeting au pied de l'estrade : présent, mais toujours sous la musique.
const MEETING_LEVEL = 0.4;

export class GameAudio {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage; this.ctx = null; this.track = null; this.wanted = null; this.ducked = false; this.lastPlayed = new Map();
    this.voices = 0; this.distantVoices = 0; this.playing = new Map(); this.renderMs = 0; this.level = 0; this.queue = [];
    this.limits = globalThis.matchMedia?.('(pointer: coarse)').matches ? mobileLimits : desktopLimits;
    this.muted = false; this.musicLevel = 1; this.effectsLevel = 1;
    try {
      const saved = JSON.parse(storage?.getItem(SOUND_KEY) || '{}');
      this.muted = !!saved.muted;
      for (const key of ['musicLevel', 'effectsLevel']) if (Number.isFinite(saved[key])) this[key] = Math.max(0, Math.min(1, saved[key]));
    } catch { /* Réglages par défaut. */ }
  }
  /** À appeler lors d'un geste de l'utilisateur. */
  unlock() {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return;
    if (!this.ctx) {
      try { this.ctx = new Context(); } catch { return; }
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.8; this.master.connect(this.ctx.destination);
      // impactBus : baisse très brève de la musique sous les gros coups (accent).
      this.impactBus = this.ctx.createGain(); this.impactBus.connect(this.master);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = this.musicGain(); this.musicBus.connect(this.impactBus);
      this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = this.effectsLevel * SFX_LEVEL; this.sfxBus.connect(this.master);
      // Les jingles de fin sont de la musique : ils suivent son réglage.
      this.jingleBus = this.ctx.createGain(); this.jingleBus.gain.value = this.musicLevel * SFX_LEVEL; this.jingleBus.connect(this.master);
      const length = this.ctx.sampleRate; this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0); for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.timer = setInterval(() => this.schedule(), 25);
      document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx.suspend(); else if (!this.held) void this.ctx.resume(); });
      if (this.wanted) this.music(this.wanted, true);
      this.prepareCombat();
      void this.prepareLoops();
    }
    if (this.ctx.state === 'suspended' && !document.hidden && !this.held) void this.ctx.resume();
  }
  /** Un chargement au premier geste avec les bruitages actifs, jamais dans la boucle du jeu. */
  prepareCombat() {
    if (!this.ctx || this.combatLoading || this.muted || !this.effectsLevel) return;
    this.combatLoading = loadCombatBank(this.ctx).then(bank => { this.combatBank = bank; })
      .catch(() => { /* En cas de coupure, les effets de secours restent disponibles. */ });
    loadCrowdBank(this.ctx).then(bank => { this.crowdBank = bank; })
      .catch(() => { /* Sans la piste du public : réactions synthétiques, pas de fond de meeting. */ });
  }
  /** Silence complet pendant une publicité, sans changer le réglage du son du joueur. */
  hold(held) {
    this.held = held;
    if (!this.ctx) return;
    if (held) void this.ctx.suspend();
    else if (!document.hidden) void this.ctx.resume();
  }
  musicGain() { return this.musicLevel * (this.ducked ? MUSIC_DUCKED : MUSIC_LEVEL); }
  /** Volumes choisis par le joueur, de 0 à 1 (enregistrés par saveLevels). */
  setLevels(music, effects) {
    this.musicLevel = music; this.effectsLevel = effects;
    this.prepareCombat();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(this.musicGain(), now, 0.03);
    this.jingleBus.gain.setTargetAtTime(music * SFX_LEVEL, now, 0.03);
    this.sfxBus.gain.setTargetAtTime(effects * SFX_LEVEL, now, 0.03);
  }
  saveLevels() {
    const { muted, musicLevel, effectsLevel } = this;
    try { this.storage?.setItem(SOUND_KEY, JSON.stringify({ muted, musicLevel, effectsLevel })); } catch { /* Stockage indisponible : réglage pour cette session seulement. */ }
  }
  setMuted(muted) {
    this.muted = muted; this.saveLevels();
    this.prepareCombat();
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }
  toggle() { this.setMuted(!this.muted); return this.muted; }
  /** Musique plus discrète pendant la pause. */
  duck(ducked) {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(this.musicGain(), this.ctx.currentTime, 0.2);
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
  /** Calcule morceaux et bruitages un par un, le morceau demandé d'abord (synthèse en direct en attendant). */
  async prepareLoops() {
    const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    if (!Offline || this.loops) return;
    this.loops = new Map(); this.layers = new Map();
    const core = Object.keys(TRACKS).filter(name => !TRACKS[name].group);
    this.queue = [...new Set([this.wanted, ...this.queue, 'cues', 'campaign', 'combat', 'results', 'sprint', ...core].filter(name => name && (TRACKS[name] || name === 'cues')))];
    await this.drain();
  }
  async drain() {
    if (this.rendering) return;
    this.rendering = true;
    try {
      while (this.queue.length) {
        const name = this.queue.shift(), start = performance.now(), rate = this.ctx.sampleRate;
        if (name === 'cues') this.cues = await renderCues(rate, this.noise);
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
    // Muet dès la création : sinon le premier échantillon peut passer à plein volume (petit claquement).
    gain.gain.value = 0.0001;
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

  /** Coup : claquement, corps dans les médiums, puis percussion descendante ; plus long et plus grave s'il est fort. */
  impact(name, t, bus) {
    const heavy = name === 'hit-heavy', second = name === 'hit-second', hurt = name === 'hurt';
    this.burst(t, 0.058, 0.52, bus, 'bandpass', second ? 3350 : 2150);
    this.burst(t + 0.009, heavy ? 0.19 : 0.092, 0.49, bus, 'bandpass', hurt ? 690 : 1060, 0.006);
    this.tone(second ? 510 : 375, t, 0.09, 'triangle', 0.25, bus, 0, 145);
    this.tone(heavy ? 194 : 230, t + 0.008, heavy ? 0.27 : 0.107, 'sine', heavy ? 0.56 : 0.38, bus, 0, heavy ? 64 : 102);
    if (heavy) { this.burst(t + 0.035, 0.12, 0.39, bus, 'highpass', 2400); this.tone(288, t + 0.047, 0.2, 'triangle', 0.27, bus, 0, 86); }
    if (hurt) this.tone(310, t + 0.018, 0.19, 'square', 0.085, bus, 1500, 85);
  }
  /** Réduction très brève de la musique, indépendante du volume choisi et de la pause. */
  accent(ko) {
    const gain = this.impactBus.gain, t = this.ctx.currentTime;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(ko ? 0.22 : 0.54, t, 0.006);
    gain.setTargetAtTime(1, t + (ko ? 0.14 : 0.055), ko ? 0.055 : 0.032);
  }

  /**
   * Fond de foule d'un meeting : un seul lecteur en boucle, dont le volume (0 à 1) et le côté
   * glissent en douceur. À 0, il s'éteint en fondu puis libère sa place.
   */
  meetingCrowd(level, pan = 0) {
    if (this.ctx?.state !== 'running') return;
    const now = this.ctx.currentTime, wanted = this.muted || !this.effectsLevel ? 0 : level;
    let bed = this.meetingBed;
    if (!bed) {
      if (!wanted || !this.crowdBank || this.voices >= this.limits.total) return;
      const source = this.ctx.createBufferSource(), gain = this.ctx.createGain(), panner = this.ctx.createStereoPanner?.();
      source.buffer = this.crowdBank.buffer; source.loop = true;
      source.loopStart = meetingLoop.start / 1000; source.loopEnd = (meetingLoop.start + meetingLoop.duration) / 1000;
      gain.gain.value = 0;
      source.connect(gain);
      if (panner) { panner.pan.value = pan; gain.connect(panner); panner.connect(this.sfxBus); } else gain.connect(this.sfxBus);
      // Départ à un endroit quelconque de la boucle : deux meetings ne commencent pas pareil.
      source.start(now, source.loopStart + Math.random() * meetingLoop.duration / 1000);
      this.voices++;
      bed = this.meetingBed = { source, gain, panner, level: 0, pan, quietAt: null };
    }
    if (Math.abs(wanted - bed.level) > 0.01 || !wanted && bed.level) {
      bed.level = wanted; bed.quietAt = wanted ? null : now;
      bed.gain.gain.setTargetAtTime(wanted * MEETING_LEVEL, now, 0.5);
    }
    if (wanted && Math.abs(pan - bed.pan) > 0.02) { bed.pan = pan; bed.panner?.pan.setTargetAtTime(pan, now, 0.3); }
    if (bed.quietAt != null && now - bed.quietAt > 3) { bed.source.stop(); this.voices--; this.meetingBed = null; }
  }

  /** Petite musique de fin (victoire, qualification, défaite, élimination), après un délai en secondes ; la musique s'arrête à ce moment. */
  jingle(name, delay = 0) {
    if (!JINGLES[name] || !this.ctx) return;
    const start = this.ctx.currentTime + delay;
    this.stopLoop(start); this.endAt = start; this.wanted = null;
    this.play(`jingle:${name}`, { at: start });
  }
  /**
   * Bruitage court. pan : -1 (gauche) à 1 (droite) ; volume : 0 à 1 ; distant : son du monde, moins prioritaire.
   * Un même son répété trop vite est ignoré pour ne pas saturer. force : joué quoi qu'il arrive,
   * en libérant au besoin la place du son le plus ancien (une réaction du public d'abord).
   */
  play(name, { pan = 0, volume = 1, distant = false, direct = false, at = null, delay = 0, force = false } = {}) {
    const jingle = name.startsWith('jingle:');
    if (this.muted || this.held || this.ctx?.state !== 'running' || !(jingle ? this.musicLevel : this.effectsLevel)) return;
    const limits = this.limits;
    // Un combo local ne doit pas à lui seul étouffer la réaction de l'adversaire.
    if (distant && this.distantVoices >= limits.distant) return;
    const priority = direct || (!distant && (PRIORITY.has(name) || name.startsWith('pain-') || name === 'thud'));
    if (!jingle && !force && this.voices >= (priority ? limits.total : limits.common)) return;
    const now = this.ctx.currentTime, voice = isVoice(name), base = voice ? 'voice' : name, key = distant ? `~${base}` : base;
    const interval = voice ? distant ? 0.65 : 0.24 : INTERVALS[name] ?? 0.07;
    if (at == null && !force && now - (this.lastPlayed.get(key) ?? -1) < interval) return;
    this.lastPlayed.set(key, now);
    const t = at ?? now + 0.005 + delay;
    if (force && this.voices >= limits.total) {
      const oldest = [...this.playing].find(([, sound]) => crowdClips[sound.name]) ?? [...this.playing].find(([, sound]) => !sound.name.startsWith('jingle:'));
      if (oldest) { oldest[0].stop(t); oldest[1].release(); }
    }
    if (!distant && (name === 'hit-heavy' || name === 'hit-charged' || name === 'ko' || name === 'explosion')) this.accent(name === 'ko');
    let destination = jingle ? this.jingleBus : this.sfxBus;
    if (pan && this.ctx.createStereoPanner) { const panner = this.ctx.createStereoPanner(); panner.pan.value = pan; panner.connect(destination); destination = panner; }
    // La charge garde son volume à portée de main : elle s'arrête dès que le bouton est relâché.
    if (volume !== 1 || name === 'charge') {
      const gain = this.ctx.createGain(); gain.gain.value = volume; gain.connect(destination); destination = gain;
      if (name === 'charge') this.chargeGain = gain;
    }
    const clip = sharedClips[name] ?? name;
    const bank = combatClips[clip] ? this.combatBank : crowdClips[clip] ? this.crowdBank : null;
    const buffer = bank ? bank.buffer : this.cues?.get(name);
    if (!buffer) {
      // Si la piste n'est pas disponible, conserver les coups sans cris synthétiques.
      if (!voice) playCue(this, name, t, destination);
      return;
    }
    // Bruitage précalculé : un seul lecteur, avec une légère variation de hauteur pour éviter la répétition.
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    if (name === 'talk') source.playbackRate.value = 0.85 + Math.random() * 0.3;
    else if (voice) source.playbackRate.value = 0.975 + Math.random() * 0.05;
    else if (!jingle && name !== 'tick' && name !== 'tick-final') source.playbackRate.value = 1 + (Math.random() - 0.5) * 0.06;
    source.connect(destination);
    this.voices++;
    if (distant) this.distantVoices++;
    const release = () => {
      if (!this.playing.delete(source)) return;
      this.voices--;
      if (distant) this.distantVoices--;
    };
    this.playing.set(source, { name, release });
    source.onended = release;
    if (bank) bank.start(source, clip, t);
    else source.start(t);
  }
  /** Coupe net le son de charge (coup lâché, pleine puissance atteinte ou pause). */
  stopCharge() {
    if (!this.chargeGain) return;
    this.chargeGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.004); this.chargeGain = null;
  }
  /** Mesures pour l'affichage `?perf` : voix en cours, mémoire des sons calculés, temps de calcul. */
  stats() {
    let samples = (this.combatBank?.buffer.length ?? 0) + (this.crowdBank?.buffer.length ?? 0);
    for (const map of [this.loops, this.layers, this.cues]) for (const buffer of map?.values() ?? []) samples += buffer.length;
    return { voices: this.voices, mebibytes: samples * 4 / 1048576, renderMs: this.renderMs, ready: !!this.cues };
  }
}

// Sons de nos propres gestes, joués dès la prédiction chez un invité.
const EARLY_CUES = new Set(['hit', 'hit-second', 'hit-heavy', 'hit-charged', 'charged-f', 'charged-h', 'swing', 'swing-heavy', 'dive', 'dash', 'dodge', 'effort-h', 'effort-f', 'ultimate', ...Object.values(POWER_CUES), 'dash-empty']);

/* Choisit la musique, sa tension et l'ambiance selon l'écran et la phase, et déclenche bruitages et jingles. */
export class SoundDirector {
  constructor(audio, hz, { screenUnits = 24, readySeconds = 1, fallSeconds = 0.3 } = {}) {
    this.audio = audio; this.hz = hz; this.screenUnits = screenUnits;
    this.readyTicks = Math.ceil(readySeconds * hz); this.fallSeconds = fallSeconds; this.reset();
  }
  reset() {
    this.lastEvent = null; this.phase = null; this.second = null; this.combatUntil = -1; this.early = []; this.mode = null; this.frame = 0;
    if (this.charging) this.audio.stopCharge?.();
    this.actor = null; this.charging = false; this.lastRaidTick = -Infinity;
    this.studio = false; this.meeting = false; this.nextShout = 0; this.nextCrowd = 0; this.nextApplause = 0;
  }
  /**
   * Invité en débat : les sons de nos propres gestes (coup porté, ultime, saut rapide indisponible)
   * partent dès la prédiction, sans attendre l'hôte. Le même son confirmé par l'hôte dans les
   * 0,8 s qui suivent n'est pas rejoué.
   */
  predicted(events, state, { now = performance.now() } = {}) {
    if (!events?.length) return;
    const faction = state.candidates.find(c => c.id === state.local_candidate_id)?.faction_id;
    const { cues } = soundCues(events, -1, state.local_candidate_id, faction, state);
    for (const cue of cues) if (EARLY_CUES.has(cue)) { this.audio.play(cue); this.early.push({ cue, at: now }); }
  }
  /** combat : notre candidat est en position de combat (même détection que l'animation de garde). */
  update(state, { menu = false, paused = false, combat = false, combatView = state.debate && state.phase === 'FIRST_ROUND_DEBATE' ? state.debate : state } = {}) {
    const audio = this.audio;
    if (menu) { audio.duck(false); audio.music('menu'); audio.intensity?.(0); if (this.mode) audio.prepare?.(null); audio.meetingCrowd?.(0); this.reset(); return; }
    const boss = state.mode === 'BOSS', debate = state.mode === 'DEBATE';
    if (state.mode !== this.mode) { this.mode = state.mode; audio.prepare?.(boss ? 'boss' : debate ? 'debate' : null); }
    audio.duck(paused || !!state.campaign_style_selection || (boss && state.phase === 'CONTINUE'));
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
    // Boss : pendant le faux générique de fin, la musique de la soirée continue ; celle du boss part net
    // quand Macron coupe le générique (« … Pas si vite. », première réplique de la scène d'ouverture).
    const credits = boss && state.boss?.scene?.id === 'intro' && state.tick < (state.boss.scene.lines?.[0]?.from ?? -Infinity);
    if (boss && state.phase !== 'OVER' && !credits) audio.music(`boss_${state.stage}`);
    if (!debate && !boss && state.phase === 'CAMPAIGN') {
      // Musique de combat tant qu'on est en garde, gardée 2 s de plus pour ne pas alterner à chaque esquive.
      if (combat) this.combatUntil = state.tick + 2 * this.hz;
      audio.music(state.tick <= this.combatUntil ? 'combat' : 'campaign');
    }
    // Les plateaux de campagne ont leur propre horloge et leur propre journal.
    const studio = combatView !== state;
    if (studio !== this.studio) {
      this.studio = studio; this.lastEvent = null; this.actor = null;
      this.nextCrowd = 0; this.nextApplause = 0;
    }
    const fighter = studio ? combatView.candidates.find(c => c.id === state.local_candidate_id) : local;
    this.atmosphere(state, studio ? null : local, { boss, debate }, paused);
    const silent = paused || !!audio.muted || audio.effectsLevel === 0;
    this.movement(combatView, fighter, silent);
    if (!silent && !studio && !boss && !debate && state.phase === 'CAMPAIGN' && local) {
      if (state.next_raid_id > 1) this.facade(state, local);
      this.meetingAudience(state, local);
    } else { this.meeting = false; audio.meetingCrowd?.(0); }
    // Le journal est chronologique : le dernier événement porte le plus grand numéro.
    const events = combatView.events || [], newest = eventNumber(events.at(-1) ?? {}) || 0;
    // Nouvelle partie ou premier affichage : on ne rejoue pas les anciens événements.
    if (this.lastEvent === null || newest < this.lastEvent) this.lastEvent = newest;
    const since = this.lastEvent, now = performance.now();
    this.lastEvent = newest;
    if (this.early.length) this.early = this.early.filter(e => now - e.at < 800);
    if (!silent && newest > since) {
      let first = events.length;
      while (first && eventNumber(events[first - 1]) > since) first--;
      const fresh = events.slice(first);
      for (const cue of soundCues(fresh, since, state.local_candidate_id, faction, combatView).cues) {
        // Déjà joué par la prédiction : pas de doublon.
        const early = this.early.findIndex(e => e.cue === cue);
        if (early >= 0) { this.early.splice(early, 1); continue; }
        if (cue === 'thud' || cue === 'ko') audio.play(cue, { delay: this.fallSeconds });
        else audio.play(cue);
      }
      for (const sound of spatialCues(fresh, since, combatView, { listenerX: fighter?.x ?? 0, screenUnits: this.screenUnits, localId: state.local_candidate_id })) {
        const delay = sound.cue === 'thud' || sound.cue === 'ko' ? this.fallSeconds : sound.direct ? 0.045 : 0;
        audio.play(sound.cue, { pan: sound.pan, volume: sound.volume, distant: true, direct: sound.direct, delay });
      }
      if (debate || studio) this.studioAudience(fresh, combatView.tick);
      else if (!boss && local) this.meetingShout(fresh, state, local);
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
  /** Une seule réaction par groupe d'événements, sur les coups confirmés de tous les joueurs. */
  studioAudience(events, tick) {
    let level = 0;
    for (const event of events) {
      if (event.type === 'DebateKnockout') level = 4;
      else if (event.type === 'UltimateActivated') level = Math.max(level, 3);
      else if (event.type === 'HitResolved' && (event.score_damage ?? event.damage) > 0)
        level = Math.max(level, event.strong ? 2 : 1);
    }
    if (!level) return;
    // Le K.-O. passe toujours, même si une autre réaction vient de démarrer.
    if (level === 4) this.audio.play('ovation-ko', { delay: 0.19, force: true });
    else if (level === 1) {
      if (tick < this.nextCrowd) return;
      this.audio.play('crowd', { volume: 0.42, delay: 0.12 });
      this.nextCrowd = tick + 2 * this.hz;
      return;
    } else {
      // Un coup fort peut faire monter la clameur, sans enchaîner les ovations.
      if (tick < this.nextApplause) return;
      this.audio.play(level === 3 ? 'ovation-ultimate' : 'cheer', { volume: level === 3 ? 0.88 : 0.68, delay: 0.19 });
    }
    this.nextApplause = tick + 1.6 * this.hz;
    this.nextCrowd = tick + 2 * this.hz;
  }
  /** Fond de foule du meeting le plus proche : il monte quand on approche et s'éteint quand on s'éloigne. */
  meetingAudience(state, local) {
    const reach = this.screenUnits * 0.9;
    let nearest = reach;
    for (const site of state.buildings ?? []) {
      if (!site.meeting_candidate_id || site.meeting_pause_ticks) continue;
      const dx = ringDistance(local.x, site.x, state.world?.length);
      if (Math.abs(dx) < Math.abs(nearest)) nearest = dx;
    }
    const distance = nearest / reach;
    this.meeting = nearest !== reach;
    this.audio.meetingCrowd?.(this.meeting ? (1 - Math.abs(distance)) ** 1.5 : 0, 0.75 * distance);
  }
  /** Habitant convaincu près de nous pendant un meeting : une clameur, au plus toutes les 5 s, jamais sur une ovation. */
  meetingShout(events, state, local) {
    if (events.some(event => event.type === 'MeetingStarted' || event.type === 'MeetingValidated')) this.nextShout = Math.max(this.nextShout, state.tick + 3 * this.hz);
    if (!this.meeting || state.tick < this.nextShout) return;
    const reach = this.screenUnits * 0.55;
    for (const event of events) {
      if (event.type !== 'NpcConverted') continue;
      const x = state.npcs?.find(npc => npc.id === event.npc_id)?.x;
      const dx = x == null ? reach : ringDistance(local.x, x, state.world?.length);
      if (Math.abs(dx) >= reach) continue;
      this.audio.play('crowd', { pan: 0.75 * dx / reach, volume: 0.6 - 0.3 * Math.abs(dx / reach), delay: 0.1 });
      this.nextShout = state.tick + 5 * this.hz;
      return;
    }
  }
  /** Saut, réception, charge et descente de véhicule du joueur : lus dans son état, sans événement. */
  movement(state, local, silent) {
    const c = local?.combat, jumping = c?.jump_tick != null, charging = !!c?.charge_active;
    const ready = charging && state.tick - c.press_tick - (c.press_delay_ticks || 0) >= this.readyTicks;
    if (this.charging && (!charging || silent || (ready && !this.ready))) this.audio.stopCharge?.();
    if (!silent && local && local.id === this.actor) {
      if (jumping !== this.jumping && !local.is_ko) this.audio.play(jumping ? 'jump' : 'land');
      if (ready && !this.ready) this.audio.play('ready');
      else if (charging && !this.charging) this.audio.play('charge');
      if (this.vehicle && !local.vehicle) this.audio.play('rustle');
    }
    this.actor = local?.id; this.jumping = jumping; this.charging = charging; this.ready = ready; this.vehicle = !!local?.vehicle;
  }
  /** Coups des raideurs contre une façade proche, calés sur la pose de l'animation (au plus 8 contrôles par seconde). */
  facade(state, local) {
    const elapsed = state.tick - this.lastRaidTick;
    if (elapsed >= 0 && elapsed < Math.ceil(this.hz / 8)) return;
    this.lastRaidTick = state.tick;
    for (const npc of state.npcs || []) {
      if (!npc.raid || !npc.pressure_target_id) continue;
      const delta = ringDistance(local.x, npc.x, state.world?.length);
      if (Math.abs(delta) >= 10) continue;
      const age = serviceOrderPose(npc, state, this.hz).impactAge;
      if (age >= 0 && age < Math.min(0.18, elapsed / this.hz)) { this.audio.play('hit-heavy', { pan: delta * 0.075, volume: 0.55 - 0.045 * Math.abs(delta), distant: true }); break; }
    }
  }
  /** Tension de la musique et voix du candidat qui convainc. */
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
  }
}
