// Trợ lý CSKH, Hội thoại: one bot's support inbox. Conversations on the left, the chat with the bot's draft in
// the middle, the customer and their orders on the right. The panel's width decides the layout
// (panel.css): three columns when wide, the customer as a drawer when medium, one column when narrow.
import type { BotDetail, BriefTone, CskhState, CskhThread } from '../../protocol.ts'
import { h, icon, type Child } from '../dom.ts'
import { chip } from '../parts.ts'
import { briefNow, copyText, loadThread, openConversation, patch, ui } from '../state.ts'

const SENTIMENT: Record<string, string> = { calm: 'Bình tĩnh', frustrated: 'Khó chịu', angry: 'Tức giận' }
const SEVERITY: Record<string, [string, string]> = { high: ['Nghiêm trọng', 'danger'], medium: ['Trung bình', 'warning'], low: ['Nhẹ', 'neutral'] }
const VERDICT: Record<BriefTone, string> = { risk: 'danger', opportunity: 'success', info: 'info' }
const SIGNAL: Record<string, string> = { frustration: 'Bực bội', urgency: 'Gấp', churn_risk: 'Nguy cơ bỏ mua', loyalty: 'Gắn bó' }
const REPLY_TONE: Record<string, string> = { empathetic: 'Đồng cảm', concise: 'Ngắn gọn', formal: 'Trang trọng' }
const ORDER_TONE: Record<string, string> = {
  'Thành công': 'success',
  'Đang chuyển': 'info',
  'Đã xác nhận': 'info',
  'Đơn mới': 'info',
  'Thất bại': 'warning',
  'Đang chuyển hoàn': 'warning',
  'Hết hàng': 'warning',
  'Khách hủy': 'neutral',
  'Hệ thống hủy': 'neutral',
  'Đã chuyển hoàn': 'neutral',
}

const dayOf = (at: string) => `${at.slice(8, 10)}/${at.slice(5, 7)}`
const timeOf = (at: string) => `${at.slice(11, 16)} ${dayOf(at)}`
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}+/gu, '').replace(/[đĐ]/g, 'd').toLowerCase()
/** "10.010.000đ" → "10 tr", so the stat fits a narrow column; the full amount is the tooltip. */
const compactVnd = (amount: string) => {
  const n = Number(amount.replace(/\D/g, ''))
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace('.0', '').replace('.', ',')} tỷ`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.0', '').replace('.', ',')} tr`
  return amount
}
const hue = (name: string) => [...name].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 360, 7)

function avatar(name: string, size: 'sm' | 'md' | 'lg' = 'md'): HTMLElement {
  return h('span', { class: `avatar avatar-${size}`, style: { '--h': String(hue(name)) } }, name.trim().charAt(0).toUpperCase() || '?')
}

const NO_ORDERS = 'chưa ghép được đơn'

function inboxList(c: CskhState, current: string | null): HTMLElement {
  const q = fold(ui.query.trim())
  const waiting = c.conversations.filter((r) => !c.briefs[r.id]).length
  const rows = c.conversations.filter(
    (r) =>
      (ui.page === 'all' || r.page === ui.page) &&
      (ui.filter === 'all' || (ui.filter === 'draft' ? Boolean(c.briefs[r.id]) : !c.briefs[r.id])) &&
      (!q || fold(`${r.title} ${r.preview}`).includes(q)),
  )
  const filters: [typeof ui.filter, string][] = [
    ['all', 'Tất cả'],
    ['waiting', 'Chưa soạn'],
    ['draft', 'Có nháp'],
  ]
  return h(
    'section',
    { class: 'col col-list' },
    h(
      'div',
      { class: 'list-head' },
      h('div', { class: 'list-title' }, h('strong', null, 'Tin nhắn khách'), h('span', { class: 'muted' }, ` · ${waiting} chưa soạn`)),
      h(
        'label',
        { class: 'search' },
        icon('search', 15),
        h('input', {
          type: 'search',
          placeholder: 'Tìm khách, nội dung',
          'aria-label': 'Tìm khách, nội dung',
          value: ui.query,
          'data-key': 'cskh-query',
          oninput: (e: Event) => patch({ query: (e.target as HTMLInputElement).value }),
        }),
      ),
      c.pages.length > 1
        ? h(
            'select',
            { class: 'select', 'aria-label': 'Page', 'data-key': 'cskh-page', onchange: (e: Event) => patch({ page: (e.target as HTMLSelectElement).value }) },
            h('option', { value: 'all', selected: ui.page === 'all' }, 'Mọi page'),
            c.pages.map((label) => h('option', { value: label, selected: ui.page === label }, label)),
          )
        : null,
      h(
        'div',
        { class: 'pills', role: 'tablist' },
        filters.map(([value, label]) =>
          h('button', { class: `pill${ui.filter === value ? ' on' : ''}`, role: 'tab', 'aria-selected': String(ui.filter === value), onclick: () => patch({ filter: value }) }, label),
        ),
      ),
    ),
    h(
      'div',
      { class: 'list-scroll', 'data-key': 'cskh-list' },
      rows.length
        ? rows.map((r) => {
            const status = c.running === r.id ? chip('Đang soạn', 'brand', 'sparkles') : c.briefs[r.id] ? chip('Có nháp', 'brand', 'pen') : null
            return h(
              'button',
              { class: `conv${r.id === current ? ' current' : ''}`, onclick: () => openConversation(c.botId, r.id) },
              avatar(r.title),
              h(
                'span',
                { class: 'conv-body' },
                h('span', { class: 'conv-top' }, h('strong', { class: 'truncate' }, r.title), h('span', { class: 'muted small' }, dayOf(r.at))),
                h('span', { class: 'conv-preview truncate' }, r.preview),
                h('span', { class: 'conv-meta' }, h('span', { class: 'muted small truncate' }, r.page), r.phoneKnown ? chip(`đã ghép đơn · ${r.orderCount}`, r.orderCount ? 'success' : 'neutral') : chip(NO_ORDERS, 'warning'), status),
              ),
            )
          })
        : h('p', { class: 'empty-line' }, c.conversations.length ? 'Không có hội thoại nào khớp.' : 'Chưa có hội thoại. Page cần được đọc xong lần đầu.'),
    ),
  )
}

