import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataStore } from '../frontend/js/core/dataStore.js';
import { operationManager } from '../frontend/js/core/operationManager.js';
import { createColumns, createRows, createTable } from '../frontend/js/core/dataModel.js';
import { filterByValues } from '../frontend/js/services/filterService.js';

const load = () => dataStore.load({ fileName: 'x.csv' }, createColumns(['a']), createRows([['1'], ['2'], ['3'], ['4']]));
const ids = () => dataStore.getWorkTable().rows.map(r => r.v[0]);

test('eliminar, deshacer y restaurar conservan orden y originales', () => {
  load(); const orig = dataStore.getOriginal().rows.map(r => r.id);
  const rows = dataStore.getWorkTable().rows;
  const removed = dataStore.removeRows(new Set([rows[1].id, rows[2].id]));
  operationManager.record({ type: 'x', affected: 2, destructive: true, undoable: true, undo: () => dataStore.reinsertRows(removed) });
  assert.deepEqual(ids(), ['1', '4']); assert.equal(dataStore.getOriginal().rows.length, 4);
  operationManager.undoLast(); assert.deepEqual(ids(), ['1', '2', '3', '4']);
  assert.deepEqual(dataStore.getWorkTable().rows.map(r => r.id), orig);
  dataStore.removeRows(new Set([orig[0]])); dataStore.restoreOriginal();
  assert.deepEqual(ids(), ['1', '2', '3', '4']); assert.equal(operationManager.canUndo(), false);
});

import { toCsv } from '../frontend/js/services/csvExportService.js';
test('columnas: ocultar no pierde datos; eliminar no toca el original; reinsertar tras eliminar columna', () => {
  dataStore.load({ fileName: 'y.csv' }, createColumns(['a', 'b', 'c']), createRows([['1', 'x', 'p'], ['2', 'y', 'q'], ['3', 'z', 'r']]));
  const w = dataStore.getWorkTable();
  dataStore.setView(w.id, [w.columns[2], w.columns[0]]);
  assert.equal(toCsv(dataStore.getWorkTable().columns, dataStore.getWorkTable().rows, { header: false }).split('\r\n')[0], '1,x,p');
  assert.equal(toCsv(dataStore.getWorkTable().view, dataStore.getWorkTable().rows, { header: false }).split('\r\n')[0], 'p,1');
  const t = dataStore.getWorkTable();
  dataStore.deleteColumns(new Set([1]), t.id);
  const n = dataStore.getWorkTable();
  assert.deepEqual(n.columns.map(c => c.name), ['a', 'c']); assert.deepEqual(n.rows[1].v, ['2', 'q']);
  assert.deepEqual(n.view.map(c => c.index), [1, 0]);
  assert.deepEqual(dataStore.getOriginal().rows[1].v, ['2', 'y', 'q']);
  const removed = dataStore.removeRows(new Set([n.rows[0].id])); dataStore.reinsertRows(removed);
  assert.deepEqual(dataStore.getWorkTable().rows.map(r => r.v), [['1', 'p'], ['2', 'q'], ['3', 'r']]);
  dataStore.restoreOriginal(); assert.equal(dataStore.getWorkTable().columns.length, 3); assert.equal(dataStore.getWorkTable().view, null);
});

test('al cerrar un resultado activo, sigue seleccionado otro resultado antes de volver a datos de trabajo', () => {
  load();
  const work = dataStore.getWorkTable();
  const first = createTable({ name: 'Resultado 1', kind: 'filter', columns: work.columns, rows: work.rows });
  const second = createTable({ name: 'Resultado 2', kind: 'filter', columns: work.columns, rows: work.rows });
  dataStore.addTable(first);
  dataStore.addTable(second);

  dataStore.closeTable(second.id);
  assert.equal(dataStore.getActive().id, first.id);

  dataStore.closeTable(first.id);
  assert.equal(dataStore.getActive().id, work.id);
});

