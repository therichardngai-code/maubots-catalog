// The Studio page's host object: reelcrew's page (studio-embed/<channel>/app.js) talks to `window.reelcrewStudioHost`, and every
// method of it is one request to the worker (`studio.*`), which relays it to `reelcrew studio embed` (see video/studio-service.ts).
// The object is set after the worker's answer to `studio.start`, so its `state` is final (the bundle's README, "States").
import { mountBar } from './top-bar.ts'
import { joinRoute, requestInput, unwrap, type Wire } from './host-logic.ts'

/** Every request of the page to the worker: the input is cleaned of `undefined` keys, which Orca refuses (host-logic.ts). */
const ask = <T>(name: string, input: unknown): Promise<T> => (orca.plugin.request as (n: string, i?: unknown) => Promise<T>)(name, requestInput(input))

type Event = { project?: string | null; event: string; data?: unknown }
type Listener = { project: string | null; fn: (event: Event) => void }

/** How long the page waits for the worker before it shows the gate's own words instead of a blank panel. */
const START_GUARD_MS = 9000

const listeners = new Set<Listener>()
function deliver(event: Event): void {
  for (const l of [...listeners]) if (l.project === null || l.project === (event.project ?? null)) l.fn(event)
}

async function startAnswer(): Promise<{ state: string; detail: Record<string, unknown> | null; hello: Record<string, unknown> | null; start: Record<string, unknown> | null; bundle: string }> {
  const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), START_GUARD_MS))
  return Promise.race([orca.plugin.request('studio.start', {}) as Promise<never>, late])
}

async function boot(): Promise<void> {
  orca.plugin.on('studio.event', (event) => deliver(event as Event))
  // The bot asked to show a project while this page is open: the page opens it like an embed `show`.
  orca.plugin.on('video.show', (show) => deliver({ project: null, event: 'show', data: show }))
  let answer: Awaited<ReturnType<typeof startAnswer>>
  try {
    answer = await startAnswer()
  } catch (error) {
    answer = { state: 'refused', detail: { message: 'MauBots chưa trả lời kịp.', hint: 'Mở lại Xưởng Video; nếu vẫn vậy, xem mục "Engine làm video" của bot.', reason: error instanceof Error ? error.message : String(error) }, hello: null, start: null, bundle: 'beta' }
  }
  mountBar(document.getElementById('mbBar'), { page: 'review', state: answer.state, detail: answer.detail })
  const host = {
    hello: answer.hello,
    state: answer.state,
    detail: answer.detail ?? undefined,
    ...(answer.start ? { start: answer.start } : {}),
    api: ({ method, path, query, body }: { method: string; path: string; query?: Record<string, unknown>; body?: unknown }) => unwrap(ask<Wire<{ status: number; body: unknown }>>('studio.api', { method, path: joinRoute(path, query), ...(body === undefined ? {} : { body }) })),
    media: (params: { path: string; from?: number; length?: number }) => unwrap(ask<Wire>('studio.media', params)),
    video: {
      open: (params: { project: string; path: string }) => unwrap(ask<Wire>('studio.video.open', params)),
      read: (params: { id: string; from: number; length: number; indexFrom?: number }) => unwrap(ask<Wire>('studio.video.read', params)),
    },
    events: {
      // `null`: the page's own listener for `show` and `picked`, which belong to no project; the relay refuses a subscription with none.
      subscribe: async (project: string | null, fn: (event: Event) => void) => {
        const entry: Listener = { project, fn }
        listeners.add(entry)
        let id: string | null = null
        if (project !== null) {
          try {
            id = (await unwrap(ask<Wire<{ id: string }>>('studio.subscribe', { project }))).id
          } catch (error) {
            listeners.delete(entry)
            throw error
          }
        }
        return {
          close: async () => {
            listeners.delete(entry)
            if (id) await orca.plugin.request('studio.unsubscribe', { id }).catch(() => undefined)
          },
        }
      },
    },
    reveal: (params: { project: string; path: string }) => unwrap(ask<Wire>('studio.reveal', params)),
  }
  ;(window as unknown as { reelcrewStudioHost: unknown }).reelcrewStudioHost = host
  window.dispatchEvent(new Event('reelcrew-studio-host'))
}

void boot()
