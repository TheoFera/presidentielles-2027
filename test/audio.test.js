import test from 'node:test';
import assert from 'node:assert/strict';
import { combatBank, combatClips } from '../src/presentation/interface/combat-sounds.js';
import { GameAudio, TRACKS, CUES, spatialCues, soundCues, SoundDirector } from '../src/presentation/interface/audio.js';

test('Musiques : chaque mesure fait 16 doubles croches et la mélodie tient dans la grille d’accords', () => {
  for (const [name, track] of Object.entries(TRACKS)) {
    const bars = track.melody.split('|').map(bar => bar.trim().split(/\s+/).length);
    assert.deepEqual(bars, track.chords.map(() => 16), name);
    for (const key of ['kick', 'snare', 'hat']) assert.equal(track[key].length, 16, `${name} ${key}`);
    if (track.layer?.perc) assert.equal(track.layer.perc.length, 16, `${name} perc`);
    assert.ok(track.notes.every(note => note.step + note.length <= track.harmony.length * 16), name);
  }
});

test('Musiques : une par phase du boss, une pour le débat, une pour la soirée électorale', () => {
  for (const name of ['boss_perron', 'boss_palais', 'boss_brigitte']) assert.equal(TRACKS[name].group, 'boss');
  assert.equal(TRACKS.debate.group, 'debate');
  assert.equal(TRACKS.results.group, undefined);
  assert.ok(CUES.includes('jingle:victory') && CUES.includes('siren'));
});

const campaign = (events, local = 100) => ({
  mode: 'CAMPAIGN', phase: 'CAMPAIGN', tick: 1, local_candidate_id: 'moi', world: { length: 1000 },
  candidates: [{ id: 'moi', x: local, faction_id: 'a' }, { id: 'proche', x: 106, faction_id: 'b' }, { id: 'loin', x: 600, faction_id: 'c' }, { id: 'gauche', x: 85, faction_id: 'd' }],
  buildings: [{ id: 'local', x: 90 }], events,
});

test('Sons du monde : placés à gauche ou à droite, plus faibles au loin, muets hors de portée', () => {
  const events = [
    { id: 'event:1', type: 'HitResolved', source_id: 'proche', target_id: 'loin', x: 106 },
    { id: 'event:2', type: 'UltimateActivated', candidate_id: 'loin' },
    { id: 'event:3', type: 'UltimateActivated', candidate_id: 'gauche' },
    { id: 'event:4', type: 'ClosureSquadSent', target_id: 'local' },
    // Les gestes du joueur local passent par soundCues, pas ici.
    { id: 'event:5', type: 'HitResolved', source_id: 'moi', target_id: 'proche', x: 106 },
  ];
  const sounds = spatialCues(events, 0, campaign(events), { listenerX: 100, screenUnits: 24 });
  assert.deepEqual(sounds.map(s => s.cue), ['hit', 'ultimate', 'siren']);
  const [hit, ultimate, siren] = sounds;
  assert.ok(hit.pan > 0 && hit.volume === 0.7);
  // « loin » (600) est hors de portée ; « gauche » (85) est à 15 unités à gauche : un peu plus faible.
  assert.ok(ultimate.pan < 0 && ultimate.volume < 0.7);
  assert.ok(siren.pan < 0);
  assert.deepEqual(spatialCues(events, 5, campaign(events)), []);
});

test('Sons du monde : arène du débat, tout s’entend, placé par rapport au centre', () => {
  const events = [{ id: 'event:1', type: 'HitResolved', source_id: 'b', target_id: 'c', x: 2 }, { id: 'event:2', type: 'BossFlashball' }];
  const state = { local_candidate_id: 'a', debate_bounds: { min: 0, max: 20 }, candidates: [{ id: 'a', x: 18 }, { id: 'b', x: 1 }, { id: 'c', x: 2 }] };
  const [hit, flash] = spatialCues(events, 0, state);
  assert.equal(hit.volume, 0.7); assert.ok(hit.pan < -0.5);
  assert.deepEqual(flash, { cue: 'flashball', pan: 0, volume: 1 });
});

