import { dataStore } from './core/dataStore.js';
import { operationManager } from './core/operationManager.js';
import { parseFile, buildDataset, buildDatasetAsync, releaseParsedFile } from './services/csvImportService.js';
import { TableView, buildTableEl } from './ui/tableView.js';
import { openModal } from './ui/modalManager.js';
import { createTable, createColumns, createRows } from './core/dataModel.js';
import { partitionByValuesAsync } from './services/filterService.js';
import { DUPLICATE_WORKER_THRESHOLD, findDuplicatesAsync, rowsToRemove } from './services/duplicateService.js';
import { columnsDialog, concatenateColumnsDialog } from './ui/toolDialogs.js';
import { mergeDialog } from './ui/mergeDialog.js';
import { renderTabs } from './ui/tabManager.js';
import { toCsvBlob, toXlsx, toXlsxSheets, saveFile } from './services/csvExportService.js';
import { visibleColumns } from './services/columnService.js';
import { valueFilterDialog, duplicateDialog, exportDialog, phonePrefixDialog } from './ui/toolDialogs.js';
import { notify } from './ui/notificationManager.js';
import './ui/customControls.js';

const $ = id => document.getElementById(id);
const LARGE_DATASET_THRESHOLD = 20000;
const rec = op => operationManager.record({ baseId: dataStore.getCurrentBaseId(), base: dataStore.getMeta()?.fileName, ...op });
const snapshotCurrentBase = () => dataStore.snapshotBase(dataStore.getCurrentBaseId());
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const getExportTables = () => dataStore.getTables();
const safeFileBase = value => {
  let name = String(value ?? '').replace(/\.(csv|xlsx)$/i, '').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').replace(/[. ]+$/g, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) name = `_${name}`;
  return name;
};
const availableFileName = async (directory, fileName) => {
  const dot = fileName.lastIndexOf('.');
  const base = dot < 0 ? fileName : fileName.slice(0, dot);
  const extension = dot < 0 ? '' : fileName.slice(dot);
  let candidate = fileName, suffix = 2;
  while (true) {
    try {
      await directory.getFileHandle(candidate);
      candidate = `${base} (${suffix++})${extension}`;
    } catch (error) {
      if (error.name === 'NotFoundError') return candidate;
      if (error.name === 'TypeMismatchError') {
        candidate = `${base} (${suffix++})${extension}`;
      } else throw error;
    }
  }
};
const DELIMS = [['', 'Detectar automáticamente'], [',', 'Coma ( , )'], [';', 'Punto y coma ( ; )'], ['\t', 'Tabulador'], ['|', 'Barra vertical ( | )']];
const delimName = d => (DELIMS.find(x => x[0] === d) || [d, d === 'varios' ? 'varios archivos' : `"${d}"`])[1].replace('Detectar automáticamente', 'automático');
const tableView = new TableView($('table-root'));
tableView.render();
tableView.onError = error => notify('error', `No se pudo ordenar la tabla: ${error.message || error}`);
tableView.onEdit = (rowId, columnIndex, value, previous) => {
  const table = dataStore.getActive();
  const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase();
  dataStore.setCell(rowId, columnIndex, value, table.id);
  rec({
    type: 'edit-cell',
    params: { table: table.name, column: table.columns[columnIndex].name, previous, value },
    dataset: table.id,
    affected: 1,
    destructive: true,
    undoable: true,
    undo: () => dataStore.restoreBase(snapshot, baseId),
  });
  notify('success', `Se editó "${table.columns[columnIndex].name}".`);
};
tableView.onEditHeader = (columnIndex, value) => {
  const table = dataStore.getActive();
  const previous = table.columns[columnIndex].name;
  const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase();
  dataStore.renameColumn(columnIndex, value, table.id);
  rec({
    type: 'edit-column',
    params: { table: table.name, previous, value },
    dataset: table.id,
    affected: 1,
    destructive: true,
    undoable: true,
    undo: () => dataStore.restoreBase(snapshot, baseId),
  });
  notify('success', `Se renombró la columna a "${value}".`);
};
tableView.onSelectionChange = count => {
  $('selected-row-count').textContent = count.toLocaleString();
  $('delete-selected-btn').disabled = count === 0;
};
let duplicateCount = 0, duplicateBaseId = null;
const updateDuplicateStat = () => {
  const counter = $('duplicate-count');
  if (counter) counter.textContent = duplicateCount.toLocaleString();
};

// ---- Tema ----
document.documentElement.dataset.theme = 'dark';

