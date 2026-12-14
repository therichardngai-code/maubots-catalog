// A bot's picture as Orca stores it, read by the worker and drawn by the panel. Orca keeps `avatar` and `avatarColor` in the bot's
// own `bot.json`: `mascot:<id>` (one of its mascots), `upload:<version>` (an `avatar.png` in the bot's home, the version names its
// bytes) or an emoji from before mascots; the tile's color is `#rrggbb` or absent (the mascots' own sky blue); a mascot may wear an
// outfit (`avatarOutfit`, drawn over it: outfit-art.ts). The mascot ids and the
// rule for a dark tile are Orca's (`src/shared/bot-avatar.ts`, `bots/bot-avatar-color.ts`). It imports only outfit-art.ts: the panel loads these as sources.

import { wornOutfit } from './outfit-art.ts'

/** The mascots Orca ships; their bitmaps are `mascots/<id>.webp` and `mascots/<id>-rim.webp` beside this file. */
export const MASCOT_IDS = ['A1', 'B1', 'D1', 'E1', 'F1', 'G1', 'H1', 'H2', 'I1', 'J1', 'K2', 'L2', 'M1', 'N1', 'O1', 'P3', 'Q1', 'R3', 'S2', 'T1'] as const
export const DEFAULT_AVATAR_COLOR = '#b3dbf4'

/** What the worker tells the panel about a bot's picture. An upload's image is asked for apart (`bot.picture`), once per `version`. */
export type BotPicture =
  | { kind: 'mascot'; id: string; color: string; /** An outfit this frame can draw, as Orca's `wornBotOutfit` decides; absent: none. */ outfit?: string }
  | { kind: 'upload'; version: string; color: string }
  | { kind: 'emoji'; emoji: string; color: string }

const COLOR = /^#[0-9a-f]{6}$/
export const avatarColor = (value: unknown): string => (typeof value === 'string' && COLOR.test(value) ? value : DEFAULT_AVATAR_COLOR)

function channel(hex: string): number {
  const c = Number.parseInt(hex, 16) / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Dark enough that a dark mascot would sink into it: Orca then draws the mascot's light rim under it. */
export function isDarkAvatarColor(color: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => channel(color.slice(i, i + 2)))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.18
}

/** `bot.json`'s `avatar`, `avatarColor` and `avatarOutfit` as a picture; null when the bot has none (or a mascot this frame does not know). An upload wears no outfit. */
export function pictureOf(avatar: unknown, color: unknown, outfit?: unknown): BotPicture | null {
  if (typeof avatar !== 'string' || !avatar) return null
  const tile = avatarColor(color)
  if (avatar.startsWith('mascot:')) {
    const id = avatar.slice('mascot:'.length)
    if (!(MASCOT_IDS as readonly string[]).includes(id)) return null
    const worn = wornOutfit(outfit)
    return worn ? { kind: 'mascot', id, color: tile, outfit: worn } : { kind: 'mascot', id, color: tile }
  }
  if (avatar.startsWith('upload:')) {
    const version = avatar.slice('upload:'.length)
    return version ? { kind: 'upload', version, color: tile } : null
  }
  return avatar.length <= 16 ? { kind: 'emoji', emoji: avatar, color: tile } : null
}
