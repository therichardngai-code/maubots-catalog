// Thêm bot, the logic without any drawing. The first bot is made by hand in Orca (guided steps); from the
// second bot on, an existing bot is asked to offer a prefilled "Create bot" card. Either way the worker keeps
// the pending add and reads the roster of Orca bots every 5 s (the customer is in Orca's Bots bar meanwhile and
// this panel may be hidden or reloaded); the bot it finds is offered here as "Cài <template> vào <name>",
// on a `bots.changed` event or when the panel loads. Plain TypeScript, so it runs under node --test; the
// panel only draws `view()`.
import type { AgentChoice, InstalledAgent, OfferResult, PendingAddView, RosterBot, TemplateView } from '../protocol.ts'

export type AddBotDeps = {
  roster(): Promise<RosterBot[]>
  offer(input: { viaBotId: string; templateId: string; name: string; agent: AgentChoice }): Promise<OfferResult>
  /** Tells the worker to start looking for the new bot; `baseline` is the bot ids Orca has now. */
  start(input: { templateId: string; suggestedName: string; baseline: string[]; agent: AgentChoice }): Promise<PendingAddView>
  /** The agents Orca has installed; a failed call comes back as `error` with no agents. */
  agents(): Promise<{ agents: InstalledAgent[]; error: string | null }>
  /** Tells the worker which bot's chat holds the card. */
  offered(chat: string): Promise<void>
  /** Asks the worker to read Orca's bot list now. */
  poll(): Promise<PendingAddView | null>
  /** The customer gave up: the worker forgets the add. */
  cancel(): Promise<void>
  /** The templates the panel knows, to restore a pending add after a reload. */
  templates(): TemplateView[]
  /** Called whenever `view()` changed. */
  changed(): void
}

export type AddBotView =
  | { step: 'closed' }
  | { step: 'pick' }
  /** A template is picked; the customer chooses the agent of the new bot from what Orca has installed, Orca's default preselected. */
  | { step: 'agent'; template: TemplateView; agents: InstalledAgent[]; agent: AgentChoice; error: string | null; loading: boolean }
  /** First bot, or an offer that could not be made: the customer creates the bot in Orca. */
  | { step: 'guided'; template: TemplateView; suggestedName: string; agent: AgentChoice; fallbackReason: string | null; found: RosterBot | null; polling: boolean }
  /** The prefilled card is in `chat`'s conversation. */
  | { step: 'offered'; template: TemplateView; suggestedName: string; agent: AgentChoice; chat: string; found: RosterBot | null; polling: boolean }

/** "Thư ký Zalo", "Thư ký Zalo 2", … the first name no Orca bot has. */
export function uniqueName(base: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((n) => n.trim().toLowerCase()))
  if (!lower.has(base.trim().toLowerCase())) return base
  for (let n = 2; ; n++) if (!lower.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
}

export const installLabel = (template: Pick<TemplateView, 'name'>, bot: Pick<RosterBot, 'name'>) => `Cài ${template.name} vào ${bot.name}`

/** What the agent dropdown shows: Orca's agents by name (its default marked), the chosen one selected, and the line under it. */
export function agentSelect(view: Extract<AddBotView, { step: 'agent' }>): { options: { id: string; label: string }[]; value: string | null; placeholder: string; hint: string } {
  return {
    options: view.agents.map((a) => ({ id: a.id, label: a.default ? `${a.name} (mặc định của Orca)` : a.name })),
    value: view.agent?.id ?? null,
    placeholder: view.loading ? 'Đang đọc danh sách agent…' : 'Chưa có agent nào để chọn',
    hint: view.loading ? 'Đang đọc danh sách agent trong Orca…' : view.agents.length ? 'Thẻ tạo bot sẽ điền sẵn agent bạn chọn.' : 'Không chọn agent: thẻ dùng agent của bot đang nhờ tạo.',
  }
}

export class AddBotFlow {
  private readonly d: AddBotDeps
  private state: AddBotView = { step: 'closed' }

  constructor(deps: AddBotDeps) {
    this.d = deps
  }

  view(): AddBotView {
    return this.state
  }

  /** True while the add waits for a bot (guided or offered, nothing found yet). */
  get waiting(): boolean {
    return (this.state.step === 'guided' || this.state.step === 'offered') && this.state.found === null
  }

  open(): void {
    this.state = { step: 'pick' }
    this.d.changed()
  }

