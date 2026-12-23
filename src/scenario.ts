import type { Dataset, Row } from './model'

export const cutoff = '2027-02-15'
export function partialMonthCutoff(year: number, month: number) {
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
  return cutoff.slice(0, 7) === end.slice(0, 7) && cutoff < end ? cutoff : null
}

const dayMilliseconds = 86_400_000

const shiftDay = (day: string, offset: number) =>
  new Date(Date.parse(day) + offset * dayMilliseconds).toISOString().slice(0, 10)
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / dayMilliseconds

// Extend the fictional scenario from the original export without changing its CSV.
export function simulateThroughCutoff(data: Dataset): Dataset {
  const samples = new Map<Row[string], Row[]>()
  for (const row of data.orders) {
    if (row['Recorte da agenda'] !== 'Concluídas' || row['Horas aplicadas'] == null || row['Despesa da oficina'] == null) continue
    const key = row['Chave de revisão']
    const group = samples.get(key) ?? []
    group.push(row)
    samples.set(key, group)
  }
  const orders = data.orders.map(row => {
    const status = row['Recorte da agenda']
    if (status === 'Concluídas' || status === 'Fora de serviço') return row
    const due = String(row['Limite de oficina'])
    if (due > cutoff) return row
    const id = Number(String(row['Ordem de oficina']).split('-').at(-1))
    const started = String(row['Entrada na fila'])
    const delivery = shiftDay(due, id % 7 === 0 ? 1 + id % 3 : -(id % 5))
    const example = samples.get(row['Chave de revisão'])
    if (status === 'Agenda futura' && example?.length && id % 11 < 9 && delivery >= started && delivery <= cutoff) {
      const sample = example[id % example.length]
      return {
        ...row,
        'Dia de entrega': delivery,
        'Etapa da ordem': 'Concluída',
        'Recorte da agenda': 'Concluídas',
        'Resultado do prazo': delivery <= due ? 'No prazo' : 'Com atraso',
        'Dias no fluxo': daysBetween(started, delivery),
        'Dias de vencimento': 0,
        'Horas aplicadas': sample['Horas aplicadas'],
        'Despesa da oficina': sample['Despesa da oficina']
      }
    }
    return {
      ...row,
      'Recorte da agenda': due === cutoff ? 'Vence no corte' : 'Fila vencida',
      'Etapa da ordem': status === 'Agenda futura' ? (id % 2 === 0 ? 'Aguardando' : 'Em oficina') : row['Etapa da ordem'],
      'Dias de vencimento': daysBetween(due, cutoff)
    }
  })
  return { ...data, orders }
}
