import { runDataOperation } from './dataOperationWorkerClient.js';
import { mapInChunks } from './taskScheduler.js';

export const SORT_WORKER_THRESHOLD = 20000;

export function sortIndexes(values, direction) {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return Array.from({ length: values.length }, (_, index) => index)
    .sort((a, b) => direction * collator.compare(values[a], values[b]) || a - b);
}

export async function sortRowIndexes(rows, columnIndex, direction) {
  if (rows.length < SORT_WORKER_THRESHOLD || typeof Worker === 'undefined') {
    return sortIndexes(rows.map(row => row.v[columnIndex]), direction);
  }
  const values = await mapInChunks(rows, row => row.v[columnIndex]);
  return runDataOperation({ type: 'sort', values, direction });
}
