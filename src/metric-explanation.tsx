import { useId, useRef, type ReactNode } from 'react'
import cards from './cards.json'
import { useLanguage } from './i18n'
import { measure, percentFields, type Row } from './model'

type MetricName = keyof typeof cards
export const metricExplanations = {
  'Ordens registradas': {
    pt: 'Conta todas as ordens do recorte, incluindo as planejadas na agenda futura. Isso inclui ordens com entrada na fila prevista para depois da data de corte. Cada ordem conta uma vez, mesmo quando a mesma bicicleta aparece em várias ordens.',
    en: 'Counts all orders in the filtered view, including planned orders in the upcoming schedule. This includes orders with a queue entry date after the cutoff. Each order counts once, even when the same bike appears in multiple orders.'
  },
  'Bicicletas atendidas': {
    pt: 'Conta os códigos distintos de bicicleta nas ordens do recorte, incluindo ordens abertas e concluídas. Uma bicicleta com várias ordens conta uma única vez.',
    en: 'Counts unique bike IDs across orders in the filtered view, including open and completed orders. A bike with multiple orders counts only once.'
  },
  'Entregas concluídas': {
    pt: 'Conta as ordens classificadas como concluídas no recorte, somando as entregues no prazo e as entregues com atraso.',
    en: 'Counts orders classified as completed in the filtered view, including both on-time and late completions.'
  },
  'Pontualidade': {
    pt: 'Divide as entregas no prazo pelo total de entregas concluídas e mostra o resultado em porcentagem. Sem entregas concluídas, o indicador fica em branco.',
    en: 'Divides on-time completions by all completed orders and shows the result as a percentage. With no completed orders, the metric is blank.'
  },
  'Entregas no prazo': {
    pt: 'Conta as ordens com resultado No prazo. A entrega ocorreu na data de Limite de oficina ou antes dela.',
    en: 'Counts orders marked On time. They were completed on or before the workshop due date.'
  },
  'Entregas com atraso': {
    pt: 'Conta as ordens com resultado Com atraso. A entrega ocorreu depois da data de Limite de oficina.',
    en: 'Counts orders marked Late. They were completed after the workshop due date.'
  },
  'Fila vencida': {
    pt: 'Conta as ordens classificadas como Fila vencida no recorte. São ordens ainda abertas na data de corte, com limite de oficina anterior ao corte. Ordens fora de serviço ficam fora da fila.',
    en: 'Counts orders classified as overdue in the filtered view. They were still open at the cutoff and had a workshop due date before it. Out-of-service orders are excluded.'
  },
  'Agenda futura': {
    pt: 'Conta as ordens classificadas como Agenda futura. São ordens abertas com limite de oficina posterior à data de corte.',
    en: 'Counts orders classified as upcoming. These open orders have a workshop due date after the cutoff.'
  },
  'Ciclo médio': {
    pt: 'Calcula a média dos Dias no fluxo disponíveis no recorte. Esse campo registra os dias corridos entre a entrada na fila e a entrega. Ordens sem ciclo registrado ficam fora da média.',
    en: 'Averages the recorded cycle lengths in the filtered view. Cycle length is the number of calendar days from queue entry to completion. Orders without a recorded cycle are excluded.'
  },
  'Horas de bancada': {
    pt: 'Soma as Horas aplicadas disponíveis no recorte. A média exibida no cartão divide o total de horas pelas entregas concluídas e converte o resultado para minutos por ordem.',
    en: 'Sums the recorded labor hours in the filtered view. The average shown on the card divides total hours by completed orders and converts the result to minutes per order.'
  },
  'Custo de manutenção': {
    pt: 'Soma a Despesa da oficina disponível no recorte, em reais. A média exibida no cartão divide esse total pelas entregas concluídas.',
    en: 'Sums the recorded workshop costs in the filtered view, in Brazilian reais. The average shown on the card divides the total by completed orders.'
  },
  'Remarcações': {
    pt: 'Conta as ordens cujo campo Dias remarcados é maior que zero. O indicador conta ordens, independentemente da quantidade de dias de adiamento.',
    en: 'Counts orders with more than zero postponement days. This is a count of orders, regardless of how many days each was postponed.'
  },
  'Taxa de remarcação': {
    pt: 'Divide o número de ordens remarcadas pelo total de ordens do recorte e mostra o resultado em porcentagem. Sem ordens no recorte, a taxa fica em branco.',
    en: 'Divides rescheduled orders by all orders in the filtered view and shows the result as a percentage. With no orders in the view, the rate is blank.'
  },
  'Adiamento médio': {
    pt: 'Calcula a média de Dias remarcados entre as ordens com adiamento maior que zero. Sem remarcações no recorte, a média fica em branco.',
    en: 'Averages postponement days across orders postponed by more than zero days. With no rescheduled orders in the view, the average is blank.'
  },
  'Bicicletas em oficina': {
    pt: 'Conta os códigos distintos de bicicleta entre as ordens na etapa Em oficina. Se uma bicicleta tiver várias ordens nessa etapa, ela conta uma vez.',
    en: 'Counts unique bike IDs among orders with the In workshop status. A bike with multiple orders in this status counts only once.'
  },
  'Pendente de triagem': {
    pt: 'Conta as ordens cuja etapa na base é Aguardando. A unidade do indicador é a ordem de oficina.',
    en: 'Counts orders with the Pending status in the data. Each work order counts once.'
  },
  'Fora de serviço': {
    pt: 'Conta as ordens classificadas como Fora de serviço no recorte, incluindo os casos de bicicleta desativada ou não localizada.',
    en: 'Counts orders classified as Out of service in the filtered view, including decommissioned or unlocated bikes.'
  }
} satisfies Record<MetricName, { pt: string; en: string }>

