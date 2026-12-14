// The editor behind a `table` setting in Thiết lập: the rows the customer is changing, the one row open for edit,
// and what is sent by `bot.settings.save`. Pure (no DOM), so the round trip is tested with node --test; the card
// that draws it is table-setting-view.ts.
import { checkTable } from './table-rules.ts'
import type { ColumnDef, SettingValue, TableRow } from '../protocol.ts'

/** A table as the panel needs it: its id, label and columns (the template's `SettingView` of type table). */
export type TableDef = { id: string; label: string; columns?: ColumnDef[]; default: SettingValue }

/** The fields of the open row while it is typed: text as typed, a boolean as a checkbox. */
export type RowDraft = Record<string, string | boolean>
/** The row open for editing: `index` -1 is a new row. */
export type TableEditor = { id: string; index: number; draft: RowDraft; error: string | null }
/** Tables the customer changed and has not saved yet, by setting id. A table with no entry is unchanged. */
export type TableDrafts = Record<string, TableRow[]>

/** The columns shown on a row of the list; the rest open in the row's fields. */
export const VISIBLE_COLUMNS = 3
export const visibleColumns = (def: TableDef): ColumnDef[] => (def.columns ?? []).slice(0, VISIBLE_COLUMNS)

const rowsOf = (v: SettingValue | undefined): TableRow[] => (Array.isArray(v) ? v : [])

/** The rows to show: the unsaved ones, else the saved ones, else the template's defaults. */
export const currentRows = (def: TableDef, saved: SettingValue | undefined, drafts: TableDrafts): TableRow[] => drafts[def.id] ?? (Array.isArray(saved) ? saved : rowsOf(def.default))

/** A cell as the list shows it: "—" for a value not set, "Có" and "Không" for a boolean. */
export function cellText(column: ColumnDef, value: string | number | boolean | undefined): string {
  if (column.type === 'boolean') return value === true ? 'Có' : 'Không'
  return value === undefined || value === '' ? '—' : String(value)
}

export function openRow(def: TableDef, rows: TableRow[], index: number): TableEditor {
  const draft: RowDraft = {}
  for (const c of def.columns ?? []) {
    const v = index >= 0 ? rows[index]?.[c.id] : undefined
    draft[c.id] = c.type === 'boolean' ? v === true : v === undefined ? '' : String(v)
  }
  return { id: def.id, index, draft, error: null }
}

export const setField = (editor: TableEditor, columnId: string, value: string | boolean): TableEditor => ({ ...editor, draft: { ...editor.draft, [columnId]: value }, error: null })

/** A typed row as a stored row: a number column becomes a number (`""` when left empty), the rest keep their type. */
function rowFromDraft(def: TableDef, draft: RowDraft): { row: TableRow } | { error: string } {
  const row: TableRow = {}
  for (const c of def.columns ?? []) {
    const typed = draft[c.id]
    if (c.type === 'boolean') row[c.id] = typed === true
    else if (c.type === 'number') {
      const text = String(typed ?? '').trim().replace(',', '.')
      if (text === '') row[c.id] = ''
      else if (!Number.isFinite(Number(text))) return { error: `${c.label}: nhập một số (để trống nếu chưa có).` }
      else row[c.id] = Number(text)
    } else row[c.id] = String(typed ?? '')
  }
  return { row }
}

/** Puts the open row into the rows (a new row at the end); refuses it with the column's message when it breaks the template's limits. */
export function commitRow(def: TableDef, rows: TableRow[], editor: TableEditor): { ok: true; rows: TableRow[] } | { ok: false; message: string } {
  const typed = rowFromDraft(def, editor.draft)
  if ('error' in typed) return { ok: false, message: typed.error }
  const next = editor.index >= 0 ? rows.map((r, i) => (i === editor.index ? typed.row : r)) : [...rows, typed.row]
  const checked = checkTable(def, next)
  return checked.ok ? { ok: true, rows: checked.value } : { ok: false, message: checked.message }
}

export const removeRow = (rows: TableRow[], index: number): TableRow[] => rows.filter((_, i) => i !== index)

/** What `bot.settings.save` takes for the tables: each changed table as a whole. */
export const tablesToSave = (drafts: TableDrafts): Record<string, TableRow[]> => ({ ...drafts })

/** A draft whose saved rows changed underneath it (the bot edited the same table) is dropped: the customer sees the bot's rows. */
export function withoutStaleDrafts(drafts: TableDrafts, before: Record<string, SettingValue>, after: Record<string, SettingValue>): TableDrafts {
  const kept: TableDrafts = {}
  for (const [id, rows] of Object.entries(drafts)) if (JSON.stringify(before[id]) === JSON.stringify(after[id])) kept[id] = rows
  return kept
}
