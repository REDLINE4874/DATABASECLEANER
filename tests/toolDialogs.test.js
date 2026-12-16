import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripFirstTwoDigits } from '../frontend/js/ui/toolDialogs.js';

test('quita los dos primeros dígitos solo cuando hay más de diez', () => {
  assert.equal(stripFirstTwoDigits('331-062-79861'), '1-062-79861');
  assert.equal(stripFirstTwoDigits('1234567890'), '1234567890');
  assert.equal(stripFirstTwoDigits('abc 33106279860'), '106279860');
  assert.equal(stripFirstTwoDigits('sin teléfono'), 'sin teléfono');
});
