import { mergeDatasets, compareHeaders } from '../services/mergeService.js';
import { createColumns } from '../core/dataModel.js';
import { buildTableEl } from './tableView.js';
import { openModal } from './modalManager.js';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** Pregunta qué bases u hojas unir y muestra si sus encabezados encajan. */
export async function mergeDialog(sources, getSource) {
  const opts = { ignoreCase: true, addSource: true, manualMappings: [] }, picks = new Map(sources.map(source => [source.id, true]));
  const cache = new Map(), file = id => cache.get(id) || cache.set(id, getSource(id)).get(id);
  const selected = () => sources.filter(source => picks.get(source.id)).map(source => ({ ...file(source.id), id: source.id }));
  const body = el('div'), list = el('div', 'cond-list'), baseSearch = el('input'), opt = el('div', 'form-row'), verdict = el('p', 'verdict'), fileSummary = el('div', 'merge-file-summary'), matrix = el('div', 'preview-box'), info = el('p', 'hint'), prev = el('div', 'preview-box'), mappingBox = el('div', 'mapping-box');
  verdict.setAttribute('role', 'status');
  baseSearch.type = 'search'; baseSearch.className = 'selection-search'; baseSearch.placeholder = 'Buscar base u hoja...'; baseSearch.setAttribute('aria-label', 'Buscar base u hoja para combinar');
  const chk = (label, checked, on) => { const l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = checked; c.onchange = () => { on(c.checked); render(); }; l.append(c, ' ' + label); return l; };
  const renderBaseChoices = () => {
    const query = baseSearch.value.toLocaleLowerCase();
    list.replaceChildren(...sources.filter(source => source.name.toLocaleLowerCase().includes(query)).map(source => chk(`${source.name} · ${source.rows.toLocaleString()} registros · ${source.columns} columnas`, picks.get(source.id), v => picks.set(source.id, v))));
  };
  baseSearch.oninput = renderBaseChoices; renderBaseChoices();
  opt.append(chk('Emparejar columnas ignorando mayúsculas y espacios en los extremos', true, v => { opts.ignoreCase = v; }),
    chk('Agregar columna "Archivo de origen"', true, v => { opts.addSource = v; }));
  function render() {
    const files = selected();
    if (files.length < 2) { verdict.textContent = '⚠ Selecciona al menos 2 bases u hojas para combinar.'; fileSummary.replaceChildren(); matrix.replaceChildren(); prev.replaceChildren(); mappingBox.replaceChildren(); info.textContent = ''; return; }
    const cmp = compareHeaders(files, opts), bad = cmp.presence.filter(p => !p.every(Boolean)).length;
    verdict.textContent = cmp.allMatch ? '✓ Todas las columnas están presentes en las bases seleccionadas.'
      : `⚠ ${bad} de ${cmp.names.length} columnas faltan en una o más bases. Las celdas faltantes quedarán vacías.`;
    fileSummary.replaceChildren(...files.map((f, fileIndex) => {
      const present = cmp.presence.filter(row => row[fileIndex]).length;
      const card = el('div', 'merge-file-card');
      const name = el('strong', null, f.name); name.title = f.name;
      card.append(name, el('span', null, `${present} de ${cmp.names.length} columnas disponibles`));
      return card;
    }));
    const head = [{ index: 0, name: 'Encabezado' }, ...files.map((_, i) => ({ index: i + 1, name: `Origen ${i + 1}` }))];
    const comparisonTable = buildTableEl(head, cmp.names.map((n, i) => [n, ...cmp.presence[i].map(p => (p ? '✓ Presente' : '— Falta'))]));
    files.forEach((f, i) => { comparisonTable.tHead.rows[0].cells[i + 2].title = f.name; });
    Array.from(comparisonTable.tBodies[0].rows).forEach((row, rowIndex) => cmp.presence[rowIndex].forEach((present, fileIndex) => {
      const cell = row.cells[fileIndex + 2];
      cell.classList.add(present ? 'merge-present' : 'merge-missing');
      cell.title = present ? 'La columna existe en este origen' : 'La columna falta en este origen; se completará con celdas vacías';
    }));
    matrix.replaceChildren(comparisonTable);
    const sample = mergeDatasets(files.map(f => ({ ...f, rows: f.rows.slice(0, 3) })), opts);
    info.textContent = `Resultado: ${files.reduce((n, f) => n + f.rows.length, 0).toLocaleString()} registros · ${sample.names.length} columnas. Vista previa:`;
    prev.replaceChildren(buildTableEl(createColumns(sample.names), sample.rows));
    renderMappings(files, cmp.names);
  }
  function renderMappings(files, targets) {
    mappingBox.replaceChildren();
    mappingBox.append(el('h3', null, 'Acomodar columnas que significan lo mismo'),
      el('p', 'hint', 'Ejemplo: selecciona NOMBRE en un origen y asígnala a NAME. La equivalencia se usa en la vista previa y al combinar.'));
    const rows = el('div', 'mapping-list');
    opts.manualMappings.forEach((mapping, index) => {
      const f = files.find(x => x.id === mapping.fileId);
      const c = f?.columns.find(x => x.index === mapping.columnIndex);
      if (!f || !c) return;
      const row = el('div', 'mapping-row');
      row.append(el('span', null, `${f.name}: ${c.name} → ${mapping.target}`));
      const remove = el('button', 'btn btn-sm', 'Quitar');
      remove.type = 'button'; remove.onclick = () => { opts.manualMappings.splice(index, 1); render(); };
      row.append(remove); rows.append(row);
    });
    const form = el('div', 'form-row');
    const fileSel = el('select'), colSel = el('select'), targetSel = el('select');
    const refreshColumns = () => { colSel.replaceChildren(...(files.find(f => f.id === fileSel.value)?.columns || []).map(c => new Option(c.name, c.index))); };
    files.forEach(f => fileSel.append(new Option(f.name, f.id)));
    targets.forEach(name => targetSel.append(new Option(name, name)));
    fileSel.onchange = refreshColumns; refreshColumns();
    const add = el('button', 'btn btn-sm', 'Agregar equivalencia'); add.type = 'button';
    add.onclick = () => {
      const fileId = fileSel.value, columnIndex = Number(colSel.value), target = targetSel.value;
      if (!fileId || !target || Number.isNaN(columnIndex)) return;
      opts.manualMappings = opts.manualMappings.filter(m => !(m.fileId === fileId && m.columnIndex === columnIndex));
      opts.manualMappings.push({ fileId, columnIndex, target }); render();
    };
    form.append(el('label', null, 'En este origen: '), fileSel, el('label', null, 'columna: '), colSel, el('label', null, 'equivale a: '), targetSel, add);
    rows.append(form); mappingBox.append(rows);
  }
  body.append(el('p', 'hint', 'Elige las bases o las hojas de Excel que quieres combinar. Los registros se apilan y las columnas se emparejan por nombre. Los orígenes no se modifican: el resultado se abre como una base nueva.'), baseSearch, list, opt, mappingBox, verdict, fileSummary, matrix, info, prev);
  render();
  for (;;) {
    if (!(await openModal({ title: 'Combinar bases y hojas', body, actions: [{ label: 'Cancelar', value: false }, { label: 'Combinar', value: true, primary: true }] }))) return null;
    if (selected().length >= 2) break;
    verdict.textContent = '⚠ Selecciona al menos 2 bases u hojas para combinar.';
  }
  const files = selected(), merged = mergeDatasets(files, opts);
  return { title: `Combinación: ${files.map(f => f.name).join(' + ')}`.slice(0, 80), sources: files.map(f => f.id), names: merged.names, rows: merged.rows,
    report: { inconsistentRows: 0, extraColumns: 0, renamedHeaders: [], parseErrors: [],
      notes: merged.report.perFile.map(f => `${f.name}: ${f.rows.toLocaleString()} registros, ${f.newColumns} columna(s) nueva(s), ${f.missing} columna(s) vacías para esta base.`) } };
}
