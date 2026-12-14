// Bán hàng sàn: the owner's screen of one bot. "Giá và lãi" is the table of numbers the tools keep out of chat while "Giữ kín giá và lãi" is on;
// "Lệnh ghi sàn" lists the write batches waiting for the one-time code (made by MauBots, shown here and on the boss's Telegram) with each
// change old → new, then the last finished batches with their read-back. The layout follows the panel's width as the CSKH inbox does.
import type { BanhangWriteView, BotDetail } from '../../protocol.ts'
import { h } from '../dom.ts'
import { callout, chip, empty, pageHead, stat, vnTime } from '../parts.ts'
import { copyCode, patch, renewCode, ui } from '../state.ts'
import { CHANNEL_LABEL, FIELD_LABEL, STATE_LABEL, STATUS_LABEL, STATUS_TONE, changeText, channelsOf, codeText, expiryText, priceCells, priceRows, readBackText, writeTitle } from './banhang-logic.ts'

function codeBox(botId: string, w: BanhangWriteView): HTMLElement {
  if (w.code) {
    return h(
      'div',
      { class: 'san-code', 'data-key': `code-${w.batchId}` },
      h('span', { class: 'muted small' }, 'Mã xác nhận (đọc cho bot khi anh/chị đồng ý ghi)'),
      h('strong', { class: 'san-code-text' }, codeText(w.code)),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost btn-sm', onclick: () => void copyCode(w.batchId, w.code!) }, ui.codeCopied === w.batchId ? 'Đã chép' : 'Chép mã')),
    )
  }
  return h(
    'div',
    { class: 'san-code' },
    h('span', { class: 'muted small' }, w.canRenew ? 'MauBots vừa khởi động lại nên không còn giữ mã này.' : 'Lệnh này đã hết hạn.'),
    w.canRenew ? h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand btn-sm', disabled: ui.busy, onclick: () => void renewCode(botId, w.batchId) }, 'Tạo mã mới')) : null,
  )
}

function changeList(w: BanhangWriteView): HTMLElement {
  return h(
    'div',
    { class: 'stack' },
    w.changes.length ? w.changes.map((c) => h('div', { class: 'row-item' }, h('span', { class: 'group-body' }, h('strong', { class: 'truncate' }, c.sku), h('span', { class: 'muted small' }, `${FIELD_LABEL[c.field] ?? c.field}: ${changeText(c)}`)))) : h('p', { class: 'muted small' }, 'Không có thay đổi nào.'),
    w.skipped.length ? h('p', { class: 'muted small' }, `Bỏ qua: ${w.skipped.map((s) => `${s.sku} (${s.reason})`).join('; ')}`) : null,
  )
}

function pendingCard(botId: string, w: BanhangWriteView): HTMLElement {
  return h('div', { class: 'card san-batch' }, h('div', { class: 'actions' }, h('strong', null, writeTitle(w)), chip(expiryText(w, Date.now()), w.code ? 'warning' : 'neutral', 'clock')), changeList(w), codeBox(botId, w))
}

function finishedCard(w: BanhangWriteView): HTMLElement {
  const [label, tone] = STATE_LABEL[w.state]
  return h(
    'div',
    { class: 'card san-batch' },
    h('div', { class: 'actions' }, h('strong', null, writeTitle(w)), chip(label, tone)),
    h('p', { class: 'muted small' }, `${vnTime(w.createdAt)} · đã ghi ${w.written}${w.stoppedAt ? ` · dừng ở ${w.stoppedAt}` : ''}${w.error ? ` · ${w.error}` : ''}`),
    h('p', { class: 'small' }, readBackText(w)),
    changeList(w),
  )
}

