import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toCsv, toCsvBlob, toXlsx, toXlsxSheets } from '../frontend/js/services/csvExportService.js';
import { createColumns, createRows } from '../frontend/js/core/dataModel.js';

const mod = { exports: {} };
new Function('module', 'exports', readFileSync(new URL('../frontend/lib/papaparse.min.js', import.meta.url), 'utf8')).call(mod.exports, mod, mod.exports);
const Papa = mod.exports;

test('exportar y volver a importar devuelve exactamente los mismos valores', () => {
  const cols = createColumns(['id', 'nota, "x"']);
  const data = [['007', 'a,b'], ['0012', 'dice "hola"\nlínea 2'], [' espacio ', ''], ['ñ;|\t', '=SUMA(1)']];
  for (const delimiter of [',', ';', '\t', '|']) {
    const csv = toCsv(cols, createRows(data), { delimiter, bom: true });
    const back = Papa.parse(csv, { delimiter, skipEmptyLines: false }).data.filter(r => r.length > 1 || r[0] !== '');
    assert.deepEqual(back.slice(1), data); assert.deepEqual(back[0], ['id', 'nota, "x"']);
    assert.ok(csv.startsWith('\ufeff'));
  }
});

test('CSV por bloques produce exactamente el mismo contenido que el exportador síncrono', async () => {
  const columns = createColumns(['id', 'nota, "x"']);
  const rows = createRows([
    ['007', 'a,b'],
    ['0012', 'dice "hola"\nlínea 2'],
    [' espacio ', ''],
    ['ñ;|\t', '=SUMA(1)'],
  ]);
  for (const delimiter of [',', ';', '\t', '|']) {
    const options = { delimiter, bom: true };
    const blob = await toCsvBlob(columns, rows, options);
    assert.deepEqual(
      new Uint8Array(await blob.arrayBuffer()),
      new TextEncoder().encode(toCsv(columns, rows, options)),
    );
  }
  const manyRows = createRows(Array.from({ length: 2200 }, (_, index) => [String(index), `fila ${index}`]));
  const manyOptions = { delimiter: ';', header: false };
  assert.deepEqual(
    new Uint8Array(await (await toCsvBlob(columns, manyRows, manyOptions)).arrayBuffer()),
    new TextEncoder().encode(toCsv(columns, manyRows, manyOptions)),
  );
});

test('genera Excel con la biblioteca opcional y conserva el nombre de la hoja', async () => {
  const previousXlsx = globalThis.XLSX;
  const workbook = {};
  globalThis.XLSX = {
    utils: {
      book_new: () => workbook,
      aoa_to_sheet: data => ({ data }),
      book_append_sheet: (book, sheet, name) => { book.sheet = sheet; book.name = name; },
    },
    write: book => {
      assert.deepEqual(book.sheet.data, [['id'], ['001']]);
      assert.equal(book.name, 'Originales');
      return new Uint8Array([1, 2, 3]);
    },
  };
  try {
    const blob = await toXlsx(createColumns(['id']), createRows([['001']]), { sheetName: 'Originales' });
    assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [1, 2, 3]);
  } finally {
    if (previousXlsx === undefined) delete globalThis.XLSX;
    else globalThis.XLSX = previousXlsx;
  }
});

test('genera un libro Excel con todas las hojas y evita nombres repetidos', async () => {
  const previousXlsx = globalThis.XLSX;
  const workbook = { sheets: [] };
  globalThis.XLSX = {
    utils: {
      book_new: () => workbook,
      aoa_to_sheet: data => ({ data }),
      book_append_sheet: (book, sheet, name) => book.sheets.push({ sheet, name }),
    },
    write: book => {
      assert.deepEqual(book.sheets.map(({ name }) => name), ['Clientes', 'Pedidos', 'clientes (2)']);
      assert.deepEqual(book.sheets.map(({ sheet }) => sheet.data), [
        [['id'], ['001']],
        [['producto'], ['café']],
        [['nombre'], ['Ana']],
      ]);
      return new Uint8Array([4, 5, 6]);
    },
  };
  try {
    const blob = await toXlsxSheets([
      { name: 'Clientes', columns: createColumns(['id']), rows: createRows([['001']]) },
      { name: 'Pedidos', columns: createColumns(['producto']), rows: createRows([['café']]) },
      { name: 'clientes', columns: createColumns(['nombre']), rows: createRows([['Ana']]) },
    ]);
    assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } finally {
    if (previousXlsx === undefined) delete globalThis.XLSX;
    else globalThis.XLSX = previousXlsx;
  }
});
