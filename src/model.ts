import { cutoff, partialMonthCutoff } from './scenario'

export type Cell = string | number | null
export type Row = Record<string, Cell>
export type Dataset = { orders: Row[]; locations: Row[]; services: Row[]; calendar: Row[] }
export type Rule = { field: string; values: string[] }
export type Projection = { field: string; label: string; measure: boolean }
export type Sort = { field: string; descending: boolean }
export type Visual = {
  id: string
  kind: string
  title: string
  roles: Partial<Record<string, Projection[]>>
  filters: Rule[]
  sort: Sort[]
  box: number[]
}
export type Page = {
  slug: string
  title: string
  texts: string[]
  filters: Rule[]
  interactions: { source: string; target: string; type: string }[]
  visuals: Visual[]
}

export const monthField = 'Mês da agenda'
export const yearField = 'Ano da agenda'
export const monthOfYearField = 'Mês do ano'
export const months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export const calendarFields = new Set([monthField, monthOfYearField, yearField, 'Dia de agenda', 'Ordem mensal'])

export function joinData(data: Dataset) {
  const locations = new Map(data.locations.map(row => [row['Chave do polo'], row]))
  const services = new Map(data.services.map(row => [row['Chave de revisão'], row]))
  const calendar = new Map(data.calendar.map(row => [row['Dia de agenda'], row]))
  return data.orders.map(order => {
    const location = locations.get(order['Chave do polo'])!
    const service = services.get(order['Chave de revisão'])!
    return {
      ...order, ...location, ...service, ...calendar.get(order['Limite de oficina']),
      'Bairro da ordem': location['Bairro de operação'],
      'Tipo da manutenção': service['Tipo de manutenção'],
      'Conjunto da ordem': service['Conjunto da bicicleta']
    }
  })
}

export function filterRows(rows: Row[], rules: Rule[]) {
  return rows.filter(row => rules.every(({ field, values }) => {
    const value = field === monthOfYearField ? String(row[monthField] ?? '').split('/')[0] : String(row[field] ?? '')
    return values.includes(value)
  }))
}

export function groupRows(rows: Row[], field: string) {
  const groups = new Map<string, Row[]>()
  for (const row of rows) {
    const key = String(row[field] ?? '')
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  return groups
}

const is = (field: string, value: string) => (row: Row) => row[field] === value
const count = (rows: Row[], field: string, value: string) => rows.filter(is(field, value)).length
const bikes = (rows: Row[]) => new Set(rows.map(row => row['Código da bicicleta'])).size
const completed = (rows: Row[]) => count(rows, 'Recorte da agenda', 'Concluídas')
const onTime = (rows: Row[]) => count(rows, 'Resultado do prazo', 'No prazo')
const late = (rows: Row[]) => count(rows, 'Resultado do prazo', 'Com atraso')
const rescheduled = (rows: Row[]) => rows.filter(row => Number(row['Dias remarcados']) > 0)
const aggregate = (rows: Row[], field: string, average = false) => {
  const values = rows.map(row => row[field]).filter((value): value is number => typeof value === 'number')
  if (!values.length) return null
  const sum = values.reduce((total, value) => total + value, 0)
  return average ? sum / values.length : sum
}
export const divide = (a: number | null, b: number) => a === null || b === 0 ? null : a / b
const sites = (rows: Row[]) => new Set(rows.map(row => row['Chave do polo'])).size || null

// Scalar TMDL measures. Filter context is represented by the input rows.
const measures: Record<string, (rows: Row[]) => number | null> = {
  'Ordens registradas': rows => rows.length,
  'Bicicletas atendidas': bikes,
  'Entregas concluídas': completed,
  'Entregas no prazo': onTime,
  'Entregas com atraso': late,
  'Pontualidade': rows => divide(onTime(rows), completed(rows)),
  'Ciclo médio': rows => aggregate(rows, 'Dias no fluxo', true),
  'Fila vencida': rows => count(rows, 'Recorte da agenda', 'Fila vencida'),
  'Atraso médio da fila': rows => aggregate(rows.filter(is('Recorte da agenda', 'Fila vencida')), 'Dias de vencimento', true),
  'Agenda futura': rows => count(rows, 'Recorte da agenda', 'Agenda futura'),
  'Fora de serviço': rows => count(rows, 'Recorte da agenda', 'Fora de serviço'),
  'Remarcações': rows => rescheduled(rows).length,
  'Taxa de remarcação': rows => divide(rescheduled(rows).length, rows.length),
  'Adiamento médio': rows => aggregate(rescheduled(rows), 'Dias remarcados', true),
  'Custo de manutenção': rows => aggregate(rows, 'Despesa da oficina'),
  'Horas de bancada': rows => aggregate(rows, 'Horas aplicadas'),
  'Ordens urgentes': rows => count(rows, 'Urgência da revisão', 'Alta'),
  'Pendente de triagem': rows => count(rows, 'Etapa da ordem', 'Aguardando'),
  'Bicicletas em oficina': rows => bikes(rows.filter(is('Etapa da ordem', 'Em oficina'))),
  'Taxa de atraso': rows => divide(late(rows), completed(rows)),
  'Despesa média por entrega': rows => divide(aggregate(rows, 'Despesa da oficina'), completed(rows)),
  'Ordens no mapa': rows => rows.length || null,
  'Pontos ativos no recorte': sites,
  'Pontos de coleta ativos': rows => sites(rows.filter(is('Tipo de ponto', 'Coleta'))),
  'Oficinas ativas': rows => sites(rows.filter(is('Tipo de ponto', 'Oficina')))
}

export function measure(name: string, rows: Row[]) {
  if (!Object.hasOwn(measures, name)) throw new Error(`Medida sem implementação: ${name}`)
  return measures[name](rows)
}

export function comparisonDate(calendar: Row[], future = false) {
  const days = calendar.map(row => String(row['Dia de agenda'])).sort()
  const last = days.at(-1)
  if (!last) return null
  if (future) return last > cutoff ? last : null
  return days[0] <= cutoff ? (last < cutoff ? last : cutoff) : null
}

export function overdueBalance(rowsWithoutCalendarFilter: Row[], date: string | null) {
  if (date === null) return null
  return rowsWithoutCalendarFilter.filter(row =>
    String(row['Entrada na fila']) <= date &&
    String(row['Limite de oficina']) < date &&
    row['Recorte da agenda'] !== 'Fora de serviço' &&
    (!row['Dia de entrega'] || String(row['Dia de entrega']) > date)
  ).length
}

export const percentFields = new Set(['Pontualidade', 'Taxa de atraso', 'Taxa de remarcação'])
const currencyFields = new Set(['Custo de manutenção', 'Despesa média por entrega', 'Despesa da oficina'])
const dayFields = new Set(['Ciclo médio', 'Atraso médio da fila', 'Adiamento médio'])
const hourFields = new Set(['Horas de bancada', 'Horas aplicadas'])

export function formatCell(field: string, value: Cell | undefined, units = false, locale = 'pt-BR') {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') {
    return /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(value)) : value
  }
  if (percentFields.has(field)) return value.toLocaleString(locale, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  if (currencyFields.has(field)) return value.toLocaleString(locale, { style: 'currency', currency: 'BRL' })
  const fraction = dayFields.has(field) || hourFields.has(field) ? 1 : 0
  const formatted = value.toLocaleString(locale, { minimumFractionDigits: fraction, maximumFractionDigits: fraction })
  return formatted + (units && dayFields.has(field) ? (locale === 'en-US' ? ' days' : ' dias') : units && hourFields.has(field) ? ' h' : '')
}