function pricesSection(d: BotDetail): HTMLElement {
  const state = ui.banhang!
  const channels = channelsOf(state.prices)
  const rows = priceRows(state.prices, ui.sanChannel)
  const count = (status: string) => rows.filter((r) => r.data.status === status).length
  return h(
    'section',
    { class: 'stack', 'data-key': 'san-prices' },
    pageHead('Giá và lãi', 'Các con số bot tính. Khi bật "Giữ kín giá và lãi", số chỉ hiện ở đây, không hiện trong chat.', state.updatedAt ? h('span', { class: 'muted small' }, `Cập nhật ${vnTime(Date.parse(state.updatedAt))}`) : null),
    d.form.settings.keepPricesPrivate === true ? null : callout('info', 'Đang hiện số trong chat', 'Bật "Giữ kín giá và lãi" ở Thiết lập nếu anh/chị muốn bot chỉ nói trạng thái và để số ở đây.'),
    h('div', { class: 'stats' }, stat(STATUS_LABEL.lo!, String(count('lo')), 'danger'), stat(STATUS_LABEL.mong!, String(count('mong')), 'warning'), stat(STATUS_LABEL.on!, String(count('on')), 'success')),
    channels.length > 1
      ? h('div', { class: 'actions', role: 'group', 'aria-label': 'Lọc theo kênh' }, ['all', ...channels].map((c) => h('button', { class: `btn btn-sm ${ui.sanChannel === c ? 'btn-brand' : 'btn-ghost'}`, onclick: () => patch({ sanChannel: c }) }, c === 'all' ? 'Mọi kênh' : (CHANNEL_LABEL[c] ?? c))))
      : null,
    rows.length
      ? h(
          'div',
          { class: 'stack' },
          rows.map((r) =>
            h(
              'div',
              { class: 'card san-price' },
              h('div', { class: 'actions' }, h('strong', null, r.sku), chip(STATUS_LABEL[String(r.data.status)] ?? 'Chưa rõ', STATUS_TONE[String(r.data.status)] ?? 'neutral'), r.channel ? chip(CHANNEL_LABEL[r.channel] ?? r.channel) : null),
              h('div', { class: 'san-cells' }, priceCells(r).map((c) => stat(c.label, c.value))),
              h('p', { class: 'muted small' }, `${r.question} · ${vnTime(Date.parse(r.at))}`),
              Array.isArray(r.data.unconfirmed) && r.data.unconfirmed.length ? h('p', { class: 'small' }, `Chưa xác nhận: ${(r.data.unconfirmed as string[]).join('; ')}`) : null,
            ),
          ),
        )
      : empty('list', 'Chưa có bảng giá', 'Nhờ bot tư vấn giá một mã; khi bật "Giữ kín giá và lãi", số hiện ở đây.'),
  )
}

export function banhangSanView(d: BotDetail): HTMLElement {
  const botId = d.bot.orcaBotId
  // Drawing asks nothing of the worker: the load starts when the tab is picked (`pickBotTab`). A load started from here would set `busy`,
  // which redraws at once, which would start it again, and the panel never leaves that loop to receive the worker's answer.
  if (!ui.banhang || ui.banhang.botId !== botId) return h('div', { class: 'page' }, empty('clock', 'Đang đọc Bán hàng sàn…', ui.error ?? 'Chờ một chút.'))
  const state = ui.banhang
  return h(
    'div',
    { class: 'page san-page' },
    pricesSection(d),
    h(
      'section',
      { class: 'stack', 'data-key': 'san-writes' },
      pageHead('Lệnh ghi sàn', 'Bot chỉ ghi lên sàn sau khi anh/chị đọc mã bên dưới cho bot. Mã cũng gửi vào Telegram của sếp.'),
      state.pending.length ? state.pending.map((w) => pendingCard(botId, w)) : empty('lock', 'Không có lệnh nào đang chờ', 'Khi bot chạy thử một lệnh ghi, bảng cũ → mới và mã xác nhận hiện ở đây.'),
      state.finished.length ? [h('h3', null, 'Đã chạy gần đây'), state.finished.map(finishedCard)] : null,
    ),
  )
}
