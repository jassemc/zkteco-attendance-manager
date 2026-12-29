'use client'

import { useLayoutEffect } from 'react'

export const THEME_KEY = 'theme'

/**
 * The same read the inline script in the root layout performs, kept here so the
 * two can never drift apart.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`

function apply(theme: 'light' | 'dark') {
  document.documentElement.setAttribute('data-theme', theme)
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // preference just won't persist; the current page still switches
  }
}

/**
 * A single light/dark switch.
 *
 * Until it is first clicked there is no stored choice and no data-theme
 * attribute, so the app follows the operating system — the behaviour it had
 * before this existed. The first click makes the choice explicit and it sticks.
 *
 * Which icon shows is decided in CSS from that same attribute (see globals.css)
 * rather than from React state: the server cannot know what the browser has
 * stored, so state would mean either a hydration mismatch or a visible flicker
 * on every load.
 */
export default function ThemeToggle() {
  useLayoutEffect(() => {
    // React's dev-only Strict Mode remount resets <html> to the attributes it
    // manages from JSX, wiping what the inline script set. Re-applying here
    // restores it before paint; in production this is a no-op.
    try {
      const stored = localStorage.getItem(THEME_KEY)
      if (stored === 'dark' || stored === 'light') {
        document.documentElement.setAttribute('data-theme', stored)
      }
    } catch {
      // localStorage can throw in private mode — the system default still works
    }
  }, [])

  const toggle = () => {
    const attr = document.documentElement.getAttribute('data-theme')
    // With no explicit choice yet, flip away from whatever the OS is giving us.
    const current =
      attr === 'dark' || attr === 'light'
        ? attr
        : window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
    apply(current === 'dark' ? 'light' : 'dark')
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className="inline-flex items-center justify-center rounded-lg border border-neutral-300 px-2.5 py-2 text-sm transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
    >
      {/* Both states sit in the DOM and CSS reveals the right one, so the
          correct icon is showing before React has even loaded. */}
      <span className="theme-when-light">
        <span aria-hidden="true">☾</span>
        <span className="sr-only">Switch to dark mode</span>
      </span>
      <span className="theme-when-dark">
        <span aria-hidden="true">☀</span>
        <span className="sr-only">Switch to light mode</span>
      </span>
    </button>
  )
}