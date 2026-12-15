# Dashboard de Lançamentos

Site simples (só HTML, CSS e JavaScript) para investigar **curvas de lançamento** na base de mercado
farmacêutico: quais produtos foram lançados, como cada um evoluiu mês a mês desde o lançamento
(RCD, unidades, market share e preço médio) e como os lançamentos se comparam entre si e com o mercado.

Páginas: **Filtros**, **Categorização**, **Gráfico e Tabela**, **Portfólio**, **Lançamentos Mercado** e
**Lançamentos Mapa**. As duas últimas são o foco do dashboard; as demais dão o contexto do mercado
filtrado e a manutenção da taxonomia. Dentro da Lançamentos Mercado, o **Radar de lançamentos** prevê
a faixa de faturamento do Ano 1 de cada lançamento (veja a seção abaixo).

## Privacidade

**Nenhum dado fica neste repositório nem é enviado para servidor algum.**
Quem usa o site escolhe um arquivo CSV do próprio computador e todo o
processamento acontece dentro do navegador. Ao fechar a página, os dados
somem da memória.

O único arquivo de dados aqui é `exemplo.csv`, com 200 linhas **fictícias**
(empresas e produtos inventados), só para testar.

## Como usar

1. Abra o site publicado (GitHub Pages).
2. Clique em **Carregar arquivo** e escolha o CSV exportado do Excel
   (separador `;`, decimal com vírgula, UTF-8 ou Latin-1).
   Ou clique em **Usar dados de exemplo**.
3. Na aba **Filtros**, marque o que quiser analisar. Os filtros valem para todas as abas.
   A coluna **Produto** aparece no formato "Marca (SGL)": o dashboard junta o Produto com a Sigla
   Laboratorio (se o Produto já terminar com "(SGL)", a sigla não é repetida).
4. Na aba **Gráfico e Tabela**, escolha a dimensão do gráfico, da tabela e o período (MAT ou YTD).

**Regra de lançamento (padrão):** é lançamento o SKU sem demanda (unidades) nos 12 primeiros meses da
base, com demanda em algum mês a partir do 13º e que ainda tem demanda no último mês com dados (não foi
descontinuado). No nível Produto/Marca a regra vale para a marca inteira. As opções "Cadastro" e
"Primeiro mês com venda" continuam disponíveis em "Considerar data de".

## Lançamentos Mapa

A página **Lançamentos Mapa** usa os mesmos critérios de lançamento da "Lançamentos Mercado" e mostra um
gráfico de bolhas: cada bolha é um grupo escolhido em "Bolhas por" (Corporação, Produto, Categoria…), com
o **RCD** no eixo Y, as **unidades** no eixo X e o **tamanho = nº de SKUs lançados**. Os valores podem ser
os 12, 24 ou 36 primeiros meses desde o lançamento ou o MAT atual. As barras dos eixos (slicers) aproximam o gráfico: só as
bolhas dentro da faixa entram nos cards e na tabela. A tabela funciona como nas outras páginas (níveis,
+/−, seleção e drill-down com "⬆ Voltar"). O seletor "Gráfico" troca as bolhas por **barras empilhadas** ou **100%
empilhadas**: RCD MAT atual por "Legenda", segmentado em **Lançamentos** (os lançamentos da página),
**Em descontinuação** (RCD MAT atual 30/50/70% ou mais abaixo do maior MAT entre MAT-4 e MAT-1) e **Maduros**
(os demais).

Ao passar o mouse numa bolha, o quadro **Legenda** destaca essa bolha e mostra em que **mês de vida** está o
lançamento (ex.: "10º mês"; M1 = mês de lançamento, contando até o último mês com dados). Se a bolha junta vários
lançamentos (por Corporação, por exemplo), aparece o intervalo ("do 5º ao 33º mês") e a caixa de detalhes lista
cada lançamento com o seu mês.

## Portfólio

A página **Portfólio** mostra uma matriz Linhas × Colunas em mapa de calor (RCD, UND ou Preço =
RCD ÷ UND), com "Mostrar como" (valores ou %), Top N de linhas e de colunas e clique filtrando os cards.
A caixa **Leitura** guarda o texto só neste navegador, para cada combinação de Linhas, Colunas, Medida e
Período. "Copiar como imagem" copia a matriz e a leitura para colar no PowerPoint (ou baixa um PNG);
a imagem é gerada no próprio navegador (biblioteca html2canvas, carregada da CDN).

## Lançamentos Mercado

