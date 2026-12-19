"""Extract the public, explicitly selected Veloa data and report metadata."""
import argparse
import csv
import io
import json
import re
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
FILES = {
    'orders': ('01 - Ordens da frota.csv', 'Ordem de oficina|Código da bicicleta|Chave do polo|Chave de revisão|Entrada na fila|Reserva inicial|Limite de oficina|Dia de entrega|Etapa da ordem|Recorte da agenda|Urgência da revisão|Equipe de bancada|Dias remarcados|Motivo da remarcação|Horas aplicadas|Despesa da oficina|Dias no fluxo|Resultado do prazo|Dias de vencimento'),
    'locations': ('02 - Locais da frota.csv', 'Chave do polo|Bairro de operação|Município|Ponto da rede|Tipo de ponto|Latitude|Longitude|Ordem no mapa'),
    'services': ('03 - Modalidades de servico.csv', 'Chave de revisão|Tipo de manutenção|Conjunto da bicicleta'),
    'calendar': ('04 - Janelas de servico.csv', 'Dia de agenda|Mês da agenda|Ano da agenda|Ordem mensal'),
}
INTEGER = {'Dias remarcados', 'Dias no fluxo', 'Dias de vencimento', 'Ordem no mapa', 'Ordem mensal', 'Ano da agenda'}
DECIMAL = {'Horas aplicadas', 'Despesa da oficina', 'Latitude', 'Longitude'}
PAGE_IDS = ('inicio', 'visao-geral', 'ordens-concluidas', 'fluxo', 'remarcacoes', 'bairros', 'mapa', 'detalhes')
VISUAL_TYPES = {'lineChart', 'barChart', 'clusteredBarChart', 'lineStackedColumnComboChart', 'pivotTable', 'tableEx', 'azureMap', 'slicer'}


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


def convert(field, value):
    if value == '':
        return None
    if field in INTEGER:
        return int(value)
    if field in DECIMAL:
        return float(value.replace(',', '.'))
    return value


def import_data(package):
    result = {}
    for table, (filename, fields) in FILES.items():
        columns = fields.split('|')
        with io.TextIOWrapper(package.open('Dados simulados/' + filename), encoding='utf-8-sig', newline='') as raw:
            reader = csv.DictReader(raw, delimiter=';')
            if set(reader.fieldnames or []) != set(columns):
                raise ValueError(f'Colunas inesperadas em {filename}. Revise a base antes de publicar.')
            result[table] = [{field: convert(field, row[field]) for field in columns} for row in reader]
    for table, field, foreign in [('locations', 'Chave do polo', 'Chave do polo'), ('services', 'Chave de revisão', 'Chave de revisão'), ('calendar', 'Dia de agenda', 'Limite de oficina')]:
        keys = {row[field] for row in result[table]}
        if None in keys or len(keys) != len(result[table]) or any(row[foreign] not in keys for row in result['orders']):
            raise ValueError(f'Relacionamento inválido para {table}')
    write_json(ROOT / 'public/data/frota.json', result)


def literal(value):
    return value[1:-1].replace("''", "'") if value.startswith("'") else value


def filters(container):
    result = []
    for filter_ in container.get('filterConfig', {}).get('filters', []):
        for clause in (filter_.get('filter') or {}).get('Where', []):
            expression = clause['Condition']
            if 'In' not in expression:
                raise ValueError('Operador de filtro ainda não implementado')
            result.append({
                'field': filter_['field']['Column']['Property'],
                'values': [literal(row[0]['Literal']['Value']) for row in expression['In']['Values']],
            })
    return result


def visual_config(raw):
    visual = raw['visual']
    kind = visual['visualType']
    if kind.startswith('htmlContent'):
        kind = 'card'
    elif kind not in VISUAL_TYPES:
        return None
    objects = visual.get('visualContainerObjects', {})
    title = objects.get('title', [{}])[0].get('properties', {}).get('text', {}).get('expr', {}).get('Literal', {}).get('Value', '')
    query = visual.get('query', {})
    roles = {}
    for name, role in query.get('queryState', {}).items():
        roles[name] = [
            {'field': item['queryRef'].split('.', 1)[-1], 'label': item.get('displayName') or item['queryRef'].split('.', 1)[-1], 'measure': 'Measure' in item['field']}
            for item in role.get('projections', [])
        ]
    sort = []
    for item in query.get('sortDefinition', {}).get('sort', []):
        field = next(iter(item['field'].values())).get('Property')
        if field:
            sort.append({'field': field, 'descending': item['direction'] == 'Descending'})
    position = raw['position']
    return {'id': raw['name'], 'kind': kind, 'title': literal(title), 'roles': roles, 'filters': filters(raw), 'sort': sort,
            'box': [round(position[key]) for key in ('x', 'y', 'width', 'height')]}


def import_report(package):
    with ZipFile(io.BytesIO(package.read('Veloa v5.pbix'))) as pbix:
        prefix = 'Report/definition/pages/'
        order = json.loads(pbix.read(prefix + 'pages.json'))['pageOrder']
        pages = []
        for slug, page_id in zip(PAGE_IDS, order, strict=True):
            path = prefix + page_id + '/'
            page = json.loads(pbix.read(path + 'page.json'))
            visuals = [json.loads(pbix.read(n)) for n in pbix.namelist() if n.startswith(path) and n.endswith('/visual.json')]
            texts = []
            for item in visuals:
                if item['visual']['visualType'] != 'textbox' or item['position']['x'] < 200:
                    continue
                for obj in item['visual'].get('objects', {}).get('general', []):
                    for paragraph in obj.get('properties', {}).get('paragraphs', []):
                        texts.append(''.join(run['value'] for run in paragraph.get('textRuns', [])).strip())
            configs = [config for item in visuals if (config := visual_config(item))]
            pages.append({'slug': slug, 'title': page['displayName'], 'texts': texts, 'filters': filters(page),
                          'interactions': page.get('visualInteractions', []), 'visuals': sorted(configs, key=lambda item: (item['box'][1], item['box'][0]))})
        write_json(ROOT / 'src/report.json', pages)
        resources = 'Report/StaticResources/RegisteredResources/'
        image = 'bicicleta-eletrica-azul.png'
        (ROOT / 'public/assets' / image).write_bytes(pbix.read(resources + image))
        theme = json.loads(pbix.read(resources + 'Veloa.json'))
        write_json(ROOT / 'src/theme.json', {'dataColors': theme['dataColors']})


def import_measures(package):
    name = next(name for name in package.namelist() if name.endswith('/tables/Ordens da frota.tmdl'))
    source = package.read(name).decode('utf-8-sig')
    cards = {}
    for match in re.finditer(r"(?ms)^\tmeasure 'Cartão HTML • (.*?)' =\n(.*?)(?=^\t(?:measure|column) |\Z)", source):
        metric, body = match.groups()
        direction = re.search(r'Diferenca \* (-?\d+) > 0', body)
        icon = re.search(r"color:#10396B;'>([^<]+)</span>", body)
        cards[metric] = {'direction': int(direction[1]) if direction else 0, 'icon': icon[1] if icon else '▦',
                         'snapshot': 'VAR Comparacao = "Posição' in body}
    write_json(ROOT / 'src/cards.json', cards)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('package', type=Path)
    args = parser.parse_args()
    with ZipFile(args.package) as archive:
        import_data(archive)
        import_report(archive)
        import_measures(archive)
