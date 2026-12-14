// The pure parts of the host object of the page (`host.ts`): kept apart so the worker's tests and the page share them.

/** The route the relay is asked for: `path`, then `?` and the query only when that string is not empty (the bundle's README). */
export function joinRoute(path: string, query: Record<string, unknown> | undefined | null): string {
  const text = query ? new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString() : ''
  return text ? `${path}?${text}` : path
}

/**
 * A request's input as Orca accepts it: Orca checks it with `z.json()` (zod 4), which refuses a key set to `undefined` ("Invalid input"), so
 * such a key is left out at any depth and an `undefined` in an array becomes `null`. Everything else is unchanged. The panel has the same
 * function (`panel/request-input.ts`); the frame pack lets a page import only its own folder, so the page keeps its own copy.
 */
export function requestInput<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : requestInput(item))) as T
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return value
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, requestInput(v)])) as T
  }
  return value
}

export type Wire<T = unknown> = { ok: true; result: T } | { ok: false; code: string; message: string; retryAfterMs?: number }

/** A worker answer as the page's player and transport expect a relay's: the result, or an error with `code` and `retryAfterMs` (also in `data`, where the relay keeps it). */
export async function unwrap<T>(answer: Promise<Wire<T>>): Promise<T> {
  const a = await answer
  if (a.ok) return a.result
  throw Object.assign(new Error(a.message), { code: a.code, ...(a.retryAfterMs ? { retryAfterMs: a.retryAfterMs, data: { retryAfterMs: a.retryAfterMs } } : {}) })
}
