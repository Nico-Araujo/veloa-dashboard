import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardChange, comparisonDate, filterRows, joinData, measure, overdueBalance, type Dataset, type Page } from './model'
import report from './report.json'
import cards from './cards.json'
import { detailCsv } from './csv'
import { comparisonCalendar, comparisonRows } from './comparison'
import { monthField, monthOfYearField, yearField } from "./model"
import { readShare, shareHash, type ComparisonSelection } from './share'
import { cutoff, partialMonthCutoff, simulateThroughCutoff } from './scenario'
import { translate } from './i18n'
import { metricExplanations } from './metric-explanation'

const data: Dataset = JSON.parse(readFileSync(new URL('../public/data/frota.json', import.meta.url), 'utf8'))
const orders = joinData(data)

test('reproduz totais dos CSVs e as divisões do TMDL', () => {
  assert.equal(measure('Ordens registradas', orders), 9638)
  assert.equal(measure('Bicicletas atendidas', orders), 1140)
  assert.equal(measure('Entregas concluídas', orders), 7915)
  assert.equal(measure('Entregas no prazo', orders), 6312)
  assert.equal(measure('Entregas com atraso', orders), 1603)
  assert.equal(measure('Pontualidade', orders), 6312 / 7915)
  assert.equal(measure('Fila vencida', orders), 470)
  assert.equal(measure('Remarcações', orders), 1150)
  assert.equal(measure('Taxa de remarcação', orders), 1150 / 9638)
  assert.equal(measure('Custo de manutenção', orders)?.toFixed(2), '385952.79')
  assert.equal(measure('Pontos de coleta ativos', orders), 8)
  assert.equal(measure('Oficinas ativas', orders), 4)
})

test('aplica filtros de dimensões pelo relacionamento e preserva brancos', () => {
  const subset = filterRows(orders, [
    { field: 'Mês da agenda', values: ['nov/26'] },
    { field: 'Município', values: ['Osasco'] }
  ])
  assert.equal(measure('Ordens registradas', subset), 104)
  assert.equal(measure('Pontualidade', subset), 71 / 82)
  assert.equal(measure('Fila vencida', subset), 21)
  assert.equal(measure('Custo de manutenção', subset)?.toFixed(2), '4316.31')
  assert.equal(measure('Pontualidade', []), null)
  assert.equal(measure('Custo de manutenção', []), null)
  assert.equal(measure('Ordens registradas', []), 0)
  assert.equal(measure('Ordens no mapa', []), null)
})

test('usa saldo histórico da fila e respeita a janela de comparação', () => {
  const historical = filterRows(data.calendar, [{ field: monthField, values: ['nov/26'] }])
  assert.equal(comparisonDate(data.calendar), cutoff)
  const future = filterRows(data.calendar, [{ field: 'Ano da agenda', values: ['2027'] }])
  assert.equal(comparisonDate(future), cutoff)
  assert.equal(comparisonDate(future, true), '2027-02-28')
  const oct = overdueBalance(orders, '2026-10-31')
  const nov = overdueBalance(orders, '2026-11-30')
  assert.notEqual(oct, null)
  assert.notEqual(nov, null)
  assert.equal(cardChange('Fila vencida', historical, orders)?.difference, nov! - oct!)
  assert.equal(cardChange('Pontualidade', future, orders), null)
})

test('todos os indicadores dos gráficos e das tabelas têm implementação', () => {
  for (const page of report) {
    for (const visual of page.visuals) {
      for (const projections of Object.values(visual.roles)) {
        for (const projection of projections ?? []) {
          if (projection.measure && visual.kind !== 'card') measure(projection.field, orders)
        }
      }
    }
  }
})

test('as 17 tabelas de detalhe preservam o total de cada cartão', () => {
  const detail = report.find(page => page.slug === 'detalhes')!
  for (const name of Object.keys(cards)) {
    const visual = detail.visuals.find(visual => visual.kind === 'tableEx' && visual.title.startsWith(name + ' ·'))
    assert.ok(visual, name)
    for (const rows of [orders, filterRows(orders, [{ field: 'Município', values: ['Osasco'] }])]) {
      assert.equal(measure(name, filterRows(rows, visual.filters)), measure(name, rows), name)
    }
  }
})

test('links compartilham filtros múltiplos com acentos e a seleção da matriz', () => {
  const page = report.find(page => page.slug === 'visao-geral')!
  const matrix = page.visuals.find(visual => visual.kind === 'pivotTable')!
  const selection = { source: matrix.id, rules: [{ field: 'Município', values: ['São Paulo'] }] }
  const hash = shareHash(page.slug, [
    { field: 'Município', values: ['Osasco', 'São Paulo'] },
    { field: 'Mês da agenda', values: ['nov/26'] }
  ], selection)
  const restored = readShare(hash.split('?')[1], ['Município', 'Mês da agenda'], page)
  assert.deepEqual(restored?.filters, { 'Município': ['Osasco', 'São Paulo'], 'Mês da agenda': ['nov/26'] })
  assert.deepEqual(restored?.selection, selection)
  assert.equal(readShare('', ['Município'], page), null)
})

test('CSV preserva cabeçalhos, valores, acentos e campos especiais', () => {
  const csv = detailCsv(
    ['Bairro', 'Valor', 'Data', 'Nota'],
    [['São Paulo; Centro', 12.5, '2026-11-14', 'Oficina "A"\nB'], ['=2+2', -3, null, null]]
  )
  assert.equal(csv, '\uFEFF"Bairro";"Valor";"Data";"Nota"\r\n"São Paulo; Centro";12,5;"2026-11-14";"Oficina ""A""\nB"\r\n"\'=2+2";-3;;\r\n')
})

