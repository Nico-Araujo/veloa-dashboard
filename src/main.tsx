import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import cards from './cards.json'
import report from './report.json'
import { asset, DataPlot } from './charts'
import { NetworkMap } from './map'
import { cutoff, simulateThroughCutoff } from './scenario'
import { Comparison, resolveComparison, type ComparisonState } from './comparison'
import { readShare, shareHash, type Selection } from './share'
import { OrdersTable, Scorecard, SiteTable } from './tables'
import { calendarFields, cardChange, compareCells, divide, filterRows, joinData, measure, monthField, monthOfYearField, months, yearField, type Dataset, type Page, type Row, type Rule, type Visual } from './model'
import { initialLanguage, LanguageContext, rememberLanguage, useLanguage, type Language } from './i18n'
import './style.css'

const pages: Page[] = report
const menu = pages.filter(page => page.slug !== 'detalhes')
const detailPage = pages.find(page => page.slug === 'detalhes')!
const details = Object.fromEntries(detailPage.visuals.filter(visual => visual.kind === 'tableEx').map(visual => [visual.title.split(' · ')[0], visual]))
const cardSettings: Record<string, { direction: number; icon: string; snapshot: boolean }> = cards
const defaultMetric = 'Ordens registradas'
const placeFields = new Set(['Município', 'Bairro de operação', 'Tipo de ponto'])
const mapOnly = 'Tipo de ponto'
const filterNames: Record<string, string> = {
  [yearField]: 'Ano', [monthField]: 'Mês-limite', [monthOfYearField]: 'Mês-limite', 'Município': 'Município', 'Bairro de operação': 'Bairro',
  'Tipo de manutenção': 'Tipo de manutenção', 'Urgência da revisão': 'Urgência', [mapOnly]: 'Tipo de ponto'
}

function readRoute() {
  const [path, query = ''] = window.location.hash.slice(1).split('?')
  const [slug, metric, origin] = path.split('/')
  const page = pages.find(item => item.slug === slug) ?? pages[0]
  let decoded = defaultMetric
  try { decoded = decodeURIComponent(metric ?? defaultMetric) } catch { /* Use the register for malformed routes. */ }
  const from = menu.find(item => item.slug === origin) ?? menu[0]
  return { page, metric: Object.hasOwn(details, decoded) ? decoded : defaultMetric, from, shared: readShare(query, Object.keys(filterNames), page) }
}

function detailLink(metric: string, from: Page) {
  return `#detalhes/${encodeURIComponent(metric)}/${from.slug}`
}

function useRoute() {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const update = () => setRoute(readRoute())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return route
}

function App() {
  const [language, setLanguage] = useState(initialLanguage)
  useEffect(() => { document.documentElement.lang = language === 'en' ? 'en' : 'pt-BR' }, [language])
  function changeLanguage(next: Language) {
    rememberLanguage(next)
    setLanguage(next)
  }
  return <LanguageContext.Provider value={language}><LoadDashboard changeLanguage={changeLanguage} /></LanguageContext.Provider>
}

function LoadDashboard({ changeLanguage }: { changeLanguage: (language: Language) => void }) {
  const { t } = useLanguage()
  const [state, setState] = useState<{ data: Dataset } | { error: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch(asset('data/frota.json'), { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Não foi possível carregar os dados da frota.')
        return response.json() as Promise<Dataset>
      })
      .then(data => setState({ data: simulateThroughCutoff(data) }))
      .catch((error: Error) => { if (!controller.signal.aborted) setState({ error: error.message }) })
    return () => controller.abort()
  }, [])
  if (!state) return <main className="startup" role="status">{t('Carregando o painel Veloa…')}</main>
  if ('error' in state) return <main className="startup" role="alert"><p>{t('Não foi possível carregar os dados da frota.')}</p><button type="button" onClick={() => window.location.reload()}>{t('Tentar novamente')}</button></main>
  return <Dashboard data={state.data} changeLanguage={changeLanguage} />
}

