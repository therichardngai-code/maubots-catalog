// Kết nối sàn: the card of a bot whose template names `marketplace`, one block per provider (Quantri360 for Shopee and TikTok Shop, the shop's
// own Lazada app). Each shows its status line, what to do when it failed, and a "Gỡ". A saved key or token is never shown again: the card
// shows the last four characters. Nothing typed here is kept after it is saved.
import type { BotDetail, MarketErrorView, MarketProviderView } from '../protocol.ts'
import { h } from './dom.ts'
import { callout, card, chip, field, input, vnTime } from './parts.ts'
import { checkMarket, removeMarket, saveMarket, sendLazadaCode, ui } from './state.ts'
import { openExternal } from './store-actions.ts'

const CHANNEL = { shopee: 'Shopee', tiktok: 'TikTok Shop', lazada: 'Lazada' } as const

/** The words under a failed check: the message and its step; an IP refusal says which IP to add. */
export function errorLines(e: MarketErrorView): string {
  if (e.code === 'ip_not_allowed' && e.sourceIp) return `Khoá Quantri360 đang giới hạn IP. Máy này gọi từ IP ${e.sourceIp}: mở Quantri360 › Quản lý API, thêm IP đó vào danh sách IP của khoá, rồi bấm Kiểm tra lại.`
  return `${e.message} ${e.next}`.trim()
}

function status(p: MarketProviderView): [string, string] {
  if (p.error) return ['Lỗi', 'danger']
  if (p.connected) return ['Đã nối', 'success']
  return p.saved ? ['Đã lưu, chưa nối', 'warning'] : ['Chưa nối', 'neutral']
}

function shops(p: MarketProviderView): HTMLElement | null {
  if (!p.shops.length) return null
  return h('div', { class: 'stack' }, p.shops.map((s) => h('div', { class: 'row-item' }, h('span', { class: 'group-body' }, h('strong', { class: 'truncate' }, `${CHANNEL[s.channel]} · mã shop ${s.marketId}`), s.name ? h('span', { class: 'muted small' }, s.name) : null))))
}

function q360Block(p: MarketProviderView): HTMLElement {
  const [text, tone] = status(p)
  return h(
    'div',
    { class: 'stack', 'data-key': 'market-q360' },
    h('div', { class: 'actions' }, h('strong', null, 'Quantri360 (Shopee, TikTok Shop)'), chip(text, tone)),
    p.last4 ? h('p', { class: 'muted small' }, `Khoá đã lưu, kết thúc bằng ${p.last4}. ${p.checkedAt ? `Kiểm tra lúc ${vnTime(p.checkedAt)}.` : ''}`) : null,
    p.error ? callout('danger', 'Quantri360 chưa dùng được', errorLines(p.error)) : null,
    shops(p),
    field('Khoá Quantri360', input('market-q360', ui.market.q360Key, (v) => (ui.market.q360Key = v), { type: 'password', autocomplete: 'off', placeholder: p.saved ? 'Dán khoá mới để thay' : 'q360_live_…' }), 'Tạo ở Quantri360 › Quản lý API; khoá chỉ hiện một lần.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || !ui.market.q360Key.trim(), onclick: () => void saveMarket('q360') }, 'Lưu và kiểm tra'), p.saved ? h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => void checkMarket('q360') }, 'Kiểm tra lại') : null, p.saved ? h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => void removeMarket('q360') }, 'Gỡ') : null),
  )
}

function lazadaBlock(p: MarketProviderView): HTMLElement {
  const [text, tone] = status(p)
  return h(
    'div',
    { class: 'stack', 'data-key': 'market-lazada' },
    h('div', { class: 'actions' }, h('strong', null, 'Lazada (ứng dụng của shop)'), chip(text, tone)),
    p.last4 ? h('p', { class: 'muted small' }, `App Key đã lưu, kết thúc bằng ${p.last4}.${p.tokenExpiresAt ? ` Token dùng tới ${vnTime(p.tokenExpiresAt)}; MauBots tự làm mới.` : ''}`) : null,
    p.error ? callout('danger', 'Lazada chưa dùng được', errorLines(p.error)) : null,
    shops(p),
    field('App Key', input('market-appkey', ui.market.appKey, (v) => (ui.market.appKey = v), { autocomplete: 'off', placeholder: p.saved ? 'Nhập để thay' : '' })),
    field('App Secret', input('market-appsecret', ui.market.appSecret, (v) => (ui.market.appSecret = v), { type: 'password', autocomplete: 'off', placeholder: p.saved ? 'Nhập để thay' : '' })),
    h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || !ui.market.appKey.trim() || !ui.market.appSecret.trim(), onclick: () => void saveMarket('lazada') }, 'Lưu')),
    p.authorizeUrl
      ? h(
          'div',
          { class: 'stack' },
          h('p', { class: 'muted small' }, 'Đăng ký địa chỉ gọi lại https://maubots.com/ket-noi/lazada cho ứng dụng, rồi mở trang cho phép, đăng nhập bằng tài khoản người bán và đồng ý. Trang MauBots hiện một mã dùng một lần.'),
          h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => openExternal(p.authorizeUrl!) }, 'Mở trang cho phép của Lazada')),
          field('Mã từ trang MauBots', input('market-code', ui.market.code, (v) => (ui.market.code = v), { autocomplete: 'off' })),
          h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || !ui.market.code.trim(), onclick: () => void sendLazadaCode() }, 'Nối'), p.connected ? h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => void checkMarket('lazada') }, 'Kiểm tra lại') : null),
        )
      : null,
    p.saved ? h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => void removeMarket('lazada') }, 'Gỡ')) : null,
  )
}

export function marketCard(d: BotDetail): HTMLElement | null {
  if (!d.market) return null
  return card('plug', 'Kết nối sàn', 'Khoá và token nằm trên máy này; MauBots không gửi chúng đi đâu ngoài chính sàn hoặc Quantri360.', q360Block(d.market.q360), lazadaBlock(d.market.lazada))
}
