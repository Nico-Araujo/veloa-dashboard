import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { useLanguage } from './i18n'
import type { GeoJsonObject } from 'geojson'
import 'leaflet/dist/leaflet.css'
import { asset } from './charts'
import { groupRows, measure, type Row, type Rule } from './model'

const tileUrl = import.meta.env.VITE_OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const regions = ['São Paulo', 'Osasco', 'Guarulhos', 'Santo André']
const osmCredit = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
const ibgeLink = '© <a href="https://servicodados.ibge.gov.br/api/docs/malhas?versao=3">IBGE</a>'

type MapState = 'streets' | 'municipal' | 'unavailable'
type MapProps = {
  locations: Row[]
  rows: Row[]
  selected: string | null
  onSelect: (rules: Rule[]) => void
}

function pinTooltip(name: string, type: string, volume: number, orders: Row[], { t, format }: Pick<ReturnType<typeof useLanguage>, 't' | 'format'>) {
  const tooltip = document.createElement('div')
  const title = document.createElement('strong')
  title.textContent = name
  tooltip.append(title)
  const lines = [
    `${t(type)} · ${format('Ordens no mapa', volume)} ${t('ordens')}`,
    `${t('Fila vencida')} · ${format('Fila vencida', measure('Fila vencida', orders))}`,
    `${t('Pontualidade')} · ${format('Pontualidade', measure('Pontualidade', orders))}`
  ]
  for (const line of lines) {
    const item = document.createElement('div')
    item.textContent = line
    tooltip.append(item)
  }
  return tooltip
}

export function NetworkMap({ locations, rows, selected, onSelect }: MapProps) {
  const { t, format } = useLanguage()
  const camera = useRef<{ center: L.LatLng; zoom: number } | null>(null)
  const container = useRef<HTMLDivElement>(null)
  const pins = useRef<L.LayerGroup | null>(null)
  const selection = useRef(onSelect)
  const [base, setBase] = useState<MapState>('streets')
  selection.current = onSelect

  useEffect(() => {
    const map = L.map(container.current!, { zoomControl: false, scrollWheelZoom: false, minZoom: 9, maxZoom: 19 })
    const area = L.latLngBounds(locations.map(location => L.latLng(Number(location.Latitude), Number(location.Longitude))))
    const resetView = () => map.fitBounds(area.pad(0.15), { animate: false, maxZoom: 13 })
    if (camera.current) map.setView(camera.current.center, camera.current.zoom)
    else resetView()
    L.control.zoom({ position: 'topright', zoomInTitle: t('Aproximar mapa'), zoomOutTitle: t('Afastar mapa') }).addTo(map)
    const reset = new L.Control({ position: 'topright' })
    reset.onAdd = () => {
      const wrap = L.DomUtil.create('div', 'leaflet-bar')
      const button = L.DomUtil.create('button', 'map-reset', wrap)
      button.type = 'button'
      button.setAttribute('aria-label', t('Restaurar enquadramento'))
      button.title = t('Restaurar enquadramento')
      button.textContent = '↺'
      L.DomEvent.disableClickPropagation(wrap)
      L.DomEvent.on(button, 'click', resetView)
      return wrap
    }
    reset.addTo(map)
    map.attributionControl.setPrefix('<a href="https://leafletjs.com/">Leaflet</a>')
    pins.current = L.layerGroup().addTo(map)
    const controller = new AbortController()
    const tiles = L.tileLayer(tileUrl, { attribution: osmCredit, referrerPolicy: 'strict-origin-when-cross-origin' })
    let loadedTiles = 0
    let tileFailures = 0
    tiles.on('tileload', () => { if (loadedTiles++ === 0) setBase('streets') })
    tiles.on('tileerror', () => { tileFailures += 1 })
    tiles.on('load', () => {
      if (loadedTiles) return
      if (!tileFailures) return
      tiles.remove()
      fetch(asset('data/municipios.geojson'), { signal: controller.signal })
        .then(response => {
          if (!response.ok) throw new Error('Municipality boundaries unavailable')
          return response.json() as Promise<GeoJsonObject>
        })
        .then(municipal => {
          if (controller.signal.aborted) return
          L.geoJSON(municipal, {
            attribution: `${t('Malha municipal')} ${ibgeLink}`,
            interactive: false,
            style: feature => ({
              fillColor: regions.includes(feature?.properties?.name) ? '#c8e0e9' : '#eef2f3',
              color: '#9db9c5', weight: 1, fillOpacity: 0.8
            })
          }).addTo(map)
          setBase('municipal')
        })
        .catch(() => { if (!controller.signal.aborted) setBase('unavailable') })
    })
    tiles.addTo(map)
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(container.current!)
    return () => {
      controller.abort()
      observer.disconnect()
      pins.current = null
      camera.current = { center: map.getCenter(), zoom: map.getZoom() }
      map.remove()
    }
  }, [locations, t])

  useEffect(() => {
    const layer = pins.current
    if (!layer) return
    layer.clearLayers()
    const byLocation = groupRows(rows, 'Chave do polo')
    for (const location of locations) {
      const key = String(location['Chave do polo'])
      const orders = byLocation.get(key) ?? []
      const volume = measure('Ordens no mapa', orders)
      if (!volume) continue
      const name = String(location['Ponto da rede'])
      const type = String(location['Tipo de ponto'])
      const diameter = Math.round(Math.max(12, Math.min(25, Math.sqrt(volume) * 0.78)))
      const icon = L.divIcon({
        className: `veloa-pin ${type === 'Oficina' ? 'workshop' : 'collection'}${key === selected ? ' is-selected' : ''}`,
        html: '<span class="veloa-pin-dot" aria-hidden="true"></span>',
        iconSize: [diameter, diameter],
        iconAnchor: [diameter / 2, diameter / 2]
      })
      const marker = L.marker([Number(location.Latitude), Number(location.Longitude)], {
        icon, title: name, opacity: selected && selected !== key ? 0.46 : 1, zIndexOffset: selected === key ? 500 : 0
      }).bindTooltip(pinTooltip(name, type, volume, orders, { t, format }), { direction: 'top', offset: L.point(0, -diameter / 2) })
        .on('click', () => selection.current([{ field: 'Chave do polo', values: [key] }]))
        .addTo(layer)
      marker.getElement()?.setAttribute('aria-label', name)
    }
  }, [locations, rows, selected, t, format])

  return <div className="street-map">
    <div ref={container} className="street-map-canvas" role="region" aria-label={t('Mapa interativo da rede Veloa')} />
    <div className="street-map-legend" aria-label={t('Legenda do mapa')}>
      <span className="veloa-pin"><i aria-hidden="true" />{t('Coleta')}</span>
      <span className="veloa-pin workshop"><i aria-hidden="true" />{t('Oficina')}</span>
    </div>
    {base !== 'streets' && <p className="street-map-status" role="status">{base === 'municipal'
      ? t('Mapa de ruas indisponível. Exibindo a malha do IBGE.') : t('Base cartográfica indisponível. Os pontos continuam disponíveis.')}</p>}
  </div>
}
