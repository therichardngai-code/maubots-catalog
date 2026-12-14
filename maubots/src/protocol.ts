// The panel <-> worker contract, declared once: src/panel/ and src/worker.ts both read it.
// Every bot request carries the Orca bot id; every connection request carries the connection id.
export {}
import type { BotPicture } from './panel/bot-picture.ts'
export type { BotPicture }
import type { Answer, StartAnswer } from './video/studio-service.ts'
import type { FolderAnswer } from './video/folder-list.ts'
import type { EditAnswer, ExportState, JobView, PreviewState, VideoCurrent as VideoCurrentRow } from './video/video-service.ts'
import type { EditOp } from './video/job-edits.ts'

export type BotRef = { id: string; name: string }
export type PageKind = 'zalo_personal' | 'fanpage' | 'zalo_oa' | 'marketplace'

/** What the last read of a connection said; `ok` is null until one happened. */
export type ConnectionHealth = { ok: boolean | null; error: string | null; authError: boolean; at: number | null }

export type ConnectionRow =
  | {
      id: string
      kind: 'pancake'
      label: string
      pageId: string
      pageKind: PageKind
      intervalMinutes: number
      hasToken: boolean
      /** Names of the bots bound to it ("Đang dùng bởi"). */
      usedBy: string[]
      health: ConnectionHealth
      /** Present while a bot is bound: the sync loop's own state. */
      sync: { syncing: boolean; backfillConversations: number | null; lastSyncAt: number | null; counts: { conversations: number; messages: number } | null } | null
    }
  | {
      id: string
      kind: 'nhanh'
      label: string
      appId: string
      businessId: string
      /** Minutes between two reads of the recent orders. */
      intervalMinutes: number
      hasToken: boolean
      usedBy: string[]
      health: ConnectionHealth
      checks: { dataset: 'depot' | 'shop' | 'product' | 'order'; rows: number; error: string | null }[]
      /** Present while a bot is bound: the sync loop's own state (`orders` is how many the local store holds). */
      sync: { syncing: boolean; firstPass: boolean; lastSyncAt: number | null; orders: number | null } | null
    }
export type ConnectionsState = { connections: ConnectionRow[] }

export type SlotView = { id: string; kind: string; pageKinds: string[]; multiple: boolean; purpose: string; filter?: string; optional?: boolean }
export type ChannelView = { id: string; kind: string; own?: boolean; slot?: string; optional?: boolean }
import type { BotSettings, ColumnDef, SettingValue, TableRow } from './template-manifest.ts'
export type { BotSettings, ColumnDef, SettingValue, TableRow }
export type SettingView = { id: string; label: string; type: 'hour' | 'number' | 'text' | 'boolean' | 'table'; default: SettingValue; min?: number; max?: number; options?: string[]; /** The columns of a `table` setting. */ columns?: ColumnDef[] }

/** A template as the panel needs it: what to ask in Thiết lập and which views it brings. */
export type TemplateView = { id: string; name: string; version: string; suggestedName: string; slots: SlotView[]; channels: ChannelView[]; settings: SettingView[]; views: string[]; capabilities: string[]; /** A name from the panel's icon set: what the template looks like where no Orca picture is shown. */ icon: string }

export type BotRow = {
  orcaBotId: string
  name: string
  template: string
  templateName: string
  version: string
  /** `error`: its home is gone from Orca; `attention`: open conflicts or a channel that does not work. */
  health: 'ok' | 'attention' | 'error'
  conflicts: number
  /** The picture Orca shows for the bot; null: none could be read, the panel draws the template's icon. */
  picture: BotPicture | null
  /** The screens the bot's template names (`views` of its manifest): the rail shows Xưởng Video for a bot that has `dung-video`. */
  views: string[]
}
/** The Thêm bot in progress, kept by the worker: the template, and the Orca bot that appeared for it (`found`). */
/** An agent (provider) Orca can run a bot on, as `orca agent installed` lists it; `default` is Orca's own preference. */
export type InstalledAgent = { id: string; name: string; default: boolean }
/** The agent the customer chose for the new bot; null: none passed, Orca uses the bot that raises the card. */
export type AgentChoice = { id: string; name: string } | null
/** `agent`: what the customer chose for the new bot. `chat`: the bot whose chat holds the prefilled Create bot card, once an offer was made. */
export type PendingAddView = { templateId: string; templateName: string; suggestedName: string; startedAt: number; found: RosterBot | null; chat: string | null; agent: AgentChoice }
export type BotsState = { bots: BotRow[]; pendingAdd: PendingAddView | null }

