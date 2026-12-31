import test from 'node:test';
import assert from 'node:assert/strict';
import { bossTagOpacity, debateTagOpacity, needsLocalMarker, tagOpacity } from '../src/presentation/debat/name-tags.js';

const hz = 60;

test('une étiquette reste 3 secondes puis s’efface en fondu', () => {
  assert.equal(tagOpacity(-0.1), 0);
  assert.equal(tagOpacity(0), 1);
  assert.equal(tagOpacity(3), 1);
  assert.ok(tagOpacity(3.2) > 0 && tagOpacity(3.2) < 1);
  assert.equal(tagOpacity(3.5), 0);
});

test('au Débat télé, les noms accompagnent le 3-2-1 de la première manche seulement', () => {
  const countdown = { round_index: 0, phase: 'COUNTDOWN', countdown_digit_ticks: 180, countdown_ticks: 180, fight_started_tick: null, tick: 84 };
  assert.equal(debateTagOpacity({ ...countdown, countdown_ticks: 200 }, hz), 0);
  assert.equal(debateTagOpacity(countdown, hz), 1);
  assert.equal(debateTagOpacity({ ...countdown, countdown_ticks: 1 }, hz), 1);
  const fight = { ...countdown, phase: 'FIGHT', countdown_ticks: 0, fight_started_tick: 264 };
  assert.ok(debateTagOpacity({ ...fight, tick: 276 }, hz) < 1);
  assert.equal(debateTagOpacity({ ...fight, tick: 300 }, hz), 0);
  assert.equal(debateTagOpacity({ ...countdown, round_index: 1 }, hz), 0);
});

test('le repère du joueur n’existe que face à un autre humain', () => {
  const state = { local_candidate_id: 'a', candidates: [{ id: 'a', remote_player: true }, { id: 'b', remote_player: false }] };
  assert.equal(needsLocalMarker(state), false);
  state.candidates[1].remote_player = true;
  assert.equal(needsLocalMarker(state), true);
});

test('au boss, chacun est nommé une seule fois, à son entrée', () => {
  const memory = {}, macron = { id: 'macron', faction_id: 'macron' }, attal = { id: 'attal', faction_id: 'attal' }, candidates = [macron, attal];
  assert.equal(bossTagOpacity(memory, { tick: 100, candidates }, macron, hz), 1);
  assert.equal(bossTagOpacity(memory, { tick: 400, candidates }, macron, hz), 0);
  assert.equal(bossTagOpacity(memory, { tick: 400, candidates }, attal, hz), 1);
  assert.equal(bossTagOpacity(memory, { tick: 900, candidates }, attal, hz), 0);
  // Nouveau combat : tout repart à zéro.
  assert.equal(bossTagOpacity(memory, { tick: 50, candidates }, macron, hz), 1);
});

test('au boss, le vrai Macron et son double ne se distinguent pas par une étiquette', () => {
  const macron = { id: 'macron', faction_id: 'macron' }, double = { id: 'double', faction_id: 'macron', boss_double: true };
  const state = { tick: 10, candidates: [macron, double] };
  assert.equal(bossTagOpacity({}, state, macron, hz), 0);
  assert.equal(bossTagOpacity({}, state, double, hz), 0);
});
