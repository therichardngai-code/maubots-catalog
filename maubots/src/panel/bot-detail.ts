// Loading a bot's page. A bot the worker no longer knows (Xóa bot just deleted it, and the worker's own
// `bot.changed` for it reaches the panel while the page is still open) is not an error: the page leaves for
// Thêm bot with no banner and the bot list is refreshed. Plain TypeScript with its effects passed in, so it
// runs under node --test.
import type { BotDetail, BotRow } from '../protocol.ts'
import type { Section } from './state.ts'

/** The worker's answer for a bot it has no record of (`bot.not_found`, "Bot này chưa cài template nào."). */
export const BOT_NOT_FOUND_TEXT = 'Bot này chưa cài template nào.'

export function isBotGone(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { code, message } = error as { code?: unknown; message?: unknown }
  return code === 'bot.not_found' || message === BOT_NOT_FOUND_TEXT
}

export type BotDetailDeps = {
  get(botId: string): Promise<BotDetail>
  list(): Promise<{ bots: BotRow[] }>
  /** The bot whose page is open now, if any. */
  current(): string | null
  patch(next: { detail?: BotDetail | null; error?: string; section?: Section; botId?: string | null; bots?: BotRow[] }): void
}

export async function loadBotDetail(botId: string, d: BotDetailDeps): Promise<void> {
  try {
    const detail = await d.get(botId)
    if (d.current() === botId) d.patch({ detail })
  } catch (e) {
    if (!isBotGone(e)) {
      d.patch({ error: e instanceof Error ? e.message : String(e), detail: null })
      return
    }
    // Gone: the bots list is the truth. The page leaves for Thêm bot only if it is still this bot's page.
    const bots = await d.list().catch(() => null)
    const open = d.current() === botId
    d.patch({ ...(open ? { section: 'add' as const, botId: null, detail: null } : {}), ...(bots ? { bots: bots.bots } : {}) })
  }
}
