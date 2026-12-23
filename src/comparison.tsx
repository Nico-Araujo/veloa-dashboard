import { useId } from 'react'
import { compareCells, filterRows, measure, monthField, monthOfYearField, months, yearField, type Dataset, type Row, type Rule } from './model'

import { useLanguage } from './i18n'
import { CalculationDialog, MetricRule } from './metric-explanation'
import { partialMonthCutoff } from './scenario'
import type { Period } from './share'

export type ComparisonState = { mode: 'period' | 'city'; periods?: Period[]; cities?: string[] }
const cityField = 'Município'

export function comparisonRows(rows: Row[], rules: Rule[], scope: Period | string) {
  if (typeof scope === 'string') {
    const common = rules.filter(rule => rule.field !== cityField && rule.field !== 'Bairro de operação')
    return filterRows(rows, [...common, { field: cityField, values: [scope] }])
  }

  const common = rules.filter(rule => rule.field !== monthField && rule.field !== monthOfYearField)
  return filterRows(rows, [
    ...common,
    { field: yearField, values: [scope.year] },
    { field: monthOfYearField, values: [scope.month] }
  ])
}

export function comparisonCalendar(calendar: Row[], rules: Rule[]) {
  return filterRows(calendar, rules.filter(rule => rule.field === yearField))
}

function latestPeriods(calendar: Row[]) {
  return [...new Map(calendar.map(day => [String(day['Ordem mensal']), {
    year: String(day[yearField]), month: String(day[monthField]).split('/')[0]
  }]))].sort(([a], [b]) => compareCells(b, a)).map(([, period]) => period)
}

const samePeriod = (a: Period, b: Period) => a.year === b.year && a.month === b.month

export function resolveComparison(data: Dataset, rules: Rule[], state: ComparisonState) {
  const cityOptions = [...new Set(data.locations.map(location => String(location[cityField])))]
    .sort((a, b) => compareCells(a, b))
  const cities: string[] = []
  for (const index of [0, 1]) {
    const choice = state.cities?.[index]
    const valid = [choice, ...cityOptions].find(city => city && cityOptions.includes(city) && !cities.includes(city))
    if (valid) cities.push(valid)
  }
  const dates = latestPeriods(comparisonCalendar(data.calendar, rules))
  const yearOptions = [...new Set(dates.map(period => period.year))].reverse()
  const periods: Period[] = []
  if (dates.length) {
    for (const index of [0, 1]) {
      const choice = state.periods?.[index]
      const preferred = choice && yearOptions.includes(choice.year) ? choice : undefined
      periods.push([preferred, ...dates].find(period => period && !periods.some(previous => samePeriod(period, previous))) ?? dates[0])
    }
  }
  return { ...state, cityOptions, yearOptions, dates, periods, cities }
}