test('a comparação troca só a dimensão comparada e mantém os demais filtros', () => {
  const rules = [
    { field: 'Ano da agenda', values: ['2025'] },
    { field: 'Mês da agenda', values: ['out/25'] },
    { field: 'Município', values: ['Osasco'] }
  ]
  const scopedCalendar = comparisonCalendar(data.calendar, rules)
  assert.ok(scopedCalendar.length > 0 && scopedCalendar.every(row => row[yearField] === 2025))
  assert.equal(comparisonRows(orders, rules, { year: '2026', month: 'nov' }).length, 0)
  const november = comparisonRows(orders, rules.filter(rule => rule.field !== yearField), { year: '2026', month: 'nov' })
  assert.equal(november.length, 104)
  assert.equal(measure('Pontualidade', november), 71 / 82)
  const otherCity = comparisonRows(orders, [...rules, { field: 'Bairro de operação', values: ['Vila Yara'] }], 'São Paulo')
  assert.ok(otherCity.length > 0)
  assert.ok(otherCity.every(row => row['Município'] === 'São Paulo' && row['Mês da agenda'] === 'out/25'))
})

test('mês sem ano combina com ano e mantém links gerados antes da mudança', () => {
  const january = filterRows(data.calendar, [
    { field: yearField, values: ['2027'] },
    { field: monthOfYearField, values: ['jan'] }
  ])
  assert.equal(january.length, 31)
  assert.ok(january.every(row => row[monthField] === 'jan/27'))
  const overview = report.find(page => page.slug === 'visao-geral')!
  const old = new URLSearchParams({ recorte: '1', [`f.${monthField}`]: 'nov/26' })
  const shared = readShare(old.toString(), [monthField, monthOfYearField, yearField], overview)
  assert.deepEqual(shared?.filters, { [monthOfYearField]: ['nov'], [yearField]: ['2026'] })
})

test('links da Visão geral restauram os dois lados em ambos os modos', () => {
  const overview = report.find(page => page.slug === 'visao-geral')!
  const choices: ComparisonSelection[] = [
    { mode: 'period', periods: [{ year: '2027', month: 'jan' }, { year: '2026', month: 'dez' }] },
    { mode: 'city', cities: ['São Paulo', 'Santo André'] }
  ]
  for (const choice of choices) {
    const hash = shareHash(overview.slug, [], null, choice)
    assert.deepEqual(readShare(hash.split('?')[1], [], overview)?.comparison, choice)
  }
})

test('a simulação estende o calendário de entregas e preserva a regra de pontualidade', () => {
  const scenario = joinData(simulateThroughCutoff(data))
  assert.equal(scenario.length, orders.length)
  for (const [month, noPrazo, concluded] of [['jan/27', 237, 276], ['fev/27', 118, 139]] as const) {
    const rule = [{ field: monthField, values: [month] }]
    assert.equal(measure('Entregas concluídas', filterRows(orders, rule)), 0)
    const rows = filterRows(scenario, rule)
    const delivered = rows.filter(row => row['Dia de entrega'])
    assert.equal(delivered.length, concluded)
    assert.ok(delivered.every(row => String(row['Dia de entrega']) <= cutoff
      && String(row['Dia de entrega']) >= String(row['Entrada na fila'])
      && typeof row['Horas aplicadas'] === 'number' && typeof row['Despesa da oficina'] === 'number'))
    assert.equal(delivered.filter(row => String(row['Dia de entrega']) <= String(row['Limite de oficina'])).length, noPrazo)
    assert.equal(measure('Pontualidade', rows), noPrazo / concluded)
  }
  assert.equal(measure('Agenda futura', scenario), 150)
  assert.equal(cardChange('Fila vencida', data.calendar, scenario)?.difference,
    overdueBalance(scenario, cutoff)! - overdueBalance(scenario, '2027-01-31')!)
})

test('traduz os títulos públicos sem alterar termos e chaves de origem', () => {
  for (const page of report) {
    assert.notEqual(translate(page.title, 'en'), page.title)
    for (const visual of page.visuals.filter(item => item.title)) {
      assert.notEqual(translate(visual.title, 'en'), visual.title)
    }
  }
  assert.equal(translate('Fila vencida', 'pt'), 'Fila vencida')
  assert.equal(translate('São Paulo', 'en'), 'São Paulo')
  assert.equal(translate('fev/27', 'en'), 'Feb/27')
})

test('todos os cartões usados nas páginas têm uma explicação nos dois idiomas', () => {
  for (const page of report as Page[]) {
    for (const visual of page.visuals.filter(visual => visual.kind === 'card')) {
      const name = visual.roles.content?.[0]?.field
      if (!name?.startsWith('Cartão HTML • ')) continue
      const metric = name.replace('Cartão HTML • ', '') as keyof typeof cards
      assert.ok(metricExplanations[metric]?.pt && metricExplanations[metric]?.en, metric)
    }
  }
  assert.equal(Object.keys(metricExplanations).length, Object.keys(cards).length)
})

test('só o mês do corte recebe o aviso de mês parcial', () => {
  assert.equal(partialMonthCutoff(2027, 2), cutoff)
  assert.equal(partialMonthCutoff(2027, 1), null)
  assert.equal(partialMonthCutoff(2026, 2), null)
  const scenario = joinData(simulateThroughCutoff(data))
  assert.equal(cardChange('Entregas concluídas', data.calendar, scenario)?.partialThrough, cutoff)
  const january = filterRows(data.calendar, [{ field: monthField, values: ['jan/27'] }])
  assert.equal(cardChange('Entregas concluídas', january, scenario)?.partialThrough, null)
})
