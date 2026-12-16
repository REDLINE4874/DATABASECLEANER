// Estado central con varias bases cargadas a la vez. `state` apunta a la base activa; cada base
// conserva sus propios datos originales, de trabajo y pestañas de resultados.
import { createColumns, createRows, createTable, computeStats, uniqueHeaders } from './dataModel.js';
import { mapInChunks } from '../services/taskScheduler.js';

const bases = [], listeners = new Set();
const statsCache = new WeakMap();
let state = null, seq = 0;
const emit = () => listeners.forEach(fn => fn());
const getCachedStats = table => {
  if (!statsCache.has(table)) statsCache.set(table, computeStats(table));
  return statsCache.get(table);
};
const statsFor = (rows, columns, empty) => {
  const cells = rows * columns;
  return { rows, columns, cells, empty, completeness: cells ? (1 - empty / cells) * 100 : 100 };
};
const countEmptyCells = rows => {
  let empty = 0;
  for (const row of rows) for (const value of row.v) if (value === '') empty++;
  return empty;
};
const columnDeletion = (table, indexesToDelete) => {
  const keep = table.columns.filter(column => !indexesToDelete.has(column.index));
  const columns = keep.map((column, index) => ({ index, name: column.name }));
  const columnsByOriginalIndex = new Map(keep.map((column, index) => [column.index, columns[index]]));
  return {
    keep,
    columns,
    columnsByOriginalIndex,
    headerValues: table.hasHeader && table.headerValues
      ? keep.map(column => table.headerValues[column.index] ?? '')
      : table.headerValues,
    view: table.view
      ? table.view.filter(column => !indexesToDelete.has(column.index))
        .map(column => columnsByOriginalIndex.get(column.index))
      : null,
  };
};
const snapshotTable = table => Object.freeze({
  columns: table.columns,
  rows: Object.freeze(table.rows.slice()),
  hasHeader: table.hasHeader,
  headerValues: table.headerValues ? Object.freeze(table.headerValues.slice()) : null,
});
const getTable = (base, id) => id === base.work.id ? base.work : base.tables.find(table => table.id === id);
const updateTable = (base, id, update, stats = null) => {
  if (base.work.id === id) {
    base.work = update(base.work);
    base.stats = stats;
    if (stats) statsCache.set(base.work, stats);
  } else {
    const index = base.tables.findIndex(table => table.id === id);
    if (index < 0) throw new Error(`No se encontró la tabla seleccionada: ${id}`);
    base.tables[index] = update(base.tables[index]);
    if (stats) statsCache.set(base.tables[index], stats);
  }
  emit();
};

