// =====================================================================
// Dashboard de Lançamentos (curvas de lançamento no mercado farmacêutico)
// Tudo roda dentro do navegador: o CSV é lido do computador do usuário
// e processado pelo DuckDB-WASM localmente. Nada é enviado a servidores.
// =====================================================================
import * as duckdb from 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.29.0/+esm';

// ---------------------------------------------------------------------
// Configuração: quais colunas do CSV viram filtros
// ---------------------------------------------------------------------
const DIMENSOES = [
  { key: 'ct1', rotulo: 'Classe Terapêutica 01', coluna: 'Classe Terapeutica Nível 1 Concatenada', secao: 'MERCADO' },
  { key: 'ct2', rotulo: 'Classe Terapêutica 02', coluna: 'Classe Terapeutica Nível 2 Concatenada', secao: 'MERCADO' },
  { key: 'ct3', rotulo: 'Classe Terapêutica 03', coluna: 'Classe Terapeutica Nível 3 Concatenada', secao: 'MERCADO' },
  { key: 'ct4', rotulo: 'Classe Terapêutica 04', coluna: 'Classe Terapeutica Nível 4 Concatenada', secao: 'MERCADO' },
  { key: 'mercado', rotulo: 'Tipo de Mercado', coluna: 'Mercado', secao: 'MERCADO' },
  { key: 'tipomerc', rotulo: 'Ético / Popular / Não Med. (Tipo_mercado)', coluna: 'Tipo_mercado', secao: 'MERCADO',
    nomes: { E: 'E — Ético (Tarjado)', P: 'P — Popular (MIP)', NMED: 'NMED — Não medicamento' } },
  { key: 'molecula', rotulo: 'Molécula', coluna: 'Molecula', secao: 'PRODUTO' },
  { key: 'mol1', rotulo: 'Classif. Mol. 1', coluna: 'Classif. Mol. 1', secao: 'PRODUTO' },
  { key: 'mol2', rotulo: 'Classif. Mol. 2', coluna: 'Classif. Mol. 2', secao: 'PRODUTO' },
  { key: 'corp', rotulo: 'Corporação', coluna: 'Corporacao', secao: 'PRODUTO' },
  { key: 'bu', rotulo: 'BU', coluna: 'DIVISAO', secao: 'PRODUTO' },
  { key: 'lab', rotulo: 'Laboratório', coluna: 'Laboratorio', secao: 'PRODUTO' },
  { key: 'produto', rotulo: 'Produto', coluna: 'Produto', secao: 'PRODUTO' },
  { key: 'apres', rotulo: 'Apresentação', coluna: 'Apresentacao Desc Longa', secao: 'PRODUTO' },
  { key: 'tipoforma', rotulo: 'Tipo de Formato', coluna: 'Tipo_forma_aplicacao', secao: 'PRODUTO' },
  { key: 'forma', rotulo: 'Formato Aplicação', coluna: 'Forma_aplicacao', secao: 'PRODUTO' },
  { key: 'conc', rotulo: 'Concentração', coluna: 'Concentracao', secao: 'PRODUTO' },
  { key: 'qtd', rotulo: 'Quantidade', coluna: 'Quantidade', secao: 'PRODUTO' },
  { key: 'padrao', rotulo: 'Padrão SKU', coluna: 'PADRÃO SKU', secao: 'PRODUTO' },
  { key: 'cat1', rotulo: 'Categoria 01', coluna: 'CLASSIF. GERAL N1', secao: 'PRODUTO' },
  { key: 'cat2', rotulo: 'Categoria 02', coluna: 'CLASSIF. GERAL N2', secao: 'PRODUTO' },
  { key: 'cat3', rotulo: 'Categoria 03', coluna: 'CLASSIF. GERAL N3', secao: 'PRODUTO' },
  { key: 'cat4', rotulo: 'Categoria 04', coluna: 'CLASSIF. GERAL N4', secao: 'PRODUTO' },
  { key: 'cat5', rotulo: 'Categoria 05', coluna: 'CLASSIF. GERAL N5', secao: 'PRODUTO' },
];
const COL_MEDIDA = 'Medida';
const COL_SIGLA = 'Sigla Laboratorio';
const COL_SKU = 'cd_apresentacao';
const COL_QTD_NUM = 'Quantidade Num';

const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
const NOME_MES = Object.keys(MESES);

const CORES = ['#6B76A6', '#A58BDB', '#F2C94C', '#4FA3A5', '#E07B53', '#8BB174',
  '#C25B8C', '#5B8FD9', '#B8A07E', '#3D4466', '#D98FB0', '#2E8B57', '#9C6644',
  '#7FB3D5', '#D4AC0D', '#6C3483', '#48C9B0', '#CB4335', '#85929E', '#F0B27A'];
const COR_OUTROS = '#BDBDBD';
const MAX_SERIES = 50;          // limite de segurança de cores no gráfico (o resto vira "Outros")
const MAX_OPCOES_VISIVEIS = 300; // itens mostrados nas caixas suspensas com busca (de-para do Infoprice)
const MAX_LINHAS_TABELA = 1000;

// ---------------------------------------------------------------------
// Estado da aplicação
// ---------------------------------------------------------------------
const estado = {
  db: null,
  conn: null,
  dims: [],            // dimensões presentes no arquivo
  // key -> { modo, valores }. 'inc' com lista vazia = nada marcado = sem filtro (como no Power BI);
  // 'todos' = "Selecionar tudo" marcado (também sem filtro); 'exc' = tudo menos os valores.
  filtros: {},
  opcoes: {},          // key -> lista de valores disponíveis (cascata)
  busca: {},           // key -> texto de busca
  pagina: 'filtros',
  analisePendente: true,
  ordem: { col: 'r0', desc: true },
  dimsGrafico: [],     // dimensões do gráfico, na ordem escolhida
  dimsTabela: [],      // dimensões da tabela (níveis da matriz), na ordem escolhida
  expandidos: new Set(), // linhas abertas na matriz (caminho dos valores)
  exib: { topN: null, outros: false, auto80: false },
  meses: [],           // rótulos dos meses da base (ago-21, set-21, …)
  selecao: new Map(),  // linhas clicadas na tabela: caminho -> condição SQL
  ocultas: new Set(),  // séries escondidas pela legenda (valem para os dois gráficos)
  graficos: {},
  arquivoAtual: null,
};

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------
// Formatação brasileira
// ---------------------------------------------------------------------
const fmt0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const fmt1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function valido(v) { return v !== null && v !== undefined && Number.isFinite(v); }
function abreviar(v) {
  if (!valido(v)) return '-';
  const a = Math.abs(v);
  if (a >= 1e9) return fmt1.format(v / 1e9) + 'B';
  if (a >= 1e6) return fmt1.format(v / 1e6) + 'M';
  if (a >= 1e3) return fmt1.format(v / 1e3) + 'K';
  return fmt1.format(v);
}
function inteiro(v) { return valido(v) ? fmt0.format(v) : '-'; }
function percentual(v) { return valido(v) ? fmt1.format(v * 100) + '%' : '-'; }
function divisao(a, b) { return valido(a) && valido(b) && b !== 0 ? a / b : null; }
function evolucao(atual, anterior) { const r = divisao(atual, anterior); return r === null ? null : r - 1; }
function cagr(atual, base) {
  const r = divisao(atual, base);
  return r === null || r < 0 ? null : Math.pow(r, 1 / 4) - 1;
}
function classeSinal(v) { return !valido(v) ? '' : v < 0 ? 'neg' : 'pos'; }

function escaparHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const sqlTexto = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const sqlColuna = (s) => '"' + String(s).replace(/"/g, '""') + '"';
// Compara nomes de coluna ignorando acentos, maiúsculas, espaços e pontuação
const normalizar = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// ---------------------------------------------------------------------
// Tela de carregamento
// ---------------------------------------------------------------------
function mostrarProgresso(texto, fracao) {
  $('carregando').hidden = false;
  $('carregando-texto').textContent = texto;
  if (fracao !== undefined) $('barra-progresso-preenchida').style.width = Math.round(fracao * 100) + '%';
}
function mostrarErro(msg) {
  $('carregando').hidden = true;
  $('erro').hidden = false;
  $('erro').textContent = msg;
}
function bloquearBotoes(sim) {
  $('btn-exemplo').disabled = sim;
  $('input-arquivo').disabled = sim;
}

async function iniciarDuckDB() {
  if (estado.db) return;
  mostrarProgresso('Preparando o motor de dados (só na primeira vez)…', 0.02);
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  const workerUrl = URL.createObjectURL(
    new Blob([`importScripts("${bundle.mainWorker}");`], { type: 'text/javascript' }));
  const worker = new Worker(workerUrl);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  URL.revokeObjectURL(workerUrl);
  estado.db = db;
  estado.conn = await db.connect();
}

async function consultar(sql) {
  const resultado = await estado.conn.query(sql);
  return resultado.toArray().map((linha) => {
    const obj = linha.toJSON();
    for (const k in obj) if (typeof obj[k] === 'bigint') obj[k] = Number(obj[k]);
    return obj;
  });
}

// Lê o arquivo em pedaços (para mostrar o progresso), detecta se é UTF-8
// ou Latin-1 e devolve sempre os bytes em UTF-8.
async function lerArquivo(arquivo) {
  const PEDACO = 16 * 1024 * 1024;
  const total = arquivo.size || 1;
  const decodUtf8 = new TextDecoder('utf-8', { fatal: true });
  let ehUtf8 = true;
  const partes = [];
  for (let ini = 0; ini < arquivo.size; ini += PEDACO) {
    const bytes = new Uint8Array(await arquivo.slice(ini, ini + PEDACO).arrayBuffer());
    partes.push(bytes);
    if (ehUtf8) {
      try { decodUtf8.decode(bytes, { stream: ini + PEDACO < arquivo.size }); } catch { ehUtf8 = false; }
    }
    mostrarProgresso(`Lendo o arquivo… ${Math.round(Math.min(1, (ini + PEDACO) / total) * 100)}%`,
      0.05 + 0.45 * Math.min(1, (ini + PEDACO) / total));
  }
  let saida = partes;
  if (!ehUtf8) {
    mostrarProgresso('Convertendo acentuação (Latin-1 → UTF-8)…', 0.5);
    const decodLatin = new TextDecoder('windows-1252');
    const enc = new TextEncoder();
    saida = partes.map((p) => enc.encode(decodLatin.decode(p)));
  } else if (partes.length && partes[0][0] === 0xEF && partes[0][1] === 0xBB && partes[0][2] === 0xBF) {
    partes[0] = partes[0].subarray(3); // remove a marca BOM do Excel
  }
  const tamanho = saida.reduce((s, p) => s + p.length, 0);
  const tudo = new Uint8Array(tamanho);
  let pos = 0;
  for (const p of saida) { tudo.set(p, pos); pos += p.length; }
  return { bytes: tudo, codificacao: ehUtf8 ? 'UTF-8' : 'Latin-1' };
}

// Identifica colunas de mês como "ago-21" e devolve {coluna, ano, mes, indice}
function detectarMeses(colunas) {
  const meses = [];
  for (const c of colunas) {
    const m = String(c).trim().toLowerCase().match(/^([a-zç]{3})[-/ ._]?(\d{2}|\d{4})$/);
    if (!m || !(m[1] in MESES)) continue;
    const ano = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    meses.push({ coluna: c, ano, mes: MESES[m[1]], indice: ano * 12 + MESES[m[1]] - 1 });
  }
  return meses.sort((a, b) => a.indice - b.indice);
}

// Para cada período (MAT0..MAT4, YTD0..YTD4) devolve a expressão SQL do valor.
// Usa as colunas prontas (MAT-0 etc.); se faltarem, soma os meses.
function montarPeriodos(colunas, meses) {
  const porNome = {};
  for (const c of colunas) porNome[normalizar(c)] = c;
  const ultimo = meses.length ? meses[meses.length - 1] : null;
  const porIndice = {};
  for (const m of meses) porIndice[m.indice] = m;
  const somaMeses = (lista) => lista.length
    ? '(' + lista.map((m) => `COALESCE(num(${sqlColuna(m.coluna)}),0)`).join(' + ') + ')'
    : 'NULL';

  const periodos = {};
  const avisos = [];
  for (const tempo of ['MAT', 'YTD']) {
    for (let k = 0; k <= 4; k++) {
      const col = porNome[`${tempo.toLowerCase()}${k}`] || (k === 0 ? porNome[tempo.toLowerCase()] : undefined);
      if (col) { periodos[`${tempo}${k}`] = `num(${sqlColuna(col)})`; continue; }
      let lista = [];
      if (ultimo && tempo === 'MAT') {
        const fim = ultimo.indice - 12 * k;
        for (let i = fim - 11; i <= fim; i++) if (porIndice[i]) lista.push(porIndice[i]);
      } else if (ultimo) {
        lista = meses.filter((m) => m.ano === ultimo.ano - k && m.mes <= ultimo.mes);
      }
      if (!lista.length) avisos.push(`${tempo}-${k}`);
      periodos[`${tempo}${k}`] = somaMeses(lista);
    }
  }
  return { periodos, avisos };
}

async function carregarArquivo(arquivo) {
  $('erro').hidden = true;
  bloquearBotoes(true);
  try {
    await iniciarDuckDB();
    const { bytes, codificacao } = await lerArquivo(arquivo);

    mostrarProgresso('Organizando os dados…', 0.55);
    if (estado.arquivoAtual) { try { await estado.db.dropFile(estado.arquivoAtual); } catch { /* ignora */ } }
    const nomeInterno = `dados_${Date.now()}.csv`;
    await estado.db.registerFileBuffer(nomeInterno, bytes);
    estado.arquivoAtual = nomeInterno;

    const leitura = `read_csv(${sqlTexto(nomeInterno)}, delim=';', header=true, all_varchar=true, quote='"', escape='"', null_padding=true)`;
    await estado.conn.query(`CREATE OR REPLACE MACRO num(x) AS TRY_CAST(
      CASE WHEN strpos(trim(x), ',') > 0 THEN replace(replace(trim(x), '.', ''), ',', '.') ELSE trim(x) END AS DOUBLE)`);

    const colunas = (await consultar(`DESCRIBE SELECT * FROM ${leitura}`)).map((r) => r.column_name);
    const porNome = {};
    for (const c of colunas) porNome[normalizar(c)] = c;
    const achar = (nome) => porNome[normalizar(nome)];

    if (!achar(COL_MEDIDA)) {
      throw new Error(`Não encontrei a coluna "${COL_MEDIDA}" no arquivo.\nConfira se o separador é ";" e se a primeira linha tem os nomes das colunas.\n\nColunas encontradas: ${colunas.slice(0, 15).join(', ')}…`);
    }

    const meses = detectarMeses(colunas);
    const { periodos, avisos } = montarPeriodos(colunas, meses);

    // Dimensões: colunas de texto. Vazios viram "(vazio)".
    // Com taxonomia (navegador ou repositório), Categoria 01–05 existem mesmo sem as colunas na base.
    await estado.promessaTax;
    estado.dims = [];
    const selects = [];
    for (const d of DIMENSOES) {
      const col = achar(d.coluna);
      if (col || dimDaTaxonomia(d.key)) estado.dims.push(d);
      let expr = col ? `COALESCE(NULLIF(TRIM(${sqlColuna(col)}), ''), '(vazio)')` : `'(não informado)'`;
      // códigos com nome por extenso (ex.: Tipo_mercado E/P/NMED)
      if (col && d.nomes) {
        expr = `CASE upper(TRIM(${sqlColuna(col)})) ${Object.entries(d.nomes).map(([k, v]) => `WHEN ${sqlTexto(k)} THEN ${sqlTexto(v)}`).join(' ')} ELSE ${expr} END`;
      }
      // Produto no formato "Marca (SGL)": junta a Sigla Laboratorio (se o Produto ainda não termina com ela)
      const colSiglaP = achar(COL_SIGLA);
      if (col && d.key === 'produto' && colSiglaP) {
        const p = `TRIM(${sqlColuna(col)})`;
        const sg = `TRIM(${sqlColuna(colSiglaP)})`;
        expr = `CASE WHEN COALESCE(${p}, '') = '' THEN '(vazio)'
          WHEN COALESCE(${sg}, '') IN ('', '-') OR ends_with(upper(${p}), '(' || upper(${sg}) || ')') THEN ${p}
          ELSE ${p} || ' (' || ${sg} || ')' END`;
      }
      selects.push(`${expr} AS d_${d.key}`);
    }
    const colSigla = achar(COL_SIGLA);
    const colSku = achar(COL_SKU);
    const colQtd = achar(COL_QTD_NUM);
    selects.push(colSigla ? `COALESCE(NULLIF(TRIM(${sqlColuna(colSigla)}), ''), '-') AS sigla` : `'-' AS sigla`);
    const colApres = achar('Apresentacao Desc Longa');
    const colChave = colSku || colApres;
    selects.push(colChave ? `TRIM(${sqlColuna(colChave)}) AS sku` : `'-' AS sku`);
    // mês de lançamento (cadastro) da apresentação, como índice de mês (ano × 12 + mês − 1)
    const colLanc = achar('Lancamento Apresentacao');
    selects.push(colLanc ? `${exprMesLancamento(sqlColuna(colLanc))} AS lanc_cad` : 'CAST(NULL AS INTEGER) AS lanc_cad');

    // Medidas: RCD, Unidades e Doses (Unidades x Quantidade Num) por período
    const med = `upper(trim(${sqlColuna(achar(COL_MEDIDA))}))`;
    const qtd = colQtd ? `num(${sqlColuna(colQtd)})` : 'NULL';
    const ehUnd = `${med} IN ('UNIDADES', 'UNIDADE', 'UND', 'UN')`;
    for (const p in periodos) {
      selects.push(`SUM(CASE WHEN ${med} = 'RCD' THEN ${periodos[p]} END) AS rcd_${p}`);
      selects.push(`SUM(CASE WHEN ${ehUnd} THEN ${periodos[p]} END) AS und_${p}`);
      selects.push(`SUM(CASE WHEN ${ehUnd} THEN ${periodos[p]} * ${qtd} END) AS dos_${p}`);
    }
    // RC (RCON) e PF (RPF): preço médio das tabelas e correção Infoprice
    for (const p in periodos) {
      selects.push(`SUM(CASE WHEN ${med} = 'RCON' THEN ${periodos[p]} END) AS rc_${p}`);
      selects.push(`SUM(CASE WHEN ${med} = 'RPF' THEN ${periodos[p]} END) AS pf_${p}`);
    }
    // Valores de cada mês (Tempo = Mês, preço médio e linha do tempo dos lançamentos)
    meses.forEach((m, i) => {
      const v = `num(${sqlColuna(m.coluna)})`;
      selects.push(`SUM(CASE WHEN ${med} = 'RCD' THEN ${v} END) AS rcd_m${i}`);
      selects.push(`SUM(CASE WHEN ${ehUnd} THEN ${v} END) AS und_m${i}`);
      selects.push(`SUM(CASE WHEN ${med} = 'RCON' THEN ${v} END) AS rc_m${i}`);
      selects.push(`SUM(CASE WHEN ${med} = 'RPF' THEN ${v} END) AS pf_m${i}`);
    });
    selects.push(`${qtd} AS qtdnum`);
    estado.meses = meses.map(rotuloMes);
    estado.mesesObj = meses;

    mostrarProgresso('Processando os números (pode levar alguns segundos em arquivos grandes)…', 0.65);
    await estado.conn.query(`CREATE OR REPLACE TABLE fato AS
      SELECT ${selects.join(',\n')}
      FROM ${leitura}
      WHERE ${med} IN ('RCD', 'RCON', 'RPF') OR ${ehUnd}
      GROUP BY ALL`);
    // libera a memória do arquivo bruto: a tabela já foi criada
    await estado.db.dropFile(nomeInterno);
    estado.arquivoAtual = null;

    // número de cada linha + cópia do RC original (para ligar/desligar a correção Infoprice)
    await estado.conn.query('CREATE OR REPLACE TABLE fato AS SELECT row_number() OVER () AS rid, * FROM fato');
    estado.colunasRc = [...Object.keys(periodos).map((p) => `rc_${p}`), ...meses.map((_, i) => `rc_m${i}`)];
    await estado.conn.query(`CREATE OR REPLACE TABLE rc_orig AS SELECT rid, ${estado.colunasRc.join(', ')} FROM fato`);
    // CLASSIF. GERAL da base (a taxonomia substitui; daqui dá para voltar a elas)
    estado.periodosDos = Object.keys(periodos).map((p) => `dos_${p}`);
    await estado.conn.query(`CREATE OR REPLACE TABLE cat_orig AS SELECT rid, ${NIVEIS_TAX.map((k, i) => `d_${k} AS c${i + 1}`).join(', ')},
      ${ATRIBS_TAX.filter((a) => a.dim).map((a) => `d_${a.key} AS o_${a.key}`).join(', ')}, qtdnum AS o_qtdnum,
      ${estado.periodosDos.map((c) => `${c} AS o_${c}`).join(', ')} FROM fato`);
    await aplicarTaxonomia();
    await calcularJanelaPreco();
    estado.periodosRc = Object.keys(periodos);

    const [{ n }] = await consultar('SELECT count(*) AS n FROM fato');
    if (!n) throw new Error('Nenhuma linha com Medida "RCD" ou "Unidades" foi encontrada no arquivo.');

    mostrarProgresso('Montando os filtros…', 0.9);
    let info = `${arquivo.name} · ${inteiro(n)} apresentações · ${codificacao}`;
    if (meses.length) info += ` · Período: ${rotuloMes(meses[0])} a ${rotuloMes(meses[meses.length - 1])}`;
    if (avisos.length) info += ` · ⚠ sem dados para ${avisos.join(', ')}`;
    $('info-arquivo').textContent = info;
    estado.nomeArquivo = arquivo.name;

    prepararInterface();
    // arquivos Infoprice já carregados valem também para a nova base
    if (estado.ip.arquivos.length) await reprocessarInfoprice();
    await carregarLinhasCategorizacao();
    estado.tax.antes = new Map();
    estado.tax.selecionadas = new Set();
    await atualizarTudo();
    atualizarValidacao();
    window.dispatchEvent(new Event('base-carregada'));
    mostrarProgresso('Pronto!', 1);
    $('tela-inicial').hidden = true;
    $('app').hidden = false;
    // abre na última página usada neste navegador
    let ultima = 'filtros';
    try { ultima = localStorage.getItem(CHAVE_PAGINA) || 'filtros'; } catch { /* sem armazenamento */ }
    trocarPagina(ultima);
  } catch (e) {
    console.error(e);
    mostrarErro('Não foi possível carregar o arquivo.\n\n' + (e && e.message ? e.message : e));
  } finally {
    bloquearBotoes(false);
    $('input-arquivo').value = '';
  }
}

// Data de lançamento: número de série do Excel (45778 = 01/05/2025), ano (2017) ou texto dd/mm/aaaa / aaaa-mm-dd
function exprMesLancamento(col) {
  const data = `COALESCE(
    CASE WHEN num(${col}) BETWEEN 10000 AND 80000 THEN DATE '1899-12-30' + CAST(floor(num(${col})) AS INTEGER) END,
    CASE WHEN num(${col}) BETWEEN 1900 AND 2100 THEN make_date(CAST(num(${col}) AS INTEGER), 1, 1) END,
    CAST(try_strptime(trim(${col}), '%d/%m/%Y') AS DATE),
    CAST(try_strptime(trim(${col}), '%Y-%m-%d') AS DATE))`;
  return `CAST(year(${data}) * 12 + month(${data}) - 1 AS INTEGER)`;
}

function rotuloMes(m) { return `${NOME_MES[m.mes - 1]}-${String(m.ano).slice(2)}`; }

// ---------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------
function filtroAtivo(f) { return f && (f.modo === 'exc' || (f.modo === 'inc' && f.valores.size > 0)); }

function clausulaWhere(excetoKey) {
  const partes = [];
  for (const d of estado.dims) {
    if (d.key === excetoKey) continue;
    const f = estado.filtros[d.key];
    if (!filtroAtivo(f)) continue;
    const lista = [...f.valores].map(sqlTexto).join(', ');
    partes.push(`d_${d.key} ${f.modo === 'inc' ? 'IN' : 'NOT IN'} (${lista})`);
  }
  if (!partes.length) return '';
  return 'WHERE ' + partes.join(' AND ');
}

function estaMarcado(f, v) {
  if (f.modo === 'todos') return true;
  if (f.modo === 'exc') return !f.valores.has(v);
  return f.valores.has(v);
}

function marcar(key, valores, marcado) {
  const f = estado.filtros[key];
  for (const v of valores) {
    if (marcado) {
      if (f.modo === 'exc') f.valores.delete(v);
      else if (f.modo === 'inc') f.valores.add(v);
    } else {
      if (f.modo === 'todos') { f.modo = 'exc'; f.valores = new Set([v]); }
      else if (f.modo === 'exc') f.valores.add(v);
      else f.valores.delete(v);
    }
  }
  if (f.modo === 'exc' && f.valores.size === 0) f.modo = 'todos';
}

function prepararInterface() {
  estado.filtros = {};
  estado.busca = {};
  estado.opcoes = {};
  for (const secao of ['MERCADO', 'PRODUTO']) $('filtros-' + secao).innerHTML = '';
  for (const d of estado.dims) {
    estado.filtros[d.key] = { modo: 'inc', valores: new Set() };
    estado.busca[d.key] = '';
    $('filtros-' + d.secao).appendChild(criarCardFiltro(d));
  }
  // seletores da página 2
  const tem = (k) => estado.dims.some((d) => d.key === k);
  estado.dimsGrafico = tem('forma') ? ['forma'] : estado.dims.slice(0, 1).map((d) => d.key);
  estado.dimsTabela = tem('produto') ? ['produto'] : estado.dims.slice(0, 1).map((d) => d.key);
  estado.expandidos = new Set();
  estado.ordem = { col: 'r0', desc: true };
  renderizarSeletores();
  prepararLanc();
  prepararLmapa();
  prepararPortfolio();
}

function criarCardFiltro(d) {
  const card = document.createElement('div');
  card.className = 'card-filtro';
  card.id = 'card-' + d.key;
  card.innerHTML = `
    <div class="cf-titulo">${escaparHtml(d.rotulo)}</div>
    <input class="cf-busca" type="search" placeholder="Buscar…">
    <label class="cf-tudo"><input type="checkbox"> Selecionar tudo</label>
    <div class="cf-lista"></div>`;
  const busca = card.querySelector('.cf-busca');
  const tudo = card.querySelector('.cf-tudo input');
  const lista = card.querySelector('.cf-lista');

  // busca com pequena espera, para não refazer a lista a cada letra digitada
  let espera = null;
  busca.addEventListener('input', () => {
    clearTimeout(espera);
    espera = setTimeout(() => { estado.busca[d.key] = busca.value; lista.scrollTop = 0; renderizarLista(d.key); }, 120);
  });
  // lista virtual: ao rolar, só as linhas visíveis são desenhadas
  lista.addEventListener('scroll', () => {
    if (card._quadro) return;
    card._quadro = requestAnimationFrame(() => { card._quadro = null; desenharJanelaLista(card, d.key); });
  });

  tudo.addEventListener('change', () => {
    const texto = estado.busca[d.key].trim();
    if (!texto) {
      estado.filtros[d.key] = tudo.checked ? { modo: 'todos', valores: new Set() } : { modo: 'inc', valores: new Set() };
    } else {
      marcar(d.key, opcoesFiltradas(d.key), tudo.checked);
    }
    aoMudarFiltro();
  });

  lista.addEventListener('change', (ev) => {
    const caixa = ev.target;
    if (!caixa.dataset || caixa.dataset.i === undefined) return;
    const valor = card._filtradas[Number(caixa.dataset.i)];
    marcar(d.key, [valor], caixa.checked);
    aoMudarFiltro();
  });
  return card;
}

// busca em qualquer parte do texto, ignorando acentos, maiúsculas, espaços e pontuação
// (ex.: "10000FCC X 30" ou "menta"); os textos já normalizados ficam guardados
function opcoesFiltradas(key) {
  const texto = normalizar(estado.busca[key] || '');
  const todas = estado.opcoes[key] || [];
  if (!texto) return todas;
  if (!estado.opcoesNorm || estado.opcoesNorm[key]?.origem !== todas) {
    estado.opcoesNorm = estado.opcoesNorm || {};
    estado.opcoesNorm[key] = { origem: todas, norm: todas.map(normalizar) };
  }
  const norm = estado.opcoesNorm[key].norm;
  return todas.filter((_, i) => norm[i].includes(texto));
}

const ALTURA_LINHA_FILTRO = 22; // px de cada linha da lista (fixa, para a lista virtual)

function renderizarLista(key) {
  const card = $('card-' + key);
  if (!card) return;
  const f = estado.filtros[key];
  const filtradas = opcoesFiltradas(key);
  card._filtradas = filtradas;
  const lista = card.querySelector('.cf-lista');
  if (!filtradas.length) {
    lista.innerHTML = '<div class="cf-aviso">Nenhuma opção.</div>';
  } else {
    if (!lista.querySelector('.cf-espaco')) lista.innerHTML = '<div class="cf-espaco"><div class="cf-janela"></div></div>';
    lista.querySelector('.cf-espaco').style.height = filtradas.length * ALTURA_LINHA_FILTRO + 'px';
    desenharJanelaLista(card, key);
  }

  const tudo = card.querySelector('.cf-tudo input');
  const marcados = filtradas.filter((v) => estaMarcado(f, v)).length;
  tudo.checked = filtradas.length > 0 && marcados === filtradas.length;
  tudo.indeterminate = marcados > 0 && marcados < filtradas.length;
  card.classList.toggle('com-filtro', filtroAtivo(f));
}

// desenha só as linhas que aparecem na área visível (mais uma margem)
function desenharJanelaLista(card, key) {
  const lista = card.querySelector('.cf-lista');
  const janela = lista.querySelector('.cf-janela');
  const filtradas = card._filtradas || [];
  if (!janela) return;
  const f = estado.filtros[key];
  const inicio = Math.max(0, Math.floor(lista.scrollTop / ALTURA_LINHA_FILTRO) - 10);
  const fim = Math.min(filtradas.length, inicio + Math.ceil(lista.clientHeight / ALTURA_LINHA_FILTRO) + 20);
  janela.style.transform = `translateY(${inicio * ALTURA_LINHA_FILTRO}px)`;
  let html = '';
  for (let i = inicio; i < fim; i++) {
    const v = filtradas[i];
    html += `<label title="${escaparHtml(v)}"><input type="checkbox" data-i="${i}" ${estaMarcado(f, v) ? 'checked' : ''}><span>${escaparHtml(v)}</span></label>`;
  }
  janela.innerHTML = html;
}

let temporizador = null;
function aoMudarFiltro() {
  // atualiza a própria lista na hora e o resto logo em seguida
  for (const d of estado.dims) renderizarLista(d.key);
  clearTimeout(temporizador);
  temporizador = setTimeout(atualizarTudo, 200);
}

let versaoAtualizacao = 0;
async function atualizarTudo() {
  const versao = ++versaoAtualizacao;
  // Cascata: as opções de cada filtro consideram os filtros dos OUTROS
  const novas = {};
  for (const d of estado.dims) {
    const linhas = await consultar(`SELECT DISTINCT d_${d.key} AS v FROM fato ${clausulaWhere(d.key)} ORDER BY 1`);
    novas[d.key] = linhas.map((r) => r.v);
  }
  if (versao !== versaoAtualizacao) return; // um clique mais novo já está sendo processado
  estado.opcoes = novas;
  for (const d of estado.dims) renderizarLista(d.key);

  const ativos = estado.dims.filter((d) => filtroAtivo(estado.filtros[d.key]));
  document.querySelectorAll('.contador-filtros').forEach((s) => { s.textContent = ativos.length ? ativos.length : ''; });
  $('resumo-filtros').textContent = ativos.length
    ? 'Filtros: ' + ativos.map((d) => d.rotulo).join(', ')
    : 'Sem filtros aplicados';

  estado.analisePendente = true;
  if (estado.pagina === 'analise') await atualizarAnalise();
  estado.lancPendente = true;
  estado.portPendente = true;
  if (estado.pagina === 'port') await atualizarPortfolio();
  if (estado.pagina === 'lanc') await atualizarLanc();
  estado.lmapaPendente = true;
  if (estado.pagina === 'lmapa') await atualizarLmapa();
}

function zerarFiltros() {
  for (const d of estado.dims) {
    estado.filtros[d.key] = { modo: 'inc', valores: new Set() };
    estado.busca[d.key] = '';
    const card = $('card-' + d.key);
    if (card) card.querySelector('.cf-busca').value = '';
  }
  aoMudarFiltro();
}


// ---------------------------------------------------------------------
// Página 2: seletores "Gráfico" e "Tabela" (caixa suspensa estilo Power BI)
// A ordem em que os itens são marcados define a hierarquia.
// ---------------------------------------------------------------------
function rotuloDim(key) {
  const d = estado.dims.find((x) => x.key === key);
  return d ? d.rotulo : key;
}
const exprDim = (key) => `d_${key}`;

function renderizarSeletores() {
  const base = estado.dims.map((d) => d.key);
  montarSuspenso('dd-grafico', estado.dimsGrafico, base, atualizarGraficos);
  montarSuspenso('dd-tabela', estado.dimsTabela, base, () => {
    estado.expandidos = new Set();
    const tinhaSelecao = estado.selecao.size > 0 || estado.drillCaminho.length > 0;
    estado.selecao.clear();
    estado.drillCaminho = [];
    atualizarTabela();
    if (tinhaSelecao) { atualizarKpis(tempoTabela(), whereAnalise()); atualizarGraficos(); }
  });
  // "Mês" só aparece se a base tiver colunas mensais
  $('sel-tempo').querySelector('option[value="MES"]').hidden = !estado.meses.length;
  if (!estado.meses.length && $('sel-tempo').value === 'MES') $('sel-tempo').value = 'MAT';
}

function montarSuspenso(id, lista, opcoes, aoMudar, rotulo = rotuloDim) {
  const el = $(id);
  el.innerHTML = `
    <button type="button" class="dd-botao"><span class="dd-texto"></span><span class="dd-seta">▾</span></button>
    <div class="dd-painel" hidden>
      <input type="search" class="dd-busca" placeholder="Pesquisar">
      <div class="dd-lista"></div>
      <div class="dd-rodape"><button type="button" class="dd-limpar" disabled>✕ Limpar filtro</button></div>
    </div>`;
  const botao = el.querySelector('.dd-botao');
  const limpar = el.querySelector('.dd-limpar');
  const painel = el.querySelector('.dd-painel');
  const busca = el.querySelector('.dd-busca');
  const listaEl = el.querySelector('.dd-lista');
  let temporizadorDd = null;

  const desenhar = () => {
    el.querySelector('.dd-texto').textContent = lista.length === 0 ? '(nenhum)'
      : lista.length === 1 ? rotulo(lista[0]) : 'Seleções múltiplas';
    limpar.disabled = lista.length === 0;
    const texto = normalizar(busca.value);
    listaEl.innerHTML = opcoes
      .filter((k) => !texto || normalizar(rotulo(k)).includes(texto))
      .map((k) => {
        const pos = lista.indexOf(k);
        return `<div class="dd-item${pos >= 0 ? ' marcado' : ''}" data-k="${k}">
          <span class="dd-caixa"></span><span class="dd-nome">${escaparHtml(rotulo(k))}</span>
          <span class="dd-ordem">${pos >= 0 ? pos + 1 : ''}</span></div>`;
      }).join('') || '<div class="dd-vazio">Nada encontrado</div>';
  };

  botao.onclick = () => {
    const abrir = painel.hidden;
    document.querySelectorAll('.dd-painel').forEach((p) => { p.hidden = true; });
    painel.hidden = !abrir;
    if (abrir) { busca.value = ''; desenhar(); busca.focus(); }
  };
  busca.oninput = desenhar;
  // "Limpar filtro": desmarca só esta caixa; a lista continua aberta
  limpar.onclick = () => {
    if (!lista.length) return;
    lista.splice(0, lista.length);
    desenhar();
    clearTimeout(temporizadorDd);
    aoMudar();
  };
  listaEl.onclick = (e) => {
    const item = e.target.closest('.dd-item');
    if (!item) return;
    const k = item.dataset.k;
    const pos = lista.indexOf(k);
    if (pos >= 0) lista.splice(pos, 1); else lista.push(k);
    desenhar();
    clearTimeout(temporizadorDd);
    temporizadorDd = setTimeout(aoMudar, 250);
  };
  desenhar();
}

// fecha as caixas suspensas ao clicar fora delas
document.addEventListener('mousedown', (e) => {
  document.querySelectorAll('.dropdown').forEach((dd) => {
    const painel = dd.querySelector('.dd-painel');
    if (painel && !dd.contains(e.target)) painel.hidden = true;
  });
});

// ---------------------------------------------------------------------
// Regra de exibição: Top N / Outros / 80% do RCD
// Recebe itens com .r0 (RCD do período atual) e devolve quais ficam,
// quais vão para "Outros" e quantos ficam escondidos.
// ---------------------------------------------------------------------
// campo = valor usado no ranking (padrão: RCD do período)
function aplicarExibicao(itens, exib = estado.exib, campo = 'r0') {
  const { topN, outros, auto80 } = exib;
  const ordenados = [...itens].sort((a, b) => (b[campo] || 0) - (a[campo] || 0));
  let n = ordenados.length;
  let agrupar = false;
  if (auto80) {
    const total = ordenados.reduce((s, i) => s + Math.max(0, i[campo] || 0), 0);
    if (total > 0) {
      let acumulado = 0;
      n = 0;
      while (n < ordenados.length && acumulado < 0.8 * total) { acumulado += Math.max(0, ordenados[n][campo] || 0); n++; }
    }
    agrupar = true;
  } else if (topN > 0) {
    n = Math.min(topN, ordenados.length);
    agrupar = outros;
  }
  const resto = ordenados.slice(n);
  return { manter: ordenados.slice(0, n), outros: agrupar ? resto : [], escondidos: agrupar ? 0 : resto.length };
}

function somarCampos(destino, origem, campos) {
  for (const c of campos) destino[c] = (destino[c] || 0) + (origem[c] || 0);
  return destino;
}

function lerExibicao() {
  const n = parseInt($('exib-topn').value, 10);
  estado.exib = {
    topN: Number.isFinite(n) && n > 0 ? n : null,
    outros: $('exib-outros').checked,
    auto80: $('exib-80').checked,
  };
  $('exib-topn').disabled = estado.exib.auto80;
  $('exib-outros').disabled = estado.exib.auto80;
  // a linha "Outros" muda de conteúdo: a seleção feita na tabela deixa de valer
  if (estado.selecao.size) limparSelecao();
  desenharGraficos();
  desenharTabela();
}

// ---------------------------------------------------------------------
// Página 2: KPIs, gráficos e tabela
// ---------------------------------------------------------------------
// Tabela e KPIs usam MAT quando o Tempo é "Mês"
const tempoTabela = () => ($('sel-tempo').value === 'YTD' ? 'YTD' : 'MAT');

// Filtros da página Filtros + linhas clicadas na tabela (só nesta página)
function whereAnalise() {
  const partes = [];
  const base = clausulaWhere(null);
  if (estado.drillCaminho.length) partes.push(estado.drillCaminho[estado.drillCaminho.length - 1].cond);
  if (estado.selecao.size) partes.push('(' + [...estado.selecao.values()].join(' OR ') + ')');
  if (!partes.length) return base;
  return base ? `${base} AND ${partes.join(' AND ')}` : `WHERE ${partes.join(' AND ')}`;
}

async function trocarPagina(pagina) {
  if (!PAGINAS.some(([p]) => p === pagina)) pagina = 'filtros';
  estado.pagina = pagina;
  try { localStorage.setItem(CHAVE_PAGINA, pagina); } catch { /* sem armazenamento */ }
  marcarMenu(pagina);
  instalarCapturas(); // páginas/cards novos ganham o botão automaticamente
  $('pagina-filtros').hidden = pagina !== 'filtros';
  $('pagina-cat').hidden = pagina !== 'cat';
  if (pagina === 'cat') desenharCategorizacao();
  $('pagina-analise').hidden = pagina !== 'analise';
  $('pagina-lanc').hidden = pagina !== 'lanc';
  $('pagina-lmapa').hidden = pagina !== 'lmapa';
  $('pagina-port').hidden = pagina !== 'port';
  if (pagina === 'analise') {
    if (estado.analisePendente) atualizarAnalise();
    else Object.values(estado.graficos).forEach((g) => g.resize());
  }
  if (pagina === 'port' && estado.portPendente) atualizarPortfolio();
  if (pagina === 'lmapa') {
    if (estado.lmapaPendente) atualizarLmapa();
    else desenharLmapa();
  }
  if (pagina === 'lanc') {
    if (estado.lancPendente) atualizarLanc();
    else desenharLancTudo();
  }
}

async function atualizarAnalise() {
  estado.analisePendente = false;
  estado.selecao.clear();
  await Promise.all([
    atualizarKpis(tempoTabela(), whereAnalise()),
    atualizarGraficos(),
    atualizarTabela(),
  ]);
}

async function atualizarKpis(T, where, alvo = 'kpis') {
  const comVenda = `(COALESCE(rcd_${T}0, 0) <> 0 OR COALESCE(und_${T}0, 0) <> 0)`;
  const [k] = await consultar(`SELECT
      SUM(rcd_${T}0) r0, SUM(rcd_${T}1) r1, SUM(rcd_${T}4) r4,
      SUM(und_${T}0) u0, SUM(und_${T}1) u1, SUM(und_${T}4) u4,
      COUNT(DISTINCT d_corp) FILTER (WHERE ${comVenda}) corps,
      COUNT(DISTINCT d_produto) FILTER (WHERE ${comVenda}) marcas,
      COUNT(DISTINCT sku) FILTER (WHERE ${comVenda}) skus
    FROM fato ${where}`);
  const cards = [
    ['kpi-rcd', `RCD ${T}`, abreviar(k.r0)],
    ['kpi-rcd', `Evol. RCD ${T}`, percentual(evolucao(k.r0, k.r1))],
    ['kpi-rcd', 'CAGR 5Y RCD', percentual(cagr(k.r0, k.r4))],
    ['kpi-und', `UND ${T}`, abreviar(k.u0)],
    ['kpi-und', `Evol. UND ${T}`, percentual(evolucao(k.u0, k.u1))],
    ['kpi-und', 'CAGR 5Y UND', percentual(cagr(k.u0, k.u4))],
    ['kpi-cont', '#Corporações', inteiro(k.corps)],
    ['kpi-cont', '#Marcas', inteiro(k.marcas)],
    ['kpi-cont', '#SKUs', inteiro(k.skus)],
  ];
  $(alvo).innerHTML = cards.map(([cls, rotulo, valor]) =>
    `<div class="kpi ${cls}"><div class="kpi-rotulo">${rotulo}</div><div class="kpi-valor">${valor}</div></div>`).join('');
}

// ----- Gráficos -----
let ultimoGrafico = null;

// Colunas e rótulos do eixo X conforme o Tempo
function periodosGrafico() {
  const tempo = $('sel-tempo').value;
  if (tempo === 'MES') {
    const rotulos = [...estado.meses];
    const colunas = estado.meses.map((_, i) => `m${i}`);
    return { mes: true, rotulos, colunas, atual: estado.meses.length - 1 };
  }
  const rotulos = [`${tempo}-4`, `${tempo}-3`, `${tempo}-2`, `${tempo}-1`, tempo];
  const colunas = [4, 3, 2, 1, 0].map((k) => `${tempo}${k}`);
  return { mes: false, rotulos, colunas, atual: 4 };
}

async function atualizarGraficos() {
  if ($('sel-tipo').value === 'lancamentos') return atualizarGraficosEstagios();
  const dims = estado.dimsGrafico;
  const per = periodosGrafico();
  const grupo = dims.length ? `concat_ws(' | ', ${dims.map(exprDim).join(', ')})` : `'Total'`;
  const somas = per.colunas.map((c, i) => `SUM(rcd_${c}) r_${i}, SUM(und_${c}) u_${i}`).join(', ');
  const linhas = await consultar(`SELECT ${grupo} AS g, ${somas} FROM fato ${whereAnalise()} GROUP BY 1`);
  for (const l of linhas) l.r0 = l['r_' + per.atual]; // ranking pelo RCD do período atual
  ultimoGrafico = { linhas, per };
  desenharGraficos();
}

// "Barras empilhadas lançamentos": cada período empilhado em Lançamentos / Maduros / Em descontinuação,
// com os mesmos critérios (e as mesmas escolhas) da página Lançamentos Mapa
async function atualizarGraficosEstagios() {
  const per = periodosGrafico();
  const N = estado.meses.length;
  if (!N) { ultimoGrafico = null; $('nota-grafico').textContent = 'A base não tem colunas mensais: não dá para identificar lançamentos.'; return; }
  const modo = $('lmapa-data').value;
  const un = $('lmapa-nivel').value === 'marca' ? 'd_produto' : 'd_apres';
  const ini = Number($('lmapa-ini').value) || 0;
  let fim = Number($('lmapa-fim').value);
  if (!Number.isFinite(fim)) fim = N - 1;
  const queda = Number($('lmapa-desc').value) / 100;
  const crit = exprMesLancSku(modo);
  const somas = per.colunas.map((c, i) => `SUM(rcd_${c}) r_${i}, SUM(und_${c}) u_${i}`).join(', ');
  const pico = 'greatest(m1, m2, m3, m4)';
  const linhas = await consultar(`WITH b AS (
      SELECT *, ${crit.lancSku} AS l_sku, ${un} AS unidade, ${crit.colunas} FROM fato ${whereAnalise()}
    ), u AS (
      SELECT unidade, min(l_sku) AS l, ${crit.cond('')} AS e_lanc,
        ${[0, 1, 2, 3, 4].map((k) => `SUM(COALESCE(rcd_MAT${k}, 0)) AS m${k}`).join(', ')} FROM b GROUP BY 1
    ), c AS (
      SELECT unidade, CASE WHEN e_lanc AND l BETWEEN ${ini} AND ${fim} THEN 'lanc'
        WHEN ${pico} > 0 AND m0 <= ${pico} * ${1 - queda} THEN 'desc' ELSE 'mad' END AS est FROM u
    )
    SELECT c.est, COUNT(DISTINCT b.unidade) AS n, ${somas} FROM b JOIN c USING (unidade) GROUP BY 1`);
  ultimoGrafico = { linhas, per, estagios: true };
  desenharGraficos();
}

function desenharGraficos() {
  if (!ultimoGrafico) return;
  const { linhas, per } = ultimoGrafico;
  if (ultimoGrafico.estagios) {
    if ($('sel-tipo').value !== 'lancamentos') { atualizarGraficos(); return; }
    const porEst = Object.fromEntries(linhas.map((l) => [l.est, l]));
    const grupos = ESTAGIOS.map((e) => ({ nome: e.nome, cor: e.cor, linha: { g: e.nome, ...(porEst[e.id] || {}) } }));
    const totalGeral = {};
    for (const l of linhas) somarCampos(totalGeral, l, per.colunas.flatMap((_, i) => ['r_' + i, 'u_' + i]));
    desenharGrafico('grafico-rcd', grupos, 'r_', per, totalGeral, 'empilhado');
    desenharGrafico('grafico-und', grupos, 'u_', per, totalGeral, 'empilhado');
    desenharLegenda(grupos);
    const nivel = $('lmapa-nivel').value === 'marca' ? 'marcas' : 'apresentações';
    $('nota-grafico').textContent = `Lançamentos = lançados de ${estado.meses[Number($('lmapa-ini').value) || 0]} a ${estado.meses[Number($('lmapa-fim').value)] || '-'}`
      + ` (${descricaoCriterioLanc($('lmapa-data').value)}); Em descontinuação = RCD MAT atual ${$('lmapa-desc').value}% ou mais abaixo do maior MAT entre MAT-4 e MAT-1; Maduros = os demais.`
      + ` Classificação por ${nivel}, com as escolhas da página Lançamentos Mapa (o seletor "Gráfico" desta página não é usado neste tipo).`
      + ` ${ESTAGIOS.map((e) => `${e.nome}: ${inteiro((porEst[e.id] || {}).n || 0)} ${nivel}`).join(' · ')}.`;
    return;
  }
  if ($('sel-tipo').value === 'lancamentos') { atualizarGraficos(); return; }
  if ($('sel-tipo').value === 'waterfall') {
    const n = estado.exib.topN || 5;
    desenharWaterfall('grafico-rcd', linhas, 'r_', per, n);
    desenharWaterfall('grafico-und', linhas, 'u_', per, n);
    desenharLegenda([
      { nome: 'Total', cor: WF.total }, { nome: 'Aumento', cor: WF.aumento },
      { nome: 'Queda', cor: WF.queda }, { nome: 'Outros', cor: WF.outros },
    ], true);
    $('nota-grafico').textContent = `Waterfall: em cada transição aparecem os ${n} itens de maior variação; o restante está em "Outros".`;
    return;
  }
  const campos = per.colunas.flatMap((_, i) => ['r_' + i, 'u_' + i]);
  const regra = aplicarExibicao(linhas);
  let manter = regra.manter;
  let outros = regra.outros;
  let nota = regra.escondidos ? `${inteiro(regra.escondidos)} itens fora do Top N não aparecem.` : '';
  if (manter.length > MAX_SERIES) { // segurança: centenas de cores travariam o gráfico
    outros = [...manter.slice(MAX_SERIES), ...outros];
    manter = manter.slice(0, MAX_SERIES);
    nota = `Mostrando os ${MAX_SERIES} maiores; os demais estão em "Outros".`;
  }
  const grupos = manter.map((l, i) => ({ nome: l.g, linha: l, cor: CORES[i % CORES.length] }));
  if (outros.length) {
    const soma = { g: 'Outros' };
    for (const l of outros) somarCampos(soma, l, campos);
    grupos.push({ nome: 'Outros', linha: soma, cor: COR_OUTROS });
  }
  // o total escrito acima da barra é sempre 100% dos dados filtrados
  const totalGeral = {};
  for (const l of linhas) somarCampos(totalGeral, l, campos);

  const tipo = $('sel-tipo').value;
  desenharGrafico('grafico-rcd', grupos, 'r_', per, totalGeral, tipo);
  desenharGrafico('grafico-und', grupos, 'u_', per, totalGeral, tipo);
  desenharLegenda(grupos);
  $('nota-grafico').textContent = nota;
}

// Legenda única, compartilhada pelos dois gráficos (já vem ordenada pelo RCD, "Outros" no fim)
function desenharLegenda(grupos, estatica = false) {
  $('legenda')._estatica = estatica;
  $('legenda').innerHTML = grupos.map((g, i) =>
    `<div class="leg-item${estatica ? ' estatica' : ''}${!estatica && estado.ocultas.has(g.nome) ? ' oculta' : ''}" data-i="${i}" title="${escaparHtml(g.nome)}">
      <span class="leg-cor" style="background:${g.cor}"></span><span class="leg-nome">${escaparHtml(g.nome)}</span>
    </div>`).join('');
  $('legenda')._grupos = grupos;
}

function alternarSerie(nome) {
  if (estado.ocultas.has(nome)) estado.ocultas.delete(nome); else estado.ocultas.add(nome);
  for (const id of ['grafico-rcd', 'grafico-und']) if (estado.graficos[id]) estado.graficos[id].dispatchAction({ type: 'legendToggleSelect', name: nome });
  document.querySelectorAll('#legenda .leg-item').forEach((el) => {
    el.classList.toggle('oculta', estado.ocultas.has($('legenda')._grupos[Number(el.dataset.i)].nome));
  });
}

// ----- Waterfall ("Movimentações do Mercado") -----
const WF = { total: '#6B76A6', aumento: '#3BAA4A', queda: '#D9534F', outros: '#F2C94C' };

// Totais de cada período e, entre eles, a variação dos N itens que mais mudaram.
// Truque clássico: uma barra invisível de "base" empilhada sob a barra visível.
function desenharWaterfall(id, linhas, prefixo, per, n) {
  const el = $(id);
  if (!estado.graficos[id]) estado.graficos[id] = echarts.init(el);
  const grafico = estado.graficos[id];
  const ultimo = per.colunas.length - 1;
  // no modo Mês usa só o primeiro e o último mês
  const indices = per.mes ? [0, per.atual] : per.colunas.map((_, i) => i);
  const total = (i) => linhas.reduce((s, l) => s + (l[prefixo + i] || 0), 0);

  const barras = []; // { nome, base, altura, valor, cor, info }
  indices.forEach((i, k) => {
    const t = total(i);
    barras.push({ nome: per.rotulos[i], base: 0, altura: t, valor: t, cor: WF.total, info: 'Total' });
    if (k === indices.length - 1) return;
    const j = indices[k + 1];
    const transicao = `${per.rotulos[i]} → ${per.rotulos[j]}`;
    const variacoes = linhas
      .map((l) => ({ nome: l.g, d: (l[prefixo + j] || 0) - (l[prefixo + i] || 0) }))
      .filter((v) => v.d !== 0)
      .sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    const itens = variacoes.slice(0, n).map((v) => ({ ...v, cor: v.d >= 0 ? WF.aumento : WF.queda }));
    const resto = variacoes.slice(n);
    if (resto.length) itens.push({ nome: 'Outros', d: resto.reduce((s, v) => s + v.d, 0), cor: WF.outros });
    let nivel = t;
    for (const it of itens) {
      barras.push({ nome: it.nome, base: Math.min(nivel, nivel + it.d), altura: Math.abs(it.d), valor: it.d, cor: it.cor, info: transicao });
      nivel += it.d;
    }
  });

  const curto = (s) => (s.length > 16 ? s.slice(0, 15) + '…' : s);
  // o eixo começa um pouco abaixo do menor nível, para as variações ficarem visíveis
  const menorNivel = Math.min(...barras.map((b) => (b.info.startsWith('Total') ? b.valor : b.base)));
  let minimo = 0;
  if (menorNivel > 0) {
    const passo = Math.pow(10, Math.floor(Math.log10(menorNivel * 0.85)) - 1);
    minimo = Math.floor((menorNivel * 0.85) / passo) * passo;
  }
  const vertical = barras.length > 14;
  grafico.setOption({
    animation: false,
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const b = barras[p.dataIndex];
        return `${escaparHtml(b.nome)}<br>${escaparHtml(b.info)}: <b>${inteiro(b.valor)}</b>`;
      },
    },
    grid: { left: 50, right: 15, top: 30, bottom: 95 },
    xAxis: {
      type: 'category', data: barras.map((b) => b.nome), triggerEvent: true,
      axisLabel: { rotate: 45, fontSize: 10, interval: 0, formatter: curto },
    },
    yAxis: { type: 'value', min: minimo, max: (v) => v.max + (v.max - minimo) * 0.12, axisLabel: { formatter: abreviar } },
    series: [
      { type: 'bar', stack: 'wf', silent: true, itemStyle: { color: 'rgba(0,0,0,0)' }, tooltip: { show: false },
        data: barras.map((b) => b.base) },
      { type: 'bar', stack: 'wf', barMaxWidth: 40, barCategoryGap: '25%',
        data: barras.map((b) => ({ value: b.altura, itemStyle: { color: b.cor } })),
        label: {
          show: true, position: 'top', fontSize: vertical ? 9 : 10, color: '#2B2B2B',
          rotate: vertical ? 90 : 0, align: vertical ? 'left' : 'center', verticalAlign: 'middle', distance: 4,
          formatter: (p) => abreviar(barras[p.dataIndex].valor),
        } },
    ],
  }, true);
  // nome completo ao passar o mouse no rótulo do eixo
  grafico.off('mouseover'); grafico.off('mouseout');
  grafico.on('mouseover', (e) => { if (e.componentType === 'xAxis') el.title = e.value; });
  grafico.on('mouseout', (e) => { if (e.componentType === 'xAxis') el.title = ''; });
  grafico.resize();
}

// texto escuro sobre cores claras e branco sobre cores escuras
function corTexto(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? '#2B2B2B' : '#FFFFFF';
}

// índices que recebem rótulo numa linha do modo Mês: início, fim, máximo e mínimo
function pontosChave(valores) {
  if (!valores.length) return new Set();
  let iMax = 0, iMin = 0;
  valores.forEach((v, i) => { if (v > valores[iMax]) iMax = i; if (v < valores[iMin]) iMin = i; });
  return new Set([0, valores.length - 1, iMax, iMin]);
}

// opcoes: ocultas (séries escondidas), nulos (linhas interrompidas onde não há dado),
// rotulos (false = sem rótulos nas linhas), extras (séries adicionais, ex.: média)
function desenharGrafico(id, grupos, prefixo, per, totalGeral, tipo, opcoes = {}) {
  const ocultas = opcoes.ocultas || estado.ocultas;
  const el = $(id);
  if (!estado.graficos[id]) estado.graficos[id] = echarts.init(el);
  const grafico = estado.graficos[id];
  const n = per.colunas.length;
  const mes = per.mes;

  const valores = grupos.map((g) => per.colunas.map((_, i) => {
    const v = g.linha[prefixo + i];
    return opcoes.nulos && tipo === 'linhas' && !valido(v) ? null : v || 0;
  }));
  const totais = per.colunas.map((_, i) => totalGeral[prefixo + i] || 0);
  const empilhado = tipo === 'empilhado' || tipo === 'cem' || tipo === 'areas';
  const cem = tipo === 'cem';
  const ehBarra = tipo === 'empilhado' || tipo === 'cem' || tipo === 'agrupado';
  const fracao = (v, i) => (totais[i] > 0 ? v / totais[i] : null);
  // no modo Mês só os segmentos bem grandes recebem rótulo interno
  const limiteRotulo = mes ? 0.15 : 0.08;
  // e só nos meses-chave (início, fim, máximo e mínimo do total)
  const mesesChave = pontosChave(totais);
  const rotuloInterno = (v, i) => {
    const f = fracao(v, i);
    return f !== null && f >= limiteRotulo && (!mes || mesesChave.has(i));
  };

  const series = grupos.map((g, gi) => {
    const dados = valores[gi];
    const chave = pontosChave(dados);
    const serie = {
      name: g.nome,
      type: ehBarra ? 'bar' : 'line',
      itemStyle: { color: g.cor },
      emphasis: { focus: 'series' },
      barMaxWidth: 70,
    };
    if (empilhado) serie.stack = 'total';
    if (tipo === 'areas') Object.assign(serie, { areaStyle: { opacity: 0.85 }, lineStyle: { width: 1 }, symbol: 'none' });
    if (tipo === 'linhas') Object.assign(serie, { symbolSize: mes ? 3 : 6, lineStyle: { width: 2 } });

    const corRotulo = corTexto(g.cor);
    if (tipo === 'empilhado' || tipo === 'cem') {
      serie.data = dados.map((v, i) => ({
        value: cem ? (fracao(v, i) ?? 0) * 100 : v,
        bruto: v,
        label: { show: rotuloInterno(v, i) },
      }));
      serie.label = {
        position: 'inside', color: corRotulo, fontSize: mes ? 9 : 10, rotate: mes ? 90 : 0,
        formatter: (p) => (mes ? `${abreviar(p.data.bruto)} · ${percentual(fracao(p.data.bruto, p.dataIndex))}`
          : `${abreviar(p.data.bruto)}\n${percentual(fracao(p.data.bruto, p.dataIndex))}`),
      };
    } else if (tipo === 'agrupado') {
      const mostrar = !mes && grupos.length <= 4;
      serie.data = dados.map((v) => ({ value: v, bruto: v }));
      serie.label = { show: mostrar, position: 'top', color: '#2B2B2B', fontSize: 9, formatter: (p) => abreviar(p.value) };
    } else if (tipo === 'linhas') {
      serie.data = dados.map((v, i) => ({ value: v, bruto: v, label: { show: opcoes.rotulos !== false && (!mes || chave.has(i)) } }));
      serie.label = { position: 'top', color: '#2B2B2B', fontSize: 9, formatter: (p) => abreviar(p.value) };
    } else { // áreas: os rótulos ficam só no total
      serie.data = dados.map((v) => ({ value: v, bruto: v }));
    }
    return serie;
  });

  if (opcoes.extras) series.push(...opcoes.extras);

  // total escrito acima das barras/áreas empilhadas (série invisível)
  if (empilhado) {
    const chaveTotal = pontosChave(totais);
    series.push({
      // o rótulo de linha só aparece se houver marcador: marcador invisível
      name: '__total', type: 'line', silent: true, symbol: 'circle', symbolSize: 1, itemStyle: { color: 'rgba(0,0,0,0)' },
      lineStyle: { opacity: 0 }, tooltip: { show: false },
      data: totais.map((t, i) => ({
        value: cem ? 100 : t,
        bruto: t,
        label: { show: !mes || tipo === 'empilhado' || tipo === 'cem' || chaveTotal.has(i) },
      })),
      label: {
        position: 'top', fontWeight: 'bold', color: '#2B2B2B',
        fontSize: mes ? 9 : 11, rotate: mes && tipo !== 'areas' ? 90 : 0,
        align: mes && tipo !== 'areas' ? 'left' : 'center',
        verticalAlign: 'middle',
        distance: mes && tipo !== 'areas' ? 4 : 6,
        formatter: (p) => abreviar(p.data.bruto),
      },
    });
  }

  const maxTotal = Math.max(0, ...totais);
  grafico.setOption({
    animation: false,
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const bruto = p.data && p.data.bruto !== undefined ? p.data.bruto : p.value;
        return `${escaparHtml(p.seriesName)}<br>${p.name}: <b>${inteiro(bruto)}</b> (${percentual(fracao(bruto, p.dataIndex))})`;
      },
    },
    // a legenda visível fica fora do gráfico (coluna à direita); esta só guarda o que está oculto
    legend: {
      show: false,
      data: grupos.map((g) => g.nome),
      selected: Object.fromEntries(grupos.map((g) => [g.nome, !ocultas.has(g.nome)])),
    },
    grid: { left: 50, right: mes ? 20 : 15, top: mes ? 50 : 30, bottom: mes ? 50 : 30 },
    labelLayout: mes ? { hideOverlap: true } : undefined,
    xAxis: {
      type: 'category', data: per.rotulos, boundaryGap: ehBarra || n === 1,
      axisLabel: { rotate: mes ? 90 : 0, fontSize: mes ? 9 : 12 },
    },
    yAxis: cem
      ? { type: 'value', max: 100, axisLabel: { formatter: (v) => v + '%' } }
      : { type: 'value', max: (v) => Math.max(v.max, empilhado ? maxTotal : 0) * (mes ? 1.18 : 1.12), axisLabel: { formatter: abreviar } },
    series,
  }, true);
  grafico.resize();
}

// ----- Tabela (matriz com níveis) -----
// pu/pp/pr/pc = unidades, PF, RCD e RC somados na janela fixa de 3 meses (preço médio)
const CAMPOS_TABELA = ['r0', 'r1', 'r4', 'u0', 'u1', 'u4', 'd0', 'pu', 'pp', 'pr', 'pc'];
const SEP = '§'; // separador interno do "caminho" de cada linha

const COLUNAS_TABELA = (T) => [
  { id: 'r0', titulo: `RCD ${T}`, tipo: 'num', cor: '#6B76A6' },
  { id: 'msR', titulo: 'MS% RCD', tipo: 'pct', cor: '#F2C94C' },
  { id: 'evR', titulo: `Evol. ${T} RCD`, tipo: 'var' },
  { id: 'cgR', titulo: 'CAGR 5Y RCD', tipo: 'var' },
  { id: 'u0', titulo: `UND ${T}`, tipo: 'num', cor: '#A58BDB' },
  { id: 'msU', titulo: 'MS% UND', tipo: 'pct', cor: '#F2C94C' },
  { id: 'msD', titulo: 'MS% DOSES', tipo: 'pct', cor: '#F2C94C' },
  { id: 'evU', titulo: `Evol. ${T} UND`, tipo: 'var' },
  { id: 'cgU', titulo: 'CAGR 5Y UND', tipo: 'var' },
  // preço médio ponderado na janela fixa de 3 meses (Σ valor ÷ Σ unidades)
  { id: 'pfU', titulo: 'PF/UND', tipo: 'rs', calor: true },
  { id: 'rcdU', titulo: 'RCD/UND', tipo: 'rs', calor: true },
  { id: 'rcU', titulo: 'RC/UND', tipo: 'rs', calor: true },
  { id: 'dc3', titulo: 'Desc. Com.', tipo: 'pct' },
  { id: 'mg3', titulo: 'Margem PDV', tipo: 'pct' },
];

function novoNo(nome, nivel, caminho, valores) {
  const no = { nome, nivel, caminho, valores, filhos: new Map() };
  for (const c of CAMPOS_TABELA) no[c] = 0;
  return no;
}

// MS% sempre sobre o total geral filtrado
function completarNo(no, total) {
  no.msR = divisao(no.r0, total.r0);
  no.msU = divisao(no.u0, total.u0);
  no.msD = divisao(no.d0, total.d0);
  no.evR = evolucao(no.r0, no.r1);
  no.cgR = cagr(no.r0, no.r4);
  no.evU = evolucao(no.u0, no.u1);
  no.cgU = cagr(no.u0, no.u4);
  // preço médio na janela de 3 meses; sem unidades = em branco
  no.pfU = no.pu > 0 && no.pp ? no.pp / no.pu : null;
  no.rcdU = no.pu > 0 && no.pr ? no.pr / no.pu : null;
  no.rcU = no.pu > 0 && no.pc ? no.pc / no.pu : null;
  no.dc3 = valido(no.rcdU) && no.pfU ? 1 - no.rcdU / no.pfU : null;   // desconto comercial (PF vs RCD)
  no.mg3 = valido(no.rcdU) && no.rcU ? (no.rcU - no.rcdU) / no.rcU : null; // margem PDV (RC vs RCD)
}

// ----- janela fixa do preço médio: as 3 últimas colunas mensais da base, terminando no último
// mês com algum valor diferente de zero (a mesma para todos os produtos) -----
async function calcularJanelaPreco() {
  const n = estado.meses.length;
  estado.janelaPreco = { indices: [], texto: '' };
  if (n) {
    const somas = estado.meses.map((_, i) => ['rcd', 'und', 'pf', 'rc'].map((m) => `ABS(COALESCE(${m}_m${i}, 0))`).join(' + '))
      .map((e, i) => `SUM(${e}) AS s${i}`);
    const [r] = await consultar(`SELECT ${somas.join(', ')} FROM fato`);
    let fim = -1;
    for (let i = n - 1; i >= 0; i--) if ((r['s' + i] || 0) > 0) { fim = i; break; }
    if (fim >= 0) {
      const ini = Math.max(0, fim - 2);
      estado.janelaPreco = {
        indices: Array.from({ length: fim - ini + 1 }, (_, k) => ini + k),
        texto: ini === fim ? estado.meses[fim] : `${estado.meses[ini]} a ${estado.meses[fim]}`,
        meses: estado.meses.slice(ini, fim + 1),
        ultimo: estado.meses[fim],
      };
    }
  }
  document.querySelectorAll('.janela-preco').forEach((e) => {
    e.textContent = estado.janelaPreco.texto
      ? `Preço médio (PF/UND, RCD/UND, RC/UND, Desc. Com. e Margem PDV): ${estado.janelaPreco.texto}`
      : 'Preço médio: a base não tem colunas mensais com valores.';
  });
}
// soma de uma medida na janela de preço (por linha da base)
function exprJanelaPreco(m) {
  const idx = (estado.janelaPreco && estado.janelaPreco.indices) || [];
  return idx.length ? '(' + idx.map((i) => `COALESCE(${m}_m${i}, 0)`).join(' + ') + ')' : 'NULL';
}
const somasJanelaPreco = () => `SUM(${exprJanelaPreco('und')}) pu, SUM(${exprJanelaPreco('pf')}) pp,
      SUM(${exprJanelaPreco('rcd')}) pr, SUM(${exprJanelaPreco('rc')}) pc`;

// formatação condicional do preço: verde-claro (mais barato) → vinho escuro (mais caro)
const ESCALA_PRECO = [[0, [217, 242, 208]], [0.5, [246, 194, 139]], [1, [107, 15, 36]]];
function corPreco(t) {
  let k = 0;
  while (k < ESCALA_PRECO.length - 2 && t > ESCALA_PRECO[k + 1][0]) k++;
  const [t0, c0] = ESCALA_PRECO[k];
  const [t1, c1] = ESCALA_PRECO[k + 1];
  const f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  const c = c0.map((x, i) => Math.round(x + (c1[i] - x) * f));
  const escuro = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 < 0.55;
  return { fundo: `rgb(${c.join(',')})`, texto: escuro ? '#FFFFFF' : '#2B2B2B' };
}
// mínimo e máximo de cada coluna de preço nas linhas visíveis da tabela
function faixasCalor(visiveis, colunas) {
  const f = {};
  for (const c of colunas) {
    if (!c.calor) continue;
    const vals = visiveis.map((l) => l[c.id]).filter(valido);
    if (vals.length) f[c.id] = { min: Math.min(...vals), max: Math.max(...vals) };
  }
  return f;
}
// célula de preço (R$) ou %; com fundo colorido nas colunas de preço (não no Total)
function celulaPreco(l, c, faixas) {
  const v = l[c.id];
  const texto = c.tipo === 'rs' ? reais(v) : percentual(v);
  const fx = faixas && faixas[c.id];
  if (c.calor && fx && valido(v)) {
    const { fundo, texto: cor } = corPreco(fx.max > fx.min ? (v - fx.min) / (fx.max - fx.min) : 0.5);
    return `<td class="cel-preco" style="background:${fundo};color:${cor}">${texto}</td>`;
  }
  return `<td>${valido(v) ? texto : ''}</td>`;
}
// "(sem detalhamento)" como único filho: não há o que abrir
const soSemDetalhamento = (no) => no.filhos && no.filhos.size === 1 && no.filhos.has(SEM_DETALHAMENTO);

// A tabela usa só os filtros da página Filtros (não a própria seleção)
let ultimaTabela = null;
async function atualizarTabela() {
  const T = tempoTabela();
  const dims = estado.dimsTabela;
  const grupos = dims.map((k, i) => `${exprDim(k)} AS g${i}`);
  const linhas = await consultar(`SELECT ${grupos.length ? grupos.join(', ') + ',' : ''}
      SUM(rcd_${T}0) r0, SUM(rcd_${T}1) r1, SUM(rcd_${T}4) r4,
      SUM(und_${T}0) u0, SUM(und_${T}1) u1, SUM(und_${T}4) u4,
      SUM(dos_${T}0) d0, ${somasJanelaPreco()}
    FROM fato ${clausulaWhere(null)} ${grupos.length ? 'GROUP BY ALL' : ''}`);

  // monta a árvore: cada nível soma os valores dos níveis abaixo
  const raiz = novoNo('Total', -1, '', []);
  for (const l of linhas) {
    let no = raiz;
    somarCampos(raiz, l, CAMPOS_TABELA);
    dims.forEach((_, i) => {
      const valor = l['g' + i];
      let filho = no.filhos.get(valor);
      if (!filho) {
        filho = novoNo(valor, i, no.caminho + SEP + valor, [...no.valores, valor]);
        no.filhos.set(valor, filho);
      }
      somarCampos(filho, l, CAMPOS_TABELA);
      no = filho;
    });
  }
  const completarTudo = (no) => { completarNo(no, raiz); no.filhos.forEach(completarTudo); };
  completarTudo(raiz);
  ultimaTabela = { raiz, T, dims: [...dims] };
  desenharTabela();
}

function ordenarIrmaos(lista) {
  const { col, desc } = estado.ordem;
  return lista.sort((a, b) => {
    if (col === 'nome') return (desc ? -1 : 1) * String(a.nome).localeCompare(String(b.nome), 'pt-BR');
    const va = valido(a[col]) ? a[col] : -Infinity;
    const vb = valido(b[col]) ? b[col] : -Infinity;
    return desc ? vb - va : va - vb;
  });
}

// Lista os filhos visíveis de um nó: regra de exibição, ordenação e "Outros" no fim
function filhosVisiveis(no, raiz) {
  const regra = aplicarExibicao([...no.filhos.values()]);
  const lista = ordenarIrmaos(regra.manter);
  if (regra.outros.length) {
    const outros = novoNo('Outros', no.nivel + 1, no.caminho + SEP + '__outros__', no.valores);
    outros.ehOutros = true;
    outros.membros = regra.outros.map((f) => f.nome);
    for (const f of regra.outros) somarCampos(outros, f, CAMPOS_TABELA);
    completarNo(outros, raiz);
    lista.push(outros);
  }
  return { lista, escondidos: regra.escondidos };
}

// Condição SQL equivalente a uma linha: a combinação de valores até o nível dela
function condicaoLinha(no, dims) {
  const partes = no.valores.map((v, i) => `${exprDim(dims[i])} = ${sqlTexto(v)}`);
  if (no.ehOutros) partes.push(`${exprDim(dims[no.nivel])} IN (${no.membros.map(sqlTexto).join(', ')})`);
  return partes.length ? '(' + partes.join(' AND ') + ')' : 'TRUE';
}

function linhaSelecionada(caminho) {
  for (const c of estado.selecao.keys()) {
    if (caminho === c || caminho.startsWith(c + SEP)) return true;
  }
  return false;
}

function desenharTabela() {
  if (!ultimaTabela) return;
  const { raiz, T, dims } = ultimaTabela;
  const colunas = COLUNAS_TABELA(T);
  const { col, desc } = estado.ordem;
  const ultimoNivel = dims.length - 1;

  // percorre a árvore, entrando só nas linhas abertas
  const visiveis = [];
  let escondidos = 0;
  let cortou = false;
  const percorrer = (no) => {
    const { lista, escondidos: e } = filhosVisiveis(no, raiz);
    escondidos += e;
    for (const f of lista) {
      if (visiveis.length >= MAX_LINHAS_TABELA) { cortou = true; return; }
      visiveis.push(f);
      if (!f.ehOutros && f.nivel < ultimoNivel && !soSemDetalhamento(f) && estado.expandidos.has(f.caminho)) percorrer(f);
    }
  };
  // com drill, a tabela mostra só o que está dentro da linha em que se entrou
  const nivelBase = dims.length ? linhasDoDrill(raiz, estado.drillCaminho, ultimoNivel, percorrer, visiveis) : 0;
  const baseDrill = noDoDrill(raiz, estado.drillCaminho) || raiz;

  // barras de dados proporcionais ao maior valor de cada nível
  const maximos = {};
  for (const l of visiveis) {
    for (const c of colunas) {
      if (!c.cor || l.ehOutros) continue;
      const chave = c.id + '|' + l.nivel;
      maximos[chave] = Math.max(maximos[chave] || 0, valido(l[c.id]) ? l[c.id] : 0);
    }
  }

  const faixas = faixasCalor(visiveis, colunas);
  const celula = (l, c, comBarra) => {
    if (c.tipo === 'rs' || ['dc3', 'mg3'].includes(c.id)) return celulaPreco(l, c, comBarra ? faixas : null);
    const v = l[c.id];
    const texto = c.tipo === 'num' ? inteiro(v) : percentual(v);
    const classe = c.tipo === 'var' ? classeSinal(v) : '';
    const max = maximos[c.id + '|' + l.nivel];
    if (comBarra && c.cor && max > 0 && valido(v) && v > 0) {
      const largura = Math.min(100, (v / max) * 100);
      return `<td class="cel-barra ${classe}"><div class="barra" style="width:${largura}%;background:${c.cor}"></div><span>${texto}</span></td>`;
    }
    return `<td class="${classe}">${texto}</td>`;
  };

  const seta = (id) => (col === id ? (desc ? ' ▼' : ' ▲') : '');
  const titulo = dims.length ? dims.map(rotuloDim).join(' › ') : '(sem dimensão)';
  const cabecalho = `<thead><tr>
      <th data-col="nome" class="${col === 'nome' ? 'ordenada' : ''}">${escaparHtml(titulo)}${seta('nome')}</th>
      ${colunas.map((c) => `<th data-col="${c.id}" class="${col === c.id ? 'ordenada' : ''}">${c.titulo}${seta(c.id)}</th>`).join('')}
    </tr></thead>`;

  const haSelecao = estado.selecao.size > 0;
  estado.linhasTabela = visiveis;
  const corpo = '<tbody>' + visiveis.map((l, i) => {
    const podeAbrir = !l.ehOutros && l.nivel < ultimoNivel && !soSemDetalhamento(l);
    const aberto = estado.expandidos.has(l.caminho);
    const botao = podeAbrir
      ? `<button class="btn-exp" data-i="${i}" title="${aberto ? 'Recolher' : 'Expandir'}">${aberto ? '−' : '+'}</button>`
      : '<span class="btn-exp-vazio"></span>';
    const classes = [`nivel-${Math.min(l.nivel, 3)}`];
    if (l.ehOutros) classes.push('linha-outros');
    if (haSelecao) classes.push(estado.selecao.has(l.caminho) ? 'selecionada' : linhaSelecionada(l.caminho) ? '' : 'apagada');
    return `<tr class="${classes.join(' ')}" data-i="${i}">
      <td style="padding-left:${8 + (l.nivel - nivelBase) * 20}px">${botao}${escaparHtml(l.nome)}</td>
      ${colunas.map((c) => celula(l, c, true)).join('')}</tr>`;
  }).join('') + '</tbody>';
  const nomeTotal = estado.drillCaminho.length ? `Total — ${escaparHtml(estado.drillCaminho.map((e) => e.nome).join(' › '))}` : 'Total';
  const rodape = `<tfoot><tr><td>${nomeTotal}</td>${colunas.map((c) => celula(baseDrill, c, false)).join('')}</tr></tfoot>`;
  $('btn-subir').hidden = !estado.drillCaminho.length;
  $('drill-caminho').textContent = textoDrill(estado.drillCaminho);

  $('tabela').innerHTML = cabecalho + corpo + rodape;
  $('btn-expandir').hidden = $('btn-recolher').hidden = dims.length < 2;
  $('btn-limpar-selecao').hidden = !haSelecao;
  $('dica-selecao').textContent = haSelecao
    ? `${estado.selecao.size} ${estado.selecao.size > 1 ? 'linhas selecionadas filtram' : 'linha selecionada filtra'} os gráficos e os cards.`
    : estado.drill ? 'Drill-down ligado: clique numa linha para entrar nela; ⬆ Voltar sobe um nível.'
      : 'Clique em uma linha para filtrar os gráficos (Ctrl+clique para várias).';
  const notas = [];
  if (cortou) notas.push(`Mostrando as primeiras ${inteiro(MAX_LINHAS_TABELA)} linhas.`);
  if (escondidos) notas.push(`${inteiro(escondidos)} linhas fora do Top N não aparecem.`);
  if (notas.length) notas.push('O Total considera 100% dos dados filtrados.');
  $('nota-tabela').textContent = notas.join(' ');
}

function expandirTudo() {
  if (!ultimaTabela) return;
  const { raiz, dims } = ultimaTabela;
  const abrir = (no) => no.filhos.forEach((f) => {
    if (f.nivel < dims.length - 1) { estado.expandidos.add(f.caminho); abrir(f); }
  });
  abrir(raiz);
  desenharTabela();
}

// Clique na linha: filtra gráficos e cards. Ctrl+clique acumula.
function clicarLinha(linha, acumular) {
  const { caminho } = linha;
  const cond = condicaoLinha(linha, ultimaTabela.dims);
  if (acumular) {
    if (estado.selecao.has(caminho)) estado.selecao.delete(caminho);
    else estado.selecao.set(caminho, cond);
  } else if (estado.selecao.has(caminho) && estado.selecao.size === 1) {
    estado.selecao.clear();
  } else {
    estado.selecao = new Map([[caminho, cond]]);
  }
  aplicarSelecao();
}

function limparSelecao() {
  estado.selecao.clear();
  aplicarSelecao();
}

function aplicarSelecao() {
  desenharTabela();
  atualizarKpis(tempoTabela(), whereAnalise());
  atualizarGraficos();
}

// ----- Drill-down (a "setinha"): ligado, clicar na linha desce um nível e filtra -----
const CHAVE_DRILL = 'dashboard-farma:drill';
try { estado.drill = localStorage.getItem(CHAVE_DRILL) === '1'; } catch { estado.drill = false; }
estado.drillCaminho = []; // Gráfico e Tabela: linhas em que se entrou (a última é a atual)
// entrada da pilha de drill: valores do caminho + condição SQL (filtra gráficos e cards)
function entradaDrill(no, dims) {
  return { valores: [...no.valores], ehOutros: !!no.ehOutros, no, nome: no.nome, nivel: no.nivel, cond: condicaoLinha(no, dims) };
}
// nó da árvore em que a tabela está (a partir da raiz, seguindo os valores)
function noDoDrill(raiz, pilha) {
  if (!pilha.length) return raiz;
  const e = pilha[pilha.length - 1];
  if (e.ehOutros) return e.no;
  let no = raiz;
  for (const v of e.valores) { no = no.filhos.get(v); if (!no) return null; }
  return no;
}
// o que a tabela mostra no drill: os filhos do nó atual ou, no último nível, só ele
function linhasDoDrill(raiz, pilha, ultimoNivel, percorrer, visiveis) {
  const base = noDoDrill(raiz, pilha);
  if (!base) return 0;
  if (base === raiz) { percorrer(raiz); return 0; }
  if (!base.ehOutros && base.nivel < ultimoNivel && !soSemDetalhamento(base)) { percorrer(base); return base.nivel + 1; }
  visiveis.push(base);
  return base.nivel;
}
function textoDrill(pilha) {
  return pilha.length ? 'Em: ' + pilha.map((e) => e.nome).join(' › ') : '';
}
function limparDrills() {
  const havia = estado.drillCaminho.length || estado.lmapa.drillCaminho.length;
  estado.drillCaminho = [];
  if (estado.lmapa.drillCaminho.length) { estado.lmapa.drillCaminho = []; if (estado.lmapa.tabela) aplicarSelecaoLmapa(); }
  if (!havia) return;
  if (ultimaTabela) aplicarSelecao();
}
function marcarDrill() {
  document.querySelectorAll('.btn-drill').forEach((b) => {
    b.classList.toggle('ativo', estado.drill);
    b.textContent = `↘ Drill-down: ${estado.drill ? 'ligado' : 'desligado'}`;
  });
}
document.querySelectorAll('.btn-drill').forEach((b) => b.addEventListener('click', () => {
  estado.drill = !estado.drill;
  try { localStorage.setItem(CHAVE_DRILL, estado.drill ? '1' : '0'); } catch { /* sem armazenamento */ }
  marcarDrill();
  if (!estado.drill) limparDrills(); // desligado: volta para a tabela inteira
  if (ultimaTabela) desenharTabela();
  if (estado.lmapa.tabela) desenharTabelaLmapa();
}));
marcarDrill();

// ---------------------------------------------------------------------
// Ligações dos botões
// ---------------------------------------------------------------------
$('input-arquivo').addEventListener('change', (e) => {
  const arquivo = e.target.files && e.target.files[0];
  if (arquivo) carregarArquivo(arquivo);
});

$('btn-exemplo').addEventListener('click', async () => {
  try {
    mostrarProgresso('Baixando dados de exemplo…', 0.01);
    const resp = await fetch('exemplo.csv');
    if (!resp.ok) throw new Error('arquivo exemplo.csv não encontrado');
    const blob = await resp.blob();
    carregarArquivo(new File([blob], 'exemplo.csv'));
  } catch (e) {
    mostrarErro('Não foi possível abrir os dados de exemplo: ' + e.message +
      '\n(Se você abriu o index.html direto do computador, use o site publicado no GitHub Pages.)');
  }
});

$('btn-trocar').addEventListener('click', () => {
  $('app').hidden = true;
  $('tela-inicial').hidden = false;
  $('carregando').hidden = true;
  $('erro').hidden = true;
});

$('btn-zerar').addEventListener('click', zerarFiltros);
$('sel-tempo').addEventListener('change', atualizarAnalise);
$('sel-tipo').addEventListener('change', desenharGraficos); // troca de/para "lançamentos" busca os dados de novo
$('exib-topn').addEventListener('input', lerExibicao);
$('exib-outros').addEventListener('change', lerExibicao);
$('exib-80').addEventListener('change', lerExibicao);
$('btn-expandir').addEventListener('click', expandirTudo);
$('btn-recolher').addEventListener('click', () => { estado.expandidos = new Set(); desenharTabela(); });
$('btn-limpar-selecao').addEventListener('click', limparSelecao);
$('btn-subir').addEventListener('click', () => { estado.drillCaminho.pop(); estado.selecao.clear(); aplicarSelecao(); });
$('tabela').addEventListener('click', (e) => {
  const botao = e.target.closest('.btn-exp');
  if (botao) {
    const { caminho } = estado.linhasTabela[Number(botao.dataset.i)];
    if (estado.expandidos.has(caminho)) estado.expandidos.delete(caminho);
    else estado.expandidos.add(caminho);
    desenharTabela();
    return;
  }
  const th = e.target.closest('th');
  if (th) {
    const col = th.dataset.col;
    estado.ordem = estado.ordem.col === col ? { col, desc: !estado.ordem.desc } : { col, desc: col !== 'nome' };
    desenharTabela();
    return;
  }
  const tr = e.target.closest('tbody tr');
  if (tr) {
    const linha = estado.linhasTabela[Number(tr.dataset.i)];
    if (estado.drill) {
      // entra na linha: a tabela, os gráficos e os cards passam a mostrar só ela (⬆ volta)
      if (noDoDrill(ultimaTabela.raiz, estado.drillCaminho) === linha) return; // já está nela
      estado.drillCaminho.push(entradaDrill(linha, ultimaTabela.dims));
      estado.selecao.clear();
      aplicarSelecao();
      return;
    }
    clicarLinha(linha, e.ctrlKey || e.metaKey);
  }
});
$('legenda').addEventListener('click', (e) => {
  const item = e.target.closest('.leg-item');
  if (item && !$('legenda')._estatica) alternarSerie($('legenda')._grupos[Number(item.dataset.i)].nome);
});

// versão em uso (vem do "?v=" no index.html), mostrada no rodapé
$('versao').innerHTML = `<span class="texto-taxonomia"></span> · versão ${escaparHtml(new URL(import.meta.url).searchParams.get('v') || 'local')}`;

window.addEventListener('resize', () => Object.values(estado.graficos).forEach((g) => g.resize()));

// =====================================================================
// Utilidades compartilhadas: formato em R$, caixa suspensa genérica,
// períodos (MAT/YTD) e cards de KPIs
// =====================================================================
const fmt2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt3 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

function reais(v) {
  if (!valido(v)) return '-';
  return 'R$ ' + (Math.abs(v) < 1 && v !== 0 ? fmt3 : fmt2).format(v);
}

// "10000FCC" -> { valor: 10000, unidade: 'FCC' };  "500 mg" -> { valor: 500, unidade: 'MG' }
function lerConcentracao(texto) {
  const m = String(texto || '').trim().match(/^([\d.,]+)\s*(.*)$/);
  if (!m) return null;
  const numero = m[1].includes(',') ? m[1].replace(/\./g, '').replace(',', '.') : m[1];
  const valor = parseFloat(numero);
  if (!Number.isFinite(valor) || valor <= 0) return null;
  return { valor, unidade: m[2].toUpperCase().replace(/\s+/g, '') };
}

// Caixa suspensa genérica (seleção única ou múltipla) no estilo do Power BI
function criarSeletorPreco(id, { unico, vazio, aoMudar }) {
  const el = $(id);
  el.innerHTML = `
    <button type="button" class="dd-botao dd-largo"><span class="dd-texto"></span><span class="dd-seta">▾</span></button>
    <div class="dd-painel dd-painel-largo" hidden>
      <input type="search" class="dd-busca" placeholder="Pesquisar">
      <div class="dd-lista"></div>
      ${unico ? '' : '<div class="dd-rodape"><button type="button" class="dd-limpar" disabled>✕ Limpar filtro</button></div>'}
    </div>`;
  const painel = el.querySelector('.dd-painel');
  const busca = el.querySelector('.dd-busca');
  const lista = el.querySelector('.dd-lista');
  const sel = { opcoes: [], valores: new Set() };
  let temporizadorSel = null;

  sel.desenhar = () => {
    const v = [...sel.valores];
    el.querySelector('.dd-texto').textContent = v.length === 0 ? vazio : v.length === 1 ? v[0] : 'Seleções múltiplas';
    el.querySelector('.dd-botao').title = v.join(', ');
    if (!unico) el.querySelector('.dd-limpar').disabled = v.length === 0;
    if (painel.hidden) return;
    const texto = normalizar(busca.value);
    const filtradas = sel.opcoes.filter((o) => !texto || normalizar(o).includes(texto));
    const visiveis = filtradas.slice(0, MAX_OPCOES_VISIVEIS);
    lista._visiveis = visiveis;
    lista.innerHTML = visiveis.map((o, i) =>
      `<div class="dd-item${sel.valores.has(o) ? ' marcado' : ''}" data-i="${i}" title="${escaparHtml(o)}">
        <span class="dd-caixa${unico ? ' redonda' : ''}"></span><span class="dd-nome">${escaparHtml(o)}</span></div>`).join('')
      + (filtradas.length > visiveis.length ? `<div class="dd-vazio">Mostrando ${visiveis.length} de ${filtradas.length}. Use a busca.</div>` : '')
      || '<div class="dd-vazio">Nada encontrado</div>';
  };
  el.querySelector('.dd-botao').onclick = () => {
    const abrir = painel.hidden;
    document.querySelectorAll('.dd-painel').forEach((p) => { p.hidden = true; });
    painel.hidden = !abrir;
    if (abrir) { busca.value = ''; sel.desenhar(); busca.focus(); }
  };
  busca.oninput = sel.desenhar;
  // "Limpar filtro" (só nas caixas de seleção múltipla): desmarca esta caixa; a lista continua aberta
  if (!unico) {
    el.querySelector('.dd-limpar').onclick = () => {
      if (!sel.valores.size) return;
      sel.valores = new Set();
      sel.desenhar();
      clearTimeout(temporizadorSel);
      aoMudar();
    };
  }
  lista.onclick = (e) => {
    const item = e.target.closest('.dd-item');
    if (!item) return;
    const valor = lista._visiveis[Number(item.dataset.i)];
    if (unico) {
      sel.valores = new Set([valor]);
      painel.hidden = true;
      sel.desenhar();
      aoMudar();
      return;
    }
    if (sel.valores.has(valor)) sel.valores.delete(valor); else sel.valores.add(valor);
    sel.desenhar();
    clearTimeout(temporizadorSel);
    temporizadorSel = setTimeout(aoMudar, 300);
  };
  return sel;
}


const ordemApresentacao = (a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true });

// colunas do período escolhido: atual, anterior (Evol.) e 4 anos antes (CAGR)
function periodoDe(p) {
  if (p === 'YTD0') return { atual: 'YTD0', ant: 'YTD1', base: 'YTD4', rot: 'YTD' };
  const k = Number(p.slice(3));
  return { atual: `MAT${k}`, ant: k < 4 ? `MAT${k + 1}` : null, base: k === 0 ? 'MAT4' : null, rot: k ? `MAT-${k}` : 'MAT' };
}
const somaPeriodo = (med, c) => (c ? `SUM(${med}_${c})` : 'NULL');

async function cardsPeriodo(per, where) {
  const comVenda = `(COALESCE(rcd_${per.atual}, 0) <> 0 OR COALESCE(und_${per.atual}, 0) <> 0)`;
  const [k] = await consultar(`SELECT
      ${somaPeriodo('rcd', per.atual)} r0, ${somaPeriodo('rcd', per.ant)} r1, ${somaPeriodo('rcd', per.base)} r4,
      ${somaPeriodo('und', per.atual)} u0, ${somaPeriodo('und', per.ant)} u1, ${somaPeriodo('und', per.base)} u4,
      COUNT(DISTINCT d_corp) FILTER (WHERE ${comVenda}) corps,
      COUNT(DISTINCT d_produto) FILTER (WHERE ${comVenda}) marcas,
      COUNT(DISTINCT sku) FILTER (WHERE ${comVenda}) skus
    FROM fato ${where}`);
  const T = per.rot;
  return [
    ['kpi-rcd', `RCD ${T}`, abreviar(k.r0)],
    ['kpi-rcd', `Evol. RCD ${T}`, percentual(evolucao(k.r0, k.r1))],
    ['kpi-rcd', 'CAGR 5Y RCD', percentual(cagr(k.r0, k.r4))],
    ['kpi-und', `UND ${T}`, abreviar(k.u0)],
    ['kpi-und', `Evol. UND ${T}`, percentual(evolucao(k.u0, k.u1))],
    ['kpi-und', 'CAGR 5Y UND', percentual(cagr(k.u0, k.u4))],
    ['kpi-cont', '#Corporações', inteiro(k.corps)],
    ['kpi-cont', '#Marcas', inteiro(k.marcas)],
    ['kpi-cont', '#SKUs', inteiro(k.skus)],
  ];
}
const htmlCards = (cards) => cards.map(([cls, rotulo, valor]) =>
  `<div class="kpi ${cls}"><div class="kpi-rotulo">${rotulo}</div><div class="kpi-valor">${valor}</div></div>`).join('');

// =====================================================================
// Correção de preço com Infoprice
// Os arquivos são lidos só neste navegador; nada é enviado ou salvo no site.
// =====================================================================
const SEM_CORRESPONDENCIA = '— Sem correspondência —';
const CHAVE_DEPARA = 'dashboard-farma:depara-infoprice';
const CONFIANCA_BAIXA = 70; // abaixo disso a sugestão fica amarela
const CONFIANCA_MINIMA = 45; // abaixo disso a sugestão vira "Sem correspondência"
const PALAVRAS_IGNORADAS = new Set(['LTDA', 'SA', 'S', 'A', 'DO', 'DA', 'DE', 'DOS', 'DAS', 'E', 'IND', 'COM',
  'LAB', 'LABS', 'LABORATORIO', 'LABORATORIOS', 'FARMACEUTICA', 'FARMACEUTICO', 'FARMA', 'PHARMA', 'BRASIL', 'UN']);

estado.ip = {
  arquivos: [],        // { nome, modificado, semanas: [{ data, lojas, redes, precos: {coluna: valor} }] }
  colunas: [],         // nomes das colunas de SKU (Infoprice)
  mapa: {},            // coluna -> { apres: string|'' , confianca, status: 'auto'|'manual'|'salvo' }
  candidatos: [],      // apresentações da base RM, com campos prontos para comparar
  usar: true,
  corrigidos: new Map(), // apresentação -> Set(índices de mês corrigidos)
  aplicado: false,
};

// ----- utilidades -----
const textoLimpo = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toUpperCase().replace(/\s+/g, ' ').trim();
const semEspaco = (s) => textoLimpo(s).replace(/[^A-Z0-9]/g, '');

// semelhança entre dois textos (0 a 1), por pares de letras
function bigramas(s) {
  const t = semEspaco(s);
  const m = new Map();
  for (let i = 0; i < t.length - 1; i++) { const b = t.slice(i, i + 2); m.set(b, (m.get(b) || 0) + 1); }
  return { m, n: Math.max(0, t.length - 1), t };
}
function semelhanca(a, b) {
  if (!a.n || !b.n) return a.t && a.t === b.t ? 1 : 0;
  if (a.t === b.t) return 1;
  let comuns = 0;
  for (const [k, v] of a.m) comuns += Math.min(v, b.m.get(k) || 0);
  return (2 * comuns) / (a.n + b.n);
}

// leitor de CSV simples (aspas, vírgulas dentro de aspas, quebras de linha \r\n)
// Copia os trechos entre caracteres especiais de uma vez (slice), em vez de letra a letra:
// o mesmo resultado, bem mais rápido em arquivos grandes (ex.: taxonomia com 180 mil linhas).
function lerCsv(texto, sep) {
  const ASPAS = 34, LF = 10, CR = 13, SEP = sep.charCodeAt(0);
  const linhas = [];
  let linha = [], campo = '', aspas = false, ini = 0;
  const n = texto.length;
  for (let i = 0; i < n; i++) {
    const c = texto.charCodeAt(i);
    if (aspas) {
      if (c !== ASPAS) continue;
      campo += texto.slice(ini, i);
      if (texto.charCodeAt(i + 1) === ASPAS) { campo += '"'; i++; } else aspas = false;
      ini = i + 1;
    } else if (c === ASPAS) {
      campo += texto.slice(ini, i);
      aspas = true;
      ini = i + 1;
    } else if (c === SEP) {
      linha.push(campo + texto.slice(ini, i)); campo = '';
      ini = i + 1;
    } else if (c === LF || c === CR) {
      linha.push(campo + texto.slice(ini, i)); campo = '';
      if (c === CR && texto.charCodeAt(i + 1) === LF) i++;
      ini = i + 1;
      if (linha.some((x) => x !== '')) linhas.push(linha);
      linha = [];
    }
  }
  linha.push(campo + texto.slice(ini));
  if (linha.some((x) => x !== '')) linhas.push(linha);
  return linhas;
}

// "PRODUTO (MOLÉCULA) 1000MCG COMPRIMIDO FABRICANTE 30 UN" -> partes para comparar
function analisarNomeIP(nome) {
  const t = textoLimpo(nome);
  let marca = null, molecula, resto;
  const m = t.match(/^(.*?)\s*\(([^)]*)\)\s*(.*)$/);
  if (m) { marca = m[1].trim(); molecula = m[2].trim(); resto = m[3]; } else {
    // sem marca: a molécula vai até o primeiro número (a concentração)
    const k = t.search(/\d/);
    molecula = (k > 0 ? t.slice(0, k) : t).trim();
    resto = k > 0 ? t.slice(k) : '';
  }
  const conc = resto.match(/(\d+(?:[.,]\d+)?)\s*(MCG|MG|G|ML|UI|FCC|%|MEQ|UFC)?/);
  const qtd = t.match(/(\d+(?:[.,]\d+)?)\s*UN\s*$/);
  return {
    marca, molecula,
    conc: conc ? parseFloat(conc[1].replace(',', '.')) : null,
    qtd: qtd ? parseFloat(qtd[1].replace(',', '.')) : null,
    palavras: new Set(t.split(/[^A-Z0-9]+/).filter((w) => w.length >= 3 && !PALAVRAS_IGNORADAS.has(w))),
    bMarca: marca ? bigramas(marca) : null,
    bMol: bigramas(molecula),
  };
}

// ----- de-para salvo no navegador (só neste computador) -----
function lerDeparaSalvo() {
  try { return JSON.parse(localStorage.getItem(CHAVE_DEPARA) || '{}') || {}; } catch { return {}; }
}
function salvarDepara() {
  const salvo = lerDeparaSalvo();
  for (const [col, m] of Object.entries(estado.ip.mapa)) {
    if (m.status === 'manual' || m.status === 'salvo') salvo[col] = m.apres;
  }
  try { localStorage.setItem(CHAVE_DEPARA, JSON.stringify(salvo)); } catch { /* navegador sem armazenamento: segue sem salvar */ }
}

// ----- leitura dos arquivos -----
async function lerArquivoIP(arquivo) {
  let texto = await arquivo.text();
  if (texto.charCodeAt(0) === 0xFEFF) texto = texto.slice(1);
  const linhas = lerCsv(texto, ',');
  if (linhas.length < 2) throw new Error(`"${arquivo.name}" está vazio.`);
  const cab = linhas[0].map((c) => c.trim());
  const iTempo = cab.findIndex((c) => normalizar(c) === 'tempo');
  if (iTempo < 0) throw new Error(`"${arquivo.name}" não tem a coluna "TEMPO".`);
  const iLojas = cab.findIndex((c) => normalizar(c) === 'lojas');
  const iRedes = cab.findIndex((c) => normalizar(c) === 'redes');
  const skus = cab.map((c, i) => [c, i]).filter(([c, i]) => c && i !== iTempo && i !== iLojas && i !== iRedes);
  const num = (v) => { const x = parseFloat(String(v).trim()); return Number.isFinite(x) ? x : null; };
  const semanas = [];
  for (const l of linhas.slice(1)) {
    const d = String(l[iTempo] || '').match(/(\d{4})-(\d{2})-(\d{2})/);
    if (!d) continue;
    const precos = {};
    for (const [c, i] of skus) { const v = num(l[i]); if (v !== null && v > 0) precos[c] = v; }
    semanas.push({ data: `${d[1]}-${d[2]}-${d[3]}`, ano: +d[1], mes: +d[2],
      lojas: iLojas >= 0 ? num(l[iLojas]) : null, redes: iRedes >= 0 ? num(l[iRedes]) : null, precos });
  }
  return { nome: arquivo.name, modificado: arquivo.lastModified || Date.now(), ordem: Date.now(), semanas, colunas: skus.map(([c]) => c) };
}

async function carregarArquivosIP(arquivos) {
  $('ip-erro').textContent = '';
  try {
    for (const a of arquivos) {
      const lido = await lerArquivoIP(a);
      // mesmo nome de arquivo: substitui o anterior
      estado.ip.arquivos = estado.ip.arquivos.filter((x) => x.nome !== lido.nome);
      estado.ip.arquivos.push(lido);
    }
    estado.ip.usar = true;
    $('ip-usar').checked = true;
    await reprocessarInfoprice();
  } catch (e) {
    console.error(e);
    $('ip-erro').textContent = 'Não foi possível ler o arquivo Infoprice: ' + (e.message || e);
  }
}

// junta os arquivos: mesmo SKU + mesma semana => vale o arquivo mais recente
function juntarSemanas() {
  const porColuna = new Map(); // coluna -> Map(data -> { v, rank })
  const rank = (a) => [a.modificado, a.ordem];
  const maisNovo = (x, y) => x[0] > y[0] || (x[0] === y[0] && x[1] >= y[1]);
  for (const a of estado.ip.arquivos) {
    const r = rank(a);
    for (const s of a.semanas) {
      for (const [col, v] of Object.entries(s.precos)) {
        if (!porColuna.has(col)) porColuna.set(col, new Map());
        const m = porColuna.get(col);
        const atual = m.get(s.data);
        if (!atual || maisNovo(r, atual.rank)) m.set(s.data, { v, rank: r, ano: s.ano, mes: s.mes });
      }
    }
  }
  return porColuna;
}

// semanal -> mensal: média simples das semanas de cada mês (índice do mês na base RM)
function precosMensais(porColuna) {
  const idxMes = new Map((estado.mesesObj || []).map((m, i) => [m.ano * 12 + m.mes - 1, i]));
  const mensal = new Map(); // coluna -> Map(índice do mês -> preço)
  for (const [col, semanas] of porColuna) {
    const soma = new Map();
    for (const s of semanas.values()) {
      const i = idxMes.get(s.ano * 12 + s.mes - 1);
      if (i === undefined) continue;
      const x = soma.get(i) || [0, 0];
      soma.set(i, [x[0] + s.v, x[1] + 1]);
    }
    mensal.set(col, new Map([...soma].map(([i, [t, n]]) => [i, t / n])));
  }
  return mensal;
}

// ----- sugestão automática -----
async function carregarCandidatos() {
  const linhas = await consultar(`SELECT d_apres AS apres, any_value(d_produto) AS produto, any_value(d_molecula) AS molecula,
      any_value(d_conc) AS conc, any_value(qtdnum) AS qtdnum, any_value(d_lab) AS lab, any_value(d_corp) AS corp
    FROM fato GROUP BY 1`);
  estado.ip.candidatos = linhas.map((c) => {
    const conc = lerConcentracao(c.conc);
    return {
      apres: c.apres, bProd: bigramas(String(c.produto || '').replace(/\s*\([^()]*\)\s*$/, '')), bMol: bigramas(c.molecula),
      conc: conc ? conc.valor : null, qtd: valido(c.qtdnum) ? c.qtdnum : null,
      fab: new Set(textoLimpo(`${c.lab} ${c.corp}`).split(/[^A-Z0-9]+/).filter((w) => w.length >= 3 && !PALAVRAS_IGNORADAS.has(w))),
    };
  });
  estado.ip.listaApres = [SEM_CORRESPONDENCIA, ...linhas.map((c) => c.apres).sort(ordemApresentacao)];
}

// nota de 0 a 100: nome (40) + molécula (15) + concentração (20) + quantidade (15) + fabricante (10)
function pontuar(ip, c) {
  let nome, mol;
  if (ip.bMarca) {
    nome = semelhanca(ip.bMarca, c.bProd);
    mol = semelhanca(ip.bMol, c.bMol);
  } else {
    // sem marca: compara a molécula com o produto e com a molécula da base
    nome = Math.max(semelhanca(ip.bMol, c.bProd), semelhanca(ip.bMol, c.bMol));
    mol = semelhanca(ip.bMol, c.bMol);
  }
  let pontos = 40 * nome + 15 * mol;
  if (ip.conc !== null && c.conc !== null && Math.abs(ip.conc - c.conc) < 1e-9) pontos += 20;
  if (ip.qtd !== null && c.qtd !== null && Math.abs(ip.qtd - c.qtd) < 1e-9) pontos += 15;
  for (const w of c.fab) if (ip.palavras.has(w)) { pontos += 10; break; }
  return pontos;
}

function sugerir(coluna) {
  const ip = analisarNomeIP(coluna);
  const notas = estado.ip.candidatos.map((c) => [pontuar(ip, c), c.apres]).sort((a, b) => b[0] - a[0]);
  const [melhor, segundo] = notas;
  if (!melhor) return { apres: '', confianca: 0, ranking: [] };
  let confianca = Math.round(melhor[0]);
  if (segundo && melhor[0] - segundo[0] < 3) confianca = Math.max(0, confianca - 15); // empate: ambíguo
  return {
    apres: confianca >= CONFIANCA_MINIMA ? melhor[1] : '',
    confianca,
    ranking: notas.slice(0, 8).map((n) => n[1]),
  };
}

// refaz o de-para (salvos primeiro, depois sugestões) e aplica a correção
async function reprocessarInfoprice() {
  const colunas = [...new Set(estado.ip.arquivos.flatMap((a) => a.colunas))];
  estado.ip.colunas = colunas;
  await carregarCandidatos();
  const salvo = lerDeparaSalvo();
  const existe = new Set(estado.ip.listaApres);
  const anterior = estado.ip.mapa;
  estado.ip.mapa = {};
  estado.ip.rankings = {};
  for (const col of colunas) {
    const sug = sugerir(col);
    estado.ip.rankings[col] = sug.ranking;
    const antes = anterior[col];
    if (antes && antes.status === 'manual' && (antes.apres === '' || existe.has(antes.apres))) estado.ip.mapa[col] = antes;
    else if (col in salvo && (salvo[col] === '' || existe.has(salvo[col]))) estado.ip.mapa[col] = { apres: salvo[col], confianca: sug.confianca, status: 'salvo' };
    else estado.ip.mapa[col] = { apres: sug.apres, confianca: sug.confianca, status: 'auto' };
  }
  desenharSecaoIP();
  await aplicarInfoprice();
}

// ----- aplicação da correção no banco de dados -----
// janelas de meses (índices) de cada período MAT-k / YTD-k
function indicesJanela(tipo, k) {
  const meses = estado.mesesObj || [];
  if (!meses.length) return [];
  const ultimo = meses[meses.length - 1];
  const r = [];
  meses.forEach((m, i) => {
    if (tipo === 'MAT') { const fim = ultimo.indice - 12 * k; if (m.indice > fim - 12 && m.indice <= fim) r.push(i); }
    else if (m.ano === ultimo.ano - k && m.mes <= ultimo.mes) r.push(i);
  });
  return r;
}

async function aplicarInfoprice() {
  const conn = estado.conn;
  const sets = estado.colunasRc.map((c) => `${c} = o.${c}`).join(', ');
  // 1) volta ao RC original da base RM
  if (estado.ip.aplicado) {
    await conn.query(`UPDATE fato SET ${sets} FROM rc_orig o WHERE fato.rid = o.rid`);
    estado.ip.aplicado = false;
  }
  estado.ip.corrigidos = new Map();
  const n = estado.meses.length;
  if (estado.ip.usar && n && estado.ip.arquivos.length) {
    // 2) preço mensal por apresentação (média das colunas Infoprice ligadas a ela)
    const mensal = precosMensais(juntarSemanas());
    const porApres = new Map();
    for (const [col, m] of Object.entries(estado.ip.mapa)) {
      if (!m.apres || !mensal.has(col)) continue;
      if (!porApres.has(m.apres)) porApres.set(m.apres, new Map());
      const alvo = porApres.get(m.apres);
      for (const [i, v] of mensal.get(col)) { const x = alvo.get(i) || [0, 0]; alvo.set(i, [x[0] + v, x[1] + 1]); }
    }
    if (porApres.size) {
      const linhas = [];
      for (const [apres, meses] of porApres) {
        const precos = Array.from({ length: n }, (_, i) => (meses.has(i) ? meses.get(i)[0] / meses.get(i)[1] : null));
        estado.ip.corrigidos.set(apres, new Set([...meses.keys()]));
        linhas.push(`(${sqlTexto(apres)}, ${precos.map((p) => (p === null ? 'NULL' : p)).join(', ')})`);
      }
      await conn.query(`CREATE OR REPLACE TABLE ip_wide (d_apres VARCHAR, ${Array.from({ length: n }, (_, i) => `p${i} DOUBLE`).join(', ')})`);
      await conn.query(`INSERT INTO ip_wide VALUES ${linhas.join(', ')}`);
      // 3) RCON do mês = preço Infoprice × unidades; MAT/YTD recebem a diferença dos meses corrigidos
      const novo = (i) => `CASE WHEN w.p${i} IS NOT NULL THEN w.p${i} * COALESCE(und_m${i}, 0) ELSE rc_m${i} END`;
      const delta = (i) => `CASE WHEN w.p${i} IS NOT NULL THEN w.p${i} * COALESCE(und_m${i}, 0) - COALESCE(rc_m${i}, 0) ELSE 0 END`;
      const partes = Array.from({ length: n }, (_, i) => `rc_m${i} = ${novo(i)}`);
      for (const p of estado.periodosRc) {
        const janela = indicesJanela(p.slice(0, 3), Number(p.slice(3)));
        if (janela.length) partes.push(`rc_${p} = COALESCE(rc_${p}, 0) + ${janela.map(delta).join(' + ')}`);
      }
      await conn.query(`UPDATE fato SET ${partes.join(', ')} FROM ip_wide w WHERE fato.d_apres = w.d_apres`);
      estado.ip.aplicado = true;
    }
  }
  // todas as páginas recalculam com o RC novo
  estado.analisePendente = estado.portPendente = estado.lancPendente = estado.lmapaPendente = true;
  estado.radarCache.clear();
  desenharResumoIP();
}

// ----- tela -----
function desenharSecaoIP() {
  const tem = estado.ip.arquivos.length > 0;
  $('ip-controles').hidden = !tem;
  if (!tem) { $('ip-depara').innerHTML = ''; desenharResumoIP(); return; }
  const linhas = estado.ip.colunas.map((col, i) => {
    const m = estado.ip.mapa[col];
    return `<tr data-i="${i}" class="${baixaConfianca(m) ? 'ip-baixa' : ''}">
      <td class="ip-col" title="${escaparHtml(col)}">${escaparHtml(col)}</td>
      <td><div class="dropdown" id="ip-dd-${i}"></div></td>
      <td class="ip-conf">${textoConfianca(m)}</td>
      <td class="ip-status">${textoStatus(m)}</td>
    </tr>`;
  }).join('');
  $('ip-depara').innerHTML = `<table class="tabela-ip">
    <thead><tr><th>Coluna Infoprice</th><th>SKU sugerido (Apresentacao Desc Longa)</th><th>Confiança</th><th>Status</th></tr></thead>
    <tbody>${linhas}</tbody></table>`;
  estado.ip.colunas.forEach((col, i) => {
    const sel = criarSeletorPreco(`ip-dd-${i}`, {
      unico: true, vazio: SEM_CORRESPONDENCIA,
      aoMudar: () => {
        const v = [...sel.valores][0];
        estado.ip.mapa[col] = { ...estado.ip.mapa[col], apres: v === SEM_CORRESPONDENCIA ? '' : v, status: 'manual' };
        salvarDepara();
        atualizarLinhaIP(i);
        clearTimeout(estado.ip.temporizador);
        estado.ip.temporizador = setTimeout(aplicarInfoprice, 400);
      },
    });
    // as melhores sugestões aparecem primeiro na lista
    const ranking = estado.ip.rankings[col] || [];
    sel.opcoes = [SEM_CORRESPONDENCIA, ...ranking, ...estado.ip.listaApres.slice(1).filter((a) => !ranking.includes(a))];
    sel.valores = new Set([estado.ip.mapa[col].apres || SEM_CORRESPONDENCIA]);
    sel.desenhar();
  });
}

function baixaConfianca(m) { return m.status === 'auto' && (m.confianca < CONFIANCA_BAIXA || !m.apres); }
function textoConfianca(m) {
  const nivel = m.confianca >= 85 ? 'alta' : m.confianca >= CONFIANCA_BAIXA ? 'média' : 'baixa';
  return `${m.confianca}% <small>(${nivel})</small>`;
}
function textoStatus(m) {
  if (m.status === 'manual') return m.apres ? 'Escolhido por você' : 'Sem correspondência (escolhido)';
  if (m.status === 'salvo') return m.apres ? 'De-para salvo' : 'Sem correspondência (salvo)';
  if (!m.apres) return '⚠ Sem correspondência — revisar';
  return m.confianca < CONFIANCA_BAIXA ? '⚠ Sugestão — revisar' : 'Sugestão automática';
}
function atualizarLinhaIP(i) {
  const tr = document.querySelector(`.tabela-ip tr[data-i="${i}"]`);
  const m = estado.ip.mapa[estado.ip.colunas[i]];
  tr.classList.toggle('ip-baixa', baixaConfianca(m));
  tr.querySelector('.ip-status').innerHTML = textoStatus(m);
  desenharResumoIP();
}

function desenharResumoIP() {
  const ip = estado.ip;
  if (!ip.arquivos.length) { $('ip-resumo').innerHTML = ''; return; }
  const datas = ip.arquivos.flatMap((a) => a.semanas.map((s) => s.data)).sort();
  const fmtData = (d) => d.split('-').reverse().join('/');
  const media = (lst) => { const v = lst.filter(valido); return v.length ? fmt0.format(v.reduce((a, b) => a + b, 0) / v.length) : '-'; };
  const arquivos = ip.arquivos.map((a) =>
    `<li><b>${escaparHtml(a.nome)}</b> — ${a.semanas.length} semanas, ${a.colunas.length} SKUs; amostra média: ${media(a.semanas.map((s) => s.lojas))} lojas, ${media(a.semanas.map((s) => s.redes))} redes</li>`).join('');
  const comCorresp = ip.colunas.filter((c) => ip.mapa[c] && ip.mapa[c].apres).length;
  const mesesFora = ip.aplicado ? '' : ' <span class="ip-off">(correção desligada)</span>';
  $('ip-resumo').innerHTML = `
    <ul class="ip-arquivos">${arquivos}</ul>
    <div class="ip-numeros">
      <span>Período coberto: <b>${fmtData(datas[0])}</b> a <b>${fmtData(datas[datas.length - 1])}</b></span>
      <span>SKUs com correspondência: <b>${comCorresp} / ${ip.colunas.length}</b></span>
      <span>Apresentações corrigidas: <b>${ip.corrigidos.size}</b>${mesesFora}</span>
    </div>`;
}

async function removerInfoprice() {
  estado.ip.arquivos = [];
  estado.ip.colunas = [];
  estado.ip.mapa = {};
  await aplicarInfoprice();
  desenharSecaoIP();
}

function exportarDepara() {
  const linhas = [['coluna_infoprice', 'sku_rm', 'status'],
    ...estado.ip.colunas.map((c) => [c, estado.ip.mapa[c].apres, estado.ip.mapa[c].status])];
  const csv = '﻿' + linhas.map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'de-para-infoprice.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importarDepara(arquivo) {
  let texto = await arquivo.text();
  if (texto.charCodeAt(0) === 0xFEFF) texto = texto.slice(1);
  const sep = (texto.split(/\r?\n/)[0].match(/;/g) || []).length ? ';' : ',';
  const linhas = lerCsv(texto, sep).filter((l) => l.length >= 2 && normalizar(l[0]) !== 'colunainfoprice');
  const salvo = lerDeparaSalvo();
  for (const [col, apres] of linhas) salvo[col] = apres === SEM_CORRESPONDENCIA ? '' : apres;
  try { localStorage.setItem(CHAVE_DEPARA, JSON.stringify(salvo)); } catch { /* sem armazenamento */ }
  // vale também para o que já está na tela
  for (const [col, apres] of linhas) {
    if (estado.ip.mapa[col]) estado.ip.mapa[col] = { ...estado.ip.mapa[col], apres: apres === SEM_CORRESPONDENCIA ? '' : apres, status: 'salvo' };
  }
  desenharSecaoIP();
  await aplicarInfoprice();
}

$('ip-arquivos').addEventListener('change', async (e) => {
  const arquivos = [...(e.target.files || [])];
  e.target.value = '';
  if (arquivos.length) await carregarArquivosIP(arquivos);
});
$('ip-exemplo').addEventListener('click', async () => {
  try {
    const resp = await fetch('exemplo_infoprice.csv');
    if (!resp.ok) throw new Error('exemplo_infoprice.csv não encontrado');
    await carregarArquivosIP([new File([await resp.blob()], 'exemplo_infoprice.csv', { lastModified: Date.now() })]);
  } catch (e) { $('ip-erro').textContent = 'Não foi possível abrir o exemplo: ' + e.message; }
});
$('ip-usar').addEventListener('change', (e) => { estado.ip.usar = e.target.checked; aplicarInfoprice(); });
$('ip-remover').addEventListener('click', removerInfoprice);
$('ip-exportar').addEventListener('click', exportarDepara);
$('ip-importar').addEventListener('change', async (e) => {
  const a = e.target.files && e.target.files[0];
  e.target.value = '';
  if (a) await importarDepara(a);
});

// =====================================================================
// Portfólio: matriz Linhas × Colunas em mapa de calor, com caixa "Leitura"
// e cópia como imagem. Respeita os filtros.
// =====================================================================
const CHAVE_LEITURA = 'dashboard-farma:leitura:';
const COR_CALOR_MIN = [0xEE, 0xF1, 0xF5]; // #EEF1F5
const COR_CALOR_MAX = [0x1F, 0x2A, 0x44]; // #1F2A44
const MAX_COLUNAS_PORT = 60; // segurança: acima disso o restante vira "Outros"
const COL_OUTROS = '__outros__';
const MEDIDAS_PORT = { rcd: 'RCD', und: 'UND', preco: 'Preço (RCD/UND)' };
estado.port = {
  dimsLinhas: [], expandidos: new Set(), selecao: null, ordem: { col: '__total', desc: true },
  exib: { topN: null, outros: false, auto80: false }, exibCol: { topN: null, outros: false },
  dados: null, linhas: [], colunas: [],
};
estado.portPendente = true;

const medidaPort = () => document.querySelector('#port-medida button.ativo').dataset.medida;
const periodoPort = () => periodoDe($('port-periodo').value);

function prepararPortfolio() {
  const P = estado.port;
  const tem = (k) => estado.dims.some((d) => d.key === k);
  P.dimsLinhas = tem('molecula') ? ['molecula'] : estado.dims.slice(0, 1).map((d) => d.key);
  P.expandidos = new Set();
  P.selecao = null;
  P.ordem = { col: '__total', desc: true };
  const base = estado.dims.map((d) => d.key);
  montarSuspenso('dd-linhas-port', P.dimsLinhas, base, () => {
    P.expandidos = new Set();
    atualizarPortfolio();
  });
  const sel = $('port-colunas');
  sel.innerHTML = base.map((k) => `<option value="${k}">${escaparHtml(rotuloDim(k))}</option>`).join('');
  sel.value = tem('forma') ? 'forma' : base[Math.min(1, base.length - 1)];
}

// Filtros + o que foi clicado na matriz (só para os KPIs)
function whereSelPort() {
  const base = clausulaWhere(null);
  const s = estado.port.selecao;
  if (!s) return base;
  return base ? `${base} AND ${s.cond}` : `WHERE ${s.cond}`;
}

async function atualizarPortfolio() {
  estado.portPendente = false;
  const P = estado.port;
  P.selecao = null;
  const per = periodoPort();
  const dims = P.dimsLinhas;
  const colDim = $('port-colunas').value;
  const grupos = dims.map((k, i) => `${exprDim(k)} AS g${i}`);
  const linhas = await consultar(`SELECT ${grupos.length ? grupos.join(', ') + ',' : ''}
      ${exprDim(colDim)} AS c, ${somaPeriodo('rcd', per.atual)} AS r, ${somaPeriodo('und', per.atual)} AS u
    FROM fato ${clausulaWhere(null)} GROUP BY ALL`);
  P.dados = { linhas, dims: [...dims], colDim, per };
  carregarLeitura();
  montarMatrizPort();
  atualizarKpisPort();
}

async function atualizarKpisPort() {
  $('kpis-port').innerHTML = htmlCards(await cardsPeriodo(periodoPort(), whereSelPort()));
}

// ----- árvore das linhas: cada nó guarda RCD e UND por coluna -----
function noPort(nome, nivel, caminho, valores) {
  return { nome, nivel, caminho, valores, filhos: new Map(), cols: new Map(), r: 0, u: 0 };
}
function somarNoPort(no, c, r, u) {
  no.r += r; no.u += u;
  const cel = no.cols.get(c) || { r: 0, u: 0 };
  cel.r += r; cel.u += u;
  no.cols.set(c, cel);
}
function juntarNoPort(destino, origem) {
  origem.cols.forEach((v, c) => somarNoPort(destino, c, v.r, v.u));
}
// valor da medida: RCD, UND ou preço (RCD ÷ UND)
function valorPort(o, med) {
  if (!o) return null;
  if (med === 'preco') return o.u > 0 ? o.r / o.u : null;
  return med === 'rcd' ? o.r : o.u;
}

function montarMatrizPort() {
  const P = estado.port;
  if (!P.dados) return;
  const { linhas, dims } = P.dados;
  const raiz = noPort('Total', -1, '', []);
  for (const l of linhas) {
    const r = l.r || 0, u = l.u || 0;
    somarNoPort(raiz, l.c, r, u);
    let no = raiz;
    dims.forEach((_, i) => {
      const v = l['g' + i];
      let filho = no.filhos.get(v);
      if (!filho) { filho = noPort(v, i, no.caminho + SEP + v, [...no.valores, v]); no.filhos.set(v, filho); }
      somarNoPort(filho, l.c, r, u);
      no = filho;
    });
  }
  P.raiz = raiz;
  desenharMatrizPort();
}

// Colunas: ordenadas pelo total (desc.); Top N colunas + "Outros" sempre por último
function colunasPort(raiz, med) {
  const rank = med === 'preco' ? 'rcd' : med; // no Preço, a ordem/Top N segue o RCD
  const todas = [...raiz.cols.entries()].map(([c, v]) => ({ c, v: valorPort(v, rank) || 0 }))
    .sort((a, b) => b.v - a.v);
  const { topN, outros } = estado.port.exibCol;
  let n = topN ? Math.min(topN, todas.length) : todas.length;
  let agrupar = !!topN && outros;
  let nota = '';
  if (n > MAX_COLUNAS_PORT) { n = MAX_COLUNAS_PORT; agrupar = true; nota = `Mostrando as ${MAX_COLUNAS_PORT} maiores colunas; as demais estão em "Outros".`; }
  const manter = todas.slice(0, n).map((x) => ({ chave: x.c, nome: x.c }));
  const resto = todas.slice(n).map((x) => x.c);
  if (agrupar && resto.length) manter.push({ chave: COL_OUTROS, nome: 'Outros', membros: resto });
  else if (resto.length) nota = `${inteiro(resto.length)} colunas fora do Top N não aparecem (o Total considera todas).`;
  return { colunas: manter, nota };
}
// RCD/UND de um nó numa coluna (a coluna "Outros" soma as escondidas)
function celulaPort(no, col) {
  if (col.chave !== COL_OUTROS) return no.cols.get(col.chave) || null;
  const s = { r: 0, u: 0 };
  for (const c of col.membros) { const v = no.cols.get(c); if (v) { s.r += v.r; s.u += v.u; } }
  return s;
}

function formatoPort(max, med, modo) {
  if (modo !== 'valores') return { div: 1, sufixo: '', fmt: (v) => fmt1.format(v * 100) + '%' };
  if (med === 'preco') return { div: 1, sufixo: 'R$/UND', fmt: (v) => fmt2.format(v) };
  let u = $('port-unidade').value;
  if (u === 'auto') u = max >= 1e6 ? 'mi' : max >= 1e3 ? 'mil' : '';
  const div = u === 'mi' ? 1e6 : u === 'mil' ? 1e3 : 1;
  const sufixo = u === 'mi' ? 'Mi' : u === 'mil' ? 'Mil' : (med === 'rcd' ? 'R$' : 'UND');
  return { div, sufixo, fmt: div > 1 ? (v) => fmt2.format(v / div) : (v) => fmt0.format(v) };
}

function corCalor(t) {
  const c = COR_CALOR_MIN.map((a, i) => Math.round(a + (COR_CALOR_MAX[i] - a) * t));
  return `rgb(${c.join(',')})`;
}

function desenharMatrizPort() {
  const P = estado.port;
  if (!P.raiz) return;
  const { dims, colDim, per } = P.dados;
  const raiz = P.raiz;
  const med = medidaPort();
  const modo = med === 'preco' ? 'valores' : $('port-mostrar').value;
  $('port-mostrar').disabled = med === 'preco';
  const escopo = $('port-intensidade').value;
  const { colunas, nota: notaCol } = colunasPort(raiz, med);
  P.colunas = colunas;
  const rank = med === 'preco' ? 'rcd' : med;
  const totalGeral = valorPort(raiz, med);
  const totColuna = new Map(colunas.map((c) => [c.chave, celulaPort(raiz, c)]));

  // valor exibido conforme "Mostrar como"
  const exibido = (no, cel, col) => {
    const v = valorPort(cel, med);
    if (!valido(v) || v === 0) return null;
    if (modo === 'linha') return divisao(v, valorPort(no, med));
    if (modo === 'coluna') return divisao(v, valorPort(totColuna.get(col.chave), med));
    if (modo === 'total') return divisao(v, totalGeral);
    return v;
  };
  const exibidoTotal = (no) => {
    const v = valorPort(no, med);
    if (!valido(v) || v === 0) return null;
    if (modo === 'linha') return 1;
    if (modo === 'coluna' || modo === 'total') return divisao(v, totalGeral);
    return v;
  };

  // linhas visíveis: Top N / Outros / 80%, ordenação e +/-
  const { col: ordCol, desc } = P.ordem;
  const chaveOrdem = (no) => {
    if (ordCol === '__total') return valorPort(no, med);
    const col = colunas.find((c) => 'c:' + c.chave === ordCol);
    return col ? valorPort(celulaPort(no, col), med) : null;
  };
  const visiveis = [];
  let escondidos = 0;
  let cortou = false;
  const percorrer = (no) => {
    const filhos = [...no.filhos.values()];
    filhos.forEach((f) => { f.rank = valorPort(f, rank) || 0; });
    // cor fixa de cada item: posição pelo total (como nos gráficos das outras páginas)
    [...filhos].sort((a, b) => b.rank - a.rank).forEach((f, i) => { f.cor = CORES[i % CORES.length]; });
    const regra = aplicarExibicao(filhos, P.exib, 'rank');
    escondidos += regra.escondidos;
    const lista = regra.manter.sort((a, b) => {
      if (ordCol === '__nome') return (desc ? -1 : 1) * String(a.nome).localeCompare(String(b.nome), 'pt-BR', { numeric: true });
      const va = chaveOrdem(a), vb = chaveOrdem(b);
      const xa = valido(va) ? va : -Infinity, xb = valido(vb) ? vb : -Infinity;
      return desc ? xb - xa : xa - xb;
    });
    if (regra.outros.length) {
      const outros = noPort('Outros', no.nivel + 1, no.caminho + SEP + '__outros__', no.valores);
      outros.ehOutros = true;
      outros.membros = regra.outros.map((f) => f.nome);
      outros.cor = COR_OUTROS;
      for (const f of regra.outros) juntarNoPort(outros, f);
      lista.push(outros);
    }
    for (const f of lista) {
      if (visiveis.length >= MAX_LINHAS_TABELA) { cortou = true; return; }
      visiveis.push(f);
      if (!f.ehOutros && f.nivel < dims.length - 1 && P.expandidos.has(f.caminho)) percorrer(f);
    }
  };
  if (dims.length) percorrer(raiz);
  else visiveis.push(Object.assign(raiz, { nivel: 0, nome: 'Total', cor: CORES[0] }));
  P.linhas = visiveis;

  // valores exibidos e faixa do mapa de calor (tabela toda / por linha / por coluna, por nível)
  const grade = visiveis.map((no) => colunas.map((c) => exibido(no, celulaPort(no, c), c)));
  const faixas = new Map();
  const chaveFaixa = (i, j) => (escopo === 'linha' ? 'l' + i : escopo === 'coluna' ? `c${j}|${visiveis[i].nivel}` : 'n' + visiveis[i].nivel);
  grade.forEach((lin, i) => lin.forEach((v, j) => {
    if (!valido(v)) return;
    const k = chaveFaixa(i, j);
    const f = faixas.get(k) || { min: Infinity, max: -Infinity };
    f.min = Math.min(f.min, v); f.max = Math.max(f.max, v);
    faixas.set(k, f);
  }));
  const maxAbs = Math.max(0, ...grade.flat().filter(valido), ...visiveis.map((no) => exibidoTotal(no) || 0));
  const fmtP = formatoPort(maxAbs, med, modo);

  // título e rótulos
  const nomeLinhas = dims.length ? dims.map(rotuloDim).join(' › ') : '(sem linhas)';
  const unidade = modo === 'linha' ? '% da linha' : modo === 'coluna' ? '% da coluna' : modo === 'total' ? '% do total' : fmtP.sufixo;
  $('port-titulo').textContent = `${MEDIDAS_PORT[med]} ${per.rot} — ${nomeLinhas} × ${rotuloDim(colDim)} (${unidade})`;

  const s = P.selecao;
  const seta = (id) => (ordCol === id ? (desc ? ' ▼' : ' ▲') : '');
  const ordenar = (id) => `<span class="port-ordenar" data-ordem="${id}" title="Ordenar">⇅</span>`;
  const comMS = med !== 'preco';
  const cab = `<thead><tr>
      <th class="port-canto" data-ordem="__nome">${escaparHtml(nomeLinhas)}${seta('__nome')}</th>
      ${colunas.map((c, j) => `<th class="port-col${s && s.col === c.chave && s.tipo !== 'linha' ? ' port-sel' : ''}" data-j="${j}" title="${escaparHtml(c.nome)}">
        <span class="port-col-nome">${escaparHtml(c.nome)}</span>${seta('c:' + c.chave)}${ordenar('c:' + c.chave)}</th>`).join('')}
      <th class="port-tot-cab" data-ordem="__total">Total${seta('__total')}</th>
      ${comMS ? '<th class="port-tot-cab">MS%</th>' : ''}
    </tr></thead>`;

  const fmtCel = (v) => (valido(v) ? fmtP.fmt(v) : '');
  const dica = (no, cel, col) => {
    if (!cel || !(cel.r || cel.u)) return '';
    const base = med === 'preco' ? 'rcd' : med;
    const v = valorPort(cel, base);
    const linhasD = [
      `${no.nome} × ${col.nome}`,
      `${MEDIDAS_PORT[med]}: ${med === 'preco' ? reais(valorPort(cel, 'preco')) : inteiro(valorPort(cel, med))}`,
      `% da linha: ${percentual(divisao(v, valorPort(no, base)))}`,
      `% da coluna: ${percentual(divisao(v, valorPort(totColuna.get(col.chave), base)))}`,
      `% do total: ${percentual(divisao(v, valorPort(raiz, base)))}`,
      `RCD/UND: ${reais(valorPort(cel, 'preco'))}`,
    ];
    if (med === 'preco') linhasD.splice(2, 0, `RCD: ${inteiro(cel.r)} · UND: ${inteiro(cel.u)}`);
    return escaparHtml(linhasD.join('\n'));
  };
  const corpo = '<tbody>' + visiveis.map((no, i) => {
    const podeAbrir = !no.ehOutros && no.nivel < dims.length - 1;
    const aberto = P.expandidos.has(no.caminho);
    const botao = podeAbrir
      ? `<button class="btn-exp" data-i="${i}" title="${aberto ? 'Recolher' : 'Expandir'}">${aberto ? '−' : '+'}</button>`
      : '<span class="btn-exp-vazio"></span>';
    const linhaSel = s && s.tipo !== 'coluna' && s.caminho === no.caminho;
    const celulas = colunas.map((c, j) => {
      const v = grade[i][j];
      const cel = celulaPort(no, c);
      const selec = s && s.tipo === 'celula' && s.caminho === no.caminho && s.col === c.chave ? ' port-sel' : '';
      if (!valido(v)) return `<td class="port-cel port-vazia${selec}" data-i="${i}" data-j="${j}"></td>`;
      const f = faixas.get(chaveFaixa(i, j));
      const t = f.max > f.min ? (v - f.min) / (f.max - f.min) : 1;
      return `<td class="port-cel${selec}" data-i="${i}" data-j="${j}" title="${dica(no, cel, c)}"
        style="background:${corCalor(t)};color:${t > 0.45 ? '#FFFFFF' : '#1F2A44'}">${fmtCel(v)}</td>`;
    }).join('');
    const tot = exibidoTotal(no);
    return `<tr class="nivel-${Math.min(no.nivel, 3)}${no.ehOutros ? ' linha-outros' : ''}">
      <td class="port-nome${linhaSel ? ' port-sel' : ''}" data-i="${i}" style="padding-left:${8 + no.nivel * 18}px">${botao}<span class="port-quad" style="background:${no.cor}"></span>${escaparHtml(no.nome)}</td>
      ${celulas}
      <td class="port-tot">${fmtCel(tot)}</td>
      ${comMS ? `<td class="port-tot">${percentual(divisao(valorPort(no, med), totalGeral))}</td>` : ''}</tr>`;
  }).join('') + '</tbody>';
  const rodape = `<tfoot><tr><td>Total</td>
    ${colunas.map((c) => {
      const cel = totColuna.get(c.chave);
      const v = valorPort(cel, med);
      const x = !valido(v) || v === 0 ? null : modo === 'linha' ? divisao(v, totalGeral) : modo === 'coluna' ? 1 : modo === 'total' ? divisao(v, totalGeral) : v;
      return `<td>${fmtCel(x)}</td>`;
    }).join('')}
    <td>${fmtCel(modo === 'valores' ? totalGeral : 1)}</td>${comMS ? `<td>${percentual(totalGeral ? 1 : null)}</td>` : ''}</tr></tfoot>`;
  $('tabela-port').innerHTML = cab + corpo + rodape;

  $('btn-expandir-port').hidden = $('btn-recolher-port').hidden = dims.length < 2;
  $('btn-limpar-selecao-port').hidden = !s;
  $('dica-selecao-port').textContent = s
    ? `Cards filtrados por: ${s.rotulo}.`
    : 'Clique numa célula, no nome de uma linha ou no cabeçalho de uma coluna para filtrar os cards. ⇅ no cabeçalho reordena as linhas.';
  const notas = [];
  if (notaCol) notas.push(notaCol);
  if (cortou) notas.push(`Mostrando as primeiras ${inteiro(MAX_LINHAS_TABELA)} linhas.`);
  if (escondidos) notas.push(`${inteiro(escondidos)} linhas fora do Top N não aparecem (o Total considera todas).`);
  if (med === 'preco') notas.push('Preço = RCD ÷ UND de cada combinação; o Total é o preço médio ponderado.');
  $('nota-port').textContent = notas.join(' ');
  desenharRodapePort();
}

// rodapé: fonte e meses do período
function desenharRodapePort() {
  const per = periodoPort();
  let ini = '', fim = '';
  const j = per.atual.startsWith('YTD') ? indicesJanela('YTD', 0) : indicesJanela('MAT', Number(per.atual.slice(3)));
  if (j.length) { ini = estado.meses[j[0]]; fim = estado.meses[j[j.length - 1]]; }
  $('port-fonte').textContent = `Fonte: ${estado.nomeArquivo || '-'} · ${per.rot} = ${ini || '?'} a ${fim || '?'}`;
}

// ----- clique: célula, linha ou coluna filtra os KPIs -----
function condColunaPort(col) {
  const e = exprDim(estado.port.dados.colDim);
  return col.chave === COL_OUTROS ? `${e} IN (${col.membros.map(sqlTexto).join(', ')})` : `${e} = ${sqlTexto(col.chave)}`;
}
function selecionarPort(nova) {
  const P = estado.port;
  const igual = P.selecao && nova && P.selecao.tipo === nova.tipo && P.selecao.caminho === nova.caminho && P.selecao.col === nova.col;
  P.selecao = igual ? null : nova;
  desenharMatrizPort();
  atualizarKpisPort();
}
$('tabela-port').addEventListener('click', (e) => {
  const P = estado.port;
  const botao = e.target.closest('.btn-exp');
  if (botao) {
    const { caminho } = P.linhas[Number(botao.dataset.i)];
    if (P.expandidos.has(caminho)) P.expandidos.delete(caminho); else P.expandidos.add(caminho);
    desenharMatrizPort();
    return;
  }
  const ord = e.target.closest('[data-ordem]');
  if (ord) {
    const col = ord.dataset.ordem;
    P.ordem = P.ordem.col === col ? { col, desc: !P.ordem.desc } : { col, desc: col !== '__nome' };
    desenharMatrizPort();
    return;
  }
  const th = e.target.closest('th.port-col');
  if (th) {
    const col = P.colunas[Number(th.dataset.j)];
    selecionarPort({ tipo: 'coluna', caminho: null, col: col.chave, cond: condColunaPort(col), rotulo: col.nome });
    return;
  }
  const nome = e.target.closest('td.port-nome');
  if (nome) {
    const no = P.linhas[Number(nome.dataset.i)];
    selecionarPort({ tipo: 'linha', caminho: no.caminho, col: null, cond: condicaoLinha(no, P.dados.dims), rotulo: no.nome });
    return;
  }
  const td = e.target.closest('td.port-cel');
  if (td && !td.classList.contains('port-vazia')) {
    const no = P.linhas[Number(td.dataset.i)];
    const col = P.colunas[Number(td.dataset.j)];
    selecionarPort({
      tipo: 'celula', caminho: no.caminho, col: col.chave, rotulo: `${no.nome} × ${col.nome}`,
      cond: `(${condicaoLinha(no, P.dados.dims)} AND ${condColunaPort(col)})`,
    });
  }
});

// ----- Leitura: texto livre guardado no navegador por combinação -----
function chaveLeitura() {
  const P = estado.port;
  return CHAVE_LEITURA + [P.dimsLinhas.join('>'), $('port-colunas').value, medidaPort(), $('port-periodo').value].join('|');
}
function carregarLeitura() {
  let texto = '';
  try { texto = localStorage.getItem(chaveLeitura()) || ''; } catch { /* sem armazenamento */ }
  $('port-leitura').value = texto;
}
$('port-leitura').addEventListener('input', () => {
  try {
    const v = $('port-leitura').value;
    if (v) localStorage.setItem(chaveLeitura(), v); else localStorage.removeItem(chaveLeitura());
  } catch { /* sem armazenamento */ }
});

// ----- Exibição e controles -----
function lerExibicaoPort() {
  const P = estado.port;
  const n = parseInt($('port-topn').value, 10);
  const auto80 = $('port-80').checked;
  P.exib = { topN: Number.isFinite(n) && n > 0 ? n : null, outros: $('port-outros').checked, auto80 };
  $('port-topn').disabled = auto80;
  $('port-outros').disabled = auto80;
  const nc = parseInt($('port-topn-col').value, 10);
  P.exibCol = { topN: Number.isFinite(nc) && nc > 0 ? nc : null, outros: $('port-outros-col').checked };
  // linhas/colunas "Outros" mudam de conteúdo: a seleção deixa de valer
  if (P.selecao) { P.selecao = null; atualizarKpisPort(); }
  desenharMatrizPort();
}
['port-topn', 'port-topn-col'].forEach((id) => $(id).addEventListener('input', lerExibicaoPort));
['port-outros', 'port-80', 'port-outros-col'].forEach((id) => $(id).addEventListener('change', lerExibicaoPort));
['port-colunas', 'port-periodo'].forEach((id) => $(id).addEventListener('change', atualizarPortfolio));
['port-mostrar', 'port-unidade', 'port-intensidade'].forEach((id) => $(id).addEventListener('change', desenharMatrizPort));
document.querySelectorAll('#port-medida button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#port-medida button').forEach((x) => x.classList.toggle('ativo', x === b));
  carregarLeitura();
  desenharMatrizPort();
}));
$('btn-expandir-port').addEventListener('click', () => {
  const P = estado.port;
  const abrir = (no) => no.filhos.forEach((f) => {
    if (f.nivel < P.dados.dims.length - 1) { P.expandidos.add(f.caminho); abrir(f); }
  });
  if (P.raiz) abrir(P.raiz);
  desenharMatrizPort();
});
$('btn-recolher-port').addEventListener('click', () => { estado.port.expandidos = new Set(); desenharMatrizPort(); });
$('btn-limpar-selecao-port').addEventListener('click', () => selecionarPort(null));

// =====================================================================
// Lançamentos Mercado: só os produtos lançados no período escolhido,
// com eixo em calendário ou alinhado no mês de lançamento (Mês 1).
// Respeita os filtros da página Filtros.
// =====================================================================
const LANC = '__lanc'; // dimensão "Lançamento" (apresentação ou marca, conforme o Nível)
const CAMPOS_LANC = ['rA', 'uA', 'pfA', 'rcA', 'r12', 'u12', 'mat0', 'rY0', 'rY1', 'rY2', 'uY0', 'uY1', 'uY2'];
const COR_MEDIA = '#000000';
estado.lanc = {
  dimsGrafico: [LANC], dimsTabela: [LANC], expandidos: new Set(), selecao: new Map(), ocultas: new Set(),
  ordem: { col: 'ar0', desc: true }, exib: { topN: null, outros: false, auto80: false },
  dados: null, calc: null, tabela: null, linhas: [],
};
estado.lancPendente = true;

const rotuloDimLanc = (k) => (k === LANC ? 'Lançamento' : k === '__fprev' ? 'Faixa prevista' : k === '__freal' ? 'Faixa real' : rotuloDim(k));
const valorLanc = (it, k) => (k === LANC ? it.unidade
  : k === '__fprev' ? nomeFaixaCod(it.fp ?? -2, 'Sem previsão') : k === '__freal' ? nomeFaixaCod(it.fr ?? -2, 'Sem previsão') : it.d[k]);
// rótulo de um mês da linha do tempo
const rotuloTempo = (t) => estado.meses[t] ?? '-';

function prepararLanc() {
  const L = estado.lanc;
  L.dimsGrafico = [LANC];
  L.dimsTabela = [LANC];
  L.expandidos = new Set();
  L.selecao = new Map();
  L.ocultas = new Set();
  L.ordem = { col: 'ar0', desc: true };
  estado.radarCache.clear(); // base nova
  const opcoes = estado.meses.map((m, i) => `<option value="${i}">${m}</option>`).join('');
  $('lanc-ini').innerHTML = opcoes;
  $('lanc-fim').innerHTML = opcoes;
  const N = estado.meses.length;
  $('lanc-ini').value = String(N > 12 ? 12 : 0); // padrão: a partir do 13º mês da base (regra de lançamento)
  $('lanc-fim').value = String(Math.max(0, N - 1));
  renderizarSeletoresLanc();
}

function renderizarSeletoresLanc() {
  const L = estado.lanc;
  const base = estado.dims.map((d) => d.key);
  montarSuspenso('dd-grafico-lanc', L.dimsGrafico, [LANC, ...base], desenharGraficosLanc, rotuloDimLanc);
  montarSuspenso('dd-tabela-lanc', L.dimsTabela, [LANC, ...base], () => {
    L.expandidos = new Set();
    const tinha = L.selecao.size > 0;
    L.selecao.clear();
    montarTabelaLanc();
    if (tinha) { atualizarKpisLanc(); desenharGraficosLanc(); }
  }, rotuloDimLanc);
}

// Busca na base os SKUs lançados no período (com os valores de todos os meses).
// Usada pelas páginas Lançamentos Mercado e Lançamentos Mapa.
// Critério de lançamento ("Considerar data de"):
//  'regra' (padrão) = sem demanda (unidades) nos 12 primeiros meses da base, com demanda em algum mês a partir
//                     do 13º e ainda com demanda hoje (último mês com dados): não foi descontinuado;
//  'venda' = primeiro mês com unidades > 0 (vendendo já no 1º mês da base = lançado antes: fica de fora);
//  'cad'   = data de cadastro (Lancamento Apresentacao).
// No nível Produto/Marca a regra vale para a marca inteira (somando as apresentações).
function exprMesLancSku(modo) {
  const N = estado.meses.length;
  const primeiraVenda = (inicio) => `COALESCE(${estado.meses.map((_, i) => `CASE WHEN und_m${i} > 0 THEN ${i === 0 && inicio ? -1 : i} END`).join(', ')})`;
  const lancSku = modo === 'cad' ? `lanc_cad - ${estado.mesesObj[0].indice}` : primeiraVenda(modo === 'venda');
  // colunas auxiliares da regra: unidades nos 12 primeiros meses e no último mês com dados
  const ult = ((estado.janelaPreco && estado.janelaPreco.indices) || []).slice(-1)[0] ?? N - 1;
  const ini12 = Array.from({ length: Math.min(12, N) }, (_, i) => `COALESCE(und_m${i}, 0)`).join(' + ') || '0';
  const colunas = `(${ini12}) AS u_ini12, COALESCE(und_m${ult}, 0) AS u_ult`;
  const regra = modo === 'regra';
  return {
    lancSku, colunas, regra, ult, ultimoMes: estado.meses[ult],
    vendaBase: primeiraVenda(false), // 1º mês com unidades > 0 (0 = já vendia no 1º mês da base)
    // histórico do Radar: a mesma regra, sem exigir demanda no último mês (entram os descontinuados)
    condHist: regra ? 'SUM(u_ini12) = 0' : 'TRUE',
    // condição da regra, por unidade (produto ou apresentação): agregada (GROUP BY) ou janela (OVER)
    cond: (soma) => (regra ? `(SUM(u_ini12) ${soma} = 0 AND SUM(u_ult) ${soma} > 0)` : 'TRUE'),
  };
}
const descricaoCriterioLanc = (modo) => (modo === 'regra'
  ? 'sem demanda nos 12 primeiros meses da base, com demanda a partir do 13º e ainda com demanda no último mês'
  : modo === 'venda' ? '1º mês com venda' : 'data de cadastro');

async function buscarLancamentos({ modo, marca, ini, fim, aoCorrigirFim, semFiltro = false }) {
  const N = estado.meses.length;
  if (!Number.isFinite(fim)) fim = N - 1;
  if (ini > fim) { fim = ini; if (aoCorrigirFim) aoCorrigirFim(fim); }
  const crit = exprMesLancSku(modo);
  const unidade = marca ? 'd_produto' : 'd_apres';
  const dims = estado.dims.map((d) => `d_${d.key} AS "k_${d.key}"`);
  const valores = [];
  const mercado = [];
  for (let t = 0; t < N; t++) {
    for (const m of ['rcd', 'und', 'pf', 'rc']) valores.push(`${m}_m${t} AS ${m}_${t}`);
    mercado.push(`SUM(und_m${t}) AS u_${t}`, `SUM(rcd_m${t}) AS r_${t}`);
  }
  const where = semFiltro ? '' : clausulaWhere(null); // semFiltro: mercado inteiro (classificação do Radar)
  const [linhas, [merc]] = await Promise.all([
    consultar(`WITH b AS (
        SELECT *, ${crit.lancSku} AS l_sku, ${unidade} AS unidade, ${crit.colunas} FROM fato ${where}
      ), u AS (SELECT *, min(l_sku) OVER w AS l_lanc, ${crit.cond('OVER w')} AS e_lanc FROM b WINDOW w AS (PARTITION BY unidade))
      SELECT unidade, l_lanc, sku, d_produto AS m_marca, COALESCE(rcd_MAT0, 0) AS mat0, COALESCE(und_MAT0, 0) AS umat0,
        ${dims.join(', ')}, ${valores.join(', ')}
      FROM u WHERE l_lanc BETWEEN ${ini} AND ${fim} AND e_lanc`),
    consultar(`SELECT SUM(rcd_MAT0) AS rmat, ${mercado.join(', ')} FROM fato ${where}`),
  ]);
  const chaves = estado.dims.map((d) => d.key);
  const itens = linhas.map((l) => {
    const it = { unidade: l.unidade, L: l.l_lanc, sku: l.sku, marca: l.m_marca, mat0: l.mat0, umat0: l.umat0, d: {}, r: [], u: [], p: [], c: [] };
    for (const k of chaves) it.d[k] = l['k_' + k];
    for (let t = 0; t < N; t++) {
      it.r.push(l['rcd_' + t] || 0); it.u.push(l['und_' + t] || 0);
      it.p.push(l['pf_' + t] || 0); it.c.push(l['rc_' + t] || 0);
    }
    return it;
  });
  return {
    itens, N, rmat: merc.rmat,
    mercadoU: Array.from({ length: N }, (_, t) => merc['u_' + t] || 0),
    mercadoR: Array.from({ length: N }, (_, t) => merc['r_' + t] || 0),
  };
}

async function atualizarLanc() {
  estado.lancPendente = false;
  const L = estado.lanc;
  L.selecao.clear();
  if (!estado.meses.length) {
    L.dados = null;
    $('nota-tabela-lanc').textContent = 'A base não tem colunas mensais: não dá para identificar lançamentos.';
    return;
  }
  L.dados = await buscarLancamentos({
    modo: $('lanc-data').value, marca: $('lanc-nivel').value === 'marca',
    ini: Number($('lanc-ini').value) || 0, fim: Number($('lanc-fim').value),
    aoCorrigirFim: (f) => { $('lanc-fim').value = String(f); },
  });
  await prepararFaixas(L.dados, $('lanc-data').value, $('lanc-nivel').value === 'marca');
  await aplicarRadar(L.dados, $('lanc-data').value, $('lanc-nivel').value === 'marca', visaoRadar());
  calcularLanc();
  desenharLancTudo();
  mostrarResumoRadar();
}

// Eixo e métricas no horizonte (sem consultar a base de novo)
function calcularLanc() {
  const L = estado.lanc;
  if (!L.dados) { L.calc = null; return; }
  const { itens, N } = L.dados;
  const H = Number($('lanc-horizonte').value) || 12;
  const alinhado = $('lanc-eixo').value === 'alinhado';
  const inicio = itens.length ? Math.min(...itens.map((it) => it.L)) : 0; // Calendário: lançamento mais antigo
  const posicoes = alinhado ? H : Math.max(0, Math.min(H, N - inicio));
  const rotulos = Array.from({ length: posicoes }, (_, k) => (alinhado ? `Mês ${k + 1}` : rotuloTempo(inicio + k)));
  const tempo = (it, k) => (alinhado ? it.L + k : inicio + k); // mês da base na posição k do eixo
  for (const it of itens) {
    it.pos = []; // posição do eixo -> mês da base (null = sem dado: antes do lançamento ou depois da base)
    for (const c of ['rA', 'uA', 'pfA', 'rcA']) it[c] = 0;
    for (let k = 0; k < posicoes; k++) {
      const t = tempo(it, k);
      const ok = t >= it.L && t < N; // os SKUs param no último mês da base
      it.pos.push(ok ? t : null);
      if (!ok) continue;
      it.rA += it.r[t]; it.uA += it.u[t]; it.pfA += it.p[t]; it.rcA += it.c[t];
    }
    const t12 = it.L + 11;
    it.t12 = t12 < N ? t12 : null;
    it.r12 = it.t12 !== null ? it.r[t12] : 0;
    it.u12 = it.t12 !== null ? it.u[t12] : 0;
    it.info = { L: it.L, t12: it.t12 };
  }
  // Ano 1 = Meses 1–12 desde o lançamento, Ano 2 = 13–24, Ano 3 = 25–36 (quantos o Horizonte pedir).
  // O mercado de cada ano é somado nos MESMOS meses do calendário daquele ano do lançamento.
  const nAnos = Math.round(H / 12);
  const { mercadoR, mercadoU } = L.dados;
  for (const it of itens) {
    it.info.anos = [];
    for (let a = 0; a < 3; a++) {
      let r = 0, u = 0, meses = 0, mR = 0, mU = 0;
      for (let j = 0; j < 12 && a < nAnos; j++) {
        const t = it.L + 12 * a + j;
        if (t >= N) break;
        meses++; r += it.r[t]; u += it.u[t]; mR += mercadoR[t]; mU += mercadoU[t];
      }
      it['rY' + a] = r; it['uY' + a] = u;
      it.info.anos.push({ meses, mR, mU });
    }
  }
  L.calc = { H, alinhado, inicio, posicoes, rotulos, nAnos };
}

function itensSelecionadosLanc() {
  const L = estado.lanc;
  if (!L.dados) return [];
  if (!L.selecao.size) return L.dados.itens;
  const conds = [...L.selecao.values()];
  return L.dados.itens.filter((it) => conds.some((f) => f(it)));
}

function desenharLancTudo() {
  if (!estado.lanc.dados) return;
  atualizarKpisLanc();
  desenharGraficosLanc();
  montarTabelaLanc();
  if (visaoRadar()) desenharRadar();
}

// ----- KPIs -----
function atualizarKpisLanc() {
  const L = estado.lanc;
  if (!L.calc) return;
  const itens = itensSelecionadosLanc();
  const unidades = new Map();
  let rA = 0, uA = 0, mat = 0, u12 = 0;
  for (const it of itens) {
    unidades.set(it.unidade, it.info);
    rA += it.rA; uA += it.uA; mat += it.mat0; u12 += it.u12;
  }
  const com12 = [...unidades.values()].filter((i) => i.t12 !== null).length;
  const H = L.calc.H;
  const cards = [
    ['kpi-cont', 'Nº de lançamentos', inteiro(unidades.size)],
    ['kpi-rcd', `RCD acumulado (${H} meses)`, abreviar(rA)],
    ['kpi-und', `UND acumulado (${H} meses)`, abreviar(uA)],
    ['kpi-rcd', 'Lançamentos no RCD MAT do mercado', percentual(divisao(mat, L.dados.rmat))],
    ['kpi-und', 'Média de UND no Mês 12 por lançamento',
      `${com12 ? abreviar(u12 / com12) : '-'} <small>${com12} de ${unidades.size} com 12 meses</small>`],
  ];
  $('kpis-lanc').innerHTML = cards.map(([cls, rotulo, valor]) =>
    `<div class="kpi ${cls}"><div class="kpi-rotulo">${rotulo}</div><div class="kpi-valor">${valor}</div></div>`).join('');
}

// ----- Gráficos -----
// soma os valores de vários itens em cada posição do eixo (null onde nenhum tem dado)
function somarPosicoes(itens, campo, n) {
  const v = new Array(n).fill(null);
  for (const it of itens) {
    it.pos.forEach((t, k) => { if (t !== null) v[k] = (v[k] || 0) + it[campo][t]; });
  }
  return v;
}
function acumular(v) {
  let s = 0;
  return v.map((x) => (x === null ? null : (s += x)));
}

function desenharGraficosLanc() {
  const L = estado.lanc;
  if (!L.calc) return;
  const { posicoes, rotulos, alinhado } = L.calc;
  const acum = $('lanc-acum').value === 'acum';
  const tipo = $('lanc-tipo').value;
  const itens = itensSelecionadosLanc();
  const dims = L.dimsGrafico;

  // um grupo por combinação das dimensões do "Gráfico" (padrão: um por lançamento)
  const porGrupo = new Map();
  for (const it of itens) {
    const g = dims.length ? dims.map((k) => valorLanc(it, k)).join(' | ') : 'Total';
    if (!porGrupo.has(g)) porGrupo.set(g, []);
    porGrupo.get(g).push(it);
  }
  const montar = (nome, lista) => {
    const linha = { g: nome, r0: lista.reduce((s, it) => s + it.rA, 0) };
    let r = somarPosicoes(lista, 'r', posicoes);
    let u = somarPosicoes(lista, 'u', posicoes);
    if (acum) { r = acumular(r); u = acumular(u); }
    r.forEach((v, k) => { linha['r_' + k] = v; linha['u_' + k] = u[k]; });
    return { linha, lista };
  };
  const todos = [...porGrupo].map(([nome, lista]) => montar(nome, lista));
  const regra = aplicarExibicao(todos.map((x) => Object.assign(x.linha, { _x: x })), L.exib);
  let manter = regra.manter.map((l) => l._x);
  let outros = regra.outros.map((l) => l._x);
  let nota = regra.escondidos ? `${inteiro(regra.escondidos)} itens fora do Top N não aparecem.` : '';
  if (manter.length > MAX_SERIES) {
    outros = [...manter.slice(MAX_SERIES), ...outros];
    manter = manter.slice(0, MAX_SERIES);
    nota = `Mostrando os ${MAX_SERIES} maiores; os demais estão em "Outros".`;
  }
  const grupos = manter.map((x, i) => ({ nome: x.linha.g, linha: x.linha, cor: CORES[i % CORES.length] }));
  if (outros.length) {
    const o = montar('Outros', outros.flatMap((x) => x.lista));
    grupos.push({ nome: 'Outros', linha: o.linha, cor: COR_OUTROS });
  }
  const totalGeral = {};
  for (let k = 0; k < posicoes; k++) {
    totalGeral['r_' + k] = todos.reduce((s, x) => s + (x.linha['r_' + k] || 0), 0);
    totalGeral['u_' + k] = todos.reduce((s, x) => s + (x.linha['u_' + k] || 0), 0);
  }
  const per = { mes: true, rotulos, colunas: rotulos.map((_, k) => k), atual: posicoes - 1 };

  if (tipo === 'waterfall') {
    const n = L.exib.topN || 5;
    const linhas = todos.map((x) => x.linha);
    desenharWaterfall('grafico-lanc-rcd', linhas, 'r_', per, n);
    desenharWaterfall('grafico-lanc-und', linhas, 'u_', per, n);
    desenharLegendaLanc([
      { nome: 'Total', cor: WF.total }, { nome: 'Aumento', cor: WF.aumento },
      { nome: 'Queda', cor: WF.queda }, { nome: 'Outros', cor: WF.outros },
    ], false, true);
    $('nota-grafico-lanc').textContent = `Waterfall: do primeiro ao último ponto do eixo, os ${n} itens de maior variação; o restante está em "Outros".`;
    return;
  }

  // média por lançamento em cada ponto do eixo (só os lançamentos que já têm aquele mês)
  const comMedia = $('lanc-media').checked && tipo !== 'cem';
  const extras = (campo) => {
    if (!comMedia) return [];
    const porUnidade = new Map();
    for (const it of itens) {
      if (!porUnidade.has(it.unidade)) porUnidade.set(it.unidade, []);
      porUnidade.get(it.unidade).push(it);
    }
    const soma = new Array(posicoes).fill(0);
    const qtd = new Array(posicoes).fill(0);
    for (const lista of porUnidade.values()) {
      let v = somarPosicoes(lista, campo, posicoes);
      if (acum) v = acumular(v);
      v.forEach((x, k) => { if (x !== null) { soma[k] += x; qtd[k]++; } });
    }
    return [{
      name: 'Média dos lançamentos', type: 'line', z: 10, symbol: 'circle', symbolSize: 4,
      itemStyle: { color: COR_MEDIA }, lineStyle: { color: COR_MEDIA, type: 'dashed', width: 2 },
      label: { show: false },
      data: soma.map((s, k) => (qtd[k] ? { value: s / qtd[k], bruto: s / qtd[k] } : null)),
    }];
  };
  const opcoes = (campo) => ({ ocultas: L.ocultas, nulos: true, rotulos: grupos.length <= 4, extras: extras(campo) });
  desenharGrafico('grafico-lanc-rcd', grupos, 'r_', per, totalGeral, tipo, opcoes('r'));
  desenharGrafico('grafico-lanc-und', grupos, 'u_', per, totalGeral, tipo, opcoes('u'));
  desenharLegendaLanc(grupos, comMedia);
  if (!itens.length) nota = 'Nenhum lançamento no período escolhido (confira "Lançados desde" e os filtros).';
  if (alinhado) nota += (nota ? ' ' : '') + 'Mês 1 = mês de lançamento. Linhas interrompidas: o lançamento ainda não tem esse mês.';
  if ($('lanc-media').checked && tipo === 'cem') nota += ' A média não aparece no gráfico 100%.';
  $('nota-grafico-lanc').textContent = nota;
}

function desenharLegendaLanc(grupos, comMedia, estatica = false) {
  const leg = $('legenda-lanc');
  leg._grupos = grupos;
  leg._estatica = estatica;
  leg.innerHTML = grupos.map((g, i) =>
    `<div class="leg-item${estatica ? ' estatica' : ''}${!estatica && estado.lanc.ocultas.has(g.nome) ? ' oculta' : ''}" data-i="${i}" title="${escaparHtml(g.nome)}">
      <span class="leg-cor" style="background:${g.cor}"></span><span class="leg-nome">${escaparHtml(g.nome)}</span>
    </div>`).join('')
    + (comMedia ? '<div class="leg-item estatica"><span class="leg-media"></span><span class="leg-nome">Média dos lançamentos</span></div>' : '');
}

$('legenda-lanc').addEventListener('click', (e) => {
  const leg = $('legenda-lanc');
  const item = e.target.closest('.leg-item[data-i]');
  if (!item || leg._estatica) return;
  const nome = leg._grupos[Number(item.dataset.i)].nome;
  const ocultas = estado.lanc.ocultas;
  if (ocultas.has(nome)) ocultas.delete(nome); else ocultas.add(nome);
  for (const id of ['grafico-lanc-rcd', 'grafico-lanc-und']) {
    if (estado.graficos[id]) estado.graficos[id].dispatchAction({ type: 'legendToggleSelect', name: nome });
  }
  item.classList.toggle('oculta', ocultas.has(nome));
});

// ----- Tabela (matriz) -----
function noLanc(nome, nivel, caminho, valores) {
  const no = { nome, nivel, caminho, valores, filhos: new Map(), unidades: new Map() };
  for (const c of CAMPOS_LANC) no[c] = 0;
  return no;
}
function somarNoLanc(no, it) {
  for (const c of CAMPOS_LANC) no[c] += it[c] || 0;
  no.unidades.set(it.unidade, it.info);
}
function juntarNosLanc(destino, origem) {
  for (const c of CAMPOS_LANC) destino[c] += origem[c] || 0;
  origem.unidades.forEach((v, k) => destino.unidades.set(k, v));
}
// Anos, Mês 12 e médias. MS% = valor do lançamento ÷ valor do mercado filtrado nos mesmos meses
function completarNoLanc(no) {
  const { N, mercadoU, mercadoR } = estado.lanc.dados;
  const { nAnos } = estado.lanc.calc;
  let minL = Infinity, maxL = -Infinity, n12 = 0, mercado12U = 0, mercado12R = 0;
  for (const inf of no.unidades.values()) {
    minL = Math.min(minL, inf.L);
    maxL = Math.max(maxL, inf.L);
    if (inf.t12 !== null) { n12++; mercado12U += mercadoU[inf.t12] || 0; mercado12R += mercadoR[inf.t12] || 0; }
  }
  no.nLanc = no.unidades.size;
  no.L = no.nLanc ? minL : null;
  no.Lfim = no.nLanc ? maxL : null;
  no.meses = no.nLanc ? N - minL : null;
  no.r12v = n12 ? no.r12 : null;
  no.u12v = n12 ? no.u12 : null;
  no.ms12 = n12 ? divisao(no.u12, mercado12U) : null;
  no.msr12 = n12 ? divisao(no.r12, mercado12R) : null;
  // cada ano soma só os lançamentos que já têm dado naquele ano
  no.anos = [];
  for (let a = 0; a < nAnos; a++) {
    let n = 0, parciais = 0, minMeses = 12, mR = 0, mU = 0;
    for (const inf of no.unidades.values()) {
      const y = inf.anos[a];
      if (!y.meses) continue;
      n++; mR += y.mR; mU += y.mU;
      if (y.meses < 12) { parciais++; minMeses = Math.min(minMeses, y.meses); }
    }
    no.anos.push({ n, parciais, minMeses });
    no['ar' + a] = n ? no['rY' + a] : null;
    no['au' + a] = n ? no['uY' + a] : null;
    no['amr' + a] = n ? divisao(no['rY' + a], mR) : null;
    no['amu' + a] = n ? divisao(no['uY' + a], mU) : null;
    if (a > 0) {
      // um lançamento só: Evol. em branco se algum dos dois anos estiver incompleto
      const incompleto = no.nLanc === 1 && (parciais || no.anos[a - 1].parciais);
      no['aer' + a] = incompleto ? null : evolucao(no['ar' + a], no['ar' + (a - 1)]);
      no['aeu' + a] = incompleto ? null : evolucao(no['au' + a], no['au' + (a - 1)]);
    }
  }
  no.pfU = divisao(no.pfA, no.uA);
  no.rcdU = divisao(no.rA, no.uA);
  no.rcU = divisao(no.rcA, no.uA);
  no.desc = no.pfA ? 1 - no.rA / no.pfA : null;
  no.margem = no.rcA ? 1 - no.rA / no.rcA : null;
  no.r0 = no.rA; // Top N / 80% pelo RCD acumulado no horizonte
  if (no.fp === undefined) { no.fp = -2; no.fr = -2; } // Total e Outros: "—"
}

const DICA_FP = 'Faixa do Ano 1 prevista no último mês com dado; depois de M12, a prevista em M6 (para comparar com a real)';
const DICA_FR = 'Faixa do Ano 1 real (RCD de M1 a M12); antes de M12, Em andamento';
const COLUNAS_FAIXA = [
  { id: 'fp', titulo: 'Faixa prevista', tipo: 'faixa', dica: DICA_FP },
  { id: 'fr', titulo: 'Faixa real', tipo: 'faixa', dica: DICA_FR },
];
const COLUNAS_LANC = (nAnos) => [
  ...COLUNAS_FAIXA,
  { id: 'L', titulo: 'Data de lançamento', tipo: 'data' },
  { id: 'meses', titulo: 'Meses desde o lançamento', tipo: 'int' },
  ...Array.from({ length: nAnos }, (_, a) => {
    const n = a + 1;
    const grupo = `Ano ${n}`;
    return [
      { id: 'ar' + a, titulo: `RCD Ano ${n}`, tipo: 'num', cor: '#6B76A6', ano: a, grupo },
      { id: 'au' + a, titulo: `UND Ano ${n}`, tipo: 'num', cor: '#A58BDB', ano: a, grupo },
      ...(a > 0 ? [
        { id: 'aer' + a, titulo: `Evol. RCD Ano ${n}`, tipo: 'var', ano: a, grupo },
        { id: 'aeu' + a, titulo: `Evol. UND Ano ${n}`, tipo: 'var', ano: a, grupo },
      ] : []),
      { id: 'amr' + a, titulo: `MS% RCD Ano ${n}`, tipo: 'pct', cor: '#F2C94C', ano: a, grupo },
      { id: 'amu' + a, titulo: `MS% UND Ano ${n}`, tipo: 'pct', cor: '#F2C94C', ano: a, grupo },
    ];
  }).flat(),
  { id: 'r12v', titulo: 'RCD Mês 12', tipo: 'num', cor: '#6B76A6' },
  { id: 'u12v', titulo: 'UND Mês 12', tipo: 'num', cor: '#A58BDB' },
  { id: 'msr12', titulo: 'MS% RCD Mês 12', tipo: 'pct', cor: '#F2C94C' },
  { id: 'ms12', titulo: 'MS% UND Mês 12', tipo: 'pct', cor: '#F2C94C' },
  { id: 'pfU', titulo: 'PF/UND', tipo: 'rs' },
  { id: 'rcdU', titulo: 'RCD/UND', tipo: 'rs' },
  { id: 'rcU', titulo: 'RC/UND', tipo: 'rs' },
  { id: 'desc', titulo: 'Desc. Com.', tipo: 'pct' },
  { id: 'margem', titulo: 'Margem PDV', tipo: 'pct' },
];

// A tabela usa todos os lançamentos (não a própria seleção)
function montarTabelaLanc() {
  const L = estado.lanc;
  if (!L.calc) return;
  const dims = L.dimsTabela;
  const raiz = noLanc('Total', -1, '', []);
  for (const it of L.dados.itens) {
    somarNoLanc(raiz, it);
    let no = raiz;
    dims.forEach((k, i) => {
      const valor = valorLanc(it, k);
      let filho = no.filhos.get(valor);
      if (!filho) {
        filho = noLanc(valor, i, no.caminho + SEP + valor, [...no.valores, valor]);
        no.filhos.set(valor, filho);
      }
      somarNoLanc(filho, it);
      no = filho;
    });
  }
  const completarTudo = (no) => {
    if (no.nivel >= 0) Object.assign(no, codigosFaixaLinha(L.dados, dims[no.nivel], no.nome));
    completarNoLanc(no);
    no.filhos.forEach(completarTudo);
  };
  completarTudo(raiz);
  L.tabela = { raiz, dims: [...dims] };
  desenharTabelaLanc();
}

function ordenarLanc(lista) {
  const { col, desc } = estado.lanc.ordem;
  return lista.sort((a, b) => {
    if (col === 'nome') return (desc ? -1 : 1) * String(a.nome).localeCompare(String(b.nome), 'pt-BR');
    const va = valido(a[col]) ? a[col] : -Infinity;
    const vb = valido(b[col]) ? b[col] : -Infinity;
    return desc ? vb - va : va - vb;
  });
}

function filhosVisiveisLanc(no) {
  const regra = aplicarExibicao([...no.filhos.values()], estado.lanc.exib);
  const lista = ordenarLanc(regra.manter);
  if (regra.outros.length) {
    const outros = noLanc('Outros', no.nivel + 1, no.caminho + SEP + '__outros__', no.valores);
    outros.ehOutros = true;
    outros.membros = new Set(regra.outros.map((f) => f.nome));
    for (const f of regra.outros) juntarNosLanc(outros, f);
    completarNoLanc(outros);
    lista.push(outros);
  }
  return { lista, escondidos: regra.escondidos };
}

// Filtro equivalente a uma linha da tabela (função aplicada a cada SKU lançado)
function condicaoLinhaLanc(no, dims) {
  const valores = [...no.valores];
  const membros = no.ehOutros ? no.membros : null;
  const nivel = no.nivel;
  return (it) => valores.every((v, i) => valorLanc(it, dims[i]) === v)
    && (!membros || membros.has(valorLanc(it, dims[nivel])));
}

function desenharTabelaLanc() {
  const L = estado.lanc;
  if (!L.tabela) return;
  const { raiz, dims } = L.tabela;
  const { H, alinhado, nAnos } = L.calc;
  const colunas = COLUNAS_LANC(nAnos);
  const { col, desc } = L.ordem;
  const ultimoNivel = dims.length - 1;

  const visiveis = [];
  let escondidos = 0;
  let cortou = false;
  const percorrer = (no) => {
    const { lista, escondidos: e } = filhosVisiveisLanc(no);
    escondidos += e;
    for (const f of lista) {
      if (visiveis.length >= MAX_LINHAS_TABELA) { cortou = true; return; }
      visiveis.push(f);
      if (!f.ehOutros && f.nivel < ultimoNivel && L.expandidos.has(f.caminho)) percorrer(f);
    }
  };
  if (dims.length) percorrer(raiz);

  const maximos = {};
  for (const l of visiveis) {
    for (const c of colunas) {
      if (!c.cor || l.ehOutros) continue;
      const chave = c.id + '|' + l.nivel;
      maximos[chave] = Math.max(maximos[chave] || 0, valido(l[c.id]) ? l[c.id] : 0);
    }
  }
  const texto = (l, c) => {
    const v = l[c.id];
    if (c.tipo === 'data') {
      if (!valido(v)) return '-';
      // várias datas (Total, grupos): intervalo do primeiro ao último lançamento
      const fim = valido(l.Lfim) && l.Lfim !== v ? ` a ${rotuloTempo(l.Lfim)}` : '';
      return `<span class="lanc-data">${rotuloTempo(v)}${fim}</span>`;
    }
    if (c.tipo === 'faixa') return htmlFaixaCod(v);
    if (c.tipo === 'int') return inteiro(v);
    if (c.tipo === 'rs') return reais(v);
    if (c.tipo === 'pct' || c.tipo === 'var') return percentual(v);
    return inteiro(v);
  };
  const celula = (l, c, comBarra) => {
    const v = l[c.id];
    const classes = [];
    let dica = '';
    if (c.ano !== undefined) {
      const ano = l.anos[c.ano];
      if (!ano.n || !valido(v)) return '<td></td>'; // ainda não chegou a este ano
      if (ano.parciais && c.tipo !== 'var') {
        classes.push('parcial');
        dica = l.nLanc === 1 ? `ano incompleto: ${ano.minMeses} de 12 meses`
          : `inclui ${ano.parciais} ${ano.parciais > 1 ? 'lançamentos' : 'lançamento'} com ano incompleto`;
      }
    }
    if (c.tipo === 'var') classes.push(classeSinal(v));
    if (c.tipo === 'faixa') classes.push('cel-faixa');
    const max = maximos[c.id + '|' + l.nivel];
    const barra = comBarra && c.cor && max > 0 && valido(v) && v > 0;
    if (barra) classes.unshift('cel-barra');
    const atrib = `class="${classes.join(' ')}"${dica ? ` title="${dica}"` : ''}`;
    if (barra) {
      const largura = Math.min(100, (v / max) * 100);
      return `<td ${atrib}><div class="barra" style="width:${largura}%;background:${c.cor}"></div><span>${texto(l, c)}</span></td>`;
    }
    return `<td ${atrib}>${texto(l, c)}</td>`;
  };

  const seta = (id) => (col === id ? (desc ? ' ▼' : ' ▲') : '');
  const titulo = dims.length ? dims.map(rotuloDimLanc).join(' › ') : '(sem dimensão)';
  // duas linhas de cabeçalho: grupos "Ano 1", "Ano 2"… em cima; colunas sem grupo ocupam as duas
  const th = (c, extra = '') => `<th data-col="${c.id}" class="${col === c.id ? 'ordenada' : ''}"${c.dica ? ` title="${c.dica}"` : ''}${extra}>${c.titulo}${seta(c.id)}</th>`;
  let linha1 = `<th data-col="nome" rowspan="2" class="${col === 'nome' ? 'ordenada' : ''}">${escaparHtml(titulo)}${seta('nome')}</th>`;
  for (let i = 0; i < colunas.length; i++) {
    const c = colunas[i];
    if (!c.grupo) { linha1 += th(c, ' rowspan="2"'); continue; }
    let n = 1;
    while (colunas[i + n] && colunas[i + n].grupo === c.grupo) n++;
    linha1 += `<th class="grupo-ano" colspan="${n}">${c.grupo}</th>`;
    i += n - 1;
  }
  const linha2 = colunas.filter((c) => c.grupo).map((c) => th(c)).join('');
  const cabecalho = `<thead><tr>${linha1}</tr>${linha2 ? `<tr class="sub">${linha2}</tr>` : ''}</thead>`;

  const haSelecao = L.selecao.size > 0;
  const selecionada = (caminho) => [...L.selecao.keys()].some((c) => caminho === c || caminho.startsWith(c + SEP));
  L.linhas = visiveis;
  const corpo = '<tbody>' + visiveis.map((l, i) => {
    const podeAbrir = !l.ehOutros && l.nivel < ultimoNivel;
    const aberto = L.expandidos.has(l.caminho);
    const botao = podeAbrir
      ? `<button class="btn-exp" data-i="${i}" title="${aberto ? 'Recolher' : 'Expandir'}">${aberto ? '−' : '+'}</button>`
      : '<span class="btn-exp-vazio"></span>';
    const classes = [`nivel-${Math.min(l.nivel, 3)}`];
    if (l.ehOutros) classes.push('linha-outros');
    if (haSelecao) classes.push(L.selecao.has(l.caminho) ? 'selecionada' : selecionada(l.caminho) ? '' : 'apagada');
    return `<tr class="${classes.join(' ')}" data-i="${i}">
      <td style="padding-left:${8 + l.nivel * 20}px">${botao}${escaparHtml(l.nome)}</td>
      ${colunas.map((c) => celula(l, c, true)).join('')}</tr>`;
  }).join('') + '</tbody>';
  const rodape = `<tfoot><tr><td>Total (${inteiro(raiz.nLanc)} lançamentos)</td>${colunas.map((c) => celula(raiz, c, false)).join('')}</tr></tfoot>`;

  $('tabela-lanc').innerHTML = cabecalho + corpo + rodape;
  // a 2ª linha do cabeçalho fica fixa logo abaixo da 1ª ao rolar
  const altura = $('tabela-lanc').querySelector('thead tr').getBoundingClientRect().height;
  $('tabela-lanc').querySelectorAll('thead tr.sub th').forEach((x) => { x.style.top = altura + 'px'; });
  $('btn-expandir-lanc').hidden = $('btn-recolher-lanc').hidden = dims.length < 2;
  $('btn-limpar-selecao-lanc').hidden = !haSelecao;
  $('dica-selecao-lanc').textContent = haSelecao
    ? `${L.selecao.size} ${L.selecao.size > 1 ? 'linhas selecionadas filtram' : 'linha selecionada filtra'} os gráficos e os cards.`
    : 'Clique em uma linha para filtrar os gráficos (Ctrl+clique para várias).';
  const notas = [];
  if (!raiz.nLanc) notas.push('Nenhum lançamento no período escolhido.');
  if (cortou) notas.push(`Mostrando as primeiras ${inteiro(MAX_LINHAS_TABELA)} linhas.`);
  if (escondidos) notas.push(`${inteiro(escondidos)} linhas fora do Top N não aparecem.`);
  notas.push('Ano 1 = Meses 1–12 desde o lançamento, Ano 2 = 13–24, Ano 3 = 25–36. Cinza e itálico = ano incompleto (passe o mouse).');
  notas.push('MS% = sobre o mercado filtrado nos mesmos meses do calendário.');
  notas.push(alinhado
    ? `Preços médios: do Mês 1 ao Mês ${H} de cada lançamento.`
    : `Preços médios: de ${rotuloTempo(L.calc.inicio)} até ${rotuloTempo(L.calc.inicio + L.calc.posicoes - 1)} (calendário).`);
  $('nota-tabela-lanc').textContent = notas.join(' ');
}

function clicarLinhaLanc(linha, acumularSel) {
  const L = estado.lanc;
  const { caminho } = linha;
  const cond = condicaoLinhaLanc(linha, L.tabela.dims);
  if (acumularSel) {
    if (L.selecao.has(caminho)) L.selecao.delete(caminho);
    else L.selecao.set(caminho, cond);
  } else if (L.selecao.has(caminho) && L.selecao.size === 1) {
    L.selecao.clear();
  } else {
    L.selecao = new Map([[caminho, cond]]);
  }
  aplicarSelecaoLanc();
}
function aplicarSelecaoLanc() {
  desenharTabelaLanc();
  atualizarKpisLanc();
  desenharGraficosLanc();
}

function lerExibicaoLanc() {
  const n = parseInt($('lanc-topn').value, 10);
  const auto80 = $('lanc-80').checked;
  estado.lanc.exib = { topN: Number.isFinite(n) && n > 0 ? n : null, outros: $('lanc-outros').checked, auto80 };
  $('lanc-topn').disabled = auto80;
  $('lanc-outros').disabled = auto80;
  if (estado.lanc.selecao.size) estado.lanc.selecao.clear();
  desenharLancTudo();
}

// ligações dos controles
['lanc-data', 'lanc-nivel', 'lanc-ini', 'lanc-fim'].forEach((id) => $(id).addEventListener('change', atualizarLanc));
['lanc-eixo', 'lanc-horizonte'].forEach((id) => $(id).addEventListener('change', () => { calcularLanc(); desenharLancTudo(); }));
['lanc-acum', 'lanc-tipo', 'lanc-media'].forEach((id) => $(id).addEventListener('change', desenharGraficosLanc));
$('lanc-topn').addEventListener('input', lerExibicaoLanc);
$('lanc-outros').addEventListener('change', lerExibicaoLanc);
$('lanc-80').addEventListener('change', lerExibicaoLanc);
$('btn-expandir-lanc').addEventListener('click', () => {
  const L = estado.lanc;
  if (!L.tabela) return;
  const abrir = (no) => no.filhos.forEach((f) => {
    if (f.nivel < L.tabela.dims.length - 1) { L.expandidos.add(f.caminho); abrir(f); }
  });
  abrir(L.tabela.raiz);
  desenharTabelaLanc();
});
$('btn-recolher-lanc').addEventListener('click', () => { estado.lanc.expandidos = new Set(); desenharTabelaLanc(); });
$('btn-limpar-selecao-lanc').addEventListener('click', () => { estado.lanc.selecao.clear(); aplicarSelecaoLanc(); });
$('tabela-lanc').addEventListener('click', (e) => {
  const L = estado.lanc;
  const botao = e.target.closest('.btn-exp');
  if (botao) {
    const { caminho } = L.linhas[Number(botao.dataset.i)];
    if (L.expandidos.has(caminho)) L.expandidos.delete(caminho); else L.expandidos.add(caminho);
    desenharTabelaLanc();
    return;
  }
  const th = e.target.closest('th');
  if (th) {
    const col = th.dataset.col;
    if (!col) return; // cabeçalho de grupo ("Ano 1"…) não ordena
    L.ordem = L.ordem.col === col ? { col, desc: !L.ordem.desc } : { col, desc: col !== 'nome' };
    desenharTabelaLanc();
    return;
  }
  const tr = e.target.closest('tbody tr');
  if (tr) clicarLinhaLanc(L.linhas[Number(tr.dataset.i)], e.ctrlKey || e.metaKey);
});

// =====================================================================
// "Copiar como imagem": uma única função para todas as páginas.
// Cada página (menos Filtros) ganha o botão na barra de seletores e cada
// card de gráfico/tabela ganha um ícone de câmera. A imagem é gerada no
// próprio navegador (html2canvas) — nada é enviado a servidores.
// Conteúdo da página: [data-captura] ou, se não houver, .area-principal.
// =====================================================================
const SELETOR_BLOCOS = '.card-grafico, .card-tabela, [data-captura-bloco]';
const SELETOR_LEGENDAS = '.card-legenda';
let promessaHtml2canvas = null;

function carregarHtml2canvas() {
  if (window.html2canvas) return Promise.resolve(window.html2canvas);
  promessaHtml2canvas = promessaHtml2canvas || new Promise((ok, erro) => {
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
    sc.onload = () => ok(window.html2canvas);
    sc.onerror = () => { promessaHtml2canvas = null; erro(new Error('não foi possível carregar o gerador de imagem')); };
    document.head.appendChild(sc);
  });
  return promessaHtml2canvas;
}

// ----- textos do rodapé -----
function resumoFiltros() {
  const partes = [];
  for (const d of estado.dims) {
    const f = estado.filtros[d.key];
    if (!filtroAtivo(f)) continue;
    const v = [...f.valores];
    const lista = v.slice(0, 3).join(', ') + (v.length > 3 ? ` (+${v.length - 3})` : '');
    partes.push(`${d.rotulo}: ${f.modo === 'exc' ? 'todos exceto ' : ''}${lista}`);
  }
  return partes.length ? partes.join('; ') : 'nenhum';
}
// período: seletores da barra cujo nome é Período, Tempo, Lançados desde ou Horizonte
function periodoDaPagina(main) {
  const barra = main.querySelector(':scope > .barra-seletores');
  if (!barra) return '';
  const partes = [];
  barra.querySelectorAll('label, .seletor, .lanc-faixa').forEach((l) => {
    const primeiro = l.querySelector(':scope > span') || l.firstChild;
    const nome = primeiro ? primeiro.textContent.trim().replace(/\s+/g, ' ') : '';
    if (!/^(Período|Tempo|Lançados desde|Horizonte)/i.test(nome)) return;
    const selects = [...l.querySelectorAll('select')];
    const valores = selects.length ? selects.map((s) => (s.selectedOptions[0] || {}).text || '')
      : [...l.querySelectorAll('input[type=text]')].map((i) => i.value);
    if (valores.some(Boolean)) partes.push(`${nome} ${valores.filter(Boolean).join(' a ')}`);
  });
  return partes.join(', ');
}
function rodapeCaptura(main) {
  const p = main ? periodoDaPagina(main) : '';
  return [`Fonte: ${estado.nomeArquivo || '-'}`, p, `Filtros: ${resumoFiltros()}`].filter(Boolean).join(' · ');
}

// ----- aviso rápido -----
function avisoRapido(texto) {
  let t = $('aviso-rapido');
  if (!t) { t = document.createElement('div'); t.id = 'aviso-rapido'; document.body.appendChild(t); }
  t.textContent = texto;
  t.classList.add('visivel');
  clearTimeout(t._tempo);
  t._tempo = setTimeout(() => t.classList.remove('visivel'), 2800);
}

// Figura 2× de um gráfico, desenhada numa cópia limpa (sem destaque do mouse nem tooltip)
function imagemDoGrafico(inst, largura, altura) {
  const div = document.createElement('div');
  div.style.cssText = `position:absolute;left:-30000px;top:0;width:${largura}px;height:${altura}px`;
  document.body.appendChild(div);
  try {
    const copia = echarts.init(div, null, { width: largura, height: altura });
    copia.setOption({ ...inst.getOption(), animation: false });
    const url = copia.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#FFFFFF' });
    copia.dispose();
    return url;
  } catch {
    return inst.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#FFFFFF' });
  } finally {
    div.remove();
  }
}

// Copia de um elemento pronta para virar imagem: gráficos viram figuras em 2×,
// campos levam o valor atual, áreas com rolagem mostram tudo (sem barras)
function clonarParaCaptura(original) {
  const clone = original.cloneNode(true);
  const orig = [original, ...original.querySelectorAll('*')];
  const copia = [clone, ...clone.querySelectorAll('*')];
  const trocas = [];
  orig.forEach((o, i) => {
    const c = copia[i];
    if (!c) return;
    const est = getComputedStyle(o);
    if (/(auto|scroll)/.test(est.overflowX + est.overflowY)) {
      c.style.overflow = 'visible'; c.style.maxHeight = 'none'; c.style.height = 'auto';
      // tabela mais larga que a tela: transborda para a direita (os cards em volta não cortam)
      if (o.scrollWidth > o.clientWidth + 1 && !o.querySelector('[_echarts_instance_]')) {
        for (let p = c.parentElement; p; p = p.parentElement) p.style.overflow = 'visible';
      }
    }
    if (o.tagName === 'INPUT') {
      if (o.type === 'checkbox' || o.type === 'radio') { if (o.checked) c.setAttribute('checked', ''); else c.removeAttribute('checked'); }
      else c.setAttribute('value', o.value);
    } else if (o.tagName === 'SELECT') {
      [...c.options].forEach((op, k) => { if (k === o.selectedIndex) op.setAttribute('selected', ''); else op.removeAttribute('selected'); });
    } else if (o.tagName === 'TEXTAREA') {
      const div = document.createElement('div');
      div.className = o.closest('.port-leitura') ? 'port-leitura-texto' : 'captura-texto';
      div.textContent = o.value || ' ';
      trocas.push([c, div]);
    } else if (o.hasAttribute && o.hasAttribute('_echarts_instance_')) {
      const inst = echarts.getInstanceByDom(o);
      if (inst && o.clientWidth) {
        const img = document.createElement('img');
        img.src = imagemDoGrafico(inst, o.clientWidth, o.clientHeight);
        img.style.cssText = `width:${o.clientWidth}px;height:${o.clientHeight}px;display:block`;
        c.innerHTML = '';
        c.appendChild(img);
      }
    } else if (o.tagName === 'CANVAS') {
      const cv = c;
      cv.width = o.width; cv.height = o.height;
      try { cv.getContext('2d').drawImage(o, 0, 0); } catch { /* sem cópia */ }
    }
  });
  trocas.forEach(([c, novo]) => c.replaceWith(novo));
  return clone;
}

// largura do bloco: gráficos com rolagem horizontal alargam o layout todo;
// tabelas largas só transbordam (os gráficos ficam no tamanho da tela)
function larguraTotal(el) {
  let extra = 0;
  [el, ...el.querySelectorAll('*')].forEach((o) => {
    if (o.scrollWidth > o.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(o).overflowX) && o.querySelector('[_echarts_instance_]')) {
      extra = Math.max(extra, o.scrollWidth - o.clientWidth);
    }
  });
  return el.getBoundingClientRect().width + extra;
}

// elementos: blocos a capturar; lado = lado a lado (gráfico + legenda); nome = nome do PNG
async function gerarImagem(elementos, { lado = false, main = null } = {}) {
  const h2c = await carregarHtml2canvas();
  const palco = document.createElement('div');
  palco.className = 'captura-palco' + (lado ? ' lado' : '');
  const larguras = elementos.map(larguraTotal);
  palco.style.width = (lado ? larguras.reduce((s, l) => s + l, 0) + 12 * (elementos.length - 1) : Math.max(...larguras)) + 28 + 'px';
  const corpo = document.createElement('div');
  corpo.className = 'captura-corpo';
  elementos.forEach((el, i) => {
    const c = clonarParaCaptura(el);
    if (lado) { c.style.width = larguras[i] + 'px'; c.style.flex = 'none'; }
    // conteúdo da página sem a barra de seletores e sem a coluna de KPIs
    c.querySelectorAll('.barra-seletores, .coluna-kpis, [data-barra-captura]').forEach((x) => x.remove());
    corpo.appendChild(c);
  });
  palco.appendChild(corpo);
  const rodape = document.createElement('div');
  rodape.className = 'captura-rodape';
  rodape.textContent = rodapeCaptura(main);
  palco.appendChild(rodape);
  (main || document.body).appendChild(palco); // dentro da página: mantém os estilos dela
  try {
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    // tamanho total, inclusive o que transborda (tabelas largas)
    const largura = Math.max(palco.offsetWidth, palco.scrollWidth + 14);
    const altura = Math.max(palco.offsetHeight, palco.scrollHeight);
    const canvas = await h2c(palco, { backgroundColor: '#FFFFFF', scale: 2, logging: false, useCORS: true, width: largura, height: altura });
    return await new Promise((ok) => canvas.toBlob(ok, 'image/png'));
  } finally {
    palco.remove();
  }
}

// Gera, copia para a área de transferência e, se não der, baixa o PNG
async function copiarComoImagem(elementos, opcoes = {}) {
  const pagina = (PAGINAS.find(([p]) => p === estado.pagina) || ['', 'pagina'])[1];
  const data = new Date();
  const nome = `${pagina.replace(/\s+/g, '_')}_${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}.png`;
  avisoRapido('Gerando imagem…');
  const promessa = gerarImagem(elementos, opcoes);
  promessa.catch(() => {}); // o erro é tratado abaixo
  try {
    // a cópia precisa começar ainda no clique: entrega a imagem como promessa
    if (!navigator.clipboard || !window.ClipboardItem) throw new Error('sem área de transferência');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': promessa })]);
    avisoRapido('Imagem copiada — cole com Ctrl+V');
  } catch {
    try {
      const blob = await promessa;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = nome;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      avisoRapido(`O navegador não deixou copiar: imagem baixada (${nome})`);
    } catch (e) {
      console.error(e);
      avisoRapido('Não foi possível gerar a imagem');
    }
  }
}

// conteúdo principal de uma página
function conteudoDaPagina(main) {
  return main.querySelector('[data-captura]') || main.querySelector('.area-principal') || main;
}
// legenda compartilhada perto de um card de gráfico (até 3 níveis acima)
function legendaDoBloco(card) {
  if (!card.querySelector('[_echarts_instance_]')) return null;
  let p = card.parentElement;
  for (let k = 0; k < 3 && p; k++, p = p.parentElement) {
    const leg = [...p.querySelectorAll(SELETOR_LEGENDAS)].find((l) => !l.contains(card) && !card.contains(l));
    if (leg) return leg;
  }
  return null;
}

// Instala o botão de cada página e o ícone de cada card (pode ser chamada várias vezes)
function instalarCapturas() {
  document.querySelectorAll('main.pagina').forEach((main) => {
    if (main.id === 'pagina-filtros') return;
    const barra = main.querySelector(':scope > .barra-seletores') || main.querySelector('[data-barra-captura]');
    if (barra && !barra.querySelector('.btn-captura-pagina')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-captura-pagina';
      b.innerHTML = '📷 Copiar como imagem';
      b.title = 'Copia os gráficos e tabelas desta página (sem seletores e KPIs)';
      b.addEventListener('click', () => copiarComoImagem([conteudoDaPagina(main)], { main }));
      barra.appendChild(b);
    }
    main.querySelectorAll(SELETOR_BLOCOS).forEach((card) => {
      if (card.querySelector(':scope > .btn-captura-bloco')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-captura-bloco';
      b.textContent = '📷';
      b.title = 'Copiar este bloco como imagem';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const leg = legendaDoBloco(card);
        copiarComoImagem(leg ? [card, leg] : [card], { lado: !!leg, main });
      });
      card.classList.add('com-captura');
      card.appendChild(b);
    });
  });
}

// =====================================================================
// Taxonomia (CLASSIF. GERAL N1–N5) separada da base de valores.
// Prioridade: 1) salva no navegador (IndexedDB); 2) taxonomia.csv do
// repositório; 3) colunas CLASSIF. GERAL da própria base.
// Chave: cd_apresentacao. Nada é enviado a servidores.
// =====================================================================
const NIVEIS_TAX = ['cat1', 'cat2', 'cat3', 'cat4', 'cat5'];
const COLS_TAX = ['CLASSIF. GERAL N1', 'CLASSIF. GERAL N2', 'CLASSIF. GERAL N3', 'CLASSIF. GERAL N4', 'CLASSIF. GERAL N5'];
const SEM_CATEGORIA = 'Sem categoria';
const MAX_LINHAS_CAT = 400; // linhas desenhadas de uma vez (o resto aparece com a busca)
// mapa: cd_apresentacao -> { desc, n: [N1..N5] }; origem: 'navegador' | 'repositorio' | 'base'
estado.tax = { origem: 'base', atualizado: null, mapa: null, antes: new Map(), selecionadas: new Set(), modo: 'tabela' };

// ----- IndexedDB (com try/catch: navegador sem armazenamento segue funcionando) -----
function abrirBanco() {
  return new Promise((ok, erro) => {
    try {
      const req = indexedDB.open('dashboard-farma', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => erro(req.error);
    } catch (e) { erro(e); }
  });
}
async function bancoLer(chave) {
  try {
    const db = await abrirBanco();
    return await new Promise((ok) => {
      const req = db.transaction('kv').objectStore('kv').get(chave);
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ok(undefined);
    });
  } catch { return undefined; }
}
async function bancoGravar(chave, valor) {
  try {
    const db = await abrirBanco();
    await new Promise((ok, erro) => {
      const t = db.transaction('kv', 'readwrite');
      if (valor === undefined) t.objectStore('kv').delete(chave); else t.objectStore('kv').put(valor, chave);
      t.oncomplete = ok; t.onerror = () => erro(t.error);
    });
    return true;
  } catch { return false; }
}

// ----- leitura do CSV de taxonomia (";" ou ",", UTF-8 ou Latin-1) -----
function decodificarTexto(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, ''); }
  catch { return new TextDecoder('windows-1252').decode(buffer); }
}
// Colunas além de N1–N5 que a taxonomia pode trazer (substituem as da base para os códigos dela)
const ATRIBS_TAX = [
  { key: 'conc', col: 'Concentracao', dim: true },
  { key: 'qtd', col: 'Quantidade', dim: true },
  { key: 'qtdnum', col: 'Quantidade Num', dim: false },
  { key: 'padrao', col: 'PADRÃO SKU', dim: true },
  { key: 'mol1', col: 'Classif. Mol. 1', dim: true, depois: true },
  { key: 'mol2', col: 'Classif. Mol. 2', dim: true, depois: true },
];
const SEM_DETALHAMENTO = '(sem detalhamento)'; // "-" nos níveis N1–N5
const SEM_INFORMACAO = '(sem informação)';     // "-" ou vazio nas demais colunas (ex.: Concentração)
// a dimensão existe por causa da taxonomia (mesmo sem a coluna na base)
const dimDaTaxonomia = (key) => !!estado.tax.mapa && (NIVEIS_TAX.includes(key) || (estado.tax.atribs || []).includes(key));

// devolve o mapa (código -> { desc, n: [N1..N5], x: { conc, qtd, … } }) e as colunas extras presentes
function lerTaxonomiaCsv(texto) {
  const primeira = texto.split(/\r?\n/, 1)[0] || '';
  const sep = (primeira.match(/;/g) || []).length >= (primeira.match(/,/g) || []).length ? ';' : ',';
  const linhas = lerCsv(texto, sep);
  if (!linhas.length) throw new Error('arquivo vazio');
  const cab = linhas[0].map(normalizar);
  const iCod = cab.indexOf(normalizar(COL_SKU));
  if (iCod < 0) throw new Error(`não encontrei a coluna "${COL_SKU}"`);
  const iDesc = cab.indexOf(normalizar('Apresentacao Desc Longa'));
  const iN = COLS_TAX.map((c, k) => { const i = cab.indexOf(normalizar(c)); return i >= 0 ? i : cab.indexOf('n' + (k + 1)); });
  if (iN.every((i) => i < 0)) throw new Error('não encontrei as colunas CLASSIF. GERAL N1 a N5');
  const extras = ATRIBS_TAX.map((a) => [a.key, cab.indexOf(normalizar(a.col))]).filter(([, i]) => i >= 0);
  const mapa = new Map();
  for (const l of linhas.slice(1)) {
    const cod = String(l[iCod] || '').trim();
    if (!cod) continue;
    const x = {};
    for (const [k, i] of extras) x[k] = String(l[i] || '').trim();
    mapa.set(cod, { desc: iDesc >= 0 ? String(l[iDesc] || '').trim() : '', n: iN.map((i) => (i >= 0 ? String(l[i] || '').trim() : '')), x });
  }
  mapa.atribs = extras.map(([k]) => k);
  return mapa;
}

// ----- de onde vem a taxonomia -----
async function carregarFonteTaxonomia() {
  const salva = await bancoLer('taxonomia');
  if (salva && Array.isArray(salva.linhas) && salva.linhas.length) {
    estado.tax.mapa = new Map(salva.linhas.map(([c, desc, n, x]) => [c, { desc, n, x: x || {} }]));
    estado.tax.atribs = salva.atribs || [];
    estado.tax.origem = 'navegador';
    estado.tax.atualizado = salva.atualizado || null;
  } else {
    await carregarTaxonomiaRepositorio();
  }
  mostrarOrigemTaxonomia();
}
async function carregarTaxonomiaRepositorio() {
  estado.tax.mapa = null;
  estado.tax.atribs = [];
  estado.tax.origem = 'base';
  estado.tax.atualizado = null;
  try {
    const resp = await fetch('taxonomia.csv', { cache: 'no-cache' });
    if (!resp.ok) return; // não existe: segue com a base
    const mapa = lerTaxonomiaCsv(decodificarTexto(await resp.arrayBuffer()));
    if (mapa.size) { estado.tax.mapa = mapa; estado.tax.atribs = mapa.atribs; estado.tax.origem = 'repositorio'; }
  } catch { /* sem arquivo: segue com a base */ }
}
function textoOrigemTaxonomia() {
  const t = estado.tax;
  if (t.origem === 'navegador') {
    const d = t.atualizado ? new Date(t.atualizado) : null;
    return `Taxonomia: navegador${d ? ` (atualizada em ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')})` : ''}`;
  }
  return t.origem === 'repositorio' ? 'Taxonomia: repositório' : 'Taxonomia: da base';
}
function mostrarOrigemTaxonomia() {
  const texto = textoOrigemTaxonomia();
  document.querySelectorAll('.texto-taxonomia').forEach((e) => { e.textContent = texto; });
}

async function salvarTaxonomia() {
  const t = estado.tax;
  t.origem = 'navegador';
  t.atualizado = Date.now();
  const linhas = [...t.mapa].map(([c, v]) => [c, v.desc || '', v.n, v.x || {}]);
  const ok = await bancoGravar('taxonomia', { linhas, atribs: t.atribs || [], atualizado: t.atualizado });
  if (!ok) avisoRapido('Não foi possível salvar a taxonomia neste navegador (armazenamento bloqueado).');
  mostrarOrigemTaxonomia();
}

// ----- junção com a base: a taxonomia substitui N1–N5 e as colunas extras que trouxer -----
// cat_orig guarda os valores da base (para voltar a eles sem recarregar o arquivo).
// Códigos da base fora da taxonomia: N1–N5 = "Sem categoria"; as demais colunas ficam as da base.
async function aplicarTaxonomia() {
  if (!estado.conn) return;
  const c = estado.conn;
  const dimsExtras = ATRIBS_TAX.filter((a) => a.dim);
  const doses = estado.periodosDos || [];
  await c.query(`UPDATE fato SET ${[
    ...NIVEIS_TAX.map((k, i) => `d_${k} = o.c${i + 1}`),
    ...dimsExtras.map((a) => `d_${a.key} = o.o_${a.key}`),
    'qtdnum = o.o_qtdnum', ...doses.map((d) => `${d} = o.o_${d}`),
  ].join(', ')} FROM cat_orig o WHERE fato.rid = o.rid`);
  estado.tax.casaram = null;
  const mapa = estado.tax.mapa;
  if (!mapa) return;
  // A tabela "tax" do DuckDB recebe só os códigos da taxonomia que existem na base carregada
  // (a taxonomia inteira continua no navegador, para a Categorização e as exportações).
  // A junção com a base é feita no DuckDB, por cd_apresentacao.
  const colsX = ATRIBS_TAX.map((a) => a.key);
  const colsTax = ['sku', 'n1', 'n2', 'n3', 'n4', 'n5', ...colsX];
  await c.query(`CREATE OR REPLACE TABLE tax (${colsTax.map((k) => `${k} VARCHAR`).join(', ')})`);
  const skusBase = (await consultar('SELECT DISTINCT sku FROM fato')).map((l) => l.sku);
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const partes = [];
  for (const cod of skusBase) {
    const v = mapa.get(cod);
    if (v) partes.push([cod, ...v.n, ...colsX.map((k) => (v.x || {})[k] || '')].map(q).join(';'));
  }
  if (partes.length) {
    if (estado.arquivoTax) { try { await estado.db.dropFile(estado.arquivoTax); } catch { /* ignora */ } }
    estado.arquivoTax = `tax_${Date.now()}.csv`;
    await estado.db.registerFileText(estado.arquivoTax, [colsTax.join(';'), ...partes].join('\n'));
    await c.query(`INSERT INTO tax SELECT * FROM read_csv(${sqlTexto(estado.arquivoTax)}, delim=';', header=true, quote='"', escape='"',
      columns={${colsTax.map((k) => `'${k}': 'VARCHAR'`).join(', ')}})`);
    await estado.db.dropFile(estado.arquivoTax);
    estado.arquivoTax = null;
  }
  // N1–N5: "-" ou vazio = sem detalhamento
  const nivel = (k) => `CASE WHEN COALESCE(TRIM(t.n${k}), '') IN ('', '-') THEN '${SEM_DETALHAMENTO}' ELSE TRIM(t.n${k}) END`;
  const atrib = (k) => `CASE WHEN COALESCE(TRIM(t.${k}), '') IN ('', '-') THEN '${SEM_INFORMACAO}' ELSE TRIM(t.${k}) END`;
  const presentes = estado.tax.atribs || [];
  await c.query(`UPDATE fato SET ${[
    ...NIVEIS_TAX.map((k, i) => `d_${k} = ${nivel(i + 1)}`),
    ...dimsExtras.filter((a) => presentes.includes(a.key)).map((a) => `d_${a.key} = ${atrib(a.key)}`),
  ].join(', ')} FROM tax t WHERE fato.sku = t.sku`);
  // Quantidade Num da taxonomia (vazia: fica a da base) e as doses recalculadas com ela
  if (presentes.includes('qtdnum')) {
    await c.query(`UPDATE fato SET qtdnum = COALESCE(num(NULLIF(TRIM(t.qtdnum), '')), fato.qtdnum)
      FROM tax t WHERE fato.sku = t.sku`);
    if (doses.length) {
      await c.query(`UPDATE fato SET ${doses.map((d) => `${d} = ${d.replace('dos_', 'und_')} * qtdnum`).join(', ')}
        WHERE sku IN (SELECT sku FROM tax)`);
    }
  }
  await c.query(`UPDATE fato SET ${NIVEIS_TAX.map((k) => `d_${k} = ${sqlTexto(SEM_CATEGORIA)}`).join(', ')}
    WHERE sku NOT IN (SELECT sku FROM tax)`);
  // colunas que vêm da taxonomia: sem valor na base ("-", vazia ou ausente) = "(sem informação)"
  for (const at of dimsExtras.filter((x) => presentes.includes(x.key))) {
    await c.query(`UPDATE fato SET d_${at.key} = '${SEM_INFORMACAO}' WHERE d_${at.key} IN ('(não informado)', '(vazio)', '-')`);
  }
  const [r] = await consultar(`SELECT COUNT(DISTINCT sku) AS total, COUNT(DISTINCT sku) FILTER (WHERE sku IN (SELECT sku FROM tax)) AS casaram
    FROM fato`);
  estado.tax.casaram = r;
}

// ----- painel "Validação da base" (página Filtros) -----
async function atualizarValidacao() {
  if (!estado.conn) return;
  const t = estado.tax;
  const j = estado.janelaPreco || {};
  let a;
  if (t.mapa && t.casaram) {
    const { total, casaram } = t.casaram;
    a = `<b>${inteiro(casaram)}</b> de ${inteiro(total)} apresentações da base (cd_apresentacao) casaram com a taxonomia
      (${percentual(divisao(casaram, total))}). A taxonomia (${escaparHtml(textoOrigemTaxonomia().replace('Taxonomia: ', ''))}) tem ${inteiro(t.mapa.size)} códigos.
      ${total - casaram > 0 ? `${inteiro(total - casaram)} apresentações da base não estão nela: ficam "Sem categoria" e mantêm Concentração, Quantidade e Padrão SKU da base.` : ''}`;
  } else {
    a = 'Sem taxonomia separada: as categorias vêm das colunas CLASSIF. GERAL da base de valores.';
  }
  const b = j.texto
    ? `<b>${escaparHtml(j.meses.join(', '))}</b> (último mês com algum valor ≠ 0 na base: ${escaparHtml(j.ultimo)}). A mesma janela vale para todos os produtos.`
    : 'A base não tem colunas mensais com valores.';
  // (c) 3 apresentações com mais unidades na janela (sem filtros), com a conta aberta
  let c = '';
  if (j.texto) {
    const linhas = await consultar(`SELECT sku, any_value(d_apres) AS apres, SUM(${exprJanelaPreco('und')}) u,
        SUM(${exprJanelaPreco('pf')}) p, SUM(${exprJanelaPreco('rcd')}) r, SUM(${exprJanelaPreco('rc')}) c
      FROM fato GROUP BY sku HAVING u > 0 AND p > 0 AND r > 0 AND c > 0 ORDER BY u DESC LIMIT 3`);
    const fmtV = (v) => fmt2.format(v);
    c = `<table class="tabela-validacao"><thead><tr><th>cd_apresentacao</th><th>Apresentação</th><th>Unidades</th><th>Valor PF</th>
      <th>Valor RCD</th><th>Valor RC</th><th>PF/UND</th><th>RCD/UND</th><th>RC/UND</th><th>Desc. Com.</th><th>Margem PDV</th></tr></thead><tbody>
      ${linhas.map((l) => {
        const pf = l.p / l.u, rcd = l.r / l.u, rc = l.c / l.u;
        return `<tr><td>${escaparHtml(l.sku)}</td><td>${escaparHtml(l.apres)}</td><td>${fmt0.format(l.u)}</td><td>${fmtV(l.p)}</td>
          <td>${fmtV(l.r)}</td><td>${fmtV(l.c)}</td>
          <td title="${fmtV(l.p)} ÷ ${fmt0.format(l.u)}">${reais(pf)}</td><td title="${fmtV(l.r)} ÷ ${fmt0.format(l.u)}">${reais(rcd)}</td>
          <td title="${fmtV(l.c)} ÷ ${fmt0.format(l.u)}">${reais(rc)}</td>
          <td title="1 − ${fmt2.format(rcd)} ÷ ${fmt2.format(pf)}">${percentual(1 - rcd / pf)}</td>
          <td title="(${fmt2.format(rc)} − ${fmt2.format(rcd)}) ÷ ${fmt2.format(rc)}">${percentual((rc - rcd) / rc)}</td></tr>`;
      }).join('')}</tbody></table>
      <p class="validacao-nota">Valores somados nos meses ${escaparHtml(j.texto)}, sem filtros. PF/UND = Σ PF ÷ Σ unidades (idem RCD e RC);
      Desc. Com. = 1 − RCD/UND ÷ PF/UND; Margem PDV = (RC/UND − RCD/UND) ÷ RC/UND. Passe o mouse nos valores para ver a conta.</p>`;
  }
  $('validacao-corpo').innerHTML = `<ol class="lista-validacao">
    <li><b>(a) Junção pela chave cd_apresentacao:</b> ${a}</li>
    <li><b>(b) Meses do preço médio:</b> ${b}</li>
    <li><b>(c) Exemplo de 3 apresentações:</b>${c || ' —'}</li></ol>`;
}

// a taxonomia mudou: refaz a junção e atualiza todas as páginas
let esperaTax = null;
async function taxonomiaMudou(imediato = false) {
  clearTimeout(esperaTax);
  const executar = async () => {
    if (!estado.conn) return;
    // base sem as colunas CLASSIF. GERAL: com taxonomia, os filtros Categoria 01–05 passam a existir
    const faltam = DIMENSOES.some((d) => dimDaTaxonomia(d.key) && !estado.dims.some((x) => x.key === d.key));
    await aplicarTaxonomia();
    if (faltam) {
      estado.dims = DIMENSOES.filter((d) => estado.dims.some((x) => x.key === d.key) || dimDaTaxonomia(d.key));
      prepararInterface();
    }
    await carregarLinhasCategorizacao();
    await atualizarTudo();
    atualizarValidacao();
    redesenharCatQuandoLivre();
  };
  if (imediato) return executar();
  esperaTax = setTimeout(executar, 400);
}

// ----- botões da tela de carregamento -----
$('input-taxonomia').addEventListener('change', async (e) => {
  const arquivo = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!arquivo) return;
  try {
    const mapa = lerTaxonomiaCsv(decodificarTexto(await arquivo.arrayBuffer()));
    if (!mapa.size) throw new Error('nenhuma apresentação no arquivo');
    estado.tax.mapa = mapa;
    estado.tax.atribs = mapa.atribs;
    estado.tax.antes = new Map();
    await salvarTaxonomia();
    avisoRapido(`Taxonomia carregada: ${inteiro(mapa.size)} apresentações (salva neste navegador)`);
    await taxonomiaMudou(true);
  } catch (erro) {
    alert('Não foi possível ler a taxonomia: ' + (erro && erro.message ? erro.message : erro));
  }
});
$('btn-tax-repo').addEventListener('click', async () => {
  if (!confirm('Descartar a taxonomia salva neste navegador e usar a do repositório (taxonomia.csv)?\n\nDica: exporte a taxonomia antes, se quiser guardar uma cópia.')) return;
  await bancoGravar('taxonomia', undefined);
  await carregarTaxonomiaRepositorio();
  estado.tax.antes = new Map();
  mostrarOrigemTaxonomia();
  avisoRapido(textoOrigemTaxonomia());
  await taxonomiaMudou(true);
});

// =====================================================================
// Página "Categorização"
// =====================================================================
const normCat = (v) => (v === undefined || v === null || v === '(vazio)' || v === '(não informado)' ? '' : String(v));
// N1–N5 atuais de uma apresentação (null = não está na taxonomia)
function niveisAtuais(l) {
  if (estado.tax.mapa) { const v = estado.tax.mapa.get(l.sku); return v ? v.n : null; }
  return l.base;
}
const semCategoria = (n) => !n || n.every((x) => !x);

async function carregarLinhasCategorizacao() {
  if (!estado.conn) return;
  const linhas = await consultar(`SELECT f.sku, any_value(d_apres) apres, any_value(d_produto) produto,
      any_value(d_corp) corp, any_value(d_molecula) mol, any_value(d_ct4) ct4, SUM(rcd_MAT0) rcd,
      ${estado.dims.map((d) => `any_value(f.d_${d.key}) AS "k_${d.key}"`).join(', ')},
      any_value(o.c1) b1, any_value(o.c2) b2, any_value(o.c3) b3, any_value(o.c4) b4, any_value(o.c5) b5
    FROM fato f JOIN cat_orig o ON o.rid = f.rid GROUP BY f.sku`);
  estado.tax.linhas = linhas.map((l) => ({
    ...l, rcd: l.rcd || 0, base: [l.b1, l.b2, l.b3, l.b4, l.b5].map(normCat),
    d: Object.fromEntries(estado.dims.map((d) => [d.key, l['k_' + d.key]])),
  }));
  montarFiltroDimCat();
  estado.tax.linhas.sort((a, b) => b.rcd - a.rcd);
  estado.tax.porSku = new Map(estado.tax.linhas.map((l) => [l.sku, l]));
}

// valores existentes num nível, respeitando o nível acima (hierarquia)
function valoresNivel(k, pai) {
  const set = new Set();
  const add = (n) => { if (n && n[k] && (k === 0 || !pai || n[k - 1] === pai)) set.add(n[k]); };
  if (estado.tax.mapa) estado.tax.mapa.forEach((v) => add(v.n));
  else (estado.tax.linhas || []).forEach((l) => add(l.base));
  return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
}

// muda N1–N5 de uma ou mais apresentações (valores null = não mexe)
function alterarCategorias(skus, novos) {
  const t = estado.tax;
  if (!t.mapa) {
    // vinha da base: a partir de agora a taxonomia é a do navegador (começa com os valores da base)
    t.mapa = new Map();
    for (const l of t.linhas || []) if (!semCategoria(l.base)) t.mapa.set(l.sku, { desc: l.apres, n: [...l.base] });
  }
  for (const sku of skus) {
    const atual = t.mapa.get(sku);
    if (!t.antes.has(sku)) t.antes.set(sku, atual ? [...atual.n] : null);
    const l = t.porSku && t.porSku.get(sku);
    const n = atual ? [...atual.n] : ['', '', '', '', ''];
    novos.forEach((v, k) => { if (v !== null && v !== undefined) n[k] = v.trim(); });
    t.mapa.set(sku, { desc: (atual && atual.desc) || (l && l.apres) || '', n, x: (atual && atual.x) || {} });
  }
  salvarTaxonomia();
  taxonomiaMudou();
}

function desfazerAlteracoes() {
  const t = estado.tax;
  if (!t.antes.size) return;
  if (!confirm(`Desfazer as alterações de ${t.antes.size} apresentações feitas nesta sessão?`)) return;
  t.antes.forEach((n, sku) => {
    if (n === null) t.mapa.delete(sku);
    else t.mapa.set(sku, { ...(t.mapa.get(sku) || { desc: '' }), n: [...n] });
  });
  t.antes = new Map();
  salvarTaxonomia();
  taxonomiaMudou(true);
}

function linhasFiltradasCat() {
  const t = estado.tax;
  const modo = $('cat-mostrar').value;
  const busca = normalizar($('cat-busca').value || '');
  const dim = $('cat-dim').value;
  const valorDim = $('cat-dim-valor').value;
  return (t.linhas || []).filter((l) => {
    if (dim && valorDim && l.d[dim] !== valorDim) return false;
    const n = niveisAtuais(l);
    if (modo === 'sem' && !semCategoria(n)) return false;
    if (modo === 'alt' && !t.antes.has(l.sku)) return false;
    if (!busca) return true;
    return normalizar([l.sku, l.apres, l.produto, l.corp, l.mol, l.ct4, l.d.conc, l.d.qtd, l.d.padrao, ...(n || [])].join(' ')).includes(busca);
  });
}

function desenharCategorizacao() {
  const t = estado.tax;
  if (!t.linhas) return;
  mostrarOrigemTaxonomia();
  // contador: sem categoria
  const totalRcd = t.linhas.reduce((s, l) => s + Math.max(0, l.rcd), 0);
  const sem = t.linhas.filter((l) => semCategoria(niveisAtuais(l)));
  const rcdSem = sem.reduce((s, l) => s + Math.max(0, l.rcd), 0);
  $('cat-contador').textContent = `${inteiro(sem.length)} ${sem.length === 1 ? 'apresentação' : 'apresentações'} sem categoria (${percentual(divisao(rcdSem, totalRcd))} do RCD MAT)`;
  $('btn-cat-desfazer').disabled = !t.antes.size;
  $('cat-bloco-tabela').hidden = t.modo !== 'tabela';
  $('cat-bloco-arvore').hidden = t.modo !== 'arvore';
  document.querySelectorAll('#cat-modo button').forEach((b) => b.classList.toggle('ativo', b.dataset.modo === t.modo));
  if (t.modo === 'arvore') desenharArvoreCat(); else desenharTabelaCat();
  desenharSemVendaCat();
}

function desenharTabelaCat() {
  const t = estado.tax;
  const lista = linhasFiltradasCat();
  const visiveis = lista.slice(0, MAX_LINHAS_CAT);
  t.visiveis = visiveis;
  for (const s of [...t.selecionadas]) if (!t.porSku.has(s)) t.selecionadas.delete(s);
  const campo = (l, n, k) => `<input class="cat-campo" data-sku="${escaparHtml(l.sku)}" data-k="${k}" value="${escaparHtml(n ? n[k] : '')}"
    placeholder="${k === 0 && semCategoria(n) ? SEM_CATEGORIA : ''}" autocomplete="off">`;
  const corpo = visiveis.map((l) => {
    const n = niveisAtuais(l);
    const novo = estado.tax.mapa && !estado.tax.mapa.has(l.sku);
    const semCat = semCategoria(n);
    const alterado = t.antes.has(l.sku);
    return `<tr class="${semCat ? 'cat-sem' : ''}${alterado ? ' cat-alterada' : ''}">
      <td><input type="checkbox" class="cat-sel" data-sku="${escaparHtml(l.sku)}" ${t.selecionadas.has(l.sku) ? 'checked' : ''}></td>
      <td class="cat-cod">${escaparHtml(l.sku)}${novo ? ' <span class="selo-novo">NOVO</span>' : ''}</td>
      <td class="cat-texto" title="${escaparHtml(l.apres)}">${escaparHtml(l.apres)}</td>
      <td class="cat-texto">${escaparHtml(l.produto)}</td><td class="cat-texto">${escaparHtml(l.corp)}</td>
      <td class="cat-texto">${escaparHtml(l.mol)}</td><td class="cat-texto" title="${escaparHtml(l.ct4)}">${escaparHtml(l.ct4)}</td>
      <td class="cat-num">${inteiro(l.rcd)}</td>
      ${[0, 1, 2, 3, 4].map((k) => `<td>${campo(l, n, k)}</td>`).join('')}
      <td class="cat-status">${alterado ? 'alterado' : semCat ? SEM_CATEGORIA : ''}</td></tr>`;
  }).join('');
  const todasMarcadas = visiveis.length && visiveis.every((l) => t.selecionadas.has(l.sku));
  $('tabela-cat').innerHTML = `<thead><tr>
      <th><input type="checkbox" id="cat-sel-todas" ${todasMarcadas ? 'checked' : ''} title="Selecionar as linhas mostradas"></th>
      <th>cd_apresentacao</th><th>Apresentação</th><th>Produto</th><th>Corporação</th><th>Molécula</th>
      <th>Classe Terapêutica Nível 4</th><th>RCD MAT</th><th>N1</th><th>N2</th><th>N3</th><th>N4</th><th>N5</th><th>Status</th>
    </tr></thead><tbody>${corpo || '<tr><td colspan="14" class="cat-vazio">Nenhuma apresentação com este filtro.</td></tr>'}</tbody>`;
  $('cat-nota').textContent = lista.length > visiveis.length
    ? `Mostrando ${inteiro(visiveis.length)} de ${inteiro(lista.length)} apresentações (maiores RCD MAT). Use a busca para achar as demais.`
    : `${inteiro(lista.length)} apresentações.`;
  $('cat-massa-qtd').textContent = t.selecionadas.size ? `${inteiro(t.selecionadas.size)} selecionadas` : 'nenhuma selecionada';
  $('btn-cat-aplicar').disabled = !t.selecionadas.size;
}

// Árvore N1 > N2 > N3 > N4 > N5 com nº de SKUs e RCD MAT de cada nó
function desenharArvoreCat() {
  const raiz = { filhos: new Map(), skus: 0, rcd: 0 };
  for (const l of estado.tax.linhas) {
    const n = niveisAtuais(l);
    const caminho = semCategoria(n) ? [SEM_CATEGORIA] : n.map((x) => (!x || x === '-' ? SEM_DETALHAMENTO : x));
    raiz.skus++; raiz.rcd += l.rcd;
    let no = raiz;
    for (const nome of caminho) {
      if (!no.filhos.has(nome)) no.filhos.set(nome, { filhos: new Map(), skus: 0, rcd: 0 });
      no = no.filhos.get(nome);
      no.skus++; no.rcd += l.rcd;
    }
  }
  const html = (no, nivel) => [...no.filhos].sort((a, b) => b[1].rcd - a[1].rcd).map(([nome, f]) => {
    const info = `<span class="arv-nome${nome === SEM_CATEGORIA ? ' arv-sem' : ''}">${escaparHtml(nome)}</span>
      <span class="arv-info">${inteiro(f.skus)} SKUs · RCD MAT ${abreviar(f.rcd)} · ${percentual(divisao(f.rcd, raiz.rcd))}</span>`;
    if (!f.filhos.size) return `<div class="arv-folha arv-n${nivel}">${info}</div>`;
    return `<details class="arv-n${nivel}" ${nivel === 1 ? 'open' : ''}><summary>N${nivel} · ${info}</summary>${html(f, nivel + 1)}</details>`;
  }).join('');
  $('cat-arvore').innerHTML = `<div class="arv-total">Total: ${inteiro(raiz.skus)} SKUs · RCD MAT ${abreviar(raiz.rcd)}</div>${html(raiz, 1)}`;
}

// códigos da taxonomia que não existem na base carregada
function desenharSemVendaCat() {
  const t = estado.tax;
  const codigos = t.mapa ? [...t.mapa].filter(([c]) => !t.porSku.has(c)) : [];
  $('cat-bloco-semvenda').hidden = !codigos.length;
  if (!codigos.length) return;
  $('cat-semvenda-titulo').textContent = `Códigos na taxonomia sem venda na base (${inteiro(codigos.length)})`;
  $('tabela-cat-semvenda').innerHTML = `<thead><tr><th>cd_apresentacao</th><th>N1</th><th>N2</th><th>N3</th><th>N4</th><th>N5</th></tr></thead>
    <tbody>${codigos.slice(0, 2000).map(([c, v]) => `<tr><td>${escaparHtml(c)}</td>${v.n.map((x) => `<td>${escaparHtml(x)}</td>`).join('')}</tr>`).join('')}</tbody>`;
}

// ----- caixa com busca (uma só, reaproveitada por todos os campos N1–N5) -----
const caixaCat = { input: null, original: '' };
function abrirOpcoesCat(input) {
  caixaCat.input = input;
  const k = Number(input.dataset.k);
  let pai = null;
  if (k > 0) {
    // nível acima: o da mesma linha (ou o da edição em massa)
    const vizinho = input.closest('tr, .cat-massa').querySelector(`[data-k="${k - 1}"]`);
    pai = vizinho ? vizinho.value.trim() : null;
  }
  const texto = normalizar(input.value || '');
  const todos = valoresNivel(k, pai || null);
  const opcoes = todos.filter((v) => !texto || normalizar(v).includes(texto)).slice(0, 200);
  const painel = $('cat-opcoes');
  const digitado = input.value.trim();
  const novo = digitado && !todos.some((v) => v === digitado) ? `<div class="cat-op cat-op-novo" data-v="${escaparHtml(digitado)}">+ Usar novo valor "${escaparHtml(digitado)}"</div>` : '';
  painel.innerHTML = novo + (opcoes.map((v) => `<div class="cat-op" data-v="${escaparHtml(v)}">${escaparHtml(v)}</div>`).join('')
    || (novo ? '' : `<div class="cat-op-vazio">${pai ? `Nenhum valor em "${escaparHtml(pai)}". Digite um novo.` : 'Digite um valor novo.'}</div>`));
  const r = input.getBoundingClientRect();
  Object.assign(painel.style, { left: r.left + 'px', top: r.bottom + 2 + 'px', minWidth: Math.max(r.width, 200) + 'px' });
  painel.hidden = false;
}
function fecharOpcoesCat() { $('cat-opcoes').hidden = true; }
// redesenha a tabela só quando nenhum campo dela está em edição (não tira o foco de quem digita)
function redesenharCatQuandoLivre() {
  if (estado.pagina !== 'cat') return;
  const ativo = document.activeElement;
  if (ativo && ativo.closest && ativo.closest('#tabela-cat input.cat-campo')) { estado.tax.redesenhar = true; return; }
  estado.tax.redesenhar = false;
  desenharCategorizacao();
}
function confirmarCampoCat(input) {
  const valor = input.value.trim();
  if (input.dataset.sku) {
    const l = estado.tax.porSku.get(input.dataset.sku);
    const n = niveisAtuais(l);
    if ((n ? n[Number(input.dataset.k)] : '') === valor) return;
    const novos = [null, null, null, null, null];
    novos[Number(input.dataset.k)] = valor;
    alterarCategorias([input.dataset.sku], novos);
    // marca a linha na hora (a tabela inteira é redesenhada depois)
    const tr = input.closest('tr');
    tr.classList.add('cat-alterada');
    tr.classList.toggle('cat-sem', semCategoria(niveisAtuais(l)));
    tr.querySelector('.cat-status').textContent = 'alterado';
  }
}

$('pagina-cat').addEventListener('focusin', (e) => {
  const input = e.target.closest('.cat-campo, .cat-massa-campo');
  if (!input) return;
  caixaCat.original = input.value;
  abrirOpcoesCat(input);
});
$('pagina-cat').addEventListener('input', (e) => {
  const input = e.target.closest('.cat-campo, .cat-massa-campo');
  if (input) abrirOpcoesCat(input);
});
$('pagina-cat').addEventListener('focusout', (e) => {
  const input = e.target.closest('.cat-campo');
  if (!input) { if (e.target.closest('.cat-massa-campo')) setTimeout(fecharOpcoesCat, 150); return; }
  // pequena espera: o clique numa opção acontece antes de confirmar
  setTimeout(() => {
    if (document.activeElement === input) return;
    fecharOpcoesCat();
    confirmarCampoCat(input);
    if (estado.tax.redesenhar) setTimeout(redesenharCatQuandoLivre, 600);
  }, 150);
});
$('pagina-cat').addEventListener('keydown', (e) => {
  const input = e.target.closest('.cat-campo, .cat-massa-campo');
  if (!input) return;
  if (e.key === 'Enter') { e.preventDefault(); fecharOpcoesCat(); input.blur(); }
  if (e.key === 'Escape') { input.value = caixaCat.original; fecharOpcoesCat(); input.blur(); }
});
$('cat-opcoes').addEventListener('mousedown', (e) => {
  const op = e.target.closest('.cat-op');
  if (!op || !caixaCat.input) return;
  e.preventDefault();
  caixaCat.input.value = op.dataset.v;
  fecharOpcoesCat();
  caixaCat.input.blur();
});

// seleção e edição em massa
$('tabela-cat').addEventListener('change', (e) => {
  const t = estado.tax;
  if (e.target.id === 'cat-sel-todas') {
    for (const l of t.visiveis || []) { if (e.target.checked) t.selecionadas.add(l.sku); else t.selecionadas.delete(l.sku); }
    desenharTabelaCat();
  } else if (e.target.classList.contains('cat-sel')) {
    if (e.target.checked) t.selecionadas.add(e.target.dataset.sku); else t.selecionadas.delete(e.target.dataset.sku);
    $('cat-massa-qtd').textContent = t.selecionadas.size ? `${inteiro(t.selecionadas.size)} selecionadas` : 'nenhuma selecionada';
    $('btn-cat-aplicar').disabled = !t.selecionadas.size;
  }
});
$('btn-cat-aplicar').addEventListener('click', () => {
  const t = estado.tax;
  const campos = [...document.querySelectorAll('.cat-massa-campo')];
  const novos = campos.map((c) => (c.value.trim() ? c.value.trim() : null)); // vazio = não mexe
  if (!t.selecionadas.size || novos.every((v) => v === null)) { avisoRapido('Escolha as linhas e ao menos um nível para aplicar.'); return; }
  alterarCategorias([...t.selecionadas], novos);
  avisoRapido(`Categorias aplicadas a ${inteiro(t.selecionadas.size)} apresentações`);
  t.selecionadas.clear();
  campos.forEach((c) => { c.value = ''; });
});

// ----- exportações (CSV ";" em UTF-8, abre direto no Excel) -----
function baixarCsv(nome, cab, linhas) {
  const q = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const texto = '﻿' + [cab, ...linhas].map((l) => l.map(q).join(';')).join('\r\n') + '\r\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
// taxonomia completa: todas as apresentações da base + códigos que só existem na taxonomia
// colunas na mesma ordem do arquivo: código; [descrição]; Concentracao…PADRÃO SKU; N1–N5; Classif. Mol. 1 e 2
function cabecalhoTax(comDesc) {
  const presentes = ATRIBS_TAX.filter((a) => (estado.tax.atribs || []).includes(a.key));
  return [COL_SKU, ...(comDesc ? ['Apresentacao Desc Longa'] : []),
    ...presentes.filter((a) => !a.depois).map((a) => a.col), ...COLS_TAX, ...presentes.filter((a) => a.depois).map((a) => a.col)];
}
function linhaTax(cod, desc, n, x, comDesc) {
  const presentes = ATRIBS_TAX.filter((a) => (estado.tax.atribs || []).includes(a.key));
  const v = (a) => (x || {})[a.key] || '';
  return [cod, ...(comDesc ? [desc || ''] : []), ...presentes.filter((a) => !a.depois).map(v), ...(n || ['', '', '', '', '']),
    ...presentes.filter((a) => a.depois).map(v)];
}
// taxonomia completa: todas as apresentações da base + códigos que só existem na taxonomia
function linhasTaxonomiaCompleta(comDesc) {
  const t = estado.tax;
  const xDe = (c) => (t.mapa && t.mapa.get(c) ? t.mapa.get(c).x : {});
  const linhas = (t.linhas || []).map((l) => linhaTax(l.sku, l.apres, niveisAtuais(l), xDe(l.sku), comDesc));
  if (t.mapa) t.mapa.forEach((v, c) => { if (!t.porSku.has(c)) linhas.push(linhaTax(c, v.desc, v.n, v.x, comDesc)); });
  return linhas;
}
$('btn-cat-exportar').addEventListener('click', () => baixarCsv('taxonomia_completa.csv', cabecalhoTax(true), linhasTaxonomiaCompleta(true)));
$('btn-cat-exportar-alt').addEventListener('click', () => {
  const t = estado.tax;
  if (!t.antes.size) { avisoRapido('Nenhuma alteração nesta sessão.'); return; }
  const linhas = [...t.antes.keys()].map((sku) => {
    const l = t.porSku.get(sku);
    const v = t.mapa.get(sku);
    return linhaTax(sku, (l && l.apres) || (v && v.desc), v ? v.n : null, v ? v.x : {}, true);
  });
  baixarCsv('taxonomia_alteracoes.csv', cabecalhoTax(true), linhas);
});
// para o repositório: só códigos e classificações (nenhum nome de produto, corporação etc.)
$('btn-cat-exportar-repo').addEventListener('click', () => {
  const linhas = linhasTaxonomiaCompleta(false).filter((l) => l.slice(1).some(Boolean));
  baixarCsv('taxonomia.csv', cabecalhoTax(false), linhas);
});

$('btn-cat-desfazer').addEventListener('click', desfazerAlteracoes);
$('cat-mostrar').addEventListener('change', desenharCategorizacao);
// filtro por qualquer dimensão da base (Concentração, Quantidade, Padrão SKU…)
function montarFiltroDimCat() {
  const sel = $('cat-dim');
  const atual = sel.value;
  sel.innerHTML = '<option value="">(qualquer)</option>' + estado.dims.filter((d) => !NIVEIS_TAX.includes(d.key))
    .map((d) => `<option value="${d.key}">${escaparHtml(d.rotulo)}</option>`).join('');
  sel.value = estado.dims.some((d) => d.key === atual) ? atual : '';
  montarValoresDimCat();
}
function montarValoresDimCat() {
  const dim = $('cat-dim').value;
  const sel = $('cat-dim-valor');
  const atual = sel.value;
  const valores = dim ? [...new Set((estado.tax.linhas || []).map((l) => l.d[dim]))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true })) : [];
  sel.innerHTML = '<option value="">(todos)</option>' + valores.map((v) => `<option value="${escaparHtml(v)}">${escaparHtml(v)}</option>`).join('');
  sel.value = valores.includes(atual) ? atual : '';
  sel.disabled = !dim;
}
$('cat-dim').addEventListener('change', () => { montarValoresDimCat(); desenharCategorizacao(); });
$('cat-dim-valor').addEventListener('change', desenharCategorizacao);
$('cat-busca').addEventListener('input', () => { clearTimeout(estado.tax.tempoBusca); estado.tax.tempoBusca = setTimeout(desenharCategorizacao, 200); });
document.querySelectorAll('#cat-modo button').forEach((b) => b.addEventListener('click', () => { estado.tax.modo = b.dataset.modo; desenharCategorizacao(); }));
document.addEventListener('mousedown', (e) => { if (!e.target.closest('#cat-opcoes, .cat-campo, .cat-massa-campo')) fecharOpcoesCat(); });

estado.promessaTax = carregarFonteTaxonomia();

// =====================================================================
// Radar de lançamentos: em que faixa de faturamento cada lançamento vai
// fechar o Ano 1 (tudo em RCD). Fica na Lançamentos Mercado (Visão "Radar");
// os filtros do Radar valem também na Lançamentos Mapa.
//  - M1 = mês de lançamento da página ("Considerar data de" e Nível);
//    Ano 1 = RCD de M1 a M12; Ano 2 = M13 a M24.
//  - Histórico: todos os lançamentos com M1 dentro da base e ao menos 12 meses
//    de dados, INCLUSIVE os descontinuados depois (na regra padrão: zerado nos
//    12 primeiros meses da base, sem exigir venda no último mês). Respeita os
//    filtros da página Filtros; ignora o período "Lançados desde … até".
//  - Multiplicador no mês k (1 a 11) = Ano 1 ÷ RCD acumulado de M1 a Mk, em cada
//    lançamento do histórico; previsão = acumulado até Mk × P50 (P25 a P75 = intervalo).
//    No nível Apresentação, separado por Tipo quando o Tipo tem ≥ MIN_TIPO_RADAR lançamentos.
//  - A partir de M12 vale o Ano 1 real.
// =====================================================================
// Faixas do Ano 1 (RCD), da menor para a maior: nome, limite superior (exclusivo) e cor.
// Para mudar limites, nomes ou cores, mude SÓ esta lista.
const FAIXAS_RADAR = [
  { nome: 'Lançamento comum', ate: 2e6, cor: '#D5DFEA' },
  { nome: 'Bom', ate: 5e6, cor: '#A8C5E2' },
  { nome: 'Forte', ate: 10e6, cor: '#6E9FD1' },
  { nome: 'Excelente', ate: 15e6, cor: '#3A6FAE' },
  { nome: 'Super lançamento', ate: Infinity, cor: '#183F70' },
];
const TIPOS_RADAR = ['Marca nova', 'Extensão de linha'];
const MIN_TIPO_RADAR = 20; // lançamentos no histórico para usar os multiplicadores do próprio Tipo
const MESES_RADAR = 24; // M1 a M24 nos benchmarks, no gráfico e no filtro "Mês de vida"
const ABERTA_RADAR = 'Ainda não fechou'; // opção do filtro "Faixa real" (lançamentos antes de M12)
const COR_LANC_RADAR = '#E07B53';

const faixaRadar = (v) => (valido(v) ? FAIXAS_RADAR.findIndex((f) => v < f.ate) : -1);
const fmtMi = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
function limitesFaixaRadar(i) {
  const ate = FAIXAS_RADAR[i].ate;
  const de = i ? FAIXAS_RADAR[i - 1].ate : 0;
  const mi = (v) => `R$ ${fmtMi.format(v / 1e6)} Mi`;
  if (!de) return `abaixo de ${mi(ate)}`;
  if (ate === Infinity) return `${mi(de)} ou mais`;
  return `${mi(de)} a ${fmtMi.format(ate / 1e6)} Mi`;
}
function chipFaixaRadar(i) {
  if (!(i >= 0)) return '-';
  const f = FAIXAS_RADAR[i];
  return `<span class="chip-faixa${i >= 3 ? ' escuro' : ''}" style="background:${f.cor}" title="${limitesFaixaRadar(i)}">${escaparHtml(f.nome)}</span>`;
}

// Percentil com interpolação linear (igual ao PERCENTIL.INC do Excel) de uma lista ordenada.
// "pular" = posição de um valor a deixar de fora (leave-one-out), sem copiar a lista.
function percentilOrdenado(s, p, pular = -1) {
  const n = s.length - (pular >= 0 ? 1 : 0);
  if (n <= 0) return null;
  const v = (j) => s[pular >= 0 && j >= pular ? j + 1 : j];
  const pos = p * (n - 1);
  const i = Math.floor(pos);
  const f = pos - i;
  return f ? v(i) + (v(i + 1) - v(i)) * f : v(i);
}
// primeira posição de v numa lista ordenada (-1 se não estiver)
function posicaoOrdenada(s, v) {
  let a = 0, b = s.length;
  while (a < b) { const m = (a + b) >> 1; if (s[m] < v) a = m + 1; else b = m; }
  return s[a] === v ? a : -1;
}

estado.radarFiltros = { prev: new Set(), real: new Set(), tipo: new Set(), de: '', ate: '' };
estado.radarCache = new Map();
const filtrosRadarAtivos = () => {
  const F = estado.radarFiltros;
  return F.prev.size > 0 || F.real.size > 0 || F.tipo.size > 0 || F.de !== '' || F.ate !== '';
};
const visaoRadar = () => $('lanc-visao').value === 'radar';

// ----- histórico e modelo (multiplicadores, backtest e benchmarks) -----
// O histórico é SEMPRE o mercado inteiro (sem os filtros da página Filtros): a faixa de um lançamento
// é a mesma em qualquer filtro. Os filtros só escolhem quais lançamentos aparecem.
async function historicoRadar(modo, marca) {
  const where = '';
  const chave = JSON.stringify(['historico', modo, marca]);
  if (estado.radarCache.has(chave)) return estado.radarCache.get(chave);
  const crit = exprMesLancSku(modo);
  const ult = crit.ult;
  const unidade = marca ? 'd_produto' : 'd_apres';
  const somas = estado.meses.map((_, t) => `SUM(COALESCE(rcd_m${t}, 0)) AS r_${t}`).join(', ');
  // 1º mês com venda de cada marca, na base inteira (sem os filtros): define o Tipo
  const [linhas, marcas] = await Promise.all([
    consultar(`WITH b AS (SELECT *, ${crit.lancSku} AS l_sku, ${unidade} AS unidade, ${crit.colunas} FROM fato ${where})
      SELECT unidade, min(l_sku) AS l, ${somas} FROM b
      GROUP BY unidade HAVING ${crit.condHist} AND min(l_sku) >= 0 AND min(l_sku) + 11 <= ${ult}`),
    consultar(`SELECT d_produto AS marca, min(${crit.vendaBase}) AS f FROM fato GROUP BY 1`),
  ]);
  const primeira = new Map(marcas.map((m) => [m.marca, m.f]));
  const marcaDe = marca ? null : new Map((await consultar(`SELECT d_apres AS u, min(f) AS f FROM (
      SELECT DISTINCT d_apres, d_produto FROM fato ${where}) x
      JOIN (SELECT d_produto, min(${crit.vendaBase}) AS f FROM fato GROUP BY 1) m USING (d_produto) GROUP BY 1`))
    .map((r) => [r.u, r.f]));
  const hist = linhas.map((l) => {
    const L = l.l;
    const ac = [];
    let s = 0;
    for (let k = 0; k < Math.min(MESES_RADAR, ult - L + 1); k++) { s += l['r_' + (L + k)] || 0; ac.push(s); }
    const f = marca ? null : marcaDe.get(l.unidade);
    return { nome: l.unidade, L, ac, ano1: ac[11], faixa: faixaRadar(ac[11]), tipo: marca ? null : valido(f) && f < L ? 1 : 0 };
  });
  const modelo = montarModeloRadar(hist, marca);
  Object.assign(modelo, { ult, primeira });
  estado.radarCache.set(chave, modelo);
  return modelo;
}

function multiplicadoresRadar(lista) {
  const ord = [];
  const p = [];
  for (let k = 1; k <= 11; k++) {
    ord[k] = lista.filter((h) => h.ac[k - 1] > 0).map((h) => h.ano1 / h.ac[k - 1]).sort((a, b) => a - b);
    p[k] = [0.25, 0.5, 0.75].map((q) => percentilOrdenado(ord[k], q));
  }
  return { n: lista.length, ord, p };
}

function montarModeloRadar(hist, marca) {
  const todos = multiplicadoresRadar(hist);
  const porTipo = marca ? null : [0, 1].map((t) => multiplicadoresRadar(hist.filter((h) => h.tipo === t)));
  // multiplicadores usados para um lançamento de cada Tipo: os do próprio Tipo, se tiver lançamentos suficientes
  const grupo = (tipo) => (porTipo && tipo !== null && porTipo[tipo].n >= MIN_TIPO_RADAR ? porTipo[tipo] : todos);
  return { hist, marca, todos, porTipo, grupo, bench: benchmarksRadar(hist), backtest: backtestRadar(hist, todos, porTipo) };
}

// Backtest leave-one-out: cada lançamento do histórico é previsto em k = 2 a 12 com os
// multiplicadores calculados SEM ele (o valor dele sai da lista ordenada antes do percentil).
function backtestRadar(hist, todos, porTipo) {
  const meses = [];
  for (let k = 2; k <= 12; k++) {
    const pares = [];
    for (const h of hist) {
      let prev;
      if (k === 12) prev = h.ano1; // em M12 o Ano 1 já é real
      else {
        const proprio = porTipo && h.tipo !== null ? porTipo[h.tipo] : null;
        const g = proprio && proprio.n - 1 >= MIN_TIPO_RADAR ? proprio : todos;
        const ac = h.ac[k - 1];
        const s = g.ord[k];
        const pular = ac > 0 ? posicaoOrdenada(s, h.ano1 / ac) : -1;
        const m = percentilOrdenado(s, 0.5, pular);
        if (m === null) continue;
        prev = ac * m;
      }
      pares.push({ nome: h.nome, prev: faixaRadar(prev), real: h.faixa });
    }
    const n = pares.length;
    const porFaixa = FAIXAS_RADAR.map((_, i) => {
      const previstos = pares.filter((x) => x.prev === i);
      return { n: previstos.length, acerto: divisao(previstos.filter((x) => x.real === i).length, previstos.length) };
    });
    meses.push({
      k, n, pares, porFaixa,
      exata: divisao(pares.filter((x) => x.prev === x.real).length, n),
      umaFaixa: divisao(pares.filter((x) => Math.abs(x.prev - x.real) <= 1).length, n),
    });
  }
  return meses;
}

// Corredor P25–P75 do RCD acumulado (M1 a M24) dos lançamentos que fecharam o Ano 1 em cada faixa,
// e a referência da faixa: o lançamento com o Ano 1 mais próximo da mediana da faixa.
function benchmarksRadar(hist) {
  return FAIXAS_RADAR.map((_, i) => {
    const membros = hist.filter((h) => h.faixa === i);
    const mediana = percentilOrdenado(membros.map((h) => h.ano1).sort((a, b) => a - b), 0.5);
    let ref = null;
    for (const h of membros) {
      const d = Math.abs(h.ano1 - mediana);
      const dr = ref ? Math.abs(ref.ano1 - mediana) : Infinity;
      if (d < dr || (d === dr && (h.ac.length > ref.ac.length || (h.ac.length === ref.ac.length && h.nome < ref.nome)))) ref = h;
    }
    const corredor = Array.from({ length: MESES_RADAR }, (_, m) => {
      const v = membros.map((h) => h.ac[m]).filter(valido).sort((a, b) => a - b);
      return { n: v.length, p25: percentilOrdenado(v, 0.25), p50: percentilOrdenado(v, 0.5), p75: percentilOrdenado(v, 0.75) };
    });
    return { i, n: membros.length, mediana, ref, corredor };
  });
}

// ----- lançamentos monitorados (a lista da página) -----
function classificarRadar(itens, N, modelo, marca) {
  const { ult, bench } = modelo;
  const unidades = new Map();
  for (const it of itens) {
    let u = unidades.get(it.unidade);
    if (!u) unidades.set(it.unidade, (u = { nome: it.unidade, L: it.L, r: new Array(N).fill(0), f: null }));
    for (let t = Math.max(0, it.L); t < N; t++) u.r[t] += it.r[t];
    const f = modelo.primeira.get(it.marca);
    if (valido(f) && (u.f === null || f < u.f)) u.f = f;
  }
  const porUnidade = new Map();
  for (const u of unidades.values()) {
    const k = Math.max(0, ult - u.L + 1); // mês de vida atual (M1 = mês de lançamento)
    const acum = (m) => { let s = 0; for (let t = u.L; t < u.L + m && t <= ult; t++) s += u.r[t]; return s; };
    const tipo = marca ? null : u.f !== null && u.f < u.L ? 1 : 0;
    const g = modelo.grupo(tipo);
    const prever = (m) => {
      const mult = g.p[m];
      if (!mult || mult[1] === null) return null;
      const a = acum(m);
      return { p25: a * mult[0], p50: a * mult[1], p75: a * mult[2] };
    };
    const curva = []; // RCD acumulado de M1 a Mm (m até o mês de vida, no máximo M24), para o gráfico
    for (let m = 0, s = 0; m < Math.min(k, MESES_RADAR); m++) { s += u.r[u.L + m]; curva.push(s); }
    const info = { nome: u.nome, L: u.L, k, curva, acum: acum(k), tipo, grupoProprio: g !== modelo.todos, prev: null, faixaPrev: -1, faixaReal: -1, faixaAnt: -1 };
    if (k >= 12) {
      info.ano1 = acum(12);
      info.faixaReal = info.faixaPrev = faixaRadar(info.ano1);
      info.prev = { p25: info.ano1, p50: info.ano1, p75: info.ano1, real: true };
    } else if (k >= 1) {
      info.prev = prever(k);
      if (info.prev) info.faixaPrev = faixaRadar(info.prev.p50);
    }
    if (k >= 6) { const m6 = prever(6); info.faixaM6 = m6 ? faixaRadar(m6.p50) : -1; } // colunas das tabelas
    if (k >= 2 && k <= 12) { // faixa prevista no mês anterior (para "Mudou de faixa")
      const antes = prever(k - 1);
      if (antes) info.faixaAnt = faixaRadar(antes.p50);
    }
    info.mudou = info.faixaAnt >= 0 && info.faixaPrev >= 0 ? Math.sign(info.faixaPrev - info.faixaAnt) : 0;
    // índice de ritmo: acumulado ÷ acumulado da referência da faixa prevista no mesmo mês
    const refAc = (b, m) => (b && b.ref && m >= 1 && m <= b.ref.ac.length ? b.ref.ac[m - 1] : null);
    if (info.faixaPrev >= 0) {
      info.ref = bench[info.faixaPrev].ref;
      info.ritmo = divisao(info.acum, refAc(bench[info.faixaPrev], k));
    }
    // referência mais próxima: a curva de referência mais perto do acumulado no mesmo mês
    let melhor = null;
    for (const b of bench) {
      const v = refAc(b, k);
      if (!(v > 0) || !(info.acum > 0)) continue;
      const d = Math.abs(Math.log(info.acum / v));
      if (!melhor || d < melhor.d) melhor = { d, b };
    }
    info.proxima = melhor ? melhor.b : null;
    // M13 a M24: ritmo do Ano 2 contra o corredor da faixa real
    if (k >= 13 && k <= MESES_RADAR && info.faixaReal >= 0) {
      info.ano2 = info.acum - info.ano1;
      const c = bench[info.faixaReal].corredor[k - 1];
      if (c && c.n) info.ano2Status = info.acum < c.p25 ? 'abaixo' : info.acum > c.p75 ? 'acima' : 'dentro';
    }
    porUnidade.set(u.nome, info);
  }
  return { modelo, porUnidade };
}

// ----- colunas "Faixa prevista" / "Faixa real" das tabelas e bolhas por faixa (Mercado e Mapa) -----
// códigos: 0 a 4 = faixa (FAIXAS_RADAR); -1 = "Em andamento" (Faixa real antes de M12); -2 = "—" (não é lançamento)
const FX_PREV = '__fprev';
const FX_REAL = '__freal';
const COR_FX_ANDAMENTO = '#BFC5CE';
const COR_FX_SEM = '#E3E3E3';
function codigosFaixa(info) {
  if (!info) return { fp: -2, fr: -2 };
  // prevista: a do último mês com dado; depois de M12, a prevista em M6 (para comparar com a real)
  const fp = info.k >= 12 ? info.faixaM6 : info.faixaPrev;
  return { fp: fp >= 0 ? fp : -2, fr: info.k >= 12 ? info.faixaReal : -1 };
}
const nomeFaixaCod = (c, semLancamento = 'Não é lançamento') => (c >= 0 ? FAIXAS_RADAR[c].nome : c === -1 ? 'Em andamento' : semLancamento);
const corFaixaCod = (c) => (c >= 0 ? FAIXAS_RADAR[c].cor : c === -1 ? COR_FX_ANDAMENTO : COR_FX_SEM);
// ordem das faixas (comum → super), com "—" e "Em andamento" antes da menor
const ordemFaixaNome = (nome) => { const i = FAIXAS_RADAR.findIndex((f) => f.nome === nome); return i >= 0 ? i : nome === 'Em andamento' ? -1 : -2; };
function htmlFaixaCod(c) {
  if (c === -1) return '<span class="faixa-andamento">Em andamento</span>';
  if (!(c >= 0)) return '—';
  return chipFaixaRadar(c);
}
// Classificação de mercado: todos os lançamentos da base (sem os filtros da página Filtros e sem o período
// "Lançados desde"), com o Ano 1 do nível pedido: Apresentação = o SKU; Produto/Marca = a marca inteira.
async function classificacaoMercado(modo, marca) {
  const chave = JSON.stringify(['mercado', modo, marca]);
  if (estado.radarCache.has(chave)) return estado.radarCache.get(chave);
  const modelo = await historicoRadar(modo, marca);
  const d = await buscarLancamentos({ modo, marca, ini: 0, fim: estado.meses.length - 1, semFiltro: true });
  const r = { modelo, porUnidade: classificarRadar(d.itens, d.N, modelo, marca).porUnidade };
  estado.radarCache.set(chave, r);
  return r;
}
// Faixas dos lançamentos da página nos DOIS níveis (a linha de Produto mostra a faixa da marca,
// a de Apresentação a do SKU), pela lógica de mercado; grava em cada SKU lançado os códigos do nível da página.
async function prepararFaixas(dados, modo, marca) {
  if (!dados) return;
  if (!dados.todos) dados.todos = dados.itens;
  const [pag, outro] = await Promise.all([classificacaoMercado(modo, marca), classificacaoMercado(modo, !marca)]);
  if (!dados.radar) dados.radar = pag;
  dados.faixas = { pagina: pag.porUnidade, marca: marca ? pag.porUnidade : outro.porUnidade, apres: marca ? outro.porUnidade : pag.porUnidade };
  for (const it of dados.todos) Object.assign(it, codigosFaixa(pag.porUnidade.get(it.unidade)));
}
// faixa de uma linha da tabela (ou bolha) pela dimensão do nível: Lançamento, Produto ou Apresentação
function codigosFaixaLinha(dados, dim, nome) {
  if (!dados || !dados.faixas) return { fp: -2, fr: -2 };
  const mapa = dim === LANC ? dados.faixas.pagina : dim === 'produto' ? dados.faixas.marca : dim === 'apres' ? dados.faixas.apres : null;
  return mapa ? codigosFaixa(mapa.get(nome)) : { fp: -2, fr: -2 };
}

function passaRadar(info, marca) {
  const F = estado.radarFiltros;
  if (!info) return false;
  if (F.prev.size && !(info.faixaPrev >= 0 && F.prev.has(FAIXAS_RADAR[info.faixaPrev].nome))) return false;
  if (F.real.size && !F.real.has(info.faixaReal >= 0 ? FAIXAS_RADAR[info.faixaReal].nome : ABERTA_RADAR)) return false;
  if (F.de !== '' && info.k < Number(F.de)) return false;
  if (F.ate !== '' && info.k > Number(F.ate)) return false;
  if (F.tipo.size && !marca && !F.tipo.has(TIPOS_RADAR[info.tipo])) return false; // Tipo só no nível Apresentação
  return true;
}

// Aplica os filtros do Radar à lista de lançamentos de uma página (dados.todos = lista sem eles).
// Com os filtros vazios (e sem a Visão Radar), não calcula nada: a página fica como antes.
async function aplicarRadar(dados, modo, marca, sempre) {
  if (!dados) return;
  if (!dados.todos) dados.todos = dados.itens;
  const ativos = filtrosRadarAtivos();
  if (!ativos && !sempre) { dados.itens = dados.todos; return; }
  if (!dados.radar) dados.radar = await classificacaoMercado(modo, marca);
  dados.itens = ativos ? dados.todos.filter((it) => passaRadar(dados.radar.porUnidade.get(it.unidade), marca)) : dados.todos;
}

function textoHistoricoRadar(modelo) {
  const n = modelo.hist.length;
  let t = `Histórico: ${inteiro(n)} lançamento${n === 1 ? '' : 's'} com M1 na base e 12 meses de dados (inclusive descontinuados), no mercado inteiro (sem os filtros da página Filtros)`;
  if (modelo.porTipo) t += ` — ${TIPOS_RADAR.map((x, i) => `${x}: ${inteiro(modelo.porTipo[i].n)}`).join(', ')}`;
  return t + '.';
}
function avisosRadar(modelo) {
  const a = [];
  if (!modelo.hist.length) a.push('Sem lançamentos com 12 meses de dados na base: não há previsão, backtest nem benchmarks.');
  if (modelo.porTipo) {
    const poucos = TIPOS_RADAR.filter((_, i) => modelo.porTipo[i].n < MIN_TIPO_RADAR);
    if (poucos.length) a.push(`${poucos.join(' e ')}: menos de ${MIN_TIPO_RADAR} lançamentos no histórico; ${poucos.length > 1 ? 'usam' : 'usa'} os multiplicadores de todos os lançamentos juntos.`);
  } else a.push('Nível Produto/Marca: multiplicadores com todos os lançamentos juntos (o Tipo vale no nível Apresentação).');
  return a;
}

// ----- filtros do Radar (iguais nas duas páginas; o estado é um só) -----
const SELETORES_RADAR = {};
function montarFiltrosRadar() {
  const meses = `<option value="">-</option>` + Array.from({ length: MESES_RADAR }, (_, i) => `<option value="${i + 1}">M${i + 1}</option>`).join('');
  for (const p of ['lanc', 'lmapa']) {
    const s = {
      prev: criarSeletorPreco(`rf-prev-${p}`, { vazio: 'Todas', aoMudar: () => lerFiltrosRadar(p) }),
      real: criarSeletorPreco(`rf-real-${p}`, { vazio: 'Todas', aoMudar: () => lerFiltrosRadar(p) }),
      tipo: criarSeletorPreco(`rf-tipo-${p}`, { vazio: 'Todos', aoMudar: () => lerFiltrosRadar(p) }),
    };
    s.prev.opcoes = FAIXAS_RADAR.map((f) => f.nome);
    s.real.opcoes = [...FAIXAS_RADAR.map((f) => f.nome), ABERTA_RADAR];
    s.tipo.opcoes = [...TIPOS_RADAR];
    Object.values(s).forEach((x) => x.desenhar());
    $(`rf-de-${p}`).innerHTML = meses;
    $(`rf-ate-${p}`).innerHTML = meses;
    $(`rf-de-${p}`).addEventListener('change', () => lerFiltrosRadar(p));
    $(`rf-ate-${p}`).addEventListener('change', () => lerFiltrosRadar(p));
    $(`rf-limpar-${p}`).addEventListener('click', () => {
      estado.radarFiltros = { prev: new Set(), real: new Set(), tipo: new Set(), de: '', ate: '' };
      mostrarFiltrosRadar();
      aoMudarFiltrosRadar();
    });
    SELETORES_RADAR[p] = s;
  }
}
function mostrarFiltrosRadar() {
  const F = estado.radarFiltros;
  for (const p of ['lanc', 'lmapa']) {
    const s = SELETORES_RADAR[p];
    for (const c of ['prev', 'real', 'tipo']) { s[c].valores = new Set(F[c]); s[c].desenhar(); }
    $(`rf-de-${p}`).value = F.de;
    $(`rf-ate-${p}`).value = F.ate;
    $(`rf-limpar-${p}`).hidden = !filtrosRadarAtivos();
  }
}
function lerFiltrosRadar(p) {
  const s = SELETORES_RADAR[p];
  let de = $(`rf-de-${p}`).value;
  let ate = $(`rf-ate-${p}`).value;
  if (de !== '' && ate !== '' && Number(de) > Number(ate)) [de, ate] = [ate, de];
  estado.radarFiltros = { prev: new Set(s.prev.valores), real: new Set(s.real.valores), tipo: new Set(s.tipo.valores), de, ate };
  mostrarFiltrosRadar();
  aoMudarFiltrosRadar();
}
async function aoMudarFiltrosRadar() {
  const L = estado.lanc;
  const M = estado.lmapa;
  if (estado.pagina === 'lanc' && L.dados && !estado.lancPendente) {
    await aplicarRadar(L.dados, $('lanc-data').value, $('lanc-nivel').value === 'marca', visaoRadar());
    L.selecao.clear();
    calcularLanc();
    desenharLancTudo();
  } else estado.lancPendente = true;
  if (estado.pagina === 'lmapa' && M.dados && !estado.lmapaPendente) {
    await aplicarRadar(M.dados, $('lmapa-data').value, $('lmapa-nivel').value === 'marca', false);
    limparFiltrosTabelaLmapa();
    M.zoom = null;
    calcularLmapa();
  } else estado.lmapaPendente = true;
  mostrarResumoRadar();
}
// n do histórico ao lado dos filtros do Radar
function mostrarResumoRadar() {
  for (const [p, dados] of [['lanc', estado.lanc.dados], ['lmapa', estado.lmapa.dados]]) {
    const r = dados && dados.radar;
    const el = $(`rf-n-${p}`);
    el.textContent = r && (filtrosRadarAtivos() || (p === 'lanc' && visaoRadar()))
      ? `Histórico do Radar: ${inteiro(r.modelo.hist.length)} lançamentos` : '';
    el.title = r ? textoHistoricoRadar(r.modelo) : '';
  }
}

// ----- Visão Radar (Lançamentos Mercado) -----
async function trocarVisaoLanc() {
  const radar = visaoRadar();
  document.querySelectorAll('#pagina-lanc .so-curvas').forEach((e) => { e.hidden = radar; });
  document.querySelectorAll('#pagina-lanc .so-radar').forEach((e) => { e.hidden = !radar; });
  $('radar-lanc').hidden = !radar;
  const L = estado.lanc;
  if (radar && L.dados && !L.dados.radar) {
    await aplicarRadar(L.dados, $('lanc-data').value, $('lanc-nivel').value === 'marca', true);
  }
  Object.values(estado.graficos).forEach((g) => g.resize());
  desenharLancTudo();
  mostrarResumoRadar();
}

function desenharRadar() {
  const L = estado.lanc;
  const R = L.dados && L.dados.radar;
  if (!R) return;
  const { modelo } = R;
  const vistos = new Set();
  const lista = [];
  for (const it of itensSelecionadosLanc()) {
    if (vistos.has(it.unidade)) continue;
    vistos.add(it.unidade);
    const info = R.porUnidade.get(it.unidade);
    if (info) lista.push(info);
  }
  $('radar-aviso').innerHTML = [textoHistoricoRadar(modelo), ...avisosRadar(modelo)]
    .map((t, i) => `<div${i ? ' class="radar-alerta"' : ''}>${escaparHtml(t)}</div>`).join('');
  desenharGraficoRadar(lista, modelo);
  desenharTabelaRadar(lista);
  desenharMudouRadar(lista);
  desenharConfiabilidadeRadar(modelo);
  desenharBenchmarksRadar(modelo);
}

function desenharGraficoRadar(lista, modelo) {
  const id = 'grafico-radar';
  if (!estado.graficos[id]) estado.graficos[id] = echarts.init($(id));
  const g = estado.graficos[id];
  const log = $('radar-log').checked;
  const positivo = (v) => (log && !(v > 0) ? null : v); // escala log não mostra zero
  const eixo = Array.from({ length: MESES_RADAR }, (_, k) => `M${k + 1}`);
  const series = [];
  const legenda = [];
  modelo.bench.forEach((b, i) => {
    if (!b.n) return;
    const f = FAIXAS_RADAR[i];
    legenda.push(f.nome);
    const base = b.corredor.map((c) => (c.n && c.p25 > 0 ? c.p25 : null));
    const altura = b.corredor.map((c) => (c.n && c.p25 > 0 ? c.p75 - c.p25 : null));
    const comum = { type: 'line', name: f.nome, stack: 'faixa' + i, symbol: 'none', silent: true, lineStyle: { width: 0 }, itemStyle: { color: f.cor }, z: 1 };
    series.push({ ...comum, data: base, radar: { tipo: 'p25', i } });
    series.push({ ...comum, data: altura, areaStyle: { color: f.cor, opacity: 0.55 }, radar: { tipo: 'p75', i } });
    if (b.ref) {
      series.push({
        type: 'line', name: f.nome, symbol: 'none', z: 2, radar: { tipo: 'ref', i, nome: b.ref.nome },
        data: eixo.map((_, m) => (m < b.ref.ac.length ? positivo(b.ref.ac[m]) : null)),
        lineStyle: { type: 'dashed', width: 2, color: i >= 3 ? f.cor : '#7A93B0' }, itemStyle: { color: f.cor },
      });
    }
  });
  // lançamentos filtrados por cima (os de maior RCD acumulado, para o gráfico continuar legível)
  const MAX = 40;
  const visiveis = [...lista].filter((x) => x.k >= 1).sort((a, b) => b.acum - a.acum).slice(0, MAX);
  for (const x of visiveis) {
    const dados = Array.from({ length: MESES_RADAR }, (_, m) => (m < x.curva.length ? positivo(x.curva[m]) : null));
    series.push({
      type: 'line', name: x.nome, symbol: 'circle', symbolSize: 3, showSymbol: false, z: 3, data: dados,
      lineStyle: { width: 1.6, color: COR_LANC_RADAR, opacity: 0.85 }, itemStyle: { color: COR_LANC_RADAR },
      emphasis: { focus: 'series', lineStyle: { width: 3 } }, radar: { tipo: 'lanc' },
    });
  }
  $('nota-radar').textContent = lista.length > visiveis.length
    ? `O gráfico mostra os ${visiveis.length} lançamentos de maior RCD acumulado (de ${lista.length}); a tabela mostra todos.` : '';
  g.setOption({
    animation: false,
    grid: { left: 64, right: 20, top: 40, bottom: 30 },
    legend: { data: legenda.map((name) => ({ name, icon: 'roundRect' })), top: 6, textStyle: { fontSize: 11 } },
    xAxis: { type: 'category', data: eixo, boundaryGap: false },
    yAxis: { type: log ? 'log' : 'value', axisLabel: { formatter: (v) => abreviar(v) } },
    tooltip: {
      trigger: 'axis', confine: true,
      formatter: (ps) => {
        if (!ps.length) return '';
        const m = ps[0].dataIndex;
        const linhas = [`<b>${ps[0].axisValue}</b> — RCD acumulado`];
        modelo.bench.forEach((b, i) => {
          const c = b.corredor[m];
          if (!c || !c.n) return;
          const ref = b.ref && m < b.ref.ac.length ? ` · ref. ${escaparHtml(b.ref.nome)}: ${abreviar(b.ref.ac[m])}` : '';
          linhas.push(`<span style="color:${i ? FAIXAS_RADAR[i].cor : '#7A93B0'}">■</span> ${FAIXAS_RADAR[i].nome}: ${abreviar(c.p25)} a ${abreviar(c.p75)} <small>(n ${c.n})</small>${ref}`);
        });
        const lancs = ps.filter((p) => p.seriesIndex >= series.length - visiveis.length && valido(p.value))
          .sort((a, b) => b.value - a.value);
        lancs.slice(0, 8).forEach((p) => linhas.push(`<span style="color:${COR_LANC_RADAR}">●</span> ${escaparHtml(p.seriesName)}: ${abreviar(p.value)}`));
        if (lancs.length > 8) linhas.push(`… e mais ${lancs.length - 8}`);
        return linhas.join('<br>');
      },
    },
    series,
  }, true);
}
const COLUNAS_RADAR = [
  { id: 'nome', rot: 'Lançamento', txt: true },
  { id: 'tipo', rot: 'Tipo', txt: true },
  { id: 'L', rot: 'M1' },
  { id: 'k', rot: 'Mês de vida' },
  { id: 'acum', rot: 'RCD acumulado' },
  { id: 'p50', rot: 'Ano 1 previsto (P50)' },
  { id: 'p25', rot: 'Intervalo (P25 a P75)' },
  { id: 'faixaPrev', rot: 'Faixa prevista' },
  { id: 'faixaReal', rot: 'Faixa real' },
  { id: 'proxima', rot: 'Referência mais próxima', txt: true },
  { id: 'ritmo', rot: 'Índice de ritmo' },
  { id: 'ano2', rot: 'Ano 2 até agora (vs corredor)' },
];
estado.radarOrdem = { col: 'acum', desc: true };
function valorOrdemRadar(x, col) {
  if (col === 'p50' || col === 'p25') return x.prev ? x.prev[col] : null;
  if (col === 'tipo') return x.tipo === null ? '' : TIPOS_RADAR[x.tipo];
  if (col === 'proxima') return x.proxima ? FAIXAS_RADAR[x.proxima.i].nome : '';
  return x[col];
}
function desenharTabelaRadar(lista) {
  const { col, desc } = estado.radarOrdem;
  const c = COLUNAS_RADAR.find((x) => x.id === col);
  const ordenada = [...lista].sort((a, b) => {
    const va = valorOrdemRadar(a, col);
    const vb = valorOrdemRadar(b, col);
    const r = c && c.txt ? String(va).localeCompare(String(vb), 'pt-BR') : (valido(va) ? va : -Infinity) - (valido(vb) ? vb : -Infinity);
    return (desc ? -r : r) || a.nome.localeCompare(b.nome, 'pt-BR');
  });
  const MAX = 500;
  const linhas = ordenada.slice(0, MAX).map((x) => {
    const p = x.prev;
    const intervalo = p && !p.real ? `${abreviar(p.p25)} a ${abreviar(p.p75)}` : p ? 'real' : '-';
    const prox = x.proxima ? `${chipFaixaRadar(x.proxima.i)} <small>${escaparHtml(x.proxima.ref.nome)}</small>` : '-';
    const ano2 = valido(x.ano2) ? `${abreviar(x.ano2)}${x.ano2Status ? ` <small class="ritmo-${x.ano2Status}">${x.ano2Status} do corredor</small>` : ''}` : '-';
    const ritmo = valido(x.ritmo) ? `<span class="${x.ritmo >= 1 ? 'pos' : 'neg'}" title="${x.ref ? 'Referência: ' + escaparHtml(x.ref.nome) : ''}">${fmt2.format(x.ritmo)}</span>` : '-';
    const seta = x.mudou > 0 ? ' <span class="pos" title="Subiu de faixa">▲</span>' : x.mudou < 0 ? ' <span class="neg" title="Desceu de faixa">▼</span>' : '';
    return `<tr><td>${escaparHtml(x.nome)}</td><td>${x.tipo === null ? '-' : TIPOS_RADAR[x.tipo]}</td>
      <td>${rotuloTempo(x.L)}</td><td>${x.k >= 1 ? 'M' + x.k : '-'}</td><td>${abreviar(x.acum)}</td>
      <td>${p ? abreviar(p.p50) : '-'}</td><td>${intervalo}</td><td>${chipFaixaRadar(x.faixaPrev)}${seta}</td>
      <td>${chipFaixaRadar(x.faixaReal)}</td><td>${prox}</td><td>${ritmo}</td><td>${ano2}</td></tr>`;
  });
  $('tabela-radar').innerHTML = `<thead><tr>${COLUNAS_RADAR.map((x) =>
    `<th data-col="${x.id}" class="${x.id === col ? 'ordenada' : ''}">${x.rot}${x.id === col ? (desc ? ' ▼' : ' ▲') : ''}</th>`).join('')}</tr></thead>
    <tbody>${linhas.join('') || `<tr><td colspan="${COLUNAS_RADAR.length}">Nenhum lançamento com estes filtros.</td></tr>`}</tbody>`;
  $('nota-tabela-radar').textContent = (ordenada.length > MAX ? `Mostrando ${MAX} de ${ordenada.length} lançamentos. ` : '')
    + 'Previsão: RCD acumulado até o mês de vida × multiplicador do histórico (P50; intervalo P25 a P75). '
    + 'A partir de M12, Ano 1 real. Índice de ritmo = acumulado ÷ acumulado da referência da faixa prevista no mesmo mês.';
}

function desenharMudouRadar(lista) {
  const mudaram = lista.filter((x) => x.mudou).sort((a, b) => b.acum - a.acum);
  $('radar-mudou').innerHTML = mudaram.length
    ? mudaram.map((x) => `<div class="radar-mudou-item"><span class="${x.mudou > 0 ? 'pos' : 'neg'}">${x.mudou > 0 ? '▲' : '▼'}</span>
        <div><b>${escaparHtml(x.nome)}</b> <small>M${x.k}</small><br>${chipFaixaRadar(x.faixaAnt)} → ${chipFaixaRadar(x.faixaPrev)}</div></div>`).join('')
    : '<div class="radar-vazio">Nenhum lançamento mudou de faixa prevista em relação ao mês anterior.</div>';
}

function desenharConfiabilidadeRadar(modelo) {
  const bt = modelo.backtest;
  $('radar-conf-n').textContent = `(backtest leave-one-out com ${inteiro(modelo.hist.length)} lançamentos do histórico)`;
  const cab = `<tr><th rowspan="2">Mês</th><th rowspan="2">n</th><th rowspan="2">Acertou a faixa</th><th rowspan="2">Errou por no máximo 1 faixa</th>
    <th colspan="${FAIXAS_RADAR.length}">Dos previstos na faixa, % que fecharam nela (n previstos)</th></tr>
    <tr>${FAIXAS_RADAR.map((f, i) => `<th>${chipFaixaRadar(i)}</th>`).join('')}</tr>`;
  const corpo = bt.map((m) => `<tr><td>M${m.k}</td><td>${inteiro(m.n)}</td><td>${percentual(m.exata)}</td><td>${percentual(m.umaFaixa)}</td>
    ${m.porFaixa.map((f) => `<td>${f.n ? `${percentual(f.acerto)} <small>(${f.n})</small>` : '-'}</td>`).join('')}</tr>`).join('');
  $('tabela-conf-radar').innerHTML = `<thead>${cab}</thead><tbody>${corpo}</tbody>`;
}

function desenharBenchmarksRadar(modelo) {
  const meses = [3, 6, 12, 24];
  const cab = `<tr><th>Faixa</th><th>Ano 1</th><th>n</th><th>Ano 1 mediano</th><th>Referência da faixa</th>
    ${meses.map((m) => `<th>Corredor M${m}</th>`).join('')}</tr>`;
  const corpo = modelo.bench.map((b, i) => `<tr><td>${chipFaixaRadar(i)}</td><td>${limitesFaixaRadar(i)}</td><td>${inteiro(b.n)}</td>
    <td>${b.n ? abreviar(b.mediana) : '-'}</td><td>${b.ref ? `${escaparHtml(b.ref.nome)} <small>(Ano 1 ${abreviar(b.ref.ano1)})</small>` : '-'}</td>
    ${meses.map((m) => { const c = b.corredor[m - 1]; return `<td>${c && c.n ? `${abreviar(c.p25)} a ${abreviar(c.p75)} <small>(${c.n})</small>` : '-'}</td>`; }).join('')}</tr>`).join('');
  $('tabela-bench-radar').innerHTML = `<thead>${cab}</thead><tbody>${corpo}</tbody>`;
}

montarFiltrosRadar();
$('lanc-visao').addEventListener('change', trocarVisaoLanc);
$('radar-log').addEventListener('change', () => { if (visaoRadar() && estado.lanc.dados && estado.lanc.dados.radar) desenharRadar(); });
$('tabela-radar').addEventListener('click', (e) => {
  const th = e.target.closest('th');
  if (!th) return;
  const o = estado.radarOrdem;
  estado.radarOrdem = { col: th.dataset.col, desc: o.col === th.dataset.col ? !o.desc : !COLUNAS_RADAR.find((x) => x.id === th.dataset.col).txt };
  desenharRadar();
});

// =====================================================================
// Lançamentos Mapa: cada bolha é um grupo de lançamentos (Corporação,
// Produto, Categoria…); eixo Y = RCD, eixo X = unidades, tamanho = nº de
// SKUs lançados. Mesmos critérios de lançamento da "Lançamentos Mercado".
// Os slicers dos eixos escolhem as bolhas que valem para o resto da página
// (cards e tabela); a tabela funciona como nas outras páginas (níveis, +/−,
// seleção e drill-down), e filtra o gráfico e os cards.
// =====================================================================
estado.lmapa = {
  dims: [], dimsTabela: [], selecao: new Map(), drillCaminho: [], expandidos: new Set(), ocultas: new Set(),
  dados: null, grupos: [], linhas: [], faixa: null, zoom: null,
  exib: { topN: null, outros: false, auto80: false }, ordem: { col: 'r', desc: true },
};
estado.lmapaPendente = true;

function prepararLmapa() {
  const M = estado.lmapa;
  const tem = (k) => estado.dims.some((d) => d.key === k);
  M.dims = tem('corp') ? ['corp'] : [LANC];
  M.dimsTabela = tem('corp') ? ['corp', LANC] : [LANC];
  M.selecao = new Map();
  M.drillCaminho = [];
  M.expandidos = new Set();
  M.zoom = null;
  M.ordem = { col: 'r', desc: true };
  const opcoes = estado.meses.map((m, i) => `<option value="${i}">${m}</option>`).join('');
  $('lmapa-ini').innerHTML = opcoes;
  $('lmapa-fim').innerHTML = opcoes;
  const N = estado.meses.length;
  $('lmapa-ini').value = String(N > 12 ? 12 : 0); // padrão: a partir do 13º mês da base (regra de lançamento)
  $('lmapa-fim').value = String(Math.max(0, N - 1));
  const base = [LANC, ...estado.dims.map((d) => d.key)];
  montarSuspenso('dd-bolhas-lmapa', M.dims, [...base, FX_PREV, FX_REAL], () => { M.zoom = null; M.barras = null; limparFiltrosTabelaLmapa(); calcularLmapa(); }, rotuloDimLanc);
  montarSuspenso('dd-tabela-lmapa', M.dimsTabela, base, () => { M.expandidos = new Set(); limparFiltrosTabelaLmapa(); calcularLmapa(); }, rotuloDimLanc);
}
function limparFiltrosTabelaLmapa() {
  estado.lmapa.selecao = new Map();
  estado.lmapa.drillCaminho = [];
}

async function atualizarLmapa() {
  estado.lmapaPendente = false;
  const M = estado.lmapa;
  limparFiltrosTabelaLmapa();
  M.zoom = null;
  if (!estado.meses.length) {
    M.dados = null;
    $('nota-lmapa').textContent = 'A base não tem colunas mensais: não dá para identificar lançamentos.';
    return;
  }
  M.dados = await buscarLancamentos({
    modo: $('lmapa-data').value, marca: $('lmapa-nivel').value === 'marca',
    ini: Number($('lmapa-ini').value) || 0, fim: Number($('lmapa-fim').value),
    aoCorrigirFim: (f) => { $('lmapa-fim').value = String(f); },
  });
  await prepararFaixas(M.dados, $('lmapa-data').value, $('lmapa-nivel').value === 'marca');
  await aplicarRadar(M.dados, $('lmapa-data').value, $('lmapa-nivel').value === 'marca', false);
  mostrarResumoRadar();
  M.barras = null; // o mercado das barras é buscado de novo quando preciso
  calcularLmapa();
}

// valores de cada SKU lançado: acumulado nos N primeiros meses desde o lançamento, ou MAT atual
function calcularLmapa() {
  const M = estado.lmapa;
  if (!M.dados) return;
  const { itens, N } = M.dados;
  const H = Number($('lmapa-valores').value) || 0;
  for (const it of itens) {
    if (!H) { it.mR = it.mat0; it.mU = it.umat0; continue; }
    const fim = Math.min(it.L + H, N); // os SKUs param no último mês da base
    let r = 0, u = 0;
    for (let t = it.L; t < fim; t++) { r += it.r[t]; u += it.u[t]; }
    it.mR = r; it.mU = u;
  }
  // um grupo (bolha) por combinação das dimensões escolhidas em "Bolhas por"
  const porGrupo = new Map();
  for (const it of itens) {
    const g = M.dims.length ? M.dims.map((k) => valorLanc(it, k)).join(' | ') : 'Total';
    it.bolha = g;
    if (!porGrupo.has(g)) porGrupo.set(g, []);
    porGrupo.get(g).push(it);
  }
  const todos = [...porGrupo].map(([g, lista]) => resumirLmapa(g, lista));
  const regra = aplicarExibicao(todos, M.exib, 'r');
  M.grupos = regra.manter.map((x, i) => ({ ...x, cor: CORES[i % CORES.length] }));
  // bolhas por faixa: cada bolha com a cor da sua faixa (as mesmas dos corredores do Radar)
  const dimFaixa = M.dims.length === 1 && (M.dims[0] === FX_PREV || M.dims[0] === FX_REAL);
  if (dimFaixa) {
    M.grupos.forEach((g) => { g.cor = corFaixaCod(ordemFaixaNome(g.g) >= -1 ? ordemFaixaNome(g.g) : -2); g.ordemFaixa = ordemFaixaNome(g.g); });
    M.grupos.sort((a, b) => b.ordemFaixa - a.ordemFaixa);
  }
  if (regra.outros.length) {
    const lista = regra.outros.flatMap((x) => x.itens);
    lista.forEach((it) => { it.bolha = 'Outros'; });
    M.grupos.push({ ...resumirLmapa('Outros', lista), cor: COR_OUTROS, outros: true, membros: regra.outros.map((x) => x.g) });
  }
  // bolhas fora do Top N (sem "Outros") não entram em nada
  for (const x of todos) if (!M.grupos.some((g) => g.g === x.g) && !regra.outros.includes(x)) x.itens.forEach((it) => { it.bolha = null; });
  M.escondidos = regra.escondidos;
  M.totalGeral = resumirLmapa('Total', itens);
  aplicarFaixaLmapa();
}
function resumirLmapa(g, lista) {
  const r = lista.reduce((s, it) => s + it.mR, 0);
  const u = lista.reduce((s, it) => s + it.mU, 0);
  return {
    g, itens: lista, skus: new Set(lista.map((it) => it.sku)).size, lancs: new Set(lista.map((it) => it.unidade)).size,
    r, u, preco: u > 0 ? r / u : null, L: lista.length ? Math.min(...lista.map((it) => it.L)) : null,
  };
}

// slicers dos eixos: só as bolhas dentro da faixa valem para cards e tabela
function bolhaNaFaixa(g) {
  const f = estado.lmapa.faixa;
  if (!f) return true;
  return g.u >= f.x[0] && g.u <= f.x[1] && g.r >= f.y[0] && g.r <= f.y[1];
}
function aplicarFaixaLmapa() {
  const M = estado.lmapa;
  const dentro = new Set(M.grupos.filter(bolhaNaFaixa).map((g) => g.g));
  M.itensFaixa = M.dados.itens.filter((it) => it.bolha && dentro.has(it.bolha));
  montarTabelaLmapa();
  desenharLmapa();
}

// condição de uma linha da tabela aplicada a um SKU lançado
const condLmapa = (valores, dims) => (it) => valores.every((v, i) => valorLanc(it, dims[i]) === v);
// SKUs que valem para gráfico (destaque) e cards: faixa dos eixos + drill + linhas selecionadas
function itensFiltradosLmapa() {
  const M = estado.lmapa;
  let lista = M.itensFaixa || [];
  const topo = M.drillCaminho[M.drillCaminho.length - 1];
  if (topo) lista = lista.filter(topo.cond);
  if (M.selecao.size) { const conds = [...M.selecao.values()]; lista = lista.filter((it) => conds.some((f) => f(it))); }
  return lista;
}
const filtradoLmapa = () => estado.lmapa.drillCaminho.length > 0 || estado.lmapa.selecao.size > 0;

function desenharLmapa() {
  atualizarKpisLmapa();
  desenharGraficoLmapa();
  desenharTabelaLmapa();
}

function atualizarKpisLmapa() {
  const M = estado.lmapa;
  const itens = itensFiltradosLmapa();
  const r = itens.reduce((s, it) => s + it.mR, 0);
  const u = itens.reduce((s, it) => s + it.mU, 0);
  const rotulo = textoValoresLmapa();
  $('kpis-lmapa').innerHTML = htmlCards([
    ['kpi-cont', 'Nº de lançamentos', inteiro(new Set(itens.map((it) => it.unidade)).size)],
    ['kpi-cont', 'Nº de SKUs lançados', inteiro(new Set(itens.map((it) => it.sku)).size)],
    ['kpi-rcd', `RCD (${rotulo})`, abreviar(r)],
    ['kpi-und', `UND (${rotulo})`, abreviar(u)],
    ['kpi-rcd', 'RCD/UND médio', reais(u > 0 ? r / u : null)],
    ['kpi-cont', 'Bolhas na faixa dos eixos', `${inteiro(M.grupos.filter(bolhaNaFaixa).length)} <small>de ${inteiro(M.grupos.length)}</small>`],
  ]);
}
function textoValoresLmapa() {
  const v = $('lmapa-valores').value;
  return v === 'mat' ? 'MAT atual' : `${v} meses desde o lançamento`;
}

function desenharGraficoLmapa() {
  const M = estado.lmapa;
  const el = $('grafico-lmapa');
  if (!estado.graficos['grafico-lmapa']) {
    const g0 = echarts.init(el);
    estado.graficos['grafico-lmapa'] = g0;
    g0.on('click', (p) => { if (p.seriesType === 'scatter' && p.data && p.data.grupo) clicarBolhaLmapa(p.data.grupo); });
    // mouse numa bolha: a Legenda destaca a bolha e mostra o mês de vida do lançamento
    g0.on('mouseover', (p) => { if (p.seriesType === 'scatter') marcarLegendaLmapa(p.seriesName); });
    g0.on('mouseout', (p) => { if (p.seriesType === 'scatter') marcarLegendaLmapa(null); });
    g0.on('globalout', () => marcarLegendaLmapa(null));
    // slicers: a faixa visível dos eixos filtra o resto da página (só no gráfico de bolhas)
    g0.on('datazoom', () => { if (tipoGraficoLmapa() !== 'bolhas') return; clearTimeout(M.tempoZoom); M.tempoZoom = setTimeout(lerZoomLmapa, 200); });
  }
  mostrarControlesTipoLmapa();
  if (tipoGraficoLmapa() !== 'bolhas') { desenharBarrasLmapa(); return; }
  const grafico = estado.graficos['grafico-lmapa'];
  const log = $('lmapa-log').checked;
  const grupos = M.grupos.filter((g) => !log || (g.r > 0 && g.u > 0)); // no log, zero não tem onde ficar
  // tabela clicada (seleção/drill): destaca as bolhas que têm esses SKUs; no drill, as outras somem
  const comFiltro = filtradoLmapa();
  const ativas = new Set(itensFiltradosLmapa().map((it) => it.bolha));
  const visiveis = M.drillCaminho.length ? grupos.filter((g) => ativas.has(g.g)) : grupos;
  const maxSkus = Math.max(1, ...visiveis.map((g) => g.skus));
  const tamanho = (n) => 14 + 56 * Math.sqrt(n / maxSkus); // área proporcional ao nº de SKUs
  const comRotulo = visiveis.length <= 25;
  const corPor = corPorLmapa();
  const series = visiveis.map((g) => {
    const apagada = comFiltro && !ativas.has(g.g);
    return {
      name: g.g, type: 'scatter', z: 3,
      itemStyle: {
        color: corPor ? corFaixaCod(faixaDaBolhaLmapa(g, corPor)) : g.cor, opacity: apagada ? 0.18 : 0.8,
        borderColor: comFiltro && !apagada ? '#2B2B2B' : '#FFFFFF',
        borderWidth: comFiltro && !apagada ? 2 : 1,
      },
      emphasis: { focus: 'self', itemStyle: { opacity: 1 } },
      data: [{ value: [g.u, g.r], symbolSize: tamanho(g.skus), grupo: g.g }],
      label: {
        show: !apagada && (comRotulo || g.skus >= maxSkus * 0.3), position: 'right', fontSize: 10, color: '#2B2B2B',
        formatter: () => (g.g.length > 22 ? g.g.slice(0, 21) + '…' : g.g),
      },
    };
  });
  // linha de referência: RCD/UND médio de todas as bolhas
  const preco = M.totalGeral.u > 0 ? M.totalGeral.r / M.totalGeral.u : null;
  if ($('lmapa-ref').checked && preco && grupos.length) {
    const xs = grupos.map((g) => g.u).filter((x) => x > 0);
    const x0 = log ? Math.min(...xs) / 2 : 0;
    const x1 = Math.max(...xs) * 1.1;
    series.push({
      name: '__preco', type: 'line', silent: true, symbol: 'none', z: 1, tooltip: { show: false },
      lineStyle: { color: '#999', type: 'dashed', width: 1.5 }, data: [[x0, x0 * preco], [x1, x1 * preco]],
      endLabel: { show: true, formatter: `RCD/UND médio ${reais(preco)}`, color: '#777', fontSize: 10 },
    });
  }
  const eixo = (nome, gap) => ({
    type: log ? 'log' : 'value', name: nome, nameLocation: 'middle', nameGap: gap, nameTextStyle: { color: '#555', fontWeight: 'bold' },
    axisLabel: { formatter: (v) => abreviar(v) }, splitLine: { lineStyle: { color: '#EEE' } }, scale: !log, ...(log ? {} : { min: 0 }),
  });
  const z = M.zoom || { x: [0, 100], y: [0, 100] };
  grafico.setOption({
    animation: false,
    legend: { show: false, data: grupos.map((g) => g.g), selected: Object.fromEntries(grupos.map((g) => [g.g, !M.ocultas.has(g.g)])) },
    tooltip: {
      trigger: 'item',
      formatter: (p) => {
        const linhasVida = (x) => {
          const v = mesesVidaLmapa(x);
          if (!v.length) return '';
          if (v.length === 1) return `<br>Mês de vida: <b>${v[0].k}º mês</b>`;
          return `<br>Mês de vida: <b>${textoMesVidaLmapa(v)}</b><br>` + v.slice(0, 8).map((y) => `&nbsp;· ${escaparHtml(y.nome)}: ${y.k}º mês`).join('<br>')
            + (v.length > 8 ? `<br>&nbsp;… e mais ${v.length - 8}` : '');
        };
        const linhaFaixas = (x) => { // faixas da bolha quando ela é um único Produto / Apresentação / Lançamento
          const d = dimCorLmapa();
          if (!d || x.outros) return '';
          const c = codigosFaixaLinha(M.dados, d, valorLanc(x.itens[0], d));
          return c.fp === -2 && c.fr === -2 ? '' : `<br>Faixa prevista: <b>${nomeFaixaCod(c.fp, '—')}</b> · Faixa real: <b>${nomeFaixaCod(c.fr, '—')}</b>`;
        };
        const g = grupos.find((x) => x.g === p.seriesName);
        if (!g) return '';
        return `<b>${escaparHtml(g.g)}</b><br>
          Nº de SKUs: <b>${inteiro(g.skus)}</b> · lançamentos: ${inteiro(g.lancs)}<br>
          RCD: <b>${inteiro(g.r)}</b> (${percentual(divisao(g.r, M.totalGeral.r))})<br>
          UND: <b>${inteiro(g.u)}</b> (${percentual(divisao(g.u, M.totalGeral.u))})<br>
          RCD/UND: <b>${reais(g.preco)}</b>${g.outros ? `<br>Outros: ${inteiro(g.membros.length)} itens` : ''}${linhasVida(g)}${linhaFaixas(g)}`;
      },
    },
    grid: { left: 84, right: 150, top: 24, bottom: 84 },
    xAxis: eixo(`UND (${textoValoresLmapa()})`, 30),
    yAxis: eixo(`RCD (${textoValoresLmapa()})`, 62),
    // slicers: barra embaixo (eixo X) e à direita (eixo Y); a roda do mouse também aproxima
    dataZoom: [
      { type: 'slider', xAxisIndex: 0, filterMode: 'none', bottom: 8, height: 18, start: z.x[0], end: z.x[1], labelFormatter: (v) => abreviar(v), showDetail: true },
      { type: 'slider', yAxisIndex: 0, filterMode: 'none', right: 12, width: 18, start: z.y[0], end: z.y[1], labelFormatter: (v) => abreviar(v), showDetail: true },
      { type: 'inside', xAxisIndex: 0, filterMode: 'none', start: z.x[0], end: z.x[1] },
      { type: 'inside', yAxisIndex: 0, filterMode: 'none', start: z.y[0], end: z.y[1] },
    ],
    series,
  }, true);
  grafico.resize();
  if (corPor) desenharLegendaFaixasLmapa(visiveis.filter(bolhaNaFaixa), corPor);
  else desenharLegendaLmapa(visiveis.filter(bolhaNaFaixa)); // legenda só com as bolhas dentro da faixa dos eixos
  const notas = [];
  if (!M.dados || !M.dados.itens.length) notas.push('Nenhum lançamento no período escolhido (confira "Lançados desde" e os filtros).');
  if (M.escondidos) notas.push(`${inteiro(M.escondidos)} bolhas fora do Top N não aparecem.`);
  if (log && grupos.length < M.grupos.length) notas.push(`${inteiro(M.grupos.length - grupos.length)} bolhas com valor zero não aparecem na escala logarítmica.`);
  if (M.faixa) notas.push(`Faixa dos eixos: UND ${abreviar(M.faixa.x[0])} a ${abreviar(M.faixa.x[1])}; RCD ${abreviar(M.faixa.y[0])} a ${abreviar(M.faixa.y[1])} — cards e tabela consideram só as bolhas dentro dela.`);
  if ($('lmapa-cor').value !== 'nenhuma' && !corPor) notas.push('"Cor por" faixa vale quando "Bolhas por" é Produto, Apresentação ou Lançamento.');
  if (corPor) notas.push(`Cor = ${corPor === 'fp' ? 'faixa prevista (último mês com dado; depois de M12, a prevista em M6)' : 'faixa real do Ano 1'}; cinza = ${corPor === 'fr' ? 'em andamento ou ' : ''}não é lançamento no nível da bolha.`);
  notas.push('Arraste as barras dos eixos (ou use a roda do mouse) para aproximar. Tamanho da bolha = nº de SKUs.');
  $('nota-lmapa').textContent = notas.join(' ');
  $('btn-zoom-lmapa').hidden = !M.faixa;
}

// lê a faixa visível dos eixos depois de mexer nos slicers
function lerZoomLmapa() {
  const M = estado.lmapa;
  const g = estado.graficos['grafico-lmapa'];
  if (!g) return;
  const dz = g.getOption().dataZoom || [];
  const pct = (i) => [dz[i] ? dz[i].start : 0, dz[i] ? dz[i].end : 100];
  M.zoom = { x: pct(0), y: pct(1) };
  const inteira = M.zoom.x[0] <= 0 && M.zoom.x[1] >= 100 && M.zoom.y[0] <= 0 && M.zoom.y[1] >= 100;
  if (inteira) M.faixa = null;
  else {
    const ext = (dim) => g.getModel().getComponent(dim + 'Axis', 0).axis.scale.getExtent();
    M.faixa = { x: ext('x'), y: ext('y') };
  }
  limparFiltrosTabelaLmapa();
  aplicarFaixaLmapa();
}
$('btn-zoom-lmapa').addEventListener('click', () => {
  const M = estado.lmapa;
  M.zoom = null;
  M.faixa = null;
  limparFiltrosTabelaLmapa();
  aplicarFaixaLmapa();
});

// ----- Barras empilhadas: RCD MAT por Legenda, segmentado em Lançamentos / Maduros / Em descontinuação -----
const ESTAGIOS = [
  { id: 'lanc', nome: 'Lançamentos', cor: '#3BAA4A' },
  { id: 'mad', nome: 'Maduros', cor: '#6B76A6' },
  { id: 'desc', nome: 'Em descontinuação', cor: '#D9534F' },
];
const tipoGraficoLmapa = () => $('lmapa-tipo').value;
function mostrarControlesTipoLmapa() {
  const barras = tipoGraficoLmapa() !== 'bolhas';
  document.querySelectorAll('.lmapa-so-bolhas').forEach((e) => { e.hidden = barras; });
  document.querySelectorAll('.lmapa-so-barras').forEach((e) => { e.hidden = !barras; });
  if (barras) $('btn-zoom-lmapa').hidden = true;
  $('titulo-grafico-lmapa').textContent = barras
    ? `RCD MAT atual por ${M_rotuloLegenda()} — Lançamentos, Maduros e Em descontinuação${tipoGraficoLmapa() === 'cem' ? ' (100%)' : ''}`
    : 'Mapa de lançamentos — RCD × UND (tamanho = nº de SKUs)';
}
const M_rotuloLegenda = () => (estado.lmapa.dims.length ? estado.lmapa.dims.map(rotuloDimLanc).join(' › ') : 'Total');

// mercado filtrado inteiro: RCD MAT-0 a MAT-4 por (Legenda, produto/apresentação)
async function carregarBarrasLmapa() {
  const M = estado.lmapa;
  const marca = $('lmapa-nivel').value === 'marca';
  const un = marca ? 'd_produto' : 'd_apres'; // mesma unidade dos lançamentos (Nível)
  const leg = M.dims.length ? `concat_ws(' | ', ${M.dims.map((k) => (k === LANC ? un : k === FX_PREV || k === FX_REAL ? sqlTexto('§' + k) : exprDim(k))).join(', ')})` : `'Total'`;
  const chave = JSON.stringify([M.dims, marca, clausulaWhere(null)]);
  if (M.barras && M.barras.chave === chave) return M.barras;
  const linhas = await consultar(`SELECT ${leg} AS leg, ${un} AS un,
      ${[0, 1, 2, 3, 4].map((k) => `SUM(COALESCE(rcd_MAT${k}, 0)) AS r${k}`).join(', ')}
    FROM fato ${clausulaWhere(null)} GROUP BY 1, 2`);
  M.barras = { chave, linhas };
  return M.barras;
}

// eixo da direita (nº de SKUs lançados): de 0 ao máximo ocupa só a faixa de ~72% a 95% da altura
function faixaEixoSkus(comLinha, cats) {
  const max = Math.max(1, ...cats.map((x) => x.nLanc || 0));
  const span = max / 0.23;
  return {
    type: 'value', show: comLinha, position: 'right', min: -0.72 * span, max: 0.28 * span, interval: span / 10,
    name: 'SKUs lançados', nameTextStyle: { color: '#9AA0AA', fontSize: 10 }, splitLine: { show: false },
    axisLine: { show: false }, axisTick: { show: false }, axisLabel: { show: false },
  };
}

// estágio de cada produto/apresentação:
// Lançamentos = os lançamentos desta página (mesmos critérios);
// Em descontinuação = RCD MAT atual caiu X% ou mais em relação ao seu maior MAT (MAT-4 a MAT-1);
// Maduros = os demais (demanda que se mantém).
function estagiosLmapa(linhas) {
  const M = estado.lmapa;
  // todos os lançamentos da página (os filtros do Radar não mudam o estágio de ninguém)
  const lancados = new Set((M.dados ? M.dados.todos || M.dados.itens : []).map((it) => it.unidade));
  const queda = Number($('lmapa-desc').value) / 100;
  const porUn = new Map();
  for (const l of linhas) {
    const s = porUn.get(l.un) || [0, 0, 0, 0, 0];
    for (let k = 0; k < 5; k++) s[k] += l['r' + k] || 0;
    porUn.set(l.un, s);
  }
  const estagio = new Map();
  porUn.forEach((s, un) => {
    if (lancados.has(un)) { estagio.set(un, 'lanc'); return; }
    const pico = Math.max(s[1], s[2], s[3], s[4]);
    estagio.set(un, pico > 0 && s[0] <= pico * (1 - queda) ? 'desc' : 'mad');
  });
  return estagio;
}

async function desenharBarrasLmapa() {
  const M = estado.lmapa;
  const grafico = estado.graficos['grafico-lmapa'];
  const { linhas: brutas } = await carregarBarrasLmapa();
  if (tipoGraficoLmapa() === 'bolhas') return; // trocou enquanto buscava
  // Legenda por faixa: troca a marca de posição pela faixa da unidade (lançamento da página) ou "Não é lançamento"
  const porUn = new Map((M.dados ? M.dados.todos || M.dados.itens : []).map((it) => [it.unidade, it]));
  const linhas = M.dims.some((k) => k === FX_PREV || k === FX_REAL)
    ? brutas.map((l) => ({ ...l, leg: l.leg.split(' | ').map((p) => (p === '§' + FX_PREV || p === '§' + FX_REAL
      ? (porUn.has(l.un) ? valorLanc(porUn.get(l.un), p.slice(1)) : 'Não é lançamento') : p)).join(' | ') }))
    : brutas;
  const estagio = estagiosLmapa(linhas);
  // RCD MAT atual de cada Legenda, por estágio
  const porLeg = new Map();
  for (const l of linhas) {
    const e = estagio.get(l.un);
    const o = porLeg.get(l.leg) || { g: l.leg, lanc: 0, mad: 0, desc: 0, r0: 0, uns: { lanc: new Set(), mad: new Set(), desc: new Set() } };
    o[e] += l.r0 || 0;
    o.r0 += l.r0 || 0;
    if ((l.r0 || 0) !== 0) o.uns[e].add(l.un);
    porLeg.set(l.leg, o);
  }
  const todos = [...porLeg.values()];
  const regra = aplicarExibicao(todos, M.exib, 'r0'); // Top N / Outros / 80% (pelo RCD)
  const cats = regra.manter.sort((a, b) => b.r0 - a.r0);
  // Legenda por faixa: categorias na ordem das faixas (super → comum, depois Em andamento e Não é lançamento)
  if (M.dims.length === 1 && (M.dims[0] === FX_PREV || M.dims[0] === FX_REAL)) cats.sort((a, b) => ordemFaixaNome(b.g) - ordemFaixaNome(a.g));
  if (regra.outros.length) {
    const o = { g: 'Outros', lanc: 0, mad: 0, desc: 0, r0: 0, uns: { lanc: new Set(), mad: new Set(), desc: new Set() } };
    for (const x of regra.outros) { for (const e of ['lanc', 'mad', 'desc']) { o[e] += x[e]; x.uns[e].forEach((u) => o.uns[e].add(u)); } o.r0 += x.r0; }
    cats.push(o);
  }
  const cem = tipoGraficoLmapa() === 'cem';
  const totalGeral = { lanc: 0, mad: 0, desc: 0 };
  for (const x of todos) for (const e of ['lanc', 'mad', 'desc']) totalGeral[e] += x[e];
  const soma = totalGeral.lanc + totalGeral.mad + totalGeral.desc;
  const frac = (x, e) => (x.r0 > 0 ? x[e] / x.r0 : null);
  const muitas = cats.length > 18;
  const series = ESTAGIOS.map((est) => ({
    name: est.nome, type: 'bar', stack: 'est', barMaxWidth: 60, itemStyle: { color: est.cor },
    data: cats.map((x) => ({ value: cem ? (frac(x, est.id) || 0) * 100 : x[est.id], bruto: x[est.id], cat: x })),
    label: {
      show: true, position: 'inside', fontSize: 9, color: '#FFFFFF',
      formatter: (p) => {
        const f = frac(p.data.cat, est.id);
        if (!f || f < (muitas ? 0.15 : 0.08)) return '';
        return cem ? percentual(f) : `${abreviar(p.data.bruto)}\n${percentual(f)}`;
      },
    },
  }));
  // nº de lançamentos (SKUs) de cada Legenda: linha com marcadores no eixo da direita (como na aba Preço)
  const comLinha = $('lmapa-linha-skus').checked;
  if (comLinha) {
    const skusPorLeg = new Map();
    for (const it of (M.dados ? M.dados.itens : [])) {
      const k = M.dims.length ? M.dims.map((d) => valorLanc(it, d)).join(' | ') : 'Total';
      if (!skusPorLeg.has(k)) skusPorLeg.set(k, new Set());
      skusPorLeg.get(k).add(it.sku);
    }
    const nSkus = (x) => {
      if (x.g !== 'Outros' || !regra.outros.length) return (skusPorLeg.get(x.g) || new Set()).size;
      const todosOutros = new Set();
      for (const o of regra.outros) (skusPorLeg.get(o.g) || []).forEach((sk) => todosOutros.add(sk));
      return todosOutros.size;
    };
    for (const x of cats) x.nLanc = nSkus(x);
    const COR_LINHA = 'rgba(31,42,68,0.7)';
    series.push({
      name: 'Nº de lançamentos (SKUs)', type: 'line', yAxisIndex: 1, z: 5, symbol: 'circle', symbolSize: 7,
      lineStyle: { width: 1.5, color: COR_LINHA }, itemStyle: { color: COR_LINHA },
      data: cats.map((x) => x.nLanc),
      label: {
        show: true, position: 'top', distance: 8, fontSize: 9, fontWeight: 'bold', color: '#1F2A44',
        backgroundColor: 'rgba(255,255,255,0.75)', borderColor: '#C9CED8', borderWidth: 1, borderRadius: 3, padding: [2, 4],
        formatter: (p) => `${p.value} SKU${p.value === 1 ? '' : 's'}`,
      },
      labelLayout: { moveOverlap: 'shiftY' },
    });
  }
  // total em cima (marcador invisível)
  series.push({
    name: '__total', type: 'line', silent: true, symbol: 'circle', symbolSize: 1, itemStyle: { color: 'rgba(0,0,0,0)' },
    lineStyle: { opacity: 0 }, tooltip: { show: false },
    data: cats.map((x) => ({ value: cem ? 100 : x.r0, bruto: x.r0 })),
    label: { show: true, position: 'top', fontWeight: 'bold', fontSize: 10, color: '#2B2B2B', formatter: (p) => abreviar(p.data.bruto) },
  });
  const curto = (s) => (String(s).length > 18 ? String(s).slice(0, 17) + '…' : s);
  grafico.setOption({
    animation: false,
    legend: { show: false, data: ESTAGIOS.map((e) => e.nome) },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'shadow' },
      formatter: (ps) => {
        const x = cats[ps[0].dataIndex];
        return `<b>${escaparHtml(x.g)}</b> — RCD MAT ${inteiro(x.r0)}<br>`
          + (comLinha ? `Nº de lançamentos (SKUs): <b>${inteiro(x.nLanc)}</b><br>` : '') + ESTAGIOS.map((e) =>
          `<span style="color:${e.cor}">●</span> ${e.nome}: <b>${inteiro(x[e.id])}</b> (${percentual(frac(x, e.id))}) · ${inteiro(x.uns[e.id].size)} ${$('lmapa-nivel').value === 'marca' ? 'marcas' : 'apresentações'}`).join('<br>');
      },
    },
    grid: { left: 70, right: comLinha ? 60 : 24, top: 30, bottom: muitas ? 130 : 100 },
    xAxis: { type: 'category', data: cats.map((x) => x.g), axisLabel: { rotate: cats.length > 6 ? 40 : 0, interval: 0, fontSize: 10, formatter: curto } },
    // com a linha de SKUs, as barras ocupam ~70% de baixo e a linha fica numa faixa no topo (sem cobrir rótulos)
    yAxis: [
      cem ? { type: 'value', max: comLinha ? 140 : 100, interval: 20, axisLabel: { formatter: (v) => (v > 100 ? '' : v + '%') } }
        : { type: 'value', name: 'RCD MAT atual', axisLabel: { formatter: abreviar }, max: (v) => v.max * (comLinha ? 1.45 : 1.12) },
      faixaEixoSkus(comLinha, cats),
    ],
    dataZoom: muitas ? [{ type: 'slider', xAxisIndex: 0, bottom: 8, height: 16, start: 0, end: Math.min(100, (18 / cats.length) * 100) }] : [],
    series,
  }, true);
  grafico.resize();
  $('legenda-lmapa').innerHTML = ESTAGIOS.map((e) => `<div class="leg-item estatica"><span class="leg-cor" style="background:${e.cor}"></span>
      <span class="leg-nome">${e.nome} <small>${percentual(divisao(totalGeral[e.id], soma))}</small></span></div>`).join('')
    + (comLinha ? '<div class="leg-item estatica"><span class="leg-linha-marcador"></span><span class="leg-nome">Nº de lançamentos (SKUs)</span></div>' : '');
  const nomes = { lanc: 'Lançamentos', mad: 'Maduros', desc: 'Em descontinuação' };
  const pctQueda = $('lmapa-desc').value;
  $('nota-lmapa').textContent = [
    `RCD MAT atual do mercado filtrado: ${Object.keys(nomes).map((e) => `${nomes[e]} ${abreviar(totalGeral[e])} (${percentual(divisao(totalGeral[e], soma))})`).join(' · ')}.`,
    `Lançamentos = os lançados no período escolhido ("Lançados desde", mesmo critério da página).`,
    `Em descontinuação = RCD MAT atual ${pctQueda}% ou mais abaixo do seu maior MAT entre MAT-4 e MAT-1. Maduros = os demais.`,
    regra.escondidos ? `${inteiro(regra.escondidos)} itens fora do Top N não aparecem.` : '',
  ].filter(Boolean).join(' ');
}

// mês de vida de cada lançamento (M1 = mês de lançamento; conta até o último mês com dados da base)
function mesesVidaLmapa(g) {
  const N = estado.meses.length;
  const ult = ((estado.janelaPreco && estado.janelaPreco.indices) || []).slice(-1)[0] ?? N - 1;
  const porLanc = new Map();
  for (const it of g.itens) if (!porLanc.has(it.unidade)) porLanc.set(it.unidade, Math.max(0, ult - it.L + 1));
  return [...porLanc].map(([nome, k]) => ({ nome, k })).sort((a, b) => a.k - b.k || a.nome.localeCompare(b.nome, 'pt-BR'));
}
function textoMesVidaLmapa(lista) {
  if (!lista.length) return '';
  const a = lista[0].k, b = lista[lista.length - 1].k;
  return a === b ? `${a}º mês` : `do ${a}º ao ${b}º mês`;
}
// passar o mouse numa bolha destaca o item na Legenda e mostra em que mês de vida está o lançamento
function marcarLegendaLmapa(nome) {
  const el = $('legenda-lmapa');
  el.querySelectorAll('.leg-item').forEach((item) => {
    const g = el._grupos && el._grupos[Number(item.dataset.i)];
    const ativo = !!g && !!g.itens && g.g === nome;
    item.classList.toggle('em-foco', ativo);
    const vida = item.querySelector('.leg-vida');
    if (vida) vida.remove();
    if (!ativo) return;
    item.insertAdjacentHTML('beforeend', `<span class="leg-vida">${textoMesVidaLmapa(mesesVidaLmapa(g))}</span>`);
    item.scrollIntoView({ block: 'nearest' });
  });
}

// "Cor por" (só no gráfico de bolhas): vale quando a última dimensão das bolhas é Produto, Apresentação ou Lançamento
const dimCorLmapa = () => { const d = estado.lmapa.dims[estado.lmapa.dims.length - 1]; return [LANC, 'produto', 'apres'].includes(d) ? d : null; };
const corPorLmapa = () => { const v = $('lmapa-cor').value; return v === 'nenhuma' || !dimCorLmapa() ? null : v; };
function faixaDaBolhaLmapa(g, corPor) {
  if (g.outros || !g.itens.length) return -2;
  const d = dimCorLmapa();
  return codigosFaixaLinha(estado.lmapa.dados, d, valorLanc(g.itens[0], d))[corPor];
}
// legenda com as cinco faixas (e "Em andamento" / "Não é lançamento" quando aparecem), com o nº de bolhas
function desenharLegendaFaixasLmapa(grupos, corPor) {
  const n = new Map();
  for (const g of grupos) { const c = faixaDaBolhaLmapa(g, corPor); n.set(c, (n.get(c) || 0) + 1); }
  const codigos = [...FAIXAS_RADAR.map((_, i) => i).reverse(), ...[-1, -2].filter((c) => n.has(c))];
  $('legenda-lmapa').innerHTML = codigos.map((c) => `<div class="leg-item estatica"><span class="leg-cor" style="background:${corFaixaCod(c)};border-radius:50%;box-shadow:0 0 0 1px #B8C2CE"></span>
      <span class="leg-nome">${escaparHtml(nomeFaixaCod(c))} <small>${inteiro(n.get(c) || 0)}</small></span></div>`).join('');
  $('legenda-lmapa')._grupos = null;
}

function desenharLegendaLmapa(grupos) {
  const M = estado.lmapa;
  $('legenda-lmapa').innerHTML = grupos.map((g, i) => `
    <div class="leg-item${M.ocultas.has(g.g) ? ' oculta' : ''}" data-i="${i}" title="${escaparHtml(g.g)}">
      <span class="leg-cor" style="background:${g.cor};border-radius:50%"></span><span class="leg-nome">${escaparHtml(g.g)}</span>
    </div>`).join('');
  $('legenda-lmapa')._grupos = grupos;
}
$('legenda-lmapa').addEventListener('click', (e) => {
  const item = e.target.closest('.leg-item');
  if (!item) return;
  const nome = $('legenda-lmapa')._grupos[Number(item.dataset.i)].g;
  const M = estado.lmapa;
  if (M.ocultas.has(nome)) M.ocultas.delete(nome); else M.ocultas.add(nome);
  item.classList.toggle('oculta', M.ocultas.has(nome));
  if (estado.graficos['grafico-lmapa']) estado.graficos['grafico-lmapa'].dispatchAction({ type: 'legendToggleSelect', name: nome });
});

// ----- Tabela (matriz com níveis, como nas outras páginas) -----
const COLUNAS_LMAPA = [
  ...COLUNAS_FAIXA,
  { id: 'skus', titulo: 'Nº de SKUs', tipo: 'int' },
  { id: 'lancs', titulo: 'Nº de lançamentos', tipo: 'int' },
  { id: 'L', titulo: 'Primeiro lançamento', tipo: 'data' },
  { id: 'r', titulo: 'RCD', tipo: 'num', cor: '#6B76A6' },
  { id: 'msR', titulo: 'Part. RCD', tipo: 'pct', cor: '#F2C94C' },
  { id: 'u', titulo: 'UND', tipo: 'num', cor: '#A58BDB' },
  { id: 'msU', titulo: 'Part. UND', tipo: 'pct', cor: '#F2C94C' },
  { id: 'preco', titulo: 'RCD/UND', tipo: 'rs' },
];
function montarTabelaLmapa() {
  const M = estado.lmapa;
  const dims = M.dimsTabela;
  const novo = (nome, nivel, caminho, valores) => ({ nome, nivel, caminho, valores, filhos: new Map(), lista: [] });
  const raiz = novo('Total', -1, '', []);
  for (const it of M.itensFaixa || []) {
    raiz.lista.push(it);
    let no = raiz;
    dims.forEach((k, i) => {
      const v = valorLanc(it, k);
      if (!no.filhos.has(v)) no.filhos.set(v, novo(v, i, no.caminho + SEP + v, [...no.valores, v]));
      no = no.filhos.get(v);
      no.lista.push(it);
    });
  }
  Object.assign(raiz, resumirLmapa('Total', raiz.lista));
  const completarTudo = (no) => {
    if (no !== raiz) Object.assign(no, resumirLmapa(no.nome, no.lista), codigosFaixaLinha(M.dados, dims[no.nivel], no.nome));
    else Object.assign(no, { fp: -2, fr: -2 });
    no.msR = divisao(no.r, raiz.r);
    no.msU = divisao(no.u, raiz.u);
    no.filhos.forEach(completarTudo);
  };
  completarTudo(raiz);
  M.tabela = { raiz, dims: [...dims] };
}

function desenharTabelaLmapa() {
  const M = estado.lmapa;
  if (!M.tabela) return;
  const { raiz, dims } = M.tabela;
  const ultimoNivel = dims.length - 1;
  const { col, desc } = M.ordem;
  const ordenar = (lista) => lista.sort((a, b) => {
    if (col === 'nome') return (desc ? -1 : 1) * String(a.nome).localeCompare(String(b.nome), 'pt-BR', { numeric: true });
    const va = valido(a[col]) ? a[col] : -Infinity, vb = valido(b[col]) ? b[col] : -Infinity;
    return desc ? vb - va : va - vb;
  });
  const visiveis = [];
  let cortou = false;
  const percorrer = (no) => {
    for (const f of ordenar([...no.filhos.values()])) {
      if (visiveis.length >= MAX_LINHAS_TABELA) { cortou = true; return; }
      visiveis.push(f);
      if (f.nivel < ultimoNivel && !soSemDetalhamento(f) && M.expandidos.has(f.caminho)) percorrer(f);
    }
  };
  const nivelBase = dims.length ? linhasDoDrill(raiz, M.drillCaminho, ultimoNivel, percorrer, visiveis) : 0;
  const baseDrill = noDoDrill(raiz, M.drillCaminho) || raiz;
  M.linhas = visiveis;
  const maximos = {};
  for (const l of visiveis) for (const c of COLUNAS_LMAPA) {
    if (!c.cor) continue;
    const k = c.id + '|' + l.nivel;
    maximos[k] = Math.max(maximos[k] || 0, valido(l[c.id]) ? l[c.id] : 0);
  }
  const texto = (l, c) => {
    const v = l[c.id];
    if (c.tipo === 'data') return valido(v) ? rotuloTempo(v) : '-';
    if (c.tipo === 'faixa') return htmlFaixaCod(v);
    if (c.tipo === 'rs') return reais(v);
    if (c.tipo === 'pct') return percentual(v);
    return inteiro(v);
  };
  const celula = (l, c, barra) => {
    const v = l[c.id];
    const max = maximos[c.id + '|' + l.nivel];
    if (barra && c.cor && max > 0 && valido(v) && v > 0) {
      return `<td class="cel-barra"><div class="barra" style="width:${Math.min(100, (v / max) * 100)}%;background:${c.cor}"></div><span>${texto(l, c)}</span></td>`;
    }
    return `<td${c.tipo === 'faixa' ? ' class="cel-faixa"' : ''}>${texto(l, c)}</td>`;
  };
  const seta = (id) => (col === id ? (desc ? ' ▼' : ' ▲') : '');
  const titulo = dims.length ? dims.map(rotuloDimLanc).join(' › ') : '(sem dimensão)';
  const haSelecao = M.selecao.size > 0;
  const selecionada = (caminho) => [...M.selecao.keys()].some((c) => caminho === c || caminho.startsWith(c + SEP));
  const corpo = visiveis.map((l, i) => {
    const podeAbrir = l.nivel < ultimoNivel && !soSemDetalhamento(l);
    const aberto = M.expandidos.has(l.caminho);
    const botao = podeAbrir
      ? `<button class="btn-exp" data-i="${i}" title="${aberto ? 'Recolher' : 'Expandir'}">${aberto ? '−' : '+'}</button>`
      : '<span class="btn-exp-vazio"></span>';
    const classes = [`nivel-${Math.min(l.nivel, 3)}`];
    if (haSelecao) classes.push(M.selecao.has(l.caminho) ? 'selecionada' : selecionada(l.caminho) ? '' : 'apagada');
    return `<tr class="${classes.join(' ')}" data-i="${i}">
      <td style="padding-left:${8 + (l.nivel - nivelBase) * 20}px">${botao}${escaparHtml(l.nome)}</td>
      ${COLUNAS_LMAPA.map((c) => celula(l, c, true)).join('')}</tr>`;
  }).join('');
  const nomeTotal = M.drillCaminho.length ? `Total — ${escaparHtml(M.drillCaminho.map((e) => e.nome).join(' › '))}` : 'Total';
  $('tabela-lmapa').innerHTML = `<thead><tr><th data-col="nome" class="${col === 'nome' ? 'ordenada' : ''}">${escaparHtml(titulo)}${seta('nome')}</th>
      ${COLUNAS_LMAPA.map((c) => `<th data-col="${c.id}" class="${col === c.id ? 'ordenada' : ''}"${c.dica ? ` title="${c.dica}"` : ''}>${c.titulo}${seta(c.id)}</th>`).join('')}</tr></thead>
    <tbody>${corpo || `<tr><td colspan="${COLUNAS_LMAPA.length + 1}" class="cat-vazio">Nenhum lançamento na faixa escolhida.</td></tr>`}</tbody>
    <tfoot><tr><td>${nomeTotal}</td>${COLUNAS_LMAPA.map((c) => celula(baseDrill, c, false)).join('')}</tr></tfoot>`;
  $('btn-expandir-lmapa').hidden = $('btn-recolher-lmapa').hidden = dims.length < 2;
  $('btn-limpar-selecao-lmapa').hidden = !haSelecao;
  $('btn-subir-lmapa').hidden = !M.drillCaminho.length;
  $('drill-caminho-lmapa').textContent = textoDrill(M.drillCaminho);
  $('dica-selecao-lmapa').textContent = haSelecao
    ? `${M.selecao.size} ${M.selecao.size > 1 ? 'linhas selecionadas filtram' : 'linha selecionada filtra'} o gráfico e os cards.`
    : estado.drill ? 'Drill-down ligado: clique numa linha para entrar nela; ⬆ Voltar sobe um nível.'
      : 'Clique em uma linha para filtrar o gráfico e os cards (Ctrl+clique para várias).';
  $('nota-tabela-lmapa').textContent = cortou ? `Mostrando as primeiras ${inteiro(MAX_LINHAS_TABELA)} linhas.` : '';
}

function aplicarSelecaoLmapa() {
  atualizarKpisLmapa();
  desenharGraficoLmapa();
  desenharTabelaLmapa();
}
// clique numa bolha = selecionar na tabela as linhas da bolha (quando a tabela começa pela mesma dimensão)
function clicarBolhaLmapa(grupo) {
  const M = estado.lmapa;
  const caminho = 'bolha' + SEP + grupo;
  if (M.selecao.has(caminho) && M.selecao.size === 1) M.selecao.clear();
  else M.selecao = new Map([[caminho, (it) => it.bolha === grupo]]);
  aplicarSelecaoLmapa();
}
$('tabela-lmapa').addEventListener('click', (e) => {
  const M = estado.lmapa;
  if (!M.tabela) return;
  const botao = e.target.closest('.btn-exp');
  if (botao) {
    const { caminho } = M.linhas[Number(botao.dataset.i)];
    if (M.expandidos.has(caminho)) M.expandidos.delete(caminho); else M.expandidos.add(caminho);
    desenharTabelaLmapa();
    return;
  }
  const th = e.target.closest('th');
  if (th) {
    const col = th.dataset.col;
    M.ordem = M.ordem.col === col ? { col, desc: !M.ordem.desc } : { col, desc: col !== 'nome' };
    desenharTabelaLmapa();
    return;
  }
  const tr = e.target.closest('tbody tr[data-i]');
  if (!tr) return;
  const linha = M.linhas[Number(tr.dataset.i)];
  const cond = condLmapa(linha.valores, M.tabela.dims);
  if (estado.drill) {
    // entra na linha: as outras somem e gráfico e cards ficam só com ela (⬆ volta)
    if (noDoDrill(M.tabela.raiz, M.drillCaminho) === linha) return;
    M.drillCaminho.push({ valores: [...linha.valores], nome: linha.nome, nivel: linha.nivel, cond, no: linha });
    M.selecao.clear();
  } else if (e.ctrlKey || e.metaKey) {
    if (M.selecao.has(linha.caminho)) M.selecao.delete(linha.caminho); else M.selecao.set(linha.caminho, cond);
  } else if (M.selecao.has(linha.caminho) && M.selecao.size === 1) {
    M.selecao.clear();
  } else {
    M.selecao = new Map([[linha.caminho, cond]]);
  }
  aplicarSelecaoLmapa();
});
$('btn-subir-lmapa').addEventListener('click', () => { estado.lmapa.drillCaminho.pop(); estado.lmapa.selecao.clear(); aplicarSelecaoLmapa(); });
$('btn-limpar-selecao-lmapa').addEventListener('click', () => { estado.lmapa.selecao.clear(); aplicarSelecaoLmapa(); });
$('btn-expandir-lmapa').addEventListener('click', () => {
  const M = estado.lmapa;
  if (!M.tabela) return;
  const abrir = (no) => no.filhos.forEach((f) => { if (f.nivel < M.tabela.dims.length - 1) { M.expandidos.add(f.caminho); abrir(f); } });
  abrir(M.tabela.raiz);
  desenharTabelaLmapa();
});
$('btn-recolher-lmapa').addEventListener('click', () => { estado.lmapa.expandidos = new Set(); desenharTabelaLmapa(); });

function lerExibicaoLmapa() {
  const n = parseInt($('lmapa-topn').value, 10);
  const auto80 = $('lmapa-80').checked;
  estado.lmapa.exib = { topN: Number.isFinite(n) && n > 0 ? n : null, outros: $('lmapa-outros').checked, auto80 };
  $('lmapa-topn').disabled = auto80;
  $('lmapa-outros').disabled = auto80;
  limparFiltrosTabelaLmapa();
  calcularLmapa();
}
['lmapa-data', 'lmapa-nivel', 'lmapa-ini', 'lmapa-fim'].forEach((id) => $(id).addEventListener('change', atualizarLmapa));
$('lmapa-valores').addEventListener('change', () => { estado.lmapa.zoom = null; estado.lmapa.faixa = null; calcularLmapa(); });
$('lmapa-log').addEventListener('change', () => { estado.lmapa.zoom = null; estado.lmapa.faixa = null; limparFiltrosTabelaLmapa(); aplicarFaixaLmapa(); });
$('lmapa-ref').addEventListener('change', desenharGraficoLmapa);
$('lmapa-cor').addEventListener('change', desenharGraficoLmapa);
['lmapa-tipo', 'lmapa-desc', 'lmapa-linha-skus'].forEach((id) => $(id).addEventListener('change', desenharGraficoLmapa));
$('lmapa-topn').addEventListener('input', lerExibicaoLmapa);
['lmapa-outros', 'lmapa-80'].forEach((id) => $(id).addEventListener('change', lerExibicaoLmapa));

// =====================================================================
// Menu de páginas (caixa suspensa "Página: …")
// Filtros sempre em primeiro; páginas novas entram na lista abaixo.
// =====================================================================
const CHAVE_PAGINA = 'dashboard-farma:pagina';
const PAGINAS = [
  ['filtros', 'Filtros'],
  ['cat', 'Categorização'],
  ['analise', 'Gráfico e Tabela'],
  ['port', 'Portfólio'],
  ['lanc', 'Lançamentos Mercado'],
  ['lmapa', 'Lançamentos Mapa'],
];

function montarMenu() {
  $('menu-lista').innerHTML = PAGINAS.map(([p, nome]) =>
    `<button type="button" class="menu-item" data-pagina="${p}">${nome}${p === 'filtros' ? ' <span class="contador-filtros"></span>' : ''}</button>`).join('');
  $('menu-botao').addEventListener('click', () => { $('menu-lista').hidden = !$('menu-lista').hidden; });
  $('menu-lista').addEventListener('click', (e) => {
    const item = e.target.closest('.menu-item');
    if (!item) return;
    $('menu-lista').hidden = true;
    trocarPagina(item.dataset.pagina);
  });
  document.addEventListener('mousedown', (e) => { if (!$('menu-paginas').contains(e.target)) $('menu-lista').hidden = true; });
  marcarMenu('filtros');
}

function marcarMenu(pagina) {
  const nome = (PAGINAS.find(([p]) => p === pagina) || PAGINAS[0])[1];
  $('menu-atual').textContent = nome;
  $('menu-selo').hidden = pagina !== 'filtros';
  document.querySelectorAll('.menu-item').forEach((b) => b.classList.toggle('ativa', b.dataset.pagina === pagina));
}

montarMenu(); // no fim do arquivo: a lista PAGINAS já existe
instalarCapturas(); // botão "Copiar como imagem" em todas as páginas (menos Filtros)