const ratios: Partial<Record<MetricName, [string, string]>> = {
  Pontualidade: ['Entregas no prazo', 'Entregas concluídas'],
  'Taxa de remarcação': ['Remarcações', 'Ordens registradas']
}

export function CalculationDialog({ context, children }: { context: string; children: ReactNode }) {
  const { t } = useLanguage()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const label = t('Como é calculado?')

  return <>
    <button className="row-link" type="button" aria-haspopup="dialog" aria-label={`${label} ${context}`}
      onClick={() => dialog.current?.showModal()}>{label}</button>
    <dialog ref={dialog} className="metric-explanation" aria-labelledby={title}>
      <h2 id={title}>{label} · {context}</h2>
      {children}
      <div className="metric-explanation-actions">
        <a href="https://github.com/Nico-Araujo/veloa-dashboard/blob/main/src/model.ts">{t('Ver regra no código')}</a>
        <form method="dialog"><button className="secondary" type="submit" autoFocus>{t('Fechar')}</button></form>
      </div>
    </dialog>
  </>
}

export function MetricRule({ name, value, rows }: { name: MetricName; value: number | null; rows: Row[] }) {
  const { t, format, language } = useLanguage()
  const fields = ratios[name]
  return <>
    <p><strong>{t('Neste recorte')} · {format(name, value, true)}</strong></p>
    <p>{metricExplanations[name][language]}</p>
    {fields && <p className="metric-breakdown">
      {format(fields[0], measure(fields[0], rows))} {t(fields[0]).toLocaleLowerCase()} ÷{' '}
      {format(fields[1], measure(fields[1], rows))} {t(fields[1]).toLocaleLowerCase()}
    </p>}
  </>
}

export function MetricExplanation({ name, value, rows }: { name: MetricName; value: number | null; rows: Row[] }) {
  const { t } = useLanguage()
  const period = name === 'Fila vencida'
    ? t('usa o saldo de ordens vencidas no fechamento de cada mês ou na data de corte, se o mês estiver em andamento. Ela conta as ordens que já tinham entrado na fila, cujo limite já havia passado e que ainda estavam sem entrega naquele dia. Ordens fora de serviço ficam fora desse saldo.')
    : percentFields.has(name)
      ? t('refaz a taxa para cada mês de referência e mostra a diferença em pontos percentuais.')
      : t('refaz o cálculo para cada mês de referência e compara com o mês anterior, mantendo os filtros fora do calendário.')

  return <CalculationDialog context={t(name)}>
    <MetricRule name={name} value={value} rows={rows} />
    <p>{t('O recorte usa os filtros ativos. O período se refere à data de Limite de oficina.')}</p>
    {!cards[name].snapshot && <p><strong>{t('A comparação mensal')}</strong> {period}</p>}
  </CalculationDialog>
}