A página **Lançamentos Mercado** mostra só os produtos lançados no período escolhido em
"Lançados desde" (padrão: últimos 36 meses da base), respeitando os filtros da página Filtros.
A data de lançamento vem da coluna `Lancamento Apresentacao` (data do Excel, ex.: 45778 = 01/05/2025)
ou do primeiro mês com unidades vendidas. No nível "Produto/Marca", a marca é lançada no mês da sua
primeira apresentação. O eixo pode ser o calendário ou "Mesmo ponto de partida" (Mês 1 = mês de
lançamento de cada produto).
Na tabela, cada ano desde o lançamento (Ano 1 = Meses 1–12, Ano 2 = 13–24, Ano 3 = 25–36, conforme o
Horizonte) tem RCD, UND, Evol. e MS% sobre o mercado filtrado nos mesmos meses; anos incompletos
aparecem em cinza e itálico.

O `exemplo.csv` tem 13 apresentações (10 marcas) com lançamentos fictícios entre out-23 e jun-26.

## Radar de lançamentos

O Radar fica na **Lançamentos Mercado** (seletor **Visão → Radar de lançamentos**) e serve para prever
cedo, entre M2 e M6, em que faixa de faturamento cada lançamento vai fechar o Ano 1. Tudo em **RCD**.

**Definições**

- **M1** = mês de lançamento, pela mesma regra da página ("Considerar data de" e Nível).
  **Ano 1** = RCD de M1 a M12; **Ano 2** = M13 a M24. **Mês de vida** = meses de M1 até o último mês com dados.
- **Nível**: o seletor Nível da página (Apresentação = SKU, Produto/Marca = marca).
- **Tipo** (só no nível Apresentação): **Marca nova** quando a marca não vendia antes do M1 do SKU;
  **Extensão de linha** quando já vendia. A marca é olhada na base inteira, sem os filtros.
- **Faixas do Ano 1**: Lançamento comum (abaixo de R$ 2 Mi), Bom (R$ 2 a 5 Mi), Forte (R$ 5 a 10 Mi),
  Excelente (R$ 10 a 15 Mi) e Super lançamento (R$ 15 Mi ou mais). Cada limite vale para a faixa de cima
  (R$ 5 Mi exatos = Forte). Nomes, limites e cores ficam num único lugar do `app.js`: a lista
  `FAIXAS_RADAR`, no começo do bloco "Radar de lançamentos".

**Histórico** (base dos cálculos): todos os lançamentos com M1 dentro da base e pelo menos 12 meses de
dados, **inclusive os descontinuados depois** (sem eles a previsão fica otimista). Na regra padrão, é a
mesma regra da página sem exigir venda no último mês. O histórico é **sempre o mercado inteiro**: ignora
os filtros da página Filtros (categoria, corporação, produto etc.) e o período "Lançados desde … até". O n
usado aparece no topo do Radar e ao lado dos filtros. A lista de monitoramento continua com a regra atual da página.

**Classificação de mercado**: as faixas são faixas de valor dos lançamentos do mercado, não da categoria. Por
isso, a faixa de cada lançamento (prevista e real) é calculada sempre com o mercado inteiro, no nível escolhido
em "Nível": em Apresentação, o Ano 1 é o do SKU; em Produto/Marca, o da marca inteira (todas as apresentações,
mesmo as que um filtro deixaria de fora). A página Filtros só escolhe quais lançamentos aparecem: filtrar um
produto mostra a mesma faixa que ele tem sem filtro. Todo lançamento tem faixa prevista desde M1 e faixa real a
partir de M12. Uma marca só fica sem faixa ("—") quando, no mercado inteiro, ela não é lançamento (por exemplo,
quando já vendia antes por outra apresentação).

**Previsão do Ano 1 (multiplicador de curva)**

- Em cada lançamento do histórico e para cada mês k de 1 a 11: multiplicador = Ano 1 ÷ RCD acumulado de M1 a Mk.
  Guardamos o P25, o P50 e o P75 (percentil com interpolação linear, como o PERCENTIL.INC do Excel).
- Previsão de um lançamento no mês k = acumulado até Mk × multiplicadores: P50 = previsão; P25 a P75 = intervalo.
- No nível Apresentação, os multiplicadores são separados por Tipo quando o Tipo tem pelo menos 20 lançamentos
  no histórico (`MIN_TIPO_RADAR`); senão usa todos juntos e o Radar avisa.
- A partir de M12 vale o Ano 1 real. Entre M13 e M24 a tabela mostra a faixa real e o **Ano 2 até agora**,
  dizendo se o acumulado está abaixo, dentro ou acima do corredor da faixa real naquele mês.

