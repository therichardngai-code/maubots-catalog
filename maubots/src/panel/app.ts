// MauBots panel (an html panel). A rail on the left: Kết nối (the organization's shared connections), then "Bot của
// tôi" with one entry per installed bot and "Thêm bot", then Cửa hàng and Tài khoản. No
// build step: Orca transpiles these files when it loads them, so only relative imports and no @maubots/*
// packages.
import { botTile } from './bot-tile.ts'
import { addBotView } from './add-bot-view.ts'
import { botView } from './bots-view.ts'
import { connectionsView } from './connections-view.ts'
import { h, icon, mount } from './dom.ts'
import { accountView } from './account-view.ts'
import { storeView } from './store-view.ts'
import { openStudio, showBanner } from './studio-nav.ts'
import { wireStoreEvents } from './store-actions.ts'
import { onChange, patch, pickSection, rememberSection, start, ui, type Section } from './state.ts'

const style = document.createElement('link')
style.rel = 'stylesheet'
style.href = new URL('./panel.css', import.meta.url).href
document.head.appendChild(style)

/** A connection that needs the user's attention: refused credentials or an error. */
const connectAlert = () => Boolean(ui.connections?.some((c) => c.health.authError || c.health.ok === false || !c.hasToken))

function rail(section: Section): HTMLElement {
  const item = (value: Section, glyph: string | HTMLElement, label: string, opts: { dot?: boolean; beta?: boolean; botId?: string; on?: boolean } = {}) => {
    const on = opts.on ?? section === value
    return h(
      'button',
      { class: `rail-item${on ? ' on' : ''}`, 'aria-current': on ? 'page' : null, title: label, onclick: () => pickSection(value, opts.botId ?? null) },
      h('span', { class: 'rail-icon' }, typeof glyph === 'string' ? icon(glyph, 18) : glyph, opts.dot ? h('span', { class: 'rail-dot', 'aria-label': 'Cần xem' }) : null),
      h('span', { class: 'rail-label' }, label, opts.beta ? h('span', { class: 'beta' }, 'thử') : null),
    )
  }
  return h(
    'nav',
    { class: 'rail', 'aria-label': 'MauBots' },
    h('div', { class: 'rail-brand' }, h('span', { class: 'brand-mark' }, icon('sparkles', 16)), h('strong', { class: 'rail-label' }, 'MauBots')),
    item('connect', 'plug', 'Kết nối', { dot: connectAlert() }),
    h('span', { class: 'rail-group rail-label' }, 'Bot của tôi'),
    ...ui.bots.map((b) => item('bot', botTile(b, 20), b.name, { botId: b.orcaBotId, on: section === 'bot' && ui.botId === b.orcaBotId, dot: b.health !== 'ok' })),
    item('add', 'layers', 'Thêm bot'),
    ...(ui.bots.some((b) => b.views.includes('dung-video')) ? [h('button', { class: 'rail-item', title: 'Xưởng Video', onclick: () => { patch({ show: null }); openStudio() } }, h('span', { class: 'rail-icon' }, icon('film', 18), ui.show ? h('span', { class: 'rail-dot', 'aria-label': 'Có bản dựng mới' }) : null), h('span', { class: 'rail-label' }, 'Xưởng Video'))] : []),
    h('span', { class: 'rail-group rail-label' }, 'Tổ chức'),
    item('store', 'package', 'Cửa hàng', { dot: Boolean(ui.frameNotice) }),
    item('account', 'user', 'Tài khoản'),
    h('span', { class: 'rail-fill' }),
    ui.busy ? h('span', { class: 'spinner rail-spinner', 'aria-label': 'Đang xử lý' }) : null,
  )
}

function page(section: Section): Node {
  switch (section) {
    case 'bot':
      return botView()
    case 'add':
      return addBotView()
    case 'store':
      return storeView()
    case 'account':
      return accountView()
    default:
      return connectionsView()
  }
}

function view(): Node {
  const section = ui.section
  return h(
    'div',
    { class: 'app' },
    rail(section),
    h(
      'main',
      { class: 'app-body' },
      ui.error
        ? h('div', { class: 'toast' }, icon('alert', 16), h('span', null, ui.error), h('button', { class: 'icon-btn', 'aria-label': 'Đóng', onclick: () => patch({ error: null }) }, icon('x', 14)))
        : null,
      ui.notice
        ? h('div', { class: 'toast toast-notice' }, icon('info', 16), h('span', { class: 'notice-text' }, ui.notice), h('button', { class: 'icon-btn', 'aria-label': 'Đóng', onclick: () => patch({ notice: null }) }, icon('x', 14)))
        : null,
      ui.show && !(section === 'bot' && ui.botTab === 'view:dung-video')
        ? h('div', { class: 'toast toast-notice' }, icon('film', 16), h('span', { class: 'notice-text' }, showBanner(ui.show)), h('button', { class: 'btn btn-brand btn-sm', onclick: () => { patch({ show: null }); openStudio() } }, 'Mở Xưởng Video'), h('button', { class: 'icon-btn', 'aria-label': 'Đóng', onclick: () => patch({ show: null }) }, icon('x', 14)))
        : null,
      page(section),
    ),
  )
}

rememberSection()
const root = document.getElementById('root') ?? document.body.appendChild(document.createElement('div'))
onChange(mount(root, view))
void start()
wireStoreEvents()
