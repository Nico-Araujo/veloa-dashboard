import type { Cell } from './model'

function csvField(value: Cell) {
  if (value === null) return ''
  if (typeof value === 'number') return String(value).replace('.', ',')
  // Spreadsheet applications can interpret quoted cells as formulas.
  const safe = /^[\t\r\n]|^\s*[=+@-]/u.test(value) ? "'" + value : value
  return '"' + safe.replace(/"/g, '""') + '"'
}

export function detailCsv(labels: string[], rows: Cell[][]) {
  const lines = [labels, ...rows].map(row => row.map(csvField).join(';'))
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}

export function downloadDetailCsv(title: string, labels: string[], rows: Cell[][]) {
  const slug = title.split(' · ')[0].normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const url = URL.createObjectURL(new Blob([detailCsv(labels, rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `veloa-${slug}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