function recorder() {
  const log = { music: [], jingle: [], play: [], intensity: [], prepare: [] };
  return { log, audio: { duck() {}, music: name => log.music.push(name), jingle: (...a) => log.jingle.push(a), play: (...a) => log.play.push(a),
    intensity: v => log.intensity.push(v), prepare: g => log.prepare.push(g) } };
}

test('Public du plateau : réactions aux coups confirmés, à l’ultime adverse et au K.-O.', () => {
  const { audio, log } = recorder(), director = new SoundDirector(audio, 30);
  const state = { ...campaign([]), mode: 'DEBATE', phase: 'FIGHT', debate_bounds: { min: 90, max: 110 } };
  const react = (tick, ...events) => {
    state.tick = tick;
    for (const event of events) state.events.push({ id: 'event:' + (state.events.length + 1), ...event });
    director.update(state);
    return log.play.splice(0).filter(([cue]) => cue === 'crowd' || cue === 'cheer');
  };
  react(1);
  const hit = { type: 'HitResolved', source_id: 'moi', target_id: 'proche', damage: 8 };
  assert.deepEqual(react(2, { type: 'AttackStarted', actor_id: 'moi' }, { ...hit, damage: 0 }), []);
  assert.equal(react(3, hit)[0][0], 'crowd');
  assert.deepEqual(react(7, hit), []);
  const strong = react(15, { ...hit, strong: true }, { ...hit, strong: true });
  assert.equal(strong.length, 1);
  assert.equal(strong[0][0], 'cheer');
  assert.deepEqual(react(16), []);
  assert.deepEqual(react(17, hit), []);
  const ultimate = react(80, { type: 'UltimateActivated', candidate_id: 'proche' }, hit);
  assert.equal(ultimate.length, 1);
  assert.ok(ultimate[0][1].volume > strong[0][1].volume);
  const ko = react(140, { ...hit, strong: true }, { type: 'DebateKnockout', candidate_id: 'proche' });
  assert.equal(ko.length, 1);
  assert.equal(ko[0][1].volume, 1);
});

test('Plateau de campagne : le son suit le combat affiché, sans rejouer le journal de la carte', () => {
  const { audio, log } = recorder(), director = new SoundDirector(audio, 30);
  const state = campaign([{ id: 'event:15', type: 'UltimateActivated', candidate_id: 'moi' }]);
  director.update(state);
  const combatView = { tick: 0, events: [], candidates: state.candidates, debate_bounds: { min: 90, max: 110 } };
  director.update(state, { combatView });
  combatView.tick = 10;
  combatView.events.push({ id: 'event:1', type: 'UltimateActivated', candidate_id: 'moi' });
  director.update(state, { combatView });
  assert.deepEqual(log.play.map(([name]) => name), ['ultimate', 'cheer']);
  combatView.events.push({ id: 'event:2', type: 'HitResolved', damage: 10, strong: true });
  director.update(state, { combatView, paused: true });
  director.update(state, { combatView });
  director.update(state);
  assert.equal(log.play.length, 2);

  state.phase = 'FIRST_ROUND_DEBATE';
  state.debate = { ...combatView, tick: 0, events: [] };
  director.update(state);
  state.debate.tick = 3;
  state.debate.events.push({ id: 'event:1', type: 'HitResolved', source_id: 'proche', target_id: 'moi', score_damage: 4 });
  director.update(state);
  assert.deepEqual(log.play.slice(2).map(([name]) => name), ['hurt', 'crowd']);
});