export type Binding = { connectionIds: string[]; filter?: { conversations?: string[] } }
export type ChannelRecord = { bossChatId?: string; connectionId?: string; conversationId?: string }
export type BotForm = { bindings: Record<string, Binding>; channels: Record<string, ChannelRecord>; settings: BotSettings }

export type TelegramState = {
  orcaBotId: string
  hasToken: boolean
  /** The boss's chat id; empty until chosen. */
  bossChatId: string
  /** The Telegram bot's @username once the token checked out. */
  botUsername: string | null
  /** Listening for the boss's questions. */
  listening: boolean
  /** Why Telegram is not working (bad token, webhook set, another poller, token in use). */
  error: string | null
  /** Recent chats that wrote to the bot but are not the boss: pick the boss's chat from these. */
  strangers: { chatId: number; name: string; username: string | null }[]
}

export type ConflictRowView = {
  path: string
  kind: 'soul' | 'skill' | 'automation'
  reason: 'edited' | 'markers_damaged' | 'customer_file'
  version: string
  detail: string
  /** The customer's text, and the template's new text. */
  current: string
  next: string
  canMerge: boolean
}
export type OrgNotes = { soul: string; skills: { ability: string; text: string }[] }
/** A report the bot sent through `deliver`, and where it went. */
export type DeliveredReport = { text: string; at: number; results: { target: string; ok: boolean; detail: string }[] }

/**
 * One scheduled automation of the bot's template (a report): its key, the cron the template wants under the bot's settings, and
 * whether Orca still has it. `edited`: the customer changed it in Orca, so Orca keeps its own time and `cron` is not what runs.
 */
export type AutomationRow = { key: string; name: string; cron: string; timezone: string; state: 'ready' | 'edited' | 'deleted' | 'not_installed' }

export type BotDetail = {
  bot: BotRow
  template: TemplateView
  form: BotForm
  telegram: TelegramState | null
  /** The marketplace connections of a template that names `marketplace`; null for every other. */
  market: MarketView | null
  conflicts: ConflictRowView[]
  /** Views of the template the frame has screens for, and views that need a newer frame. */
  views: { shown: string[]; needsUpdate: string[] }
  lastReport: DeliveredReport | null
  /** The template's automations as installed, for the screens that show or run them (Báo cáo). */
  automations: AutomationRow[]
  /** Cập nhật: what the last update check says, and the version "Quay lại bản trước" goes back to (null: none kept). */
  update: UpdateView
  /** The names of the pages the Pancake slots are bound to, for the tool-free summary. */
  error: string | null
}

/** `current`: up to date; `available`: Cập nhật lên `latest`; `renew`: Gia hạn để cập nhật; `locked`: not owned or the trial is over; `unknown`: not asked (signed out, offline). */
export type UpdateView = { installed: string; latest: string | null; available: string | null; state: 'current' | 'available' | 'renew' | 'locked' | 'unknown'; message: string | null; previousVersion: string | null }

