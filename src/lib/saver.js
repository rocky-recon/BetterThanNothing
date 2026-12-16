// Saves edits a moment after typing stops. Saves never overlap, the newest edit always wins,
// and a failed save is kept so it can be tried again.
export function createSaver({ save, onStatus, delay = 800 }) {
  const waiting = new Map()
  let timer = null
  let running = null

  async function run() {
    await null // so `running` is always set before this can finish and clear it
    try {
      while (waiting.size > 0) {
        const [key, value] = waiting.entries().next().value
        waiting.delete(key)
        try {
          await save(key, value)
        } catch {
          if (!waiting.has(key)) waiting.set(key, value) // unless a newer edit took its place
          onStatus('error')
          return false
        }
      }
      onStatus('saved')
      return true
    } finally {
      running = null
    }
  }
  /** Saves everything now. Resolves to false if something couldn't be saved. */
  function flush() {
    clearTimeout(timer)
    running ??= run()
    return running
  }
  return {
    flush,
    schedule(key, value) {
      waiting.set(key, value)
      onStatus('saving')
      clearTimeout(timer)
      timer = setTimeout(flush, delay)
    },
    /** Drops edits that haven't been saved, for a deleted job or signing out. */
    forget(key) {
      if (key === undefined) waiting.clear()
      else waiting.delete(key)
      if (waiting.size === 0) onStatus('saved')
    },
  }
}
