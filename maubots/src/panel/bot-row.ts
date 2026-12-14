// Which row a bot is drawn from. A bot's page loads its detail once (`bot.get`), but Orca can change the bot's picture while the page
// is open; the list the panel re-reads every few seconds carries the current one, so the page head is drawn from that row.
import type { BotRow } from '../protocol.ts'

/** The bot's row in the list read last, or the one the page was loaded with when the list has no such bot. */
export const currentRow = (bots: readonly BotRow[], loaded: BotRow): BotRow => bots.find((b) => b.orcaBotId === loaded.orcaBotId) ?? loaded