function syncWorkspaceState() {
  const empty = $('workspace-empty');
  if (empty) empty.hidden = dataStore.hasData;
}

function renderQualitySummary() {
  const active = dataStore.getActive();
  const stats = dataStore.getTableStats(active.id);
  const original = dataStore.getTableOriginal(active.id);
  const work = active;
  const completeness = Number(stats.completeness.toFixed(1));
  const progress = $('quality-progress');

  $('quality-percent').textContent = `${completeness.toFixed(1)}%`;
  progress.setAttribute('aria-valuenow', String(completeness));
  progress.setAttribute('aria-valuetext', `${completeness.toFixed(1)}% de las celdas están completas`);
  progress.firstElementChild.style.width = `${completeness}%`;
  $('quality-detail').textContent = `${stats.empty.toLocaleString()} de ${stats.cells.toLocaleString()} celdas vacías`;

  const removedRows = Math.max(0, original.rows.length - work.rows.length);
  const removedColumns = Math.max(0, original.columns.length - work.columns.length);
  $('removed-rows-count').textContent = removedRows.toLocaleString();
  $('removed-columns-count').textContent = removedColumns.toLocaleString();
}

// ---- Render reactivo al store ----
dataStore.subscribe(() => {
  renderBases(); renderHistory(); syncWorkspaceState();
  if (!dataStore.hasData) {
    $('file-label').hidden = true;
    duplicateCount = 0; duplicateBaseId = null; updateDuplicateStat();
    ['stats', 'toolbar', 'tabs', 'export-btn'].forEach(id => { $(id).hidden = true; });
    tableView.setTable(null); return;
  }
  const baseId = dataStore.getCurrentBaseId();
  if (duplicateBaseId !== null && duplicateBaseId !== baseId) duplicateCount = 0;
  duplicateBaseId = baseId;
  updateDuplicateStat();
  const active = dataStore.getActive();
  const meta = dataStore.getMeta(), s = dataStore.getTableStats(active.id);
  $('file-label').textContent = meta.fileName;
  $('file-label').hidden = false;
  const items = [['Registros', s.rows.toLocaleString()], ['Codificación', meta.encoding]];
  $('stats').replaceChildren(...items.map(([k, v]) => { const d = el('div', 'stat'); d.dataset.stat = k; d.append(el('span', 'stat-value', String(v)), el('span', 'stat-label', k)); return d; }));
  $('stats').hidden = false;
  renderQualitySummary();
  $('export-btn').hidden = false;
  const allTables = dataStore.getTables();
  const tabs = allTables;
  $('tabs').hidden = tabs.length < 2; $('toolbar').hidden = false;
  renderTabs($('tabs'), tabs, active.id, { onSelect: id => dataStore.setActive(id), onClose: id => dataStore.closeTable(id) });
  tableView.highlight = null;
  tableView.setTable(active);
});

// ---- Importación ----
function renderBases() {
  const list = dataStore.getBases();
  $('bases-wrap').hidden = list.length < 1;
  renderTabs($('bases'), list.map(b => ({ id: b.id, name: `${b.name} (${b.rows.toLocaleString()})`, kind: 'base' })), dataStore.getCurrentBaseId(), {
    onSelect: id => dataStore.switchBase(id),
    onClose: async id => {
      const b = list.find(x => x.id === id);
      const ok = await openModal({ title: 'Cerrar base', description: `Se cerrará "${b.name}". El archivo original no se modifica.`,
        actions: [{ label: 'Cancelar', value: false }, { label: 'Cerrar base', value: true, primary: true }],
        body: el('div') });
      if (ok) dataStore.closeBase(id);
    } });
}

async function startMerge() {
  const sources = dataStore.getMergeSources();
  if (sources.length < 2) return notify('warning', 'Carga al menos dos bases o un documento con dos o más hojas para combinarlas.');
  const r = await mergeDialog(sources, id => dataStore.getMergeSource(id));
  if (!r) return notify('info', 'Combinación cancelada. No se modificó ninguna base.');
  const previousBaseId = dataStore.getCurrentBaseId();
  dataStore.load({ fileName: r.title, size: 0, delimiter: 'varios', encoding: '—', hasHeader: true, importedAt: new Date().toISOString(), report: r.report }, createColumns(r.names), createRows(r.rows));
  const mergedBaseId = dataStore.getCurrentBaseId();
  rec({ type: 'merge', params: { sources: sources.filter(source => r.sources.includes(source.id)).map(source => source.name) }, dataset: 'work', affected: r.rows.length,
    baseId: mergedBaseId, destructive: true, undoable: true, undo: () => {
      dataStore.closeBase(mergedBaseId);
      if (previousBaseId) dataStore.switchBase(previousBaseId);
    } });
  notify('success', `Se creó una base nueva con ${r.rows.length.toLocaleString()} registros y ${r.names.length} columnas. Las bases y hojas originales siguen cargadas.`);
}