/** One connection to a marketplace as the Kết nối sàn card shows it: never a key or token, only the last four characters of what was saved. */
export type MarketShopView = { channel: 'shopee' | 'tiktok' | 'lazada'; marketId: string; name: string | null }
export type MarketErrorView = { code: string; message: string; next: string; sourceIp: string | null }
export type MarketProviderView = {
  /** A key (Quantri360) or an App Key and Secret (Lazada) is saved. */
  saved: boolean
  /** Lazada: a token exists, so the shop approved the app. Quantri360: the last check listed shops. */
  connected: boolean
  last4: string | null
  shops: MarketShopView[]
  /** When the last check ran (this session), or null. */
  checkedAt: number | null
  error: MarketErrorView | null
  /** Lazada only: the page the shop owner approves the app on, and when the access token ends. */
  authorizeUrl: string | null
  tokenExpiresAt: number | null
}
export type MarketView = { q360: MarketProviderView; lazada: MarketProviderView }

/** Bán hàng sàn: what the tools wrote for the owner's screen. Prices are shown here (this is the owner's screen), not in chat. */
export type BanhangPriceRow = { kind: 'price' | 'product' | 'sourcing' | 'export'; sku: string; channel: string | null; shopId: string | null; at: string; question: string; data: Record<string, unknown> }
export type BanhangChangeRow = { sku: string; field: string; old: unknown; new: unknown }
export type BanhangWriteView = {
  batchId: string
  kind: string
  channel: string
  shopId: string | null
  createdAt: number
  expiresAt: number
  changes: BanhangChangeRow[]
  skipped: { sku: string; reason: string }[]
  /** The one-time code, only while it is held in memory for a batch that can still be confirmed. */
  code: string | null
  /** A valid batch whose code the frame no longer holds (restart): "Tạo mã mới" is offered. */
  canRenew: boolean
  state: 'pending' | 'running' | 'done' | 'stopped'
  written: number
  stoppedAt: string | null
  error: string | null
  readBack: { sku: string; matches: boolean; differs: string[] }[]
}
export type BanhangState = { botId: string; updatedAt: string; prices: BanhangPriceRow[]; pending: BanhangWriteView[]; finished: BanhangWriteView[] }

/** The sign-in in progress (Tài khoản → Đăng nhập): the code the customer confirms in the browser. */
export type SignInPanelView = { phase: 'waiting' | 'denied' | 'expired' | 'error'; userCode: string; verifyUrl: string; expiresAt: number; slowDown: boolean; message: string | null }

/** `signed_out`, `active`, `offline` (the last lease still holds) or `released` (this computer's seat was taken or released). */
export type LicenseView = {
  status: 'signed_out' | 'active' | 'offline' | 'released'
  /** A dev build with no license keys: nothing is checked. */
  open: boolean
  channel: string
  email: string | null
  machine: string | null
  seatN: number | null
  /** Seats an account has, and the seat swaps it may make in a month (from the catalog; null until the catalog was read). */
  maxSeats: number | null
  swapLimit: number | null
  /** The account page on the website, where the other computer and the swaps are managed. */
  accountUrl: string
  products: Record<string, string>
  trials: Record<string, string>
  signIn: SignInPanelView | null
  error: string | null
}

export type StoreItemState = 'owned' | 'renew' | 'trial' | 'none'
export type StoreItemView = {
  id: string
  kind: 'template' | 'bundle'
  title: string
  items: string[]
  state: StoreItemState
  updatesUntil: string | null
  trialDaysLeft: number | null
  price: { list: number; discountPct: number | null; discountUntil: string | null; after: number; free: boolean }
  trialDays: number
  canTrial: boolean
  canBuy: boolean
  version: string | null
}

/** A newer MauBots is listed: "Có bản mới MauBots" with "Cập nhật ngay". */
export type FrameNoticeView = { version: string; notes: string | null; releasedAt: string; required: boolean }

export type StoreState = {
  items: StoreItemView[]
  /** The list is the last one read: the network could not be reached. */
  offline: boolean
  fetchedAt: number | null
  license: LicenseView
  frameUpdate: FrameNoticeView | null
  /** Why the list is empty, when the server could not be read and nothing was kept. */
  error: string | null
}

