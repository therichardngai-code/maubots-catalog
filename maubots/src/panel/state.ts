// What the MauBots panel shows and the actions behind its buttons. Every action asks the plugin's worker
// (src/worker.ts) through orca.plugin; the worker's events keep the state current. Every bot action carries
// the Orca bot id; every connection action carries the connection id.
import type { AgentChoice, BanhangState, BotDetail, BotSettings, BotRow, ConnectionRow, CskhState, CskhThread, EngineView, FrameNoticeView, ImageEngineView, GroupRow, LicenseView, MessageRow, OrderPanelView, PageKind, PendingAddView, RosterBot, OrgNotes, StoreItemView, StoreState, TemplateView } from '../protocol.ts'
import { AddBotFlow } from './add-bot.ts'
import { loadBotDetail } from './bot-detail.ts'
import { ConfirmStep, removeNotice } from './confirm-step.ts'
import { requestInput } from './request-input.ts'
import { commitRow, currentRows, openRow, removeRow, setField, tablesToSave, withoutStaleDrafts, type TableDef, type TableDrafts, type TableEditor } from './table-setting.ts'

/** The left rail: Kết nối, one page per bot, Thêm bot, then Cửa hàng and Tài khoản. */
export type Section = 'connect' | 'bot' | 'add' | 'store' | 'account'
export type BotTab = 'setup' | 'notes' | 'update' | `view:${string}`
/** Hội thoại filter: every conversation, the ones without a draft, the ones with one. */
export type CskhFilter = 'all' | 'waiting' | 'draft'

const emptyDraft = () => ({ label: '', pageId: '', pageKind: 'zalo_personal' as PageKind, interval: '15', token: '', appId: '', businessId: '' })

export const ui = {
  section: 'connect' as Section,
  botId: null as string | null,
  botTab: 'setup' as BotTab,
  busy: false,
  error: null as string | null,
  /** A line the customer should read after an action (what Gỡ khỏi bot left in place); closes with its x. */
  notice: null as string | null,
  /** The bot asked to show a project (`video.show`): the panel says so until Xưởng Video is opened. */
  show: null as { project: string; video?: string; at?: number; dir?: string } | null,

  connections: null as ConnectionRow[] | null,
  /** The connection whose form is open: its id, or `new:pancake` / `new:nhanh`. */
  connOpen: null as string | null,
  draft: emptyDraft(),

  bots: [] as BotRow[],
  detail: null as BotDetail | null,
  templates: [] as TemplateView[],
  templateProblems: [] as string[],
  /** Thiết lập form: typed values wait here until saved; a missing key means "unchanged". */
  setting: {} as Record<string, string>,
  /** Thiết lập tables changed and not saved yet (a whole table each), and the row open for editing. */
  tables: {} as TableDrafts,
  tableEdit: null as TableEditor | null,
  tg: { token: '', chat: null as string | null },
  dmConversation: null as string | null,
  groupSearch: '',
  groups: [] as GroupRow[],
  groupsFor: null as string | null,
  picked: null as string[] | null,
  notes: null as OrgNotes | null,
  notesDraft: { soul: null as string | null, skills: {} as Record<string, string> },
  messagesFor: null as { connectionId: string; conversationId: string } | null,
  messages: [] as MessageRow[],

  addBot: null as AddBotFlow | null,
  addPicked: null as string | null,

  /** Cửa hàng and Tài khoản: what the worker last said, and the sheet open over the store (the promo code, then the QR). */
  store: null as StoreState | null,
  license: null as LicenseView | null,
  frameNotice: null as FrameNoticeView | null,
  sheet: null as { kind: 'code'; item: StoreItemView; promo: string } | { kind: 'qr'; order: OrderPanelView; paid: boolean } | null,
  keyDraft: '',
  /** An update of MauBots that waits for the customer to allow its new access. */
  frameApproval: null as { version: string } | null,
  /** "Gỡ máy này" asked once; the second press runs it. */
  askRelease: false,
  /** Template ids downloaded in this session, shown as "Đã tải". */
  downloaded: [] as string[],

  /** The video engine of this computer, for a bot whose template names `video-engine`; null until asked. */
  engine: null as EngineView | null,
  /** The image engine of this computer, for a bot whose template names `image-engine`; null until asked. */
  imageEngine: null as ImageEngineView | null,

  /** Kết nối sàn: what is typed in the card waits here (never kept after saving). */
  market: { q360Key: '', appKey: '', appSecret: '', code: '' },
  /** Bán hàng sàn of the open bot, and the channel the price table is filtered to. */
  banhang: null as BanhangState | null,
  sanChannel: 'all',
  /** The batch whose code was copied. */
  codeCopied: null as string | null,

  /** Hội thoại of the open bot, the conversation open in it and its thread (`threadTried` stops a failed read from repeating). */
  cskh: null as CskhState | null,
  conversation: null as string | null,
  thread: null as CskhThread | null,
  threadTried: null as string | null,
  query: '',
  page: 'all',
  filter: 'all' as CskhFilter,
  /** Narrow panel: the list or one conversation. */
  view: 'list' as 'list' | 'chat',
  /** Narrow and medium panel: the customer drawer is open. */
  info: false,
  /** Which suggested reply is shown, and the operator's edits, by `${conversation}:${index}`. */
  draftIndex: 0,
  edits: {} as Record<string, string>,
  copied: null as string | null,
}