export const dataStore = {
  /** Agrega una base nueva (no reemplaza las existentes) y la activa. Las filas se comparten por referencia. */
  load(meta, columns, rows, additionalTables = [], initialStats = null) {
    const hasHeader = meta.hasHeader !== false;
    const headerValues = hasHeader ? (meta.headerValues || columns.map(column => column.name)) : null;
    const work = {
      ...createTable({ name: meta.sheetName || meta.sheetNames?.[0] || 'Datos de trabajo', columns, rows: rows.slice() }),
      hasHeader, headerValues,
    };
    const tables = additionalTables.map(({ name, columns: sheetColumns, rows: sheetRows, hasHeader: sheetHasHeader, headerValues: sheetHeaderValues }) => {
      const currentHasHeader = sheetHasHeader ?? hasHeader;
      const table = {
        ...createTable({ name, columns: sheetColumns, rows: sheetRows, kind: 'sheet' }),
        hasHeader: currentHasHeader,
        headerValues: currentHasHeader ? (sheetHeaderValues || sheetColumns.map(column => column.name)) : null,
      };
      return { ...table, original: snapshotTable(table) };
    });
    state = { id: `b${++seq}`, meta: Object.freeze({ ...meta }), original: snapshotTable(work),
      work, stats: initialStats, tables, activeId: work.id };
    bases.push(state); emit();
  },
  get hasData() { return !!state; },
  getBases: () => bases.map(b => ({ id: b.id, name: b.meta.fileName, rows: b.work.rows.length, columns: b.work.columns.length, current: b === state })),
  getBaseFile(id) { const b = bases.find(x => x.id === id); return { name: b.meta.fileName, columns: b.work.columns, rows: b.work.rows.map(r => r.v) }; },
  getMergeSources: () => bases.flatMap(b => [
    { id: b.id, name: b.meta.sheetNames?.length > 1 ? `${b.meta.fileName} · ${b.meta.sheetNames[0] || b.work.name}` : b.meta.fileName, rows: b.work.rows.length, columns: b.work.columns.length },
    ...b.tables.map(t => ({
      id: t.id, name: `${b.meta.fileName} · ${t.name}`, rows: t.rows.length, columns: t.columns.length,
    })),
  ]),
  getMergeSource(id) {
    for (const b of bases) {
      if (b.id === id) return { name: b.meta.sheetNames?.length > 1 ? `${b.meta.fileName} · ${b.meta.sheetNames[0] || b.work.name}` : b.meta.fileName, columns: b.work.columns, rows: b.work.rows.map(r => r.v) };
      const table = b.tables.find(t => t.id === id);
      if (table) return { name: `${b.meta.fileName} · ${table.name}`, columns: table.columns, rows: table.rows.map(r => r.v) };
    }
    throw new Error(`No se encontró el origen seleccionado: ${id}`);
  },
  getCurrentBaseId: () => state?.id,
  switchBase(id) { const b = bases.find(x => x.id === id); if (b) { state = b; emit(); } },
  snapshotBase(id = state?.id) {
    const b = bases.find(x => x.id === id);
    if (!b) throw new Error(`No se encontró la base seleccionada: ${id}`);
    return {
      work: b.work,
      tables: b.tables.slice(),
      activeId: b.activeId,
      original: b.original,
      stats: b.stats,
    };
  },
  restoreBase(snapshot, id = state?.id) {
    const b = bases.find(x => x.id === id);
    if (!b) throw new Error(`No se encontró la base seleccionada: ${id}`);
    b.work = snapshot.work;
    b.tables = snapshot.tables.slice();
    b.activeId = snapshot.activeId;
    b.original = snapshot.original;
    b.stats = snapshot.stats;
    state = b;
    emit();
  },
  closeBase(id) {
    const i = bases.findIndex(b => b.id === id); if (i < 0) return;
    bases.splice(i, 1); if (state.id === id) state = bases[bases.length - 1] || null; emit();
  },
  getMeta: () => state?.meta,
  getOriginal: () => state?.original,
  getTableOriginal(id = state.activeId) {
    const table = getTable(state, id);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${id}`);
    return table.id === state.work.id ? state.original : table.original;
  },
  getHeaderModeColumns(id, hasHeader) {
    const table = getTable(state, id);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${id}`);
    if (table.hasHeader === hasHeader) return table.columns;
    if (!hasHeader) return createColumns(table.columns.map((_, index) => `Columna ${index + 1}`));
    if (!table.rows.length) throw new RangeError('No hay una fila de datos para usar como encabezados.');
    return createColumns(uniqueHeaders(table.rows[0].v).names);
  },
  getWorkTable: () => state?.work,
  getStats() {
    if (!state) return null;
    if (state.stats) {
      if (!statsCache.has(state.work)) statsCache.set(state.work, state.stats);
      return state.stats;
    }
    state.stats = getCachedStats(state.work);
    return state.stats;
  },
  getTableStats(id = state.activeId) {
    const table = getTable(state, id);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${id}`);
    return table.id === state.work.id ? this.getStats() : getCachedStats(table);
  },
  getTables: () => [state.work, ...state.tables],
  getActive() { return this.getTables().find(t => t.id === state.activeId) || state.work; },
  setActive(id) { state.activeId = id; emit(); },
  addTable(t) {
    const columns = t.columns.map(column => ({ ...column }));
    const columnsByIndex = new Map(columns.map(column => [column.index, column]));
    const table = {
      ...t,
      columns,
      rows: createRows(t.rows.map(row => row.v.slice())),
      hasHeader: t.hasHeader ?? true,
      headerValues: t.headerValues ? t.headerValues.slice() : null,
      view: t.view ? t.view.map(column => columnsByIndex.get(column.index) || { ...column }) : t.view,
    };
    state.tables.push({ ...table, original: snapshotTable(table) });
    state.activeId = t.id; emit();
  },
  closeTable(id) {
    state.tables = state.tables.filter(table => table.id !== id);
    if (state.activeId === id) state.activeId = state.tables.find(table => table.kind !== 'sheet')?.id ?? state.work.id;
    emit();
  },
  /** Elimina filas de la tabla indicada y devuelve las eliminadas para poder deshacer. */
  removeRows(ids, tableId = state.activeId) {
    const table = getTable(state, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    const removed = [], kept = [];
    for (const r of table.rows) (ids.has(r.id) ? removed : kept).push(r);
    const previousStats = getCachedStats(table);
    const nextStats = statsFor(kept.length, table.columns.length, previousStats.empty - countEmptyCells(removed));
    updateTable(state, tableId, current => ({ ...current, rows: kept }), nextStats);
    return removed;
  },
  /** Mezcla aleatoriamente las filas de la tabla indicada y devuelve el orden anterior. */
  shuffleRows(tableId = state.activeId) {
    const table = getTable(state, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    const previous = table.rows.slice();
    const rows = previous.slice();
    for (let i = rows.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    updateTable(state, tableId, current => ({ ...current, rows }), getCachedStats(table));
    return previous;
  },
  /** Restaura las filas guardadas por una operación reversible. */
  setRows(rows, tableId = state.activeId, {
    removedRows = null, removedEmptyCells = null, stats = null, copyRows = true,
    baseId = state?.id, expectedTable = null,
  } = {}) {
    const base = bases.find(item => item.id === baseId);
    if (!base) throw new Error(`No se encontró la base seleccionada: ${baseId}`);
    const table = getTable(base, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    if (expectedTable && table !== expectedTable) throw new Error('La tabla cambió durante la operación.');
    let nextStats = stats;
    if (!nextStats && removedEmptyCells !== null) {
      const previousStats = getCachedStats(table);
      nextStats = statsFor(rows.length, table.columns.length, previousStats.empty - removedEmptyCells);
    } else if (!nextStats && removedRows) {
      const previousStats = getCachedStats(table);
      nextStats = statsFor(rows.length, table.columns.length, previousStats.empty - countEmptyCells(removedRows));
    }
    updateTable(base, tableId, current => ({ ...current, rows: copyRows ? rows.slice() : rows }), nextStats);
  },
  setCell(rowId, columnIndex, value, tableId = state.activeId) {
    const table = getTable(state, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    if (!table.columns.some(column => column.index === columnIndex)) {
      throw new RangeError(`No se encontró la columna seleccionada: ${columnIndex}`);
    }
    const newValue = String(value);
    let found = false, oldValue;
    const rows = table.rows.map(item => {
      if (String(item.id) !== String(rowId)) return item;
      found = true;
      oldValue = item.v[columnIndex];
      return { ...item, v: item.v.map((currentValue, index) => index === columnIndex ? newValue : currentValue) };
    });
    if (!found) throw new Error(`No se encontró el registro seleccionado: ${rowId}`);
    const previousStats = statsCache.get(table);
    const nextStats = previousStats
      ? statsFor(table.rows.length, table.columns.length,
        previousStats.empty + (newValue === '' ? 1 : 0) - (oldValue === '' ? 1 : 0))
      : null;
    updateTable(state, tableId, current => ({
      ...current,
      rows,
    }), nextStats);
  },
  renameColumn(columnIndex, name, tableId = state.activeId) {
    const table = getTable(state, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    const column = table.columns.find(item => item.index === columnIndex);
    if (!column) throw new Error(`No se encontró la columna seleccionada: ${columnIndex}`);
    const value = String(name);
    updateTable(state, tableId, current => ({
      ...current,
      columns: current.columns.map(item => item.index === columnIndex ? { ...item, name: value } : item),
      headerValues: current.headerValues
        ? current.headerValues.map((item, index) => index === columnIndex ? value : item)
        : current.headerValues,
      view: current.view
        ? current.view.map(item => item.index === columnIndex ? { ...item, name: value } : item)
        : current.view,
    }), statsCache.get(table));
  },
  setHeaderMode(tableId, hasHeader) {
    if (typeof hasHeader !== 'boolean') throw new TypeError('La opción de encabezados debe ser booleana.');
    const table = getTable(state, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    if (table.hasHeader === hasHeader) return;
    if (hasHeader) {
      if (!table.rows.length) throw new RangeError('No hay una fila de datos para usar como encabezados.');
      const headerValues = table.rows[0].v.map(value => String(value ?? ''));
      const columns = createColumns(uniqueHeaders(headerValues).names);
      updateTable(state, tableId, current => ({
        ...current,
        columns,
        rows: current.rows.slice(1),
        hasHeader: true,
        headerValues,
        view: current.view ? current.view.map(column => columns[column.index]) : null,
      }));
      return;
    }
    const headerValues = (table.headerValues || table.columns.map(column => column.name)).map(value => String(value ?? ''));
    const columns = createColumns(table.columns.map((_, index) => `Columna ${index + 1}`));
    const firstRow = createRows([headerValues])[0];
    updateTable(state, tableId, current => ({
      ...current,
      columns,
      rows: [firstRow, ...current.rows],
      hasHeader: false,
      headerValues: null,
      view: current.view ? current.view.map(column => columns[column.index]) : null,
    }));
  },
  /** Devuelve filas eliminadas a su posición original en la tabla indicada. */
  reinsertRows(rows, baseId, tableId) {
    const b = baseId ? bases.find(x => x.id === baseId) : state; if (!b) return;
    const id = tableId || b.activeId || b.work.id;
    const table = getTable(b, id);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${id}`);
    const original = table.id === b.work.id ? b.original : table.original;
    if (!original) throw new Error(`No hay datos originales disponibles para la tabla: ${id}`);
    const pos = new Map(original.rows.map((r, i) => [r.id, i]));
    updateTable(b, id, current => ({
      ...current,
      rows: [...current.rows, ...rows].sort((x, y) => pos.get(x.id) - pos.get(y.id)),
    }));
  },
  setView(id, view) {
    if (state.work.id === id) state.work = { ...state.work, view };
    else state.tables = state.tables.map(t => (t.id === id ? { ...t, view } : t));
    emit();
  },
  /** Elimina columnas de la tabla indicada creando filas nuevas (los datos originales no se tocan). */
  deleteColumns(idxs, tableId = state.activeId) {
    const table = getTable(state, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    const { keep, columns, headerValues, view } = columnDeletion(table, idxs);
    let empty = 0;
    const rows = table.rows.map(row => {
      const values = keep.map(column => row.v[column.index]);
      for (const value of values) if (value === '') empty++;
      return { id: row.id, v: values };
    });
    updateTable(state, tableId, current => ({
      ...current,
      columns,
      rows,
      headerValues,
      view,
    }), statsFor(rows.length, columns.length, empty));
  },
  async deleteColumnsAsync(idxs, tableId = state.activeId) {
    const base = state;
    const table = getTable(base, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    const { keep, columns, headerValues, view } = columnDeletion(table, idxs);
    let empty = 0;
    const rows = await mapInChunks(table.rows, row => {
      const values = keep.map(column => row.v[column.index]);
      for (const value of values) if (value === '') empty++;
      return { id: row.id, v: values };
    });
    if (!bases.includes(base) || getTable(base, tableId) !== table) {
      throw new Error('La tabla cambió durante la operación.');
    }
    updateTable(base, tableId, current => ({
      ...current,
      columns,
      rows,
      headerValues,
      view,
    }), statsFor(rows.length, columns.length, empty));
  },
  /** Une las columnas seleccionadas en la primera, sin modificar los datos originales. */
  concatenateColumns(idxs, separator = ' ') {
    if (typeof separator !== 'string') throw new TypeError('El separador debe ser texto.');
    const active = this.getActive();
    const orderedIndexes = Array.from(idxs);
    const selectedIndexes = new Set(orderedIndexes);
    const columnsByIndex = new Map(active.columns.map(column => [column.index, column]));
    if (orderedIndexes.length < 2 || selectedIndexes.size !== orderedIndexes.length
      || orderedIndexes.some(index => !columnsByIndex.has(index))) {
      throw new RangeError('Selecciona al menos dos columnas válidas.');
    }
    const selected = orderedIndexes.map(index => columnsByIndex.get(index));
    const firstIndex = orderedIndexes[0];
    const keep = active.columns.filter(c => !selectedIndexes.has(c.index) || c.index === firstIndex);
    const indexes = new Map(keep.map((c, i) => [c.index, i]));
    const columns = keep.map((c, index) => ({ index, name: c.name }));
    const mergedColumn = columns[indexes.get(firstIndex)];
    const rows = active.rows.map(row => {
      const mergedValue = selected.map(c => String(row.v[c.index] ?? '').trim()).filter(Boolean).join(separator);
      return { id: row.id, v: keep.map(c => c.index === firstIndex ? mergedValue : row.v[c.index]) };
    });
    const headerValues = active.hasHeader && active.headerValues
      ? keep.map(column => column.index === firstIndex
        ? selected.map(c => String(active.headerValues[c.index] ?? '').trim()).filter(Boolean).join(separator)
        : active.headerValues[column.index] ?? '')
      : active.headerValues;
    const view = active.view
      ? [...new Set(active.view.map(c => selectedIndexes.has(c.index) ? mergedColumn : columns[indexes.get(c.index)]))]
      : null;
    updateTable(state, active.id, current => ({ ...current, columns, rows, headerValues, view }));
  },
  restoreOriginal(tableId = state.activeId) {
    const table = getTable(state, tableId);
    if (!table) throw new Error(`No se encontró la tabla seleccionada: ${tableId}`);
    const original = table.id === state.work.id ? state.original : table.original;
    if (!original) throw new Error(`No hay datos originales disponibles para la tabla: ${tableId}`);
    updateTable(state, tableId, current => ({
      ...current, columns: original.columns, rows: original.rows.slice(), hasHeader: original.hasHeader,
      headerValues: original.headerValues, view: null,
    }));
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
