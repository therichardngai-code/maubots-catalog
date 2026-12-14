// The in-panel confirm. Orca draws plugin panels in an iframe with `sandbox="allow-scripts"` only, where
// window.confirm / alert / prompt show nothing and confirm answers false, so a destructive button asks in the
// panel itself: the first press turns the button into a warning line with "Xác nhận" and "Hủy", and only the
// confirming press runs the action. Plain TypeScript, so it runs under node --test.

export type ConfirmAction = 'remove' | 'delete'

export class ConfirmStep {
  private asking: string | null = null
  private readonly changed: () => void

  constructor(changed: () => void) {
    this.changed = changed
  }

  private key(action: ConfirmAction, botId: string): string {
    return `${action}:${botId}`
  }

  /** The first press: the button becomes the warning with Xác nhận / Hủy. Asking for another action replaces the one before. */
  ask(action: ConfirmAction, botId: string): void {
    this.asking = this.key(action, botId)
    this.changed()
  }

  isAsking(action: ConfirmAction, botId: string): boolean {
    return this.asking === this.key(action, botId)
  }

  /** Hủy: nothing runs, the button is back. */
  cancel(): void {
    if (this.asking === null) return
    this.asking = null
    this.changed()
  }

  /** Xác nhận: runs `task` once, and only if this action on this bot was asked. A second press while it runs does nothing. */
  async confirm<T>(action: ConfirmAction, botId: string, task: () => Promise<T>): Promise<T | undefined> {
    if (!this.isAsking(action, botId)) return undefined
    this.asking = null
    this.changed()
    return task()
  }
}

/** What stayed after Gỡ khỏi bot, told in the panel (an alert would show nothing): null when nothing stayed. */
export function removeNotice(stayed: readonly { path: string; reason: string }[]): string | null {
  if (stayed.length === 0) return null
  return `Đã gỡ. Những phần còn lại:\n${stayed.map((s) => `• ${s.path} (${s.reason})`).join('\n')}`
}
