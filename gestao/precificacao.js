// ==========================================
// 🧮 MOTOR DE PRECIFICAÇÃO & SIMULADOR DE REAJUSTE (ICESOFT)
// ==========================================
let precConfig = {
    imposto_tipo: 'mei_fixo',
    imposto: 81.0,
    faturamento_mei: 10000,
    cartao: 2.5,
    fixo: 20.0,
    lucro: 25.0,
    ifood: 17.0,
    arredondamento: '90',
    incluir_gratis: true,
    criterio_gratis: 'media'
};

let precInicializado = false;
let precSubAbaAtual = 'simulador';

// { [idInsumo]: { novoCusto: number, qtdPacote: number|'', valorPacote: number|'', pct: number|'' } }
let simulacaoInsumos = {};
// { [idProduto]: { marcado: boolean, novoPreco: number, editadoManual: boolean } }
let estadoPrecProdutos = {};
// { ["grupoId:index"]: { marcado: boolean, novoPreco: number, novoPrecoPdv: number, editadoManual: boolean } }
let estadoPrecAdicionais = {};

function obterHeadersAuthPrec(comJson = false) {
    const headers = { 'Authorization': `Bearer ${localStorage.getItem('icesoft_token')}` };
    if (comJson) headers['Content-Type'] = 'application/json';
    return headers;
}

function fmtMoedaPrec(v) {
    return 'R$ ' + Number(v || 0).toFixed(2).replace('.', ',');
}

function fmtPctPrec(v) {
    return Number(v || 0).toFixed(1).replace('.', ',') + '%';
}

