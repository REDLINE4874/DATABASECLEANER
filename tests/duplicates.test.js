import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicateIndexes, findDuplicates, findDuplicatesAsync, rowsToRemove } from '../frontend/js/services/duplicateService.js';
import { createColumns, createRows, createTable } from '../frontend/js/core/dataModel.js';

const mk = rows => createTable({ name: 't', columns: createColumns(['a', 'b']), rows: createRows(rows) });

test('sin colisiones por separadores en los datos', () => {
  const r = findDuplicates(mk([['a|b', 'c'], ['a', 'b|c']]));
  assert.equal(r.groups.length, 0);
});
test('el análisis de duplicados no crea grupos para registros únicos', () => {
  const values = Array.from({ length: 10000 }, (_, index) => [`id-${index}`]);
  const result = findDuplicateIndexes(values);
  assert.deepEqual(result, { groups: [], stats: { groups: 0, involved: 0, excess: 0 } });
});
test('estadísticas, conservar primero/último y conservar ids', () => {
  const t = mk([['1', 'x'], ['2', 'y'], ['1', 'z'], ['1', 'w'], ['2', 'q']]);
  const { groups, stats } = findDuplicates(t, { cols: [0] });
  assert.deepEqual(stats, { groups: 2, involved: 5, excess: 3 });
  assert.deepEqual(rowsToRemove(groups, 'first').map(r => r.v[1]), ['z', 'w', 'q']);
  assert.deepEqual(rowsToRemove(groups, 'last').map(r => r.v[1]), ['x', 'z', 'y']);
});
test('manual: conserva la fila elegida en cada grupo', () => {
  const t = mk([['1', 'x'], ['2', 'y'], ['1', 'z'], ['1', 'w'], ['2', 'q']]);
  const { groups } = findDuplicates(t, { cols: [0] });
  const manual = { 0: groups[0][2].id, 1: groups[1][0].id };
  assert.deepEqual(rowsToRemove(groups, 'manual', manual).map(r => r.v[1]), ['x', 'z', 'q']);
  assert.deepEqual(rowsToRemove(groups, 'manual', new Map(Object.entries(manual))).map(r => r.v[1]), ['x', 'z', 'q']);
});
test('eliminar duplicados conserva la fila más completa y, en empate, la primera', () => {
  const t = createTable({
    name: 'completitud',
    columns: createColumns(['id', 'nombre', 'correo', 'nota']),
    rows: createRows([
      ['1', '', '', ' '],
      ['1', 'Ana', 'ana@example.test', ''],
      ['1', 'Luis', '', ''],
      ['2', 'Primero', '', ''],
      ['2', '', 'segundo@example.test', ''],
    ]),
  });
  const { groups } = findDuplicates(t, { cols: [0] });

  assert.deepEqual(rowsToRemove(groups, 'most-complete').map(row => row.v), [
    ['1', '', '', ' '],
    ['1', 'Luis', '', ''],
    ['2', '', 'segundo@example.test', ''],
  ]);
});
test('eliminar originales y copias incluye todas las filas de cada grupo', () => {
  const t = mk([['1', 'x'], ['2', 'y'], ['1', 'z'], ['2', 'q'], ['3', 'unico']]);
  const { groups } = findDuplicates(t, { cols: [0] });

  assert.deepEqual(rowsToRemove(groups, 'all').map(row => row.v), [
    ['1', 'x'], ['1', 'z'], ['2', 'y'], ['2', 'q'],
  ]);
});
test('vacíos e ignorar mayúsculas configurables', () => {
  const t = mk([['', ''], ['', ''], ['A', '1'], ['a', '1']]);
  assert.equal(findDuplicates(t, { ignoreEmpty: true }).groups.length, 0);
  assert.equal(findDuplicates(t, { ignoreEmpty: false }).groups.length, 1);
  assert.equal(findDuplicates(t, { ignoreCase: true }).groups.length, 1);
});
test('el análisis asíncrono conserva el resultado cuando no hay Web Workers', async () => {
  const table = mk([['A', '1'], ['a', '2'], ['B', '3']]);
  const result = await findDuplicatesAsync(table, { cols: [0], ignoreCase: true });
  assert.deepEqual(result.groups.map(group => group.map(row => row.v[1])), [['1', '2']]);
  assert.deepEqual(result.stats, { groups: 1, involved: 2, excess: 1 });
});