/** The order as the QR sheet shows it (see `OrderView` in store/orders-client.ts). */
export type OrderPanelView = {
  orderId: string
  status: 'pending' | 'paid' | 'expired' | 'cancelled' | string
  item: string
  payCode: string
  promoCode: string | null
  listAmount: number
  templateDiscount: number
  codeDiscount: number
  amount: number
  expiresAt: string
  transferNote: string
  bank: { bin: string; account: string; name: string | null }
  qr: string | null
  noteOutsideQr: boolean
  paidAt: string | null
}

export type RosterBot = { id: string; name: string; agent: string; paused: boolean }
export type InstallResult = { detail: BotDetail; summary: { soul: string; tools: Record<string, string>; conflicts: number; automationsCreated: number } }
export type RemoveResult = { stayed: { path: string; reason: string }[]; removedTools: string[] }
export type OfferResult = { offered: boolean; chat: string | null; reason: string | null }

export type GroupRow = { conversationId: string; title: string; messageCount: number; selected: boolean }
export type MessageRow = { id: string; time: string; sender: string; text: string }

export type { EngineView } from './video-engine/engine-service.ts'
export type { ImageEngineView } from './image-engine/image-engine-service.ts'
export type { BriefSignal, BriefTone, Briefing } from '@maubots/template-cskh/lib/briefing.ts'
import type { Briefing } from '@maubots/template-cskh/lib/briefing.ts'
import type { EngineView } from './video-engine/engine-service.ts'
import type { ImageEngineView } from './image-engine/image-engine-service.ts'
/** One conversation in the inbox list: the customer, the page it came on, and whether their orders were found. */
export type CskhConversationRow = {
  id: string
  title: string
  /** The label of the Pancake page the conversation came on. */
  page: string
  /** When the last message came in, `YYYY-MM-DDTHH:mm` (Vietnam time). */
  at: string
  preview: string
  /** The page gave a phone number for this customer, so their orders can be found. */
  phoneKnown: boolean
  /** Orders found for this customer in the bound Nhanh account. */
  orderCount: number
}
/** One conversation opened: its messages, the customer and the customer's orders (newest first). */
export type CskhThread = {
  id: string
  title: string
  page: string
  at: string
  messages: { role: 'customer' | 'operator'; text: string; at: string }[]
  customer: { id: string; name: string; phoneKnown: boolean; orderCount: number; spent: string; /** `YYYY-MM-DD` of their first order, or empty. */ firstOrder: string }
  orders: { id: string; label: string; status: string; total: string; date: string }[]
  /** "chưa ghép được đơn" when the chat has no phone number to find orders by. */
  flag: string | null
}
export type CskhBrief = { briefing: Briefing; elapsedMs: number; at: number }
/** The Hội thoại screen of one bot: only the pages that bot is bound to. */
export type CskhState = {
  botId: string
  botName: string
  /** Labels of the pages this bot reads. */
  pages: string[]
  /** A Nhanh account is bound, so orders can be found. */
  hasOrders: boolean
  conversations: CskhConversationRow[]
  /** The conversation being briefed now, or null. */
  running: string | null
  /** The last brief of each conversation, by conversation id; kept on disk. */
  briefs: Record<string, CskhBrief>
  error: string | null
}


/** Xưởng Video: the screens of Studio (reelcrew's own page, served from the plugin) and of Phòng sửa. Their shapes live with the worker service. */
export type StudioStart = StartAnswer
export type StudioReply<T = unknown> = Answer<T>
export type VideoCurrent = VideoCurrentRow
export type VideoJobView = JobView
export type VideoEditAnswer = EditAnswer
export type VideoPreviewState = PreviewState
export type VideoExportState = ExportState
export type VideoEditOp = EditOp

