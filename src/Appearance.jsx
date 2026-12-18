import React, { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'

const key = 'studio.appearance'
const defaults = { theme: 'system', text: 'standard', motion: 'system' }
const themes = [
  ['system', 'System', Monitor],
  ['light', 'Light', Sun],
  ['dark', 'Dark', Moon],
]

function sanitizeAppearance(saved) {
  return {
    theme: themes.some(([value]) => value === saved?.theme) ? saved.theme : defaults.theme,
    text: ['standard', 'large', 'extra-large'].includes(saved?.text) ? saved.text : defaults.text,
    motion: saved?.motion === 'reduced' ? 'reduced' : defaults.motion,
  }
}

function readAppearance() {
  try {
    return sanitizeAppearance(JSON.parse(localStorage.getItem(key)))
  } catch {
    return defaults
  }
}

function applyAppearance({ theme, text, motion }) {
  Object.assign(document.documentElement.dataset, { theme, text, motion })
}

const initialAppearance = readAppearance()
applyAppearance(initialAppearance)

export function useAppearance(adapter = null) {
  const [values, setValues] = useState(initialAppearance)
  const [storageFailed, setStorageFailed] = useState(false)

  useEffect(() => {
    if (!adapter?.load) return
    let alive = true
    adapter
      .load()
      .then((saved) => {
        if (!alive || !saved) return
        const clean = sanitizeAppearance(saved)
        applyAppearance(clean)
        setValues(clean)
      })
      .catch(() => {})
    const unsubscribe = adapter.subscribe?.((saved) => {
      if (!alive || !saved) return
      const clean = sanitizeAppearance(saved)
      applyAppearance(clean)
      setValues(clean)
    })
    return () => {
      alive = false
      unsubscribe?.()
    }
  }, [adapter])

  function update(next) {
    const clean = sanitizeAppearance(next)
    applyAppearance(clean)
    setValues(clean)
    try {
      localStorage.setItem(key, JSON.stringify(clean))
      if (adapter?.save) {
        Promise.resolve(adapter.save(clean))
          .then(() => setStorageFailed(false))
          .catch(() => setStorageFailed(true))
      } else {
        setStorageFailed(false)
      }
    } catch {
      if (!adapter?.save) setStorageFailed(true)
    }
  }

  return { values, update, storageFailed }
}

export default function Appearance({ values, update, storageFailed }) {
  const change = (field, value) => update({ ...values, [field]: value })
  const isDefault = Object.keys(defaults).every((field) => values[field] === defaults[field])

  return (
    <section aria-labelledby="appearance-heading">
      <h2 id="appearance-heading">Appearance</h2>
      <p className="appearance-note">Changes apply immediately and are saved in this browser.</p>
      <fieldset className="theme">
        <legend>Theme</legend>
        <div className="theme-options">
          {themes.map(([value, label, Icon]) => (
            <label className="theme-option" key={value}>
              <input
                type="radio"
                name="appearance-theme"
                value={value}
                checked={values.theme === value}
                onChange={() => change('theme', value)}
              />
              <Icon aria-hidden="true" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="setting">
        Text size
        <select value={values.text} onChange={(event) => change('text', event.target.value)}>
          <option value="standard">Standard</option>
          <option value="large">Large</option>
          <option value="extra-large">Extra large</option>
        </select>
      </label>
      <label className="setting">
        Motion
        <select value={values.motion} onChange={(event) => change('motion', event.target.value)}>
          <option value="system">Follow system</option>
          <option value="reduced">Reduce motion</option>
        </select>
      </label>
      <button
        type="button"
        className="outline appearance-reset"
        disabled={isDefault && !storageFailed}
        onClick={() => update(defaults)}
      >
        Restore appearance defaults
      </button>
      {storageFailed && <p role="status">Browser storage is unavailable. Changes apply for this visit.</p>}
    </section>
  )
}