function Dashboard({ data, changeLanguage }: { data: Dataset; changeLanguage: (language: Language) => void }) {
  const { language, locale, t } = useLanguage()
  const cutoffLabel = cutoffDateLabel(locale)
  const allRows = useMemo(() => joinData(data), [data])
  const { page, metric, from, shared } = useRoute()
  const [filters, setFilters] = useState<Record<string, string[]>>(() => shared?.filters ?? { [yearField]: ['2027'] })
  const [comparison, setComparison] = useState<ComparisonState>(() => shared?.comparison ?? { mode: 'period' })
  const [panel, setPanel] = useState<'pages' | 'filters'>('pages')
  const [cross, setCross] = useState<{ slug: string; selection: Selection } | null>(null)
  const home = page.slug === 'inicio'
  const isMap = page.slug === 'mapa'
  const isDetail = page.slug === 'detalhes'
  const selection = cross?.slug === page.slug ? cross.selection : null
  const rules = useMemo(() => Object.entries(filters).filter(([field, values]) => values.length && (isMap || field !== mapOnly)).map(([field, values]) => ({ field, values })), [filters, isMap])
  const scoped = useMemo(() => filterRows(allRows, [...rules, ...page.filters]), [allRows, rules, page.filters])
  const calendar = useMemo(() => filterRows(data.calendar, rules.filter(rule => calendarFields.has(rule.field))), [data.calendar, rules])
  const nonCalendar = useMemo(() => filterRows(allRows, [...rules.filter(rule => !calendarFields.has(rule.field)), ...page.filters]), [allRows, rules, page.filters])

  useEffect(() => {
    document.title = page.slug === 'inicio' ? `Veloa | ${t('Análise de manutenção de frota')}` : `${t(page.title)} | Veloa`
  }, [page, t])
  useEffect(() => { window.scrollTo(0, 0) }, [page])

  useEffect(() => {
    if (!shared) return
    setFilters(shared.filters)
    if (page.slug === 'visao-geral') setComparison(shared.comparison ?? { mode: 'period' })
    setCross(shared.selection ? { slug: page.slug, selection: shared.selection } : null)
  }, [page, shared])

  function investigateOverdue() {
    setFilters({ 'Município': ['Osasco'], [yearField]: ['2026'], [monthOfYearField]: ['nov'] })
    setCross(null)
    window.location.hash = '#visao-geral'
  }

  function select(source: string, rules: Rule[]) {
    if (selection?.source === source && JSON.stringify(selection.rules) === JSON.stringify(rules)) setCross(null)
    else setCross({ slug: page.slug, selection: { source, rules } })
  }

  function selectFilter(field: string, values: string[]) {
    setFilters(previous => {
      const next = { ...previous, [field]: values }
      if (field === monthOfYearField) delete next[monthField]
      return next
    })
    setCross(null)
  }

  function scopedFor(visual: Visual) {
    if (!selection || visual.id === selection.source) return scoped
    const interaction = page.interactions.find(item => item.source === selection.source && item.target === visual.id)
    if (interaction?.type === 'NoFilter' || (visual.kind === 'azureMap' && selection.rules[0]?.field === 'Chave do polo')) return scoped
    return filterRows(scoped, selection.rules)
  }

  const comparisonView = page.slug === 'visao-geral' ? resolveComparison(data, rules, comparison) : null
  const sharedComparison = comparisonView?.mode === 'city'
    ? { mode: 'city' as const, cities: comparisonView.cities }
    : comparisonView?.periods.length ? { mode: 'period' as const, periods: comparisonView.periods } : undefined
  const sharedPath = isDetail ? detailLink(metric, from).slice(1) : page.slug
  const sharedUrl = new URL(window.location.href)
  sharedUrl.hash = shareHash(sharedPath, rules, selection, sharedComparison)

  const slicers = page.visuals.filter(visual => visual.kind === 'slicer').map(visual => {
    const field = visual.roles.Values![0].field
    return field === monthField ? monthOfYearField : field
  })
  const metrics = page.visuals.filter(visual => visual.kind === 'card').map(visual => visual.roles.content![0].field.replace('Cartão HTML • ', ''))
  const subtitle = page.texts.find(text => text !== page.title && !/filtros|Voltar/.test(text) && text.length > 20)
  const visuals = page.visuals.filter(visual => !['card', 'slicer'].includes(visual.kind))
  const mapVisual = visuals.find(visual => visual.kind === 'azureMap')
  const mapTable = visuals.find(visual => visual.kind === 'tableEx')
  const mapChart = visuals.find(visual => visual.kind === 'barChart')
  const mapPin = selection?.rules.find(rule => rule.field === 'Chave do polo')?.values[0] ?? null

  function visualPanel(visual: Visual, children: ReactNode) {
    return <section key={visual.id} className="panel viz"><h2>{t(visual.title)}</h2>{children}</section>
  }
  function chartPanel(visual: Visual) {
    return visualPanel(visual, visual.kind === 'pivotTable'
      ? <Scorecard visual={visual} rows={scopedFor(visual)} onSelect={rules => select(visual.id, rules)} />
      : <DataPlot visual={visual} rows={scopedFor(visual)} onSelect={rules => select(visual.id, rules)} />)
  }

  return <div className={`workspace ${home ? 'home-workspace' : ''}`}>
    <a className="skip" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus() }}>{t('Ir para o conteúdo')}</a>
    <aside className="sidebar" aria-label={t('Painel lateral')}>
      <a className="wordmark" href="#inicio" aria-label={t('Veloa, início')}>veloa<span>.</span></a>
      <div className="brand-caption">{t('Manutenção de frota')}</div>
      <div className="language-switch" role="group" aria-label="Idioma / Language">
        <button type="button" lang="pt-BR" aria-label="Português" aria-pressed={language === 'pt'} onClick={() => changeLanguage('pt')}>PT</button>
        <button type="button" lang="en" aria-label="English" aria-pressed={language === 'en'} onClick={() => changeLanguage('en')}>EN</button>
      </div>
      <div className="side-tabs" aria-label={t('Painel lateral')}>
        <button type="button" aria-pressed={panel === 'pages'} onClick={() => setPanel('pages')}>{t('Páginas')}</button>
        <button type="button" aria-pressed={panel === 'filters'} onClick={() => setPanel('filters')}>{t('Filtros')}{rules.length ? ` (${rules.length})` : ''}</button>
      </div>
      {panel === 'pages' ? <nav aria-label={t('Páginas do relatório')}>
        {menu.map(item => <a key={item.slug} href={`#${item.slug}`} aria-current={page.slug === item.slug ? 'page' : undefined}>{t(item.title)}</a>)}
      </nav> : <div className="filter-list" id="panel-filters">
        {slicers.map(field => {
          const source = calendarFields.has(field) ? data.calendar : placeFields.has(field) ? data.locations
            : field === 'Tipo de manutenção' ? data.services : data.orders
          const relevant = rules.filter(rule => rule.field !== field && placeFields.has(field) && placeFields.has(rule.field))
          const choices = filterRows(source, relevant)
          const options = field === monthOfYearField ? months
            : [...new Set([...choices.map(row => String(row[field])), ...(filters[field] ?? [])])].sort((a, b) => compareCells(a, b))
          return <Filter key={field} field={field} options={options} selected={filters[field] ?? []} update={values => selectFilter(field, values)} />
        })}
        <button className="filter-reset" type="button" disabled={!rules.length} onClick={() => { setFilters({}); setCross(null) }}>{t('Limpar filtros')}</button>
      </div>}
      <div className="sidebar-footer"><b>{t('Dados simulados')}</b><span>{t('Corte em')} {cutoffLabel}</span></div>
    </aside>

    <main id="main-content" tabIndex={-1} className={home ? 'main landing' : 'main'}>
      {!home && <header className="page-header">
        <div><h1>{t(page.title)}</h1>{subtitle && <p>{t(subtitle)}</p>}</div>
        <CopyRecorte key={sharedUrl.href} url={sharedUrl.href} />
      </header>}

      {home && <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">{t('Projeto de portfólio')}</p>
          <h1>{t('Manutenção')}<br />{t('da frota Veloa')}</h1>
          <p className="intro">{t(page.texts.find(text => text.startsWith('Painel de uma rede')) ?? '')}</p>
          <div className="hero-actions">
            <a className="primary" href="#visao-geral">{t('Explorar visão geral')}</a>
            <button className="secondary" type="button" onClick={investigateOverdue}>{t('Investigar a fila vencida')}</button>
            <a className="secondary" href={detailLink(defaultMetric, page)}>{t('Abrir registro de ordens')}</a>
          </div>
          <p className="hero-period">{t(page.texts.find(text => text.startsWith('Jan 2025')) ?? '')}</p>
        </div>
        <div className="hero-visual"><div className="rings" aria-hidden="true" /><img src={asset('assets/bicicleta-eletrica-azul.png')} alt={t('Ilustração de uma bicicleta elétrica azul da Veloa')} /></div>
      </section>}

      {!isDetail && metrics.length > 0 && <section className={`kpis kpis-${metrics.length}`} aria-label={t('Indicadores')}>
        {metrics.map(name => <MetricCard key={name} name={name} page={page} rows={scoped} calendar={calendar} nonCalendar={nonCalendar} />)}
      </section>}

      {!isDetail && (rules.length > 0 || selection) && <div className="active-context">
        <FilterSummary rules={rules} />
        {home && <CopyRecorte key={sharedUrl.href} url={sharedUrl.href} />}
        {selection && <button className="selection" type="button" onClick={() => setCross(null)}>{t('Limpar seleção')} · {selection.rules.map(rule => rule.values.map(t).join(', ') || t('(Em branco)')).join(' / ')} <span aria-hidden="true">×</span></button>}
      </div>}

      {comparisonView && <Comparison view={comparisonView} rows={allRows} rules={rules} onChange={patch => setComparison(current => ({ ...current, ...patch }))} />}

      {isDetail ? <>
        <div className="detail-actions">
          <a className="secondary" href={`#${from.slug}`}>{t('Voltar à análise')}</a>
          <label>{t('Indicador')} <select value={metric} onChange={event => { location.hash = detailLink(event.target.value, from) }}>
            {Object.keys(cardSettings).map(name => <option key={name}>{t(name)}</option>)}
          </select></label>
        </div>
        <div className="summary"><h2>{t('Recorte aplicado')}</h2><FilterSummary rules={rules} /><p>{t(page.texts.find(text => text.startsWith('Os filtros')) ?? '')}</p></div>
        <OrdersTable key={metric} visual={details[metric]} rows={scoped} />
      </> : isMap && mapVisual && mapTable && mapChart ? <div className="map-layout">
        <div className="map-main">
          {visualPanel(mapVisual, <NetworkMap locations={data.locations} rows={scopedFor(mapVisual)} selected={mapPin} onSelect={rules => select(mapVisual.id, rules)} />)}
          <p className="map-caption">{t('O tamanho do marcador acompanha o volume de ordens. Locais simulados e coordenadas aproximadas.')}</p>
        </div>
        <div className="map-side">
          {visualPanel(mapTable, <SiteTable visual={mapTable} rows={scopedFor(mapTable)} onSelect={rules => select(mapVisual.id, rules)} />)}
          {chartPanel(mapChart)}
        </div>
      </div> : !home && <div className="analysis-grid">
        <div className="chart-row wide">{visuals.filter(visual => visual.box[1] < 500).map(chartPanel)}</div>
        <div className="chart-row thirds">{visuals.filter(visual => visual.box[1] >= 500).map(chartPanel)}</div>
      </div>}
    </main>
  </div>
}