function escaparHtmlPrec(txt) {
    return String(txt || '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function normalizarTextoPrec(txt) {
    return String(txt || '').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function parseJsonSeguroPrec(val, padrao) {
    if (val === null || val === undefined) return padrao;
    if (typeof val === 'object') return val;
    try { return JSON.parse(val); } catch (e) { return padrao; }
}

// ==========================================
// 🚀 INICIALIZAÇÃO E CONFIGURAÇÕES SALVAS
// ==========================================
async function abrirPainelPrecificacao() {
    if (!precInicializado) {
        await carregarConfigPrecificacao();
        precInicializado = true;
    }
    if (!Array.isArray(listaInsumos) || listaInsumos.length === 0) {
        await carregarInsumos();
    }
    preencherFiltrosPrecificacao();
    atualizarResumoMarkupUI();
    atualizarBannerSimulacao();
    renderizarSubAbaPrecAtual();
}

function atualizarTelaPrecificacaoSeAtiva() {
    const aba = document.getElementById('aba-precificacao');
    if (aba && aba.classList.contains('active')) {
        preencherFiltrosPrecificacao();
        renderizarSubAbaPrecAtual();
    }
}

async function carregarConfigPrecificacao() {
    try {
        const res = await fetch(`${API_URL}/configuracoes`);
        if (!res.ok) return;
        const configs = await res.json();
        if (configs.precificacao_config) {
            const salvo = parseJsonSeguroPrec(configs.precificacao_config, {});
            precConfig = { ...precConfig, ...salvo };
        }
    } catch (e) {
        console.warn("Usando parâmetros padrão de precificação:", e);
    }
    aplicarConfigNosInputsPrec();
}

function atualizarVisibilidadeMeiUI() {
    const isMei = precConfig.imposto_tipo === 'mei_fixo';
    const lbl = document.getElementById('prec-label-imposto');
    const boxFat = document.getElementById('prec-box-faturamento-mei');
    const divEq = document.getElementById('prec-imposto-equivalente');
    const inpImp = document.getElementById('prec-imposto');

    if (lbl) lbl.innerText = isMei ? 'DAS MEI (R$/mês)' : 'Imposto / DAS (%)';
    if (boxFat) boxFat.style.display = isMei ? 'block' : 'none';
    if (divEq) divEq.style.display = isMei ? 'block' : 'none';
    if (inpImp) inpImp.step = isMei ? '0.01' : '0.1';
}

function aoAlterarTipoImpostoPrec() {
    lerInputsConfigPrec();
    atualizarVisibilidadeMeiUI();
    atualizarResumoMarkupUI();
    renderizarSubAbaPrecAtual();
}

function aplicarConfigNosInputsPrec() {
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };

    setVal('prec-imposto-tipo', precConfig.imposto_tipo || 'mei_fixo');
    setVal('prec-imposto', precConfig.imposto);
    setVal('prec-faturamento-mei', precConfig.faturamento_mei || 10000);
    setVal('prec-cartao', precConfig.cartao);
    setVal('prec-fixo', precConfig.fixo);
    setVal('prec-lucro', precConfig.lucro);
    setVal('prec-ifood', precConfig.ifood);
    setVal('prec-arredondamento', precConfig.arredondamento);
    setChk('prec-incluir-gratis', precConfig.incluir_gratis);
    setVal('prec-criterio-gratis', precConfig.criterio_gratis);
    atualizarVisibilidadeMeiUI();
}

function lerInputsConfigPrec() {
    const getNum = (id, def) => {
        const el = document.getElementById(id);
        const n = el ? parseFloat(String(el.value).replace(',', '.')) : NaN;
        return isNaN(n) ? def : Math.max(0, n);
    };
    precConfig.imposto_tipo = document.getElementById('prec-imposto-tipo')?.value || 'mei_fixo';
    precConfig.imposto = getNum('prec-imposto', 0);
    precConfig.faturamento_mei = getNum('prec-faturamento-mei', 10000);
    precConfig.cartao = getNum('prec-cartao', 2.5);
    precConfig.fixo = getNum('prec-fixo', 20.0);
    precConfig.lucro = getNum('prec-lucro', 25.0);
    precConfig.ifood = getNum('prec-ifood', 17.0);
    precConfig.arredondamento = document.getElementById('prec-arredondamento')?.value || '90';
    precConfig.incluir_gratis = document.getElementById('prec-incluir-gratis')?.checked !== false;
    precConfig.criterio_gratis = document.getElementById('prec-criterio-gratis')?.value || 'media';
}

function aoAlterarParametrosPrec() {
    lerInputsConfigPrec();
    atualizarResumoMarkupUI();
    renderizarSubAbaPrecAtual();
}

async function salvarParametrosPrecificacao() {
    lerInputsConfigPrec();
    const btn = document.getElementById('btn-salvar-param-prec');
    const txtOrig = btn ? btn.innerText : '';
    if (btn) { btn.innerText = '⏳ Salvando...'; btn.disabled = true; }

    try {
        const res = await fetch(`${API_URL}/configuracoes`, {
            method: 'PUT',
            headers: obterHeadersAuthPrec(true),
            body: JSON.stringify({ precificacao_config: JSON.stringify(precConfig) })
        });
        if (res.ok) {
            alert("✅ Parâmetros de precificação salvos com sucesso!");
        } else {
            alert("❌ Erro ao salvar parâmetros no servidor.");
        }
    } catch (e) {
        alert("🔌 Erro de conexão ao salvar parâmetros.");
    } finally {
        if (btn) { btn.innerText = txtOrig; btn.disabled = false; }
    }
}

async function puxarTaxasDoDRE() {
    try {
        // Tenta primeiro o mês anterior fechado (mais fiel), se não houver faturamento tenta o mês atual
        const hoje = new Date();
        const mesAnteriorDate = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
        const mesAnteriorStr = `${mesAnteriorDate.getFullYear()}-${String(mesAnteriorDate.getMonth() + 1).padStart(2, '0')}`;
        const mesAtualStr = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;

        let res = await fetch(`${API_URL}/financeiro/dre?visao=efetuado&mes=${mesAnteriorStr}`, {
            headers: obterHeadersAuthPrec()
        });
        let dre = res.ok ? await res.json() : null;
        let mesUsado = mesAnteriorStr;

        if (!dre || Number(dre.receita_bruta) <= 0) {
            res = await fetch(`${API_URL}/financeiro/dre?visao=efetuado&mes=${mesAtualStr}`, {
                headers: obterHeadersAuthPrec()
            });
            dre = res.ok ? await res.json() : null;
            mesUsado = mesAtualStr;
        }

        if (!dre || Number(dre.receita_bruta) <= 0) {
            return alert("⚠️ Não encontramos faturamento lançado no DRE do mês passado nem deste mês para calcular as porcentagens.");
        }

        const receita = Number(dre.receita_bruta);
        const fixosOperacionais = (Number(dre.despesas_operacionais) || 0) + (Number(dre.despesas_financeiras) || 0) + (Number(dre.despesas_vendas) || 0);
        const proLabore = Number(dre.distribuicao_lucros) || 0;
        const fixos = fixosOperacionais + proLabore;
        const deducoes = Number(dre.deducoes) || 0;

        const pctFixo = Number(((fixos / receita) * 100).toFixed(1));
        const pctProLabore = Number(((proLabore / receita) * 100).toFixed(1));
        const pctDeducoes = Number(((deducoes / receita) * 100).toFixed(1));

        const confirma = confirm(
            `📊 Dados reais encontrados no DRE (${mesUsado}):\n\n` +
            `• Faturamento Bruto: ${fmtMoedaPrec(receita)}\n` +
            `• Despesas Fixas/Operacionais: ${fmtMoedaPrec(fixosOperacionais)}\n` +
            `• Pró-Labore (Sócios): ${fmtMoedaPrec(proLabore)} (${pctProLabore}%)\n` +
            `• Custo Fixo Total (c/ Pró-Labore): ${fmtMoedaPrec(fixos)} (${pctFixo}%)\n` +
            `• Deduções/Taxas/Impostos: ${fmtMoedaPrec(deducoes)} (${pctDeducoes}%)\n\n` +
            `Deseja preencher "Custo Fixo Loja (%)" com ${pctFixo}% e o "Faturamento Médio" com ${fmtMoedaPrec(receita)}?`
        );
        if (confirma) {
            precConfig.fixo = Math.min(70, pctFixo);
            precConfig.faturamento_mei = Number(receita.toFixed(2));
            aplicarConfigNosInputsPrec();
            aoAlterarParametrosPrec();
        }
    } catch (e) {
        alert("🔌 Erro ao consultar o DRE do Financeiro.");
    }
}

// ==========================================
// 📐 FÓRMULAS DE MARKUP, ARREDONDAMENTO E IFOOD
// ==========================================
function obterImpostoEfetivoPctPrec() {
    const val = Number(precConfig.imposto) || 0;
    if (precConfig.imposto_tipo === 'mei_fixo') {
        const fat = Number(precConfig.faturamento_mei) || 0;
        if (fat <= 0) return 0;
        return (val / fat) * 100;
    }
    return val;
}

function obterSomaTaxasPrec() {
    return obterImpostoEfetivoPctPrec() + (Number(precConfig.cartao) || 0) + (Number(precConfig.fixo) || 0);
}

function atualizarResumoMarkupUI() {
    const divEq = document.getElementById('prec-imposto-equivalente');
    if (divEq && precConfig.imposto_tipo === 'mei_fixo') {
        const fat = Number(precConfig.faturamento_mei) || 0;
        if (fat > 0) {
            const pctMei = obterImpostoEfetivoPctPrec();
            divEq.innerText = `Equivale a ${pctMei.toFixed(2).replace('.', ',')}% do faturamento`;
        } else {
            divEq.innerText = 'Informe o faturamento médio';
        }
    }

    const el = document.getElementById('prec-resumo-markup');
    if (!el) return;

    const somaTotal = obterSomaTaxasPrec() + (Number(precConfig.lucro) || 0);
    const cmvMax = 100 - somaTotal;

    if (cmvMax <= 5) {
        el.style.background = '#ffebee';
        el.style.color = '#c62828';
        el.innerText = `⚠️ Atenção: Soma de taxas + lucro (${fmtPctPrec(somaTotal)}) passou do limite! Reduza algum percentual.`;
    } else {
        const mult = 100 / cmvMax;
        el.style.background = '#f3e5f5';
        el.style.color = '#4a148c';
        el.innerText = `CMV Máximo Alvo: ${fmtPctPrec(cmvMax)} | Multiplicador: ${mult.toFixed(2).replace('.', ',')}x`;
    }
}

function aplicarArredondamentoPrec(valor) {
    if (!valor || valor <= 0 || !isFinite(valor)) return 0;
    const regra = precConfig.arredondamento;
    if (regra === '90') {
        const inteiro = Math.floor(valor);
        const candidato = inteiro + 0.90;
        return valor <= candidato + 0.001 ? Number(candidato.toFixed(2)) : Number((inteiro + 1.90).toFixed(2));
    }
    if (regra === '50') {
        return Number((Math.ceil(valor * 2 - 0.0001) / 2).toFixed(2));
    }
    if (regra === 'inteiro') {
        return Number(Math.ceil(valor - 0.0001).toFixed(2));
    }
    return Number(valor.toFixed(2));
}

function calcularPrecoSugeridoPrec(custoTotal) {
    if (!custoTotal || custoTotal <= 0) return 0;
    const divisor = 1 - ((obterSomaTaxasPrec() + (Number(precConfig.lucro) || 0)) / 100);
    if (divisor <= 0.05) return 0;
    return aplicarArredondamentoPrec(custoTotal / divisor);
}

function calcularPrecoIfoodPrec(precoLoja) {
    if (!precoLoja || precoLoja <= 0) return 0;
    const taxa = Number(precConfig.ifood) || 0;
    const divisor = 1 - (taxa / 100);
    if (divisor <= 0.1) return precoLoja;
    return aplicarArredondamentoPrec(precoLoja / divisor);
}

function calcularLucroLiquidoPrec(precoVenda, custoTotal) {
    const p = Number(precoVenda) || 0;
    const c = Number(custoTotal) || 0;
    if (p <= 0) return { lucroReais: -c, margemPct: 0 };
    const taxasReais = p * (obterSomaTaxasPrec() / 100);
    const lucroReais = p - taxasReais - c;
    const margemPct = (lucroReais / p) * 100;
    return { lucroReais, margemPct };
}

function gerarBadgeMargemPrec(lucroObj, temCusto) {
    if (!temCusto) return `<span class="badge-saude badge-cinza">Sem custo</span>`;
    const meta = Number(precConfig.lucro) || 20;
    const m = lucroObj.margemPct;
    let classe = 'badge-verde';
    let icone = '🟢';
    if (m < 8 || lucroObj.lucroReais <= 0) {
        classe = 'badge-vermelho';
        icone = '🔴';
    } else if (m < meta - 3) {
        classe = 'badge-amarelo';
        icone = '🟡';
    }
    return `<span class="badge-saude ${classe}" title="Lucro líquido por unidade: ${fmtMoedaPrec(lucroObj.lucroReais)}">${icone} ${fmtPctPrec(m)} (${fmtMoedaPrec(lucroObj.lucroReais)})</span>`;
}

// ==========================================
// 🥣 MOTOR DE CUSTOS (COM SIMULAÇÃO + COMBOS + COMPLEMENTOS GRÁTIS)
// ==========================================
function obterCustoInsumoPrec(idInsumo, fallbackCusto = 0) {
    const idNum = Number(idInsumo);
    if (simulacaoInsumos[idNum] !== undefined && !isNaN(simulacaoInsumos[idNum].novoCusto)) {
        return Number(simulacaoInsumos[idNum].novoCusto);
    }
    const insBanco = (listaInsumos || []).find(i => Number(i.id) === idNum);
    if (insBanco) return Number(insBanco.custo) || 0;
    return Number(fallbackCusto) || 0;
}

function calcularCustoFichaJsonPrec(insumosJson) {
    const lista = parseJsonSeguroPrec(insumosJson, []);
    if (!Array.isArray(lista) || lista.length === 0) return { custo: 0, qtdItens: 0 };
    let total = 0;
    lista.forEach(item => {
        const qtd = Number(item.qtd) || 0;
        const custoUnit = obterCustoInsumoPrec(item.id_insumo, item.custo_unitario);
        total += qtd * custoUnit;
    });
    return { custo: total, qtdItens: lista.length };
}

function calcularCustoComplementosGratisPrec(produto, grupoIgnorarId = null) {
    if (!precConfig.incluir_gratis) return { custo: 0, detalhes: 'Cálculo de complementos grátis desativado.' };

    const gruposIds = parseJsonSeguroPrec(produto.grupos_ids, []);
    const limitesCustom = parseJsonSeguroPrec(produto.limites_grupos, {});
    if (!Array.isArray(gruposIds) || gruposIds.length === 0) return { custo: 0, detalhes: 'Sem grupos vinculados.' };

    let custoTotalGratis = 0;
    const linhasDetalhe = [];

    gruposIds.forEach(gIdRaw => {
        const gId = Number(gIdRaw);
        if (grupoIgnorarId !== null && gId === Number(grupoIgnorarId)) return;
        const grupo = (listaGrupos || []).find(g => Number(g.id) === gId);
        if (!grupo || grupo.ativo === false) return;

        const tipoGrupo = grupo.tipo_grupo || 'complemento';
        if (tipoGrupo === 'sabor_incluso') {
            linhasDetalhe.push(`${grupo.nome}: ignorado (escolha de sabor já na ficha)`);
            return;
        }
        if (tipoGrupo === 'tamanho') return;

        const limiteEfetivo = Number(
            limitesCustom[gId] !== undefined ? limitesCustom[gId] :
            (limitesCustom[String(gId)] !== undefined ? limitesCustom[String(gId)] : grupo.limite)
        ) || 0;
        if (limiteEfetivo <= 0) return;

        const itensGrupo = parseJsonSeguroPrec(grupo.itens, []);
        if (!Array.isArray(itensGrupo)) return;

        // Filtra apenas adicionais ativos, gratuitos e que possuem ficha técnica
        const custosGratis = [];
        itensGrupo.forEach(it => {
            if (!it || it.ativo === false) return;
            if ((Number(it.preco) || 0) > 0) return;
            const f = calcularCustoFichaJsonPrec(it.insumos_json);
            if (f.qtdItens > 0 && f.custo > 0) {
                custosGratis.push(f.custo);
            }
        });

        if (custosGratis.length === 0) return;

        let custoMedioEscolhido = 0;
        if (precConfig.criterio_gratis === 'conservador') {
            custosGratis.sort((a, b) => b - a);
            const topN = custosGratis.slice(0, Math.min(limiteEfetivo, custosGratis.length));
            custoMedioEscolhido = topN.reduce((s, v) => s + v, 0) / topN.length;
        } else {
            custoMedioEscolhido = custosGratis.reduce((s, v) => s + v, 0) / custosGratis.length;
        }

        const custoGrupo = custoMedioEscolhido * limiteEfetivo;
        custoTotalGratis += custoGrupo;
        linhasDetalhe.push(`${grupo.nome}: ${fmtMoedaPrec(custoMedioEscolhido)} × ${limiteEfetivo} = ${fmtMoedaPrec(custoGrupo)}`);
    });

    return {
        custo: custoTotalGratis,
        detalhes: linhasDetalhe.length > 0 ? linhasDetalhe.join('\n') : 'Nenhum complemento grátis com ficha técnica neste produto.'
    };
}

function calcularRaioXProdutoPrec(produto, visitados = new Set()) {
    const idNum = Number(produto.id);
    if (visitados.has(idNum)) {
        return { custoBase: 0, custoGratis: 0, custoTotal: 0, temFicha: false, origemCusto: 'sem_ficha', detalhesGratis: '' };
    }
    visitados.add(idNum);

    const fichaPropria = calcularCustoFichaJsonPrec(produto.insumos_json);
    let custoBase = fichaPropria.custo;
    let temFicha = fichaPropria.qtdItens > 0;
    let origemCusto = temFicha ? 'ficha' : 'sem_ficha';

    // Se for Combo, soma o custo total de cada produto filho
    if (produto.is_combo === true) {
        const filhos = parseJsonSeguroPrec(produto.combo_itens, []);
        if (Array.isArray(filhos) && filhos.length > 0) {
            let custoFilhos = 0;
            let algumFilhoComCusto = false;
            filhos.forEach(f => {
                const prodFilho = (listaProdutos || []).find(p => Number(p.id) === Number(f.produto_id));
                if (prodFilho) {
                    const rxFilho = calcularRaioXProdutoPrec(prodFilho, new Set(visitados));
                    const qtdFilho = Number(f.quantidade) || 1;
                    custoFilhos += rxFilho.custoTotal * qtdFilho;
                    if (rxFilho.temFicha || rxFilho.custoTotal > 0) algumFilhoComCusto = true;
                }
            });
            custoBase += custoFilhos;
            if (algumFilhoComCusto) {
                temFicha = true;
                origemCusto = 'combo';
            }
        }
    }

    // Fallback: se não tem ficha nem combo, mas tem custo manual digitado
    if (!temFicha && (Number(produto.custo) || 0) > 0) {
        custoBase = Number(produto.custo);
        origemCusto = 'manual';
    }

    const gratisObj = calcularCustoComplementosGratisPrec(produto);
    const custoTotal = custoBase + gratisObj.custo;

    return {
        custoBase,
        custoGratis: gratisObj.custo,
        custoTotal,
        temFicha: temFicha || origemCusto === 'manual',
        origemCusto,
        detalhesGratis: gratisObj.detalhes
    };
}

// ==========================================
// 📏 DETECÇÃO INTELIGENTE DE PRODUTOS COM TAMANHOS (MODELO B)
// ==========================================
let mapaLinhasProdutosPrec = {};

function grupoEhVariacaoTamanhoPrec(produto, grupo, limiteEfetivo, prodTemFichaPropria) {
    if (!grupo || grupo.ativo === false) return false;
    const tipoGrupo = grupo.tipo_grupo || 'complemento';

    // Grupos marcados como escolha de sabor nunca são tratados como variação de tamanho
    if (tipoGrupo === 'sabor_incluso') return false;

    const itens = parseJsonSeguroPrec(grupo.itens, []);
    if (!Array.isArray(itens)) return false;
    const itensAtivos = itens.filter(it => it && it.ativo !== false);
    if (itensAtivos.length === 0) return false;

    // Grupo marcado explicitamente como Variação de Tamanho
    if (tipoGrupo === 'tamanho') return true;

    if (limiteEfetivo !== 1) return false;

    const algumTemFicha = itensAtivos.some(it => calcularCustoFichaJsonPrec(it.insumos_json).qtdItens > 0);
    const nomeGrupoNorm = normalizarTextoPrec(grupo.nome);
    const nomeIndicaTamanho = /\b(tamanho|tamanhos|copo|copos|pote|potes|ml|volume)\b/.test(nomeGrupoNorm);
    const itensIndicamTamanho = itensAtivos.some(it => /\b\d+\s*(ml|l|g|kg)\b/i.test(String(it.nome || '')));

    // Verifica se existem preços diferentes entre as opções (ex: 300ml R$ 0,00 e 500ml +R$ 10,00)
    const precosDistintos = new Set(itensAtivos.map(it => Number(it.preco) || 0));
    const temDiferencaDePreco = precosDistintos.size > 1;

    // Verifica se esse grupo é exclusivo deste produto (usado por apenas 1 produto)
    const qtdProdutosUsando = (listaProdutos || []).filter(p => {
        const gIds = parseJsonSeguroPrec(p.grupos_ids, []).map(Number);
        return gIds.includes(Number(grupo.id));
    }).length;
    const grupoExclusivo = qtdProdutosUsando === 1;

    // Caso 1: Produto pai sem ficha própria (nem combo) com grupo de limite 1 que guarda as receitas
    if (!prodTemFichaPropria && produto.is_combo !== true && algumTemFicha) {
        if (grupoExclusivo || nomeIndicaTamanho || itensIndicamTamanho || temDiferencaDePreco) {
            return true;
        }
    }

    // Caso 2: Mesmo se o produto pai tiver algum insumo fixo (ex: sacola/colher), o grupo é claramente de tamanhos
    if ((nomeIndicaTamanho || itensIndicamTamanho) && (grupoExclusivo || grupo.obrigatorio === true)) {
        return true;
    }

    return false;
}

function detectarGrupoVariacaoProdutoPrec(produto) {
    const gruposIds = parseJsonSeguroPrec(produto.grupos_ids, []);
    if (!Array.isArray(gruposIds) || gruposIds.length === 0) return null;

    const limitesCustom = parseJsonSeguroPrec(produto.limites_grupos, {});
    const fichaPai = calcularCustoFichaJsonPrec(produto.insumos_json);
    const prodTemFichaPropria = fichaPai.qtdItens > 0;

    for (let gIdRaw of gruposIds) {
        const gId = Number(gIdRaw);
        const grupo = (listaGrupos || []).find(g => Number(g.id) === gId);
        if (!grupo) continue;

        const limiteEfetivo = Number(
            limitesCustom[gId] !== undefined ? limitesCustom[gId] :
            (limitesCustom[String(gId)] !== undefined ? limitesCustom[String(gId)] : grupo.limite)
        ) || 0;

        if (grupoEhVariacaoTamanhoPrec(produto, grupo, limiteEfetivo, prodTemFichaPropria)) {
            return grupo;
        }
    }
    return null;
}

function obterIdsGruposVariacaoPrec() {
    const ids = new Set();
    (listaProdutos || []).forEach(p => {
        const g = detectarGrupoVariacaoProdutoPrec(p);
        if (g) ids.add(Number(g.id));
    });
    return ids;
}

function montarTodasLinhasProdutosPrec() {
    const linhas = [];
    mapaLinhasProdutosPrec = {};

    (listaProdutos || []).forEach(p => {
        const grupoVar = detectarGrupoVariacaoProdutoPrec(p);

        if (!grupoVar) {
            const rx = calcularRaioXProdutoPrec(p);
            const precoAtual = Number(p.preco) || 0;
            const lucroAtual = calcularLucroLiquidoPrec(precoAtual, rx.custoTotal);
            const sugerido = rx.temFicha ? calcularPrecoSugeridoPrec(rx.custoTotal) : 0;
            const emAlerta = rx.temFicha && (lucroAtual.margemPct < (Number(precConfig.lucro) || 20) - 3 || lucroAtual.lucroReais <= 0);
            const chave = `p:${p.id}`;
            const linha = {
                tipo: 'produto',
                chave,
                domId: `p-${p.id}`,
                produtoId: p.id,
                p,
                rx,
                nomeExibicao: p.nome,
                precoAtual,
                lucroAtual,
                sugerido,
                emAlerta
            };
            linhas.push(linha);
            mapaLinhasProdutosPrec[chave] = linha;
            return;
        }

        // Produto com variações de tamanho (Modelo B: preço base no produto + acréscimo no grupo)
        const itensGrupo = parseJsonSeguroPrec(grupoVar.itens, []);
        const precoBaseProd = Number(p.preco) || 0;
        const fichaPai = calcularCustoFichaJsonPrec(p.insumos_json);
        const gratisObj = calcularCustoComplementosGratisPrec(p, grupoVar.id);

        // Identifica qual opção é o tamanho base (a primeira opção ativa com preço R$ 0,00 quando o produto tem preço base)
        let indexBaseGrupo = -1;
        if (precoBaseProd > 0) {
            indexBaseGrupo = itensGrupo.findIndex(it => it && it.ativo !== false && (Number(it.preco) || 0) === 0);
        }

        itensGrupo.forEach((it, idx) => {
            if (!it || it.ativo === false) return;

            const fichaVar = calcularCustoFichaJsonPrec(it.insumos_json);
            const custoBase = fichaPai.custo + fichaVar.custo;
            const temFicha = fichaVar.qtdItens > 0 || fichaPai.qtdItens > 0;
            const custoTotal = custoBase + gratisObj.custo;

            const precoAcrescimo = Number(it.preco) || 0;
            const precoAtual = precoBaseProd + precoAcrescimo;
            const lucroAtual = calcularLucroLiquidoPrec(precoAtual, custoTotal);
            const sugerido = temFicha ? calcularPrecoSugeridoPrec(custoTotal) : 0;
            const emAlerta = temFicha && (lucroAtual.margemPct < (Number(precConfig.lucro) || 20) - 3 || lucroAtual.lucroReais <= 0);

            const rx = {
                custoBase,
                custoGratis: gratisObj.custo,
                custoTotal,
                temFicha,
                origemCusto: temFicha ? 'variacao' : 'sem_ficha',
                detalhesGratis: gratisObj.detalhes
            };

            const chave = `v:${p.id}:${grupoVar.id}:${idx}`;
            const linha = {
                tipo: 'variacao',
                chave,
                domId: `v-${p.id}-${grupoVar.id}-${idx}`,
                produtoId: p.id,
                grupoId: grupoVar.id,
                itemIndex: idx,
                itemVariacao: it,
                isItemBase: idx === indexBaseGrupo,
                precoBaseProd,
                precoAcrescimo,
                p,
                rx,
                nomeExibicao: `${p.nome} — ${it.nome}`,
                precoAtual,
                lucroAtual,
                sugerido,
                emAlerta
            };
            linhas.push(linha);
            mapaLinhasProdutosPrec[chave] = linha;
        });
    });

    return linhas;
}

// ==========================================
// 🔀 NAVEGAÇÃO ENTRE SUB-ABAS
// ==========================================
function alternarSubAbaPrec(subAba) {
    precSubAbaAtual = subAba;
    ['simulador', 'produtos', 'adicionais'].forEach(nome => {
        const btn = document.getElementById(`prec-btn-${nome}`);
        const div = document.getElementById(`prec-aba-${nome}`);
        if (btn) btn.classList.toggle('ativa', nome === subAba);
        if (div) div.style.display = nome === subAba ? 'block' : 'none';
    });
    renderizarSubAbaPrecAtual();
}

function renderizarSubAbaPrecAtual() {
    if (precSubAbaAtual === 'simulador') renderizarSimuladorInsumos();
    else if (precSubAbaAtual === 'produtos') renderizarTabelaProdutosPrec();
    else if (precSubAbaAtual === 'adicionais') renderizarTabelaAdicionaisPrec();
}

function preencherFiltrosPrecificacao() {
    const selCat = document.getElementById('prec-filtro-cat');
    if (selCat) {
        const valAtual = selCat.value;
        selCat.innerHTML = '<option value="">Todas as Categorias</option>';
        (listaCategorias || []).forEach(c => {
            selCat.innerHTML += `<option value="${escaparHtmlPrec(c.nome)}">${escaparHtmlPrec(c.nome)}</option>`;
        });
        selCat.value = valAtual;
    }

    const selGrp = document.getElementById('prec-filtro-adic-grupo');
    if (selGrp) {
        const valAtual = selGrp.value;
        selGrp.innerHTML = '<option value="">Todos os Grupos</option>';
        (listaGrupos || []).forEach(g => {
            selGrp.innerHTML += `<option value="${g.id}">${escaparHtmlPrec(g.nome)}</option>`;
        });
        selGrp.value = valAtual;
    }
}

// ==========================================
// 📈 SUB-ABA 1: SIMULADOR DE FORNECEDOR (DIA 7)
// ==========================================
function formatarCustoAmigavelInsumo(custoUnit, unidade) {
    const c = Number(custoUnit) || 0;
    if (unidade === 'g') {
        return `<strong>${fmtMoedaPrec(c * 1000)} / kg</strong><div style="font-size:0.74rem; color:#64748b;">R$ ${c.toFixed(4).replace('.', ',')} / g</div>`;
    }
    if (unidade === 'ml') {
        return `<strong>${fmtMoedaPrec(c * 1000)} / L</strong><div style="font-size:0.74rem; color:#64748b;">R$ ${c.toFixed(4).replace('.', ',')} / ml</div>`;
    }
    return `<strong>${fmtMoedaPrec(c)} / un</strong><div style="font-size:0.74rem; color:#64748b;">R$ ${c.toFixed(4).replace('.', ',')} / un</div>`;
}

function atualizarBannerSimulacao() {
    const banner = document.getElementById('prec-banner-simulacao');
    const txt = document.getElementById('prec-banner-simulacao-texto');
    const qtdAlt = Object.keys(simulacaoInsumos).length;
    if (!banner) return;

    if (qtdAlt > 0) {
        banner.style.display = 'flex';
        if (txt) {
            txt.innerText = `🧪 MODO SIMULAÇÃO ATIVO: ${qtdAlt} matéria(s)-prima(s) com preço simulado. Todas as margens em "Produtos" e "Adicionais" já refletem o aumento — nada foi alterado no banco ainda.`;
        }
    } else {
        banner.style.display = 'none';
    }
}

function obterInsumosVisiveisSimulador() {
    const termo = normalizarTextoPrec(document.getElementById('prec-filtro-insumo')?.value || '');
    const tipo = document.getElementById('prec-filtro-insumo-tipo')?.value || 'todos';

    return [...(listaInsumos || [])]
        .sort((a, b) => a.nome.localeCompare(b.nome))
        .filter(ins => {
            if (termo && !normalizarTextoPrec(ins.nome).includes(termo)) return false;
            if (tipo === 'alterados' && !simulacaoInsumos[ins.id]) return false;
            return true;
        });
}

function renderizarSimuladorInsumos() {
    const tbody = document.getElementById('prec-tbody-insumos');
    if (!tbody) return;

    const filtrados = obterInsumosVisiveisSimulador();
    if (filtrados.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; padding: 24px; color:#94a3b8;">Nenhuma matéria-prima encontrada.</td></tr>';
        return;
    }

    let html = '';
    filtrados.forEach(ins => {
        const custoAtual = Number(ins.custo) || 0;
        const sim = simulacaoInsumos[ins.id];
        const novoCusto = sim ? sim.novoCusto : custoAtual;
        const pctDiff = custoAtual > 0 ? ((novoCusto - custoAtual) / custoAtual) * 100 : 0;

        const bgLinha = sim ? 'background: #fff8e1;' : '';
        const valQtd = sim && sim.qtdPacote !== '' ? sim.qtdPacote : '';
        const valPacote = sim && sim.valorPacote !== '' ? sim.valorPacote : '';
        const valPct = sim && sim.pct !== '' ? sim.pct : '';

        let badgeVar = '<span class="badge-saude badge-cinza">0,0%</span>';
        if (sim) {
            if (pctDiff > 0.05) badgeVar = `<span class="badge-saude badge-vermelho">+${fmtPctPrec(pctDiff)}</span>`;
            else if (pctDiff < -0.05) badgeVar = `<span class="badge-saude badge-verde">${fmtPctPrec(pctDiff)}</span>`;
        }

        const placeholderQtd = ins.unidade === 'g' ? '1000g' : (ins.unidade === 'ml' ? '1000ml' : '1 un');

        html += `
            <tr id="prec-ins-row-${ins.id}" style="${bgLinha}">
                <td>
                    <strong style="color:#1e293b;">${escaparHtmlPrec(ins.nome)}</strong>
                    <div style="font-size:0.74rem; color:#64748b;">Unidade: ${ins.unidade} | Estoque atual: ${Number(ins.estoque || 0).toFixed(1)} ${ins.unidade}</div>
                </td>
                <td style="text-align:right; color:#475569;">${formatarCustoAmigavelInsumo(custoAtual, ins.unidade)}</td>
                <td style="text-align:center; white-space:nowrap;">
                    <input type="number" id="sim-qtd-${ins.id}" value="${valQtd}" placeholder="${placeholderQtd}" step="0.01" class="prec-input-mini" style="width:76px; text-align:center;" oninput="simularInsumoPorPacote(${ins.id})" title="Quantidade do pacote/caixa na unidade (${ins.unidade})">
                    <span style="color:#94a3b8; margin:0 3px;">por R$</span>
                    <input type="number" id="sim-val-${ins.id}" value="${valPacote}" placeholder="Novo R$" step="0.01" class="prec-input-mini" style="width:82px;" oninput="simularInsumoPorPacote(${ins.id})" title="Novo preço total pago pelo pacote/caixa">
                </td>
                <td style="text-align:center; white-space:nowrap;">
                    <input type="number" id="sim-pct-${ins.id}" value="${valPct}" placeholder="0%" step="0.5" class="prec-input-mini" style="width:72px; text-align:center;" oninput="simularInsumoPorPct(${ins.id})" title="Digite o percentual de aumento (ex: 15 para +15%)">
                    <span style="color:#64748b; font-size:0.8rem;">%</span>
                </td>
                <td id="sim-novo-${ins.id}" style="text-align:right; color:${sim ? '#e65100' : '#475569'};">${formatarCustoAmigavelInsumo(novoCusto, ins.unidade)}</td>
                <td id="sim-var-${ins.id}" style="text-align:center;">${badgeVar}</td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
}

function atualizarLinhaSimuladorInsumo(idInsumo) {
    const ins = (listaInsumos || []).find(i => Number(i.id) === Number(idInsumo));
    if (!ins) return;
    const custoAtual = Number(ins.custo) || 0;
    const sim = simulacaoInsumos[idInsumo];
    const novoCusto = sim ? sim.novoCusto : custoAtual;
    const pctDiff = custoAtual > 0 ? ((novoCusto - custoAtual) / custoAtual) * 100 : 0;

    const tr = document.getElementById(`prec-ins-row-${idInsumo}`);
    const tdNovo = document.getElementById(`sim-novo-${idInsumo}`);
    const tdVar = document.getElementById(`sim-var-${idInsumo}`);

    if (tr) tr.style.background = sim ? '#fff8e1' : '';
    if (tdNovo) {
        tdNovo.style.color = sim ? '#e65100' : '#475569';
        tdNovo.innerHTML = formatarCustoAmigavelInsumo(novoCusto, ins.unidade);
    }
    if (tdVar) {
        if (!sim) tdVar.innerHTML = '<span class="badge-saude badge-cinza">0,0%</span>';
        else if (pctDiff > 0.05) tdVar.innerHTML = `<span class="badge-saude badge-vermelho">+${fmtPctPrec(pctDiff)}</span>`;
        else if (pctDiff < -0.05) tdVar.innerHTML = `<span class="badge-saude badge-verde">${fmtPctPrec(pctDiff)}</span>`;
        else tdVar.innerHTML = '<span class="badge-saude badge-cinza">0,0%</span>';
    }
    atualizarBannerSimulacao();
}

function simularInsumoPorPacote(idInsumo) {
    const ins = (listaInsumos || []).find(i => Number(i.id) === Number(idInsumo));
    if (!ins) return;

    const qtdStr = document.getElementById(`sim-qtd-${idInsumo}`)?.value || '';
    const valStr = document.getElementById(`sim-val-${idInsumo}`)?.value || '';
    const inputPct = document.getElementById(`sim-pct-${idInsumo}`);

    const qtd = parseFloat(qtdStr.replace(',', '.'));
    const val = parseFloat(valStr.replace(',', '.'));

    if (!qtdStr && !valStr) {
        delete simulacaoInsumos[idInsumo];
        if (inputPct) inputPct.value = '';
        atualizarLinhaSimuladorInsumo(idInsumo);
        return;
    }

    if (!isNaN(qtd) && qtd > 0 && !isNaN(val) && val >= 0) {
        const novoCusto = val / qtd;
        const custoAtual = Number(ins.custo) || 0;
        const pctCalc = custoAtual > 0 ? Number((((novoCusto - custoAtual) / custoAtual) * 100).toFixed(1)) : 0;

        simulacaoInsumos[idInsumo] = { novoCusto, qtdPacote: qtd, valorPacote: val, pct: pctCalc };
        if (inputPct) inputPct.value = pctCalc;
        atualizarLinhaSimuladorInsumo(idInsumo);
    }
}

function simularInsumoPorPct(idInsumo) {
    const ins = (listaInsumos || []).find(i => Number(i.id) === Number(idInsumo));
    if (!ins) return;

    const pctStr = document.getElementById(`sim-pct-${idInsumo}`)?.value || '';
    const inputQtd = document.getElementById(`sim-qtd-${idInsumo}`);
    const inputVal = document.getElementById(`sim-val-${idInsumo}`);

    if (pctStr === '') {
        delete simulacaoInsumos[idInsumo];
        if (inputQtd) inputQtd.value = '';
        if (inputVal) inputVal.value = '';
        atualizarLinhaSimuladorInsumo(idInsumo);
        return;
    }

    const pct = parseFloat(pctStr.replace(',', '.'));
    if (isNaN(pct)) return;

    const custoAtual = Number(ins.custo) || 0;
    const novoCusto = Math.max(0, custoAtual * (1 + pct / 100));
    simulacaoInsumos[idInsumo] = { novoCusto, qtdPacote: '', valorPacote: '', pct };
    if (inputQtd) inputQtd.value = '';
    if (inputVal) inputVal.value = '';
    atualizarLinhaSimuladorInsumo(idInsumo);
}

function aplicarPercentualMassaInsumos() {
    const pctStr = document.getElementById('prec-pct-massa')?.value || '';
    const pct = parseFloat(pctStr.replace(',', '.'));
    if (isNaN(pct)) return alert("⚠️ Digite um percentual de reajuste (ex: 10 para +10%).");

    const visiveis = obterInsumosVisiveisSimulador();
    visiveis.forEach(ins => {
        const custoAtual = Number(ins.custo) || 0;
        const novoCusto = Math.max(0, custoAtual * (1 + pct / 100));
        simulacaoInsumos[ins.id] = { novoCusto, qtdPacote: '', valorPacote: '', pct };
    });

    atualizarBannerSimulacao();
    renderizarSimuladorInsumos();
}

function limparSimulacaoInsumos() {
    simulacaoInsumos = {};
    const inpMassa = document.getElementById('prec-pct-massa');
    if (inpMassa) inpMassa.value = '';
    atualizarBannerSimulacao();
    renderizarSubAbaPrecAtual();
}

async function efetivarSimulacaoInsumos() {
    const ids = Object.keys(simulacaoInsumos);
    if (ids.length === 0) {
        return alert("⚠️ Nenhum insumo foi alterado na simulação ainda.");
    }

    const ok = confirm(
        `✅ Confirmar atualização definitiva de ${ids.length} matéria(s)-prima(s)?\n\n` +
        `• Os custos no banco de dados serão atualizados.\n` +
        `• Todas as fichas técnicas de Produtos e Adicionais serão recalculadas automaticamente.\n` +
        `• As quantidades do seu estoque na geladeira NÃO serão alteradas.`
    );
    if (!ok) return;

    const payload = ids.map(id => ({
        id: Number(id),
        custo: Number(simulacaoInsumos[id].novoCusto)
    }));

    const btn = document.getElementById('btn-efetivar-insumos');
    const txtOrig = btn ? btn.innerText : '';
    if (btn) { btn.innerText = '⏳ Atualizando fichas...'; btn.disabled = true; }

    try {
        const res = await fetch(`${API_URL}/insumos/custos-lote`, {
            method: 'PUT',
            headers: obterHeadersAuthPrec(true),
            body: JSON.stringify({ itens: payload })
        });
        if (res.ok) {
            simulacaoInsumos = {};
            await carregarInsumos();
            await carregarTudo();
            atualizarBannerSimulacao();
            renderizarSubAbaPrecAtual();
            alert("🎉 Novos custos do fornecedor efetivados e todas as fichas técnicas foram recalculadas!");
        } else {
            alert("❌ Erro ao atualizar custos no servidor.");
        }
    } catch (e) {
        alert("🔌 Erro de conexão com o servidor.");
    } finally {
        if (btn) { btn.innerText = txtOrig; btn.disabled = false; }
    }
}

// ==========================================
// 🍨 SUB-ABA 2: PRECIFICAÇÃO DE PRODUTOS
// ==========================================
function filtrarSemFichaRapido() {
    const sel = document.getElementById('prec-filtro-status');
    if (sel) {
        sel.value = 'sem_ficha';
        renderizarTabelaProdutosPrec();
    }
}

function obterProdutosFiltradosPrec() {
    const termo = normalizarTextoPrec(document.getElementById('prec-filtro-prod')?.value || '');
    const cat = document.getElementById('prec-filtro-cat')?.value || '';
    const status = document.getElementById('prec-filtro-status')?.value || 'ativos';

    return montarTodasLinhasProdutosPrec().filter(item => {
        if (termo && !normalizarTextoPrec(item.nomeExibicao).includes(termo)) return false;
        if (cat && item.p.categoria !== cat) return false;
        if (status === 'ativos' && item.p.ativo === false) return false;
        if (status === 'alerta' && (!item.emAlerta || item.p.ativo === false)) return false;
        if (status === 'sem_ficha' && (item.rx.temFicha || item.p.ativo === false)) return false;
        return true;
    });
}

function renderizarTabelaProdutosPrec() {
    const tbody = document.getElementById('prec-tbody-produtos');
    if (!tbody) return;

    const itens = obterProdutosFiltradosPrec();

    // Atualiza KPIs com base na lista filtrada
    let somaMargens = 0, qtdComFicha = 0, qtdAlerta = 0, qtdSemFicha = 0;
    itens.forEach(it => {
        if (it.rx.temFicha && it.precoAtual > 0) {
            somaMargens += it.lucroAtual.margemPct;
            qtdComFicha++;
            if (it.emAlerta) qtdAlerta++;
        } else if (!it.rx.temFicha) {
            qtdSemFicha++;
        }
    });

    const elTotal = document.getElementById('prec-kpi-total');
    const elMargem = document.getElementById('prec-kpi-margem');
    const elAlerta = document.getElementById('prec-kpi-alerta');
    const elSemFicha = document.getElementById('prec-kpi-semficha');

    if (elTotal) elTotal.innerText = itens.length;
    if (elMargem) elMargem.innerText = qtdComFicha > 0 ? fmtPctPrec(somaMargens / qtdComFicha) : '—';
    if (elAlerta) elAlerta.innerText = qtdAlerta;
    if (elSemFicha) elSemFicha.innerText = qtdSemFicha;

    if (itens.length === 0) {
        tbody.innerHTML = '<tr><td colspan="11" style="text-align:center; padding: 24px; color:#94a3b8;">Nenhum produto encontrado neste filtro.</td></tr>';
        atualizarContadorBotaoProdPrec();
        return;
    }

    let html = '';
    itens.forEach(linha => {
        const { chave, domId, tipo, p, rx, precoAtual, lucroAtual, sugerido } = linha;

        if (!estadoPrecProdutos[chave]) {
            estadoPrecProdutos[chave] = {
                marcado: false,
                novoPreco: sugerido > 0 ? sugerido : precoAtual,
                editadoManual: false
            };
        } else if (!estadoPrecProdutos[chave].editadoManual) {
            estadoPrecProdutos[chave].novoPreco = sugerido > 0 ? sugerido : precoAtual;
        }

        const est = estadoPrecProdutos[chave];
        const novoLucro = calcularLucroLiquidoPrec(est.novoPreco, rx.custoTotal);
        const precoIfood = calcularPrecoIfoodPrec(est.novoPreco);
        const cmvPctAtual = precoAtual > 0 ? (rx.custoTotal / precoAtual) * 100 : 0;

        let badgeOrigem = '';
        if (tipo === 'variacao') {
            if (!rx.temFicha) {
                badgeOrigem = `<button type="button" onclick="abrirModalAdicional(${linha.grupoId}, ${linha.itemIndex})" style="background:#fff3e0; color:#e65100; border:1px solid #ffb74d; border-radius:10px; font-size:0.7rem; padding:1px 7px; cursor:pointer; font-weight:700; margin-left:4px;" title="Clique para cadastrar a receita deste tamanho">⚠️ Sem Ficha</button>`;
            } else {
                const rotuloVar = linha.isItemBase ? '📏 Tamanho Base' : '📏 Tamanho';
                badgeOrigem = `<button type="button" onclick="abrirModalAdicional(${linha.grupoId}, ${linha.itemIndex})" style="background:#ede7f6; color:#5e35b1; border:1px solid #d1c4e9; border-radius:10px; font-size:0.7rem; padding:1px 7px; cursor:pointer; font-weight:700; margin-left:4px;" title="Clique para ver ou editar a receita deste tamanho">${rotuloVar}</button>`;
            }
        } else if (rx.origemCusto === 'sem_ficha') {
            badgeOrigem = `<button type="button" onclick="abrirModalProduto(${p.id})" style="background:#fff3e0; color:#e65100; border:1px solid #ffb74d; border-radius:10px; font-size:0.7rem; padding:1px 7px; cursor:pointer; font-weight:700; margin-left:4px;" title="Clique para cadastrar a ficha técnica">⚠️ Sem Ficha</button>`;
        } else if (rx.origemCusto === 'combo') {
            badgeOrigem = `<span style="background:#e3f2fd; color:#1565c0; border-radius:10px; font-size:0.7rem; padding:2px 7px; font-weight:700; margin-left:4px;">🍔 Combo</span>`;
        } else if (rx.origemCusto === 'manual') {
            badgeOrigem = `<span style="background:#f3e5f5; color:#6a1b9a; border-radius:10px; font-size:0.7rem; padding:2px 7px; font-weight:700; margin-left:4px;">📝 Custo Manual</span>`;
        }

        let detalhePrecoAtual = '';
        if (tipo === 'variacao') {
            detalhePrecoAtual = linha.precoAcrescimo > 0
                ? `<div style="font-size:0.71rem; color:#64748b;">Base ${fmtMoedaPrec(linha.precoBaseProd)} + ${fmtMoedaPrec(linha.precoAcrescimo)}</div>`
                : `<div style="font-size:0.71rem; color:#64748b;">Preço base</div>`;
        }

        html += `
            <tr style="${est.marcado ? 'background:#e0f7fa44;' : ''}">
                <td style="text-align:center;">
                    <input type="checkbox" ${est.marcado ? 'checked' : ''} onchange="toggleSelecaoProdPrec('${chave}', this.checked)" style="width:17px; height:17px; accent-color:#00bcd4; cursor:pointer;">
                </td>
                <td>
                    <div style="font-weight:600; color:#1e293b;">${escaparHtmlPrec(p.emoji || '')} ${escaparHtmlPrec(linha.nomeExibicao)} ${badgeOrigem}</div>
                    <div style="font-size:0.74rem; color:#64748b;">${escaparHtmlPrec(p.categoria || 'Outros')}${p.ativo === false ? ' • 🔴 Inativo' : ''}</div>
                </td>
                <td style="text-align:right; color:#334155;">${fmtMoedaPrec(rx.custoBase)}</td>
                <td style="text-align:right; color:#6a1b9a; cursor:help;" title="${escaparHtmlPrec(rx.detalhesGratis)}">${rx.custoGratis > 0 ? fmtMoedaPrec(rx.custoGratis) + ' ℹ️' : '—'}</td>
                <td style="text-align:right;">
                    <strong>${fmtMoedaPrec(rx.custoTotal)}</strong>
                    <div style="font-size:0.73rem; color:${cmvPctAtual > 42 ? '#c62828' : '#64748b'};">${rx.temFicha && precoAtual > 0 ? fmtPctPrec(cmvPctAtual) : '—'}</div>
                </td>
                <td style="text-align:right; font-weight:600; color:#334155;">
                    ${fmtMoedaPrec(precoAtual)}
                    ${detalhePrecoAtual}
                </td>
                <td style="text-align:center;">${gerarBadgeMargemPrec(lucroAtual, rx.temFicha)}</td>
                <td style="text-align:right; font-weight:700; color:#7b1fa2;">${sugerido > 0 ? fmtMoedaPrec(sugerido) : '—'}</td>
                <td style="text-align:center;">
                    <input type="number" step="0.01" value="${Number(est.novoPreco).toFixed(2)}" oninput="editarNovoPrecoProdPrec('${chave}', this.value)" class="prec-input-mini" style="border-color:#00bcd4;">
                </td>
                <td id="prec-prod-margem-nova-${domId}" style="text-align:center;">${gerarBadgeMargemPrec(novoLucro, rx.temFicha)}</td>
                <td id="prec-prod-ifood-${domId}" style="text-align:right; font-weight:700; color:#c62828;">${precoIfood > 0 ? fmtMoedaPrec(precoIfood) : '—'}</td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    atualizarContadorBotaoProdPrec();
}

function toggleSelecaoProdPrec(chave, marcado) {
    if (!estadoPrecProdutos[chave]) return;
    estadoPrecProdutos[chave].marcado = marcado;
    atualizarContadorBotaoProdPrec();
}

function editarNovoPrecoProdPrec(chave, valorStr) {
    const novoVal = parseFloat(String(valorStr).replace(',', '.'));
    if (isNaN(novoVal) || novoVal < 0) return;

    if (!estadoPrecProdutos[chave]) {
        estadoPrecProdutos[chave] = { marcado: true, novoPreco: novoVal, editadoManual: true };
    } else {
        estadoPrecProdutos[chave].novoPreco = novoVal;
        estadoPrecProdutos[chave].editadoManual = true;
        estadoPrecProdutos[chave].marcado = true;
    }

    const linha = mapaLinhasProdutosPrec[chave];
    if (!linha) return;
    const novoLucro = calcularLucroLiquidoPrec(novoVal, linha.rx.custoTotal);
    const novoIfood = calcularPrecoIfoodPrec(novoVal);

    const tdMargem = document.getElementById(`prec-prod-margem-nova-${linha.domId}`);
    const tdIfood = document.getElementById(`prec-prod-ifood-${linha.domId}`);
    if (tdMargem) tdMargem.innerHTML = gerarBadgeMargemPrec(novoLucro, linha.rx.temFicha);
    if (tdIfood) tdIfood.innerText = novoIfood > 0 ? fmtMoedaPrec(novoIfood) : '—';
    atualizarContadorBotaoProdPrec();
}

function marcarProdutosParaReajuste() {
    const itens = obterProdutosFiltradosPrec();
    itens.forEach(({ chave, rx, precoAtual, sugerido }) => {
        if (rx.temFicha && sugerido > precoAtual + 0.05) {
            if (!estadoPrecProdutos[chave]) {
                estadoPrecProdutos[chave] = { marcado: true, novoPreco: sugerido, editadoManual: false };
            } else {
                estadoPrecProdutos[chave].marcado = true;
            }
        }
    });
    renderizarTabelaProdutosPrec();
}

function limparSelecaoProdutosPrec() {
    Object.keys(estadoPrecProdutos).forEach(k => { estadoPrecProdutos[k].marcado = false; });
    renderizarTabelaProdutosPrec();
}

function resetarPrecosSugeridosProdutos() {
    Object.keys(estadoPrecProdutos).forEach(k => { estadoPrecProdutos[k].editadoManual = false; });
    renderizarTabelaProdutosPrec();
}

function atualizarContadorBotaoProdPrec() {
    const btn = document.getElementById('btn-aplicar-precos-prod');
    if (!btn) return;
    const qtd = Object.entries(estadoPrecProdutos).filter(([k, x]) => x.marcado && mapaLinhasProdutosPrec[k]).length;
    btn.innerText = `🚀 Aplicar Novos Preços nos Selecionados (${qtd})`;
}

async function aplicarPrecosProdutosLote() {
    // Recalcula o mapa completo para garantir que todos os tamanhos irmãos sejam considerados mesmo se houver filtro ativo
    const todasLinhas = montarTodasLinhasProdutosPrec();
    const chavesMarcadas = Object.entries(estadoPrecProdutos)
        .filter(([k, est]) => est.marcado && mapaLinhasProdutosPrec[k] && !isNaN(est.novoPreco) && est.novoPreco >= 0)
        .map(([k]) => k);

    if (chavesMarcadas.length === 0) {
        return alert("⚠️ Marque pelo menos um item na tabela antes de aplicar os novos preços.");
    }

    const updatesProdutos = [];
    const updatesGrupos = [];
    const produtosVariacaoProcessados = new Set();

    for (let chave of chavesMarcadas) {
        const linha = mapaLinhasProdutosPrec[chave];
        const est = estadoPrecProdutos[chave];

        if (linha.tipo === 'produto') {
            updatesProdutos.push({ id: linha.produtoId, preco: Number(est.novoPreco) });
            continue;
        }

        // Produto com tamanhos (Modelo B: preço base + acréscimo no grupo)
        if (produtosVariacaoProcessados.has(linha.produtoId)) continue;
        produtosVariacaoProcessados.add(linha.produtoId);

        const variacoesDoProduto = todasLinhas.filter(l => l.tipo === 'variacao' && l.produtoId === linha.produtoId);
        const baseAntiga = Number(linha.p.preco) || 0;
        const linhaBase = variacoesDoProduto.find(v => v.isItemBase);

        let novaBase = baseAntiga;
        if (linhaBase && estadoPrecProdutos[linhaBase.chave]?.marcado) {
            novaBase = Number(estadoPrecProdutos[linhaBase.chave].novoPreco);
            updatesProdutos.push({ id: linha.produtoId, preco: novaBase });
        }

        // Valida e calcula a nova diferença de cada tamanho do produto
        for (let v of variacoesDoProduto) {
            const estV = estadoPrecProdutos[v.chave];
            const marcada = Boolean(estV && estV.marcado);
            const precoFinalDesejado = marcada ? Number(estV.novoPreco) : v.precoAtual;

            if (precoFinalDesejado < novaBase - 0.001) {
                return alert(
                    `⚠️ Atenção em "${v.nomeExibicao}":\n\n` +
                    `O preço final (${fmtMoedaPrec(precoFinalDesejado)}) ficou menor que o novo preço base do produto (${fmtMoedaPrec(novaBase)}).\n` +
                    `Ajuste o valor antes de aplicar.`
                );
            }

            const novoAcrescimo = Number(Math.max(0, precoFinalDesejado - novaBase).toFixed(2));
            const atualDel = Number(v.itemVariacao.preco) || 0;
            const atualPdv = v.itemVariacao.preco_pdv !== undefined ? Number(v.itemVariacao.preco_pdv) : atualDel;

            if (marcada || Math.abs(novoAcrescimo - atualDel) > 0.001 || Math.abs(novoAcrescimo - atualPdv) > 0.001) {
                updatesGrupos.push({
                    grupo_id: v.grupoId,
                    index: v.itemIndex,
                    preco: novoAcrescimo,
                    preco_pdv: novoAcrescimo
                });
            }
        }
    }

    const ok = confirm(
        `🚀 Aplicar novos preços em ${chavesMarcadas.length} item(ns) selecionado(s)?\n\n` +
        `• Produtos principais a atualizar: ${updatesProdutos.length}\n` +
        `• Variações de tamanho (diferenças) a atualizar: ${updatesGrupos.length}\n\n` +
        `Os novos valores entrarão no ar imediatamente no PDV, nas Mesas e no Cardápio Digital.`
    );
    if (!ok) return;

    const btn = document.getElementById('btn-aplicar-precos-prod');
    if (btn) { btn.innerText = '⏳ Aplicando...'; btn.disabled = true; }

    try {
        const promessas = [];
        if (updatesProdutos.length > 0) {
            promessas.push(fetch(`${API_URL}/produtos/precos-lote`, {
                method: 'PUT',
                headers: obterHeadersAuthPrec(true),
                body: JSON.stringify({ itens: updatesProdutos })
            }));
        }
        if (updatesGrupos.length > 0) {
            promessas.push(fetch(`${API_URL}/grupos/precos-lote`, {
                method: 'PUT',
                headers: obterHeadersAuthPrec(true),
                body: JSON.stringify({ itens: updatesGrupos })
            }));
        }

        const respostas = await Promise.all(promessas);
        if (respostas.every(r => r.ok)) {
            limparSelecaoProdutosPrec();
            await carregarTudo();
            renderizarTabelaProdutosPrec();
            alert(`✅ ${chavesMarcadas.length} item(ns) atualizados com sucesso no Cardápio e PDV!`);
        } else {
            alert("❌ Ocorreu um erro ao salvar parte dos preços no servidor.");
        }
    } catch (e) {
        alert("🔌 Erro de conexão com o servidor.");
    } finally {
        if (btn) btn.disabled = false;
        atualizarContadorBotaoProdPrec();
    }
}

// ==========================================
// 🍓 SUB-ABA 3: PRECIFICAÇÃO DE ADICIONAIS PAGOS
// ==========================================
function obterAdicionaisFiltradosPrec() {
    const termo = normalizarTextoPrec(document.getElementById('prec-filtro-adic')?.value || '');
    const grupoIdFiltro = document.getElementById('prec-filtro-adic-grupo')?.value || '';
    const tipo = document.getElementById('prec-filtro-adic-tipo')?.value || 'pagos';

    const gruposDeTamanho = obterIdsGruposVariacaoPrec();
    const lista = [];
    (listaGrupos || []).forEach(g => {
        const tipoGrupo = g.tipo_grupo || 'complemento';
        if (tipoGrupo === 'tamanho' || gruposDeTamanho.has(Number(g.id))) return;
        if (grupoIdFiltro && String(g.id) !== String(grupoIdFiltro)) return;
        const itens = parseJsonSeguroPrec(g.itens, []);
        if (!Array.isArray(itens)) return;

        const ehSaborIncluso = tipoGrupo === 'sabor_incluso';

        itens.forEach((item, index) => {
            if (!item) return;
            const precoDel = Number(item.preco) || 0;
            const precoPdv = item.preco_pdv !== undefined ? Number(item.preco_pdv) : precoDel;
            const ficha = calcularCustoFichaJsonPrec(item.insumos_json);
            const temFicha = ficha.qtdItens > 0;
            const chave = `${g.id}:${index}`;

            if (termo && !normalizarTextoPrec(item.nome).includes(termo) && !normalizarTextoPrec(g.nome).includes(termo)) return;
            if (tipo === 'pagos' && precoDel <= 0 && precoPdv <= 0) return;
            if (tipo === 'sem_ficha' && (temFicha || (ehSaborIncluso && precoDel <= 0 && precoPdv <= 0))) return;

            const lucroAtual = calcularLucroLiquidoPrec(precoDel, ficha.custo);
            const sugerido = temFicha ? calcularPrecoSugeridoPrec(ficha.custo) : 0;

            lista.push({
                chave, grupoId: g.id, grupoNome: g.nome, tipoGrupo, index, item,
                precoDel, precoPdv, custo: ficha.custo, temFicha, lucroAtual, sugerido
            });
        });
    });

    return lista;
}

function renderizarTabelaAdicionaisPrec() {
    const tbody = document.getElementById('prec-tbody-adicionais');
    if (!tbody) return;

    const itens = obterAdicionaisFiltradosPrec();
    if (itens.length === 0) {
        tbody.innerHTML = '<tr><td colspan="11" style="text-align:center; padding: 24px; color:#94a3b8;">Nenhum adicional encontrado neste filtro.</td></tr>';
        atualizarContadorBotaoAdicPrec();
        return;
    }

    let html = '';
    itens.forEach(it => {
        if (!estadoPrecAdicionais[it.chave]) {
            const baseSug = it.sugerido > 0 ? it.sugerido : it.precoDel;
            estadoPrecAdicionais[it.chave] = {
                marcado: false,
                novoPreco: baseSug,
                novoPrecoPdv: it.sugerido > 0 ? it.sugerido : it.precoPdv,
                editadoManual: false
            };
        } else if (!estadoPrecAdicionais[it.chave].editadoManual) {
            estadoPrecAdicionais[it.chave].novoPreco = it.sugerido > 0 ? it.sugerido : it.precoDel;
            estadoPrecAdicionais[it.chave].novoPrecoPdv = it.sugerido > 0 ? it.sugerido : it.precoPdv;
        }

        const est = estadoPrecAdicionais[it.chave];
        const novoLucro = calcularLucroLiquidoPrec(est.novoPreco, it.custo);
        const precoIfood = calcularPrecoIfoodPrec(est.novoPreco);

        const badgeSemFicha = !it.temFicha
            ? `<button type="button" onclick="abrirModalAdicional(${it.grupoId}, ${it.index})" style="background:#fff3e0; color:#e65100; border:1px solid #ffb74d; border-radius:10px; font-size:0.7rem; padding:1px 7px; cursor:pointer; font-weight:700; margin-left:4px;">⚠️ Sem Ficha</button>`
            : `<button type="button" onclick="abrirModalAdicional(${it.grupoId}, ${it.index})" style="background:none; border:none; cursor:pointer; font-size:0.8rem;" title="Editar ficha deste adicional">✏️</button>`;

        const badgeSabor = it.tipoGrupo === 'sabor_incluso'
            ? (it.precoDel > 0 || it.precoPdv > 0
                ? `<span style="background:#e8f5e9; color:#2e7d32; border-radius:10px; font-size:0.68rem; padding:1px 6px; font-weight:700; margin-left:4px;">🍨 Sabor Pago</span>`
                : `<span style="background:#f1f5f9; color:#64748b; border-radius:10px; font-size:0.68rem; padding:1px 6px; font-weight:600; margin-left:4px;">🍨 Sabor Incluso</span>`)
            : '';

        html += `
            <tr style="${est.marcado ? 'background:#f3e5f555;' : ''}">
                <td style="text-align:center;">
                    <input type="checkbox" ${est.marcado ? 'checked' : ''} onchange="toggleSelecaoAdicPrec('${it.chave}', this.checked)" style="width:17px; height:17px; accent-color:#9C27B0; cursor:pointer;">
                </td>
                <td>
                    <div style="font-weight:600; color:#1e293b;">${escaparHtmlPrec(it.item.nome)} ${badgeSabor} ${badgeSemFicha}</div>
                    <div style="font-size:0.74rem; color:#64748b;">Grupo: ${escaparHtmlPrec(it.grupoNome)}${it.item.ativo === false ? ' • 🔴 Pausado' : ''}</div>
                </td>
                <td style="text-align:right; font-weight:600;">${fmtMoedaPrec(it.custo)}</td>
                <td style="text-align:right;">${it.precoDel > 0 ? fmtMoedaPrec(it.precoDel) : 'Grátis'}</td>
                <td style="text-align:right; color:#00838f;">${it.precoPdv > 0 ? fmtMoedaPrec(it.precoPdv) : 'Grátis'}</td>
                <td style="text-align:center;">${gerarBadgeMargemPrec(it.lucroAtual, it.temFicha)}</td>
                <td style="text-align:right; font-weight:700; color:#7b1fa2;">${it.sugerido > 0 ? fmtMoedaPrec(it.sugerido) : '—'}</td>
                <td style="text-align:center;">
                    <input type="number" step="0.01" value="${Number(est.novoPreco).toFixed(2)}" oninput="editarNovoPrecoAdicPrec('${it.chave}', 'del', this.value)" class="prec-input-mini" style="width:76px; border-color:#9C27B0;">
                </td>
                <td style="text-align:center;">
                    <input type="number" step="0.01" value="${Number(est.novoPrecoPdv).toFixed(2)}" oninput="editarNovoPrecoAdicPrec('${it.chave}', 'pdv', this.value)" class="prec-input-mini" style="width:76px; border-color:#00bcd4;">
                </td>
                <td id="prec-adic-margem-${it.grupoId}-${it.index}" style="text-align:center;">${gerarBadgeMargemPrec(novoLucro, it.temFicha)}</td>
                <td id="prec-adic-ifood-${it.grupoId}-${it.index}" style="text-align:right; font-weight:700; color:#c62828;">${precoIfood > 0 ? fmtMoedaPrec(precoIfood) : '—'}</td>
            </tr>
        `;
    });

    tbody.innerHTML = html;
    atualizarContadorBotaoAdicPrec();
}

function toggleSelecaoAdicPrec(chave, marcado) {
    if (!estadoPrecAdicionais[chave]) return;
    estadoPrecAdicionais[chave].marcado = marcado;
    atualizarContadorBotaoAdicPrec();
}

function editarNovoPrecoAdicPrec(chave, campo, valorStr) {
    const val = parseFloat(String(valorStr).replace(',', '.'));
    if (isNaN(val) || val < 0) return;
    if (!estadoPrecAdicionais[chave]) return;

    if (campo === 'del') estadoPrecAdicionais[chave].novoPreco = val;
    else estadoPrecAdicionais[chave].novoPrecoPdv = val;

    estadoPrecAdicionais[chave].editadoManual = true;
    estadoPrecAdicionais[chave].marcado = true;

    const [gIdStr, idxStr] = chave.split(':');
    const grupo = (listaGrupos || []).find(g => Number(g.id) === Number(gIdStr));
    const itens = grupo ? parseJsonSeguroPrec(grupo.itens, []) : [];
    const item = itens[Number(idxStr)];
    if (!item) return;

    const ficha = calcularCustoFichaJsonPrec(item.insumos_json);
    const novoDel = estadoPrecAdicionais[chave].novoPreco;
    const novoLucro = calcularLucroLiquidoPrec(novoDel, ficha.custo);
    const novoIfood = calcularPrecoIfoodPrec(novoDel);

    const tdMargem = document.getElementById(`prec-adic-margem-${gIdStr}-${idxStr}`);
    const tdIfood = document.getElementById(`prec-adic-ifood-${gIdStr}-${idxStr}`);
    if (tdMargem) tdMargem.innerHTML = gerarBadgeMargemPrec(novoLucro, ficha.qtdItens > 0);
    if (tdIfood) tdIfood.innerText = novoIfood > 0 ? fmtMoedaPrec(novoIfood) : '—';
    atualizarContadorBotaoAdicPrec();
}

function marcarAdicionaisParaReajuste() {
    const itens = obterAdicionaisFiltradosPrec();
    itens.forEach(it => {
        if (it.temFicha && it.sugerido > it.precoDel + 0.05) {
            if (estadoPrecAdicionais[it.chave]) estadoPrecAdicionais[it.chave].marcado = true;
        }
    });
    renderizarTabelaAdicionaisPrec();
}

function limparSelecaoAdicionaisPrec() {
    Object.keys(estadoPrecAdicionais).forEach(k => { estadoPrecAdicionais[k].marcado = false; });
    renderizarTabelaAdicionaisPrec();
}

function atualizarContadorBotaoAdicPrec() {
    const btn = document.getElementById('btn-aplicar-precos-adic');
    if (!btn) return;
    const qtd = Object.values(estadoPrecAdicionais).filter(x => x.marcado).length;
    btn.innerText = `🚀 Aplicar Preços nos Adicionais Selecionados (${qtd})`;
}

async function aplicarPrecosAdicionaisLote() {
    const selecionados = Object.entries(estadoPrecAdicionais)
        .filter(([_, est]) => est.marcado)
        .map(([chave, est]) => {
            const [gId, idx] = chave.split(':');
            return {
                grupo_id: Number(gId),
                index: Number(idx),
                preco: Number(est.novoPreco) || 0,
                preco_pdv: Number(est.novoPrecoPdv) || 0
            };
        });

    if (selecionados.length === 0) {
        return alert("⚠️ Marque pelo menos um adicional na tabela antes de aplicar.");
    }

    const ok = confirm(
        `🚀 Atualizar o preço (Delivery e PDV) de ${selecionados.length} adicional(is)?\n\n` +
        `A alteração será aplicada imediatamente no Cardápio Digital e no PDV.`
    );
    if (!ok) return;

    const btn = document.getElementById('btn-aplicar-precos-adic');
    if (btn) { btn.innerText = '⏳ Aplicando...'; btn.disabled = true; }

    try {
        const res = await fetch(`${API_URL}/grupos/precos-lote`, {
            method: 'PUT',
            headers: obterHeadersAuthPrec(true),
            body: JSON.stringify({ itens: selecionados })
        });
        if (res.ok) {
            limparSelecaoAdicionaisPrec();
            await carregarTudo();
            renderizarTabelaAdicionaisPrec();
            alert(`✅ ${selecionados.length} adicional(is) atualizados com sucesso!`);
        } else {
            alert("❌ Erro ao atualizar adicionais no servidor.");
        }
    } catch (e) {
        alert("🔌 Erro de conexão com o servidor.");
    } finally {
        if (btn) btn.disabled = false;
        atualizarContadorBotaoAdicPrec();
    }
}