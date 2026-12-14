// Thiết lập: drawn from the template's manifest. A picker per slot with its binding filter (for example the
// Zalo groups the bot may read), each of the bot's own channels (Telegram, the boss's private Zalo chat),
// the settings, and "Cài lại vào bot". Pages are chosen from the shared Kết nối lists, never typed here.
import type { BotDetail, ConnectionRow, SettingValue, SettingView, SlotView } from '../protocol.ts'
import { h, icon, type Child } from './dom.ts'
import { callout, card, chip, field, input } from './parts.ts'
import { engineCard, imageEngineCard } from './engine-card.ts'
import { marketCard } from './market-card.ts'
import { tableSetting } from './table-setting-view.ts'
import { bindSlot, confirmStep, deleteBot, loadGroups, patch, pickSection, reinstall, removeFromBot, saveDm, saveSettings, saveTelegram, toggleGroup, ui } from './state.ts'

const matching = (slot: SlotView, c: ConnectionRow) => c.kind === slot.kind && (c.kind !== 'pancake' || slot.pageKinds.length === 0 || slot.pageKinds.includes(c.pageKind))

function groupPicker(d: BotDetail, slot: SlotView, connection: ConnectionRow): Child {
  const bound = d.form.bindings[slot.id]
  const chosen = ui.picked ?? bound?.filter?.conversations ?? []
  const open = ui.groupsFor === connection.id
  return h(
    'div',
    { class: 'stack' },
    h('strong', { class: 'small' }, `Nhóm trong "${connection.label}" mà bot được đọc`),
    h('p', { class: 'muted small' }, 'Chỉ chọn những nhóm khách đã đồng ý cho đọc. Bot không đọc nhóm nào ngoài danh sách này.'),
    open
      ? [
          h('div', { class: 'search-row' }, h('label', { class: 'search' }, icon('search', 15), h('input', { type: 'search', placeholder: 'Tìm theo tên nhóm', 'aria-label': 'Tìm nhóm', value: ui.groupSearch, 'data-key': 'group-search', oninput: (e: Event) => (ui.groupSearch = (e.target as HTMLInputElement).value), onkeydown: (e: KeyboardEvent) => e.key === 'Enter' && void loadGroups(connection.id) })), h('button', { class: 'btn btn-ghost', onclick: () => void loadGroups(connection.id) }, 'Tìm')),
          ui.groups.length
            ? h('div', { class: 'group-list', 'data-key': 'groups' }, ui.groups.map((g) => h('label', { class: 'row-item' }, h('input', { type: 'checkbox', checked: chosen.includes(g.conversationId), onchange: (e: Event) => toggleGroup(slot.id, g.conversationId, (e.target as HTMLInputElement).checked) }), h('span', { class: 'group-body' }, h('strong', { class: 'truncate' }, g.title), h('span', { class: 'muted small' }, `${g.messageCount} tin`)))))
            : h('p', { class: 'muted small' }, 'Chưa có nhóm nào trong dữ liệu. Chờ lần đồng bộ đầu tiên xong rồi tìm lại.'),
          h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || ui.picked === null, onclick: () => void bindSlot(slot.id, bound?.connectionIds ?? [connection.id], chosen) }, 'Lưu nhóm được đọc')),
        ]
      : h('div', { class: 'actions' }, h('span', { class: 'muted small' }, `${chosen.length} nhóm đang được đọc`), h('button', { class: 'btn btn-ghost btn-sm', onclick: () => void loadGroups(connection.id) }, 'Chọn nhóm')),
  )
}

function slotCard(d: BotDetail, slot: SlotView): HTMLElement {
  const options = (ui.connections ?? []).filter((c) => matching(slot, c))
  const bound = d.form.bindings[slot.id]?.connectionIds ?? []
  const toggle = (id: string, on: boolean) => void bindSlot(slot.id, slot.multiple ? (on ? [...new Set([...bound, id])] : bound.filter((x) => x !== id)) : on ? [id] : [])
  const first = options.find((c) => bound.includes(c.id))
  return card(
    slot.kind === 'nhanh' ? 'package' : 'message',
    slot.purpose,
    `${slot.kind === 'pancake' ? 'Page Pancake' : 'Tài khoản Nhanh'}${slot.optional ? ' · không bắt buộc' : ''}`,
    options.length
      ? h('div', { class: 'stack' }, options.map((c) => h('label', { class: 'row-item' }, h('input', { type: slot.multiple ? 'checkbox' : 'radio', name: `slot-${slot.id}`, checked: bound.includes(c.id), disabled: ui.busy, onchange: (e: Event) => toggle(c.id, (e.target as HTMLInputElement).checked) }), h('span', { class: 'group-body' }, h('strong', { class: 'truncate' }, c.label), h('span', { class: 'muted small' }, c.usedBy.length ? `Đang dùng bởi: ${c.usedBy.join(', ')}` : 'Chưa bot nào dùng')))))
      : callout('info', 'Chưa có kết nối phù hợp', h('span', null, 'Thêm một ở trang Kết nối rồi quay lại. ', h('button', { class: 'btn btn-ghost btn-sm', onclick: () => pickSection('connect') }, 'Mở Kết nối'))),
    slot.filter === 'conversations' && first && first.kind === 'pancake' ? groupPicker(d, slot, first) : null,
  )
}

