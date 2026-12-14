// The screens a template can name in its manifest (`views`). The frame owns them: a template pack carries no screen
// code, only the ids. A bot page shows the ones the frame has here and hides the rest with "Cần cập nhật MauBots".
import type { BotDetail } from '../../protocol.ts'
import { banhangSanView } from './banhang-san.ts'
import { cskhInboxView } from './cskh-inbox.ts'
import { dungVideoView } from './dung-video.ts'
import { zaloMessagesView } from './zalo-messages.ts'
import { zaloReportsView } from './zalo-reports.ts'

export type ViewDef = { label: string; glyph: string; render: (d: BotDetail) => HTMLElement }

export const VIEWS: Record<string, ViewDef> = {
  'zalo-messages': { label: 'Tin nhắn', glyph: 'message', render: zaloMessagesView },
  'zalo-reports': { label: 'Báo cáo', glyph: 'send', render: zaloReportsView },
  'cskh-inbox': { label: 'Hội thoại', glyph: 'headset', render: cskhInboxView },
  'dung-video': { label: 'Dựng video', glyph: 'film', render: dungVideoView },
  'banhang-san': { label: 'Bán hàng sàn', glyph: 'package', render: banhangSanView },
}
