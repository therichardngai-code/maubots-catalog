// The parts of the Thư ký Zalo screens that decide what is shown, with no DOM and no panel state, so node --test
// can check them: what the messages pane shows for a group, and how a report schedule reads.
import type { MessageRow } from '../../protocol.ts'

/** What the customer reads when a group outside this bot's filter is asked for. The worker refuses it with the same words. */
export const GROUP_NOT_CHOSEN = 'Nhóm này chưa được chọn để đọc.'

export type MessagesPane = { kind: 'none' } | { kind: 'refused'; text: string } | { kind: 'messages'; messages: MessageRow[] }

/** A group outside the bot's filter never shows messages, whatever was loaded before the filter changed. */
export function messagesPane(chosen: readonly string[], open: string | null, messages: MessageRow[]): MessagesPane {
  if (!open) return { kind: 'none' }
  if (!chosen.includes(open)) return { kind: 'refused', text: GROUP_NOT_CHOSEN }
  return { kind: 'messages', messages }
}

/** The names of the reports of Thư ký Zalo, by the automation key. Another key shows as it is. */
export const REPORT_LABELS: Record<string, string> = { 'bao-cao-sang': 'Báo cáo sáng', 'bao-cao-trua': 'Báo cáo trưa', 'bao-cao-toi': 'Báo cáo tối' }

/** A report the customer changed in Orca keeps Orca's time; the row says so instead of showing the template's time. */
export const EDITED_TEXT = 'Đã sửa trong Orca: xem tab Cập nhật'

/** `0 13 * * *` reads "13:00 mỗi ngày"; a cron of another shape is shown as it is. */
export function scheduleText(cron: string): string {
  const daily = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron.trim())
  if (!daily) return cron
  return `${daily[2]!.padStart(2, '0')}:${daily[1]!.padStart(2, '0')} mỗi ngày`
}
