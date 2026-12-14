// The actions behind Cửa hàng and Tài khoản: sign in, trial, buy (the code sheet and the QR sheet), download a template,
// update or roll back a bot, update MauBots. Every one asks the worker; the worker's events keep the state current.
import type { OrderPanelView, StoreItemView } from '../protocol.ts'
import { patch, request, run, ui } from './state.ts'

const ORDER_POLL_MS = 30_000
let orderTimer: ReturnType<typeof setInterval> | null = null
const stopPolling = () => {
  if (orderTimer) clearInterval(orderTimer)
  orderTimer = null
}

export const vnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')} đ`
export const vnDate = (iso: string) => new Date(iso).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })

/** Asks for the license and the store once, and listens to the worker's events. Called once when the panel opens. */
export function wireStoreEvents(): void {
  orca.plugin.on('license.changed', (license) => patch({ license, ...(ui.store ? { store: { ...ui.store, license } } : {}) }))
  orca.plugin.on('store.changed', () => void loadStore({ renew: false }))
  orca.plugin.on('frame.updateAvailable', ({ notice }) => patch({ frameNotice: notice }))
  void request('license.state').then((license) => patch({ license })).catch(() => undefined)
  void loadStore()
}

/** Reads the store. It renews the lease first, except for a reload the worker's own `store.changed` asks for: that event follows a renewal. */
export async function loadStore(opts: { renew?: boolean } = {}): Promise<void> {
  try {
    const store = await request('store.catalog', opts.renew === false ? { renew: false } : {})
    patch({ store, license: store.license, frameNotice: store.frameUpdate })
  } catch (e) {
    patch({ error: e instanceof Error ? e.message : String(e) })
  }
}

export function openExternal(url: string): void {
  void orca.shell?.openExternal(url)?.then((r) => {
    if (!r.opened) patch({ notice: `Không mở được trình duyệt. Mở tay: ${url}` })
  })
}

// ---- Tài khoản ----------------------------------------------------------------------------------

export async function signIn(): Promise<void> {
  const license = await run(() => request('license.signIn'))
  if (license) patch({ license })
}
export async function cancelSignIn(): Promise<void> {
  const license = await run(() => request('license.cancelSignIn'))
  if (license) patch({ license })
}
export async function activateKey(): Promise<void> {
  const key = ui.keyDraft.trim()
  if (!key) return
  const license = await run(() => request('license.activateKey', { key }))
  if (license) patch({ license, keyDraft: '' })
}
export function askRelease(on: boolean): void {
  patch({ askRelease: on })
}
export async function releaseThisComputer(): Promise<void> {
  patch({ askRelease: false })
  const license = await run(() => request('license.release'))
  if (license) patch({ license })
  await loadStore()
}

// ---- Cửa hàng -----------------------------------------------------------------------------------

export async function startTrial(product: string): Promise<void> {
  const store = await run(() => request('store.trial', { product }))
  if (store) patch({ store, license: store.license })
}

export async function downloadTemplate(product: string): Promise<void> {
  const done = await run(() => request('templates.download', { product }))
  if (!done) return
  const templates = await request('templates.list').catch(() => null)
  patch({ downloaded: [...new Set([...ui.downloaded, product])], notice: `Đã tải ${done.product} bản ${done.version}. Cài vào bot ở trang Thêm bot.`, ...(templates ? { templates: templates.templates, templateProblems: templates.problems } : {}) })
}

export function openCodeSheet(item: StoreItemView): void {
  patch({ sheet: { kind: 'code', item, promo: '' } })
}
export function closeSheet(): void {
  stopPolling()
  patch({ sheet: null })
  void loadStore()
}

export async function createOrder(): Promise<void> {
  const sheet = ui.sheet
  if (sheet?.kind !== 'code') return
  const order = await run(() => request('store.order', { item: sheet.item.id, promoCode: sheet.promo.trim() || undefined }))
  if (!order) return
  patch({ sheet: { kind: 'qr', order, paid: false } })
  stopPolling()
  orderTimer = setInterval(() => void checkOrder(), ORDER_POLL_MS)
}

/** Reads the order; once the owner confirmed the transfer the sheet says so and the lease already holds the template. */
export async function checkOrder(): Promise<void> {
  const sheet = ui.sheet
  if (sheet?.kind !== 'qr') return
  try {
    const r = await request('store.orderStatus', { orderId: sheet.order.orderId })
    const order: OrderPanelView = { ...sheet.order, status: r.status, paidAt: r.paidAt }
    patch({ sheet: { kind: 'qr', order, paid: r.paid } })
    if (r.paid || r.status === 'expired' || r.status === 'cancelled') stopPolling()
    if (r.paid) await loadStore()
  } catch (e) {
    patch({ error: e instanceof Error ? e.message : String(e) })
  }
}

// ---- Cập nhật -----------------------------------------------------------------------------------

export async function updateBot(botId: string, version: string): Promise<void> {
  const detail = await run(() => request('bot.update', { botId, version }))
  if (detail) patch({ detail })
}
export async function rollbackBot(botId: string): Promise<void> {
  const detail = await run(() => request('bot.rollback', { botId }))
  if (detail) patch({ detail })
}

export async function updateFrame(): Promise<void> {
  patch({ frameApproval: null })
  const done = await run(() => request('frame.update'))
  if (!done) return
  if (done.via === 'approval') patch({ frameApproval: { version: done.version } })
  else patch({ notice: `MauBots đang cập nhật lên bản ${done.version}. Orca sẽ tải lại khung.` })
}

/** "Cho phép và cập nhật": the update that asked for more access, approved. */
export async function approveFrame(): Promise<void> {
  const done = await run(() => request('frame.approve'))
  if (!done) return
  patch({ frameApproval: null, notice: `MauBots đang cập nhật lên bản ${done.version}. Orca sẽ tải lại khung.` })
}
