import { useEffect, useMemo, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, ScatterChart } from 'echarts/charts'
import { AriaComponent, GeoComponent, GridComponent, LegendComponent, TooltipComponent, type GeoComponentOption } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsCoreOption } from 'echarts/core'
import theme from './theme.json'
import { compareCells, filterRows, formatCell, groupRows, measure, monthField, percentFields, type Row, type Rule, type Visual } from './model'

echarts.use([BarChart, LineChart, ScatterChart, AriaComponent, GeoComponent, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

const palette = theme.dataColors
export const asset = (relative: string) => new URL(import.meta.env.BASE_URL + relative, document.baseURI).href

type PlotPoint = { name?: string; rules?: Rule[] }
const plotDefaults = {
  color: palette,
  textStyle: { fontFamily: 'Segoe UI, system-ui, sans-serif', color: '#435d7f' },
  aria: { enabled: true }
}

function Chart({ option, title, select, mapControls = false }: {
  option: EChartsCoreOption; title: string; select: (rules: Rule[]) => void; mapControls?: boolean
}) {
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
  useEffect(() => {
    const chart = instance.current
    if (!chart) return
    const geoState = mapControls ? (chart.getOption()?.geo as GeoComponentOption[] | undefined)?.[0] : undefined
    const next = geoState ? { ...option, geo: { ...(option.geo as GeoComponentOption), center: geoState.center, zoom: geoState.zoom } } : option
    chart.setOption(next, { notMerge: true })
  }, [option, mapControls])

  function zoom(factor: number) {
    const chart = instance.current
    if (!chart) return
    chart.dispatchAction({ type: 'geoRoam', componentType: 'geo', zoom: factor,
      originX: chart.getWidth() / 2, originY: chart.getHeight() / 2 })
  }

  const canvas = <div className="chart-canvas" ref={el} role="img" aria-label={title} />
  if (!mapControls) return canvas
  return <div className="map-canvas-wrap">
    {canvas}
    <div className="map-controls" role="group" aria-label="Controles do mapa">
      <button type="button" aria-label="Aproximar mapa" onClick={() => zoom(1.25)}>+</button>
      <button type="button" aria-label="Afastar mapa" onClick={() => zoom(0.8)}>−</button>
      <button type="button" aria-label="Restaurar enquadramento" onClick={() => instance.current?.setOption(option, { notMerge: true })}>↺</button>
    </div>
  </div>
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!
)

type TooltipItem = { name: string; seriesName: string; value: number | null; data: { field: string } }
function tooltip(items: TooltipItem | TooltipItem[]) {
  const parts = Array.isArray(items) ? items : [items]
  return [
    '<b>' + escapeHtml(parts[0]?.name ?? '') + '</b>',
    ...parts.map(item => escapeHtml(item.seriesName) + ' · ' + escapeHtml(formatCell(item.data.field, item.value, true)))
  ].join('<br>')
}

export function DataPlot({ visual, rows, onSelect }: { visual: Visual; rows: Row[]; onSelect: (rules: Rule[]) => void }) {
  const option = useMemo(() => createPlot(visual, rows), [visual, rows])
  if (!option) return <div className="empty">Sem dados para este recorte.</div>
  return <Chart option={option} title={visual.title} select={onSelect} />
}

function createPlot(visual: Visual, rows: Row[]): EChartsCoreOption | null {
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
      formatter: (value: string) => dimension === monthField ? value.replace(/^(\S{3})\.?[^/\d]*[ /-]+(20)?(\d\d)$/i, '$1/$3') : value },
    axisTick: { show: false }, axisLine: { lineStyle: { color: '#d7e4f3' } }
  }
  const valueAxis = (field: string) => ({
    type: 'value', min: 0, max: percentFields.has(field) ? 1 : undefined,
    axisLabel: { hideOverlap: true, formatter: (value: number) => percentFields.has(field) ? `${Math.round(value * 100)}%`
      : new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value) },
    splitLine: { lineStyle: { color: '#eaf0f8' } }
  })
  const names = split ? [...groupRows(input, split).keys()].sort((a, b) => compareCells(a, b)) : [null]
  const series = values.flatMap((value, index) => names.map(name => {
    const secondAxis = combined && index >= (visual.roles.Y?.length ?? 0)
    const type = allLine || secondAxis ? 'line' : 'bar'
    return {
      type, name: name ?? value.label, yAxisIndex: secondAxis ? 1 : 0,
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
    tooltip: { trigger: 'axis', confine: true, formatter: tooltip, axisPointer: { type: horizontal ? 'shadow' : 'line' } },
    legend: { show: legend, type: 'scroll', top: 0, left: 6, right: 6, itemWidth: 11, itemHeight: 8, textStyle: { fontSize: 11 } },
    grid: { top: legend ? 34 : 15, bottom: 17, left: 8, right: combined ? 19 : 11, containLabel: true },
    xAxis: horizontal ? valueAxis(values[0].field) : category,
    yAxis: horizontal ? category : combined ? [valueAxis(values[0].field), valueAxis(values.at(-1)!.field)] : valueAxis(values[0].field),
    series
  }
}

export function NetworkMap({ locations, rows, selected, onSelect }: {
  locations: Row[]; rows: Row[]; selected: string | null; onSelect: (rules: Rule[]) => void
}) {
  const option = useMemo(() => {
    const byLocation = groupRows(rows, 'Chave do polo')
    const types = ['Coleta', 'Oficina']
    const mapColors = ['#0870bd', '#b35812']
    const municipalities = ['São Paulo', 'Osasco', 'Guarulhos', 'Santo André']
    const series = types.map((type, index) => ({
      name: type, type: 'scatter', coordinateSystem: 'geo',
      z: 4,
      itemStyle: { color: mapColors[index], borderColor: '#fff', borderWidth: 2, shadowBlur: 6, shadowColor: '#17365445' },
      symbolSize: (value: [number, number, number]) => Math.max(9, Math.min(24, Math.sqrt(value[2]) * 0.74)),
      data: locations.flatMap(location => {
        const key = String(location['Chave do polo'])
        const orders = byLocation.get(key) ?? []
        const volume = measure('Ordens no mapa', orders)
        if (!volume || location['Tipo de ponto'] !== type) return []
        return [{
          name: location['Ponto da rede'], value: [location.Longitude, location.Latitude, volume],
          overdue: measure('Fila vencida', orders), punctuality: measure('Pontualidade', orders),
          itemStyle: { opacity: selected && selected !== key ? 0.32 : 1, borderWidth: selected === key ? 3 : 2 },
          rules: [{ field: 'Chave do polo', values: [key] }]
        }]
      })
    }))
    return {
      ...plotDefaults,
      geo: {
        map: 'municipios-veloa', roam: true, silent: true,
        boundingCoords: [[-46.865, -23.37], [-46.365, -23.75]], aspectScale: 0.92,
        scaleLimit: { min: 0.8, max: 6 }, top: 38, bottom: 0, right: 0, left: 0,
        itemStyle: { areaColor: '#e9eded', borderColor: '#fff', borderWidth: 1.4 },
        label: { show: false },
        regions: municipalities.map(name => ({
          name,
          itemStyle: { areaColor: '#d6e7ee', borderColor: '#9ebac8', borderWidth: 1.2 },
          label: { show: true, color: '#24465b', fontWeight: 700, fontSize: 11,
            textBorderColor: '#f7fcff', textBorderWidth: 3 }
        }))
      },
      legend: { top: 10, left: 12, data: types, selectedMode: false, icon: 'circle', itemWidth: 10, itemHeight: 10 },
      tooltip: {
        trigger: 'item', confine: true,
        formatter: (item: { data: { name: string; value: number[]; overdue: number; punctuality: number | null }; seriesName: string }) =>
          `<b>${escapeHtml(item.data.name)}</b><br>${escapeHtml(item.seriesName)} · ${formatCell('Ordens no mapa', item.data.value[2])} ordens<br>Fila vencida · ${formatCell('Fila vencida', item.data.overdue)}<br>Pontualidade · ${formatCell('Pontualidade', item.data.punctuality)}`
      },
      series
    }
  }, [locations, rows, selected])
  return <Chart option={option} title="Mapa dos pontos fictícios da rede Veloa" select={onSelect} mapControls />
}

export async function loadMap() {
  const response = await fetch(asset('data/municipios.geojson'))
  if (!response.ok) throw new Error('Não foi possível carregar a malha municipal.')
  echarts.registerMap('municipios-veloa', await response.json())
}