let redraw: () => void = () => {}
/** The in-panel confirm of Gỡ khỏi bot and Xóa bot (window.confirm shows nothing in Orca's sandboxed frame). */
export const confirmStep = new ConfirmStep(() => redraw())
export function onChange(fn: () => void): void {
  redraw = fn
}
export function patch(next: Partial<typeof ui>): void {
  Object.assign(ui, next)
  redraw()
}

const SECTION_KEY = 'maubots.section'
export function rememberSection(): void {
  try {
    const saved = localStorage.getItem(SECTION_KEY)
    if (saved === 'connect' || saved === 'store' || saved === 'account') ui.section = saved
  } catch {
    // Storage can be unavailable; the default is fine.
  }
}
export function pickSection(section: Section, botId: string | null = null): void {
  try {
    if (section !== 'bot' && section !== 'add') localStorage.setItem(SECTION_KEY, section)
  } catch {
    // Remembering is a convenience only.
  }
  patch({ section, botId, botTab: 'setup', detail: section === 'bot' ? ui.detail : null })
  if (section === 'bot' && botId) void openBot(botId)
  if (section === 'add') void openAddBot()
}

export async function run<T>(task: () => Promise<T>): Promise<T | undefined> {
  patch({ busy: true, error: null })
  try {
    return await task()
  } catch (e) {
    ui.error = e instanceof Error ? e.message : String(e)
    return undefined
  } finally {
    patch({ busy: false })
  }
}

/** Every panel request to the worker. The input goes through `requestInput` first: Orca refuses a key set to `undefined` (request-input.ts). */
export const request = ((name: string, ...args: unknown[]) =>
  (orca.plugin.request as (n: string, ...a: unknown[]) => Promise<unknown>)(name, ...(args.length > 0 ? [requestInput(args[0]), ...args.slice(1)] : []))) as typeof orca.plugin.request
/** How often the panel reads the bot list again to catch a picture changed in Orca. */
export const BOT_LIST_REFRESH_MS = 10_000

