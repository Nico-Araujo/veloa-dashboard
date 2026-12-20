import { createContext, useCallback, useContext } from 'react'
import english from './en.json'
import { formatCell, type Cell } from './model'

export type Language = 'pt' | 'en'
export type Locale = 'pt-BR' | 'en-US'

const key = 'veloa-language'
const dictionary: Record<string, string> = english
const monthNames: Record<string, string> = {
  jan: 'Jan', fev: 'Feb', mar: 'Mar', abr: 'Apr', mai: 'May', jun: 'Jun',
  jul: 'Jul', ago: 'Aug', set: 'Sep', out: 'Oct', nov: 'Nov', dez: 'Dec'
}

export function translate(value: string, language: Language): string {
  if (language === 'pt') return value
  if (Object.hasOwn(dictionary, value)) return dictionary[value]
  if (value.includes(' · ')) return value.split(' · ').map(part => translate(part, language)).join(' · ')
  const match = /^([a-z]{3})(\/\d{2})?$/.exec(value)
  if (match && Object.hasOwn(monthNames, match[1])) return monthNames[match[1]] + (match[2] ?? '')
  return value
}

export function initialLanguage(): Language {
  try { return window.localStorage.getItem(key) === 'en' ? 'en' : 'pt' }
  catch { return 'pt' }
}

export function rememberLanguage(language: Language) {
  try { window.localStorage.setItem(key, language) } catch { /* The current session still retains its language. */ }
}

export const LanguageContext = createContext<Language>('pt')

export function useLanguage() {
  const language = useContext(LanguageContext)
  const locale: Locale = language === 'en' ? 'en-US' : 'pt-BR'
  const t = useCallback((value: string) => translate(value, language), [language])
  const format = useCallback((field: string, value: Cell | undefined, units = false) =>
    t(formatCell(field, value, units, locale)), [locale, t])
  return { language, locale, t, format }
}
