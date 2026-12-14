// The MauBots bar above reelcrew's page: back to the panel, and the two screens of Xưởng Video. When the embed is not ready the line
// under it says where to look (the bot's "Engine làm video" card); the page itself says why in its own full-panel state.
export const PANEL_PAGE = '/src/panel/app.ts'
export const REVIEW_PAGE = '/src/xuong-video/index.html'
export const EDIT_PAGE = '/src/xuong-video/phong-sua.html'

export type BarState = { page: 'review' | 'edit'; state: string; detail?: Record<string, unknown> | null }

/** The line shown for a relay that is not ready, or null. */
export function barHint(state: string): string | null {
  if (state === 'cli_missing') return 'Engine làm video chưa cài trên máy này. Mở MauBots, trang của bot, tab Thiết lập, mục "Engine làm video".'
  if (state === 'refused') return 'Engine chưa cho dùng Xưởng Video (thường do giấy phép). Xem mục "Engine làm video" của bot trong MauBots.'
  return null
}

export function mountBar(root: HTMLElement | null, s: BarState, go: (url: string) => void = (url) => location.assign(url)): void {
  if (!root) return
  root.textContent = ''
  const button = (label: string, onclick: () => void, on = false): HTMLButtonElement => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `mb-btn${on ? ' on' : ''}`
    b.textContent = label
    if (on) b.setAttribute('aria-current', 'page')
    b.addEventListener('click', onclick)
    return b
  }
  root.append(button('← MauBots', () => go(PANEL_PAGE)), button('Duyệt video', () => go(REVIEW_PAGE), s.page === 'review'), button('Phòng sửa', () => go(EDIT_PAGE), s.page === 'edit'))
  const hint = barHint(s.state)
  if (hint) {
    const p = document.createElement('span')
    p.className = 'mb-hint'
    p.textContent = hint
    root.append(p)
  }
}