function cutoffDateLabel(locale: string) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(cutoff)).replace('.', '').replaceAll(' de ', ' ')
}

function Filter({ field, options, selected, update }: { field: string; options: string[]; selected: string[]; update: (values: string[]) => void }) {
  const { t } = useLanguage()
  return <details className="filter">
    <summary>{t(filterNames[field])}<span>{selected.length ? `${selected.length} ${t(selected.length > 1 ? 'selecionados' : 'selecionado')}` : t('Todos')}</span></summary>
    <div className="filter-options" role="group" aria-label={t(filterNames[field])}>
      {selected.length > 0 && <button className="clear-field" type="button" onClick={() => update([])}>{t('Limpar seleção')}</button>}
      {options.map(option => <label key={option}>
        <input type="checkbox" checked={selected.includes(option)} onChange={event => update(event.target.checked ? [...selected, option] : selected.filter(value => value !== option))} />
        {t(option)}
      </label>)}
    </div>
  </details>
}

function FilterSummary({ rules }: { rules: Rule[] }) {
  const { t } = useLanguage()
  if (!rules.length) return <span className="all-data">{t('Todos os dados')}</span>
  return <div className="filter-chips">{rules.map(rule => {
    const values = [...rule.values].sort((a, b) => rule.field === monthOfYearField ? months.indexOf(a) - months.indexOf(b) : compareCells(a, b)).map(t)
    return <span key={rule.field} title={values.join(', ')}><b>{t(filterNames[rule.field])}</b> · {values.slice(0, 2).join(', ')}{values.length > 2 ? ` +${values.length - 2}` : ''}</span>
  })}</div>
}

