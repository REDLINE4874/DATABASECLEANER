import { runDataOperation } from './dataOperationWorkerClient.js';
import { mapInChunks, yieldToMain } from './taskScheduler.js';

// Los filtros devuelven referencias a las filas coincidentes; no eliminan ni copian datos.
const num = s => { const t = String(s).trim(); return t === '' ? NaN : Number(t); };
const DISTINCT_WORKER_THRESHOLD = 20000;

function test(c, cell) {
  const low = s => (c.ci ? String(s).toLowerCase() : String(s));
  const a = low(cell), b = low(c.value);
  switch (c.op) {
    case 'eq': return a === b;
    case 'neq': return a !== b;
    case 'contains': return a.includes(b);
    case 'starts': return a.startsWith(b);
    case 'ends': return a.endsWith(b);
    case 'empty': return cell === '';
    case 'notempty': return cell !== '';
    case 'in': return String(c.value).split('|').map(low).includes(a);
    case 'gt': { const n = num(cell); return !isNaN(n) && n > num(c.value); }
    case 'lt': { const n = num(cell); return !isNaN(n) && n < num(c.value); }
    case 'between': { const n = num(cell); return !isNaN(n) && n >= num(c.value) && n <= num(c.value2); }
    default: throw new Error(`Operador desconocido: ${c.op}`);
  }
}

/** @param {{conditions:{col:number,op:string,value?:string,value2?:string,ci?:boolean}[], logic:'AND'|'OR'}} p */
export function filterRows(table, { conditions, logic = 'AND' }) {
  if (!conditions.length) return table.rows.slice();
  const m = logic === 'OR' ? 'some' : 'every';
  return table.rows.filter(r => conditions[m](c => test(c, r.v[c.col] ?? '')));
}

/** Valores distintos de una columna con su cantidad de registros, ordenados de forma natural. */
export function distinctValues(table, col) {
  return distinctValuesFromValues(table.rows.map(row => row.v[col] ?? ''));
}

export function distinctValuesFromValues(values) {
  const m = new Map();
  for (const value of values) m.set(value, (m.get(value) || 0) + 1);
  const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...m.entries()].sort((a, b) => coll.compare(a[0], b[0]));
}

export async function distinctValuesAsync(table, col) {
  if (table.rows.length < DISTINCT_WORKER_THRESHOLD || typeof Worker === 'undefined') {
    return distinctValues(table, col);
  }
  const values = await mapInChunks(table.rows, row => row.v[col] ?? '');
  return runDataOperation({ type: 'distinct-values', values });
}

/** Filtra las filas cuyos valores de la columna no están seleccionados para eliminar. Coincidencia exacta. */
export const filterByValues = (table, col, values) => table.rows.filter(r => !values.has(r.v[col] ?? ''));

const addPartitionRow = (result, row, col, values) => {
  if (!values.has(row.v[col] ?? '')) {
    result.kept.push(row);
    return;
  }
  result.removedCount++;
  for (const value of row.v) if (value === '') result.removedEmptyCells++;
};
const emptyPartition = () => ({ kept: [], removedCount: 0, removedEmptyCells: 0 });

export function partitionByValues(table, col, values) {
  const result = emptyPartition();
  for (const row of table.rows) addPartitionRow(result, row, col, values);
  return result;
}

export async function partitionByValuesAsync(table, col, values) {
  const result = emptyPartition();
  let deadline = performance.now() + 40;
  for (let index = 0; index < table.rows.length; index++) {
    addPartitionRow(result, table.rows[index], col, values);
    if ((index & 63) === 0 && performance.now() >= deadline) {
      await yieldToMain();
      deadline = performance.now() + 40;
    }
  }
  return result;
}
