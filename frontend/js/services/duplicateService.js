// La clave es JSON.stringify de los valores: inequívoca aunque los datos contengan cualquier carácter.
import { runDataOperation } from './dataOperationWorkerClient.js';
import { mapInChunks } from './taskScheduler.js';

export const DUPLICATE_WORKER_THRESHOLD = 20000;

export function findDuplicateIndexes(values, { ignoreCase = false, ignoreEmpty = true } = {}) {
  const map = new Map();
  for (let index = 0; index < values.length; index++) {
    const vals = values[index];
    if (ignoreCase) {
      for (let i = 0; i < vals.length; i++) vals[i] = vals[i].toLowerCase();
    }
    if (ignoreEmpty && vals.every(v => v === '')) continue;
    const key = JSON.stringify(vals);
    const existing = map.get(key);
    if (existing === undefined) {
      map.set(key, index);
      continue;
    }
    if (Array.isArray(existing)) existing.push(index);
    else map.set(key, [existing, index]);
  }
  const groups = [];
  for (const group of map.values()) if (Array.isArray(group)) groups.push(group);
  const involved = groups.reduce((n, g) => n + g.length, 0);
  return { groups, stats: { groups: groups.length, involved, excess: involved - groups.length } };
}

export function findDuplicates(table, { cols = [], ...options } = {}) {
  const indexes = cols.length ? cols : table.columns.map(column => column.index);
  const values = table.rows.map(row => indexes.map(index => row.v[index]));
  const result = findDuplicateIndexes(values, options);
  return { ...result, groups: result.groups.map(group => group.map(index => table.rows[index])) };
}

export async function findDuplicatesAsync(table, options = {}) {
  if (table.rows.length < DUPLICATE_WORKER_THRESHOLD || typeof Worker === 'undefined') {
    return findDuplicates(table, options);
  }

  const indexes = options.cols?.length
    ? options.cols
    : table.columns.map(column => column.index);
  const values = await mapInChunks(table.rows, row => indexes.map(index => row.v[index]));
  const result = await runDataOperation({
    type: 'duplicates',
    values,
    options: { ignoreCase: options.ignoreCase, ignoreEmpty: options.ignoreEmpty },
  });
  return {
    ...result,
    groups: result.groups.map(group => group.map(index => table.rows[index])),
  };
}

/** Filas a eliminar según la fila que se debe conservar en cada grupo. */
export const rowsToRemove = (groups, keep, manualSelections = null) => {
  if (keep === 'all') {
    return groups.flatMap(group => group);
  }
  if (keep === 'manual') {
    const manual = manualSelections instanceof Map
      ? manualSelections
      : new Map(Object.entries(manualSelections ?? {}).map(([key, value]) => [Number(key), value]));

    return groups.flatMap((group, index) => {
      const chosen = manual.get(index) ?? manual.get(String(index)) ?? group[0]?.id;
      const keepRow = group.find(r => String(r.id) === String(chosen)) || group[0];
      return group.filter(r => String(r.id) !== String(keepRow.id));
    });
  }
  if (keep === 'most-complete') {
    return groups.flatMap(group => {
      if (!group.length) return [];
      const countFilled = row => row.v.reduce(
        (count, value) => count + (String(value ?? '').trim() === '' ? 0 : 1),
        0,
      );
      let keepRow = group[0], bestCount = countFilled(keepRow);
      for (let index = 1; index < group.length; index++) {
        const row = group[index], count = countFilled(row);
        if (count > bestCount) {
          keepRow = row;
          bestCount = count;
        }
      }
      return group.filter(row => row.id !== keepRow.id);
    });
  }
  return groups.flatMap(g => (keep === 'last' ? g.slice(0, -1) : g.slice(1)));
};