test('filtrar modifica la hoja activa sin crear otra y conserva el original para restaurar', () => {
  dataStore.load({ fileName: 'libro.xlsx' }, createColumns(['principal']), createRows([['original']]), [
    { name: 'Hoja 2', columns: createColumns(['id', 'nombre']), rows: createRows([['1', 'Ana'], ['2', 'Luis']]) },
  ]);
  const [work, sheet] = dataStore.getTables();
  dataStore.setActive(sheet.id);

  dataStore.setRows(filterByValues(sheet, 0, new Set(['2'])), sheet.id);

  assert.deepEqual(dataStore.getTables().map(table => table.id), [work.id, sheet.id]);
  assert.equal(dataStore.getActive().id, sheet.id);
  assert.deepEqual(dataStore.getActive().rows.map(row => row.v), [['1', 'Ana']]);
  assert.deepEqual(dataStore.getTableOriginal(sheet.id).rows.map(row => row.v), [['1', 'Ana'], ['2', 'Luis']]);

  dataStore.restoreOriginal(sheet.id);
  assert.deepEqual(dataStore.getTables().map(table => table.id), [work.id, sheet.id]);
  assert.deepEqual(dataStore.getActive().rows.map(row => row.v), [['1', 'Ana'], ['2', 'Luis']]);
  assert.deepEqual(dataStore.getWorkTable().rows.map(row => row.v), [['original']]);
});

test('las tablas de resultados tienen filas y columnas independientes y se pueden combinar', () => {
  load();
  const work = dataStore.getWorkTable();
  const selectedRows = work.rows.filter(row => row.v[0] !== '2');
  const result = createTable({ name: 'Resultado filtrado', kind: 'table', columns: work.columns, rows: selectedRows });
  const snapshot = dataStore.snapshotBase();

  dataStore.addTable(result);
  const added = dataStore.getActive();
  assert.notEqual(added.rows[0].id, selectedRows[0].id);
  assert.notEqual(added.rows[0], selectedRows[0]);
  assert.notEqual(added.rows[0].v, selectedRows[0].v);
  assert.notEqual(added.columns[0], work.columns[0]);

  dataStore.setCell(added.rows[0].id, 0, 'editado', added.id);
  dataStore.renameColumn(0, 'resultado', added.id);
  dataStore.removeRows(new Set(added.rows.slice(1).map(row => row.id)), added.id);
  assert.deepEqual(work.columns.map(column => column.name), ['a']);
  assert.deepEqual(work.rows.map(row => row.v), [['1'], ['2'], ['3'], ['4']]);

  const currentResult = dataStore.getTables().find(table => table.id === added.id);
  assert.equal(dataStore.getMergeSources().some(source => source.id === added.id), true);
  assert.deepEqual(dataStore.getMergeSource(added.id).rows, [['editado']]);
  assert.equal(toCsv(currentResult.columns, currentResult.rows), 'resultado\r\neditado\r\n');

  dataStore.restoreBase(snapshot);
  assert.deepEqual(dataStore.getTables().map(table => table.id), [work.id]);
  assert.equal(dataStore.getActive().id, work.id);
});

test('reutiliza estadísticas mientras la tabla no cambia y las invalida al editar una celda', () => {
  load();
  const table = dataStore.getWorkTable();
  const initialStats = dataStore.getTableStats(table.id);
  assert.strictEqual(dataStore.getTableStats(table.id), initialStats);

  dataStore.setCell(table.rows[0].id, 0, 'editado', table.id);

  const updatedStats = dataStore.getTableStats(table.id);
  assert.notStrictEqual(updatedStats, initialStats);
  assert.deepEqual(updatedStats, { rows: 4, columns: 1, cells: 4, empty: 0, completeness: 100 });

  dataStore.setCell(table.rows[1].id, 0, '', table.id);
  assert.deepEqual(dataStore.getTableStats(table.id), {
    rows: 4, columns: 1, cells: 4, empty: 1, completeness: 75,
  });
});

test('mantiene estadísticas correctas al quitar filas sin volver a contar las celdas restantes', () => {
  dataStore.load({ fileName: 'stats.csv' }, createColumns(['a', 'b']), createRows([
    ['1', ''], ['2', 'x'], ['', 'y'],
  ]));
  const table = dataStore.getWorkTable();
  const previousStats = dataStore.getTableStats(table.id);
  const removed = dataStore.removeRows(new Set([table.rows[0].id]));

  assert.equal(removed.length, 1);
  assert.notStrictEqual(dataStore.getTableStats(table.id), previousStats);
  assert.deepEqual(dataStore.getTableStats(table.id), {
    rows: 2, columns: 2, cells: 4, empty: 1, completeness: 75,
  });
});

test('mantiene estadísticas correctas al filtrar valores con una partición de filas', () => {
  dataStore.load({ fileName: 'filter-stats.csv' }, createColumns(['a', 'b']), createRows([
    ['1', ''], ['2', 'x'], ['', 'y'],
  ]));
  const table = dataStore.getWorkTable();
  const previousStats = dataStore.getTableStats(table.id);
  const removedRows = [table.rows[0]];
  dataStore.setRows(table.rows.slice(1), table.id, { removedRows });

  assert.notStrictEqual(dataStore.getTableStats(table.id), previousStats);
  assert.deepEqual(dataStore.getTableStats(table.id), {
    rows: 2, columns: 2, cells: 4, empty: 1, completeness: 75,
  });
});