async function startImport(file) {
  const isExcel = /\.(xlsx|xls)$/i.test(file.name);
  const opts = { delimiter: '', hasHeader: true, encoding: 'UTF-8' };
  const body = el('div'), controls = el('div', 'form-row'), info = el('p', 'hint'), box = el('div', 'preview-box');
  const field = (label, input) => { const l = el('label'); l.append(label + ' ', input); return l; };
  const dSel = el('select'); DELIMS.forEach(([v, t]) => dSel.append(new Option(t, v)));
  const eSel = el('select'); [['UTF-8', 'UTF-8'], ['ISO-8859-1', 'Latin-1 (ISO-8859-1)'], ['windows-1252', 'Windows-1252']].forEach(([v, t]) => eSel.append(new Option(t, v)));
  const hChk = el('input'); hChk.type = 'checkbox'; hChk.checked = opts.hasHeader;
  if (!isExcel) controls.append(field('Delimitador', dSel), field('Codificación', eSel));
  controls.append(field('La primera fila contiene títulos', hChk));
  body.append(controls, info, box);
  let token = 0, detected = ',';
  async function refresh() {
    const t = ++token; box.textContent = 'Cargando vista previa…';
    try {
      const r = await parseFile(file, opts, opts.hasHeader ? 11 : 10);
      if (t !== token) return;
      detected = r.meta.delimiter;
      const ds = buildDataset(r.data, opts);
      info.textContent = isExcel
        ? `Hoja: ${r.meta.sheetName}. ${r.sheets.length} hoja(s) se cargarán en vistas separadas. Vista previa de ${ds.rows.length} registro(s).`
        : `Delimitador: ${delimName(opts.delimiter || detected)}. Vista previa de ${ds.rows.length} registro(s).`;
      box.replaceChildren(buildTableEl(ds.columns, ds.rows.map(x => x.v)));
    } catch (e) { box.textContent = `No se pudo leer el archivo: ${e.message || e}`; }
  }
  dSel.onchange = () => { opts.delimiter = dSel.value; refresh(); };
  eSel.onchange = () => { opts.encoding = eSel.value; refresh(); };
  hChk.onchange = () => { opts.hasHeader = hChk.checked; refresh(); };
  refresh();
  const ok = await openModal({ title: `Vista previa: ${file.name}`, description: 'Revisa la configuración antes de importar.',
    body,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Importar', value: true, primary: true }] });
  token++;
  if (!ok) { releaseParsedFile(file); return notify('info', 'Importación cancelada. No se modificó ningún dato.'); }

  notify('info', 'Importando archivo…', 2000);
  try {
    const r = await parseFile(file, opts, 0);
    releaseParsedFile(file);
    const ds = await buildDatasetAsync(r.data, opts, r.errors);
    const extraSheets = [];
    for (const sheet of (r.sheets || []).slice(1)) {
      const sheetData = await buildDatasetAsync(sheet.data, opts);
      extraSheets.push({
        name: sheet.name, columns: sheetData.columns, rows: sheetData.rows,
        hasHeader: opts.hasHeader, headerValues: sheetData.headerValues,
      });
    }
    const previousBaseId = dataStore.getCurrentBaseId();
    dataStore.load({ fileName: file.name, size: file.size, delimiter: r.meta.delimiter, encoding: opts.encoding,
      hasHeader: opts.hasHeader, headerValues: ds.headerValues,
      importedAt: new Date().toISOString(), report: ds.report, sheetNames: r.sheets?.map(s => s.name) }, ds.columns, ds.rows, extraSheets,
      { rows: ds.report.totalRows, columns: ds.report.columns, cells: ds.report.totalRows * ds.report.columns,
        empty: ds.report.emptyCells, completeness: ds.report.totalRows * ds.report.columns
          ? (1 - ds.report.emptyCells / (ds.report.totalRows * ds.report.columns)) * 100 : 100 });
    const importedBaseId = dataStore.getCurrentBaseId();
    setImportPanel(false);
    rec({ type: 'import', params: { file: file.name, ...opts }, dataset: 'work', affected: ds.rows.length,
      baseId: importedBaseId, destructive: true, undoable: true, undo: () => {
        dataStore.closeBase(importedBaseId);
        if (previousBaseId) dataStore.switchBase(previousBaseId);
      } });
    const warn = ds.report.inconsistentRows || ds.report.renamedHeaders.length || ds.report.parseErrors.length;
    notify(warn ? 'warning' : 'success', `${ds.rows.length.toLocaleString()} registros importados${warn ? ' con observaciones.' : '.'}`);
  } catch (e) { releaseParsedFile(file); notify('error', `La importación falló: ${e.message || e}`); }
}

const input = $('file-input'), zone = $('import-area');
const setImportPanel = open => {
  zone.hidden = !open;
  $('load-base-btn').setAttribute('aria-expanded', String(open));
};
$('load-base-btn').onclick = () => {
  const open = zone.hidden;
  setImportPanel(open);
  if (open) $('pick-btn').focus();
};
$('close-import-btn').onclick = () => setImportPanel(false);
$('pick-btn').onclick = () => input.click();
const importAll = async fs => { for (const f of fs) await startImport(f); };
input.onchange = () => { const fs = [...input.files]; input.value = ''; importAll(fs); };
let fileDragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
const dropOverlay = $('drop-overlay');
const updateDropOverlay = visible => {
  dropOverlay.hidden = !visible;
  zone.classList.toggle('drag', visible);
};
document.addEventListener('dragenter', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); fileDragDepth++;
  updateDropOverlay(true);
});
document.addEventListener('dragover', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('dragleave', e => {
  if (!hasFiles(e)) return;
  fileDragDepth = Math.max(0, fileDragDepth - 1);
  if (!fileDragDepth) updateDropOverlay(false);
});
document.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); fileDragDepth = 0; updateDropOverlay(false);
  const files = [...e.dataTransfer.files];
  if (files.length) importAll(files);
});
window.addEventListener('blur', () => {
  fileDragDepth = 0;
  updateDropOverlay(false);
});
$('merge-btn').onclick = startMerge;
$('shuffle-btn').onclick = () => {
  const t = dataStore.getActive();
  if (t.rows.length < 2) return notify('info', 'Se necesitan al menos 2 registros para cambiar su orden.');
  const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase(), affected = t.rows.length;
  dataStore.shuffleRows(t.id);
  rec({ type: 'shuffle', params: {}, dataset: t.id, affected, destructive: true, undoable: true,
    undo: () => dataStore.restoreBase(snapshot, baseId) });
  notify('success', `Se aleatorizó el orden de ${affected.toLocaleString()} registros en "${t.name}".`);
};
$('delete-selected-btn').onclick = async () => {
  const table = dataStore.getActive(), selected = tableView.getSelectedRowIds();
  const selectedRows = table.rows.filter(row => selected.has(row.id));
  if (!selectedRows.length) return;
  const ok = await openModal({
    title: 'Eliminar filas marcadas',
    description: `Se eliminarán ${selectedRows.length.toLocaleString()} registros de "${table.name}". Puedes deshacer esta acción.`,
    body: el('div'),
    actions: [{ label: 'Cancelar', value: false }, { label: 'Eliminar filas', value: true, primary: true }],
  });
  if (!ok) return;
  const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase();
  const removed = dataStore.removeRows(new Set(selectedRows.map(row => row.id)), table.id);
  rec({ type: 'delete-rows', params: { rowIds: removed.map(row => row.id) }, dataset: table.id, affected: removed.length,
    destructive: true, undoable: true, undo: () => dataStore.restoreBase(snapshot, baseId) });
  notify('success', `Se eliminaron ${removed.length.toLocaleString()} filas de "${table.name}". Puedes deshacer esta acción.`);
};

