import test from 'node:test';
import assert from 'node:assert/strict';
import { headCenter } from '../src/presentation/menus/portrait-framing.js';

test('Le cadrage d’un portrait suit la tête, pas les épaules', () => {
  const width = 20, height = 10, pixels = new Uint8ClampedArray(width * height * 4);
  const fill = (x0, x1, y0, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) pixels[(y * width + x) * 4 + 3] = 255; };
  fill(8, 16, 1, 6); // tête, centrée sur 12
  fill(0, 14, 6, 10); // épaules, décalées à gauche
  assert.equal(headCenter(pixels, width, height), 12 / width);
  assert.equal(headCenter(new Uint8ClampedArray(width * height * 4), width, height), .5, 'Image vide : on garde le milieu');
});
