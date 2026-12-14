// The small square that stands for a bot or a template: the bot's Orca picture (a mascot bitmap on its color, an uploaded
// `avatar.png`, or an emoji), else the template's icon. An upload is asked of the worker once per version, as a `data:` URL.
import type { BotRow } from '../protocol.ts'
import type { BotPicture } from './bot-picture.ts'
import { isDarkAvatarColor } from './bot-picture.ts'
import { h, icon } from './dom.ts'
import { OUTFIT_ART, artBox, outfitLayer, spriteStyle, type OutfitLayer } from './outfit-art.ts'
import { patch, request, ui } from './state.ts'
import { KNOWN_TEMPLATE_ICONS, NEUTRAL_TEMPLATE_ICON, templateIconName } from './template-icons.ts'

/** The icon Cửa hàng and Thêm bot draw for a template: its downloaded pack's own, else the known first-party one, else the neutral bot. */
export const iconOfTemplate = (id: string): string => {
  const pack = ui.templates.find((t) => t.id === id)
  return pack ? templateIconName(pack.icon) : KNOWN_TEMPLATE_ICONS[id] ?? NEUTRAL_TEMPLATE_ICON
}

const mascotUrl = (name: string) => new URL(`./mascots/${name}.webp`, import.meta.url).href
const OUTFIT_SHEET_SIZES: Record<string, readonly [number, number]> = Object.fromEntries(Object.entries(OUTFIT_ART).map(([name, a]) => [name, a.sheet]))
const outfitSheetUrl = (outfit: string) => new URL(`./mascots/outfits/${outfit}.webp`, import.meta.url).href

/** Uploads read so far, by bot: the version they are of and the image (null: the worker could not read it). */
const uploads = new Map<string, { version: string; src: string | null }>()

function upload(botId: string, version: string): string | null {
  const known = uploads.get(botId)
  if (known?.version === version) return known.src
  uploads.set(botId, { version, src: known?.src ?? null })
  void ask(botId, version)
  // the one shown until the new one lands: never a blank tile in between
  return known?.src ?? null
}

async function ask(botId: string, version: string): Promise<void> {
  const src = await request('bot.picture', { botId }).then((r) => r.src).catch(() => null)
  const entry = uploads.get(botId)
  if (!entry || entry.version !== version) return
  uploads.set(botId, { version, src })
  if (src) patch({})
}

/**
 * A mascot as Orca's tile draws it: the rim under a dark colour, the mascot's bitmap (or, for an outfit that redraws the eyes, the
 * redrawn mascot cut from the outfit's sheet), then the outfit's art over it. An outfit with no art for this mascot is not drawn.
 */
function mascot(p: Extract<BotPicture, { kind: 'mascot' }>, img: (src: string, cls: string) => HTMLElement): Node[] {
  const layer = p.outfit ? outfitLayer(p.outfit, p.id) : null
  const parts: Node[] = isDarkAvatarColor(p.color) ? [img(mascotUrl(`${p.id}-rim`), 'tile-img')] : []
  if (!p.outfit || !layer) return [...parts, img(mascotUrl(p.id), 'tile-img')]
  const sheet = outfitSheetUrl(p.outfit)
  const art = OUTFIT_SHEET_SIZES[p.outfit]!
  parts.push(layer.faceRect ? sprite(sheet, art, layer.faceRect, 'tile-sprite tile-sprite-face') : img(mascotUrl(p.id), 'tile-img'))
  parts.push(sprite(sheet, art, layer.rect, 'tile-sprite', artBox(layer.at)))
  return parts
}

/** One slice of a sheet filling a clipped box (the whole tile, or the art's own box): Orca's `OutfitSprite`. */
function sprite(sheet: string, size: readonly [number, number], rect: OutfitLayer['rect'], cls: string, box?: Record<string, string>): HTMLElement {
  return h('span', { class: cls, style: box ?? {} }, h('img', { class: 'tile-sheet', src: sheet, alt: '', draggable: 'false', decoding: 'async', style: spriteStyle(size, rect) }))
}

/** What the tile draws inside it, or null when the picture cannot be drawn (then the icon is). */
function inside(row: Pick<BotRow, 'orcaBotId'> & { picture: BotPicture | null }, onBroken: () => void): Node[] | null {
  const p = row.picture
  if (!p) return null
  const img = (src: string, cls: string) => h('img', { class: cls, src, alt: '', draggable: 'false', onerror: onBroken })
  if (p.kind === 'mascot') return mascot(p, img)
  if (p.kind === 'emoji') return [h('span', { class: 'tile-emoji' }, p.emoji)]
  const src = upload(row.orcaBotId, p.version)
  return src ? [img(src, 'tile-img tile-photo')] : null
}

/** A bot's square: its Orca picture on its color, else the icon of its template. */
export function botTile(row: BotRow, size: number): HTMLElement {
  const fallback = () => h('span', { class: 'tile tile-icon', style: { width: `${size}px`, height: `${size}px` } }, icon(iconOfTemplate(row.template), Math.round(size * 0.7)))
  let broken = false
  const tile = h('span', { class: 'tile', style: { width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.6)}px`, backgroundColor: row.picture?.color ?? '' } })
  const parts = inside(row, () => {
    if (broken) return
    broken = true
    tile.replaceWith(fallback())
  })
  if (!parts) return fallback()
  tile.append(...parts)
  return tile
}

/** A template's square: its icon on the tile. */
export const templateTile = (id: string, size = 20): HTMLElement => h('span', { class: 'tile tile-icon', style: { width: `${size}px`, height: `${size}px` } }, icon(iconOfTemplate(id), Math.round(size * 0.7)))