**Backtest (confiabilidade)**: cada lançamento do histórico é previsto em k = 2 a 12 com os multiplicadores
calculados **sem ele** (leave-one-out) e comparado com a faixa real. O bloco recolhível "Confiabilidade da
previsão" mostra, por mês: % que acertou a faixa exata, % que errou por no máximo uma faixa e, para cada
faixa, dos previstos nela, quantos % fecharam nela (com o n de previstos). Em M12 a previsão já é o Ano 1 real (100%).

**Benchmarks**: para cada faixa, o corredor P25 a P75 das curvas de RCD acumulado (M1 a M24) dos lançamentos
do histórico que fecharam o Ano 1 naquela faixa. A **referência da faixa** é o lançamento com o Ano 1 mais
próximo da mediana da faixa. O bloco "Benchmarks das faixas" lista n, mediana, referência e corredores.

**Tela**

- **Filtros do Radar** (valem também na Lançamentos Mapa, com o mesmo estado nas duas páginas): Faixa prevista,
  Faixa real (inclui "Ainda não fechou"), Mês de vida (de … a …, M1 a M24) e Tipo. Com eles vazios e a Visão
  "Curvas", a página fica exatamente como antes. Com filtros, o gráfico, os cards e a tabela da Visão Curvas e
  da Lançamentos Mapa passam a considerar só os lançamentos filtrados (as barras de estágio do Mapa continuam
  com todos os lançamentos).
- **Gráfico**: RCD acumulado em "mesmo ponto de partida" (M1 a M24), com os corredores das faixas sombreados
  (cores do comum ao super em escala crescente), as linhas tracejadas das referências e os lançamentos filtrados
  por cima (até 40, os de maior RCD acumulado). A escala logarítmica vem ligada para as faixas menores aparecerem.
- **Tabela**: lançamento, Tipo, M1, mês de vida, RCD acumulado, Ano 1 previsto (P50 e intervalo P25 a P75),
  faixa prevista (▲/▼ quando mudou), faixa real, referência mais próxima (a curva de referência mais perto do
  acumulado no mesmo mês) e **índice de ritmo** = acumulado ÷ acumulado da referência da faixa prevista no mesmo mês.
  Clique no cabeçalho para ordenar.
- **Mudou de faixa**: lançamentos (entre M2 e M12) cuja faixa prevista subiu ou desceu em relação à previsão
  do mês anterior.

**Faixas nas tabelas e nas bolhas**

- As tabelas da **Lançamentos Mercado** e da **Lançamentos Mapa** têm, logo depois da primeira coluna, as colunas
  **Faixa prevista** e **Faixa real**. A faixa segue o nível da linha: a linha de Produto mostra a faixa da marca
  (regra de lançamento no nível Produto/Marca), a de Apresentação a do SKU e a de Lançamento a do nível escolhido
  em "Nível". Linhas de outras dimensões (Corporação, Categoria…), o Total e produtos que não são lançamento
  (por exemplo, a marca antiga de uma extensão de linha) mostram "—".
- **Faixa real**: preenchida quando o lançamento completou o Ano 1 (M12); antes disso, "Em andamento".
- **Faixa prevista**: a do último mês com dado. Depois de M12, mostra a faixa que foi prevista em M6, para comparar
  o previsto com o real.
- As duas colunas ordenam na ordem das faixas (Lançamento comum → Super lançamento), não em ordem alfabética.
  Elas entram no "Copiar como imagem". As tabelas dessas páginas não têm exportação para arquivo.
- Na Lançamentos Mapa, a caixa **Legenda** (as "bolhas por") tem as opções **Faixa prevista** e **Faixa real**:
  cada bolha é uma faixa, somando os lançamentos dela (mesmos eixos; tamanho = nº de SKUs lançados). No modo
  de barras empilhadas, as mesmas opções viram categorias do eixo; o que não é lançamento fica em "Não é lançamento".
- **Cor por** (Nenhuma, Faixa prevista, Faixa real), no gráfico de bolhas: com bolhas por Produto, Apresentação ou
  Lançamento, cada bolha ganha a cor da sua faixa e a legenda mostra as cinco faixas (com o nº de bolhas).
  As cores são as mesmas dos corredores do Radar, em escala crescente do comum ao super; cinza = Em andamento
  ou não é lançamento.

## Taxonomia (Categoria 01–05) e página Categorização

As colunas **CLASSIF. GERAL N1–N5** podem vir de um arquivo separado da base de valores (CSV com ";":
`cd_apresentacao;Apresentacao Desc Longa;CLASSIF. GERAL N1;…;N5` — a coluna de descrição é opcional).
A chave é `cd_apresentacao`, e a taxonomia substitui as colunas que vierem na base.
Ordem de prioridade: 1) taxonomia salva **neste navegador** (carregada na tela inicial ou editada na
página Categorização); 2) `taxonomia.csv` na raiz do repositório, se existir; 3) as colunas da própria base.