function MetricCard({ name, page, rows, calendar, nonCalendar }: { name: string; page: Page; rows: Row[]; calendar: Row[]; nonCalendar: Row[] }) {
  const { t, format, locale } = useLanguage()
  const cutoffLabel = cutoffDateLabel(locale)
  const settings = cardSettings[name]
  const value = measure(name, rows)
  const change = settings.snapshot ? null : cardChange(name, calendar, nonCalendar, locale)
  const sign = change ? Math.sign(change.difference) : 0
  const sentiment = sign * settings.direction
  const avg = name === 'Horas de bancada' || name === 'Custo de manutenção' ? divide(value, measure('Entregas concluídas', rows) ?? 0) : null
  return <article className="metric">
    <h2><span aria-hidden="true">{settings.icon}</span>{t(name)}</h2>
    <p className="metric-value">{format(name, value, true)}</p>
    <div className="metric-context">
      {settings.snapshot ? `${t('Posição em')} ${cutoffLabel}` : change
        ? <><strong className={sentiment > 0 ? 'good' : sentiment < 0 ? 'bad' : ''}>{sign > 0 ? '▲' : sign < 0 ? '▼' : '•'} {change.variation}</strong><span>{name === 'Fila vencida' ? ` · ${t('Saldo da fila')} · ` : name === 'Agenda futura' ? ` · ${t('Agenda do mês')} · ` : ' · '}{change.period}</span></>
        : t('Sem referência mensal')}
    </div>
    <div className="metric-footer">
      <a href={detailLink(name, page)} aria-label={`${t('Ver detalhe')}: ${t(name)}`}>{t('Ver detalhe')}</a>
      {name === 'Fila vencida' && <OverdueExplanation overdue={value} total={rows.length} />}
      {avg !== null && <span title={t('Média por ordem concluída')}>{name === 'Horas de bancada' ? `${Math.round(avg * 60)} ${t('min/ordem')}` : `${format(name, avg)}${t('/ordem')}`}</span>}
    </div>
  </article>
}

