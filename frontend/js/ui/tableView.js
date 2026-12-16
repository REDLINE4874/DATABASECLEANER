import { sortRowIndexes, SORT_WORKER_THRESHOLD } from '../services/sortService.js';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const ROW_NUMBER_WIDTH = 96;
const MAX_UNPAGINATED_ROWS = 500;
const COLUMN_WIDTH_SAMPLE_SIZE = 100;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function editInPlace(cell, initialValue, label, onCommit) {
  if (cell.classList.contains('is-editing')) return;
  const input = el('input', 'cell-editor');
  input.type = 'text';
  input.value = initialValue;
  input.setAttribute('aria-label', label);
  cell.classList.add('is-editing');
  cell.replaceChildren(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = cancel => {
    if (finished) return;
    finished = true;
    const rawValue = cancel ? initialValue : input.value;
    const value = rawValue.trim() ? rawValue : initialValue;
    cell.classList.remove('is-editing');
    cell.textContent = value;
    if (!cancel && value !== initialValue) onCommit(value);
  };
  input.addEventListener('blur', () => finish(false));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(true);
    }
  });
  input.addEventListener('click', event => event.stopPropagation());
}

function editHeaderInPlace(header, initialValue, label, onCommit) {
  if (header.classList.contains('is-editing')) return;
  const title = header.querySelector('.header-title');
  const input = el('input', 'header-editor');
  input.type = 'text';
  input.value = initialValue;
  input.setAttribute('aria-label', label);
  header.classList.add('is-editing');
  header.append(input);
  input.focus();
  input.select();

  let finished = false;
  const finish = cancel => {
    if (finished) return;
    finished = true;
    const rawValue = cancel ? initialValue : input.value;
    const value = rawValue.trim() ? rawValue : initialValue;
    input.remove();
    header.classList.remove('is-editing');
    title.textContent = value;
    if (!cancel && value !== initialValue) onCommit(value);
  };
  input.addEventListener('blur', () => finish(false));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      input.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(true);
    }
  });
  input.addEventListener('click', event => event.stopPropagation());
}

/** Construye una <table> con textContent (nunca innerHTML): el contenido de las celdas no se interpreta como HTML. */
export function buildTableEl(columns, valueRows, firstNumber = 1, onSort = null, sort = null, flags = null, onEdit = null, rowIds = null, onEditHeader = null, columnWidths = null, selectedRowIds = null, onSelectRow = null) {
  const table = el('table', 'data-table');
  if (columnWidths) {
    table.style.tableLayout = 'fixed';
    table.style.width = `${columnWidths.reduce((sum, width) => sum + width, ROW_NUMBER_WIDTH)}px`;
    const colgroup = document.createElement('colgroup');
    colgroup.append(el('col'));
    colgroup.lastElementChild.style.width = `${ROW_NUMBER_WIDTH}px`;
    columnWidths.forEach(width => {
      const col = el('col');
      col.style.width = `${width}px`;
      colgroup.append(col);
    });
    table.append(colgroup);
  }
  const tr = el('tr'); tr.append(el('th', 'row-num', '#'));
  for (const c of columns) {
    const th = el('th', onEditHeader ? 'editable-header' : null); th.scope = 'col';
    const title = el('span', 'header-title', c.name);
    if (onEditHeader) {
      title.tabIndex = 0;
      title.title = 'Doble clic para editar el título';
      title.setAttribute('aria-label', `${c.name}. Doble clic o Enter para editar.`);
      const startHeaderEdit = () => editHeaderInPlace(th, c.name, `Editar título ${c.name}`, value => onEditHeader(c.index, value));
      title.addEventListener('dblclick', startHeaderEdit);
      title.addEventListener('keydown', event => {
        if (event.key === 'Enter' && event.target === title) {
          event.preventDefault();
          startHeaderEdit();
        }
      });
    }
    th.append(title);
    if (onSort) {
      const btn = el('button', 'sort-btn'); btn.type = 'button';
      const dir = sort && sort.col === c.index ? sort.dir : null;
      btn.textContent = dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '↕';
      btn.setAttribute('aria-label', `Ordenar por ${c.name}`);
      if (dir) th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
      btn.onclick = () => onSort(c.index);
      th.append(btn);
    }
    if (onEditHeader) {
      th.addEventListener('dblclick', event => {
        if (event.target === th) {
          editHeaderInPlace(th, c.name, `Editar título ${c.name}`, value => onEditHeader(c.index, value));
        }
      });
    }
    tr.append(th);
  }
  table.createTHead().append(tr);
  const tb = table.createTBody();
  valueRows.forEach((vals, i) => {
    const r = el('tr'), mark = flags && flags[i];
    if (mark) r.className = 'dup-row';
    const rowNum = el('td', 'row-num');
    const rowNumber = (mark ? '● ' : '') + (firstNumber + i);
    if (onSelectRow && rowIds?.[i] != null) {
      const label = el('label', 'row-select-label');
      const checkbox = el('input', 'row-select');
      checkbox.type = 'checkbox';
      checkbox.checked = selectedRowIds?.has(rowIds[i]) || false;
      checkbox.setAttribute('aria-label', `Marcar registro ${firstNumber + i} para eliminar`);
      checkbox.title = 'Marcar registro para eliminar';
      checkbox.onchange = () => onSelectRow(rowIds[i], checkbox.checked);
      label.append(checkbox, el('span', null, rowNumber));
      rowNum.append(label);
    } else rowNum.textContent = rowNumber;
    if (mark) rowNum.title = 'Registro duplicado';
    r.append(rowNum);
    for (const c of columns) {
      const td = el('td', onEdit ? 'editable-cell' : null, vals[c.index] ?? '');
      if (onEdit) {
        td.dataset.rowId = rowIds?.[i] ?? '';
        td.dataset.columnIndex = c.index;
        td.title = 'Doble clic para editar';
        td.tabIndex = 0;
        td.setAttribute('aria-label', `${c.name}: ${vals[c.index] ?? ''}. Doble clic o Enter para editar.`);
        const startEditing = () => editInPlace(td, vals[c.index] ?? '', `Editar ${c.name}`, value => onEdit(td.dataset.rowId, c.index, value, vals[c.index] ?? ''));
        td.addEventListener('dblclick', startEditing);
        td.addEventListener('keydown', event => {
          if (event.key === 'Enter' && event.target === td) {
            event.preventDefault();
            startEditing();
          }
        });
      }
      r.append(td);
    }
    tb.append(r);
  });
  return table;
}

