import { openModal } from './modalManager.js';
import { dialogOrder, visibleColumns } from '../services/columnService.js';
import { distinctValuesAsync } from '../services/filterService.js';
import { createColumns, uniqueHeaders } from '../core/dataModel.js';
import { yieldToMain } from '../services/taskScheduler.js';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const sel = pairs => { const s = el('select'); pairs.forEach(([v, t]) => s.append(new Option(t, v))); return s; };
const check = (label, on) => { const l = el('label'); const c = el('input'); c.type = 'checkbox'; c.checked = on; l.append(c, ' ' + label); return [l, c]; };
const matchListHeight = (container, source) => {
  const update = () => {
    if (window.matchMedia('(max-width: 520px)').matches) return;
    container.style.setProperty('--bulk-height', `${source.getBoundingClientRect().height}px`);
  };
  const observer = new ResizeObserver(update); observer.observe(source); return observer;
};
const ACTIONS = [{ label: 'Cancelar', value: false }, { label: 'Continuar', value: true, primary: true }];
const OPS = [['eq', 'es igual a'], ['neq', 'es distinto de'], ['contains', 'contiene'], ['starts', 'empieza con'], ['ends', 'termina con'],
  ['empty', 'está vacío'], ['notempty', 'no está vacío'], ['gt', 'mayor que (número)'], ['lt', 'menor que (número)'],
  ['between', 'entre (números)'], ['in', 'es uno de (separados por |)']];