function composer(c: CskhState, t: CskhThread): HTMLElement {
  const result = c.briefs[t.id]
  const running = c.running === t.id
  const botName = c.botName
  if (running) {
    return h(
      'div',
      { class: 'composer' },
      h('div', { class: 'composer-head' }, h('span', { class: 'composer-title' }, icon('sparkles', 14), `${botName} đang soạn nháp…`)),
      h('div', { class: 'skeleton' }, h('span', null), h('span', null), h('span', { class: 'short' })),
    )
  }
  const busy = ui.busy || Boolean(c.running)
  if (!result || !result.briefing.suggestedReplies.length) {
    return h(
      'div',
      { class: 'composer composer-empty' },
      h('div', { class: 'composer-title' }, icon('sparkles', 14), 'Bot chưa soạn nháp cho hội thoại này'),
      h('p', { class: 'muted small' }, 'Bot đọc hội thoại, hồ sơ khách, đơn hàng và ghi chú của tổ chức, rồi soạn sẵn câu trả lời để bạn xem và gửi.'),
      h('div', { class: 'composer-actions' }, h('button', { class: 'btn btn-brand', disabled: busy, onclick: () => briefNow(c.botId, t.id) }, icon('pen', 14), 'Bot soạn')),
    )
  }
  const replies = result.briefing.suggestedReplies
  const index = Math.min(ui.draftIndex, replies.length - 1)
  const key = `${t.id}:${index}`
  const text = ui.edits[key] ?? replies[index]!.text
  return h(
    'div',
    { class: 'composer' },
    h(
      'div',
      { class: 'composer-head' },
      h('span', { class: 'composer-title' }, icon('sparkles', 14), `Nháp của ${botName}`),
      h('span', { class: 'muted small' }, `soạn trong ${Math.round(result.elapsedMs / 1000)} giây`),
    ),
    h(
      'div',
      { class: 'pills' },
      replies.map((r, i) => h('button', { class: `pill${i === index ? ' on' : ''}`, onclick: () => patch({ draftIndex: i, copied: null }) }, REPLY_TONE[r.tone] ?? r.tone)),
    ),
    h('textarea', {
      class: 'draft',
      rows: 4,
      'aria-label': 'Nháp trả lời',
      'data-key': `draft-${key}`,
      value: text,
      oninput: (e: Event) => {
        ui.edits[key] = (e.target as HTMLTextAreaElement).value
      },
    }),
    h(
      'div',
      { class: 'composer-actions' },
      h('button', { class: 'btn btn-ghost', disabled: busy, onclick: () => briefNow(c.botId, t.id) }, icon('refresh', 14), 'Soạn lại'),
      h(
        'button',
        { class: 'btn btn-brand', disabled: ui.busy, onclick: () => copyText(ui.edits[key] ?? replies[index]!.text) },
        icon(ui.copied === text ? 'check' : 'copy', 14),
        ui.copied === text ? 'Đã chép, dán vào kênh để gửi' : 'Chép để gửi',
      ),
    ),
  )
}

