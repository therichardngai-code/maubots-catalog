// Orca checks a panel request's input with `z.json()` (zod 4), which refuses an object that holds a key set to `undefined` ("Invalid input")
// before the worker hears of the request. The panel builds inputs with optional fields (`conversations`, `promoCode`, `label: x || undefined`),
// so every panel request goes through `requestInput`: a key with `undefined` is left out, at any depth. The worker receives JSON, which cannot
// tell a key set to `undefined` from an absent key, so no handler changes meaning. The pages of `src/xuong-video/` keep their own copy
// (`host-logic.ts`), because the frame pack lets a page import only its own folder.

/** `value` as JSON holds it: object keys with `undefined` are gone at any depth, an `undefined` in an array becomes `null`; everything else is unchanged. */
export function requestInput<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : requestInput(item))) as T
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return value
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, requestInput(v)])) as T
  }
  return value
}