export async function valueFilterDialog(table) {
  const body = el('div'), colSel = sel(table.columns.map(c => [c.index, c.name]));
  const list = el('div', 'col-checks'), info = el('p', 'hint'), selected = new Set(), LIMIT = 300;
  const bulkInput = el('textarea'); bulkInput.rows = 3; bulkInput.placeholder = 'Escribe para buscar o pega valores por línea';
  bulkInput.setAttribute('aria-label', 'Valores para buscar en la columna');
  const bulkLabel = el('label', 'bulk-match-label', 'Buscar varios valores'); bulkLabel.append(bulkInput);
  const bulkStatus = el('p', 'hint bulk-match-status');
  const bulkButton = el('button', 'btn btn-sm', 'Marcar coincidencias'); bulkButton.type = 'button';
  const suggestionButton = el('button', 'btn btn-sm', 'Calificaciones'); suggestionButton.type = 'button';
  suggestionButton.setAttribute('aria-label', 'Usar sugerencia Calificaciones');
  const suggestions = el('div', 'bulk-suggestions'); suggestions.append(el('span', null, 'Sugerencias:'), suggestionButton);
  const bulkInputGroup = el('div', 'bulk-match-input'); bulkInputGroup.append(bulkLabel, bulkButton);
  const bulk = el('div', 'bulk-match'); bulk.append(suggestions, bulkInputGroup, bulkStatus);
  const selectionLayout = el('div', 'filter-selection-layout'), valuesPanel = el('div', 'selection-list-panel');
  let values = [], shown = [], loadToken = 0, pendingLoad = Promise.resolve(), loadError = null;
  const label = v => (v === '' ? '(vacío)' : v);
  const status = () => { info.textContent = `${values.length.toLocaleString()} valores distintos · ${selected.size.toLocaleString()} seleccionados` + (shown.length > LIMIT ? ` · se muestran ${LIMIT} de ${shown.length.toLocaleString()}; afina la búsqueda` : ''); };
  function draw() {
    const terms = bulkInput.value.split(/[\r\n\t]+/).map(value => value.trim().toLocaleLowerCase()).filter(Boolean);
    shown = values.filter(([v]) => !terms.length || terms.some(term => label(v).toLocaleLowerCase().includes(term)));
    list.replaceChildren(...shown.slice(0, LIMIT).map(([v, n]) => {
      const [l, c] = check(`${label(v)} (${n.toLocaleString()})`, selected.has(v));
      c.onchange = () => { c.checked ? selected.add(v) : selected.delete(v); status(); };
      return l;
    }));
    status();
  }
  async function load() {
    const token = ++loadToken;
    loadError = null;
    selected.clear();
    bulkInput.value = '';
    bulkStatus.textContent = '';
    info.textContent = 'Calculando valores únicos…';
    try {
      const result = await distinctValuesAsync(table, +colSel.value);
      if (token !== loadToken) return;
      values = result;
      draw();
    } catch (error) {
      if (token !== loadToken) return;
      loadError = error;
      info.textContent = `No se pudieron analizar los valores: ${error.message || error}`;
      list.replaceChildren();
    }
  }
  const all = el('button', 'btn btn-sm', 'Marcar valores para eliminar'), none = el('button', 'btn btn-sm', 'Quitar selección');
  all.type = none.type = 'button';
  all.onclick = () => { shown.forEach(([v]) => selected.add(v)); draw(); };
  none.onclick = () => { selected.clear(); draw(); };
  const selectionActions = el('div', 'filter-selection-actions'); selectionActions.append(all, none);
  const markBulkMatches = () => {
    const terms = new Set(bulkInput.value.split(/[\r\n\t]+/).map(value => value.trim().toLocaleLowerCase()).filter(Boolean));
    if (!terms.size) { bulkStatus.textContent = 'Pega al menos un valor para buscar.'; return; }
    const matches = values.filter(([value]) => terms.has(String(value).trim().toLocaleLowerCase()));
    matches.forEach(([value]) => selected.add(value));
    bulkStatus.textContent = `${matches.length.toLocaleString()} coincidencias marcadas; ${Math.max(0, terms.size - matches.length).toLocaleString()} valores no encontrados.`;
    draw();
  };
  bulkButton.onclick = markBulkMatches;
  suggestionButton.onclick = () => {
    bulkInput.value = ['094', '095', '112', '114', '117', '118', '150', '151', '154', '159', '161', '162', '197', '237', '238', '239'].join('\n');
    draw();
    markBulkMatches();
  };
  colSel.onchange = () => { pendingLoad = load(); }; bulkInput.oninput = draw;
  const top = el('div', 'filter-controls'); const l = el('label'); l.append('Columna a filtrar ', colSel); top.append(l);
  valuesPanel.append(list); selectionLayout.append(bulk, valuesPanel);
  body.append(top, info, selectionLayout, selectionActions);
  const listHeightObserver = matchListHeight(selectionLayout, bulk);
  const modalResult = openModal({ title: 'Filtrar base', description: 'Los registros coincidentes se eliminarán de la hoja activa. El estado original queda disponible en Restaurar.',
    body,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Aplicar filtro', value: true, primary: true }] });
  pendingLoad = load();
  const ok = await modalResult;
  await pendingLoad;
  listHeightObserver.disconnect();
  if (loadError) throw loadError;
  return ok ? { col: +colSel.value, values: new Set(selected) } : null;
}

export async function phonePrefixDialog(table) {
  const body = el('div'), columns = table.columns.map(c => [c.index, c.name]), picker = el('div', 'column-picker-list');
  const columnSearch = el('input'); columnSearch.type = 'search'; columnSearch.className = 'selection-search';
  columnSearch.placeholder = 'Buscar columna...'; columnSearch.setAttribute('aria-label', 'Buscar columna celular');
  picker.setAttribute('role', 'listbox'); picker.setAttribute('aria-label', 'Columnas celulares');
  let selectedColumn = columns[0]?.[0] ?? 0;
  const info = el('p', 'hint');
  const preview = el('div', 'hint');
  let updateToken = 0, changes = { indexes: [], values: [] }, pendingUpdate = Promise.resolve();
  const update = async () => {
    const token = ++updateToken;
    const idx = +selectedColumn;
    const nextChanges = { indexes: [], values: [] };
    let example = null, deadline = performance.now() + 40;
    info.textContent = 'Analizando registros…';
    for (let index = 0; index < table.rows.length; index++) {
      const row = table.rows[index];
      const value = row.v[idx];
      const cleaned = stripFirstTwoDigits(value);
      if (cleaned !== value) {
        nextChanges.indexes.push(index);
        nextChanges.values.push(cleaned);
        if (example === null) example = value;
      }
      if ((index & 63) === 0 && performance.now() >= deadline) {
        await yieldToMain();
        if (token !== updateToken) return;
        deadline = performance.now() + 40;
      }
    }
    if (token !== updateToken) return;
    changes = nextChanges;
    info.textContent = `${changes.indexes.length.toLocaleString()} de ${table.rows.length.toLocaleString()} registros tienen más de 10 dígitos y perderán sus primeros 2.`;
    preview.textContent = example == null ? 'No hay valores que cumplan esta regla.' : `Ejemplo: ${example} → ${stripFirstTwoDigits(example)}`;
  };
  const drawColumns = () => {
    const query = columnSearch.value.trim().toLocaleLowerCase();
    const matches = columns.filter(([, name]) => name.toLocaleLowerCase().includes(query));
    picker.replaceChildren(...matches.map(([index, name]) => {
      const option = el('button', `column-picker-option${index === selectedColumn ? ' is-selected' : ''}`, name);
      option.type = 'button'; option.setAttribute('role', 'option'); option.setAttribute('aria-selected', String(index === selectedColumn));
      option.onclick = () => { selectedColumn = index; drawColumns(); pendingUpdate = update(); };
      return option;
    }));
  };
  columnSearch.oninput = drawColumns;
  const searchLabel = el('label', 'column-picker-search-label', 'Buscar columna celular'); searchLabel.append(columnSearch);
  body.append(searchLabel, picker, info, preview);
  drawColumns();
  const modalResult = openModal({ title: 'Quitar prefijo', description: 'Se quitarán dos dígitos iniciales de valores con más de 10 dígitos.',
    body,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Aplicar regla', value: true, primary: true }] });
  pendingUpdate = update();
  const ok = await modalResult;
  await pendingUpdate;
  return ok ? { col: +selectedColumn, changes } : null;
}

export function stripFirstTwoDigits(value) {
  const text = String(value ?? '');
  let digits = 0, end = 0;
  for (let index = 0; index < text.length; index++) {
    if (text[index] >= '0' && text[index] <= '9') {
      digits++;
      if (digits === 2) end = index + 1;
      if (digits > 10) return text.slice(end).replace(/^[^\d]*/, '');
    }
  }
  return value;
}

export async function duplicateDialog(columns) {
  const body = el('div'), grid = el('div', 'col-checks duplicate-column-list'), search = el('input');
  body.classList.add('modal-compact');
  search.type = 'search'; search.className = 'selection-search'; search.placeholder = 'Buscar columna...'; search.setAttribute('aria-label', 'Buscar columna');
  const boxes = columns.map(c => { const [l, i] = check(c.name, false); grid.append(l); return { label: l, input: i, name: c.name }; });
  search.oninput = () => boxes.forEach(b => { b.label.hidden = !b.name.toLocaleLowerCase().includes(search.value.toLocaleLowerCase()); });
  const [l1, ci] = check('Ignorar mayúsculas y minúsculas', false);
  const [l2, ie] = check('Ignorar registros cuyas columnas comparadas están todas vacías', true);
  const options = el('div', 'duplicate-options'); options.append(l1, l2);
  body.append(search, grid, options);
  if (!(await openModal({ title: 'Buscar duplicados', description: 'Sin columnas seleccionadas, se comparará la fila completa.',
    body, actions: ACTIONS }))) return null;
  return { cols: columns.filter((_, i) => boxes[i].input.checked).map(c => c.index), ignoreCase: ci.checked, ignoreEmpty: ie.checked };
}

export async function exportDialog(tables, activeId, sourceFileName = 'datos') {
  const hasMultipleSheets = tables.length > 1;
  const body = el('div', 'modal-form');
  const src = sel(tables.map(t => [t.id, `${t.name} · ${t.rows.length.toLocaleString()} registros`]));
  src.value = activeId;
  const scope = sel([
    ['workbook', 'Todas en un libro Excel'],
    ['separate', 'Un archivo por tabla'],
    ['single', 'Exportar una sola tabla'],
  ]);
  const dl = sel([[',', 'Coma ( , )'], [';', 'Punto y coma ( ; )'], ['\t', 'Tabulador'], ['|', 'Barra vertical ( | )']]);
  const format = sel([['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV (.csv)']]);
  const fileName = el('input'); fileName.type = 'text'; fileName.autocomplete = 'off'; fileName.setAttribute('aria-label', 'Nombre del archivo');
  const extension = el('span', 'file-extension', '.csv');
  const fileNameCaption = document.createTextNode('Nombre del archivo ');
  const fileNameLabel = el('label', 'export-file-name'); fileNameLabel.append(fileNameCaption, fileName, extension);
  const [l1, hd] = check('Incluir fila de encabezados', true), [l2, bom] = check('Compatibilidad con Excel (UTF-8 con BOM)', true);
  const exportSettings = el('div', 'export-settings'), exportChecks = el('div', 'export-check-options'); exportChecks.append(l1, l2);
  const scopeLabel = el('label'); scopeLabel.append('Exportar tablas ', scope);
  const a = el('label'), b = el('label'), f = el('label');
  a.append('Tabla a exportar ', src); b.append('Delimitador ', dl); f.append('Formato ', format);
  const workbookFormatHint = el('p', 'hint', 'El libro con todas las hojas se guardará como Excel (.xlsx).');
  exportSettings.append(scopeLabel, a, f, workbookFormatHint, fileNameLabel, b, exportChecks);
  const grid = el('div', 'col-checks'), tools = el('div', 'export-tools'), columnSearch = el('input');
  columnSearch.type = 'search'; columnSearch.placeholder = 'Buscar columna…'; columnSearch.setAttribute('aria-label', 'Buscar columna');
  const namesInput = el('textarea'); namesInput.rows = 3; namesInput.placeholder = 'Pega varios nombres, uno por línea o celda';
  namesInput.setAttribute('aria-label', 'Nombres de columnas que quieres exportar');
  const namesLabel = el('label', 'bulk-match-label', 'Seleccionar columnas por nombre'); namesLabel.append(namesInput);
  const matchStatus = el('p', 'hint bulk-match-status');
  const matchButton = el('button', 'btn btn-sm', 'Seleccionar coincidencias'); matchButton.type = 'button';
  const suggestionButton = el('button', 'btn btn-sm', 'Columnas de contacto'); suggestionButton.type = 'button';
  const suggestions = el('div', 'bulk-suggestions'); suggestions.append(el('span', null, 'Sugerencias:'), suggestionButton);
  const bulkInputGroup = el('div', 'bulk-match-input'); bulkInputGroup.append(namesLabel, matchButton);
  const bulk = el('div', 'bulk-match'); bulk.append(suggestions, bulkInputGroup, matchStatus);
  const selectionLayout = el('div', 'filter-selection-layout'), selectionPanel = el('div', 'selection-list-panel');
  selectionPanel.append(grid); selectionLayout.append(bulk, selectionPanel);
  let cols = [], selected = new Set();
  const shown = () => cols.filter(c => c.name.toLowerCase().includes(columnSearch.value.toLowerCase()));
  const slug = value => String(value ?? '').replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '_');
  let selectedFormat = format.value;
  const updateFileName = () => {
    if (hasMultipleSheets && scope.value !== 'single') {
      fileName.value = slug(sourceFileName);
      return;
    }
    const t = tables.find(x => x.id === src.value);
    fileName.value = `${slug(sourceFileName)}_${slug(t?.name || 'datos')}`;
  };
  const draw = () => {
    const t = tables.find(x => x.id === src.value);
    cols = dialogOrder(t); const vis = new Set(visibleColumns(t).map(c => c.index));
    selected = new Set(vis);
    columnSearch.value = '';
    namesInput.value = ''; matchStatus.textContent = '';
    updateFileName();
    renderColumns();
  };
  const renderColumns = () => {
    grid.replaceChildren();
    grid.append(...shown().map(c => {
      const [l, i] = check(c.name, selected.has(c.index));
      i.onchange = () => i.checked ? selected.add(c.index) : selected.delete(c.index);
      return l;
    }));
  };
  const setAll = on => () => { shown().forEach(c => on ? selected.add(c.index) : selected.delete(c.index)); renderColumns(); };
  const all = el('button', 'btn btn-sm', 'Marcar todas'), none = el('button', 'btn btn-sm', 'Quitar todas');
  matchButton.onclick = () => {
    const terms = new Set(namesInput.value.split(/[\r\n\t]+/).map(name => name.trim().toLocaleLowerCase()).filter(Boolean));
    if (!terms.size) { matchStatus.textContent = 'Pega al menos un nombre de columna.'; return; }
    const matches = cols.filter(c => terms.has(c.name.trim().toLocaleLowerCase()));
    if (!matches.length) { matchStatus.textContent = `No se encontraron coincidencias entre las columnas indicadas.`; return; }
    selected.clear(); matches.forEach(c => selected.add(c.index));
    columnSearch.value = '';
    matchStatus.textContent = `${matches.length} columnas seleccionadas; ${Math.max(0, terms.size - matches.length)} nombres no encontrados. La lista reemplaza la selección anterior.`;
    renderColumns();
  };
  suggestionButton.onclick = () => {
    namesInput.value = ['phone_number', 'address1', 'address2', 'address3', 'province', 'nombre', 'celular', 'Telefono'].join('\n');
    matchButton.click();
  };
  all.type = none.type = 'button'; all.onclick = setAll(true); none.onclick = setAll(false); src.onchange = draw; columnSearch.oninput = renderColumns; draw();
  tools.append(el('strong', null, 'Columnas a exportar:'), columnSearch, all, none);
  const updateFormat = () => {
    const batch = hasMultipleSheets && scope.value !== 'single';
    const workbook = batch && scope.value === 'workbook';
    scopeLabel.hidden = !batch;
    a.hidden = batch;
    tools.hidden = batch;
    selectionLayout.hidden = batch;
    f.hidden = workbook;
    workbookFormatHint.hidden = !workbook;
    b.hidden = workbook || selectedFormat === 'xlsx';
    l2.hidden = workbook || selectedFormat === 'xlsx';
    fileNameCaption.textContent = batch ? 'Nombre base de los archivos ' : 'Nombre del archivo ';
    fileName.setAttribute('aria-label', batch ? 'Nombre base de los archivos' : 'Nombre del archivo');
    extension.textContent = workbook || selectedFormat === 'xlsx' ? '.xlsx' : '.csv';
  };
  scope.onchange = () => { updateFileName(); updateFormat(); };
  format.onchange = () => { selectedFormat = format.value; updateFormat(); };
  updateFileName(); updateFormat();
  body.append(exportSettings, tools, selectionLayout);
  const listHeightObserver = matchListHeight(selectionLayout, bulk);
  const ok = await openModal({ title: hasMultipleSheets ? 'Exportar tablas' : 'Exportar archivo', description: 'Elige formato, nombre y columnas.',
    body, actions: [{ label: 'Cancelar', value: false }, { label: 'Exportar', value: true, primary: true }] });
  listHeightObserver.disconnect();
  if (!ok) return null;
  return {
    source: src.value, scope: hasMultipleSheets ? scope.value : 'single',
    format: hasMultipleSheets && scope.value === 'workbook' ? 'xlsx' : selectedFormat,
    fileName: fileName.value.trim(), delimiter: dl.value, header: hd.checked, bom: bom.checked,
    columns: cols.filter(c => selected.has(c.index)),
  };
}

/** Una casilla por columna: las marcadas se conservan y las demás se eliminarán. */
export async function columnsDialog(table) {
  const body = el('div'), list = el('div', 'col-checks'), info = el('p', 'hint'), top = el('div', 'selection-tools');
  const selectionLayout = el('div', 'filter-selection-layout'), selectionPanel = el('div', 'selection-list-panel');
  const search = el('input'); search.type = 'search'; search.placeholder = 'Buscar columna...'; search.setAttribute('aria-label', 'Buscar columna');
  const keep = new Set(table.columns.map(c => c.index));
  const namesInput = el('textarea'); namesInput.rows = 3; namesInput.placeholder = 'Pega varios nombres, uno por línea o celda';
  namesInput.setAttribute('aria-label', 'Nombres de columnas que quieres conservar');
  const namesLabel = el('label', 'bulk-match-label', 'Marcar columnas por nombre'); namesLabel.append(namesInput);
  const matchStatus = el('p', 'hint bulk-match-status');
  const matchButton = el('button', 'btn btn-sm', 'Seleccionar coincidencias'); matchButton.type = 'button';
  const suggestionButton = el('button', 'btn btn-sm', 'Columnas de contacto'); suggestionButton.type = 'button';
  const suggestions = el('div', 'bulk-suggestions'); suggestions.append(el('span', null, 'Sugerencias:'), suggestionButton);
  const bulkInputGroup = el('div', 'bulk-match-input'); bulkInputGroup.append(namesLabel, matchButton);
  const bulk = el('div', 'bulk-match'); bulk.append(suggestions, bulkInputGroup, matchStatus);
  const shown = () => table.columns.filter(c => c.name.toLowerCase().includes(search.value.toLowerCase()));
  const status = () => { info.textContent = `${keep.size} de ${table.columns.length} columnas seleccionadas para conservar · ${table.columns.length - keep.size} se eliminarán.`; };
  function draw() {
    list.replaceChildren(...shown().map(c => {
      const [l, cb] = check(c.name, keep.has(c.index));
      cb.onchange = () => { cb.checked ? keep.add(c.index) : keep.delete(c.index); status(); };
      return l;
    }));
    status();
  }
  const btn = (text, on) => { const b = el('button', 'btn btn-sm', text); b.type = 'button'; b.onclick = () => { shown().forEach(c => (on ? keep.add(c.index) : keep.delete(c.index))); draw(); }; return b; };
  matchButton.onclick = () => {
    const terms = new Set(namesInput.value.split(/[\r\n\t]+/).map(name => name.trim().toLocaleLowerCase()).filter(Boolean));
    if (!terms.size) { matchStatus.textContent = 'Pega al menos un nombre de columna.'; return; }
    const matches = table.columns.filter(c => terms.has(c.name.trim().toLocaleLowerCase()));
    if (!matches.length) { matchStatus.textContent = `No se encontraron coincidencias entre las columnas indicadas.`; return; }
    keep.clear();
    matches.forEach(c => keep.add(c.index));
    search.value = '';
    matchStatus.textContent = `${matches.length} columnas seleccionadas; ${Math.max(0, terms.size - matches.length)} nombres no encontrados. La lista reemplaza la selección anterior.`;
    draw();
  };
  suggestionButton.onclick = () => {
    namesInput.value = ['phone_number', 'address1', 'address2', 'address3', 'province', 'nombre', 'celular', 'Telefono'].join('\n');
    matchButton.click();
  };
  search.oninput = draw;
  const selectionActions = el('div', 'filter-selection-actions');
  selectionActions.append(btn('Marcar las mostradas para conservar', true), btn('Desmarcar las mostradas', false));
  top.append(search);
  selectionPanel.append(list); selectionLayout.append(bulk, selectionPanel);
  body.append(top, info, selectionLayout, selectionActions); draw();
  const listHeightObserver = matchListHeight(selectionLayout, bulk);
  const ok = await openModal({ title: 'Elegir columnas', description: 'Marca las columnas que quieres conservar.',
    body, actions: [{ label: 'Cancelar', value: false }, { label: 'Continuar', value: true, primary: true }] });
  listHeightObserver.disconnect();
  if (!ok) return null;
  return { remove: table.columns.filter(c => !keep.has(c.index)) };
}

export async function concatenateColumnsDialog(table) {
  const body = el('div'), list = el('div', 'col-checks duplicate-column-list');
  const orderList = el('ol', 'concat-order-list');
  const orderStatus = el('p', 'sr-only');
  orderStatus.setAttribute('role', 'status');
  const hasHeader = table.hasHeader !== false;
  let headerMode = hasHeader;
  const headerOptions = el('fieldset', 'concat-header-options');
  const headerLegend = el('legend', null, '¿La primera fila contiene títulos?');
  const headerInfo = el('p', 'hint');
  const hasHeaderInput = el('input'), noHeaderInput = el('input');
  const headerId = `concat-has-header-${table.id}`;
  headerInfo.id = `${headerId}-help`;
  hasHeaderInput.type = noHeaderInput.type = 'radio';
  hasHeaderInput.name = noHeaderInput.name = headerId;
  hasHeaderInput.id = `${headerId}-yes`; noHeaderInput.id = `${headerId}-no`;
  hasHeaderInput.setAttribute('aria-describedby', headerInfo.id);
  noHeaderInput.setAttribute('aria-describedby', headerInfo.id);
  hasHeaderInput.value = 'yes'; noHeaderInput.value = 'no';
  hasHeaderInput.checked = hasHeader; noHeaderInput.checked = !hasHeader;
  hasHeaderInput.disabled = !hasHeader && table.rows.length === 0;
  const hasHeaderLabel = el('label'), noHeaderLabel = el('label');
  hasHeaderLabel.htmlFor = hasHeaderInput.id;
  noHeaderLabel.htmlFor = noHeaderInput.id;
  hasHeaderLabel.textContent = 'Sí, tiene títulos';
  noHeaderLabel.textContent = 'No, la primera fila son datos';
  headerOptions.append(headerLegend, hasHeaderInput, hasHeaderLabel, noHeaderInput, noHeaderLabel);
  const separator = el('input');
  separator.type = 'text'; separator.value = ' '; separator.setAttribute('aria-label', 'Separador entre valores');
  const separatorLabel = el('label', 'column-picker-search-label', 'Separador entre valores'); separatorLabel.append(separator);
  const separatorInfo = el('p', 'hint');
  const updateSeparatorInfo = () => {
    separatorInfo.textContent = `Separador actual: ${separator.value === '' ? 'ninguno' : separator.value === ' ' ? 'un espacio' : JSON.stringify(separator.value)}.`;
  };
  separator.oninput = updateSeparatorInfo;
  const info = el('p', 'hint');
  const selected = [];
  let customOrder = false;
  const orderItems = new Map();
  let displayColumns = table.columns;
  let columnsByIndex = new Map(displayColumns.map(column => [column.index, column]));
  const columnsForHeaderMode = () => {
    if (headerMode === hasHeader) return table.columns;
    if (!headerMode) return createColumns(table.columns.map((_, index) => `Columna ${index + 1}`));
    if (!table.rows.length) return table.columns;
    return createColumns(uniqueHeaders(table.rows[0].v).names);
  };
  const renderColumns = () => {
    list.replaceChildren(...displayColumns.map(column => {
      const [label, input] = check(column.name, selected.includes(column.index));
      input.onchange = () => {
        if (input.checked) {
          selected.push(column.index);
          if (!customOrder) selected.sort((a, b) => a - b);
        } else {
          selected.splice(selected.indexOf(column.index), 1);
        }
        updateInfo();
        renderOrder();
      };
      return label;
    }));
  };
  const renderOrder = (announce = false, focusTarget = null) => {
    const nodes = selected.map((index, position) => {
      let item = orderItems.get(index);
      if (!item) {
        const row = el('li', 'concat-order-item'), number = el('span', 'concat-order-number');
        const name = el('span', 'concat-order-name');
        const controls = el('div', 'concat-order-controls');
        const up = el('button', 'btn btn-sm', '↑'), down = el('button', 'btn btn-sm', '↓');
        up.type = down.type = 'button';
        up.onclick = () => moveSelected(index, -1);
        down.onclick = () => moveSelected(index, 1);
        controls.append(up, down);
        row.append(number, name, controls);
        item = { row, number, name, up, down };
        orderItems.set(index, item);
      }
      const columnName = columnsByIndex.get(index).name;
      item.name.textContent = columnName;
      item.up.setAttribute('aria-label', `Mover "${columnName}" hacia arriba`);
      item.down.setAttribute('aria-label', `Mover "${columnName}" hacia abajo`);
      item.number.textContent = `${position + 1}.`;
      item.up.disabled = position === 0;
      item.down.disabled = position === selected.length - 1;
      return item.row;
    });
    for (const [index, item] of orderItems) {
      if (!selected.includes(index)) {
        item.row.remove();
        orderItems.delete(index);
      }
    }
    const focused = document.activeElement;
    nodes.forEach(node => {
      if (node.parentElement !== orderList) {
        orderList.append(node);
      } else if (typeof orderList.moveBefore === 'function') {
        orderList.moveBefore(node, null);
      } else {
        orderList.append(node);
      }
    });
    if (focusTarget) focusTarget.focus();
    else if (focused && orderList.contains(focused) && !focused.disabled) focused.focus();
    if (announce) orderStatus.textContent = `Orden de concatenación: ${selected.map(index => columnsByIndex.get(index).name).join(', ')}.`;
  };
  const moveSelected = (index, direction) => {
    const position = selected.indexOf(index), targetPosition = position + direction;
    if (targetPosition < 0 || targetPosition >= selected.length) return;
    customOrder = true;
    selected.splice(position, 1);
    selected.splice(targetPosition, 0, index);
    updateInfo();
    const item = orderItems.get(index);
    renderOrder(true, direction < 0 && targetPosition === 0 ? item.down : direction > 0 && targetPosition === selected.length - 1 ? item.up : direction < 0 ? item.up : item.down);
  };
  const updateHeaderMode = () => {
    headerMode = hasHeaderInput.checked;
    displayColumns = columnsForHeaderMode();
    columnsByIndex = new Map(displayColumns.map(column => [column.index, column]));
    headerInfo.textContent = headerMode
      ? hasHeader ? 'La fila de títulos se conservará como encabezado.' : 'La primera fila se usará como encabezado y no se concatenará como registro.'
      : hasHeader ? 'La fila que se importó como título se incluirá como primer registro.' : 'La primera fila se conservará como registro.';
    renderColumns();
    updateInfo();
    renderOrder();
  };
  hasHeaderInput.onchange = updateHeaderMode;
  noHeaderInput.onchange = updateHeaderMode;
  const updateInfo = () => {
    const names = selected.map(index => columnsByIndex.get(index).name);
    info.textContent = names.length
      ? `${names.length} columnas seleccionadas. Se concatenarán en el orden indicado y se conservará "${names[0]}"; las demás se eliminarán.`
      : 'Selecciona al menos dos columnas para unirlas.';
  };
  const orderTitle = el('strong', null, 'Orden de concatenación (de izquierda a derecha)');
  updateSeparatorInfo();
  body.append(headerOptions, headerInfo, separatorLabel, separatorInfo, info, list, orderTitle, orderList, orderStatus);
  updateHeaderMode();
  updateInfo();
  const ok = await openModal({ title: 'Concatenar columnas', description: 'Selecciona dos o más columnas y define su orden.',
    body,
    actions: [{ label: 'Cancelar', value: false }, { label: 'Concatenar', value: true, primary: true }] });
  if (!ok) return null;
  return {
    columns: selected.slice(),
    columnNames: selected.map(index => columnsByIndex.get(index).name),
    hasHeader: headerMode,
    separator: separator.value,
  };
}
