// Bot của tôi: one bot's page. Tabs Thiết lập, Ghi chú của tổ chức and Cập nhật, then the screens the template
// brings that the frame has (Tin nhắn, Báo cáo, Hội thoại; see views/registry.ts). A view the frame does not know yet shows
// "Cần cập nhật MauBots để xem màn hình này" in its place; the rest of the bot works.
import type { BotDetail } from '../protocol.ts'
import { currentRow } from './bot-row.ts'
import { botTile } from './bot-tile.ts'
import { botNotesView } from './bot-notes-view.ts'
import { botSetupView } from './bot-setup-view.ts'
import { botUpdateView } from './bot-update-view.ts'
import { h, icon } from './dom.ts'
import { callout, chip, empty } from './parts.ts'
import { pickBotTab, ui, type BotTab } from './state.ts'
import { VIEWS } from './views/registry.ts'

export const VIEW_NEEDS_UPDATE = 'Cần cập nhật MauBots để xem màn hình này'

const HEALTH: Record<BotDetail['bot']['health'], [string, string]> = { ok: ['Ổn', 'success'], attention: ['Cần xem', 'warning'], error: ['Mất bot trong Orca', 'danger'] }

function tabsFor(d: BotDetail): { id: BotTab; label: string; glyph: string; badge?: number }[] {
  return [
    { id: 'setup', label: 'Thiết lập', glyph: 'layers' },
    { id: 'notes', label: 'Ghi chú của tổ chức', glyph: 'book' },
    { id: 'update', label: 'Cập nhật', glyph: 'refresh', badge: d.conflicts.length },
    ...d.views.shown.map((v) => ({ id: `view:${v}` as BotTab, label: VIEWS[v]?.label ?? v, glyph: VIEWS[v]?.glyph ?? 'message' })),
    ...d.views.needsUpdate.map((v) => ({ id: `view:${v}` as BotTab, label: VIEWS[v]?.label ?? v, glyph: 'alert' })),
  ]
}

function body(d: BotDetail): HTMLElement {
  const tab = ui.botTab
  if (tab === 'setup') return botSetupView(d)
  if (tab === 'notes') return botNotesView(d)
  if (tab === 'update') return botUpdateView(d)
  const view = tab.slice('view:'.length)
  if (d.views.needsUpdate.includes(view)) return h('div', { class: 'page' }, callout('warning', VIEW_NEEDS_UPDATE, 'Bản MauBots này chưa có màn hình đó. Bot vẫn làm việc bình thường; cập nhật MauBots để xem.'))
  const def = VIEWS[view]
  return def ? def.render(d) : h('div', { class: 'page' }, empty('info', VIEW_NEEDS_UPDATE, view))
}

export function botView(): HTMLElement {
  const d = ui.detail
  if (!d) return h('div', { class: 'page' }, empty('bot', 'Đang mở bot…', ui.error ?? 'Chờ một chút.'))
  const [healthLabel, tone] = HEALTH[d.bot.health]
  if (!d.views.shown.includes(ui.botTab.replace('view:', '')) && !d.views.needsUpdate.includes(ui.botTab.replace('view:', '')) && ui.botTab.startsWith('view:')) ui.botTab = 'setup'
  return h(
    'div',
    { class: 'bot-page' },
    h('div', { class: 'bot-head' }, botTile(currentRow(ui.bots, d.bot), 36), h('div', { class: 'conn-name' }, h('strong', { class: 'truncate' }, d.bot.name), h('span', { class: 'muted small truncate' }, `${d.template.name} · bản ${d.bot.version}`)), chip(healthLabel, tone)),
    d.error && !d.views.needsUpdate.length ? callout('danger', 'Có vấn đề với bot này', d.error) : null,
    h('div', { class: 'tabs', role: 'tablist' }, tabsFor(d).map((t) => h('button', { class: `tab${ui.botTab === t.id ? ' on' : ''}`, role: 'tab', 'aria-selected': ui.botTab === t.id ? 'true' : 'false', onclick: () => pickBotTab(t.id) }, icon(t.glyph, 14), t.label, t.badge ? h('span', { class: 'badge' }, String(t.badge)) : null))),
    h('div', { class: 'scroll', 'data-key': `bot-${d.bot.orcaBotId}-${ui.botTab}` }, body(d)),
  )
}
