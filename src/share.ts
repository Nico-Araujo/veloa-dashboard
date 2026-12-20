import { monthField, monthOfYearField, months, yearField, type Page, type Rule } from './model'

export type Selection = { source: string; rules: Rule[] }

export type Period = { year: string; month: string }
export type ComparisonSelection =
  | { mode: 'period'; periods: Period[] }
  | { mode: 'city'; cities: string[] }

export function shareHash(path: string, filters: Rule[], selection: Selection | null, comparison?: ComparisonSelection) {
  const params = new URLSearchParams({ recorte: '1' })
  for (const { field, values } of filters) {
    for (const value of values) params.append(`f.${field}`, value)
  }
  if (selection) params.set('selecao', JSON.stringify(selection))
  if (comparison) params.set('comparacao', JSON.stringify(comparison))
  return `#${path}?${params}`
}

export function readShare(query: string, allowedFilters: string[], page: Page) {
  const params = new URLSearchParams(query)
  if (params.get('recorte') !== '1') return null
  const slicers = new Set(page.visuals.filter(visual => visual.kind === 'slicer').map(visual => visual.roles.Values?.[0]?.field))
  if (slicers.has(monthField)) slicers.add(monthOfYearField)
  const filters = Object.fromEntries(allowedFilters.filter(field => slicers.has(field)).map(field =>
    [field, [...new Set(params.getAll(`f.${field}`).filter(Boolean))]]
  ))
  const legacyMonths = filters[monthField] ?? []
  const legacyYears = new Set(legacyMonths.map(value => value.split('/')[1]))
  const [legacyYear] = legacyYears
  if (legacyYears.size === 1 && /^\d{2}$/.test(legacyYear) && allowedFilters.includes(monthOfYearField)
    && !filters[monthOfYearField]?.length && (!filters[yearField]?.length || filters[yearField].includes('20' + legacyYear))
    && legacyMonths.every(value => months.includes(value.split('/')[0]) && /^.{3}\/\d{2}$/.test(value))) {
    filters[yearField] = ['20' + legacyYear]
    filters[monthOfYearField] = legacyMonths.map(value => value.split('/')[0])
    delete filters[monthField]
  }
  let selection: Selection | null = null
  try {
    const item = JSON.parse(params.get('selecao') ?? 'null')
    const visual = page.visuals.find(visual => visual.id === item?.source)
    if (visual && Array.isArray(item.rules) && item.rules.length > 0) {
      const fields = visual.kind === 'azureMap' ? ['Chave do polo']
        : ['Category', 'Series', 'Rows'].flatMap(role => visual.roles[role]?.map(column => column.field) ?? [])
      if (item.rules.every((rule: Rule) => rule && fields.includes(rule.field) && Array.isArray(rule.values)
        && rule.values.length === 1 && typeof rule.values[0] === 'string')) selection = item
    }
  } catch { /* An invalid chart selection leaves the shared filters intact. */ }
  return { filters, selection, comparison: page.slug === 'visao-geral' ? readComparison(params.get('comparacao')) : undefined }
}


function readComparison(value: string | null): ComparisonSelection | undefined {
  if (!value) return undefined
  try {
    const item = JSON.parse(value)
    if (item?.mode === 'city' && Array.isArray(item.cities) && item.cities.length === 2
      && item.cities.every((city: unknown) => typeof city === 'string' && city.length <= 80)) {
      return { mode: 'city', cities: item.cities }
    }
    if (item?.mode === 'period' && Array.isArray(item.periods) && item.periods.length === 2
      && item.periods.every((period: Period) => period && typeof period.year === 'string'
        && /^20[0-9]{2}$/.test(period.year) && months.includes(period.month))) {
      return { mode: 'period', periods: item.periods.map(({ year, month }: Period) => ({ year, month })) }
    }
  } catch { /* Ignore malformed comparison parameters. */ }
}