export function Comparison({ view, rows, rules, onChange }: {
  view: ReturnType<typeof resolveComparison>; rows: Row[]; rules: Rule[]
  onChange: (patch: Partial<ComparisonState>) => void
}) {
  const { t, locale } = useLanguage()
  const longMonth = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })
  const title = useId()
  const { mode, cityOptions, yearOptions, dates, periods, cities } = view
  const scopeText = mode === 'period'
    ? 'O filtro de Ano da página limita os anos disponíveis. O mês de cada lado substitui o filtro de mês da página.'
    : 'Os municípios escolhidos substituem os filtros de município e bairro. Os demais filtros da aba Filtros se aplicam aos dois lados.'

  function updatePeriod(index: number, period: Period) {
    const other = periods[1 - index]
    const available = dates.find(date => date.year === period.year && !samePeriod(date, other))
    const next = samePeriod(period, other)
      ? available ?? { ...period, month: months.find(month => month !== period.month)! }
      : period
    onChange({ periods: periods.map((current, position) => position === index ? next : current) })
  }

  return <section className="panel comparison" aria-labelledby={title}>
    <div className="comparison-header">
      <h2 id={title}>{t('Comparar recortes')}</h2>
      <div className="comparison-modes" role="group" aria-label={t('Comparar por')}>
        <button className="secondary" type="button" aria-pressed={mode === 'period'} onClick={() => onChange({ mode: 'period' })}>{t('Períodos')}</button>
        <button className="secondary" type="button" aria-pressed={mode === 'city'} onClick={() => onChange({ mode: 'city' })}>{t('Municípios')}</button>
      </div>
    </div>
    <p className="comparison-description">{t(scopeText)}</p>
    {mode === 'period' && !periods.length && <p className="comparison-description">{t('Sem períodos disponíveis para o ano selecionado.')}</p>}
    <div className="comparison-grid">
      {mode === 'period' ? periods.map((period, index) => <div className="comparison-side" key={index}>
        <div className="comparison-selector">
          <label htmlFor={`${title}-year-${index}`}>{t('Ano')} {index + 1}</label>
          <select id={`${title}-year-${index}`} value={period.year}
            onChange={event => updatePeriod(index, { ...period, year: event.target.value })}>
            {yearOptions.map(year => <option key={year}>{year}</option>)}
          </select>
          <label htmlFor={`${title}-month-${index}`}>{t('Mês')} {index + 1}</label>
          <select id={`${title}-month-${index}`} value={period.month}
            onChange={event => updatePeriod(index, { ...period, month: event.target.value })}>
            {months.map((month, position) => <option key={month} value={month}
              disabled={samePeriod({ ...period, month }, periods[1 - index])}>
              {longMonth.format(new Date(Date.UTC(2020, position, 1)))}
            </option>)}
          </select>
        </div>
        <PartialMonthNote date={partialMonthCutoff(Number(period.year), months.indexOf(period.month) + 1)} />
        <ComparisonMetrics rows={comparisonRows(rows, rules, period)}
          context={`${longMonth.format(new Date(Date.UTC(2020, months.indexOf(period.month), 1)))} ${period.year}`} />
      </div>) : cities.map((city, index) => <div className="comparison-side" key={index}>
        <div className="comparison-selector">
          <label htmlFor={`${title}-city-${index}`}>{t('Município')} {index + 1}</label>
          <select id={`${title}-city-${index}`} value={city}
            onChange={event => onChange({ cities: cities.map((item, position) => position === index ? event.target.value : item) })}>
            {cityOptions.map(option => <option key={option} disabled={option === cities[1 - index]}>{option}</option>)}
          </select>
        </div>
        <ComparisonMetrics rows={comparisonRows(rows, rules, city)} context={city} />
      </div>)}
    </div>
  </section>
}

export function PartialMonthNote({ date }: { date: string | null }) {
  const { t, locale } = useLanguage()
  if (!date) return null
  const day = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(date))
  return <span className="partial-month-note">{t('Mês parcial até')} {day}</span>
}

function ComparisonMetrics({ rows, context }: { rows: Row[]; context: string }) {
  const { t, format } = useLanguage()
  const onTime = measure('Entregas no prazo', rows)
  const completed = measure('Entregas concluídas', rows)
  const rescheduled = measure('Remarcações', rows)
  const punctuality = measure('Pontualidade', rows)
  const rescheduling = measure('Taxa de remarcação', rows)
  const count = (value: number | null) => format('Ordens registradas', value)
  return <>
    <dl className="comparison-metrics" aria-live="polite">
      <div><dt>{t('Ordens registradas')}</dt><dd>{count(rows.length)}</dd></div>
      <div>
        <dt>{t('Pontualidade')}</dt><dd>{format('Pontualidade', punctuality)}</dd>
        <dd className="comparison-count">{count(onTime)} {t('no prazo')} / {count(completed)} {t('concluídas')}</dd>
      </div>
      <div>
        <dt>{t('Taxa de remarcação')}</dt><dd>{format('Taxa de remarcação', rescheduling)}</dd>
        <dd className="comparison-count">{count(rescheduled)} {t('remarcadas')} / {count(rows.length)} {t('ordens')}</dd>
      </div>
    </dl>
    <div className="comparison-explanation">
      <CalculationDialog context={context}>
        <h3>{t('Pontualidade')}</h3>
        <MetricRule name="Pontualidade" value={punctuality} rows={rows} />
        <h3>{t('Taxa de remarcação')}</h3>
        <MetricRule name="Taxa de remarcação" value={rescheduling} rows={rows} />
      </CalculationDialog>
    </div>
  </>
}
