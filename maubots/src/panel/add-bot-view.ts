// Thêm bot: pick a template, then either the guided steps (the first bot, or when the card could not be
// offered) or the note that a prefilled "Create bot" card waits in an existing bot's chat. The worker reads the
// roster every 5 s while the add is pending; the bot it finds is offered "Cài <template> vào <name>".
import type { TemplateView } from '../protocol.ts'
import { iconOfTemplate } from './bot-tile.ts'
import { agentSelect, installLabel, type AddBotView } from './add-bot.ts'
import { h, icon } from './dom.ts'
import { callout, card, empty, field, pageHead } from './parts.ts'
import { cancelAddBot, chooseTemplate, confirmAgent, installFound, ui } from './state.ts'

export function addBotView(): HTMLElement {
  const flow = ui.addBot
  const view = flow?.view() ?? { step: 'pick' as const }
  const templates = ui.templates
  if (view.step === 'pick' || view.step === 'closed' || view.step === 'agent') {
    const picked = view.step === 'agent' ? view : null
    return h(
      'div',
      { class: 'scroll', 'data-key': 'add-bot' },
      h(
        'div',
        { class: 'page' },
        pageHead('Thêm bot', 'Chọn template, rồi tạo bot trong Orca. Mỗi bot dùng một template.'),
        templates.length
          ? templates.map((t) => (picked && picked.template.id === t.id ? pickedCard(t, picked) : card(iconOfTemplate(t.id), t.name, `Bản ${t.version}`, h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void chooseTemplate(t) }, ui.busy && ui.addPicked === t.id ? 'Đang chuẩn bị…' : 'Dùng template này')))))
          : empty('package', 'Chưa có template nào', 'Gói template vào thư mục inbox của MauBots, hoặc chờ Cửa hàng mở. Cửa hàng sẽ có ở phiên bản sau.'),
        ui.templateProblems.length ? callout('warning', 'Có gói chưa dùng được', ui.templateProblems.join('\n')) : null,
      ),
    )
  }
  const found = view.found
  return h(
    'div',
    { class: 'scroll', 'data-key': 'add-bot' },
    h(
      'div',
      { class: 'page' },
      pageHead('Thêm bot', `${view.template.name}: tên gợi ý "${view.suggestedName}"`),
      found
        ? card('check', installLabel(view.template, found), 'Đã thấy bot mới trong Orca.', h('div', { class: 'actions' }, h('button', { class: 'btn btn-brand', disabled: ui.busy, onclick: () => void installFound(view.template.id, found) }, installLabel(view.template, found))))
        : view.step === 'offered'
          ? card('send', 'Thẻ tạo bot đã gửi', `Mở cuộc trò chuyện của bot "${view.chat}" trong Orca và bấm Create bot trên thẻ.`, h('p', { class: 'muted small' }, view.agent ? `Tên, mục đích và agent (${view.agent.name}) đã điền sẵn. Nếu thẻ hiện agent khác, đổi sang ${view.agent.name} trước khi bấm Create bot. MauBots thấy bot mới trong vòng vài giây rồi mời bạn cài.` : 'Tên và mục đích đã điền sẵn. MauBots thấy bot mới trong vòng vài giây rồi mời bạn cài.'), waiting())
          : card('layers', 'Tạo bot trong Orca', view.fallbackReason ? `Không nhờ được bot hiện có (${view.fallbackReason}).` : 'Làm theo ba bước:', h('ol', { class: 'steps' }, h('li', null, `Mở Orca → Bots → New bot.`), h('li', null, view.agent ? `Chọn agent ${view.agent.name}, đặt tên gợi ý "${view.suggestedName}" rồi tạo.` : `Đặt tên gợi ý "${view.suggestedName}" rồi tạo.`), h('li', null, 'Quay lại đây: MauBots tự thấy bot mới.')), waiting()),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-ghost', onclick: () => void flow?.created() }, 'Tôi đã tạo bot'), h('button', { class: 'btn btn-ghost', onclick: () => void cancelAddBot() }, 'Đóng')),
    ),
  )
}

const waiting = () => h('p', { class: 'muted small' }, icon('clock', 12), ' Đang chờ bot mới…')

/** The template the customer picked: its own card carries the agent dropdown and Tiếp tục, so the step needs no extra page. */
function pickedCard(template: TemplateView, view: Extract<AddBotView, { step: 'agent' }>): HTMLElement {
  const select = agentSelect(view)
  return card(
    iconOfTemplate(template.id),
    template.name,
    `Bản ${template.version}`,
    view.error ? callout('warning', 'Không đọc được danh sách agent của Orca', `${view.error}\nBạn vẫn tiếp tục được: thẻ sẽ dùng agent của bot đang nhờ tạo, và bạn đổi trên thẻ nếu cần.`) : null,
    field(
      'Agent của bot mới',
      h('select', { class: 'select', 'data-key': 'add-agent', disabled: ui.busy || view.loading || select.options.length === 0, onchange: (e: Event) => ui.addBot?.setAgent((e.target as HTMLSelectElement).value) }, select.options.length ? select.options.map((o) => h('option', { value: o.id, selected: o.id === select.value }, o.label)) : h('option', { value: '' }, select.placeholder)),
      select.hint,
    ),
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-brand', disabled: ui.busy || view.loading, onclick: () => void confirmAgent(template, view.agent) }, ui.busy ? 'Đang chuẩn bị…' : 'Tiếp tục'),
      h('button', { class: 'btn btn-ghost', disabled: ui.busy, onclick: () => ui.addBot?.open() }, 'Quay lại'),
    ),
  )
}
