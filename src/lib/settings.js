// Display settings, shared in design with SLO Drip, saved in this browser only (localStorage).
// Nothing here is sent anywhere. Saved values are treated as untrusted input:
// anything not on the allow-list below falls back to the default.

export const STORAGE_KEY = 'better-than-nothing:display:v1'

// Every setting, its allowed values, and its default (the first value).
export const OPTIONS = {
  theme: ['system', 'dark', 'light', 'contrast'],
  textSize: ['normal', 'large', 'xlarge'],
  readable: [false, true],
  reduceMotion: [false, true],
}

export const DEFAULTS = Object.fromEntries(
  Object.entries(OPTIONS).map(([key, values]) => [key, values[0]])
)

export const LABELS = {
  theme: { system: 'Match device', dark: 'Dark', light: 'Light', contrast: 'High contrast' },
  textSize: { normal: 'Default', large: 'Large', xlarge: 'Extra large' },
}

/** Returns a complete, valid settings object from any input (object, null, garbage). */
export function sanitizeSettings(raw) {
  const safe = { ...DEFAULTS }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return safe
  for (const key of Object.keys(OPTIONS)) {
    // Own properties only, so a "__proto__" key in saved JSON can't sneak in.
    if (Object.hasOwn(raw, key) && OPTIONS[key].includes(raw[key])) safe[key] = raw[key]
  }
  return safe
}

/** Reads saved settings. Storage can be blocked or full, so every failure means "defaults". */
// Even *reading* window.localStorage throws when the browser blocks storage (all cookies
// blocked, or a frame inside another site), so it is looked up inside the try.
export function loadSettings(storage) {
  try {
    const text = (storage ?? globalThis.localStorage)?.getItem(STORAGE_KEY)
    if (!text || text.length > 2000) return { ...DEFAULTS }
    return sanitizeSettings(JSON.parse(text))
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(settings, storage) {
  try {
    (storage ?? globalThis.localStorage)?.setItem(STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)))
  } catch {
    // Private browsing or a full quota: the app still works, settings just won't persist.
  }
}

/** Mirrors settings onto <html data-*> attributes, which the CSS reads. */
export function applySettings(settings, root = globalThis.document?.documentElement) {
  if (!root) return
  const s = sanitizeSettings(settings)
  if (s.theme === 'system') delete root.dataset.theme
  else root.dataset.theme = s.theme
  root.dataset.text = s.textSize
  root.dataset.readable = String(s.readable)
  root.dataset.motion = s.reduceMotion ? 'reduce' : 'full'
}