test('Meeting en cours : le joueur qui approche entend le public du bon côté de la carte', () => {
  const { audio, log } = recorder(), director = new SoundDirector(audio, 30);
  const state = campaign([], 50);
  state.buildings = [{ x: 998, meeting_candidate_id: 'proche', meeting_started_tick: 10 }];
  state.tick = 70;
  director.update(state);
  assert.equal(log.play.length, 0);
  state.candidates[0].x = 2;
  state.tick = 81;
  director.update(state);
  assert.equal(log.play[0][0], 'cheer');
  assert.ok(log.play[0][1].pan < 0 && log.play[0][1].volume < .65);
  state.tick = 115;
  director.update(state);
  state.tick = 190;
  state.buildings[0].meeting_pause_ticks = 2;
  director.update(state);
  assert.equal(log.play.length, 1);
  state.buildings[0].meeting_pause_ticks = 0;
  state.candidates[0].x = 986;
  state.tick = 204;
  director.update(state);
  assert.equal(log.play.length, 2);
  assert.ok(log.play[1][1].pan > 0 && log.play[1][1].volume < log.play[0][1].volume);
  state.tick = 320;
  state.buildings[0].meeting_candidate_id = null;
  director.update(state);
  assert.equal(log.play.length, 2);
});

test('Chef d’orchestre : boss par phase, tension et jingle de fin', () => {
  const { log, audio } = recorder(), director = new SoundDirector(audio, 30);
  const boss = (phase, stage, segment = 1, outcome = null) => ({ mode: 'BOSS', phase, stage, tick: 1, local_candidate_id: 'moi', candidates: [{ id: 'moi', x: 5 }], debate_bounds: { min: 0, max: 20 },
    boss: { segments: { [stage]: segment }, outcome }, events: [] });
  // Faux générique : morceaux du boss préparés, mais pas encore lancés.
  const credits = { ...boss('SCENE', 'perron'), tick: 10 }; credits.boss.scene = { id: 'intro', lines: [{ from: 40 }] };
  director.update(credits);
  assert.deepEqual(log.prepare, ['boss']);
  assert.deepEqual(log.music, []);
  // « Pas si vite » : la musique du boss part.
  director.update({ ...credits, tick: 40 });
  assert.equal(log.music.at(-1), 'boss_perron');
  director.update(boss('FIGHT', 'palais', 0.2));
  assert.equal(log.music.at(-1), 'boss_palais');
  for (let i = 0; i < 6; i++) director.update(boss('FIGHT', 'palais', 0.2));
  assert.equal(log.intensity.at(-1), (0.7 - 0.2) / 0.4);
  director.update(boss('OVER', 'brigitte', 0, 'WON'));
  assert.deepEqual(log.jingle.at(-1), ['victory', 0.4]);
});

test('Chef d’orchestre : soirée électorale en musique jusqu’au jingle', () => {
  const { log, audio } = recorder(), director = new SoundDirector(audio, 30);
  const state = campaign([]);
  state.days_remaining = 30;
  director.update(state);
  assert.equal(log.music.at(-1), 'campaign');
  assert.equal(log.intensity.at(-1), 1);
  director.update({ ...state, phase: 'FIRST_ROUND_RESULTS', first_round_result: { ranking: ['a', 'b'] } });
  assert.equal(log.music.at(-1), 'results');
  assert.equal(log.jingle.at(-1)[0], 'qualified');
});

test('Chef d’orchestre : retour au menu, les morceaux du mode quitté sont libérés', () => {
  const { log, audio } = recorder(), director = new SoundDirector(audio, 30);
  director.update({ mode: 'DEBATE', phase: 'FIGHT', tick: 1, local_candidate_id: 'a', candidates: [{ id: 'a', x: 1 }], debate_bounds: { min: 0, max: 20 }, events: [] });
  director.update({}, { menu: true });
  director.update({}, { menu: true });
  assert.deepEqual(log.prepare, ['debate', null]);
  assert.equal(log.music.at(-1), 'menu');
});

