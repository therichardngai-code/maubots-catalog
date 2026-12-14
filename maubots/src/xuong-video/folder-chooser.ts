// MauBots' own folder chooser over the Studio page: "Open folder…" of reelcrew's home opens this instead of an operating system dialog
// (video/studio-service.ts answers `{ picking: true }` and posts `studio.pickFolder`). It lists folders through the worker, which also
// answers the choice; the Studio page then gets reelcrew's `picked` event and opens the project, with no change to the bundle.
import { crumbs } from './host-logic.ts'
import type { FolderAnswer } from '../video/folder-list.ts'

export type ChooserDeps = {
  /** The subfolders of `path` (the worker opens at the MauBots video folder when none is given) with the start points. */
  list: (path?: string) => Promise<FolderAnswer>
  /** The customer chose this folder: the worker adds it to Studio and posts `picked`. */
  choose: (path: string) => Promise<void>
  cancel: () => Promise<void>
}

let open: HTMLElement | null = null

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function button(label: string, className: string, onclick: () => void): HTMLButtonElement {
  const b = el('button', className, label)
  b.type = 'button'
  b.addEventListener('click', onclick)
  return b
}

export function openChooser(deps: ChooserDeps): void {
  if (open) return
  const overlay = el('div', 'mb-pick')
  const box = el('div', 'mb-pick-box')
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-modal', 'true')
  box.setAttribute('aria-label', 'Chọn thư mục dự án')
  const starts = el('div', 'mb-pick-starts')
  const trail = el('nav', 'mb-pick-trail')
  trail.setAttribute('aria-label', 'Đường dẫn')
  const list = el('ul', 'mb-pick-list')
  const note = el('p', 'mb-pick-note')
  note.setAttribute('role', 'status')
  const form = el('form', 'mb-pick-form')
  form.autocomplete = 'off'
  const field = el('input')
  field.placeholder = 'Gõ hoặc dán đường dẫn thư mục, ví dụ C:\\SaaS\\video'
  field.spellcheck = false
  field.setAttribute('aria-label', 'Đường dẫn thư mục')
  const go = el('button', 'mb-btn', 'Đi tới')
  go.type = 'submit'
  form.append(field, go)
  const foot = el('div', 'mb-pick-foot')
  const choose = button('Mở thư mục này', 'mb-btn primary', () => void pick())
  foot.append(el('span', 'mb-pick-spacer'), button('Hủy', 'mb-btn', () => void close(true)), choose)
  box.append(el('h2', '', 'Chọn thư mục dự án'), starts, trail, list, note, form, foot)
  overlay.append(box)

  let current = ''
  let ticket = 0
  const say = (text: string): void => {
    note.textContent = text
  }

  const li = (child: HTMLElement): HTMLLIElement => {
    const item = el('li')
    item.append(child)
    return item
  }

  async function show(target?: string): Promise<void> {
    const mine = ++ticket
    say('Đang đọc thư mục…')
    let got: FolderAnswer
    try {
      got = await deps.list(target)
    } catch (error) {
      if (mine === ticket) say(`Không đọc được thư mục: ${error instanceof Error ? error.message : String(error)}`)
      return
    }
    if (mine !== ticket) return
    current = got.path
    field.value = got.path
    starts.replaceChildren(...got.starts.map((s) => button(s.name, `mb-btn${s.path === got.path ? ' on' : ''}`, () => void show(s.path))))
    trail.replaceChildren(...crumbs(got.path).flatMap((c, i, all) => [button(c.name, 'mb-crumb', () => void show(c.path)), ...(i < all.length - 1 ? [el('span', 'mb-crumb-sep', '›')] : [])]))
    const rows: HTMLElement[] = []
    if (got.parent) rows.push(li(button('↑ Lên một cấp', 'mb-pick-item up', () => void show(got.parent ?? undefined))))
    for (const entry of got.entries) rows.push(li(button(entry.name, 'mb-pick-item', () => void show(entry.path))))
    list.replaceChildren(...rows)
    if (got.error) say(got.error)
    else if (got.truncated) say(`Chỉ hiện ${got.entries.length} thư mục đầu tiên: gõ đường dẫn ở ô bên dưới để vào thư mục khác.`)
    else say(got.entries.length ? '' : 'Thư mục này không có thư mục con. Bấm "Mở thư mục này" để dùng nó.')
  }

  async function close(cancelled: boolean): Promise<void> {
    document.removeEventListener('keydown', onKey, true)
    overlay.remove()
    open = null
    if (cancelled) await deps.cancel()
  }

  async function pick(): Promise<void> {
    const target = field.value.trim() || current
    if (!target) return say('Chưa có thư mục nào được chọn.')
    await close(false)
    await deps.choose(target)
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      void close(true)
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const target = field.value.trim()
    if (target) void show(target)
  })
  document.addEventListener('keydown', onKey, true)
  document.body.append(overlay)
  open = overlay
  void show()
  field.focus()
}