test('el filtro puede transferir la propiedad de las filas y actualizar estadísticas sin copiar filas eliminadas', () => {
  dataStore.load({ fileName: 'filter-owned.csv' }, createColumns(['a', 'b']), createRows([
    ['1', ''], ['2', 'x'], ['', 'y'],
  ]));
  const table = dataStore.getWorkTable();
  const kept = table.rows.slice(1);
  dataStore.setRows(kept, table.id, {
    removedEmptyCells: 1,
    copyRows: false,
  });

  assert.strictEqual(dataStore.getWorkTable().rows, kept);
  assert.deepEqual(dataStore.getTableStats(table.id), {
    rows: 2, columns: 2, cells: 4, empty: 1, completeness: 75,
  });
});

test('el filtro rechaza aplicar resultados a una tabla que cambió durante el cálculo', () => {
  dataStore.load({ fileName: 'stale-filter.csv' }, createColumns(['a']), createRows([['1'], ['2']]));
  const table = dataStore.getWorkTable();
  dataStore.setCell(table.rows[0].id, 0, 'updated', table.id);

  assert.throws(() => dataStore.setRows([], table.id, {
    baseId: dataStore.getCurrentBaseId(),
    expectedTable: table,
    removedEmptyCells: 0,
    copyRows: false,
  }), /La tabla cambió durante la operación/);
  assert.deepEqual(dataStore.getWorkTable().rows.map(row => row.v[0]), ['updated', '2']);
});

test('eliminar columnas de forma asíncrona conserva filas, vista y estadísticas', async () => {
  dataStore.load({
    fileName: 'delete-columns.csv',
    headerValues: ['a', 'b', 'c'],
  }, createColumns(['a', 'b', 'c']), createRows([
    ['1', '', 'x'],
    ['2', 'y', ''],
  ]));
  const table = dataStore.getWorkTable();
  dataStore.setView(table.id, [table.columns[2], table.columns[0]]);

  await dataStore.deleteColumnsAsync(new Set([1]), table.id);

  const result = dataStore.getWorkTable();
  assert.deepEqual(result.columns.map(column => [column.index, column.name]), [[0, 'a'], [1, 'c']]);
  assert.deepEqual(result.rows.map(row => row.v), [['1', 'x'], ['2', '']]);
  assert.deepEqual(result.view.map(column => [column.index, column.name]), [[1, 'c'], [0, 'a']]);
  assert.deepEqual(dataStore.getTableStats(table.id), {
    rows: 2, columns: 2, cells: 4, empty: 1, completeness: 75,
  });
});

test('varias bases a la vez: cambiar de base y deshacer en la base correcta', () => {
  dataStore.load({ fileName: 'A' }, createColumns(['a']), createRows([['1'], ['2'], ['3']]));
  const idA = dataStore.getCurrentBaseId();
  const removed = dataStore.removeRows(new Set([dataStore.getWorkTable().rows[0].id]));
  dataStore.load({ fileName: 'B' }, createColumns(['b']), createRows([['x']]));
  assert.equal(dataStore.getWorkTable().rows.length, 1);
  dataStore.reinsertRows(removed, idA);
  assert.equal(dataStore.getWorkTable().rows.length, 1);
  dataStore.switchBase(idA); assert.deepEqual(dataStore.getWorkTable().rows.map(r => r.v[0]), ['1', '2', '3']);
  assert.equal(dataStore.getBases().length >= 2, true);
  dataStore.closeBase(idA); assert.notEqual(dataStore.getCurrentBaseId(), idA);
});

test('unir columnas conserva la primera, concatena valores no vacíos y deja el original intacto', () => {
  dataStore.load({ fileName: 'concat.csv' }, createColumns(['nombre', 'medio', 'apellido', 'id']), createRows([
    [' Ana ', '', 'Pérez ', '1'],
    ['Luis', 'Miguel', 'García', '2'],
    ['', '', 'López', '3'],
  ]));
  const table = dataStore.getWorkTable();
  dataStore.setView(table.id, [table.columns[2], table.columns[0], table.columns[3]]);

  dataStore.concatenateColumns(new Set([0, 1, 2]));

  const result = dataStore.getWorkTable();
  assert.deepEqual(result.columns.map(column => [column.index, column.name]), [[0, 'nombre'], [1, 'id']]);
  assert.deepEqual(result.rows.map(row => row.v), [['Ana Pérez', '1'], ['Luis Miguel García', '2'], ['López', '3']]);
  assert.deepEqual(result.view.map(column => [column.index, column.name]), [[0, 'nombre'], [1, 'id']]);
  assert.deepEqual(dataStore.getOriginal().columns.map(column => column.name), ['nombre', 'medio', 'apellido', 'id']);
  assert.deepEqual(dataStore.getOriginal().rows[0].v, [' Ana ', '', 'Pérez ', '1']);
});