export async function start(): Promise<void> {
  let pendingOnLoad: PendingAddView | null = null
  orca.plugin.on('connections.changed', (s) => patch({ connections: s.connections }))
  orca.plugin.on('bots.changed', (s) => {
    patch({ bots: s.bots })
    followPending(s.pendingAdd)
  })
  orca.plugin.on('bot.changed', ({ botId }) => {
    if (ui.botId === botId && ui.section === 'bot') void loadDetail(botId)
  })
  orca.plugin.on('engine.changed', (engine) => patch({ engine }))
  orca.plugin.on('video.show', (show) => patch({ show }))
  orca.plugin.on('imageEngine.changed', (imageEngine) => patch({ imageEngine }))
  // A bot's picture is changed in Orca, which does not tell the plugin: read the list again now and then, and redraw only when it differs.
  setInterval(() => {
    if (document.hidden) return
    void request('bots.list').then((s) => {
      if (JSON.stringify(s.bots) !== JSON.stringify(ui.bots)) patch({ bots: s.bots })
    }).catch(() => undefined)
  }, BOT_LIST_REFRESH_MS)
  // While the engine page is open and the license service is still preparing the engine, ask again every minute.
  setInterval(() => {
    const waiting = ui.engine && !ui.engine.ready && !ui.engine.running && (ui.engine.problem === 'engine_pending' || ui.engine.problem === 'frame_offline')
    if (ui.section === 'bot' && waiting) void loadEngine(true)
  }, 60_000)
  orca.plugin.on('telegram.changed', (s) => {
    if (ui.botId === s.orcaBotId && ui.detail) patch({ detail: { ...ui.detail, telegram: s } })
  })
  // A brief finished, or a sync pass stored something new: the list is the new state, and the open thread is read again.
  orca.plugin.on('cskh.changed', (s) => {
    if (ui.botId !== s.botId) return
    patch({ cskh: s, threadTried: null })
    const open = ui.conversation ?? s.conversations[0]?.id
    if (open && ui.botTab === 'view:cskh-inbox') void loadThread(s.botId, open)
  })
  // A batch is waiting for a code, or one ran: the open screen shows it at once.
  orca.plugin.on('banhang.changed', (s) => {
    if (ui.botId === s.botId) patch({ banhang: s })
  })
  const settle = <T>(p: Promise<T>, apply: (v: T) => void) => p.then(apply).catch(() => undefined)
  await Promise.all([
    settle(request('connections.list'), (s) => patch({ connections: s.connections })),
    settle(request('bots.list'), (s) => {
      patch({ bots: s.bots })
      pendingOnLoad = s.pendingAdd
    }),
    settle(request('templates.list'), (s) => patch({ templates: s.templates, templateProblems: s.problems })),
  ])
  // The templates are known now: an add still pending in the worker (the panel was hidden or reloaded) comes back.
  followPending(pendingOnLoad)
}

// ---- Kết nối ----------------------------------------------------------------------------------

export function openConnection(id: string | null): void {
  ui.draft = emptyDraft()
  const row = ui.connections?.find((c) => c.id === id)
  if (row?.kind === 'pancake') ui.draft = { ...emptyDraft(), label: row.label, pageKind: row.pageKind, interval: String(row.intervalMinutes) }
  if (row?.kind === 'nhanh') ui.draft = { ...emptyDraft(), label: row.label, appId: row.appId, businessId: row.businessId, interval: String(row.intervalMinutes) }
  if (id === 'new:nhanh') ui.draft = { ...emptyDraft(), interval: '60' }
  patch({ connOpen: id })
}

export async function addConnection(kind: 'pancake' | 'nhanh'): Promise<void> {
  const d = ui.draft
  const state = await run(() =>
    kind === 'pancake'
      ? request('connections.add', { kind, label: d.label.trim() || undefined, pageId: d.pageId.trim(), pageKind: d.pageKind, intervalMinutes: Number(d.interval) || undefined, token: d.token.trim() })
      : request('connections.add', { kind, label: d.label.trim() || undefined, appId: d.appId.trim(), businessId: d.businessId.trim(), accessToken: d.token.trim(), intervalMinutes: Number(d.interval) || undefined }),
  )
  if (!state) return
  const created = state.connections.at(-1)
  ui.draft = emptyDraft()
  patch({ connections: state.connections, connOpen: null })
  // Saving never calls the service; the first read follows at once so a refusal shows in the row.
  if (created) await checkConnection(created.id)
}

export async function saveConnection(id: string): Promise<void> {
  const d = ui.draft
  const row = ui.connections?.find((c) => c.id === id)
  if (!row) return
  const base = { connectionId: id, label: d.label.trim() || undefined, ...(d.token.trim() ? { token: d.token.trim() } : {}) }
  const patchInput = row.kind === 'pancake' ? { ...base, pageKind: d.pageKind, intervalMinutes: Number(d.interval) || undefined } : { ...base, appId: d.appId.trim(), businessId: d.businessId.trim(), intervalMinutes: Number(d.interval) || undefined }
  const state = await run(() => request('connections.update', patchInput))
  if (!state) return
  ui.draft = emptyDraft()
  patch({ connections: state.connections, connOpen: null })
  if (d.token.trim()) await checkConnection(id)
}

