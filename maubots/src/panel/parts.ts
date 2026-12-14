// Building blocks the Trợ lý pages share: cards, fields, callouts, chips, stats.
import { h, icon, type Child } from './dom.ts'

export const vnTime = (ms: number) => new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })

export const chip = (text: Child, tone = 'neutral', glyph?: string) => h('span', { class: `chip chip-${tone}` }, glyph ? icon(glyph, 12) : null, text)

export const callout = (tone: string, title: string, body: Child) =>
  h('div', { class: `callout callout-${tone}` }, icon(tone === 'danger' || tone === 'warning' ? 'alert' : 'info', 16), h('div', null, h('strong', null, title), h('p', null, body)))

export function card(glyph: string, title: string, hint: Child, ...body: Child[]): HTMLElement {
  return h('div', { class: 'card' }, h('div', { class: 'card-head' }, icon(glyph, 18), h('div', null, h('h3', null, title), hint ? h('p', { class: 'muted small' }, hint) : null)), ...body)
}

export function field(label: string, input: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint ? h('span', { class: 'muted small' }, hint) : null)
}

/** A text field whose typing goes to `onInput` without a redraw; `key` keeps focus across redraws. */
export function input(key: string, value: string, onInput: (v: string) => void, extra: Record<string, unknown> = {}): HTMLElement {
  return h('input', { class: 'input', value, 'data-key': key, oninput: (e: Event) => onInput((e.target as HTMLInputElement).value), ...extra })
}

export const stat = (label: string, value: Child, tone = '') => h('div', { class: `stat ${tone}` }, h('span', { class: 'muted small' }, label), h('strong', null, value))

export const empty = (glyph: string, title: string, hint: string) => h('div', { class: 'empty' }, icon(glyph, 28), h('strong', null, title), h('span', { class: 'muted small' }, hint))

/** A page title with a one-line explanation, at the top of a section. */
export const pageHead = (title: string, hint: Child, aside?: Child) =>
  h('div', { class: 'page-head' }, h('div', null, h('h2', null, title), h('p', { class: 'muted' }, hint)), aside ?? null)