function chatColumn(c: CskhState, t: CskhThread): HTMLElement {
  return h(
    'section',
    { class: 'col col-chat' },
    h(
      'header',
      { class: 'chat-head' },
      h('button', { class: 'icon-btn back', 'aria-label': 'Danh sách', onclick: () => patch({ view: 'list' }) }, icon('back', 18)),
      avatar(t.title),
      h('div', { class: 'chat-who' }, h('strong', { class: 'truncate' }, t.title), h('span', { class: 'muted small truncate' }, `${t.page} · ${t.messages.length} tin`)),
      h(
        'div',
        { class: 'mode', title: 'Bản này chỉ có chế độ Bot soạn: bot soạn nháp, bạn gửi.' },
        h('span', { class: 'mode-item off' }, icon('bot', 14), 'Bot trả lời'),
        h('span', { class: 'mode-item on' }, icon('pen', 14), 'Bot soạn'),
        h('span', { class: 'mode-item off' }, icon('user', 14), 'Tôi trả lời'),
      ),
      h('button', { class: 'icon-btn info-toggle', 'aria-label': 'Thông tin khách', onclick: () => patch({ info: !ui.info }) }, icon('info', 18)),
    ),
    h(
      'div',
      { class: 'chat-scroll', 'data-key': `chat-${t.id}` },
      h('div', { class: 'day-sep' }, h('span', null, dayOf(t.at))),
      t.messages.map((m, i) =>
        h(
          'div',
          { class: `msg ${m.role === 'operator' ? 'out' : 'in'}` },
          h('div', { class: 'bubble' }, m.text),
          i === t.messages.length - 1 ? h('div', { class: 'msg-meta' }, `${m.role === 'operator' ? 'Tổ chức' : t.title} · ${timeOf(m.at)}`) : null,
        ),
      ),
      c.error ? h('div', { class: 'callout callout-danger' }, icon('alert', 16), h('div', null, h('strong', null, 'Chưa soạn được'), h('p', null, c.error))) : null,
    ),
    composer(c, t),
    h('div', { class: 'notice' }, icon('lock', 14), 'Bot không gửi gì cho khách. Nháp xem, sửa và chép được; dán vào khung chat của kênh để gửi.'),
  )
}

function section(glyph: string, title: string, aside: Child, ...body: Child[]): HTMLElement {
  return h('div', { class: 'info-section' }, h('div', { class: 'info-head' }, h('span', { class: 'info-title' }, icon(glyph, 15), title), aside ? h('span', { class: 'muted small' }, aside) : null), ...body)
}