export async function checkConnection(id: string): Promise<void> {
  const state = await run(() => request('connections.check', { connectionId: id }))
  if (state) patch({ connections: state.connections })
}

export async function removeConnection(id: string): Promise<void> {
  const state = await run(() => request('connections.remove', { connectionId: id }))
  if (state) patch({ connections: state.connections, connOpen: null })
}

// ---- Bot của tôi ------------------------------------------------------------------------------

export async function loadDetail(botId: string): Promise<void> {
  const before = ui.detail?.bot.orcaBotId === botId ? ui.detail.form.settings : null
  await loadBotDetail(botId, { get: (id) => request('bot.get', { botId: id }), list: () => request('bots.list'), current: () => ui.botId, patch })
  // The bot changed a table the customer was editing: the bot's rows win, so nothing the bot wrote is saved over.
  const after = ui.detail?.bot.orcaBotId === botId ? ui.detail.form.settings : null
  if (before && after && Object.keys(ui.tables).length) {
    const kept = withoutStaleDrafts(ui.tables, before, after)
    if (Object.keys(kept).length !== Object.keys(ui.tables).length) patch({ tables: kept, tableEdit: ui.tableEdit && kept[ui.tableEdit.id] !== undefined ? ui.tableEdit : null })
  }
}

export async function openBot(botId: string): Promise<void> {
  patch({ setting: {}, tables: {}, tableEdit: null, tg: { token: '', chat: null }, dmConversation: null, picked: null, groups: [], groupsFor: null, notes: null, notesDraft: { soul: null, skills: {} }, messagesFor: null, messages: [], cskh: null, conversation: null, thread: null, threadTried: null, market: { q360Key: '', appKey: '', appSecret: '', code: '' }, banhang: null, sanChannel: 'all', codeCopied: null })
  await loadDetail(botId)
  if (ui.detail?.template.capabilities?.includes('video-engine')) await loadEngine()
  if (ui.detail?.template.capabilities?.includes('image-engine')) await loadImageEngine()
}

/** The video engine's state; `poll`: the page's own minute timer (the worker restarts a wait only). */
export async function loadEngine(poll = false): Promise<void> {
  try {
    patch({ engine: await request('engine.state', { poll }) })
  } catch (e) {
    patch({ error: e instanceof Error ? e.message : String(e) })
  }
}

/** The image engine's state; opening the page starts the install when it is not ready, the minute poll never does. */
export async function loadImageEngine(poll = false): Promise<void> {
  try {
    patch({ imageEngine: await request('imageEngine.state', { poll }) })
  } catch (e) {
    patch({ error: e instanceof Error ? e.message : String(e) })
  }
}

export async function retryImageEngine(): Promise<void> {
  const imageEngine = await run(() => request('imageEngine.retry'))
  if (imageEngine) patch({ imageEngine })
}

export async function retryEngine(): Promise<void> {
  const engine = await run(() => request('engine.retry'))
  if (engine) patch({ engine })
}

export function pickBotTab(tab: BotTab): void {
  patch({ botTab: tab })
  if (tab === 'notes' && ui.botId) void loadNotes(ui.botId)
  if (tab === 'view:cskh-inbox' && ui.botId) void loadInbox(ui.botId)
  if (tab === 'view:banhang-san' && ui.botId) void loadBanhang(ui.botId)
}

const apply = (detail: BotDetail | undefined) => {
  if (detail) patch({ detail })
  return detail
}

export async function installHere(botId: string, templateId: string, name?: string): Promise<boolean> {
  const result = await run(() => request('bot.install', { botId, templateId, name }))
  if (!result) return false
  const bots = await request('bots.list').catch(() => null)
  patch({ detail: result.detail, ...(bots ? { bots: bots.bots } : {}) })
  return true
}

export async function reinstall(botId: string): Promise<void> {
  const result = await run(() => request('bot.reinstall', { botId }))
  if (result) patch({ detail: result.detail })
}

export async function removeFromBot(botId: string): Promise<{ stayed: { path: string; reason: string }[] } | undefined> {
  const result = await run(() => request('bot.remove', { botId }))
  if (!result) return undefined
  const bots = await request('bots.list').catch(() => null)
  patch({ section: 'add', botId: null, detail: null, notice: removeNotice(result.stayed), ...(bots ? { bots: bots.bots } : {}) })
  return result
}