test('Bruitages du joueur : gestes, militants, véhicules, persuasion', () => {
  const ev = (id, type, extra) => ({ id: `event:${id}`, type, ...extra });
  const events = [
    ev(1, 'AttackStarted', { actor_id: 'moi', kind: 'CANDIDATE', combo_step: 1 }),
    ev(2, 'AttackStarted', { actor_id: 'moi', kind: 'CHARGED', combo_step: 0 }),
    ev(3, 'HitResolved', { source_id: 'moi', target_id: 'x', strong: true }),
    ev(4, 'MilitantGroupFormed', { faction_id: 'a' }),
    ev(5, 'MilitantGroupFormed', { faction_id: 'b' }),
    ev(6, 'VehicleMounted', { candidate_id: 'moi', vehicle_type: 'velo' }),
    ev(7, 'VehicleMounted', { candidate_id: 'moi', vehicle_type: 'scooter' }),
    ev(8, 'DashStarted', { candidate_id: 'moi' }),
  ];
  assert.deepEqual(soundCues(events, 0, 'moi', 'a').cues, ['swing', 'swing-heavy', 'hit-heavy', 'rally', 'bell', 'scooter', 'dash']);
  for (const cue of ['swing', 'swing-heavy', 'hit-heavy', 'rally', 'bell', 'scooter', 'dash', 'talk', 'scuffle']) assert.ok(CUES.includes(cue), cue);
  const { log, audio } = recorder(), director = new SoundDirector(audio, 30);
  const state = campaign([]); state.candidates[0].persuasion_target_ids = ['habitant'];
  director.update(state);
  assert.ok(log.play.some(([cue]) => cue === 'talk'));
});

test('Sons du monde : militants qui se battent, plus discrets que les candidats', () => {
  const events = [{ id: 'event:1', type: 'HitResolved', source_id: 'm1', target_id: 'm2', x: 104 }, { id: 'event:2', type: 'AttackStarted', actor_id: 'm1', kind: 'NPC' }];
  const state = { ...campaign(events), npcs: [{ id: 'm1', x: 104 }] };
  assert.deepEqual(spatialCues(events, 0, state, { listenerX: 100 }).map(s => [s.cue, s.volume]), [['scuffle', 0.4], ['swing-small', 0.25]]);
});

test('Combat : enchaînement, saut, charge et actions proches se distinguent', () => {
  const { log, audio } = recorder(), director = new SoundDirector(audio, 30);
  const player = { id: 'moi', x: 100, combat: {} };
  const state = { ...campaign([]), candidates: [player], tick: 0, attacks: [{ id: 'b', step: 2 }, { id: 'micro', kind: 'MICROPHONE' }] };
  director.update(state);
  state.events = [
    { type: 'HitResolved', source_id: 'moi', attack_id: 'a' },
    { type: 'HitResolved', source_id: 'moi', attack_id: 'b' },
    { type: 'HitResolved', source_id: 'moi', strong: true },
    { type: 'DashEvadedHit', candidate_id: 'moi' },
    { type: 'HitResolved', x: 200 }, { type: 'HitResolved', x: 96 },
  ].map((e, i) => ({ ...e, id: `event:${i + 1}` }));
  player.combat.jump_tick = 1;
  director.update(state); director.update(state);
  player.combat = { charge_active: true, press_tick: 3 };
  state.tick = 10; director.update(state);
  state.tick = 33; director.update(state);
  assert.deepEqual(log.play.map(a => a[0]), ['jump', 'hit', 'hit-second', 'hit-heavy', 'dodge', 'scuffle', 'land', 'charge', 'ready']);
  assert.ok(log.play[5][1].pan < 0);
  // Un événement survenu pendant la pause n'est pas rejoué ensuite.
  state.events.push({ id: 'event:7', type: 'DashStarted', candidate_id: 'moi' });
  director.update(state, { paused: true }); director.update(state);
  assert.equal(log.play.length, 9);
});

