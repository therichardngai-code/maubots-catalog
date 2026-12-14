// Going to Xưởng Video and back. The Studio page is a document of the plugin itself (`src/xuong-video/index.html`), so the panel
// leaves for it inside the plugin's own origin, which Orca allows; the page's "← MauBots" returns to the panel entry.
export const STUDIO_PAGE = '/src/xuong-video/index.html'
export const PANEL_PAGE = '/src/panel/app.ts'

/** The line the panel shows when a bot asked to show a project, in the customer's words. */
export function showBanner(show: { video?: string; dir?: string }): string {
  const name = show.video ? show.video.split('/').pop() : null
  const folder = show.dir ? show.dir.split(/[\\/]/).filter(Boolean).pop() : null
  return `Trợ lý vừa sửa xong${folder ? ` dự án "${folder}"` : ''}${name ? `, bản ${name}` : ''}. Mở Xưởng Video để xem.`
}

export function openStudio(go: (url: string) => void = (url) => location.assign(url)): void {
  go(STUDIO_PAGE)
}
