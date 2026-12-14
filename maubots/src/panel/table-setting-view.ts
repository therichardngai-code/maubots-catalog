// The card of one `table` setting in Thiết lập: its rows (three columns each, "Sửa" and "Xoá"), "Thêm dòng", and the
// fields of the open row. The state behind it is table-setting.ts.
import type { BotDetail, SettingView } from '../protocol.ts'
import { h } from './dom.ts'
import { field, input } from './parts.ts'
import { cancelRow, deleteRow, openTableRow, saveRow, setRowField, ui } from './state.ts'
import { cellText, currentRows, visibleColumns } from './table-setting.ts'

function rowFields(def: SettingView): HTMLElement {
  const editor = ui.tableEdit!
  return h(
    'div',
    { class: 'table-edit stack', 'data-key': `table-edit-${def.id}` },
    h('strong', { class: 'small' }, editor.index >= 0 ? `Sửa dòng ${editor.index + 1}` : 'Thêm dòng'),
    (def.columns ?? []).map((c) => {
      const key = `cell-${def.id}-${c.id}`
      if (c.type === 'boolean') return h('label', { class: 'row-item' }, h('input', { type: 'checkbox', 'data-key': key, checked: editor.draft[c.id] === true, onchange: (e: Event) => setRowField(c.id, (e.target as HTMLInputElement).checked) }), h('span', null, c.label))
      if (c.options) return field(c.label, h('select', { class: 'select', 'aria-label': c.label, 'data-key': key, onchange: (e: Event) => setRowField(c.id, (e.target as HTMLSelectElement).value) }, ['', ...c.options].map((o) => h('option', { value: o, selected: o === editor.draft[c.id] }, o === '' ? '—' : o))))
      return field(c.label, input(key, String(editor.draft[c.id] ?? ''), (v) => setRowField(c.id, v, false), c.type === 'number' ? { inputmode: 'decimal' } : {}))
    }),
    editor.error ? h('p', { class: 'table-error small', role: 'alert' }, editor.error) : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand btn-sm', onclick: () => saveRow(def) }, 'Giữ dòng này'), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => cancelRow() }, 'Hủy')),
  )
}

export function tableSetting(def: SettingView, d: BotDetail): HTMLElement {
  const rows = currentRows(def, d.form.settings[def.id], ui.tables)
  const shown = visibleColumns(def)
  const editing = ui.tableEdit?.id === def.id
  return h(
    'div',
    { class: 'table-setting stack', 'data-key': `table-${def.id}` },
    h('strong', null, def.label),
    ui.tables[def.id] ? h('p', { class: 'muted small' }, 'Có thay đổi chưa lưu. Bấm "Lưu thiết lập" ở cuối để lưu.') : null,
    rows.length
      ? h(
          'div',
          { class: 'table-rows', role: 'table', 'aria-label': def.label },
          h('div', { class: 'table-row table-head', role: 'row' }, shown.map((c) => h('span', { class: 'muted small', role: 'columnheader' }, c.label)), h('span', null)),
          rows.map((row, i) =>
            h(
              'div',
              { class: 'table-row', role: 'row' },
              shown.map((c) => h('span', { class: 'truncate', role: 'cell', title: cellText(c, row[c.id]) }, cellText(c, row[c.id]))),
              h('span', { class: 'table-actions' }, h('button', { class: 'btn btn-ghost btn-sm', disabled: ui.busy, onclick: () => openTableRow(def, i) }, 'Sửa'), h('button', { class: 'btn btn-ghost btn-sm', disabled: ui.busy, onclick: () => deleteRow(def, i) }, 'Xoá')),
            ),
          ),
        )
      : h('p', { class: 'muted small' }, 'Chưa có dòng nào.'),
    editing ? rowFields(def) : h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost btn-sm', disabled: ui.busy, onclick: () => openTableRow(def, -1) }, 'Thêm dòng')),
  )
}