test('Cris : la voix suit la forme du personnage et la silhouette du garde', () => {
  const local = { id: 'moi', faction_id: 'le_pen', x: 2 };
  const state = { local_candidate_id: 'moi', candidates: [local], npcs: [{ id: 'garde', x: 3, so_assignment: { gender: 'f' } }] };
  const events = [
    { id: 'event:1', type: 'AttackStarted', actor_id: 'moi', combo_step: 3 },
    { id: 'event:2', type: 'HitResolved', source_id: 'moi', target_id: 'garde', strong: true },
    { id: 'event:3', type: 'HitResolved', target_id: 'moi', strong: true },
  ];
  assert.deepEqual(soundCues(events, 0, 'moi', 'le_pen', state).cues, ['swing-heavy', 'effort-f', 'hit-heavy', 'hurt', 'pain-f']);
  assert.deepEqual(spatialCues(events, 0, state, { listenerX: 2 }).map(s => s.cue), ['pain-f']);
  local.bardella_form = true;
  assert.deepEqual(soundCues(events, 0, 'moi', 'le_pen', state).cues, ['swing-heavy', 'effort-h', 'hit-heavy', 'hurt', 'pain-h']);
});

test('Local fermé : un seul rideau, entendu de loin quand il est à nous', () => {
  const events = [{ id: 'event:1', type: 'BuildingClosed', target_id: 'local', owner_id: 'a' }];
  assert.deepEqual(soundCues(events, 0, 'moi', 'a').cues, ['slam']);
  assert.deepEqual(spatialCues(events, 0, campaign(events), { listenerX: 100 }), []);
  const other = [{ ...events[0], owner_id: 'b' }];
  assert.deepEqual(soundCues(other, 0, 'moi', 'a').cues, []);
  assert.deepEqual(spatialCues(other, 0, campaign(other), { listenerX: 100 }).map(s => s.cue), ['slam']);
});

test('Combat : la charge complète distingue la projection du coup relâché trop tôt', () => {
  const local = { id: 'moi', faction_id: 'le_pen' };
  const attack = { id: 'c', kind: 'CHARGED', partial: false };
  const state = { candidates: [local], attacks: [attack] };
  const events = [
    { id: 'event:1', type: 'AttackStarted', kind: 'CHARGED', attack_id: 'c', actor_id: 'moi' },
    { id: 'event:2', type: 'HitResolved', source_id: 'moi', attack_id: 'c', strong: true },
  ];
  const cues = () => soundCues(events, 0, 'moi', 'le_pen', state).cues;
  assert.deepEqual(cues(), ['swing-heavy', 'charged-f', 'hit-charged']);
  local.bardella_form = true;
  assert.equal(cues()[1], 'charged-h');
  attack.partial = true;
  assert.deepEqual(cues(), ['swing-heavy', 'effort-h', 'hit-heavy']);
  events.pop();
  assert.deepEqual(cues(), ['swing-heavy', 'effort-h']);
});

test('Combat : prises séparées, variantes alternées et décalage MP3 compensé', () => {
  const data = new Float32Array(14960);
  data[120] = .8;
  const bank = combatBank({ sampleRate: 1000, duration: 14.96, getChannelData: () => data });
  const starts = [], player = { start: (...args) => starts.push(args) };
  for (const [name, clips] of Object.entries(combatClips)) {
    assert.ok(CUES.includes(name), name);
    for (const [begin, duration] of [...clips, clips[0]]) {
      bank.start(player, name, 5);
      const [when, offset, length] = starts.at(-1);
      assert.equal(when, 5);
      assert.equal(Math.round(offset * 1000), begin + 46);
      assert.equal(Math.round(length * 1000), duration);
      assert.ok(offset + length < 14.96);
    }
  }
  const intervals = Object.values(combatClips).flat().sort(([a], [b]) => a - b);
  for (let i = 1; i < intervals.length; i++) {
    const [start, length] = intervals[i - 1];
    assert.ok(start + length + 50 <= intervals[i][0]);
  }
  assert.throws(() => combatBank({ duration: 1 }), /incomplète/);
});