function telegramCard(d: BotDetail, channelId: string): HTMLElement | null {
  const t = d.telegram
  if (!t) return null
  const status: [string, string] = t.error ? ['Lỗi', 'danger'] : !t.hasToken ? ['Chưa nối', 'neutral'] : !t.bossChatId ? ['Chưa chọn sếp', 'warning'] : t.listening ? ['Đang nghe sếp', 'success'] : ['Chưa nghe', 'warning']
  return card(
    'send',
    'Telegram của bot này',
    t.botUsername ? `@${t.botUsername}` : 'Bot Telegram riêng để gửi báo cáo cho sếp',
    chip(status[0], status[1]),
    t.error ? callout('danger', 'Telegram chưa dùng được', t.error) : null,
    h('p', { class: 'muted small' }, 'Mỗi bot cần một bot Telegram riêng (tạo bằng @BotFather); một token không dùng cho hai bot. Người khác nhắn cho bot sẽ bị bỏ qua.'),
    field('Token bot Telegram', input('tg-token', ui.tg.token, (v) => (ui.tg.token = v), { type: 'password', placeholder: t.hasToken ? 'Đã lưu, để trống nếu không đổi' : 'Dán token từ @BotFather' })),
    field('Mã chat của sếp', input('tg-chat', ui.tg.chat ?? t.bossChatId, (v) => (ui.tg.chat = v), { placeholder: 'Chọn bên dưới, hoặc nhập số' })),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void saveTelegram(channelId) }, 'Lưu và kiểm tra')),
    t.strangers.length
      ? h('div', { class: 'stack' }, h('strong', { class: 'small' }, 'Vừa nhắn riêng cho bot (chưa phải sếp): chỉ chọn đúng tài khoản của sếp'), t.strangers.map((s) => h('div', { class: 'row-item' }, h('span', { class: 'avatar avatar-sm', style: { '--h': '200' } }, s.name.charAt(0).toUpperCase()), h('span', { class: 'group-body' }, h('strong', { class: 'truncate' }, `${s.name}${s.username ? ` (@${s.username})` : ''}`), h('span', { class: 'muted small' }, String(s.chatId))), h('button', { class: 'btn btn-ghost btn-sm', disabled: ui.busy, onclick: () => void saveTelegram(channelId, String(s.chatId)) }, 'Dùng chat này'))))
      : t.hasToken && !t.error
        ? h('p', { class: 'muted small' }, `Nhờ sếp mở Telegram, tìm @${t.botUsername ?? 'bot'} và nhắn /start; chat của sếp sẽ hiện ở đây.`)
        : null,
  )
}