function CopyRecorte({ url }: { url: string }) {
  const { t } = useLanguage()
  const [status, setStatus] = useState<'ready' | 'copied' | 'manual'>('ready')

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }

  return <div className="copy-recorte">
    <button className="secondary" type="button" onClick={copy}>{t('Copiar link do recorte')}</button>
    <span role="status">{status === 'copied' ? t('Link copiado') : status === 'manual' ? t('Selecione e copie o link abaixo.') : ''}</span>
    {status === 'manual' && <input type="text" aria-label={t('Link do recorte')} value={url} readOnly autoFocus onFocus={event => event.currentTarget.select()} />}
  </div>
}

function OverdueExplanation({ overdue, total }: { overdue: number | null; total: number }) {
  const { t, format, language } = useLanguage()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()

  return <>
    <button className="row-link" type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{t('Como é calculado?')}</button>
    <dialog ref={dialog} className="metric-explanation" aria-labelledby={title}>
      <h2 id={title}>{t('Como é calculada a Fila vencida?')}</h2>
      <p><strong>{format('Fila vencida', overdue)} {t('de')} {format('Ordens registradas', total)} {t('ordens')}</strong> {t('estão classificadas como Fila vencida no recorte atual. O período é definido pela data de')} <strong>{t('Limite de oficina')}</strong>{language === 'en' ? ' field.' : '.'}</p>
      <p><strong>{t('A comparação mensal')}</strong> {t('usa o saldo de ordens vencidas no fechamento de cada mês ou na data de corte, se o mês estiver em andamento. Ela conta as ordens que já tinham entrado na fila, cujo limite já havia passado e que ainda estavam sem entrega naquele dia. Ordens fora de serviço ficam fora desse saldo.')}</p>
      <div className="metric-explanation-actions">
        <a href="https://github.com/Nico-Araujo/veloa-dashboard/blob/main/src/model.ts">{t('Ver regra no código')}</a>
        <form method="dialog"><button className="secondary" type="submit" autoFocus>{t('Fechar')}</button></form>
      </div>
    </dialog>
  </>
}

createRoot(document.getElementById('root')!).render(<App />)