// ---- Herramientas: los resultados modifican la hoja activa y el original queda para restaurar ----
$('filter-btn').onclick = async () => {
  const t = dataStore.getActive();
  let p;
  try {
    p = await valueFilterDialog(t);
  } catch (error) {
    return notify('error', `No se pudieron preparar los valores del filtro: ${error.message || error}`);
  }
  if (!p) return;
  if (!p.values.size) return notify('warning', 'Marca al menos un valor para eliminarlo de la hoja activa.');
  const baseId = dataStore.getCurrentBaseId(), baseName = dataStore.getMeta()?.fileName;
  const snapshot = dataStore.snapshotBase(baseId);
  if (t.rows.length >= LARGE_DATASET_THRESHOLD) notify('info', `Aplicando filtro a ${t.rows.length.toLocaleString()} registros…`);
  let partition;
  try {
    partition = await partitionByValuesAsync(t, p.col, p.values);
  } catch (error) {
    return notify('error', `No se pudo aplicar el filtro: ${error.message || error}`);
  }
  const { kept, removedCount, removedEmptyCells } = partition;
  const removed = removedCount;
  if (!removed) return notify('info', 'No hay registros con los valores seleccionados; la hoja no cambió.');
  const first = [...p.values][0], what = p.values.size > 1 ? `${p.values.size} valores` : (first === '' ? '(vacío)' : first);
  try {
    dataStore.setRows(kept, t.id, {
      baseId, expectedTable: t, removedEmptyCells, copyRows: false,
    });
  } catch (error) {
    return notify('warning', `La tabla cambió mientras se aplicaba el filtro. Vuelve a intentarlo. (${error.message || error})`);
  }
  rec({ baseId, base: baseName, type: 'filter-exclude-values', params: { column: t.columns[p.col].name, values: [...p.values] }, dataset: t.id, affected: removed,
    destructive: true, undoable: true, undo: () => dataStore.restoreBase(snapshot, baseId) });
  notify('success', `Se quitaron ${removed.toLocaleString()} registros (${what}) de "${t.name}". El original sigue disponible en Restaurar.`);
};
$('phone-prefix-btn').onclick = async () => {
  const t = dataStore.getActive(), p = await phonePrefixDialog(t);
  if (!p) return;
  const affected = p.changes.indexes.length;
  if (!affected) return notify('info', 'No hay valores con más de 10 dígitos en esa columna.');
  let changeIndex = 0;
  const rows = t.rows.map((row, index) => {
    if (p.changes.indexes[changeIndex] !== index) return row;
    const value = p.changes.values[changeIndex];
    changeIndex++;
    const values = row.v.slice(); values[p.col] = value;
    return { ...row, v: values };
  });
  const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase();
  dataStore.setRows(rows, t.id, { stats: dataStore.getTableStats(t.id) });
  rec({ type: 'remove-phone-prefix', params: { column: t.columns[p.col].name, digitsRemoved: 2, onlyWhenLongerThan: 10 }, dataset: t.id, affected,
    destructive: true, undoable: true, undo: () => dataStore.restoreBase(snapshot, baseId) });
  notify('success', `Se quitaron los primeros 2 dígitos de ${affected.toLocaleString()} registros en "${t.name}".`);
};
$('dup-btn').onclick = async () => {
  const t = dataStore.getActive(), p = await duplicateDialog(t.columns);
  if (!p) return;
  let result;
  try {
    if (t.rows.length >= DUPLICATE_WORKER_THRESHOLD && typeof Worker !== 'undefined') {
      notify('info', `Buscando duplicados en ${t.rows.length.toLocaleString()} registros…`);
    }
    result = await findDuplicatesAsync(t, p);
  } catch (error) {
    return notify('error', `No se pudieron analizar los duplicados: ${error.message || error}`);
  }
  const { groups, stats } = result;
  duplicateCount = stats.involved;
  duplicateBaseId = dataStore.getCurrentBaseId();
  updateDuplicateStat();
  if (!groups.length) return notify('info', 'No se encontraron duplicados con esos criterios.');
  const actions = [
    { label: 'Eliminar excedentes', description: 'Conserva una fila por grupo', icon: 'cleaning_services', value: 'delete', primary: true },
    { label: 'Eliminar originales y copias', description: 'Borra todos los registros duplicados', icon: 'delete_forever', value: 'delete-all' },
    { label: 'Resaltar en la tabla', description: 'Marca duplicados sin borrar', icon: 'ink_highlighter', value: 'highlight' },
    { label: 'Cancelar', value: false, cancel: true, autofocus: true },
  ];
  const summary = el('div', 'duplicates-summary');
  summary.append(
    el('strong', null, `${stats.groups.toLocaleString()} grupos duplicados`),
    el('span', null, `${stats.excess.toLocaleString()} registros excedentes`),
  );
  const choice = await openModal({ title: 'Duplicados encontrados', description: `Hoja: ${t.name}`,
    actions,
    actionsClass: 'modal-actions--duplicates',
    body: summary });
  if (choice === 'highlight') {
    tableView.highlight = new Set(groups.flat().map(r => r.id)); tableView.render();
    notify('info', `${stats.involved.toLocaleString()} registros duplicados marcados con ● en la tabla (se quitan al cambiar de pestaña o de datos).`);
  } else if (choice === 'delete') {
    const rm = rowsToRemove(groups, 'most-complete');
    const ids = new Set(rm.map(r => r.id));
    const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase();
    dataStore.removeRows(ids, t.id);
    duplicateCount = 0;
    updateDuplicateStat();
    rec({ type: 'delete-duplicates', params: { ...p, keep: 'most-complete' }, dataset: t.id, affected: rm.length, destructive: true, undoable: true,
      undo: () => dataStore.restoreBase(snapshot, baseId) });
    notify('success', `${rm.length.toLocaleString()} registros duplicados eliminados de "${t.name}".`);
  } else if (choice === 'delete-all') {
    const rm = rowsToRemove(groups, 'all');
    const ids = new Set(rm.map(r => r.id));
    const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase();
    dataStore.removeRows(ids, t.id);
    duplicateCount = 0;
    updateDuplicateStat();
    rec({ type: 'delete-duplicate-groups', params: p, dataset: t.id, affected: rm.length, destructive: true, undoable: true,
      undo: () => dataStore.restoreBase(snapshot, baseId) });
    notify('success', `${rm.length.toLocaleString()} registros eliminados de "${t.name}" (originales y copias de los grupos duplicados).`);
  }
};

