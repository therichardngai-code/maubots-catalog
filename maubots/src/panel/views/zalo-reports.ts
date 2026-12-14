// Báo cáo: the last report the bot sent and where it went, "Chạy báo cáo ngay" for each report the template
// scheduled (`orca automations run <uuid>`), and the report hours.
import type { BotDetail } from '../../protocol.ts'
import { h } from '../dom.ts'
import { botHoursSettings } from '../bot-setup-view.ts'
import { callout, card, chip, empty, vnTime } from '../parts.ts'
import { runReport, saveSettings, ui } from '../state.ts'
import { EDITED_TEXT, REPORT_LABELS, scheduleText } from './zalo-logic.ts'

const TARGET_LABEL: Record<string, string> = { telegram: 'Telegram', zalo: 'Zalo riêng của sếp', orca: 'Thông báo Orca' }

function lastReportCard(d: BotDetail): HTMLElement {
  const r = d.lastReport
  if (!r) return card('send', 'Báo cáo gần nhất', 'Chưa có báo cáo nào được gửi từ lúc MauBots mở.', empty('send', 'Chưa có báo cáo', 'Báo cáo đầu tiên hiện ở đây sau lần chạy theo lịch hoặc "Chạy báo cáo ngay".'))
  return card(
    'send',
    'Báo cáo gần nhất',
    vnTime(r.at),
    h('div', { class: 'chips' }, r.results.length ? r.results.map((x) => chip(`${TARGET_LABEL[x.target] ?? x.target}${x.ok ? '' : ': chưa gửi được'}`, x.ok ? 'success' : 'danger')) : chip('Chưa có nơi nhận nào', 'warning')),
    r.results.filter((x) => !x.ok).map((x) => callout('danger', `${TARGET_LABEL[x.target] ?? x.target} chưa nhận được báo cáo`, x.detail)),
    h('div', { class: 'messages', 'data-key': 'last-report' }, h('p', { class: 'note-msg' }, r.text)),
  )
}

function runCard(d: BotDetail): HTMLElement {
  return card(
    'refresh',
    'Chạy báo cáo ngay',
    'Báo cáo chạy ngay giống như đến giờ. Kết quả đến kênh của sếp và hiện ở "Báo cáo gần nhất".',
    d.automations.length
      ? h('div', { class: 'stack' }, d.automations.map((a) => h('div', { class: 'row-item' }, h('span', { class: 'group-body' }, h('strong', { class: 'truncate' }, REPORT_LABELS[a.key] ?? a.name), h('span', { class: 'muted small' }, a.state === 'ready' ? scheduleText(a.cron) : a.state === 'edited' ? EDITED_TEXT : a.state === 'deleted' ? 'Đã xóa trong Orca' : 'Chưa cài vào bot')), h('button', { class: 'btn btn-ghost btn-sm', disabled: ui.busy || (a.state !== 'ready' && a.state !== 'edited'), onclick: () => void runReport(a.key) }, 'Chạy báo cáo ngay'))))
      : empty('clock', 'Chưa có báo cáo nào', 'Cài template vào bot ở Thiết lập để tạo các báo cáo.'),
    h('p', { class: 'muted small' }, 'Lịch của bot được tạo ở trạng thái tạm dừng: bật từng báo cáo trong Orca (Automations) khi sếp muốn nhận theo giờ.'),
  )
}

export function zaloReportsView(d: BotDetail): HTMLElement {
  return h(
    'div',
    { class: 'page' },
    lastReportCard(d),
    runCard(d),
    card('clock', 'Giờ báo cáo', 'Đổi giờ thì lịch của bot đổi theo; lịch bạn đã tự sửa trong Orca được giữ nguyên.', botHoursSettings(d), h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy || Object.keys(ui.setting).length === 0, onclick: () => void saveSettings() }, 'Lưu giờ báo cáo'))),
  )
}
