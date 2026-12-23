# Veloa | Análise de manutenção de frota

Desenvolvi o Veloa para o meu portfólio. É um dashboard web interativo para analisar entregas, atrasos e remarcações de uma frota fictícia de bicicletas elétricas. O painel permite comparar períodos e municípios, investigar as ordens por trás de cada indicador, compartilhar recortes e exportar resultados em CSV.

[Dashboard ao vivo](https://nico-araujo.github.io/veloa-dashboard/) · [Investigar a fila vencida em Osasco](https://nico-araujo.github.io/veloa-dashboard/#visao-geral?recorte=1&f.Munic%C3%ADpio=Osasco&f.M%C3%AAs+da+agenda=nov%2F26)

<img src="docs/veloa-fluxo.svg" alt="Fluxo do Veloa. Ordens simuladas alimentam os indicadores em TypeScript, o mapa, as comparações e os detalhes exportáveis em CSV." width="960">

A base de demonstração tem 9.638 ordens, 12 pontos simulados, 8 modalidades e 789 dias de calendário. O recorte da agenda usa **Limite de oficina**. A data de corte do cenário é **15 de fevereiro de 2027**.

O painel tem sete páginas no menu e uma página de detalhes acessível pelos cartões. A aba **Filtros**, ao lado de **Páginas**, aceita seleção múltipla e acompanha a navegação. O painel abre com **2027** selecionado. **Mês-limite** lista janeiro a dezembro e funciona em conjunto com **Ano**. A base simulada de 2027 tem ordens com limite até o fim de fevereiro, e o corte de 15 de fevereiro deixa o mês parcialmente observado. O painel sinaliza o mês parcial na variação mensal e na comparação lado a lado. Ordens registradas inclui a agenda planejada, inclusive ordens com entrada prevista depois do corte. Em **Visão geral**, a matriz permite abrir os bairros de cada município. **Comparar recortes** mostra ordens, pontualidade e remarcação lado a lado para dois meses ou dois municípios. O botão **Como é calculado?** em cada lado mostra a fórmula e as contagens usadas nas duas taxas daquele recorte. Na comparação por período, cada lado tem seletores separados de ano e mês. O filtro de ano da página limita os anos disponíveis, e o mês escolhido substitui o filtro de mês para aquele lado. Na comparação por município, os seletores substituem os filtros de município e bairro. Em **Mapa da rede**, a seleção de um ponto filtra a tabela e o gráfico lateral. Os detalhes têm busca, ordenação, paginação e um total calculado para todo o recorte. Na capa, **Investigar a fila vencida** abre a Visão geral com Osasco e novembro de 2026 selecionados. Todos os cartões têm **Como é calculado?**, com a regra do indicador, o valor no recorte e a explicação da comparação mensal quando aplicável. **Copiar link do recorte** inclui a página, os filtros aplicados e, quando houver, a seleção no gráfico, na matriz ou no mapa. Na Visão geral, o link guarda o modo e os dois lados da comparação. Nos detalhes, ele inclui o indicador exibido. **Baixar CSV** exporta todas as linhas que correspondem aos filtros e à busca, na ordem da tabela. O arquivo usa UTF-8, separador ponto e vírgula, vírgula decimal e datas ISO. As taxas são exportadas como frações numéricas e o total do painel fica fora do arquivo.

Use **PT / EN** no painel lateral para escolher português ou inglês. A escolha é salva neste navegador e acompanha a navegação. As chaves dos filtros e os dados dos arquivos CSV mantêm o formato original, por isso os links de recortes funcionam nos dois idiomas.

## Cenário simulado de 2027

Os CSVs originais têm corte em 30 de novembro de 2026. Por isso, as 338 ordens de janeiro e as 319 de fevereiro de 2027 estavam programadas, sem entregas concluídas. O código em [`src/scenario.ts`](src/scenario.ts) estende a demonstração até 15 de fevereiro de 2027, mantendo os CSVs originais como entrada. A simulação preenche a data de entrega, a situação, o ciclo e amostras de horas e custos da mesma modalidade. Também recalcula os vencimentos das ordens que seguem abertas. As ordens com limite após o corte continuam na agenda futura. A pontualidade continua sendo entregas no prazo divididas por entregas concluídas.

## Executar no Linux

Use Node.js 22.12 ou superior, com npm. Execute na raiz deste projeto.

```sh
npm ci
npm run dev
```

Abra o endereço que o Vite imprimir. Os comandos abaixo verificam e servem a versão de produção.

```sh
npm test
npm run build
npm run preview
```

O resultado do build fica em `dist/`. A aplicação carrega os dados por HTTP, inclusive durante o desenvolvimento local.

## Arquitetura

O projeto começou como um protótipo de portfólio em Power BI. Na versão web, reimplementei as medidas DAX em TypeScript e adicionei a investigação da fila vencida, o compartilhamento de recortes e a exportação em CSV.

| Camada | Implementação |
|---|---|
| Interface | React e TypeScript. CSS responsivo adapta a barra lateral, os cartões e os gráficos a telas menores. |
| Referência visual | `src/report.json` contém posições, campos, títulos, ordenações, filtros explícitos e regras de interação selecionados dos JSONs do **PBIX**. A capa reutiliza a ilustração do pacote. |
| Modelo | `src/model.ts` relaciona os CSVs normalizados de ordens, locais, modalidades e calendário. Os cálculos são funções TypeScript baseadas no **TMDL**, com tratamento explícito de brancos e divisões por zero. |
| Indicadores | Os 25 cálculos numéricos, a data de comparação e o saldo histórico são implementados em TypeScript. As 18 medidas de apresentação HTML correspondem aos 17 cartões e ao resumo de filtros na interface. As três colunas calculadas por `RELATED` são resolvidas nos relacionamentos. |
| Interações | O estado React controla filtros, painel lateral, seleção nos visuais e detalhes. A seleção nos gráficos preserva o valor dos cartões, de acordo com as interações explícitas do PBIX. URLs com fragmentos abrem páginas e detalhes no GitHub Pages. A sessão mantém os filtros durante a navegação. |
| Gráficos e mapa | Apache ECharts nos gráficos e Leaflet no mapa interativo. O mapa de ruas usa OpenStreetMap. Os marcadores usam as coordenadas simuladas e o volume de ordens. |
| Entrega | Vite cria HTML, CSS, JavaScript e arquivos de dados estáticos. O painel carrega os dados simulados do próprio site. A base de ruas é gratuita, usa uma fonte externa e dispensa credenciais de API. |

### Exemplo de tradução DAX

- **Pontualidade** divide entregas no prazo por entregas concluídas, recalculando o denominador dentro do recorte. Um denominador zero produz um valor em branco.
- **Taxa de remarcação** divide ordens com dias remarcados acima de zero por todas as ordens no recorte.
- **Fila vencida** conta ordens na categoria de agenda correspondente. A comparação mensal do cartão usa o **saldo vencido no fechamento**. Esse cálculo remove o recorte do calendário para reconstruir o saldo histórico e mantém os demais filtros.
- **Custo de manutenção** e **Horas de bancada** somam os campos simulados da base. O cartão divide cada total pelas entregas concluídas para apresentar a média por ordem concluída.

## Dados e reprodução

A aplicação usa a versão normalizada dos quatro CSVs identificados como simulados. O projeto contém apenas as colunas de demonstração previstas no importador e os recursos selecionados do relatório. O pacote ZIP, o PBIX completo, o projeto PBIP e o cache do modelo não fazem parte do build. A geografia dos municípios é real e a localização operacional da Veloa é ilustrativa.

O importador está incluído para reproduzir os dados e o inventário publicado. Use Python 3 e mantenha o pacote original fora do repositório.

```sh
python3 scripts/import_package.py "/caminho/Veloa v5 - Pacote completo.zip"
npm test
npm run build
```

Ele valida as colunas e as chaves dos relacionamentos, converte vírgulas decimais e preserva campos vazios como valores nulos. Revise qualquer nova base antes de versionar os arquivos gerados. As regras DAX são mantidas em TypeScript e mudanças nas fórmulas do TMDL exigem a atualização correspondente no código e nos testes.

O Leaflet carrega apenas as imagens do mapa de ruas necessárias à navegação a partir do serviço público do OpenStreetMap. Ruas e bairros ficam visíveis conforme o nível de zoom. O mapa mostra a atribuição ao [OpenStreetMap](https://www.openstreetmap.org/copyright) e segue a [política de uso do serviço de tiles](https://operations.osmfoundation.org/policies/tiles/). Para trocar a origem no build, use `VITE_OSM_TILE_URL` com um serviço compatível e a mesma atribuição, ou ajuste a atribuição em `src/map.tsx`.

Se a base de ruas estiver indisponível, o painel mantém os marcadores e usa a malha municipal local. A malha foi obtida da [API de malhas do IBGE](https://servicodados.ibge.gov.br/api/docs/malhas?versao=3), com qualidade máxima e formato GeoJSON. Os municípios atendidos são São Paulo (3550308), Osasco (3534401), Guarulhos (3518800) e Santo André (3547809). A malha inclui mais 12 municípios do entorno para dar contexto ao mapa. Os nomes e as posições dos rótulos das quatro áreas atendidas foram definidos na composição local. A fonte cartográfica é o IBGE.

## Publicar no GitHub Pages

1. Crie um **repositório público** no GitHub e coloque o conteúdo desta pasta na raiz dele, incluindo `.github/workflows/pages.yml` e `package-lock.json`.
2. Em **Settings → Pages → Build and deployment**, escolha **GitHub Actions** como origem.
3. Envie as alterações ao branch `main` ou execute manualmente **Publicar Veloa no GitHub Pages** na aba **Actions**. O fluxo instala as dependências, executa os testes, gera `dist/` e publica o artefato.
4. Use o endereço exibido no ambiente `github-pages`. O padrão de um site de projeto é `https://<usuario>.github.io/<repositorio>/`. O Vite gera caminhos relativos e a navegação por fragmentos funciona nesse subdiretório.

[Documentação do GitHub Pages](https://docs.github.com/en/pages/quickstart) · [Publicação estática com Vite](https://vite.dev/guide/static-deploy.html#github-pages)

## Validação e comparações pendentes

- Os testes conferem totais obtidos independentemente dos CSVs, recortes por mês e cidade, valores em branco, saldo histórico e os totais das 17 tabelas de detalhe.
- O build foi exercitado no Chromium em desktop e em largura de 390 px, servido também em um subdiretório equivalente ao de um site de projeto do GitHub Pages. Foram conferidos navegação, filtros, busca e paginação de detalhes e seleção no mapa. A [versão pública](https://nico-araujo.github.io/veloa-dashboard/) é publicada pelo workflow do GitHub Pages.
- Ainda falta comparar valores e aparência com o relatório **em execução** no Power BI, incluindo medidas em combinações de filtros, estados dos marcadores, ordenação e formatação. Os materiais fornecidos incluem o layout configurado, mas não capturas ou gravações da execução.
- Os componentes React reproduzem a função dos cartões HTML. Os gráficos e a matriz usam layout web responsivo. O mapa usa tiles do OpenStreetMap com Leaflet e tem uma base municipal do IBGE para contingência.
- As interações explícitas `NoFilter` e `DataFilter` orientaram a implementação. O destaque parcial padrão do Power BI entre gráficos foi adaptado para recorte no gráfico de destino. A equivalência de cada estado de seleção e retorno continua pendente de comparação com o original.