  /**
   * The customer picked a template: next they choose the agent of the new bot. The list is what Orca has
   * installed, with Orca's default preselected; when it cannot be read the error shows and no `--agent` is passed.
   */
  async pickTemplate(template: TemplateView): Promise<void> {
    this.state = { step: 'agent', template, agents: [], agent: null, error: null, loading: true }
    this.d.changed()
    const answer = await this.d.agents().catch((error): { agents: InstalledAgent[]; error: string | null } => ({ agents: [], error: error instanceof Error ? error.message : String(error) }))
    // The customer may have gone back or picked another template while the list was out.
    if (this.state.step !== 'agent' || this.state.template.id !== template.id) return
    const preferred = answer.agents.find((a) => a.default) ?? answer.agents[0]
    this.state = { step: 'agent', template, agents: answer.agents, agent: preferred ? { id: preferred.id, name: preferred.name } : null, error: answer.error, loading: false }
    this.d.changed()
  }

  /** The customer picked an agent from the list. */
  setAgent(id: string): void {
    if (this.state.step !== 'agent') return
    const found = this.state.agents.find((a) => a.id === id)
    if (!found) return
    this.state = { ...this.state, agent: { id: found.id, name: found.name } }
    this.d.changed()
  }

  /** The template and agent are chosen: offer a card through an existing bot, or show the guided steps. */
  async choose(template: TemplateView, agent: AgentChoice = null): Promise<void> {
    const roster = await this.d.roster()
    const suggestedName = uniqueName(template.suggestedName, roster.map((b) => b.name))
    // The worker takes the baseline before the card exists, so a fast Create bot is still a new bot.
    await this.d.start({ templateId: template.id, suggestedName, baseline: roster.map((b) => b.id), agent })
    const via = roster.find((b) => !b.paused) ?? roster[0]
    if (!via) {
      this.state = { step: 'guided', template, suggestedName, agent, fallbackReason: null, found: null, polling: true }
    } else {
      const offer = await this.d.offer({ viaBotId: via.id, templateId: template.id, name: suggestedName, agent }).catch((error): OfferResult => ({ offered: false, chat: null, reason: error instanceof Error ? error.message : String(error) }))
      if (offer.offered && offer.chat) await this.d.offered(offer.chat).catch(() => undefined)
      this.state = offer.offered && offer.chat
        ? { step: 'offered', template, suggestedName, agent, chat: offer.chat, found: null, polling: true }
        : { step: 'guided', template, suggestedName, agent, fallbackReason: offer.reason ?? 'Không nhờ được bot hiện có.', found: null, polling: true }
    }
    this.d.changed()
  }

  /** "Tôi đã tạo bot": the worker reads the roster once now. */
  async created(): Promise<void> {
    this.apply(await this.d.poll())
  }

  /**
   * The worker's pending add, from `bots.changed` or from the first load. A match is shown as the bot to
   * install; when this panel has no add open (it was reloaded), the add is restored from the worker's record.
   */
  apply(pending: PendingAddView | null): void {
    if (!pending) {
      // The worker ended the add (30 minutes, or cancelled from another window): stop saying we wait, back to the picker.
      if (this.waiting) {
        this.state = { step: 'pick' }
        this.d.changed()
      }
      return
    }
    if (this.state.step === 'guided' || this.state.step === 'offered') {
      if (this.state.template.id !== pending.templateId || this.state.found?.id === pending.found?.id) return
      this.state = { ...this.state, found: pending.found, polling: pending.found === null }
    } else if (this.state.step === 'closed') {
      const template = this.d.templates().find((t) => t.id === pending.templateId)
      if (!template) return
      const agent = pending.agent ?? null
      this.state = pending.chat
        ? { step: 'offered', template, suggestedName: pending.suggestedName, agent, chat: pending.chat, found: pending.found, polling: pending.found === null }
        : { step: 'guided', template, suggestedName: pending.suggestedName, agent, fallbackReason: null, found: pending.found, polling: pending.found === null }
    }
    this.d.changed()
  }

  /** The add is over here (the bot was installed). The worker forgets it when the install succeeds. */
  close(): void {
    this.state = { step: 'closed' }
    this.d.changed()
  }

  /** The customer gives up: the worker stops looking. */
  async cancel(): Promise<void> {
    await this.d.cancel()
    this.close()
  }
}