/** Xóa bot: the template comes off, then the bot is deleted in Orca; the page leaves the bot for Thêm bot. */
export async function deleteBot(botId: string): Promise<void> {
  const result = await run(() => request('bot.delete', { botId }))
  const bots = await request('bots.list').catch(() => null)
  if (result || (bots && !bots.bots.some((b) => b.orcaBotId === botId))) patch({ section: 'add', botId: null, detail: null, ...(bots ? { bots: bots.bots } : {}) })
}

export async function saveSettings(): Promise<void> {
  const d = ui.detail
  if (!d) return
  const settings: BotSettings = {}
  for (const def of d.template.settings) {
    const typed = ui.setting[def.id]
    if (typed === undefined || def.type === 'table') continue
    settings[def.id] = def.type === 'boolean' ? typed === 'true' : def.type === 'text' ? typed : def.type === 'number' && typed.trim() === '' ? '' : Number(typed)
  }
  Object.assign(settings, tablesToSave(ui.tables))
  if (apply(await run(() => request('bot.settings.save', { botId: d.bot.orcaBotId, settings })))) patch({ setting: {}, tables: {}, tableEdit: null })
}

// ---- Thiết lập tables ---------------------------------------------------------------------------

export function openTableRow(def: TableDef, index: number): void {
  const d = ui.detail
  if (d) patch({ tableEdit: openRow(def, currentRows(def, d.form.settings[def.id], ui.tables), index) })
}

/** One field of the open row; typing does not redraw (the field keeps its focus), a checkbox or select does. */
export function setRowField(columnId: string, value: string | boolean, repaint = true): void {
  if (!ui.tableEdit) return
  ui.tableEdit = setField(ui.tableEdit, columnId, value)
  if (repaint) patch({})
}

export function saveRow(def: TableDef): void {
  const d = ui.detail
  const editor = ui.tableEdit
  if (!d || !editor) return
  const done = commitRow(def, currentRows(def, d.form.settings[def.id], ui.tables), editor)
  if (done.ok) patch({ tables: { ...ui.tables, [def.id]: done.rows }, tableEdit: null })
  else patch({ tableEdit: { ...editor, error: done.message } })
}

export function cancelRow(): void {
  patch({ tableEdit: null })
}

export function deleteRow(def: TableDef, index: number): void {
  const d = ui.detail
  if (d) patch({ tables: { ...ui.tables, [def.id]: removeRow(currentRows(def, d.form.settings[def.id], ui.tables), index) }, tableEdit: null })
}

export async function bindSlot(slot: string, connectionIds: string[], conversations?: string[]): Promise<void> {
  const d = ui.detail
  if (!d) return
  if (apply(await run(() => request('bot.bindings.save', { botId: d.bot.orcaBotId, slot, connectionIds, conversations })))) patch({ picked: null })
}

export async function loadGroups(connectionId: string): Promise<void> {
  const d = ui.detail
  if (!d) return
  patch({ groupsFor: connectionId })
  const answer = await run(() => request('groups.list', { botId: d.bot.orcaBotId, connectionId, search: ui.groupSearch }))
  if (answer) patch({ groups: answer.groups })
}

export function toggleGroup(slot: string, id: string, on: boolean): void {
  const chosen = ui.picked ?? ui.detail?.form.bindings[slot]?.filter?.conversations ?? []
  patch({ picked: on ? [...new Set([...chosen, id])] : chosen.filter((x) => x !== id) })
}

export async function saveTelegram(channel: string, chatId?: string): Promise<void> {
  const d = ui.detail
  if (!d) return
  const bossChatId = (chatId ?? ui.tg.chat ?? d.telegram?.bossChatId ?? '').trim()
  const token = ui.tg.token.trim()
  if (apply(await run(() => request('bot.telegram.save', { botId: d.bot.orcaBotId, channel, ...(token ? { token } : {}), bossChatId })))) patch({ tg: { token: '', chat: null } })
}

