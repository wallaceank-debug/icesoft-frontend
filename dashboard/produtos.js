const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';
let chartAdicionais;
let dadosTabelaGlobal = []; // Guarda os dados da Curva ABC para ordenar na hora
let ordenacaoAtual = { coluna: 'faturamento', direcao: 'desc' }; // Estado da ordenação
let estatisticasAdicionaisGlobal = []; // Ranking geral completo
let rankingAdicionaisPorGrupoGlobal = []; // NOVO: Ranking agrupado por Grupo de Adicionais
let rankingAdicionaisPorCategoriaGlobal = []; // NOVO: Ranking agrupado por Categoria do Cardápio
let modoModalAdicionais = 'grupos'; // 'grupos' | 'categorias' | 'geral'

window.onload = () => { carregarRaioX(); };

async function carregarRaioX() {
    let inicioInput = document.getElementById('filtro-inicio').value;
    let fimInput = document.getElementById('filtro-fim').value;

    if (!inicioInput || !fimInput) {
        const hoje = new Date();
        const trintaDias = new Date();
        trintaDias.setDate(hoje.getDate() - 30);
        
        inicioInput = trintaDias.toISOString().split('T')[0];
        fimInput = hoje.toISOString().split('T')[0];
        
        document.getElementById('filtro-inicio').value = inicioInput;
        document.getElementById('filtro-fim').value = fimInput;
    }

    try {
        const cracha = localStorage.getItem('icesoft_token'); // 🛡️ Pega o crachá salvo no navegador

        const [resVendas, resVisitas, resGrupos, resProdutos, resCategorias] = await Promise.all([
            fetch(`${API_URL}/vendas?inicio=${inicioInput}&fim=${fimInput}`, {
                headers: { 'Authorization': `Bearer ${cracha}` } // 🛡️ Mostra o crachá para o servidor
            }),
            fetch(`${API_URL}/relatorios/raiox-produtos?inicio=${inicioInput}&fim=${fimInput}`),
            fetch(`${API_URL}/grupos`).catch(() => null),
            fetch(`${API_URL}/produtos`).catch(() => null),
            fetch(`${API_URL}/categorias`).catch(() => null)
        ]);

        // Se o crachá estiver vencido ou errado, ele avisa
        if (resVendas.status === 401 || resVendas.status === 403) {
            console.error("Acesso negado ao buscar vendas.");
            alert("Sua sessão expirou. Por favor, faça login novamente.");
            return;
        }

        // 🛡️ CORREÇÃO DE DADOS: Pega APENAS as vendas do Cardápio Digital (Delivery e Retirada no App)
        const vendas = (await resVendas.json()).filter(v => 
            v.status !== 'Cancelada' && 
            v.status !== 'Cancelado' &&
            (String(v.origem) === 'Delivery' || String(v.origem) === 'Balcão (App)')
        );
        const visitasDB = (await resVisitas.json()).visitas || [];
        const gruposDB = (resGrupos && resGrupos.ok) ? await resGrupos.json() : [];
        const produtosDB = (resProdutos && resProdutos.ok) ? await resProdutos.json() : [];
        const categoriasDB = (resCategorias && resCategorias.ok) ? await resCategorias.json() : [];

        processarRaioX(vendas, visitasDB, gruposDB, produtosDB, categoriasDB);
    } catch (erro) {
        console.error("Erro ao carregar Raio-X:", erro);
        alert("Falha ao puxar os dados. Verifique a conexão.");
    }
}