/** Tabla principal con paginación y ordenamiento. Ordenar solo cambia el orden de la vista, no los datos. */
export class TableView {
  constructor(root) {
    this.root = root; this.pageSize = 100; this.page = 0; this.sort = null; this.table = null; this.order = []; this.highlight = null;
    this.onEdit = null; this.onEditHeader = null; this.onSelectionChange = null; this.onError = null; this.selectedRowIds = new Set();
    this.sortRequest = 0; this.sortPending = false;
    this.scroll = el('div', 'table-scroll'); this.scroll.tabIndex = 0;
    this.scroll.setAttribute('role', 'region'); this.scroll.setAttribute('aria-label', 'Tabla de datos');
    this.scroll.setAttribute('aria-keyshortcuts', 'ArrowUp ArrowDown ArrowLeft ArrowRight');
    this.scroll.addEventListener('keydown', event => {
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
        || (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]'))) return;
      event.preventDefault();
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const rowHeight = this.scroll.querySelector('tbody tr')?.getBoundingClientRect().height || 32;
        this.scroll.scrollTop += event.key === 'ArrowDown' ? rowHeight : -rowHeight;
        return;
      }
      const scrollLeft = this.scroll.scrollLeft;
      const boundsLeft = this.scroll.getBoundingClientRect().left;
      const columns = [...this.scroll.querySelectorAll('thead th:not(.row-num)')];
      const positions = columns.map(column => column.getBoundingClientRect().left - boundsLeft + scrollLeft);
      const forward = event.key === 'ArrowRight';
      const target = forward
        ? positions.find(position => position > scrollLeft + 1)
        : positions.filter(position => position < scrollLeft - 1).pop();
      this.scroll.scrollLeft = target ?? (forward ? scrollLeft + 40 : 0);
    });
    this.pager = el('div', 'pager');
    this.info = el('span', 'pager-info');
    const mk = (label, fn) => { const b = el('button', 'btn btn-sm', label); b.type = 'button'; b.onclick = fn; return b; };
    this.btns = [mk('« Primera', () => this.go(0)), mk('‹ Anterior', () => this.go(this.page - 1)),
                 mk('Siguiente ›', () => this.go(this.page + 1)), mk('Última »', () => this.go(this.pages() - 1))];
    const sel = el('select'); sel.setAttribute('aria-label', 'Filas por página');
    [100, 500].forEach(n => sel.append(new Option(`${n} por página`, n, n === 100, n === 100)));
    this.allRowsOption = new Option(`Todos los valores (máx. ${MAX_UNPAGINATED_ROWS})`, 'all');
    this.allRowsOption.title = `La vista sin paginar está limitada a ${MAX_UNPAGINATED_ROWS} registros para mantener la tabla ágil.`;
    sel.append(this.allRowsOption);
    this.pageSizeSelect = sel;
    sel.onchange = () => {
      this.pageSize = sel.value === 'all' ? null : +sel.value;
      this.page = 0;
      this.render();
    };
    this.pager.append(this.info, ...this.btns, sel);
    root.replaceChildren(this.scroll, this.pager);
  }
  measureColumnWidths(columns, rows) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const probe = el('span', 'data-table');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.whiteSpace = 'nowrap';
    document.body.append(probe);
    const probeStyle = getComputedStyle(probe);
    if (context) context.font = `${probeStyle.fontWeight} ${probeStyle.fontSize} ${probeStyle.fontFamily}`;
    const letterSpacing = Number.parseFloat(probeStyle.letterSpacing) || 0;
    const measure = value => context
      ? context.measureText(value).width + Math.max(0, value.length - 1) * letterSpacing
      : value.length * 8;
    probe.remove();
    return columns.map(column => {
      const headerWidth = measure(column.name);
      let valueWidth = 0;
      for (const row of rows) {
        const value = String(row.v[column.index] ?? '');
        valueWidth = Math.max(valueWidth, measure(value));
      }
      return Math.max(72, Math.ceil(headerWidth + 48), Math.ceil(valueWidth + 20));
    });
  }
  getSelectedRowIds() { return new Set(this.selectedRowIds); }
  selectRow(rowId, selected) {
    if (selected) this.selectedRowIds.add(rowId);
    else this.selectedRowIds.delete(rowId);
    this.onSelectionChange?.(this.selectedRowIds.size);
  }
  pages() { return Math.max(1, Math.ceil(this.order.length / (this.pageSize || this.order.length || 1))); }
  go(p) { this.page = Math.min(Math.max(0, p), this.pages() - 1); this.render(); }
  setTable(table) {
    this.sortRequest++;
    this.sortPending = false;
    const changed = this.table !== table;
    if (this.table?.id !== table?.id) this.selectedRowIds.clear();
    this.table = table; this.page = 0; this.sort = null; this.order = table ? table.rows : [];
    if (table && this.selectedRowIds.size) {
      const rowIds = new Set(table.rows.map(row => row.id));
      for (const rowId of this.selectedRowIds) if (!rowIds.has(rowId)) this.selectedRowIds.delete(rowId);
    }
    this.onSelectionChange?.(this.selectedRowIds.size);
    if (table) {
      this.allRowsOption.disabled = table.rows.length > MAX_UNPAGINATED_ROWS;
      if (this.allRowsOption.disabled && this.pageSize === null) {
        this.pageSize = 500;
        this.pageSizeSelect.value = '500';
      }
      if (changed) {
        this.columnWidths = this.measureColumnWidths(
          table.view || table.columns,
          table.rows.slice(0, COLUMN_WIDTH_SAMPLE_SIZE),
        );
      }
    } else {
      this.allRowsOption.disabled = false;
      this.columnWidths = null;
    }
    this.render();
  }
  async sortBy(col) {
    if (this.sortPending) return;
    const cur = this.sort && this.sort.col === col ? this.sort.dir : null;
    const previousSort = this.sort, previousOrder = this.order;
    this.sort = cur === null ? { col, dir: 'asc' } : cur === 'asc' ? { col, dir: 'desc' } : null;
    if (!this.sort) {
      this.order = this.table.rows;
      this.page = 0;
      this.render();
      return;
    }

    const table = this.table, rows = table.rows;
    const direction = this.sort.dir === 'asc' ? 1 : -1;
    if (rows.length >= SORT_WORKER_THRESHOLD && typeof Worker !== 'undefined') {
      const request = ++this.sortRequest;
      this.sortPending = true;
      this.info.textContent = `Ordenando ${rows.length.toLocaleString()} registros…`;
      this.btns.forEach(button => { button.disabled = true; });
      try {
        const indexes = await sortRowIndexes(rows, col, direction);
        if (request !== this.sortRequest || this.table !== table) return;
        this.order = indexes.map(index => rows[index]);
      } catch (error) {
        if (request !== this.sortRequest) return;
        this.sort = previousSort;
        this.order = previousOrder;
        this.onError?.(error);
      } finally {
        if (request === this.sortRequest) {
          this.sortPending = false;
        }
      }
    } else {
      this.order = rows.slice().sort((a, b) => direction * collator.compare(a.v[col], b.v[col]));
    }
    this.page = 0; this.render();
  }
  render() {
    const total = this.order.length;
    if (!this.table) { this.scroll.replaceChildren(el('p', 'empty-state', 'Importa un archivo CSV para ver sus registros aquí.')); this.pager.hidden = true; return; }
    this.pager.hidden = false;
    const pageSize = this.pageSize || this.order.length || 1;
    const start = this.page * pageSize, slice = this.order.slice(start, start + pageSize);
    this.scroll.replaceChildren(total === 0
      ? el('p', 'empty-state', 'El archivo no contiene registros de datos.')
      : buildTableEl(this.table.view || this.table.columns, slice.map(r => r.v), start + 1, c => this.sortBy(c), this.sort,
        this.highlight && slice.map(r => this.highlight.has(r.id)), this.onEdit, slice.map(r => r.id), this.onEditHeader, this.columnWidths,
        this.selectedRowIds, (rowId, selected) => this.selectRow(rowId, selected)));
    this.info.textContent = total ? `Registros ${start + 1}–${start + slice.length} de ${total.toLocaleString()} · Página ${this.page + 1} de ${this.pages()}` : 'Sin registros';
    this.btns[0].disabled = this.btns[1].disabled = this.page === 0;
    this.btns[2].disabled = this.btns[3].disabled = this.page >= this.pages() - 1;
  }
}