export async function saveMarket(provider: 'q360' | 'lazada'): Promise<void> {
  const d = ui.detail
  if (!d) return
  const m = ui.market
  const body = provider === 'q360' ? { key: m.q360Key } : { appKey: m.appKey, appSecret: m.appSecret }
  if (apply(await run(() => request('bot.market.save', { botId: d.bot.orcaBotId, provider, ...body })))) patch({ market: provider === 'q360' ? { ...m, q360Key: '' } : { ...m, appKey: '', appSecret: '' } })
}

export async function checkMarket(provider: 'q360' | 'lazada'): Promise<void> {
  const d = ui.detail
  if (d) apply(await run(() => request('bot.market.check', { botId: d.bot.orcaBotId, provider })))
}

export async function sendLazadaCode(): Promise<void> {
  const d = ui.detail
  if (!d) return
  if (apply(await run(() => request('bot.market.lazadaCode', { botId: d.bot.orcaBotId, code: ui.market.code })))) patch({ market: { ...ui.market, code: '' } })
}

export async function removeMarket(provider: 'q360' | 'lazada'): Promise<void> {
  const d = ui.detail
  if (d) apply(await run(() => request('bot.market.remove', { botId: d.bot.orcaBotId, provider })))
}

export async function saveDm(channel: string, connectionId: string): Promise<void> {
  const d = ui.detail
  if (!d) return
  const conversationId = (ui.dmConversation ?? d.form.channels[channel]?.conversationId ?? '').trim()
  if (apply(await run(() => request('bot.channel.save', { botId: d.bot.orcaBotId, channel, connectionId, conversationId })))) patch({ dmConversation: null })
}

/** "Chạy báo cáo ngay": asks Orca to run one of the bot's scheduled reports now. */
export async function runReport(key: string): Promise<void> {
  const d = ui.detail
  if (!d) return
  const done = await run(() => request('bot.report.run', { botId: d.bot.orcaBotId, key }))
  if (done) patch({ notice: 'Đã yêu cầu Orca chạy báo cáo. Khi xong, báo cáo hiện ở đây và đến kênh của sếp.' })
}

export async function showMessages(connectionId: string, conversationId: string): Promise<void> {
  const d = ui.detail
  if (!d) return
  patch({ messagesFor: { connectionId, conversationId } })
  const answer = await run(() => request('messages.list', { botId: d.bot.orcaBotId, connectionId, conversationId }))
  patch({ messages: answer?.messages ?? [] })
}

// ---- Ghi chú của tổ chức and Cập nhật ---------------------------------------------------------------

export async function loadNotes(botId: string): Promise<void> {
  const notes = await run(() => request('bot.notes.get', { botId }))
  if (notes) patch({ notes, notesDraft: { soul: null, skills: {} } })
}

export async function saveNotes(): Promise<void> {
  const d = ui.detail
  if (!d) return
  const skills = Object.entries(ui.notesDraft.skills).map(([ability, text]) => ({ ability, text }))
  const notes = await run(() => request('bot.notes.save', { botId: d.bot.orcaBotId, ...(ui.notesDraft.soul !== null ? { soul: ui.notesDraft.soul } : {}), skills }))
  if (notes) patch({ notes, notesDraft: { soul: null, skills: {} } })
}

export async function resolveConflict(path: string, choice: 'keep' | 'replace' | 'merge'): Promise<void> {
  const d = ui.detail
  if (!d) return
  const detail = apply(await run(() => request('bot.conflicts.resolve', { botId: d.bot.orcaBotId, path, choice })))
  if (detail) {
    const bots = await request('bots.list').catch(() => null)
    if (bots) patch({ bots: bots.bots })
  }
}

// ---- Thêm bot --------------------------------------------------------------------------------

function addBotFlow(): AddBotFlow {
  return new AddBotFlow({
    roster: async () => (await request('orca.roster')).bots as RosterBot[],
    offer: (input) => request('bot.offer', input),
    start: (input) => request('addbot.start', input),
    agents: async () => await request('agents.list'),
    offered: async (chat) => void (await request('addbot.offered', { chat })),
    poll: async () => (await request('addbot.poll')).pendingAdd,
    cancel: async () => void (await request('addbot.cancel')),
    templates: () => ui.templates,
    changed: () => patch({}),
  })
}

