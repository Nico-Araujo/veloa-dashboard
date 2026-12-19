import { useId, useState } from 'react'
import { calendarFields, compareCells, cutoff, filterRows, formatCell, measure, monthField, type Dataset, type Row, type Rule } from './model'

type Mode = 'period' | 'city'
const cityField = 'Município'
const monthLabel = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function comparisonRows(rows: Row[], rules: Rule[], mode: Mode, value: string) {
  const common = rules.filter(rule => mode === 'period'
    ? !calendarFields.has(rule.field)
    : rule.field !== cityField && rule.field !== 'Bairro de operação')
  return filterRows(rows, [...common, { field: mode === 'period' ? monthField : cityField, values: [value] }])
}

function defaultPeriods(calendar: Row[]) {
  const closed = calendar.filter(day => String(day['Dia de agenda']) <= cutoff)
  return [...new Set(closed.map(day => String(day[monthField])))].slice(-2).reverse()
}

export function Comparison({ data, rows, rules }: { data: Dataset; rows: Row[]; rules: Rule[] }) {
  const title = useId()
  const [mode, setMode] = useState<Mode>('period')
  const cityOptions = [...new Set(data.locations.map(location => String(location[cityField])))]
    .sort((a, b) => compareCells(a, b))
  const [periods, setPeriods] = useState(() => defaultPeriods(data.calendar))
  const [cities, setCities] = useState(() => cityOptions.slice(0, 2))
  const periodOptions = [...new Map(data.calendar.map(day => [String(day[monthField]), String(day['Dia de agenda'])]))]
    .sort(([, a], [, b]) => compareCells(a, b))
    .map(([value, day]) => ({ value, label: monthLabel.format(new Date(day)) }))
  const options = mode === 'period' ? periodOptions : cityOptions.map(value => ({ value, label: value }))
  const values = mode === 'period' ? periods : cities
  const setValues = mode === 'period' ? setPeriods : setCities
  const scopeText = mode === 'period'
    ? 'Os meses escolhidos substituem os filtros de ano e mês. Os demais filtros da aba Filtros se aplicam aos dois lados.'
    : 'Os municípios escolhidos substituem os filtros de município e bairro. Os demais filtros da aba Filtros se aplicam aos dois lados.'

  return <section className="panel comparison" aria-labelledby={title}>
    <div className="comparison-header">
      <h2 id={title}>Comparar recortes</h2>
      <div className="comparison-modes" role="group" aria-label="Comparar por">
        <button className="secondary" type="button" aria-pressed={mode === 'period'} onClick={() => setMode('period')}>Períodos</button>
        <button className="secondary" type="button" aria-pressed={mode === 'city'} onClick={() => setMode('city')}>Municípios</button>
      </div>
    </div>
    <p className="comparison-description">{scopeText}</p>
    <div className="comparison-grid">
      {values.map((value, index) => {
        const scoped = comparisonRows(rows, rules, mode, value)
        return <div className="comparison-side" key={index}>
          <div className="comparison-selector">
            <label htmlFor={`${title}-${index}`}>{mode === 'period' ? 'Período' : 'Município'} {index + 1}</label>
            <select id={`${title}-${index}`} value={value} onChange={event => setValues(current => current.map((item, position) => position === index ? event.target.value : item))}>
              {options.map(option => <option key={option.value} value={option.value} disabled={option.value === values[1 - index]}>{option.label}</option>)}
            </select>
          </div>
          <ComparisonMetrics rows={scoped} />
        </div>
      })}
    </div>
  </section>
}

function ComparisonMetrics({ rows }: { rows: Row[] }) {
  const onTime = measure('Entregas no prazo', rows)
  const completed = measure('Entregas concluídas', rows)
  const rescheduled = measure('Remarcações', rows)
  const formatted = (metric: string) => formatCell(metric, measure(metric, rows))
  const count = (value: number | null) => formatCell('Ordens registradas', value)
  return <dl className="comparison-metrics" aria-live="polite">
    <div><dt>Ordens registradas</dt><dd>{formatted('Ordens registradas')}</dd></div>
    <div>
      <dt>Pontualidade</dt><dd>{formatted('Pontualidade')}</dd>
      <dd className="comparison-count">{count(onTime)} no prazo / {count(completed)} concluídas</dd>
    </div>
    <div>
      <dt>Taxa de remarcação</dt><dd>{formatted('Taxa de remarcação')}</dd>
      <dd className="comparison-count">{count(rescheduled)} remarcadas / {count(rows.length)} ordens</dd>
    </div>
  </dl>
}
