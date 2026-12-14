// Dựng video: the bot's page of the video template. It shows where the projects live and one button, "Mở Xưởng Video", which opens
// reelcrew's Studio page (Duyệt video) and Phòng sửa from inside MauBots. The engine card stays in Thiết lập.
import type { BotDetail } from '../../protocol.ts'
import { h } from '../dom.ts'
import { callout, card, chip } from '../parts.ts'
import { patch, ui } from '../state.ts'
import { openStudio, showBanner } from '../studio-nav.ts'

export function dungVideoView(d: BotDetail): HTMLElement {
  const folder = typeof d.form.settings.projectsDir === 'string' && d.form.settings.projectsDir ? d.form.settings.projectsDir : '~/MauBots/Video'
  const engine = ui.engine
  return h(
    'div',
    { class: 'page' },
    ui.show ? callout('info', showBanner(ui.show), 'Bản dựng mới đã nằm trong dự án.') : null,
    card(
      'film',
      'Xưởng Video',
      'Xem bản dựng của bot, ghim bình luận lên đúng giây, và sửa trực tiếp chữ, thẻ, ảnh và nhạc trong Phòng sửa.',
      h('div', { class: 'chips' }, engine ? (engine.ready ? chip('Engine sẵn sàng', 'success', 'check') : chip('Engine chưa sẵn sàng', 'warning')) : chip('Đang đọc engine', 'neutral')),
      h('p', { class: 'muted small' }, `Các dự án video nằm trong ${folder}. Đổi thư mục này ở tab Thiết lập.`),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', onclick: () => { patch({ show: null }); openStudio() } }, 'Mở Xưởng Video')),
      engine && !engine.ready ? h('p', { class: 'muted small' }, 'Engine làm video chưa xong: xem mục "Engine làm video" ở tab Thiết lập. Xưởng Video vẫn mở được và nói rõ điều đang thiếu.') : null,
    ),
  )
}
