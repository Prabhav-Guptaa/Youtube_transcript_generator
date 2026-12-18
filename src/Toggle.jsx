import React from 'react'

export default function Toggle({ value, set, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={value}
      className="toggle"
      onClick={() => set(!value)}
    >
      <span />
    </button>
  )
}