// ---- Exportación, deshacer, restaurar e historial (Fase 4) ----
$('export-btn').onclick = async () => {
  const exportTables = getExportTables();
  const p = await exportDialog(exportTables, dataStore.getActive().id, dataStore.getMeta().fileName);
  if (!p) return;
  if (p.scope !== 'single') {
    if (!p.fileName) return notify('warning', 'Escribe un nombre para los archivos.');
    const baseName = safeFileBase(p.fileName);
    if (!baseName) return notify('warning', 'Escribe un nombre válido para los archivos.');
    const tables = dataStore.getTables();
    const sheets = tables
      .filter(Boolean)
      .map(table => ({ table, columns: visibleColumns(table), rows: table.rows }));
    if (sheets.some(sheet => !sheet.columns.length)) {
      return notify('warning', 'Cada hoja debe tener al menos una columna visible para exportarla.');
    }
    const totalRows = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);
    let savedCount = 0;
    try {
      if (p.scope === 'workbook') {
        const filename = `${baseName}.xlsx`;
        let fileHandle = null;
        if (window.showSaveFilePicker) {
          try {
            fileHandle = await window.showSaveFilePicker({
              suggestedName: filename,
              types: [{ description: 'Libro de Excel', accept: {
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
              } }],
            });
          } catch (error) {
            if (error.name === 'AbortError') return;
            if (error.name !== 'NotAllowedError') throw error;
            notify('info', 'El navegador usará su descarga habitual y la ubicación configurada.');
          }
        } else notify('info', 'El navegador guardará el archivo con su descarga habitual y su configuración de ubicación.');
        const blob = await toXlsxSheets(sheets.map(sheet => ({
          name: sheet.table.name, columns: sheet.columns, rows: sheet.rows,
        })), { header: p.header });
        await saveFile(blob, filename, fileHandle);
        rec({
          type: 'export',
          params: { scope: p.scope, sheets: sheets.map(sheet => sheet.table.name), fileName: filename, format: 'xlsx' },
          dataset: 'workbook',
          affected: totalRows,
        });
        return notify('success', `Se exportaron ${sheets.length} hojas y ${totalRows.toLocaleString()} registros en "${filename}".`);
      }

      let directory = null;
      if (window.showDirectoryPicker) {
        try {
          directory = await window.showDirectoryPicker({ mode: 'readwrite' });
        } catch (error) {
          if (error.name === 'AbortError') return;
          if (error.name !== 'NotAllowedError') throw error;
          notify('info', 'No se pudo elegir una carpeta; el navegador usará descargas múltiples.');
        }
      }
      if (!directory) notify('info', 'Se descargará un archivo por hoja; permite las descargas múltiples si el navegador lo solicita.');
      const extension = p.format === 'xlsx' ? 'xlsx' : 'csv';
      const usedNames = new Set();
      for (const [index, sheet] of sheets.entries()) {
        const stem = safeFileBase(`${baseName}_${sheet.table.name}`) || `hoja_${index + 1}`;
        let uniqueStem = stem, suffix = 2;
        while (usedNames.has(uniqueStem.toLocaleLowerCase())) uniqueStem = `${stem}_${suffix++}`;
        usedNames.add(uniqueStem.toLocaleLowerCase());
        let filename = `${uniqueStem}.${extension}`;
        let fileHandle = null;
        if (directory) {
          filename = await availableFileName(directory, filename);
          fileHandle = await directory.getFileHandle(filename, { create: true });
        }
        const blob = p.format === 'xlsx'
          ? await toXlsx(sheet.columns, sheet.rows, { header: p.header, sheetName: sheet.table.name })
          : await toCsvBlob(sheet.columns, sheet.rows, p);
        await saveFile(blob, filename, fileHandle);
        savedCount++;
        rec({
          type: 'export',
          params: { scope: p.scope, table: sheet.table.name, fileName: filename, format: p.format, delimiter: p.delimiter },
          dataset: sheet.table.id,
          affected: sheet.rows.length,
        });
      }
      return notify('success', `Se exportaron ${savedCount} archivos, uno por hoja, con ${totalRows.toLocaleString()} registros en total.`);
    } catch (error) {
      return notify('error', `No se pudo completar la exportación (${error.message || error}).${savedCount ? ' Algunos archivos ya pueden haberse guardado.' : ''}`);
    }
  }
  if (!p.columns.length) return notify('warning', 'Selecciona al menos una columna para exportar.');
  if (!p.fileName) return notify('warning', 'Escribe un nombre para el archivo.');
  const t = exportTables.find(x => x.id === p.source);
  const ext = p.format === 'xlsx' ? 'xlsx' : 'csv';
  const safeName = safeFileBase(p.fileName);
  if (!safeName) return notify('warning', 'Escribe un nombre válido para el archivo.');
  const filename = `${safeName}.${ext}`;
  let fileHandle = null;
  if (window.showSaveFilePicker) {
    const excel = p.format === 'xlsx';
    try {
      fileHandle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: excel ? 'Libro de Excel' : 'Archivo CSV', accept: {
          [excel ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv']: [`.${ext}`],
        } }],
      });
    } catch (e) {
      if (e.name === 'AbortError') return;
      if (e.name !== 'NotAllowedError') return notify('error', `No se pudo elegir la ubicación: ${e.message || e}`);
      notify('info', 'El navegador usará su descarga habitual y la ubicación configurada.');
    }
  } else notify('info', 'El navegador guardará el archivo con su descarga habitual y su configuración de ubicación.');
  try {
    const blob = p.format === 'xlsx'
      ? await toXlsx(p.columns, t.rows, { header: p.header, sheetName: t.name })
      : await toCsvBlob(p.columns, t.rows, p);
    await saveFile(blob, filename, fileHandle);
  } catch (e) { return notify('error', `No se pudo generar o guardar el archivo: ${e.message || e}`); }
  rec({ type: 'export', params: { table: t.name, fileName: filename, format: p.format, delimiter: p.delimiter }, dataset: t.id ?? 'original', affected: t.rows.length });
  notify('success', `Exportados ${t.rows.length.toLocaleString()} registros y ${p.columns.length} columna(s) de "${t.name}".`);
};
$('undo-btn').onclick = () => {
  const e = operationManager.undoLast(dataStore.getCurrentBaseId());
  if (e) notify('success', `Se deshizo "${OP_NAMES[e.type] || e.type}".`);
};
$('restore-btn').onclick = async () => {
  const t = dataStore.getActive(), original = dataStore.getTableOriginal(t.id);
  const cur = t.rows.length, orig = original.rows.length;
  const ok = await openModal({ title: 'Restaurar datos originales', description: `"${t.name}": ${cur.toLocaleString()} → ${orig.toLocaleString()} registros.`,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Restaurar', value: true, primary: true }],
    body: el('div') });
  if (!ok) return;
  const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase();
  dataStore.restoreOriginal(t.id);
  rec({ type: 'restore', params: {}, dataset: t.id, affected: orig, destructive: true, undoable: true,
    undo: () => dataStore.restoreBase(snapshot, baseId) });
  notify('success', `"${t.name}" se restauró a su estado original.`);
};
const OP_NAMES = { import: 'Importación', filter: 'Filtro', 'duplicates-table': 'Tabla de duplicados', 'delete-duplicates': 'Eliminación de duplicados', 'delete-duplicate-groups': 'Eliminación completa de duplicados', 'delete-rows': 'Eliminación manual de registros', export: 'Exportación', restore: 'Restauración', merge: 'Combinación de archivos', 'delete-columns': 'Eliminación de columnas', 'columns-view': 'Vista de columnas' };
OP_NAMES.shuffle = 'Aleatorización de registros';
OP_NAMES['filter-exclude-values'] = 'Filtro por valores excluidos';
OP_NAMES['remove-phone-prefix'] = 'Limpieza de prefijo celular';
OP_NAMES['concatenate-columns'] = 'Concatenación de columnas';
OP_NAMES['edit-cell'] = 'Edición de celda';
OP_NAMES['edit-column'] = 'Renombrar columna';
function renderHistory() {
  $('undo-btn').disabled = !operationManager.canUndo(dataStore.getCurrentBaseId());
}
operationManager.subscribe(renderHistory);
$('history-btn').onclick = async () => {
  const ops = operationManager.list();
  const body = el('ol', 'history-entries');
  if (!ops.length) body.append(el('li', null, 'Aún no hay operaciones en esta sesión.'));
  else body.append(...ops.map(o => el('li', null,
    `${o.at.toLocaleTimeString()} · ${o.base ? o.base + ' · ' : ''}${OP_NAMES[o.type] || o.type} · ${o.affected.toLocaleString()} ${o.type === 'delete-columns' || o.type === 'columns-view' || o.type === 'concatenate-columns' ? 'columna(s)' : 'registros'}${o.destructive ? ' · destructiva' : ''}${o.undone ? ' · deshecha' : ''}`)));
  await openModal({ title: 'Historial de operaciones', body,
    actions: [{ label: 'Cerrar', value: false }] });
};

