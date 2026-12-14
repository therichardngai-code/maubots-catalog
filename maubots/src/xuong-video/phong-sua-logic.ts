// The rules of Phòng sửa that need no document: the number warning, the words of a comment on a block, when the rows are locked, the
// keys of the player and the scale of the timeline. Kept apart so `node --test` runs them.
import type { Block } from '../video/job-model.ts'

export type SpokenWord = { w: string; s: number; e: number; keep?: number }

/** The numbers in a text, as digits only: "500.000 đ" and "500,000" are 500000. */
export function numbersIn(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\d[\d.,\s]*\d|\d/g)) {
    const digits = m[0].replace(/[^\d]/g, '')
    if (digits) out.push(digits.replace(/^0+(?=\d)/, ''))
  }
  return out
}

/** The sentence of the voice at a time: words up to a sentence end, a pause over 0.7 s or a cut. */
export function sentenceAt(words: SpokenWord[], time: number, gap = 0.7): { text: string; start: number; end: number } | null {
  if (!words.length) return null
  const sentences: SpokenWord[][] = []
  let cur: SpokenWord[] = []
  words.forEach((w, i) => {
    const last = cur[cur.length - 1]
    if (last && (w.s - last.e > gap || (w.keep !== undefined && w.keep !== last.keep))) {
      sentences.push(cur)
      cur = []
    }
    cur.push(w)
    if (/[.?!…]$/.test(w.w) || i === words.length - 1) {
      sentences.push(cur)
      cur = []
    }
  })
  if (cur.length) sentences.push(cur)
  const pick = sentences.find((s) => time >= s[0].s - 0.05 && time <= s[s.length - 1].e + 0.05) ?? [...sentences].reverse().find((s) => s[0].s <= time) ?? sentences[0]
  return { text: pick.map((w) => w.w).join(' '), start: pick[0].s, end: pick[pick.length - 1].e }
}

export type NumberWarning = { number: string; sentence: string; at: number; message: string; button: string; comment: string }

/**
 * A card edit that changes a number the voice says in the sentence under the card: the picture and the voice would then disagree.
 * A number the voice does not say gives no warning. Source: Phòng sửa guide §3 "Đổi số, đổi giá".
 */
export function numberWarning(input: { before: string; after: string; words: SpokenWord[]; time: number }): NumberWarning | null {
  const sentence = sentenceAt(input.words, input.time)
  if (!sentence) return null
  const was = numbersIn(input.before)
  const now = numbersIn(input.after)
  const said = numbersIn(sentence.text)
  const removed = was.filter((n) => !now.includes(n))
  const added = now.filter((n) => !was.includes(n))
  if (!removed.some((n) => said.includes(n)) || !added.length) return null
  const number = added[0]
  const shown = input.after.match(/\d[\d.,\s]*\d|\d/g)?.find((m) => m.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '') === number) ?? number
  return {
    number: shown.trim(),
    sentence: sentence.text,
    at: sentence.start,
    message: `Đã đổi số thành ${shown.trim()} nhưng lời đọc ở câu này chưa cập nhật`,
    button: 'Nhờ trợ lý đọc lại câu này',
    comment: `Đọc lại câu này với số mới ${shown.trim()}: "${sentence.text}"`,
  }
}

/** A comment written with a block selected starts with the block's name and path, so "khối này" means something to the bot. */
export function commentText(block: Pick<Block, 'name' | 'path'> | null, text: string): string {
  const t = text.trim()
  return block ? `[${block.name} · ${block.path}] ${t}` : t
}

/** The editing rows are read-only between a send and the bot's next open; Xuất is disabled then, and with no job. */
export function lockState(view: { botWorking: boolean; editable: boolean }): { rowsReadOnly: boolean; exportDisabled: boolean; note: string | null } {
  if (!view.editable) return { rowsReadOnly: true, exportDisabled: true, note: 'Chỉ còn MP4: không còn file job để sửa.' }
  if (view.botWorking) return { rowsReadOnly: true, exportDisabled: true, note: 'Trợ lý đang sửa, bạn chỉ xem được' }
  return { rowsReadOnly: false, exportDisabled: false, note: null }
}

export type KeyAction = 'undo' | 'redo' | 'play' | 'frame-back' | 'frame-forward' | null
/** The keys of the player and of undo: Space plays and pauses, ←/→ step one frame, Ctrl/Cmd+Z and Ctrl/Cmd+Y (or Shift+Z) walk the history. */
export function keyAction(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; target?: { tagName?: string } | null }): KeyAction {
  const tag = String(e.target?.tagName ?? '').toUpperCase()
  const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
  const mod = Boolean(e.ctrlKey || e.metaKey)
  const k = e.key.toLowerCase()
  if (mod && k === 'z') return typing ? null : e.shiftKey ? 'redo' : 'undo'
  if (mod && k === 'y') return typing ? null : 'redo'
  if (typing || mod) return null
  if (e.key === ' ' || e.key === 'Spacebar') return 'play'
  if (e.key === 'ArrowLeft') return 'frame-back'
  if (e.key === 'ArrowRight') return 'frame-forward'
  return null
}

export const ZOOMS = [1, 2, 4] as const
/** Pixels per second of the timeline: the whole video fits at 1×, and 2× and 4× stretch it so short blocks can be clicked. */
export const pxPerSecond = (duration: number, width: number, zoom: number): number => (duration > 0 ? (width / duration) * zoom : 0)
/** The time under a click on the ruler. */
export const timeAt = (x: number, duration: number, width: number, zoom: number): number => {
  const pps = pxPerSecond(duration, width, zoom)
  return pps ? Math.min(duration, Math.max(0, x / pps)) : 0
}
export const frameStep = (fps: number): number => 1 / Math.max(1, fps)

/** The block under a time in a row, newest layer first. */
export function blockAt(blocks: Block[], row: Block['row'], time: number): Block | null {
  return [...blocks].reverse().find((b) => b.row === row && time >= b.start && time < b.end) ?? null
}

export const clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor(t * 10 + 1e-6) % 10}`