/** A pending add from the worker: restored when this panel has none open, and shown at once when the bot was found. */
function followPending(pending: PendingAddView | null): void {
  if (!pending) {
    // The worker ended the add: an open page stops waiting (nothing to restore when there is none).
    ui.addBot?.apply(null)
    return
  }
  const flow = ui.addBot ?? addBotFlow()
  flow.apply(pending)
  if (flow.view().step === 'closed') return
  patch({ addBot: flow })
  if (pending.found && ui.section !== 'add') patch({ section: 'add', botId: null })
}

export async function openAddBot(): Promise<void> {
  const templates = await request('templates.list').catch(() => null)
  if (templates) patch({ templates: templates.templates, templateProblems: templates.problems })
  // An add still waiting for its bot stays as it is when the customer comes back to this page.
  if (ui.addBot?.waiting || ui.addBot?.view().step === 'guided' || ui.addBot?.view().step === 'offered') {
    patch({})
    return
  }
  const flow = addBotFlow()
  patch({ addBot: flow, addPicked: null })
  flow.open()
}

/** "Đóng" on the page: forget the pending add and leave. */
export async function cancelAddBot(): Promise<void> {
  await ui.addBot?.cancel().catch(() => undefined)
  patch({ addBot: null, addPicked: null })
  pickSection('connect')
}

/** A template was picked: the page now asks which agent the new bot runs on. */
export async function chooseTemplate(template: TemplateView): Promise<void> {
  await ui.addBot?.pickTemplate(template)
}

/** The agent is chosen: offer the card (or show the guided steps) and start the worker's wait for the new bot. */
export async function confirmAgent(template: TemplateView, agent: AgentChoice): Promise<void> {
  const flow = ui.addBot
  if (!flow) return
  patch({ addPicked: template.id })
  await run(() => flow.choose(template, agent))
}

export async function installFound(templateId: string, bot: RosterBot): Promise<void> {
  if (!(await installHere(bot.id, templateId, bot.name))) return
  ui.addBot?.close()
  patch({ addBot: null, section: 'bot', botId: bot.id, botTab: 'setup' })
}

// ---- Trợ lý CSKH, Hội thoại -------------------------------------------------------------------

/** The inbox of one bot: only the pages that bot is bound to. */
export async function loadInbox(botId: string): Promise<void> {
  if (ui.cskh && ui.cskh.botId !== botId) patch({ cskh: null, conversation: null, thread: null, threadTried: null, query: '', page: 'all', filter: 'all' })
  const state = await run(() => request('cskh.state', { botId }))
  if (state && ui.botId === botId) patch({ cskh: state })
}

export async function loadThread(botId: string, conversationId: string): Promise<void> {
  ui.threadTried = conversationId
  try {
    const thread = await request('cskh.thread', { botId, conversationId })
    if (ui.botId === botId) patch({ thread })
  } catch (e) {
    patch({ error: e instanceof Error ? e.message : String(e) })
  }
}

export async function briefNow(botId: string, conversationId: string): Promise<void> {
  patch({ copied: null, draftIndex: 0 })
  const next = await run(() => request('cskh.brief', { botId, conversationId }))
  if (next) patch({ cskh: next })
}

export async function copyText(text: string): Promise<void> {
  const ok = await run(() => request('cskh.copy', { text }))
  if (ok) patch({ copied: text })
}

export function openConversation(botId: string, id: string): void {
  patch({ conversation: id, thread: null, threadTried: null, view: 'chat', draftIndex: 0, copied: null })
  void loadThread(botId, id)
}

// ---- Trợ lý bán hàng sàn, Bán hàng sàn -------------------------------------------------------------

export async function loadBanhang(botId: string): Promise<void> {
  if (ui.banhang && ui.banhang.botId !== botId) patch({ banhang: null, sanChannel: 'all', codeCopied: null })
  const state = await run(() => request('banhang.state', { botId }))
  if (state && ui.botId === botId) patch({ banhang: state })
}

/** "Tạo mã mới" for a batch whose code this session no longer holds. */
export async function renewCode(botId: string, batchId: string): Promise<void> {
  const state = await run(() => request('banhang.newCode', { botId, batchId }))
  if (state) patch({ banhang: state, codeCopied: null })
}

export async function copyCode(batchId: string, code: string): Promise<void> {
  const ok = await run(() => request('cskh.copy', { text: code }))
  if (ok) patch({ codeCopied: batchId })
}