declare module 'orca' {
  interface PluginRequests {
    'connections.list': { output: ConnectionsState }
    'connections.add': {
      input:
        | { kind: 'pancake'; label?: string; pageId: string; pageKind: PageKind; intervalMinutes?: number; token: string }
        | { kind: 'nhanh'; label?: string; appId: string; businessId: string; accessToken: string; intervalMinutes?: number }
      output: ConnectionsState
    }
    /** `token` replaces the stored token only when non-empty. */
    'connections.update': { input: { connectionId: string; label?: string; pageKind?: PageKind; intervalMinutes?: number; appId?: string; businessId?: string; token?: string }; output: ConnectionsState }
    /** Refused while a bot is bound to it (`connection.in_use`). */
    'connections.remove': { input: { connectionId: string }; output: ConnectionsState }
    /** Reads the connection once with its saved credentials and shows the result. */
    'connections.check': { input: { connectionId: string }; output: ConnectionsState }

    'templates.list': { output: { templates: TemplateView[]; problems: string[] } }
    'bots.list': { output: BotsState }
    /** This computer's Orca bots (not the frame's own list), for Thêm bot. */
    'orca.roster': { output: { bots: RosterBot[] } }
    /** The agents installed in Orca, for the choice on Thêm bot. A failed call answers an empty list and the error. */
    'agents.list': { output: { agents: InstalledAgent[]; error: string | null } }
    /** Starts looking for the bot the customer is about to create; `baseline` is the bot ids Orca had. Replaces an earlier one. */
    'addbot.start': { input: { templateId: string; suggestedName: string; baseline: string[]; agent: AgentChoice }; output: PendingAddView }
    /** Records which bot's chat holds the prefilled card, so a reloaded panel still says so. */
    'addbot.offered': { input: { chat: string }; output: { ok: true } }
    /** Reads Orca's bot list now ("Tôi đã tạo bot"). */
    'addbot.poll': { output: { pendingAdd: PendingAddView | null } }
    /** The customer gave up: forget the pending add. */
    'addbot.cancel': { output: { ok: true } }
    'bot.get': { input: { botId: string }; output: BotDetail }
    /** The bot's uploaded picture (`avatar.png` in its Orca home) as a `data:` URL; null when it cannot be read. Asked once per upload version. */
    'bot.picture': { input: { botId: string }; output: { src: string | null } }
    /** Installs a template into an Orca bot, or updates it when the bot already has that template. */
    'bot.install': { input: { botId: string; templateId: string; name?: string }; output: InstallResult }
    /** Applies the newest pack of the bot's own template again. Safe to repeat. */
    'bot.reinstall': { input: { botId: string }; output: InstallResult }
    /** Takes the template out of the bot and keeps the Orca bot. */
    'bot.remove': { input: { botId: string }; output: RemoveResult }
    'bot.delete': { input: { botId: string }; output: RemoveResult }
    'bot.settings.save': { input: { botId: string; settings: BotSettings }; output: BotDetail }
    'bot.bindings.save': { input: { botId: string; slot: string; connectionIds: string[]; conversations?: string[] }; output: BotDetail }
    /** Saves the boss's chat id; `token` replaces the stored bot token only when non-empty. */
    'bot.telegram.save': { input: { botId: string; channel: string; token?: string; bossChatId: string }; output: BotDetail }
    /** Saves a Quantri360 key, or a Lazada App Key and Secret; Quantri360 is checked on save. The answer never holds a secret. */
    'bot.market.save': { input: { botId: string; provider: 'q360' | 'lazada'; key?: string; appKey?: string; appSecret?: string }; output: BotDetail }
    /** "Kiểm tra lại": one read of the shops the connection lists. */
    'bot.market.check': { input: { botId: string; provider: 'q360' | 'lazada' }; output: BotDetail }
    /** Exchanges the code the MauBots page showed for the Lazada token. */
    'bot.market.lazadaCode': { input: { botId: string; code: string }; output: BotDetail }
    /** "Gỡ": deletes the provider's secrets and its entries in the key file. */
    'bot.market.remove': { input: { botId: string; provider: 'q360' | 'lazada' }; output: BotDetail }
    'bot.channel.save': { input: { botId: string; channel: string; connectionId?: string; conversationId?: string }; output: BotDetail }
    'bot.notes.get': { input: { botId: string }; output: OrgNotes }
    'bot.notes.save': { input: { botId: string; soul?: string; skills?: { ability: string; text: string }[] }; output: OrgNotes }
    /** Runs one of the template's automations now (`orca automations run <uuid>`), by its template key. */
    'bot.report.run': { input: { botId: string; key: string }; output: { ok: true } }
    'bot.conflicts.list': { input: { botId: string }; output: { conflicts: ConflictRowView[] } }
    'bot.conflicts.resolve': { input: { botId: string; path: string; choice: 'keep' | 'replace' | 'merge' }; output: BotDetail }
    /** Asks an existing bot to offer a prefilled "Create bot" card; the panel falls back to guided steps on `offered:false`. */
    'bot.offer': { input: { viaBotId: string; templateId: string; name: string; agent: AgentChoice }; output: OfferResult }
    /** Cập nhật lên `version`: downloads the pack and installs it with the ownership rules; past the update window it answers `update.renew`. */
    'bot.update': { input: { botId: string; version: string }; output: BotDetail }
    /** Quay lại bản trước: reinstalls the previous version kept in packs/. */
    'bot.rollback': { input: { botId: string }; output: BotDetail }
    'groups.list': { input: { botId: string; connectionId: string; search?: string }; output: { groups: GroupRow[] } }
    'messages.list': { input: { botId: string; connectionId: string; conversationId: string }; output: { messages: MessageRow[] } }