function customerColumn(c: CskhState, t: CskhThread): HTMLElement {
  const b = c.briefs[t.id]?.briefing ?? null
  const sev = b ? (SEVERITY[b.issue.severity] ?? SEVERITY.medium!) : null
  const orders = b?.purchases.length
    ? b.purchases.map((p) => ({ id: p.orderId, label: p.label, status: p.status, total: p.total, date: '', note: p.note }))
    : t.orders.map((o) => ({ ...o, note: '' }))
  return h(
    'aside',
    { class: 'col col-info', 'data-key': `info-${t.id}` },
    h(
      'div',
      { class: 'info-top' },
      avatar(t.title, 'lg'),
      h('div', { class: 'chat-who' }, h('strong', { class: 'truncate' }, t.customer.name || t.title), h('span', { class: 'muted small' }, t.page)),
      h('button', { class: 'icon-btn drawer-close', 'aria-label': 'Đóng', onclick: () => patch({ info: false }) }, icon('x', 16)),
    ),
    h(
      'div',
      { class: 'stats' },
      [
        [String(t.customer.orderCount), 'đơn', ''],
        [compactVnd(t.customer.spent), 'tổng chi', t.customer.spent],
        [t.customer.firstOrder ? `${t.customer.firstOrder.slice(5, 7)}/${t.customer.firstOrder.slice(0, 4)}` : '–', 'đơn đầu', ''],
      ].map(([v, l, full]) => h('div', { class: 'stat', title: full || null }, h('strong', null, v), h('span', { class: 'muted small' }, l))),
    ),
    h(
      'div',
      { class: 'chips' },
      t.customer.phoneKnown ? chip('đã ghép đơn', 'success') : chip(NO_ORDERS, 'warning'),
      b ? chip(SENTIMENT[b.customer.sentiment] ?? b.customer.sentiment, b.customer.sentiment === 'calm' ? 'neutral' : 'warning') : null,
      b ? b.customer.tags.map((tag) => chip(tag)) : null,
    ),
    t.flag ? h('p', { class: 'small muted' }, `${t.flag}: chat này chưa có số điện thoại, nên chưa tìm được đơn. Hỏi khách số đã đặt hàng.`) : null,
    section(
      'user',
      'Trợ lý phụ trách',
      c.running === t.id ? 'đang soạn nháp' : b ? 'đã soạn nháp' : 'chờ soạn',
      h('p', { class: 'small' }, h('strong', null, c.botName), ' đọc hội thoại và soạn nháp; bạn xem rồi gửi.'),
      b?.customer.verdict
        ? h('div', { class: `callout callout-${VERDICT[b.customer.verdict.tone]}` }, h('div', null, h('strong', null, b.customer.verdict.title), h('p', null, b.customer.verdict.detail)))
        : null,
      b?.customer.summary ? h('p', { class: 'small' }, b.customer.summary) : null,
      b?.customer.signals.length
        ? h(
            'div',
            { class: 'signals' },
            b.customer.signals.map((sg) =>
              h(
                'div',
                { class: 'signal', title: sg.reason },
                h('div', { class: 'signal-top' }, h('span', { class: 'small' }, SIGNAL[sg.key] ?? sg.key), h('span', { class: 'small muted' }, String(sg.score))),
                h('div', { class: 'bar' }, h('span', { style: { width: `${sg.score}%` }, class: sg.score >= 70 ? 'hot' : sg.score >= 40 ? 'warm' : '' })),
              ),
            ),
          )
        : null,
    ),
    b
      ? section(
          'alert',
          'Vấn đề',
          sev ? chip(sev[0], sev[1]) : null,
          h('p', { class: 'small strong' }, b.issue.title),
          b.issue.evidence.length ? h('ul', { class: 'evidence' }, b.issue.evidence.map((e) => h('li', null, e))) : null,
        )
      : null,
    b?.matchedKnowledge.length
      ? section(
          'book',
          'Theo ghi chú của tổ chức',
          `${b.matchedKnowledge.length} mục`,
          b.matchedKnowledge.map((m) =>
            h(
              'details',
              { class: 'case' },
              h('summary', null, h('span', { class: 'case-title' }, m.title || m.file), chip(m.similarity === 'strong' ? 'Đúng ý' : 'Một phần', m.similarity === 'strong' ? 'success' : 'neutral')),
              h('p', { class: 'small muted' }, m.file),
              h('p', { class: 'small' }, m.why),
              m.steps.length ? h('ol', { class: 'steps' }, m.steps.map((st) => h('li', null, st))) : null,
            ),
          ),
        )
      : null,
    b?.nextActions.length
      ? section(
          'list',
          'Việc cần làm',
          null,
          h('ul', { class: 'todo' }, b.nextActions.map((a) => h('li', null, h('span', { class: 'todo-box' }), h('span', null, h('strong', null, a.label), h('span', { class: 'muted' }, ` · ${a.detail}`))))),
        )
      : null,
    section(
      'package',
      'Đơn hàng',
      `${orders.length} đơn`,
      orders.length
        ? orders.map((o) =>
            h(
              'div',
              { class: `order${b && o.id === b.issue.orderId ? ' order-hot' : ''}` },
              h('div', { class: 'order-top' }, h('span', { class: 'small strong truncate' }, o.label), chip(o.status, ORDER_TONE[o.status] ?? 'neutral')),
              h('span', { class: 'muted small' }, [o.total, o.date ? dayOf(`${o.date}T`) : '', b && o.id === b.issue.orderId ? 'đang khiếu nại' : ''].filter(Boolean).join(' · ')),
              o.note ? h('p', { class: 'small' }, o.note) : null,
            ),
          )
        : h('p', { class: 'muted small' }, t.customer.phoneKnown ? 'Khách chưa có đơn nào trong Nhanh.' : NO_ORDERS),
    ),
    b?.dropped.length ? h('p', { class: 'muted small' }, `Bỏ ${b.dropped.length} mã bot nêu mà không có trong dữ liệu.`) : null,
  )
}

export function cskhInboxView(d: BotDetail): HTMLElement {
  const c = ui.cskh?.botId === d.bot.orcaBotId ? ui.cskh : null
  if (!c) return h('p', { class: 'empty-line' }, ui.error ?? 'Đang đọc hội thoại…')
  const id = ui.conversation ?? c.conversations[0]?.id ?? null
  if (id && ui.thread?.id !== id && ui.threadTried !== id) void loadThread(c.botId, id)
  const t = ui.thread && ui.thread.id === id ? ui.thread : null
  return h(
    'div',
    { class: 'cskh' },
    h(
      'div',
      { class: 'inbox', 'data-view': ui.view, 'data-info': String(ui.info) },
      inboxList(c, id),
      t ? chatColumn(c, t) : null,
      t ? customerColumn(c, t) : null,
    ),
  )
}