function dmCard(d: BotDetail, channelId: string, slotId: string | undefined): HTMLElement | null {
  const connection = (ui.connections ?? []).find((c) => c.id === d.form.bindings[slotId ?? '']?.connectionIds[0])
  const current = d.form.channels[channelId]?.conversationId ?? ''
  return card(
    'message',
    'Chat Zalo riêng của sếp',
    'Không bắt buộc · thử nghiệm',
    !connection ? callout('info', 'Chọn page ở trên trước', 'Báo cáo đi qua page Pancake mà bot đã nối.') : null,
    field('Mã hội thoại riêng của sếp (pzl_u_…)', input('dm-conv', ui.dmConversation ?? current, (v) => (ui.dmConversation = v), { placeholder: 'pzl_u_...' }), 'Không bao giờ gửi vào nhóm. Kiểm tra một lần trước khi bật lịch.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || !connection, onclick: () => connection && void saveDm(channelId, connection.id) }, 'Lưu')),
  )
}

function settingField(def: SettingView, value: SettingValue | undefined): HTMLElement {
  const typed = ui.setting[def.id] ?? String(Array.isArray(value) ? '' : (value ?? def.default))
  if (def.type === 'boolean') {
    const on = ui.setting[def.id] !== undefined ? ui.setting[def.id] === 'true' : value === true
    return h('label', { class: 'row-item' }, h('input', { type: 'checkbox', 'data-key': `set-${def.id}`, checked: on, onchange: (e: Event) => { ui.setting[def.id] = String((e.target as HTMLInputElement).checked); patch({}) } }), h('span', { class: 'group-body' }, def.label))
  }
  const bounds = def.min !== undefined && def.max !== undefined ? ` (${def.min}–${def.max})` : ''
  if (def.options) {
    return field(
      def.label,
      h('select', { class: 'select', 'aria-label': def.label, 'data-key': `set-${def.id}`, onchange: (e: Event) => (ui.setting[def.id] = (e.target as HTMLSelectElement).value) }, def.options.map((o) => h('option', { value: o, selected: o === typed }, o))),
    )
  }
  return field(`${def.label}${bounds}`, input(`set-${def.id}`, typed, (v) => (ui.setting[def.id] = v), def.type === 'text' ? {} : { class: 'input input-short', inputmode: def.type === 'number' ? 'decimal' : 'numeric' }))
}

/** The hour settings of the template (the report hours of Thư ký Zalo), as the fields shown in Thiết lập and in Báo cáo. */
export function botHoursSettings(d: BotDetail): HTMLElement[] {
  return d.template.settings.filter((s) => s.type === 'hour').map((s) => settingField(s, d.form.settings[s.id]))
}

export function botSetupView(d: BotDetail): HTMLElement {
  const dmChannels = d.template.channels.filter((c) => c.kind === 'pancake-dm')
  const settings = d.template.settings
  return h(
    'div',
    { class: 'page' },
    d.template.capabilities?.includes('video-engine') ? engineCard() : null,
    d.template.capabilities?.includes('image-engine') ? imageEngineCard() : null,
    marketCard(d),
    d.template.slots.map((s) => slotCard(d, s)),
    d.template.channels.filter((c) => c.kind === 'telegram').map((c) => telegramCard(d, c.id)),
    dmChannels.map((c) => dmCard(d, c.id, c.slot)),
    settings.length
      ? card('clock', 'Thiết lập', 'Thay đổi giờ báo cáo sẽ cập nhật lịch của bot (lịch đã bị sửa trong Orca được giữ nguyên).', settings.map((s) => (s.type === 'table' ? tableSetting(s, d) : settingField(s, d.form.settings[s.id]))), h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || (Object.keys(ui.setting).length === 0 && Object.keys(ui.tables).length === 0), onclick: () => void saveSettings() }, 'Lưu thiết lập')))
      : null,
    card(
      'refresh',
      'Cài vào bot',
      `Phiên bản ${d.bot.version}. Cài lại là an toàn: phần bạn đã sửa được giữ.`,
      installActions(d),
    ),
  )
}

/** Cài lại / Gỡ khỏi bot / Xóa bot. Gỡ and Xóa ask in the panel (window.confirm shows nothing in Orca's sandboxed frame). */
function installActions(d: BotDetail): HTMLElement {
  const id = d.bot.orcaBotId
  if (confirmStep.isAsking('remove', id)) {
    return confirmLine(`Gỡ "${d.template.name}" khỏi bot "${d.bot.name}"? Bot Orca, ghi chú của tổ chức và các kết nối vẫn còn.`, 'Xác nhận gỡ', () => void confirmStep.confirm('remove', id, () => removeFromBot(id)))
  }
  if (confirmStep.isAsking('delete', id)) {
    return confirmLine(`Xóa "${d.bot.name}" khỏi Orca? Thư mục, SOUL và bộ nhớ của bot cũng bị xóa.`, 'Xác nhận xóa', () => void confirmStep.confirm('delete', id, () => deleteBot(id)))
  }
  return h(
    'div',
    { class: 'actions' },
    h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void reinstall(id) }, 'Cài lại vào bot'),
    h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => confirmStep.ask('remove', id) }, 'Gỡ khỏi bot'),
    h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => confirmStep.ask('delete', id) }, 'Xóa bot'),
  )
}

function confirmLine(warning: string, confirmLabel: string, onConfirm: () => void): HTMLElement {
  return h(
    'div',
    { class: 'confirm-step' },
    h('p', { class: 'confirm-text' }, icon('alert', 14), ' ', warning),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-danger', disabled: ui.busy, onclick: onConfirm }, confirmLabel), h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => confirmStep.cancel() }, 'Hủy')),
  )
}