export function projectionValue(column: Projection, rows: Row[]): Cell {
  return column.measure ? measure(column.field, rows) : rows[0]?.[column.field] ?? null
}

export function compareCells(a: Cell, b: Cell, descending = false) {
  if (a === null) return b === null ? 0 : 1
  if (b === null) return -1
  const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'pt-BR', { numeric: true })
  return comparison * (descending ? -1 : 1)
}

export function cardChange(name: string, calendar: Row[], rowsWithoutCalendarFilter: Row[], locale = 'pt-BR') {
  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' })
  const signed = new Intl.NumberFormat(locale, { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const future = name === 'Agenda futura'
  const date = comparisonDate(calendar, future)
  if (!date) return null
  const [year, month] = date.split('-').map(Number)
  const currentDate = new Date(Date.UTC(year, month, 0))
  const previousDate = new Date(Date.UTC(year, month - 1, 0))
  const iso = (day: Date) => day.toISOString().slice(0, 10)
  if (iso(previousDate) < (future ? cutoff : '2025-01-01')) return null
  const periodValue = (day: Date) => {
    const end = iso(day)
    if (name === 'Fila vencida') return overdueBalance(rowsWithoutCalendarFilter, end > cutoff ? cutoff : end)
    return measure(name, rowsWithoutCalendarFilter.filter(row => String(row['Limite de oficina']).startsWith(end.slice(0, 7))))
  }
  const current = periodValue(currentDate)
  const previous = periodValue(previousDate)
  if (current === null || previous === null) return null
  const difference = current - previous
  const variation = percentFields.has(name) ? signed.format(difference * 100) + (locale === 'en-US' ? ' pp' : ' p.p.')
    : previous === 0 ? signed.format(difference)
    : signed.format(difference / previous * 100) + '%'
  const label = (day: Date) => `${monthFormat.format(day).replace('.', '')}/${iso(day).slice(2, 4)}`
  return {
    difference,
    variation,
    period: `${label(currentDate)} vs ${label(previousDate)}`,
    partialThrough: future ? null : partialMonthCutoff(year, month)
  }
}
