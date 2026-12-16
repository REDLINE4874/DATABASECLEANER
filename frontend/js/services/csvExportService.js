import { loadXlsx } from '../scriptLoader.js';
import { yieldToMain } from './taskScheduler.js';

const needsQuotes = (v, d) => /["\r\n]/.test(v) || v.includes(d) || /^\s|\s$/.test(v);
const field = (v, d) => (needsQuotes(v, d) ? `"${v.replace(/"/g, '""')}"` : v);
const CSV_CHUNK_ROWS = 1000;
const CSV_YIELD_BUDGET = 40;

/** Serializa tal cual: no convierte tipos ni escapa fórmulas, así que `0012` se exporta como `0012`. */
export function toCsv(columns, rows, { delimiter = ',', header = true, bom = false } = {}) {
  const lines = [];
  if (header) lines.push(columns.map(c => field(c.name, delimiter)).join(delimiter));
  for (const r of rows) lines.push(columns.map(c => field(r.v[c.index] ?? '', delimiter)).join(delimiter));
  return (bom ? '\ufeff' : '') + lines.join('\r\n') + (lines.length ? '\r\n' : '');
}

export async function toCsvBlob(columns, rows, { delimiter = ',', header = true, bom = false } = {}) {
  const chunks = [];
  if (bom) chunks.push('\ufeff');
  if (header) chunks.push(`${columns.map(column => field(column.name, delimiter)).join(delimiter)}\r\n`);

  let lines = [], deadline = performance.now() + CSV_YIELD_BUDGET;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    lines.push(columns.map(column => field(row.v[column.index] ?? '', delimiter)).join(delimiter));
    if (lines.length === CSV_CHUNK_ROWS || index === rows.length - 1) {
      chunks.push(`${lines.join('\r\n')}\r\n`);
      lines = [];
    }
    if ((index & 63) === 0 && performance.now() >= deadline) {
      await yieldToMain();
      deadline = performance.now() + CSV_YIELD_BUDGET;
    }
  }

  return new Blob(chunks, { type: 'text/csv;charset=utf-8' });
}

/** Genera un libro Excel real con varias hojas y mantiene los valores como texto. */
export async function toXlsxSheets(sheets, { header = true } = {}) {
  if (!sheets.length) throw new RangeError('Se requiere al menos una hoja para crear el libro.');
  await loadXlsx();
  const workbook = XLSX.utils.book_new();
  const usedNames = new Set();
  for (const { columns, rows, name } of sheets) {
    const matrix = [];
    if (header) matrix.push(columns.map(c => c.name));
    for (const row of rows) matrix.push(columns.map(c => row.v[c.index] ?? ''));
    const worksheet = XLSX.utils.aoa_to_sheet(matrix, { cellText: true });
    const baseName = String(name || 'Datos').replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31) || 'Datos';
    let safeName = baseName, suffix = 2;
    while (usedNames.has(safeName.toLocaleLowerCase())) {
      const ending = ` (${suffix++})`;
      safeName = `${baseName.slice(0, 31 - ending.length)}${ending}`;
    }
    usedNames.add(safeName.toLocaleLowerCase());
    XLSX.utils.book_append_sheet(workbook, worksheet, safeName);
  }
  return new Blob([XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** Genera un libro Excel de una hoja. */
export async function toXlsx(columns, rows, { header = true, sheetName = 'Datos' } = {}) {
  return toXlsxSheets([{ columns, rows, name: sheetName }], { header });
}

/** Descarga un archivo nuevo; el archivo original nunca se sobrescribe. */
export function downloadCsv(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Guarda con selector de ruta cuando el navegador lo permite; usa descargas como alternativa. */
export async function saveFile(blob, suggestedName, fileHandle = null) {
  if (fileHandle) {
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = suggestedName;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
