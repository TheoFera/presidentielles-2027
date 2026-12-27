import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, CUES, spatialCues, soundCues, SoundDirector } from '../src/presentation/interface/audio.js';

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
