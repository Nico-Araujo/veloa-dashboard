import { useEffect, useMemo, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { AriaComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsCoreOption } from 'echarts/core'
import theme from './theme.json'
import { useLanguage } from './i18n'
import { compareCells, filterRows, groupRows, measure, monthField, percentFields, type Row, type Rule, type Visual } from './model'

echarts.use([BarChart, LineChart, AriaComponent, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

const palette = theme.dataColors
export const asset = (relative: string) => new URL(import.meta.env.BASE_URL + relative, document.baseURI).href

type PlotPoint = { name?: string; rules?: Rule[] }
const plotDefaults = {
  color: palette,
  textStyle: { fontFamily: 'Segoe UI, system-ui, sans-serif', color: '#435d7f' },
  aria: { enabled: true }
}

function Chart({ option, title, select }: { option: EChartsCoreOption; title: string; select: (rules: Rule[]) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const instance = useRef<echarts.EChartsType | null>(null)
  const handler = useRef(select)
  handler.current = select
  useEffect(() => {
    const chart = echarts.init(el.current)
    instance.current = chart
    chart.on('click', params => {
      const point = params.data as PlotPoint | undefined
      if (point?.rules) handler.current(point.rules)
    })
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(el.current!)
    return () => {
      observer.disconnect()
      chart.dispose()
      instance.current = null
    }
  }, [])
  useEffect(() => { instance.current?.setOption(option, { notMerge: true }) }, [option])
  return <div className="chart-canvas" ref={el} role="img" aria-label={title} />
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!
)

type TooltipItem = { name: string; seriesName: string; value: number | null; data: { field: string } }
function tooltip(items: TooltipItem | TooltipItem[], { t, format }: Pick<ReturnType<typeof useLanguage>, 't' | 'format'>) {
  const parts = Array.isArray(items) ? items : [items]
  return [
    '<b>' + escapeHtml(t(parts[0]?.name ?? '')) + '</b>',
    ...parts.map(item => escapeHtml(item.seriesName) + ' · ' + escapeHtml(format(item.data.field, item.value, true)))
  ].join('<br>')
}

export function DataPlot({ visual, rows, onSelect }: { visual: Visual; rows: Row[]; onSelect: (rules: Rule[]) => void }) {
  const { t, format, locale } = useLanguage()
  const option = useMemo(() => createPlot(visual, rows, { t, format, locale }), [visual, rows, t, format, locale])
  if (!option) return <div className="empty">{t('Sem dados para este recorte.')}</div>
  return <Chart option={option} title={t(visual.title)} select={onSelect} />
}

function createPlot(visual: Visual, rows: Row[], { t, format, locale }: Pick<ReturnType<typeof useLanguage>, 't' | 'format' | 'locale'>): EChartsCoreOption | null {
  const dimension = visual.roles.Category![0].field
  const split = visual.roles.Series?.[0].field
  const values = [...(visual.roles.Y ?? []), ...(visual.roles.Y2 ?? [])]
  const input = filterRows(rows, visual.filters)
  if (!input.length) return null

  const groups = [...groupRows(input, dimension)]
  const sort = visual.sort[0]
  const byMeasure = values.some(value => value.field === sort?.field)
  groups.sort(([a, aRows], [b, bRows]) => {
    if (dimension === monthField) return compareCells(aRows[0]['Ordem mensal'], bRows[0]['Ordem mensal'])
    if (sort && byMeasure) return compareCells(measure(sort.field, aRows), measure(sort.field, bRows), sort.descending) || compareCells(a, b)
    return compareCells(a, b, sort?.descending)
  })

  const horizontal = ['barChart', 'clusteredBarChart'].includes(visual.kind)
  const combined = visual.kind === 'lineStackedColumnComboChart'
  const allLine = visual.kind === 'lineChart'
  const category = {
    type: 'category', data: groups.map(([label]) => label || '(Em branco)'), inverse: horizontal,
    axisLabel: { hideOverlap: true, width: horizontal ? 108 : 62, overflow: 'truncate', color: '#435d7f',
      formatter: t },
    axisTick: { show: false }, axisLine: { lineStyle: { color: '#d7e4f3' } }
  }
  const valueAxis = (field: string) => ({
    type: 'value', min: 0, max: percentFields.has(field) ? 1 : undefined,
    axisLabel: { hideOverlap: true, formatter: (value: number) => percentFields.has(field) ? `${Math.round(value * 100)}%`
      : new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value) },
    splitLine: { lineStyle: { color: '#eaf0f8' } }
  })
  const names = split ? [...groupRows(input, split).keys()].sort((a, b) => compareCells(a, b)) : [null]
  const series = values.flatMap((value, index) => names.map(name => {
    const secondAxis = combined && index >= (visual.roles.Y?.length ?? 0)
    const type = allLine || secondAxis ? 'line' : 'bar'
    return {
      type, name: t(name ?? value.label), yAxisIndex: secondAxis ? 1 : 0,
      stack: type === 'bar' && visual.kind !== 'clusteredBarChart' ? 'volume' : undefined,
      barMaxWidth: 26, symbolSize: 6, showSymbol: groups.length < 14,
      emphasis: { focus: 'series' }, lineStyle: { width: 2.4 },
      data: groups.map(([label, items]) => {
        const scoped = name !== null && split ? items.filter(row => row[split] === name) : items
        const rules = [{ field: dimension, values: [label] }]
        if (name !== null && split) rules.push({ field: split, values: [name] })
        return { value: measure(value.field, scoped), rules, field: value.field }
      })
    }
  }))
  const legend = series.length > 1
  return {
    ...plotDefaults,
    tooltip: { trigger: 'axis', confine: true, formatter: (items: TooltipItem | TooltipItem[]) => tooltip(items, { t, format }), axisPointer: { type: horizontal ? 'shadow' : 'line' } },
    legend: { show: legend, type: 'scroll', top: 0, left: 6, right: 6, itemWidth: 11, itemHeight: 8, textStyle: { fontSize: 11 } },
    grid: { top: legend ? 34 : 15, bottom: 17, left: 8, right: combined ? 19 : 11, containLabel: true },
    xAxis: horizontal ? valueAxis(values[0].field) : category,
    yAxis: horizontal ? category : combined ? [valueAxis(values[0].field), valueAxis(values.at(-1)!.field)] : valueAxis(values[0].field),
    series
  }
}