// Auxiliar: padroniza textos (sem emojis/acentos/maiúsculas) para cruzar vendas com o cadastro sem falhar
function normalizarChaveTexto(txt) {
    return String(txt || '')
        .replace(/([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g, '')
        .replace(/\s*[\(\[]?\+?R\$\s*[\d.,]+[\)\]]?/gi, '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// Auxiliar: interpreta adicionais no formato "2x Nutella" ou "Nutella (+R$ 4,00)"
function extrairQtdENomeAdicional(textoBruto) {
    let limpo = String(textoBruto || '')
        .replace(/\s*[\(\[]?\+?R\$\s*[\d.,]+[\)\]]?/gi, '')
        .trim();
    let mult = 1;
    const matchInicio = limpo.match(/^(\d+)\s*x\s+(.+)$/i);
    if (matchInicio) {
        mult = parseInt(matchInicio[1], 10) || 1;
        limpo = matchInicio[2].trim();
    }
    return { nome: limpo, mult };
}

function processarRaioX(vendas, visitasDB, gruposDB = [], produtosDB = [], categoriasDB = []) {
    let produtosStats = {};
    let adicionaisStats = {};
    let faturamentoTotal = 0;

    // ==========================================
    // 0. MAPA DOS GRUPOS DE ADICIONAIS E PRODUTOS
    // ==========================================
    const mapaGruposPorId = {};
    const mapaChaveParaGrupos = {}; // chave normalizada -> lista de IDs de grupos que têm esse adicional

    (gruposDB || []).forEach(g => {
        let itensGrupo = [];
        try {
            itensGrupo = typeof g.itens === 'string' ? JSON.parse(g.itens || '[]') : (g.itens || []);
        } catch (e) { itensGrupo = []; }

        const itensMap = {};
        if (Array.isArray(itensGrupo)) {
            itensGrupo.forEach(it => {
                const nomeItem = typeof it === 'string' ? it.trim() : String(it.nome || it.titulo || '').trim();
                if (!nomeItem) return;
                const chave = normalizarChaveTexto(nomeItem);
                if (!chave) return;

                if (!itensMap[chave]) {
                    itensMap[chave] = { nome: nomeItem, qtd: 0, cadastrado: true };
                }
                if (!mapaChaveParaGrupos[chave]) mapaChaveParaGrupos[chave] = [];
                if (!mapaChaveParaGrupos[chave].includes(Number(g.id))) {
                    mapaChaveParaGrupos[chave].push(Number(g.id));
                }
            });
        }

        mapaGruposPorId[Number(g.id)] = {
            id: Number(g.id),
            nome: g.nome || `Grupo #${g.id}`,
            ativo: g.ativo !== false,
            itensMap
        };
    });

    const grupoOutros = { id: -1, nome: '📦 Outros / Excluídos do Cardápio', ativo: true, itensMap: {} };

    // Mapeia Produtos por ID e por Nome (para saber a categoria e os grupos de cada produto)
    const mapaProdutosPorId = {};
    const mapaProdutosPorChave = {};
    const mapaCategoriasCardapio = {};

    (categoriasDB || []).forEach(c => {
        const nomeCat = String(c.nome || '').trim();
        if (nomeCat && !mapaCategoriasCardapio[nomeCat]) {
            mapaCategoriasCardapio[nomeCat] = { nome: nomeCat, itensMap: {} };
        }
    });

    (produtosDB || []).forEach(p => {
        let gruposIds = [];
        try {
            gruposIds = typeof p.grupos_ids === 'string' ? JSON.parse(p.grupos_ids || '[]') : (p.grupos_ids || []);
        } catch (e) { gruposIds = []; }
        gruposIds = Array.isArray(gruposIds) ? gruposIds.map(Number).filter(Boolean) : [];

        const nomeCat = String(p.categoria || 'Outros').trim() || 'Outros';
        const infoProd = { id: Number(p.id), nome: p.nome, categoria: nomeCat, gruposIds };

        mapaProdutosPorId[Number(p.id)] = infoProd;
        const chaveProd = normalizarChaveTexto(p.nome);
        if (chaveProd) mapaProdutosPorChave[chaveProd] = infoProd;

        // Pré-carrega os complementos vinculados a esta categoria do cardápio (com 0 vendas)
        if (!mapaCategoriasCardapio[nomeCat]) {
            mapaCategoriasCardapio[nomeCat] = { nome: nomeCat, itensMap: {} };
        }
        gruposIds.forEach(gid => {
            const grp = mapaGruposPorId[gid];
            if (!grp) return;
            Object.keys(grp.itensMap).forEach(chaveItem => {
                if (!mapaCategoriasCardapio[nomeCat].itensMap[chaveItem]) {
                    mapaCategoriasCardapio[nomeCat].itensMap[chaveItem] = {
                        nome: grp.itensMap[chaveItem].nome,
                        qtd: 0,
                        cadastrado: true
                    };
                }
            });
        });
    });

    // 1. Processar Vendas e Adicionais (Apenas Online)
    vendas.forEach(v => {
        let itens = typeof v.itens === 'string' ? JSON.parse(v.itens || '[]') : (v.itens || []);
        
        itens.forEach(item => {
            let nomeOriginal = item.nome || item.produto_nome || item.nomeBase;
            if (!nomeOriginal) return;
            
            // Limpa o nome do produto (tira tags de Upsell/Delivery e o que está depois do parêntese)
            let nomeProduto = nomeOriginal.replace('Delivery: ', '').replace('🔥 Oferta: ', '').split('(')[0].trim();
            let preco = parseFloat(item.preco || 0);
            let qtd = parseInt(item.quantidade || 1);
            let totalItem = preco * qtd;

            // Soma as estatísticas do Produto Principal
            if (!produtosStats[nomeProduto]) {
                produtosStats[nomeProduto] = { vendas: 0, faturamento: 0, visitas: 0 };
            }
            produtosStats[nomeProduto].vendas += qtd;
            produtosStats[nomeProduto].faturamento += totalItem;
            faturamentoTotal += totalItem;

            // Descobre o produto cadastrado para cruzar com os grupos e categoria exatos
            const prodCadastro = (item.produtoId && mapaProdutosPorId[Number(item.produtoId)])
                || mapaProdutosPorChave[normalizarChaveTexto(nomeProduto)]
                || null;

            // ==========================================
            // 3. DETETIVE DE ADICIONAIS 🕵️‍♂️
            // ==========================================
            let adicionaisEncontrados = [];

            // Método B: Formato estruturado (se existir no item)
            const possiveisChavesExtras = ['adicionais', 'opcoes_escolhidas', 'extras'];
            possiveisChavesExtras.forEach(chave => {
                if (item[chave] && Array.isArray(item[chave])) {
                    item[chave].forEach(add => {
                        let nomeRaw = add.nome || add.nomeBase || (typeof add === 'string' ? add : null);
                        if (nomeRaw) {
                            const extraido = extrairQtdENomeAdicional(nomeRaw);
                            const multFinal = (parseInt(add.quantidade || 1) || 1) * extraido.mult;
                            if (extraido.nome && extraido.nome.length > 1) {
                                adicionaisEncontrados.push({ nome: extraido.nome, qtdTotal: qtd * multFinal });
                            }
                        }
                    });
                }
            });

            // Método A: Lendo de dentro dos parênteses (usado apenas se não veio no formato estruturado)
            if (adicionaisEncontrados.length === 0 && nomeOriginal.includes('(') && nomeOriginal.includes(')')) {
                let textoDentro = nomeOriginal.substring(nomeOriginal.indexOf('(') + 1, nomeOriginal.lastIndexOf(')'));
                if (textoDentro) {
                    let listaAdicionais = textoDentro.split(/[,+]/);
                    listaAdicionais.forEach(add => {
                        const extraido = extrairQtdENomeAdicional(add);
                        if (extraido.nome && extraido.nome.length > 1 && !extraido.nome.toLowerCase().includes('pagar')) {
                            adicionaisEncontrados.push({ nome: extraido.nome, qtdTotal: qtd * extraido.mult });
                        }
                    });
                }
            }

            // Registra cada adicional no Geral, no Grupo certo e na Categoria do Cardápio certa
            adicionaisEncontrados.forEach(({ nome: nomeAdd, qtdTotal }) => {
                adicionaisStats[nomeAdd] = (adicionaisStats[nomeAdd] || 0) + qtdTotal;

                const chaveAdd = normalizarChaveTexto(nomeAdd);
                if (!chaveAdd) return;

                // A) Cruzamento por Grupo de Adicionais
                let grupoDestino = null;

                // Prioridade 1: procura nos grupos vinculados ao produto vendido
                if (prodCadastro && prodCadastro.gruposIds.length > 0) {
                    const idEncontrado = prodCadastro.gruposIds.find(gid => mapaGruposPorId[gid] && mapaGruposPorId[gid].itensMap[chaveAdd]);
                    if (idEncontrado !== undefined) grupoDestino = mapaGruposPorId[idEncontrado];
                }

                // Prioridade 2: procura em qualquer grupo cadastrado que contenha esse adicional
                if (!grupoDestino && mapaChaveParaGrupos[chaveAdd] && mapaChaveParaGrupos[chaveAdd].length > 0) {
                    const idAtivo = mapaChaveParaGrupos[chaveAdd].find(gid => mapaGruposPorId[gid]?.ativo);
                    grupoDestino = mapaGruposPorId[idAtivo !== undefined ? idAtivo : mapaChaveParaGrupos[chaveAdd][0]];
                }

                // Prioridade 3: adicional antigo já removido do cardápio
                if (!grupoDestino) grupoDestino = grupoOutros;

                if (!grupoDestino.itensMap[chaveAdd]) {
                    grupoDestino.itensMap[chaveAdd] = { nome: nomeAdd, qtd: 0, cadastrado: false };
                }
                grupoDestino.itensMap[chaveAdd].qtd += qtdTotal;

                // B) Cruzamento por Categoria do Cardápio
                const nomeCatProd = prodCadastro ? prodCadastro.categoria : 'Outros / Produtos Antigos';
                if (!mapaCategoriasCardapio[nomeCatProd]) {
                    mapaCategoriasCardapio[nomeCatProd] = { nome: nomeCatProd, itensMap: {} };
                }
                if (!mapaCategoriasCardapio[nomeCatProd].itensMap[chaveAdd]) {
                    mapaCategoriasCardapio[nomeCatProd].itensMap[chaveAdd] = { nome: nomeAdd, qtd: 0, cadastrado: false };
                }
                mapaCategoriasCardapio[nomeCatProd].itensMap[chaveAdd].qtd += qtdTotal;
            });
        });
    });

    // 2. Mesclar com as Visitas do Funil
    visitasDB.forEach(v => {
        let nomeLimpo = v.produto_nome.trim();
        if (produtosStats[nomeLimpo]) {
            produtosStats[nomeLimpo].visitas += parseInt(v.visitas);
        } else {
            produtosStats[nomeLimpo] = { vendas: 0, faturamento: 0, visitas: parseInt(v.visitas) };
        }
    });

    // 3. Montar Array e Calcular Curva ABC
    let arrayProdutos = Object.keys(produtosStats).map(nome => {
        let stats = produtosStats[nome];
        let conversao = stats.visitas > 0 ? ((stats.vendas / stats.visitas) * 100).toFixed(1) : (stats.vendas > 0 ? 100 : 0);
        return { nome, ...stats, conversao: parseFloat(conversao) };
    });

    arrayProdutos.sort((a, b) => b.faturamento - a.faturamento);

    let faturamentoAcumulado = 0;
    arrayProdutos.forEach(p => {
        faturamentoAcumulado += p.faturamento;
        let percentual = faturamentoTotal > 0 ? (faturamentoAcumulado / faturamentoTotal) * 100 : 100;
        
        if (percentual <= 80) p.curva = 'A';
        else if (percentual <= 95) p.curva = 'B';
        else p.curva = 'C';
    });

    dadosTabelaGlobal = arrayProdutos;
    ordenarTabela('faturamento', true); 

    // 4. Atualizar KPIs
    document.getElementById('kpi-top-produto').innerText = arrayProdutos[0] ? arrayProdutos[0].nome : '-';
    let piorConversao = arrayProdutos.filter(p => p.visitas > 10).sort((a, b) => a.conversao - b.conversao)[0];
    document.getElementById('kpi-pior-conversao').innerText = piorConversao ? `${piorConversao.nome} (${piorConversao.conversao}%)` : '-';

    // 5. Gráfico e Dados de Adicionais (Geral)
    let arrayTodosAdicionais = Object.entries(adicionaisStats).sort((a, b) => b[1] - a[1]);
    let totalAbsolutoAdicionais = arrayTodosAdicionais.reduce((sum, item) => sum + item[1], 0);
    
    estatisticasAdicionaisGlobal = arrayTodosAdicionais.map(item => {
        let percentual = totalAbsolutoAdicionais > 0 ? ((item[1] / totalAbsolutoAdicionais) * 100).toFixed(1) : '0.0';
        return { nome: item[0], qtd: item[1], percentual: percentual };
    });

    // 6. Consolida os Rankings por Grupo de Adicionais e por Categoria do Cardápio
    const formatarBloco = (bloco) => {
        const lista = Object.values(bloco.itensMap).sort((a, b) => {
            if (b.qtd !== a.qtd) return b.qtd - a.qtd;
            return a.nome.localeCompare(b.nome);
        });
        const totalGrupo = lista.reduce((soma, it) => soma + it.qtd, 0);
        const itensComPct = lista.map(it => ({
            ...it,
            percentual: totalGrupo > 0 ? ((it.qtd / totalGrupo) * 100).toFixed(1) : '0.0'
        }));
        return {
            nome: bloco.nome,
            ativo: bloco.ativo !== false,
            totalVendido: totalGrupo,
            itens: itensComPct
        };
    };

    const listaGrupos = Object.values(mapaGruposPorId)
        .map(formatarBloco)
        .filter(g => g.itens.length > 0)
        .sort((a, b) => b.totalVendido - a.totalVendido);

    if (Object.keys(grupoOutros.itensMap).length > 0) {
        listaGrupos.push(formatarBloco(grupoOutros));
    }
    rankingAdicionaisPorGrupoGlobal = listaGrupos;

    rankingAdicionaisPorCategoriaGlobal = Object.values(mapaCategoriasCardapio)
        .map(formatarBloco)
        .filter(c => c.itens.length > 0)
        .sort((a, b) => b.totalVendido - a.totalVendido);

    // Pega só os 5 primeiros para o Gráfico e o KPI
    let arrayTop5 = arrayTodosAdicionais.slice(0, 5);
    document.getElementById('kpi-top-adicional').innerText = arrayTop5.length > 0 ? arrayTop5[0][0] : '-';
    desenharGraficoAdicionais(arrayTop5);
}

// ==========================================
// 📊 ORDENAÇÃO DINÂMICA DA TABELA
// ==========================================
window.ordenarTabela = function(coluna, forcarDescendente = false) {
    if (!forcarDescendente && ordenacaoAtual.coluna === coluna) {
        ordenacaoAtual.direcao = ordenacaoAtual.direcao === 'desc' ? 'asc' : 'desc';
    } else {
        ordenacaoAtual.coluna = coluna;
        ordenacaoAtual.direcao = 'desc';
    }

    dadosTabelaGlobal.sort((a, b) => {
        let valA = a[coluna];
        let valB = b[coluna];

        if (typeof valA === 'string') {
            return ordenacaoAtual.direcao === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        }
        return ordenacaoAtual.direcao === 'asc' ? valA - valB : valB - valA;
    });

    const colunasSortable = ['curva', 'nome', 'visitas', 'vendas', 'conversao', 'faturamento'];
    colunasSortable.forEach(c => {
        const icone = document.getElementById(`icone-${c}`);
        if (icone) {
            if (c === coluna) {
                icone.innerText = ordenacaoAtual.direcao === 'desc' ? '⬇️' : '⬆️';
            } else {
                icone.innerText = (c === 'curva' || c === 'nome') ? '' : '↕️';
            }
        }
    });

    const tbody = document.getElementById('tabela-abc');
    tbody.innerHTML = '';
    dadosTabelaGlobal.forEach(p => {
        let corCurva = p.curva === 'A' ? '#4CAF50' : (p.curva === 'B' ? '#FF9800' : '#F44336');
        
        // 🚀 MÁGICA VISUAL: Identifica as Vendas por Impulso (Upsell)
        let conversaoDisplay = (p.visitas === 0 && p.vendas > 0) 
            ? `<span style="background: #ffebee; color: #e91e63; padding: 3px 8px; border-radius: 12px; font-size: 0.75rem; font-weight: bold; white-space: nowrap;">Impulso 🚀</span>` 
            : `${p.conversao}%`;

        tbody.innerHTML += `
            <tr style="border-bottom: 1px solid #eee; transition: 0.2s;" onmouseover="this.style.background='#f5f5f5'" onmouseout="this.style.background='transparent'">
                <td style="padding: 10px; font-weight: bold; color: ${corCurva}; text-align: center;">${p.curva}</td>
                <td style="padding: 10px;">${p.nome}</td>
                <td style="padding: 10px; text-align: center;">${p.visitas} 👀</td>
                <td style="padding: 10px; text-align: center;">${p.vendas} 🛒</td>
                <td style="padding: 10px; text-align: center;">${conversaoDisplay}</td>
                <td style="padding: 10px; font-weight: bold;">R$ ${p.faturamento.toFixed(2).replace('.', ',')}</td>
            </tr>
        `;
    });
}

function desenharGraficoAdicionais(dados) {
    const ctx = document.getElementById('graficoAdicionais').getContext('2d');
    if (chartAdicionais) chartAdicionais.destroy();

    chartAdicionais = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: dados.map(d => d[0]),
            datasets: [{
                label: 'Vezes Escolhido',
                data: dados.map(d => d[1]),
                backgroundColor: '#FF9800',
                borderRadius: 4
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } }
        }
    });
}

// ==========================================
// 🧩 CONTROLE DO MODAL DE ADICIONAIS POR CATEGORIA
// ==========================================
window.abrirModalAdicionais = function() {
    alternarModoModalAdicionais(modoModalAdicionais || 'grupos');
    document.getElementById('modal-adicionais').style.display = 'flex';
}

window.alternarModoModalAdicionais = function(modo) {
    modoModalAdicionais = modo;

    // Atualiza o visual das 3 abas
    const botoes = {
        grupos: document.getElementById('aba-modal-grupos'),
        categorias: document.getElementById('aba-modal-categorias'),
        geral: document.getElementById('aba-modal-geral')
    };
    Object.keys(botoes).forEach(chave => {
        const btn = botoes[chave];
        if (!btn) return;
        const ativo = chave === modo;
        btn.style.background = ativo ? '#022344' : 'white';
        btn.style.color = ativo ? 'white' : '#555';
        btn.style.borderColor = ativo ? '#022344' : '#ccc';
    });

    // Mostra ou esconde a barra de filtro (no Ranking Geral não precisa de filtro por categoria)
    const barraFiltro = document.getElementById('controles-filtro-modal');
    if (barraFiltro) {
        barraFiltro.style.display = modo === 'geral' ? 'none' : 'flex';
    }

    // Popula o seletor de categorias/grupos
    const select = document.getElementById('filtro-categoria-adicional');
    if (select && modo !== 'geral') {
        select.innerHTML = '';
        const optTodas = document.createElement('option');
        optTodas.value = 'TODAS';
        optTodas.textContent = modo === 'grupos' ? 'Todos os Grupos de Adicionais' : 'Todas as Categorias do Cardápio';
        select.appendChild(optTodas);

        const fonte = modo === 'grupos' ? rankingAdicionaisPorGrupoGlobal : rankingAdicionaisPorCategoriaGlobal;
        fonte.forEach(bloco => {
            const opt = document.createElement('option');
            opt.value = bloco.nome;
            opt.textContent = `${bloco.nome} (${bloco.totalVendido} escolhas)`;
            select.appendChild(opt);
        });
    }

    renderizarModalAdicionais();
}

window.renderizarModalAdicionais = function() {
    const container = document.getElementById('conteudo-modal-adicionais');
    if (!container) return;
    container.innerHTML = '';

    // MODO 1: Ranking Geral Clássico
    if (modoModalAdicionais === 'geral') {
        if (estatisticasAdicionaisGlobal.length === 0) {
            container.innerHTML = '<p style="text-align: center; padding: 25px; color: #777;">Nenhum adicional vendido neste período.</p>';
            return;
        }

        let linhas = '';
        estatisticasAdicionaisGlobal.forEach((add, index) => {
            let posicaoDisplay = `${index + 1}º`;
            if (index === 0) posicaoDisplay = '🥇 1º';
            else if (index === 1) posicaoDisplay = '🥈 2º';
            else if (index === 2) posicaoDisplay = '🥉 3º';

            linhas += `
                <tr style="border-bottom: 1px solid #eee;" onmouseover="this.style.background='#f5f5f5'" onmouseout="this.style.background='transparent'">
                    <td style="padding: 11px 10px; font-weight: bold; color: #022344;">${posicaoDisplay}</td>
                    <td style="padding: 11px 10px; font-weight: 600;">${add.nome}</td>
                    <td style="padding: 11px 10px; text-align: center;">${add.qtd} un.</td>
                    <td style="padding: 11px 10px; text-align: center;">
                        <span style="background: #e3f2fd; color: #1976d2; padding: 4px 8px; border-radius: 6px; font-size: 0.85rem; font-weight: bold;">
                            ${add.percentual}%
                        </span>
                    </td>
                </tr>
            `;
        });

        container.innerHTML = `
            <table style="width: 100%; border-collapse: collapse; text-align: left;">
                <thead>
                    <tr style="background: #f8f9fa; border-bottom: 2px solid #ddd;">
                        <th style="padding: 12px 10px; color: #555;">Posição</th>
                        <th style="padding: 12px 10px; color: #555;">Adicional</th>
                        <th style="padding: 12px 10px; text-align: center; color: #555;">Qtd. Vendida</th>
                        <th style="padding: 12px 10px; text-align: center; color: #555;">Participação Geral</th>
                    </tr>
                </thead>
                <tbody>${linhas}</tbody>
            </table>
        `;
        return;
    }

    // MODO 2 e 3: Por Grupo de Adicionais OU Por Categoria do Cardápio
    const fonte = modoModalAdicionais === 'grupos' ? rankingAdicionaisPorGrupoGlobal : rankingAdicionaisPorCategoriaGlobal;
    const filtroSelecionado = document.getElementById('filtro-categoria-adicional')?.value || 'TODAS';
    const mostrarZerados = document.getElementById('check-mostrar-zerados')?.checked ?? true;

    const blocosFiltrados = filtroSelecionado === 'TODAS'
        ? fonte
        : fonte.filter(b => b.nome === filtroSelecionado);

    if (blocosFiltrados.length === 0) {
        container.innerHTML = '<p style="text-align: center; padding: 25px; color: #777;">Nenhum dado encontrado para este filtro no período selecionado.</p>';
        return;
    }

    let htmlFinal = '';
    blocosFiltrados.forEach(bloco => {
        const itensExibir = mostrarZerados ? bloco.itens : bloco.itens.filter(i => i.qtd > 0);
        const qtdZerados = bloco.itens.filter(i => i.qtd === 0).length;

        let linhas = '';
        if (itensExibir.length === 0) {
            linhas = `<tr><td colspan="4" style="text-align: center; padding: 14px; color: #888; font-size: 0.88rem;">Nenhuma venda registrada nesta categoria neste período.</td></tr>`;
        } else {
            itensExibir.forEach((add, index) => {
                let posicaoDisplay = `${index + 1}º`;
                if (add.qtd > 0) {
                    if (index === 0) posicaoDisplay = '🥇 1º';
                    else if (index === 1) posicaoDisplay = '🥈 2º';
                    else if (index === 2) posicaoDisplay = '🥉 3º';
                } else {
                    posicaoDisplay = '⚠️';
                }

                const estiloLinha = add.qtd === 0 ? 'background: #fff8f8;' : 'background: transparent;';
                const badgeQtd = add.qtd === 0
                    ? `<span style="background: #ffebee; color: #c62828; padding: 3px 8px; border-radius: 6px; font-size: 0.82rem; font-weight: 600;">0 un.</span>`
                    : `<strong>${add.qtd} un.</strong>`;
                const badgePct = add.qtd === 0
                    ? `<span style="background: #f5f5f5; color: #999; padding: 4px 8px; border-radius: 6px; font-size: 0.82rem; font-weight: bold;">0.0%</span>`
                    : `<span style="background: #e3f2fd; color: #1976d2; padding: 4px 8px; border-radius: 6px; font-size: 0.82rem; font-weight: bold;">${add.percentual}%</span>`;

                linhas += `
                    <tr style="border-bottom: 1px solid #eee; ${estiloLinha}">
                        <td style="padding: 10px; font-weight: bold; color: #022344; width: 75px;">${posicaoDisplay}</td>
                        <td style="padding: 10px; font-weight: 600; color: ${add.qtd === 0 ? '#999' : '#333'};">${add.nome}</td>
                        <td style="padding: 10px; text-align: center;">${badgeQtd}</td>
                        <td style="padding: 10px; text-align: center;">${badgePct}</td>
                    </tr>
                `;
            });
        }

        const badgeInativo = bloco.ativo === false
            ? `<span style="background: #eceff1; color: #607d8b; font-size: 0.72rem; padding: 2px 7px; border-radius: 10px; margin-left: 6px;">Inativo</span>`
            : '';
        const avisoZerados = qtdZerados > 0
            ? `<span style="background: rgba(255,255,255,0.18); color: #ffeb3b; font-size: 0.78rem; padding: 3px 8px; border-radius: 6px;">${qtdZerados} sem venda</span>`
            : '';

        htmlFinal += `
            <div style="border: 1px solid #e0e6ed; border-radius: 10px; margin-bottom: 20px; overflow: hidden; box-shadow: 0 2px 6px rgba(0,0,0,0.04);">
                <div style="background: #022344; color: white; padding: 12px 15px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <div style="font-weight: 700; font-size: 0.98rem;">
                        ${bloco.nome}${badgeInativo}
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px; font-size: 0.83rem;">
                        ${avisoZerados}
                        <span style="background: rgba(255,255,255,0.15); padding: 3px 9px; border-radius: 6px; font-weight: 600;">
                            ${bloco.totalVendido} escolhas
                        </span>
                    </div>
                </div>
                <table style="width: 100%; border-collapse: collapse; text-align: left;">
                    <thead>
                        <tr style="background: #f8f9fa; border-bottom: 1px solid #ddd; font-size: 0.85rem;">
                            <th style="padding: 9px 10px; color: #555;">Posição</th>
                            <th style="padding: 9px 10px; color: #555;">Complemento / Escolha</th>
                            <th style="padding: 9px 10px; text-align: center; color: #555;">Qtd. Vendida</th>
                            <th style="padding: 9px 10px; text-align: center; color: #555;">% na Categoria</th>
                        </tr>
                    </thead>
                    <tbody>${linhas}</tbody>
                </table>
            </div>
        `;
    });

    container.innerHTML = htmlFinal;
}

window.fecharModalAdicionais = function() {
    document.getElementById('modal-adicionais').style.display = 'none';
}