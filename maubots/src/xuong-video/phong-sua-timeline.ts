// The timeline of Phòng sửa: one track per row (Cảnh, Phụ đề, Thẻ chữ, Ảnh, Nhạc), a play head, zoom 1×/2×/4×. It only draws and
// reports clicks; the page owns the state. Types only from the worker's model, so it loads in the plugin frame.
import type { Block } from '../video/job-model.ts'
import { clock, pxPerSecond, timeAt } from './phong-sua-logic.ts'

export const ROW_LABEL: Record<Block['row'], string> = { scenes: 'Cảnh', captions: 'Phụ đề', cards: 'Thẻ chữ', broll: 'Ảnh', music: 'Nhạc' }
export const ROW_ORDER: Block['row'][] = ['scenes', 'captions', 'cards', 'broll', 'music']

export type TimelineView = {
  blocks: Block[]
  duration: number
  zoom: number
  time: number
  selected: string | null
  /** The paths of blocks the bot changed in its last pass, drawn in the bot's colour. */
  bot: Set<string>
  onSelect(block: Block): void
  onSeek(time: number): void
}

export const blockKey = (b: Pick<Block, 'row' | 'index'>): string => `${b.row}:${b.index}`

export function drawTimeline(root: HTMLElement, v: TimelineView): void {
  const width = Math.max(300, root.clientWidth - 60)
  const pps = pxPerSecond(v.duration, width, v.zoom)
  const full = Math.max(width, Math.ceil(v.duration * pps))
  const scroll = root.querySelector('.ps-ruler')?.scrollLeft ?? 0
  root.textContent = ''
  const ruler = document.createElement('div')
  ruler.className = 'ps-ruler'
  const inner = document.createElement('div')
  inner.style.width = `${full}px`
  inner.style.position = 'relative'
  const seek = (e: MouseEvent) => {
    const box = inner.getBoundingClientRect()
    v.onSeek(timeAt(e.clientX - box.left, v.duration, width, v.zoom))
  }
  const marks = document.createElement('div')
  marks.className = 'ps-track'
  const step = v.zoom >= 4 ? 1 : v.zoom >= 2 ? 2 : 5
  for (let t = 0; t <= v.duration; t += step) {
    const m = document.createElement('span')
    m.className = 'ps-label'
    m.style.cssText = `position:absolute;left:${t * pps}px;top:3px`
    m.textContent = clock(t)
    marks.append(m)
  }
  marks.addEventListener('click', seek)
  inner.append(marks)
  for (const row of ROW_ORDER) {
    const blocks = v.blocks.filter((b) => b.row === row)
    if (!blocks.length && row !== 'cards' && row !== 'broll') continue
    const track = document.createElement('div')
    track.className = 'ps-track'
    track.setAttribute('role', 'group')
    track.setAttribute('aria-label', ROW_LABEL[row])
    const label = document.createElement('span')
    label.className = 'ps-label'
    label.style.cssText = 'position:absolute;left:2px;top:3px;z-index:1;background:#12151cd0;padding:0 3px;border-radius:3px'
    label.textContent = ROW_LABEL[row]
    track.append(label)
    for (const b of blocks) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = `ps-block${v.selected === blockKey(b) ? ' on' : ''}${v.bot.has(b.path) ? ' bot' : ''}`
      el.style.left = `${b.start * pps}px`
      el.style.width = `${Math.max(6, (b.end - b.start) * pps)}px`
      el.title = `${b.name} · ${clock(b.start)}–${clock(b.end)}${b.text ? ` · ${b.text}` : ''}`
      el.textContent = b.row === 'scenes' ? b.name : b.text || b.name
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        v.onSelect(b)
      })
      track.append(el)
    }
    track.addEventListener('click', seek)
    inner.append(track)
  }
  const head = document.createElement('div')
  head.className = 'ps-head-line'
  head.style.left = `${v.time * pps}px`
  head.dataset.role = 'playhead'
  inner.append(head)
  ruler.append(inner)
  root.append(ruler)
  ruler.scrollLeft = scroll
}

/** Moves only the play head, so the video's clock does not rebuild the whole timeline. */
export function movePlayhead(root: HTMLElement, v: Pick<TimelineView, 'duration' | 'zoom' | 'time'>): void {
  const head = root.querySelector<HTMLElement>('[data-role="playhead"]')
  if (!head) return
  const width = Math.max(300, root.clientWidth - 60)
  head.style.left = `${v.time * pxPerSecond(v.duration, width, v.zoom)}px`
}
