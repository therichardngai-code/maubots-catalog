// Ghi chú của tổ chức: the customer's own part of the bot. The organization section of SOUL.md and each skill's
// org-notes.md are edited in place; MauBots never touches them on an update or a remove.
import type { BotDetail } from '../protocol.ts'
import { h } from './dom.ts'
import { card, empty } from './parts.ts'
import { patch, saveNotes, ui } from './state.ts'

const area = (key: string, value: string, onInput: (v: string) => void, rows = 8) =>
  h('textarea', { class: 'input textarea', rows, 'data-key': key, oninput: (e: Event) => onInput((e.target as HTMLTextAreaElement).value) }, value)

export function botNotesView(_d: BotDetail): HTMLElement {
  const n = ui.notes
  if (!n) return h('div', { class: 'page' }, empty('book', 'Đang đọc ghi chú…', 'Ghi chú nằm trong thư mục của bot.'))
  const dirty = ui.notesDraft.soul !== null || Object.keys(ui.notesDraft.skills).length > 0
  return h(
    'div',
    { class: 'page' },
    card(
      'book',
      'Ghi chú chung của tổ chức',
      'Phần này nằm dưới "Ghi chú của tổ chức" trong SOUL.md. Viết những điều riêng của tổ chức mà bot cần nhớ.',
      area('notes-soul', ui.notesDraft.soul ?? n.soul, (v) => (ui.notesDraft.soul = v), 10),
    ),
    n.skills.map((s) =>
      card('pen', `Ghi chú cho kỹ năng ${s.ability}`, `skills/${s.ability}/org-notes.md`, area(`notes-${s.ability}`, ui.notesDraft.skills[s.ability] ?? s.text, (v) => (ui.notesDraft.skills[s.ability] = v), 6)),
    ),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || !dirty, onclick: () => void saveNotes() }, 'Lưu ghi chú'), dirty ? h('button', { class: 'btn btn-ghost', onclick: () => patch({ notesDraft: { soul: null, skills: {} } }) }, 'Bỏ thay đổi') : null),
  )
}