test('Combat mobile : les sons extérieurs se partagent trois places et les impacts restent prioritaires', t => {
  const original = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  t.after(() => { if (original) globalThis.matchMedia = original; else delete globalThis.matchMedia; });
  const audio = new GameAudio(null), sources = [];
  audio.ctx = { state: 'running', currentTime: 0, createBufferSource() {
    const source = { connect() {}, playbackRate: {}, start(...args) { this.args = args; } };
    sources.push(source);
    return source;
  } };
  const data = new Float32Array(14861);
  data[74] = .8;
  audio.combatBank = combatBank({ sampleRate: 1000, duration: 14.861, getChannelData: () => data });
  audio.play('swing-heavy');
  audio.play('effort-f');
  for (const name of ['pain-h', 'thud', 'scuffle', 'dash']) audio.play(name, { distant: true });
  assert.equal(audio.distantVoices, 3);
  assert.equal(sources.length, 5);
  assert.deepEqual(sources[2].args, [.005, 11.991, .351]);
  audio.play('land');
  assert.equal(sources.length, 5);
  for (const name of ['hit', 'hit-second', 'hurt', 'dodge']) audio.play(name);
  assert.equal(sources.length, 8);
  for (const source of sources) source.onended();
  assert.equal(audio.voices, 0);
  assert.equal(audio.distantVoices, 0);
  // Même si les sons du combo occupent les cinq places ordinaires, le joueur
  // doit entendre la réaction de l'adversaire et sa chute.
  audio.ctx.currentTime = 2;
  for (const name of ['swing', 'hit-second', 'swing-heavy', 'effort-f', 'hit']) audio.play(name);
  assert.equal(audio.voices, 5);
  const state = { local_candidate_id: 'moi', candidates: [{ id: 'moi', x: 2 }, { id: 'autre', x: 3 }] };
  const events = [
    { type: 'CandidateKnockedDown', id: 'event:1', candidate_id: 'autre', tick: 40 },
    { type: 'HitResolved', id: 'event:2', source_id: 'moi', target_id: 'autre', strong: true, tick: 40 },
  ];
  for (const { cue, direct } of spatialCues(events, 0, state, { listenerX: 2 })) audio.play(cue, { distant: true, direct });
  assert.equal(audio.voices, 7);
});

test('Volumes : musique et bruitages conservés indépendamment du bouton muet', () => {
  let saved = '{"muted":true}';
  const storage = { getItem: () => saved, setItem: (_, value) => { saved = value; } };
  const audio = new GameAudio(storage);
  assert.ok(audio.muted);
  audio.setLevels(0.25, 0.75); audio.toggle();
  const restored = new GameAudio(storage);
  assert.deepEqual([restored.musicLevel, restored.effectsLevel, restored.muted], [0.25, 0.75, false]);
});

test('Lecteur : places réservées aux sons importants, cris espacés, silence si les bruitages sont à zéro', () => {
  const node = () => ({ connect() {}, start() {}, gain: { setTargetAtTime() {}, cancelScheduledValues() {} }, playbackRate: {}, pan: {} });
  const audio = new GameAudio(null);
  let started = 0;
  audio.ctx = { state: 'running', currentTime: 1, createGain: node, createStereoPanner: node, createBufferSource: () => { started++; return node(); } };
  audio.cues = new Map(CUES.map(name => [name, {}])); audio.impactBus = node();
  const plays = (name, options) => { const before = started; audio.play(name, options); return started > before; };
  assert.ok(plays('effort-f')); assert.ok(!plays('pain-f'));
  audio.voices = 12;
  assert.ok(!plays('coin')); assert.ok(plays('hurt')); assert.ok(!plays('hit', { distant: true }));
  audio.voices = 16;
  assert.ok(!plays('hit-heavy')); assert.ok(plays('jingle:victory'));
  audio.voices = 0; audio.effectsLevel = 0;
  assert.ok(!plays('ui')); assert.ok(plays('jingle:defeat'));
});
