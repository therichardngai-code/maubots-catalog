// The icon a template shows for itself (Thêm bot, Cửa hàng, and a bot's page while its Orca picture cannot be read): one name from
// the panel's own icon set (dom.ts). `template.json` names it in `icon`; the manifest check and the panel both read this list, so a
// name the panel cannot draw never gets through. No imports: the panel loads this file as a source.

/** The names a template may use for `icon`, each drawn by `icon()` in dom.ts. `bot` is the neutral one. */
export const TEMPLATE_ICONS = ['bot', 'clapperboard', 'message', 'headset', 'users', 'book', 'send', 'sparkles', 'list', 'layers'] as const
export type TemplateIcon = (typeof TEMPLATE_ICONS)[number]
export const NEUTRAL_TEMPLATE_ICON: TemplateIcon = 'bot'

/** A template's `icon`, or the neutral one when it is missing or a name this frame does not know (a newer template on an older frame). */
export function templateIconName(value: unknown): TemplateIcon {
  return typeof value === 'string' && (TEMPLATE_ICONS as readonly string[]).includes(value) ? (value as TemplateIcon) : NEUTRAL_TEMPLATE_ICON
}

/**
 * What Cửa hàng draws for a template that is not downloaded yet, so has no `template.json` on this computer: the catalog does not
 * carry icons. A downloaded pack's own `icon` wins. A test keeps this equal to the three templates' manifests.
 */
export const KNOWN_TEMPLATE_ICONS: Readonly<Record<string, TemplateIcon>> = {
  'tro-ly-edit-video': 'clapperboard',
  'zalo-secretary': 'message',
  cskh: 'headset',
}
