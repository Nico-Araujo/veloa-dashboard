import { useLanguage } from './i18n'
import { downloadDetailCsv } from './csv'
import { Fragment, useMemo, useState } from 'react'
import { compareCells, filterRows, groupRows, measure, projectionValue, type Projection, type Row, type Rule, type Sort, type Visual } from './model'

type TableProps = { visual: Visual; rows: Row[]; onSelect: (rules: Rule[]) => void }

export function Scorecard({ visual, rows, onSelect }: TableProps) {
  const { t, format } = useLanguage()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [municipality, neighborhood] = visual.roles.Rows!
  const measures = visual.roles.Values!
  const groups = [...groupRows(rows, municipality.field)].sort(([a], [b]) => compareCells(a, b))

  function toggle(name: string) {
    setExpanded(previous => {
      const next = new Set(previous)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  return <div className="table-scroll matrix">
    <table aria-label={t(visual.title)}>
      <thead><tr><th scope="col">{t(municipality.label)}</th>{measures.map(value => <th scope="col" key={value.field}>{t(value.label)}</th>)}</tr></thead>
      <tbody>
        {groups.map(([name, orders]) => <Fragment key={name}>
          <tr>
            <th scope="row">
              <button className="expander" type="button" aria-expanded={expanded.has(name)} aria-label={`${t('Bairros de')} ${name}`} onClick={() => toggle(name)}>{expanded.has(name) ? '−' : '+'}</button>
              <button className="row-link" type="button" onClick={() => onSelect([{ field: municipality.field, values: [name] }])}>{name}</button>
            </th>
            {measureCells(measures, orders, format)}
          </tr>
          {expanded.has(name) && [...groupRows(orders, neighborhood.field)].sort(([a], [b]) => compareCells(a, b)).map(([district, districtRows]) =>
            <tr className="district" key={district}><th scope="row">
              <button className="row-link" type="button" onClick={() => onSelect([{ field: municipality.field, values: [name] }, { field: neighborhood.field, values: [district] }])}>{district}</button>
            </th>{measureCells(measures, districtRows, format)}</tr>
          )}
        </Fragment>)}
      </tbody>
      <tfoot><tr><th scope="row">{t('Total')}</th>{measureCells(measures, rows, format)}</tr></tfoot>
    </table>
  </div>
}

function measureCells(columns: Projection[], rows: Row[], format: ReturnType<typeof useLanguage>['format']) {
  return columns.map(column => <td className="number" key={column.field}>{format(column.field, measure(column.field, rows))}</td>)
}

export function SiteTable({ visual, rows, onSelect }: TableProps) {
  const { t, format } = useLanguage()
  const columns = visual.roles.Values!
  const groups = [...groupRows(rows, 'Chave do polo')].sort(([, a], [, b]) => b.length - a.length)
  return <div className="table-scroll">
    <table aria-label={t(visual.title)}>
      <thead><tr>{columns.map(column => <th scope="col" key={column.field}>{t(column.label)}</th>)}</tr></thead>
      <tbody>{groups.map(([key, orders]) => <tr key={key}>
        <th scope="row"><button className="row-link" type="button" onClick={() => onSelect([{ field: 'Chave do polo', values: [key] }])}>{orders[0]['Ponto da rede']}</button></th>
        {columns.slice(1).map(column => <td className={column.measure ? 'number' : ''} key={column.field}>{format(column.field, projectionValue(column, orders))}</td>)}
      </tr>)}</tbody>
    </table>
    {!groups.length && <div className="empty">{t('Nenhum ponto no recorte.')}</div>}
  </div>
}

const pageSize = 25
const simplify = (value: string) => value.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{Diacritic}/gu, '')

export function OrdersTable({ visual, rows }: Omit<TableProps, 'onSelect'>) {
  const { t, format, locale } = useLanguage()
  const columns = visual.roles.Values!
  const [sort, setSort] = useState<Sort>(visual.sort[0] ?? { field: columns[0].field, descending: false })
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [total, records] = useMemo(() => {
    const scoped = filterRows(rows, visual.filters)
    const group = columns[0].field
    const column = columns.find(item => item.field === sort.field)
    const search = simplify(query.trim())
    const records = [...groupRows(scoped, group)].filter(([, groupRows]) =>
      !search || groupRows.some(row => columns.some(item => !item.measure && [String(row[item.field] ?? ''), t(String(row[item.field] ?? ''))].some(value => simplify(value).includes(search))))
    ).map(([key, groupRows]) => ({
      key, cells: columns.map(item => projectionValue(item, groupRows)),
      sort: column ? projectionValue(column, groupRows) : groupRows[0][sort.field] ?? null
    }))
    records.sort((a, b) => compareCells(a.sort, b.sort, sort.descending) || compareCells(a.key, b.key))
    return [scoped, records] as const
  }, [columns, query, rows, sort, visual.filters, t])

  const pages = Math.max(1, Math.ceil(records.length / pageSize))
  const active = Math.min(page, pages - 1)
  const start = active * pageSize
  return <section className="panel detail-panel">
    <div className="detail-toolbar">
      <h2>{t(visual.title)}</h2>
      <div className="detail-tools">
        <input type="search" aria-label={t('Buscar no detalhe')} placeholder={t('Buscar na tabela')} value={query} onChange={event => { setQuery(event.target.value); setPage(0) }} />
        <button className="secondary" type="button" disabled={!records.length}
          onClick={() => downloadDetailCsv(visual.title, columns.map(column => column.label), records.map(record => record.cells))}>
          {t('Baixar CSV')}
        </button>
      </div>
    </div>
    <div className="table-scroll">
      <table aria-label={t(visual.title)}>
        <thead><tr>{columns.map(column => <th scope="col" key={column.field} aria-sort={sort.field === column.field ? sort.descending ? 'descending' : 'ascending' : undefined}>
          <button type="button" onClick={() => { setSort({ field: column.field, descending: sort.field === column.field && !sort.descending }); setPage(0) }}>
            {t(column.label)} {sort.field === column.field && <span aria-hidden="true">{sort.descending ? '▾' : '▴'}</span>}
          </button>
        </th>)}</tr></thead>
        <tbody>{records.slice(start, start + pageSize).map(record => <tr key={record.key}>
          {record.cells.map((cell, index) => index === 0
            ? <th scope="row" key={columns[index].field}>{format(columns[index].field, cell)}</th>
            : <td className={columns[index].measure ? 'number' : ''} key={columns[index].field}>{format(columns[index].field, cell)}</td>)}
        </tr>)}</tbody>
        <tfoot><tr>{columns.map((column, index) => index === 0
          ? <th scope="row" key={column.field}>{t('Total do recorte')}</th>
          : <td className="number" key={column.field}>{column.measure ? format(column.field, measure(column.field, total)) : ''}</td>
        )}</tr></tfoot>
      </table>
    </div>
    {!records.length && <div className="empty">{t('Nenhum registro encontrado.')}</div>}
    <div className="pagination">
      <span aria-live="polite">{records.length ? `${(start + 1).toLocaleString(locale)}–${Math.min(start + pageSize, records.length).toLocaleString(locale)} ${t('de')} ${records.length.toLocaleString(locale)}` : t('0 registros')}</span>
      <button type="button" disabled={active === 0} onClick={() => setPage(active - 1)}>{t('Anterior')}</button>
      <button type="button" disabled={active + 1 >= pages} onClick={() => setPage(active + 1)}>{t('Próxima')}</button>
    </div>
  </section>
}
