import test from 'node:test';
import assert from 'node:assert/strict';
import { nameTagHeight } from '../src/presentation/effets/silence-speech.js';

test('l’étiquette de Villepin monte seulement pendant son discours', () => {
  const state = { tick: 10, powers: [{ kind: 'SILENCE', owner_id: 'v', speech_end_tick: 60 }] };
  assert.ok(nameTagHeight(state, { id: 'v' }) > nameTagHeight(state, { id: 'autre' }));
  assert.equal(nameTagHeight({ ...state, tick: 60 }, { id: 'v' }), 1.08);
  assert.equal(nameTagHeight({ tick: 0 }, { id: 'v' }), 1.08);
});
