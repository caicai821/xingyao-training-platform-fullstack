import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

export type ThemeMode = 'light' | 'dark'
export type ThemePalette = 'jade' | 'blue' | 'violet' | 'amber'

export const THEME_PALETTE_LABELS: Record<ThemePalette, string> = {
  jade: '松绿',
  blue: '雾蓝',
  violet: '暮紫',
  amber: '琥珀',
}

interface ThemeContextValue {
  theme: ThemeMode
  palette: ThemePalette
  setTheme: (theme: ThemeMode) => void
  setPalette: (palette: ThemePalette) => void
  toggleTheme: () => void
}

const STORAGE_KEY = 'xingyao.theme'
const PALETTE_KEY = 'xingyao.palette'

const ThemeContext = createContext<ThemeContextValue | null>(null)

function isPalette(value: string | null): value is ThemePalette {
  return value !== null && Object.hasOwn(THEME_PALETTE_LABELS, value)
}

function readInitialTheme(): ThemeMode {
  try {
    const stored =
      window.localStorage.getItem(STORAGE_KEY) ??
      window.localStorage.getItem('xingyao.sidebar.theme')
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // ignore storage access errors
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function readInitialPalette(): ThemePalette {
  try {
    const stored = window.localStorage.getItem(PALETTE_KEY)
    return isPalette(stored) ? stored : 'jade'
  } catch {
    return 'jade'
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme)
  const [palette, setPalette] = useState<ThemePalette>(readInitialPalette)

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    root.dataset.palette = palette
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
    const background = getComputedStyle(document.body).backgroundColor
    if (background) {
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, theme)
      window.localStorage.setItem(PALETTE_KEY, palette)
    } catch {
      // ignore storage write errors
    }
  }, [theme, palette])

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'))
  }, [])

  const value = useMemo(
    () => ({ theme, palette, setTheme, setPalette, toggleTheme }),
    [theme, palette, toggleTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme 必须在 ThemeProvider 内使用')
  return context
}
