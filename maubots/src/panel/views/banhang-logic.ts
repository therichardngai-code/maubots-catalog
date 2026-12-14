// What the Bán hàng sàn screen decides, with no DOM: the order and filter of the price table, how an amount, a % and a change read, how long
// a code has left, and the words for a batch's state. The screen is the owner's own, so amounts show here (they never go to chat).
import type { BanhangChangeRow, BanhangPriceRow, BanhangWriteView } from '../../protocol.ts'

/** Status of a price answer, worst first: loss, thin, room. Anything else after. */
export const STATUS_ORDER = ['lo', 'mong', 'on'] as const
export const STATUS_LABEL: Record<string, string> = { lo: 'Lỗ', mong: 'Mỏng', on: 'Có dư địa' }
export const STATUS_TONE: Record<string, string> = { lo: 'danger', mong: 'warning', on: 'success' }

export const CHANNEL_LABEL: Record<string, string> = { shopee: 'Shopee', tiktok: 'TikTok Shop', lazada: 'Lazada', website: 'Website' }
export const KIND_LABEL: Record<string, string> = { price: 'Giá', content: 'Nội dung', images: 'Ảnh', attributes: 'Thuộc tính', show: 'Hiện tin', hide: 'Ẩn tin' }

export const vnd = (n: unknown): string => (typeof n === 'number' && Number.isFinite(n) ? `${Math.round(n).toLocaleString('vi-VN')}đ` : '—')
export const pct = (n: unknown): string => (typeof n === 'number' && Number.isFinite(n) ? `${n.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '—')

const rank = (status: unknown) => {
  const i = STATUS_ORDER.indexOf(status as never)
  return i < 0 ? STATUS_ORDER.length : i
}

/** The "Giá và lãi" rows of the price tool, worst status first then newest; other kinds of row follow. */
export function priceRows(rows: BanhangPriceRow[], channel: string): BanhangPriceRow[] {
  return rows
    .filter((r) => r.kind === 'price' && (channel === 'all' || r.channel === channel))
    .sort((a, b) => rank(a.data.status) - rank(b.data.status) || b.at.localeCompare(a.at) || a.sku.localeCompare(b.sku))
}

/** The channels the table has rows for, for the filter. */
export const channelsOf = (rows: BanhangPriceRow[]): string[] => [...new Set(rows.filter((r) => r.kind === 'price' && r.channel).map((r) => r.channel as string))].sort()

/** The money columns of one row, as the screen shows them: current, list price, %, break-even, suggested, profit. */
export function priceCells(row: BanhangPriceRow): { label: string; value: string }[] {
  const d = row.data
  const profit = d.profit as { amount?: unknown; pct?: unknown } | null
  return [
    { label: 'Giá hiện tại', value: vnd(d.price) },
    { label: 'Giá gạch', value: vnd(d.listPrice) },
    { label: '% giảm', value: pct(d.discountPct) },
    { label: 'Hoà vốn', value: vnd(d.breakEven) },
    { label: 'Giá đề xuất', value: vnd(d.suggested) },
    { label: 'Lãi', value: profit && typeof profit.amount === 'number' ? `${profit.amount >= 0 ? '+' : ''}${vnd(profit.amount)} (${pct(profit.pct)})` : '—' },
  ]
}

/** One change of a batch: a price as "720.000đ → 700.000đ", anything else shortened. */
export function changeText(c: BanhangChangeRow): string {
  const show = (v: unknown) => (c.field === 'price' || c.field === 'listPrice' ? vnd(v) : v === null || v === undefined || v === '' ? '—' : typeof v === 'string' ? (v.length > 60 ? `${v.slice(0, 57)}…` : v) : Array.isArray(v) ? `${v.length} mục` : String(v))
  return `${show(c.old)} → ${show(c.new)}`
}

export const FIELD_LABEL: Record<string, string> = { price: 'Giá', listPrice: 'Giá gạch', name: 'Tên', description: 'Mô tả', images: 'Ảnh', attributes: 'Thuộc tính', status: 'Trạng thái' }

export function writeTitle(w: BanhangWriteView): string {
  return `${KIND_LABEL[w.kind] ?? w.kind} · ${CHANNEL_LABEL[w.channel] ?? w.channel} · ${w.changes.length} thay đổi`
}

/** "còn 25 phút", "còn dưới 1 phút" or "hết hạn". */
export function expiryText(w: BanhangWriteView, now: number): string {
  const left = w.expiresAt - now
  if (left <= 0) return 'hết hạn'
  const minutes = Math.floor(left / 60_000)
  return minutes < 1 ? 'còn dưới 1 phút' : `còn ${minutes} phút`
}

export const STATE_LABEL: Record<BanhangWriteView['state'], [string, string]> = {
  pending: ['Chờ mã', 'warning'],
  running: ['Đang ghi', 'info'],
  done: ['Đã ghi', 'success'],
  stopped: ['Dừng giữa chừng', 'danger'],
}

/** The read-back of a finished batch in one line: how many matched and which SKUs differ. */
export function readBackText(w: BanhangWriteView): string {
  if (!w.readBack.length) return w.state === 'stopped' ? 'Chưa đọc lại được mã nào.' : 'Chưa có kết quả đọc lại.'
  const off = w.readBack.filter((r) => !r.matches)
  return off.length ? `${w.readBack.length - off.length}/${w.readBack.length} khớp; lệch: ${off.map((r) => `${r.sku} (${r.differs.join(', ')})`).join('; ')}` : `${w.readBack.length}/${w.readBack.length} khớp sau khi đọc lại`
}

/** A code on the screen reads in two groups of three. */
export const codeText = (code: string): string => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code)
