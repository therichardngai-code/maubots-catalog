// The checks of a `table` setting that both the Thiết lập editor and the worker need: one set of rules for the form, for the bot's
// own edits (the settings inbox) and for fitting stored rows. Pure, and the panel loads it as a source from the frame pack, which
// ships only `src/panel/` and `src/protocol.ts`: so this file has type-only imports (erased when the panel is built), never a value
// import of a file outside `panel/`. They name the manifest's types, the same ones `protocol.ts` re-exports, so the worker side of the
// repository (which cannot compile `protocol.ts`, it augments Orca's own module) can import this file too.
import type { ColumnDef, TableRow } from '../template-manifest.ts'

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string }

/** What the checks need of a table's definition: its label (for messages) and its columns. */
export type TableRules = { label: string; columns?: ColumnDef[] }

/** A table has no more rows than any shop's data holds; a larger request is a mistake, not data. */
export const MAX_TABLE_ROWS = 2000

export const isRow = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** A column's "not set" value: `""`, and `false` for a boolean. Never an invented number. */
export const blankOf = (c: ColumnDef): string | boolean => (c.type === 'boolean' ? false : '')

export function checkCell(def: TableRules, column: ColumnDef, rowNumber: number, value: unknown): Checked<string | number | boolean> {
  const where = `${def.label}, dòng ${rowNumber}, cột "${column.label}"`
  if (column.type === 'boolean') return typeof value === 'boolean' ? { ok: true, value } : { ok: false, message: `${where}: chọn có hoặc không.` }
  if (column.type === 'number') {
    if (value === '') return { ok: true, value: '' }
    if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, message: `${where}: nhập một số (để trống nếu chưa có).` }
    if ((column.min !== undefined && value < column.min) || (column.max !== undefined && value > column.max)) return { ok: false, message: `${where}: nhập số từ ${column.min ?? '…'} đến ${column.max ?? '…'}.` }
    return { ok: true, value }
  }
  if (typeof value !== 'string') return { ok: false, message: `${where}: nhập chữ.` }
  if (column.options && value !== '' && !column.options.includes(value)) return { ok: false, message: `${where}: chọn ${column.options.join(', ')}.` }
  return { ok: true, value }
}

/** A table value as a whole: every row has only the template's columns, each of its type, inside its limits. */
export function checkTable(def: TableRules, value: unknown): Checked<TableRow[]> {
  const columns = def.columns ?? []
  if (!Array.isArray(value)) return { ok: false, message: `${def.label}: là một bảng, gửi danh sách dòng.` }
  if (value.length > MAX_TABLE_ROWS) return { ok: false, message: `${def.label}: tối đa ${MAX_TABLE_ROWS} dòng.` }
  const rows: TableRow[] = []
  for (const [i, raw] of value.entries()) {
    if (!isRow(raw)) return { ok: false, message: `${def.label}, dòng ${i + 1}: phải là một dòng có các cột.` }
    for (const key of Object.keys(raw)) if (!columns.some((c) => c.id === key)) return { ok: false, message: `${def.label}, dòng ${i + 1}: không có cột "${key}".` }
    const row: TableRow = {}
    for (const c of columns) {
      const cell = c.id in raw ? checkCell(def, c, i + 1, raw[c.id]) : ({ ok: true, value: blankOf(c) } as const)
      if (!cell.ok) return cell
      row[c.id] = cell.value
    }
    rows.push(row)
  }
  return { ok: true, value: rows }
}