test('unir columnas permite separador vacío y rechaza selecciones inválidas', () => {
  dataStore.load({ fileName: 'concat.csv' }, createColumns(['a', 'b', 'c']), createRows([['x', 'y', 'z']]));
  assert.throws(() => dataStore.concatenateColumns(new Set([1])), RangeError);
  assert.throws(() => dataStore.concatenateColumns(new Set([0, 3])), RangeError);
  dataStore.concatenateColumns(new Set([0, 2]), '');
  assert.deepEqual(dataStore.getWorkTable().rows[0].v, ['xz', 'y']);
});

test('cambiar el modo de títulos agrega y quita la primera fila sin perder datos', () => {
  dataStore.load(
    { fileName: 'sin-titulos.csv', hasHeader: false },
    createColumns(['Columna 1', 'Columna 2']),
    createRows([['3310627986', 'Ana'], ['1234567890', 'Luis']]),
  );
  const table = dataStore.getWorkTable();
  dataStore.setHeaderMode(table.id, true);
  assert.deepEqual(dataStore.getWorkTable().columns.map(column => column.name), ['3310627986', 'Ana']);
  assert.deepEqual(dataStore.getWorkTable().rows.map(row => row.v), [['1234567890', 'Luis']]);

  dataStore.setHeaderMode(table.id, false);
  assert.deepEqual(dataStore.getWorkTable().columns.map(column => column.name), ['Columna 1', 'Columna 2']);
  assert.deepEqual(dataStore.getWorkTable().rows.map(row => row.v), [
    ['3310627986', 'Ana'], ['1234567890', 'Luis'],
  ]);
});

test('cambiar a sin títulos restaura los encabezados interpretados como datos', () => {
  dataStore.load(
    { fileName: 'titulos-importados.csv', hasHeader: true, headerValues: ['telefono', 'nombre'] },
    createColumns(['telefono', 'nombre']),
    createRows([['3310627986', 'Ana']]),
  );
  const table = dataStore.getWorkTable();
  dataStore.setHeaderMode(table.id, false);
  assert.deepEqual(dataStore.getWorkTable().rows.map(row => row.v), [
    ['telefono', 'nombre'], ['3310627986', 'Ana'],
  ]);
  dataStore.restoreOriginal(table.id);
  assert.deepEqual(dataStore.getWorkTable().columns.map(column => column.name), ['telefono', 'nombre']);
  assert.deepEqual(dataStore.getWorkTable().rows.map(row => row.v), [['3310627986', 'Ana']]);
});

test('mantiene los títulos alineados tras eliminar y concatenar columnas', () => {
  dataStore.load(
    { fileName: 'titulos-editados.csv', hasHeader: true, headerValues: ['Teléfono', 'Nombre', 'Zona'] },
    createColumns(['Teléfono', 'Nombre', 'Zona']),
    createRows([['3310627986', 'Ana', 'Norte']]),
  );
  const table = dataStore.getWorkTable();
  dataStore.deleteColumns(new Set([2]), table.id);
  dataStore.concatenateColumns([1, 0], ' / ');
  dataStore.setHeaderMode(table.id, false);

  assert.deepEqual(dataStore.getWorkTable().rows.map(row => row.v), [
    ['Nombre / Teléfono'], ['Ana / 3310627986'],
  ]);
});

test('concatenar respeta el orden proporcionado por el usuario', () => {
  dataStore.load({ fileName: 'orden.csv' }, createColumns(['primero', 'medio', 'último']), createRows([['A', 'B', 'C']]));
  dataStore.concatenateColumns([2, 0]);
  assert.deepEqual(dataStore.getWorkTable().columns.map(column => column.name), ['medio', 'último']);
  assert.deepEqual(dataStore.getWorkTable().rows[0].v, ['B', 'C A']);
});

