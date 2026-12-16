import { useEffect, useId, useRef, useState } from 'react'
import { LABELS, OPTIONS, applySettings, loadSettings, sanitizeSettings, saveSettings } from '../lib/settings.js'

function Choice({ legend, name, value, onChange }) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="choices">
        {OPTIONS[name].map((option) => (
          <label key={option}>
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
            {LABELS[name][option]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Switch({ title, detail, checked, onChange }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{title}<span className="detail">{detail}</span></span>
    </label>
  )
}

/**
 * Display settings behind a button. Escape or Done closes it and returns focus to the button;
 * a tap outside closes it and leaves focus where the person tapped.
 */
export default function Display() {
  const [settings, setSettings] = useState(loadSettings)
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const root = useRef(null)
  const button = useRef(null)
  const change = (key) => (value) => setSettings((old) => sanitizeSettings({ ...old, [key]: value }))

  useEffect(() => {
    applySettings(settings)
    saveSettings(settings)
  }, [settings])

  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    const onPointerDown = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open])

  return (
    <div className="display" ref={root}>
      <button
        ref={button} type="button" className="display-button" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen((was) => !was)}
      >
        <span aria-hidden="true">Aa</span> Display
      </button>
      <section id={panelId} className="display-panel" hidden={!open} aria-label="Display settings">
        <Choice legend="Colors" name="theme" value={settings.theme} onChange={change('theme')} />
        <Choice legend="Text size" name="textSize" value={settings.textSize} onChange={change('textSize')} />
        <Switch
          title="Easier-to-read text" detail="Wider spacing and a clearer font"
          checked={settings.readable} onChange={change('readable')}
        />
        <Switch
          title="Reduce motion" detail="Your device’s setting is always respected too"
          checked={settings.reduceMotion} onChange={change('reduceMotion')}
        />
        <p className="hint">Saved in this browser only.</p>
        <button type="button" className="button" onClick={close}>Done</button>
      </section>
    </div>
  )
}