A taxonomia é lida uma vez ao abrir a página e fica inteira na memória do navegador (para a Categorização e as
exportações). Ao carregar uma base, só os códigos dela que existem na taxonomia são passados ao motor de dados,
que junta as duas por `cd_apresentacao`; por isso o tamanho do `taxonomia.csv` quase não pesa no tempo de carga.

A taxonomia pode trazer também `Concentracao`, `Quantidade`, `Quantidade Num`, `PADRÃO SKU`,
`Classif. Mol. 1` e `Classif. Mol. 2`: para os códigos dela, esses valores substituem os da base (os códigos
fora dela ficam com os da base). "-" nos níveis N1–N5 aparece como "(sem detalhamento)"; "-" ou vazio nas
demais colunas aparece como "(sem informação)". A página Filtros mostra o painel **Validação da base**
(códigos que casaram, meses do preço médio e um exemplo da conta).

**Preço médio nas tabelas** (Gráfico e Tabela): PF/UND, RCD/UND e RC/UND = Σ valor ÷ Σ unidades nos
3 últimos meses da base (terminando no último mês com algum valor diferente de zero, a mesma janela para todos),
com Desc. Com. = 1 − RCD/UND ÷ PF/UND e Margem PDV = (RC/UND − RCD/UND) ÷ RC/UND. O botão **Drill-down**
faz o clique numa linha descer um nível da hierarquia além de filtrar.

Na página **Categorização** é possível revisar e editar N1–N5 (uma a uma ou em massa), ver a árvore da
hierarquia e exportar a taxonomia. O botão "Exportar para o repositório (só códigos)" gera um
`taxonomia.csv` apenas com `cd_apresentacao` e N1–N5, sem nomes de produtos ou empresas.
O `taxonomia_exemplo.csv` é fictício (compatível com o `exemplo.csv`); o `taxonomia.csv` da raiz é o que o dono do repositório publicar.

## Correção de preço (Infoprice)

Na página **Filtros**, a seção "Correção de preço (Infoprice)" aceita um ou mais CSVs do Infoprice
(separador ",", decimal ".", coluna `TEMPO` semanal e uma coluna por SKU). Eles também são lidos
só no navegador. O site sugere a correspondência de cada coluna com uma apresentação da base RM
(de-para), que pode ser revisada, exportada e importada; o de-para fica guardado apenas no navegador.
O RC de cada mês com Infoprice passa a ser a média das semanas do mês, e o RCON = RC × Unidades.

O arquivo `exemplo_infoprice.csv` tem preços **fictícios** dos produtos do `exemplo.csv`, para teste.

## Copiar como imagem

Todas as páginas (menos Filtros) têm o botão **📷 Copiar como imagem** na barra de seletores: ele copia
os gráficos e tabelas da página (sem seletores e sem a coluna de KPIs), em resolução 2×, para colar no
PowerPoint. Cada card de gráfico ou tabela também tem um ícone 📷 (aparece ao passar o mouse) que copia
só aquele bloco. A imagem é gerada no próprio navegador; se ele não permitir copiar, um PNG é baixado.

## Como publicar no GitHub Pages

No GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
escolha a branch `main` e a pasta `/ (root)`, e clique em **Save**.
Em alguns minutos o endereço do site aparece nessa mesma tela.

> Abrir o `index.html` com dois cliques direto do computador não funciona
> (o navegador bloqueia por segurança). Use o endereço do GitHub Pages.

## Versão

No `index.html`, os links do `app.js` e do `style.css` têm `?v=AAAAMMDD-N`.
Atualize esse número a cada mudança: isso força o navegador a baixar a versão nova.
O número aparece no rodapé do site.

## Arquivos

| Arquivo | O que é |
|---|---|
| `index.html` | Estrutura das telas |
| `style.css` | Cores e layout |
| `app.js` | Leitura do CSV, taxonomia, filtros, Infoprice, gráficos, tabelas, Radar de lançamentos e todas as páginas |
| `exemplo.csv` | Dados fictícios para teste |
| `exemplo_infoprice.csv` | Preços Infoprice fictícios para teste |
| `taxonomia_exemplo.csv` | Taxonomia fictícia (N1–N5) compatível com o `exemplo.csv` |
| `taxonomia.csv` | Taxonomia publicada pelo dono do repositório (por `cd_apresentacao`, sem nomes de produtos ou empresas) |