// ---- Columnas: las no marcadas se eliminan de la tabla seleccionada ----
$('cols-btn').onclick = async () => {
  const t = dataStore.getActive(), p = await columnsDialog(t);
  if (!p) return;
  if (p.remove.length === t.columns.length) return notify('warning', 'Marca al menos una columna para conservarla.');
  if (!p.remove.length) return notify('info', 'No seleccionaste columnas para eliminar.');
  const names = p.remove.map(c => c.name).join(', ');
  const ok = await openModal({ title: 'Eliminar columnas', description: `Se eliminarán ${p.remove.length} columna(s) de "${t.name}".`,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Eliminar', value: true, primary: true }],
    body: el('p', null, names) });
  if (!ok) return notify('info', 'Eliminación cancelada. No se modificó ningún dato.');
  const baseId = dataStore.getCurrentBaseId(), baseName = dataStore.getMeta()?.fileName;
  const snapshot = dataStore.snapshotBase(baseId);
  if (t.rows.length >= LARGE_DATASET_THRESHOLD) notify('info', `Quitando columnas de ${t.rows.length.toLocaleString()} registros…`);
  try {
    await dataStore.deleteColumnsAsync(new Set(p.remove.map(c => c.index)), t.id);
  } catch (error) {
    return notify('error', `No se pudieron eliminar las columnas: ${error.message || error}`);
  }
  rec({ baseId, base: baseName, type: 'delete-columns', params: { columns: names }, dataset: t.id, affected: p.remove.length, destructive: true, undoable: true,
    undo: () => dataStore.restoreBase(snapshot, baseId) });
  notify('success', `${p.remove.length} columna(s) eliminada(s). Quedan ${t.columns.length - p.remove.length}.`);
};
$('concat-columns-btn').onclick = async () => {
  const t = dataStore.getActive(), p = await concatenateColumnsDialog(t);
  if (!p) return;
  if (p.columns.length < 2) return notify('warning', 'Selecciona al menos dos columnas para unirlas.');
  if (p.hasHeader && t.hasHeader === false && !t.rows.length) {
    return notify('warning', 'No hay una fila de datos para usar como encabezados.');
  }
  const selectedColumns = p.columns.map((index, position) => ({ index, name: p.columnNames[position] }));
  const removedNames = selectedColumns.slice(1).map(column => column.name).join(', ');
  const ok = await openModal({ title: 'Concatenar columnas', description: `${selectedColumns.length} columnas se unirán en "${selectedColumns[0].name}".`,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Concatenar', value: true, primary: true }],
    body: el('p', null, `Se eliminarán: ${removedNames}.`) });
  if (!ok) return notify('info', 'Concatenación cancelada. No se modificó ningún dato.');
  const baseId = dataStore.getCurrentBaseId(), snapshot = snapshotCurrentBase();
  dataStore.setHeaderMode(t.id, p.hasHeader);
  dataStore.concatenateColumns(p.columns, p.separator);
  rec({ type: 'concatenate-columns', params: { columns: selectedColumns.map(column => column.name), separator: p.separator, hasHeader: p.hasHeader }, dataset: t.id, affected: p.columns.length, destructive: true, undoable: true,
    undo: () => dataStore.restoreBase(snapshot, baseId) });
  notify('success', `Se concatenaron ${p.columns.length} columnas en "${selectedColumns[0].name}".`);
};
