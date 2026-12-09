# Dashboard de Lançamentos

Site simples (só HTML, CSS e JavaScript) para investigar **curvas de lançamento** na base de mercado
farmacêutico: quais produtos foram lançados, como cada um evoluiu mês a mês desde o lançamento
(RCD, unidades, market share e preço médio) e como os lançamentos se comparam entre si e com o mercado.

Páginas: **Filtros**, **Categorização**, **Gráfico e Tabela**, **Portfólio**, **Lançamentos Mercado** e
**Lançamentos Mapa**. As duas últimas são o foco do dashboard; as demais dão o contexto do mercado
filtrado e a manutenção da taxonomia.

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
| `app.js` | Leitura do CSV, taxonomia, filtros, Infoprice, gráficos, tabelas e todas as páginas |
| `exemplo.csv` | Dados fictícios para teste |
| `exemplo_infoprice.csv` | Preços Infoprice fictícios para teste |
| `taxonomia_exemplo.csv` | Taxonomia fictícia (N1–N5) compatível com o `exemplo.csv` |
| `taxonomia.csv` | Taxonomia publicada pelo dono do repositório (por `cd_apresentacao`, sem nomes de produtos ou empresas) |