    /** The video engine of this computer: its steps, the problem in words, the device-flow link. `poll`: the page asking every minute; it only restarts a wait for the engine to be prepared. */
    'engine.state': { input: { poll?: boolean }; output: EngineView }
    /** "Thử lại": runs the engine install again from the step that stopped. */
    'engine.retry': { output: EngineView }
    /** The image engine of this computer: its four steps and the problem in words. `poll`: the page asking every minute; it never starts an install. */
    'imageEngine.state': { input: { poll?: boolean }; output: ImageEngineView }
    /** "Thử lại": runs the image engine install again from the step that stopped. */
    'imageEngine.retry': { output: ImageEngineView }

    'license.state': { output: LicenseView }
    /** Starts the device-code sign-in; the answer carries the code and the page to confirm it on. */
    'license.signIn': { output: LicenseView }
    'license.cancelSignIn': { output: LicenseView }
    /** The hidden "Nhập mã máy" field: a seat key typed in. */
    'license.activateKey': { input: { key: string }; output: LicenseView }
    /** Gỡ máy này: gives this computer's seat back. */
    'license.release': { output: LicenseView }
    /** `renew: false` reads the lease as the worker holds it; without it the worker asks the server for a new lease first. */
    'store.catalog': { input: { renew?: boolean }; output: StoreState }
    'store.trial': { input: { product: string }; output: StoreState }
    'store.order': { input: { item: string; promoCode?: string }; output: OrderPanelView }
    'store.orderStatus': { input: { orderId: string }; output: { orderId: string; status: string; paidAt: string | null; paid: boolean } }
    /** Downloads, verifies and unpacks the newest pack the account may fetch; the template then shows in Thêm bot. */
    'templates.download': { input: { product: string }; output: { product: string; version: string } }
    /** "Cập nhật ngay": the frame's own update. */
    /** "Cập nhật ngay". `via: 'approval'`: the new version asks for more access and nothing changed; `frame.approve` finishes it. */
    'frame.update': { output: { via: 'catalog' | 'staging'; version: string } | { via: 'approval'; version: string; fingerprint: string } }
    /** "Cho phép và cập nhật": the update that was waiting for approval. */
    'frame.approve': { output: { via: 'catalog' | 'staging'; version: string } }

