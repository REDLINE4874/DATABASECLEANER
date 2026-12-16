import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortIndexes, sortRowIndexes } from '../frontend/js/services/sortService.js';
import { createRows } from '../frontend/js/core/dataModel.js';

test('ordena valores numéricos naturalmente y mantiene orden relativo en empates', () => {
  assert.deepEqual(sortIndexes(['10', '2', '02', '1'], 1), [3, 1, 2, 0]);
  assert.deepEqual(sortIndexes(['1', '2', '10'], -1), [2, 1, 0]);
});

test('ordena filas sin Web Workers con el mismo criterio', async () => {
  const rows = createRows([['10'], ['2'], ['1']]);
  assert.deepEqual(await sortRowIndexes(rows, 0, 1), [2, 1, 0]);
});
