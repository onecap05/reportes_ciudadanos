import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

const themeKey = 'urbango-theme'
const ThemeContext = createContext({ dark: false, toggleTheme: () => {} })

export function CivicProvider({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(() => {
    try {
      return (localStorage.getItem(themeKey) ?? localStorage.getItem('baches-theme')) === 'dark'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try { localStorage.setItem(themeKey, dark ? 'dark' : 'light') } catch { /* Storage is optional. */ }
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])

  return (
    <ThemeContext.Provider value={{ dark, toggleTheme: () => setDark((value) => !value) }}>
      <div className={dark ? 'app dark' : 'app'}>{children}</div>
    </ThemeContext.Provider>
  )
}

export function useCivic() {
  return useContext(ThemeContext)
}
