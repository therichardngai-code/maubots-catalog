// Tin nhắn: the Zalo groups this bot may read (the filter chosen in Thiết lập) and their latest messages. The pane
// refuses a group outside the filter with the same words the worker uses; the worker refuses it too.
import type { BotDetail } from '../../protocol.ts'
import { h } from '../dom.ts'
import { callout, empty } from '../parts.ts'
import { loadGroups, showMessages, ui } from '../state.ts'
import { messagesPane } from './zalo-logic.ts'

export function zaloMessagesView(d: BotDetail): HTMLElement {
  const slot = d.template.slots.find((s) => s.filter === 'conversations')
  const connectionId = slot ? d.form.bindings[slot.id]?.connectionIds[0] : undefined
  const chosen = slot ? (d.form.bindings[slot.id]?.filter?.conversations ?? []) : []
  if (!slot || !connectionId) return h('div', { class: 'page' }, empty('plug', 'Chưa nối page', 'Chọn page ở Thiết lập để xem tin nhắn.'))
  if (chosen.length === 0) return h('div', { class: 'page' }, empty('users', 'Chưa chọn nhóm nào', 'Chọn nhóm bot được đọc ở Thiết lập.'))
  const groups = ui.groupsFor === connectionId ? ui.groups.filter((g) => chosen.includes(g.conversationId)) : []
  const open = ui.messagesFor?.connectionId === connectionId ? ui.messagesFor.conversationId : null
  const pane = messagesPane(chosen, open, ui.messages)
  return h(
    'div',
    { class: 'page' },
    h('div', { class: 'stack' }, groups.length ? groups.map((g) => h('button', { class: `row-item row-button${open === g.conversationId ? ' on' : ''}`, onclick: () => void showMessages(connectionId, g.conversationId) }, h('span', { class: 'group-body' }, h('strong', { class: 'truncate' }, g.title), h('span', { class: 'muted small' }, `${g.messageCount} tin`)))) : h('button', { class: 'btn btn-ghost', onclick: () => void loadGroups(connectionId) }, 'Tải danh sách nhóm')),
    pane.kind === 'refused' ? callout('warning', pane.text, 'Bot chỉ đọc những nhóm đã chọn ở Thiết lập. Chọn nhóm đó ở Thiết lập nếu bot cần đọc.') : null,
    pane.kind === 'messages' ? h('div', { class: 'messages', 'data-key': 'messages' }, pane.messages.length ? pane.messages.map((m) => h('div', { class: 'note-msg' }, h('span', { class: 'muted small' }, `${m.time} · ${m.sender}`), h('p', null, m.text))) : h('p', { class: 'muted small' }, 'Chưa có tin nào.')) : null,
  )
}