test('concatenar columnas actúa sobre la hoja seleccionada sin modificar otras hojas ni archivos', () => {
  dataStore.load({ fileName: 'libro-a.xlsx' }, createColumns(['a', 'b']), createRows([['A', '1']]), [
    { name: 'Hoja 2', columns: createColumns(['c', 'd']), rows: createRows([['B', '2']]) },
    { name: 'Hoja 3', columns: createColumns(['e', 'f']), rows: createRows([['D', '4']]) },
  ]);
  const baseA = dataStore.getCurrentBaseId();
  const [mainA, sheetA, sheetA2] = dataStore.getTables();
  dataStore.setActive(sheetA.id);
  dataStore.concatenateColumns(new Set([0, 1]), '-');
  assert.deepEqual(dataStore.getActive().rows[0].v, ['B-2']);
  assert.deepEqual(dataStore.getWorkTable().rows[0].v, ['A', '1']);
  dataStore.setActive(sheetA2.id);
  dataStore.concatenateColumns(new Set([0, 1]), '-');
  assert.deepEqual(dataStore.getActive().rows[0].v, ['D-4']);

  dataStore.load({ fileName: 'libro-b.xlsx' }, createColumns(['x', 'y']), createRows([['C', '3']]), [
    { name: 'Hoja 2', columns: createColumns(['m', 'n']), rows: createRows([['E', '5']]) },
  ]);
  const sheetB = dataStore.getTables()[1];
  dataStore.concatenateColumns(new Set([0, 1]), '-');
  assert.deepEqual(dataStore.getWorkTable().rows[0].v, ['C-3']);
  dataStore.setActive(sheetB.id);
  dataStore.concatenateColumns(new Set([0, 1]), '-');
  assert.deepEqual(dataStore.getActive().rows[0].v, ['E-5']);

  dataStore.switchBase(baseA);
  assert.equal(dataStore.getActive().id, sheetA2.id);
  assert.deepEqual(dataStore.getActive().rows[0].v, ['D-4']);
  assert.deepEqual(dataStore.getTables()[1].rows[0].v, ['B-2']);
  assert.deepEqual(dataStore.getWorkTable().rows[0].v, ['A', '1']);
  assert.equal(dataStore.getTables()[0].id, mainA.id);
});

test('las operaciones de filas, columnas y restauración se aplican a la hoja activa', () => {
  dataStore.load({ fileName: 'operaciones.xlsx' }, createColumns(['principal']), createRows([['original']]), [
    { name: 'Hoja editable', columns: createColumns(['a', 'b']), rows: createRows([['uno', '1'], ['dos', '2']]) },
  ]);
  const baseId = dataStore.getCurrentBaseId();
  const [main, sheet] = dataStore.getTables();
  dataStore.setActive(sheet.id);

  const previous = dataStore.shuffleRows(sheet.id);
  dataStore.setRows(previous, sheet.id);
  const removed = dataStore.removeRows(new Set([previous[1].id]), sheet.id);
  assert.equal(dataStore.getActive().rows.length, 1);
  dataStore.reinsertRows(removed, baseId, sheet.id);
  assert.equal(dataStore.getActive().rows.length, 2);

  dataStore.deleteColumns(new Set([1]), sheet.id);
  assert.deepEqual(dataStore.getActive().columns.map(column => column.name), ['a']);
  assert.deepEqual(dataStore.getWorkTable().columns.map(column => column.name), ['principal']);
  dataStore.restoreOriginal(sheet.id);
  assert.deepEqual(dataStore.getActive().columns.map(column => column.name), ['a', 'b']);
  assert.deepEqual(dataStore.getActive().rows.map(row => row.v), [['uno', '1'], ['dos', '2']]);
  assert.deepEqual(dataStore.getWorkTable().rows.map(row => row.v), [['original']]);
  assert.equal(dataStore.getActive().id, sheet.id);
  assert.equal(dataStore.getTables()[0].id, main.id);
});

test('bloquear o marcar operaciones afecta solo a la tabla indicada', () => {
  dataStore.load({ fileName: 'historial.xlsx' }, createColumns(['a']), createRows([['1']]), [
    { name: 'Hoja 2', columns: createColumns(['b']), rows: createRows([['2']]) },
  ]);
  const baseId = dataStore.getCurrentBaseId();
  const [main, sheet] = dataStore.getTables();
  operationManager.record({ baseId, dataset: main.id, destructive: true, undoable: true, undo: () => {} });
  operationManager.record({ baseId, dataset: sheet.id, destructive: true, undoable: true, undo: () => {} });

  operationManager.lockUndo(baseId, sheet.id);
  let entries = operationManager.list().slice(-2);
  assert.equal(entries[0].undoable, true);
  assert.equal(entries[1].undoable, false);

  operationManager.markAllUndone(baseId, sheet.id);
  entries = operationManager.list().slice(-2);
  assert.equal(entries[0].undone, false);
  assert.equal(entries[1].undone, true);
});