    /** The Hội thoại screen of one bot. */
    'cskh.state': { input: { botId: string }; output: CskhState }
    /** One conversation of the bot's bound pages, with the customer's orders. A conversation of another page is refused. */
    'cskh.thread': { input: { botId: string; conversationId: string }; output: CskhThread }
    /** Starts "Bot soạn"; `cskh.changed` brings the result. */
    'cskh.brief': { input: { botId: string; conversationId: string }; output: CskhState }
    /** Bán hàng sàn of one bot: the price table, the pending write batches with their one-time codes, and the last finished ones. */
    'banhang.state': { input: { botId: string }; output: BanhangState }
    /** "Tạo mã mới" for a batch that is still valid. */
    'banhang.newCode': { input: { botId: string; batchId: string }; output: BanhangState }
    /** Puts a suggested reply on the clipboard. */
    'cskh.copy': { input: { text: string }; output: { ok: true } }
    /** Xưởng Video: the page asks for the embed's state first; the other `studio.*` calls are what the Studio bundle's host object relays. */
    'studio.start': { input: { peek?: boolean }; output: StudioStart }
    'studio.api': { input: { method: string; path: string; body?: unknown }; output: StudioReply }
    'studio.media': { input: { path: string; from?: number; length?: number }; output: StudioReply }
    'studio.video.open': { input: { project: string; path: string }; output: StudioReply }
    'studio.video.read': { input: { id: string; from: number; length: number; indexFrom?: number }; output: StudioReply }
    'studio.subscribe': { input: { project: string | null }; output: StudioReply }
    'studio.unsubscribe': { input: { id: string }; output: StudioReply }
    'studio.reveal': { input: { project: string; path: string }; output: StudioReply }
    /** The folder chooser of "Open folder…": one folder's subfolders with the start points; the choice, and the cancel. Both end in a `picked` event. */
    'studio.folders': { input: { path?: string }; output: StudioReply<FolderAnswer> }
    'studio.folder.choose': { input: { path: string }; output: StudioReply<{ ok: true }> }
    'studio.folder.cancel': { input: Record<string, never>; output: { ok: true } }
    /** Phòng sửa: the video the page opened, its job, the edits, the base draft and Xuất. */
    'video.current': { output: VideoCurrent }
    'video.job.get': { input: { project: string; name: string }; output: VideoJobView }
    'video.edit.apply': { input: { project: string; name: string; sha256: string; op: VideoEditOp }; output: VideoEditAnswer }
    'video.edit.undo': { input: { project: string; name: string }; output: VideoEditAnswer }
    'video.edit.redo': { input: { project: string; name: string }; output: VideoEditAnswer }
    'video.preview': { input: { project: string; name: string; again?: boolean }; output: VideoPreviewState }
    'video.export': { input: { project: string; name: string }; output: VideoExportState }
    'video.export.state': { input: { project: string; name: string }; output: VideoExportState }
  }
  interface PluginPanelEvents {
    'connections.changed': ConnectionsState
    'bots.changed': BotsState
    'bot.changed': { botId: string }
    'telegram.changed': TelegramState
    'cskh.changed': CskhState
    'banhang.changed': BanhangState
    'engine.changed': EngineView
    'imageEngine.changed': ImageEngineView
    'license.changed': LicenseView
    'store.changed': { reason: 'license' | 'catalog' | 'updates' }
    'frame.updateAvailable': { notice: FrameNoticeView | null }
    /** What the embed pushes (`{event, data}`), for the Studio page's subscriptions. */
    'studio.event': { event: string; data?: unknown; project?: string | null }
    /** "Open folder…" was pressed in the Studio page: it shows MauBots' own folder chooser. */
    'studio.pickFolder': Record<string, never>
    /** The bot asked to show a project: the panel offers "Mở Xưởng Video"; an open Studio page goes to it. */
    'video.show': { project: string; video?: string; at?: number; dir?: string }
    /** A file of the open project changed (an edit, the bot's work, a new render). */
    'video.changed': { project: string }
    'video.preview': { project: string; name: string; state: VideoPreviewState }
    'video.export': { project: string; name: string; state: VideoExportState }
  }
}
