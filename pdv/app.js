const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';

// Variáveis Globais (A memória do sistema)
let produtosDaNuvem = [];
let gruposGlobais = [];
let categoriasGlobais = []; 
let carrinho = [];
let categoriaAtiva = 'Todos'; 
let produtoEmSelecao = null;
let escolhasAtuais = [];
let subtotalGlobalPDV = 0;
let caixaAtual = { id: null, status: 'Fechado' };
let categoriasPlanosDeContas = []; // 💰 NOVA: Memória do Plano de Contas para o Caixa

let descontoGlobal = 0;
let acrescimoGlobal = 0;
let totalFinalGlobal = 0; 

window.onload = async () => {
    await verificarStatusCaixa(); 
    await carregarDadosIniciais();
    await carregarStatusLoja();
    atualizarBadgeMesasGlobal();
    carregarPedidosEmEspera();
};

async function carregarDadosIniciais() {
    try {
        // 👇 AQUI ESTÁ A CORREÇÃO: Declaramos o resCatFin e o 4º fetch corretamente!
        const [resProd, resGrupos, resCat, resCatFin] = await Promise.all([
            fetch(`${API_URL}/produtos`),
            fetch(`${API_URL}/grupos`),
            fetch(`${API_URL}/categorias`),
            fetch(`${API_URL}/financeiro/categorias`) // 👈 Puxa os planos de contas
        ]);
        
        const todosProdutos = await resProd.json();
        const todosGrupos = await resGrupos.json();
        categoriasGlobais = await resCat.json(); 
        categoriasPlanosDeContas = await resCatFin.json(); // 👈 Agora ele sabe quem é o resCatFin!

        produtosDaNuvem = todosProdutos.filter(p => {
            // 1. Esconde se estiver inativo ou com estoque zerado
            if (p.ativo === false) return false;
            if (p.controlar_estoque === true && (Number(p.estoque) || 0) <= 0) return false;

            // 2. Se for um Combo, verifica se todos os itens que compõem o combo têm estoque disponível
            if (p.is_combo === true || p.is_combo === 'true') {
                let itensDoCombo = [];
                try { itensDoCombo = typeof p.combo_itens === 'string' ? JSON.parse(p.combo_itens || '[]') : (p.combo_itens || []); } catch(e) {}
                
                for (let itemFilho of itensDoCombo) {
                    const prodFilho = todosProdutos.find(x => Number(x.id) === Number(itemFilho.produto_id));
                    const qtdNecessaria = Number(itemFilho.quantidade) || 1;
                    if (!prodFilho || prodFilho.ativo === false) return false;
                    if (prodFilho.controlar_estoque === true && (Number(prodFilho.estoque) || 0) < qtdNecessaria) return false;
                }
            }
            return true;
        });
        gruposGlobais = todosGrupos.filter(g => g.ativo !== false);
        
        renderizarBotoesCategoria();
        filtrarE_RenderizarProdutos();
    } catch (e) { 
        console.error("Erro ao carregar dados:", e); 
        document.getElementById('grade-produtos').innerHTML = '<p style="padding: 20px; color: red;">Erro ao conectar. Atualize a página.</p>';
    }
}

// ==========================================
// 🚀 MOTOR DE PROMOÇÕES DO PDV
// ==========================================
function isPromocaoAtivaAgora(p) {
    // 1. Regra de Ouro: A caixinha de "Aplicar no PDV" DEVE estar marcada
    if (p.promo_pdv !== true && p.promo_pdv !== 'true') return false; 
    if (!p.tipo_promocao || p.tipo_promocao === 'nenhuma') return false;

    try {
        // 2. Validação de Dias da Semana (Corrigido para ler números)
        if (p.promo_dias && p.promo_dias !== '') {
            const hoje = new Date().getDay().toString(); // Pega o dia de hoje (0 a 6)
            const diasAtivos = p.promo_dias.split(',').map(d => d.trim());
            if (!diasAtivos.includes(hoje)) return false;
        }
        // 3. Validação de Horário
        if (p.promo_inicio && p.promo_fim) {
            const agora = new Date();
            const horaAtual = agora.getHours() * 60 + agora.getMinutes();
            const [hI, mI] = p.promo_inicio.split(':').map(Number);
            const [hF, mF] = p.promo_fim.split(':').map(Number);
            const minutoInicio = hI * 60 + mI;
            const minutoFim = hF * 60 + mF;
            if (horaAtual < minutoInicio || horaAtual > minutoFim) return false;
        }
    } catch(e) { return false; }
    
    return true;
}

function calcularPrecoComDesconto(p) {
    let preco = Number(p.preco);
    if (isPromocaoAtivaAgora(p)) {
        if (p.tipo_promocao === 'porcentagem') {
            preco -= preco * (Number(p.valor_promocao) / 100);
        } else if (p.tipo_promocao === 'fixo') {
            preco -= Number(p.valor_promocao);
        }
    }
    return preco > 0 ? preco : 0;
}

function calcularPrecoComDesconto(p) {
    let preco = Number(p.preco);
    if (isPromocaoAtivaAgora(p)) {
        if (p.tipo_promocao === 'porcentagem') {
            preco -= preco * (Number(p.valor_promocao) / 100);
        } else if (p.tipo_promocao === 'fixo') {
            preco -= Number(p.valor_promocao);
        }
    }
    return preco > 0 ? preco : 0;
}

// ==========================================
// FILTROS E CATEGORIAS DINÂMICAS
// ==========================================
function renderizarBotoesCategoria() {
    const nav = document.getElementById('barra-categorias');
    nav.innerHTML = '';
    
    const classeTodos = categoriaAtiva === 'Todos' ? 'ativo' : '';
    nav.innerHTML += `<button class="categoria-btn ${classeTodos}" onclick="mudarCategoria('Todos')">Todos</button>`;

    if (categoriasGlobais && categoriasGlobais.length > 0) {
        categoriasGlobais.forEach(cat => {
            const classeAtivo = cat.nome === categoriaAtiva ? 'ativo' : '';
            nav.innerHTML += `<button class="categoria-btn ${classeAtivo}" onclick="mudarCategoria('${cat.nome}')">${cat.nome}</button>`;
        });
    }
}

function mudarCategoria(novaCategoria) {
    categoriaAtiva = novaCategoria;
    renderizarBotoesCategoria();
    filtrarE_RenderizarProdutos();
}

function filtrarE_RenderizarProdutos() {
    let produtosFiltrados = produtosDaNuvem;
    if (categoriaAtiva !== 'Todos') {
        produtosFiltrados = produtosDaNuvem.filter(p => (p.categoria || "Outros") === categoriaAtiva);
    }
    renderizarGradeProdutos(produtosFiltrados);
}

function renderizarGradeProdutos(lista) {
    const container = document.getElementById('grade-produtos');
    container.innerHTML = '';

    if(lista.length === 0) {
        container.innerHTML = '<p style="padding: 20px; opacity: 0.7;">Nenhum produto encontrado nesta categoria.</p>';
        return;
    }

    lista.forEach(p => {
        // 💰 Aplica lógica visual de promoção no PDV
        let precoCalculado = calcularPrecoComDesconto(p);
        let isPromo = precoCalculado < Number(p.preco);
        
        let precoHtml = `<div class="pdv-preco">R$ ${precoCalculado.toFixed(2).replace('.', ',')}</div>`;

        if (isPromo) {
            precoHtml = `
                <div style="display: flex; flex-direction: column; align-items: center; line-height: 1.1;">
                    <span style="text-decoration: line-through; color: #999; font-size: 0.75rem;">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</span>
                    <span class="pdv-preco" style="color: #6200ea;">R$ ${precoCalculado.toFixed(2).replace('.', ',')}</span>
                </div>
            `;
        }

        const temAdicional = p.grupos_ids && p.grupos_ids.length > 0;
        
        // 👇 NOVO: O ícone ganhou uma classe específica e não fica mais colado ao nome
        const iconAdicional = temAdicional ? `<span class="material-symbols-outlined icon-add-bottom" title="Contém Adicionais">add_circle</span>` : '';
        const tagPromo = isPromo ? `<span style="background:#6200ea; color:white; font-size:0.6rem; font-weight:bold; padding:2px 4px; border-radius:4px; margin-top: 2px; display: inline-block;">PROMO</span>` : '';

        // 🚀 MÁGICA DA VELOCIDADE: Estrutura HTML limpa para o CSS organizar
        container.innerHTML += `
            <div class="pdv-card" onclick="verificarAdicao(${p.id})">
                <div class="pdv-nome-area">
                    <div class="pdv-nome">${p.nome}</div>
                    ${tagPromo}
                </div>
                <div style="margin-top: 4px;">
                    ${precoHtml}
                </div>
                ${iconAdicional}
            </div>
        `;
    });
}

// ==========================================
// LÓGICA DE ADIÇÃO E MODAL (ADICIONAIS E PESO)
// ==========================================
// 📦 AUDITOR DE ESTOQUE DO CARRINHO PDV (PRODUTOS AVULSOS + COMBOS)
function contarUsoProdutoNoCarrinhoPDV(idProdutoAlvo) {
    let totalNoCarrinho = 0;
    carrinho.forEach(item => {
        const qtdItem = Number(item.qtd) || 1;
        
        // 1. Conta se o próprio produto está no carrinho
        if (Number(item.produtoId) === Number(idProdutoAlvo)) {
            totalNoCarrinho += qtdItem;
        }
        
        // 2. Conta se este item do carrinho é um Combo que usa o produto alvo lá dentro
        const prodNoCarrinho = produtosDaNuvem.find(p => Number(p.id) === Number(item.produtoId) || p.nome === item.nomeBase);
        if (prodNoCarrinho && (prodNoCarrinho.is_combo === true || prodNoCarrinho.is_combo === 'true')) {
            let filhos = [];
            try { filhos = typeof prodNoCarrinho.combo_itens === 'string' ? JSON.parse(prodNoCarrinho.combo_itens || '[]') : (prodNoCarrinho.combo_itens || []); } catch(e) {}
            filhos.forEach(f => {
                if (Number(f.produto_id) === Number(idProdutoAlvo)) {
                    totalNoCarrinho += (Number(f.quantidade) || 1) * qtdItem;
                }
            });
        }
    });
    return totalNoCarrinho;
}

function validarEstoquePDV(produto, qtdParaAdicionar = 1) {
    if (!produto) return false;

    // 1. Verifica estoque do produto principal
    if (produto.controlar_estoque === true) {
        const estoqueTotal = Number(produto.estoque) || 0;
        const jaNoCarrinho = contarUsoProdutoNoCarrinhoPDV(produto.id);
        if (jaNoCarrinho + qtdParaAdicionar > estoqueTotal) {
            alert(`⚠️ Estoque limite atingido!\nTemos apenas ${estoqueTotal} unidade(s) de "${produto.nome}" na geladeira (já existem ${jaNoCarrinho} no carrinho).`);
            return false;
        }
    }

    // 2. Se for Combo, verifica o estoque de cada item que participa dele
    if (produto.is_combo === true || produto.is_combo === 'true') {
        let filhos = [];
        try { filhos = typeof produto.combo_itens === 'string' ? JSON.parse(produto.combo_itens || '[]') : (produto.combo_itens || []); } catch(e) {}
        
        for (let f of filhos) {
            const prodFilho = produtosDaNuvem.find(p => Number(p.id) === Number(f.produto_id));
            if (prodFilho && prodFilho.controlar_estoque === true) {
                const estoqueFilho = Number(prodFilho.estoque) || 0;
                const jaNoCarrinhoFilho = contarUsoProdutoNoCarrinhoPDV(prodFilho.id);
                const qtdNecessaria = (Number(f.quantidade) || 1) * qtdParaAdicionar;
                
                if (jaNoCarrinhoFilho + qtdNecessaria > estoqueFilho) {
                    alert(`⚠️ Estoque insuficiente do item "${prodFilho.nome}" para montar mais unidades deste combo (Restam ${estoqueFilho} un. no estoque).`);
                    return false;
                }
            }
        }
    }

    return true;
}

function verificarAdicao(id, isEdicao = false) {
    const produto = produtosDaNuvem.find(p => p.id === id);
    if (!produto) return;

    // 🛑 Trava de estoque antes de abrir o modal ou inserir (exceto se estiver apenas editando adicionais)
    if (!isEdicao && !validarEstoquePDV(produto, 1)) return;

    produtoEmSelecao = produto;
    const precoBaseCalculado = calcularPrecoComDesconto(produto);

    // 🧠 MOTOR DO CMV: Compila a Ficha Técnica Base
    let custoTotalFicha = 0;
    let insumosConsolidados = [];
    try {
        let insumosBase = typeof produto.insumos_json === 'string' ? JSON.parse(produto.insumos_json || '[]') : (produto.insumos_json || []);
        insumosBase.forEach(ins => {
            insumosConsolidados.push({ id_insumo: ins.id_insumo, qtd: ins.qtd, custo: ins.custo_unitario });
            custoTotalFicha += (ins.qtd * ins.custo_unitario);
        });
    } catch(e) {}

    // 🍔 CÉREBRO DOS COMBOS (NOVO)
    if (produto.is_combo === true || produto.is_combo === 'true') {
        abrirModalCombo(produto);
        return;
    }

    // ⚖️ CÉREBRO DA BALANÇA
    if (produto.venda_por_peso === true || produto.venda_por_peso === 'true') {
        let pesoDigitado = prompt(`⚖️ BALANÇA\n\nDigite o peso de ${produto.nome} na balança.\n(Pode digitar em gramas ex: 290 ou em quilos ex: 0,290):`);
        
        if (pesoDigitado === null || pesoDigitado.trim() === '') return;
        let pesoReal = parseFloat(pesoDigitado.replace(',', '.').replace(/[^\d.]/g, ''));

        if (isNaN(pesoReal) || pesoReal <= 0) return alert("⚠️ Por favor, digite um peso válido maior que zero.");
        if (pesoReal < 20) pesoReal = pesoReal * 1000;

        const precoPorGrama = precoBaseCalculado / 1000;
        const precoCalculado = precoPorGrama * pesoReal;
        
        // 👇 CMV PROPORCIONAL AO PESO! Se o cliente colocou meia taça, consome meio insumo
        const fatorPeso = pesoReal / 1000;
        let custoPeso = custoTotalFicha * fatorPeso;
        let insumosPeso = insumosConsolidados.map(ins => ({...ins, qtd: ins.qtd * fatorPeso}));

        const pesoFormatado = Math.round(pesoReal);
        const nomeComPeso = `${produto.nome} (${pesoFormatado}g)`;

        adicionarAoCarrinho(nomeComPeso, [], precoCalculado, custoPeso, insumosPeso);
        return;
    }

    if (!produto.grupos_ids || produto.grupos_ids.length === 0) {
        adicionarAoCarrinho(produto.nome, [], precoBaseCalculado, custoTotalFicha, insumosConsolidados);
        return;
    }
    abrirModalEscolha(produto);
}

// 👇 Lê a quantidade MÁXIMA configurada no produto (ou usa a padrão do grupo)
function obterLimiteDoGrupoNoProdutoPDV(grupoId, produtoRef = produtoEmSelecao) {
    const prod = produtoRef || produtoEmSelecao;
    if (!prod) return 1;

    let limitesCustomizados = {};
    try {
        limitesCustomizados = typeof prod.limites_grupos === 'string'
            ? JSON.parse(prod.limites_grupos)
            : (prod.limites_grupos || {});
    } catch(e) {}

    if (limitesCustomizados[grupoId] !== undefined && limitesCustomizados[grupoId] !== null && limitesCustomizados[grupoId] !== '') {
        return Math.max(1, Number(limitesCustomizados[grupoId]) || 1);
    }

    const grupo = gruposGlobais.find(g => Number(g.id) === Number(grupoId));
    return grupo ? Math.max(1, Number(grupo.limite) || 1) : 1;
}

// 👇 Lê a quantidade MÍNIMA configurada no produto (ou usa a chavinha Obrigatório do grupo)
function obterMinimoDoGrupoNoProdutoPDV(grupoId, produtoRef = produtoEmSelecao) {
    const prod = produtoRef || produtoEmSelecao;
    if (!prod) return 0;

    let minimosCustomizados = {};
    try {
        minimosCustomizados = typeof prod.minimos_grupos === 'string'
            ? JSON.parse(prod.minimos_grupos)
            : (prod.minimos_grupos || {});
    } catch(e) {}

    if (minimosCustomizados[grupoId] !== undefined && minimosCustomizados[grupoId] !== null && minimosCustomizados[grupoId] !== '') {
        const minSalvo = Math.max(0, Number(minimosCustomizados[grupoId]) || 0);
        const maxAtual = obterLimiteDoGrupoNoProdutoPDV(grupoId, prod);
        return Math.min(minSalvo, maxAtual);
    }

    const grupo = gruposGlobais.find(g => Number(g.id) === Number(grupoId));
    if (!grupo) return 0;
    const isObrigatorioPadrao = (grupo.obrigatorio == 1 || grupo.obrigatorio == true || grupo.obrigatorio === 'true');
    return isObrigatorioPadrao ? 1 : 0;
}

function formatarRegraGrupoPDV(minimoAtual, limiteAtual) {
    if (minimoAtual > 0) {
        return minimoAtual === limiteAtual ? `Escolha ${minimoAtual}` : `Mín. ${minimoAtual} • Até ${limiteAtual}`;
    }
    return `Até ${limiteAtual}`;
}

function validarMinimosPDV() {
    if (!produtoEmSelecao) return true;

    const abrirERolarParaGrupo = (idContainer) => {
        const bloco = document.getElementById(idContainer);
        if (!bloco) return;
        const header = bloco.querySelector('.pdv-accordion-header');
        const body = bloco.querySelector('.grupo-body-pdv');
        if (header && body && body.style.display === 'none') {
            toggleAccordionPDV(header);
        }
        bloco.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    // Caso 1: Produto Combo
    if (produtoEmSelecao.is_combo === true || produtoEmSelecao.is_combo === 'true') {
        let comboItens = [];
        try { comboItens = typeof produtoEmSelecao.combo_itens === 'string' ? JSON.parse(produtoEmSelecao.combo_itens || '[]') : (produtoEmSelecao.combo_itens || []); } catch(e) {}

        for (let indexFilho = 0; indexFilho < comboItens.length; indexFilho++) {
            const itemCombo = comboItens[indexFilho];
            const produtoFilho = produtosDaNuvem.find(p => p.id === itemCombo.produto_id);
            if (!produtoFilho || !produtoFilho.grupos_ids) continue;

            const gruposDoFilho = produtoFilho.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);

            for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
                for (let grupo of gruposDoFilho) {
                    const itensAtivos = (grupo.itens || []).filter(item => item.ativo !== false);
                    if (itensAtivos.length === 0) continue;

                    const minimoBruto = obterMinimoDoGrupoNoProdutoPDV(grupo.id, produtoFilho);
                    // No PDV (checkbox), limita ao número de opções ativas para nunca travar o caixa
                    const minimoAtual = Math.min(minimoBruto, itensAtivos.length);
                    if (minimoAtual > 0) {
                        const secaoId = `${indexFilho}_${qtd}_${grupo.id}`;
                        const totalSelecionado = escolhasAtuais.filter(e => e.secaoId === secaoId).length;
                        if (totalSelecionado < minimoAtual) {
                            abrirERolarParaGrupo(`pdv-grupo-opcoes-${secaoId}`);
                            const faltam = minimoAtual - totalSelecionado;
                            alert(`⚠️ O grupo "${grupo.nome}" exige no mínimo ${minimoAtual} opção(ões) em ${produtoFilho.nome} (faltam ${faltam}).`);
                            return false;
                        }
                    }
                }
            }
        }
        return true;
    }

    // Caso 2: Produto Normal
    if (produtoEmSelecao.grupos_ids && produtoEmSelecao.grupos_ids.length > 0) {
        const gruposDoProduto = produtoEmSelecao.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);
        for (let grupo of gruposDoProduto) {
            const itensAtivos = (grupo.itens || []).filter(item => item.ativo !== false);
            if (itensAtivos.length === 0) continue;

            const minimoBruto = obterMinimoDoGrupoNoProdutoPDV(grupo.id, produtoEmSelecao);
            const minimoAtual = Math.min(minimoBruto, itensAtivos.length);
            if (minimoAtual > 0) {
                const totalSelecionado = escolhasAtuais.filter(e => e.grupoId === grupo.id).length;
                if (totalSelecionado < minimoAtual) {
                    abrirERolarParaGrupo(`pdv-grupo-opcoes-${grupo.id}`);
                    const faltam = minimoAtual - totalSelecionado;
                    alert(`⚠️ O grupo "${grupo.nome}" exige no mínimo ${minimoAtual} opção(ões) (faltam ${faltam}).`);
                    return false;
                }
            }
        }
    }
    return true;
}

function abrirModalEscolha(produto) {
    produtoEmSelecao = produto;
    escolhasAtuais = [];
    
    // Volta o botão ao estado normal caso tenha sido editado
    const btnConfirmar = document.getElementById('btn-confirmar-opcoes');
    if (btnConfirmar) {
        btnConfirmar.setAttribute('onclick', 'confirmarEscolhasEAdicionar()');
        btnConfirmar.innerText = "Confirmar e Inserir";
        btnConfirmar.style.backgroundColor = "#00e676";
    }

    document.getElementById('detalhes-produto-topo').innerHTML = `
        <h2 style="margin:0; color:#022344; font-size: 1.5rem; font-weight: 400;">${produto.nome}</h2>
    `;

    const container = document.getElementById('container-grupos-opcoes');
    container.innerHTML = '';
    
    const gruposDoProduto = produto.grupos_ids
        .map(id => gruposGlobais.find(g => g.id === Number(id)))
        .filter(g => g && g.ativo !== false); 

    gruposDoProduto.forEach((grupo, indexGrupo) => {
        // 🔥 Sobe os adicionais em promoção para o topo no PDV também
        const itensAtivos = (grupo.itens || [])
            .filter(item => item.ativo !== false)
            .sort((a, b) => (b.em_promocao === true ? 1 : 0) - (a.em_promocao === true ? 1 : 0));
        if (itensAtivos.length === 0) return;

        const limiteAtual = obterLimiteDoGrupoNoProdutoPDV(grupo.id, produto);
        const minimoAtual = obterMinimoDoGrupoNoProdutoPDV(grupo.id, produto);
        const textoRegra = formatarRegraGrupoPDV(minimoAtual, limiteAtual);
        const badgeObrig = minimoAtual > 0
            ? `<span style="background:#ef4444; color:white; font-size:0.7rem; font-weight:700; padding:2px 7px; border-radius:10px; margin-left:8px;">Obrigatório</span>`
            : `<span style="background:rgba(255,255,255,0.2); color:white; font-size:0.7rem; font-weight:600; padding:2px 7px; border-radius:10px; margin-left:8px;">Opcional</span>`;

        let itensHtml = itensAtivos.map((item, idx) => {
            const chkId = `pdv-chk-${grupo.id}-${idx}`;
            const nomeSeguro = item.nome.replace(/'/g, "\\'");
            
            // 👇 LÓGICA DE PREÇO PDV: Primeiro descobre o preço normal da loja
            let precoNormalPdv = Number(item.preco) || 0;
            if (item.preco_pdv !== undefined && item.preco_pdv !== null && item.preco_pdv !== "") {
                precoNormalPdv = Number(item.preco_pdv);
            }

            // 🔥 Se o adicional estiver em promoção no Gestor, aplica o preço promocional padronizado
            const temPromo = item.em_promocao === true && item.preco_promocional !== undefined && item.preco_promocional !== null && !isNaN(Number(item.preco_promocional));
            const precoReal = temPromo ? Number(item.preco_promocional) : precoNormalPdv;

            let precoAdc = '';
            if (temPromo) {
                const textoNovoPreco = precoReal > 0 ? `+ R$ ${precoReal.toFixed(2).replace('.', ',')}` : 'Grátis';
                precoAdc = `
                    <div style="display:flex; align-items:center; gap:8px;">
                        ${precoNormalPdv > 0 ? `<span style="text-decoration:line-through; color:#999; font-size:0.85rem;">R$ ${precoNormalPdv.toFixed(2).replace('.', ',')}</span>` : ''}
                        <span style="color:#e91e63; font-weight:700;">${textoNovoPreco}</span>
                    </div>
                `;
            } else if (precoReal > 0) {
                precoAdc = `<span style="color:#25D366; font-weight:600;">+ R$ ${precoReal.toFixed(2).replace('.', ',')}</span>`;
            }

            const badgePromo = temPromo
                ? `<span style="background:#e91e63; color:white; font-size:0.7rem; font-weight:700; padding:2px 7px; border-radius:10px;">🔥 PROMO</span>`
                : '';

            const estiloLinha = temPromo
                ? 'display:flex; justify-content:space-between; align-items:center; padding:12px 10px; margin:4px 0; background:#fff0f5; border:1px solid #ffb2ce; border-radius:8px; cursor:pointer;'
                : 'display:flex; justify-content:space-between; align-items:center; padding:12px 0; border-bottom:1px solid #eee; cursor:pointer;';
            
            return `
            <div class="item-opcional-card" onclick="toggleOpcional(${grupo.id}, '${nomeSeguro}', ${precoReal}, '${chkId}')" 
                 style="${estiloLinha}">
                <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                    <input type="checkbox" id="${chkId}" style="width:20px; height:20px; accent-color:${temPromo ? '#e91e63' : '#022344'}; pointer-events:none;">
                    <span style="font-weight: ${temPromo ? '700' : '400'}; color: ${temPromo ? '#ad1457' : '#022344'}; font-size: 1.1rem;">${item.nome}</span>
                    ${badgePromo}
                </div>
                ${precoAdc}
            </div>`;
        }).join('');

        // 🪄 MÁGICA: Abre a primeira categoria por padrão e fecha as demais (Sanfona)
        const isOpen = indexGrupo === 0;
        const displayBody = isOpen ? 'block' : 'none';
        const bgHeader = isOpen ? '#0d4a82' : '#022344'; 
        
        const iconHtml = isOpen 
            ? `<span style="background:white; color:#022344; font-size:0.85rem; font-weight:bold; padding:4px 10px; border-radius:4px;">${textoRegra}</span>` 
            : `<span class="material-symbols-outlined" style="color:white;">arrow_drop_down</span>`;

        container.innerHTML += `
            <div id="pdv-grupo-opcoes-${grupo.id}" style="margin-bottom:10px;">
                <div class="pdv-accordion-header" onclick="toggleAccordionPDV(this)" style="background:${bgHeader}; color:white; padding:12px 15px; border-radius:6px; display:flex; justify-content:space-between; align-items:center; cursor:pointer; transition: 0.2s;">
                    <strong style="font-size: 1.1rem; font-weight: 400; display:flex; align-items:center; flex-wrap:wrap;">${grupo.nome}: ${badgeObrig}</strong>
                    <div class="grupo-icon-area">${iconHtml}</div>
                    <input type="hidden" class="grupo-limite-val" value="${textoRegra}">
                </div>
                <div class="grupo-body-pdv" style="display:${displayBody}; padding: 5px 15px 10px 15px; border: 1px solid #eee; border-top: none; border-radius: 0 0 8px 8px;">
                    ${itensHtml}
                </div>
            </div>
        `;
    });

    atualizarPrecoDinamico();
    document.getElementById('modal-opcoes').style.display = 'flex';
}

// 🪄 Controle inteligente da animação e troca do ícone/cor ao clicar na barra
window.toggleAccordionPDV = function(elementoHeader) {
    const body = elementoHeader.nextElementSibling;
    const iconArea = elementoHeader.querySelector('.grupo-icon-area');
    const textoRegra = elementoHeader.querySelector('.grupo-limite-val').value;

    if (body.style.display === 'none') {
        // ABRINDO A SANFONA
        body.style.display = 'block';
        elementoHeader.style.backgroundColor = '#0d4a82'; // 🎨 Fica claro
        iconArea.innerHTML = `<span style="background:white; color:#022344; font-size:0.85rem; font-weight:bold; padding:4px 10px; border-radius:4px;">${textoRegra}</span>`;
    } else {
        // FECHANDO A SANFONA
        body.style.display = 'none';
        elementoHeader.style.backgroundColor = '#022344'; // 🎨 Fica escuro
        iconArea.innerHTML = `<span class="material-symbols-outlined" style="color:white;">arrow_drop_down</span>`;
    }
};

function toggleOpcional(grupoId, nomeItem, preco, chkId) {
    const limiteAtual = obterLimiteDoGrupoNoProdutoPDV(grupoId);
    const chk = document.getElementById(chkId);
    const index = escolhasAtuais.findIndex(e => e.nome === nomeItem && e.grupoId === grupoId);

    if (index > -1) {
        escolhasAtuais.splice(index, 1);
        chk.checked = false;
    } else {
        const escolhasNoGrupo = escolhasAtuais.filter(e => e.grupoId === grupoId);
        if (limiteAtual === 1) {
            if (escolhasNoGrupo.length > 0) {
                const idxAnterior = escolhasAtuais.indexOf(escolhasNoGrupo[0]);
                escolhasAtuais.splice(idxAnterior, 1);
                document.querySelectorAll(`input[id^="pdv-chk-${grupoId}-"]`).forEach(c => c.checked = false);
            }
        } else if (escolhasNoGrupo.length >= limiteAtual) {
            alert(`Limite de ${limiteAtual} itens atingido para este grupo.`);
            return;
        }
        escolhasAtuais.push({ grupoId, nome: nomeItem, preco: Number(preco) });
        chk.checked = true;
    }
    atualizarPrecoDinamico();
}

function atualizarPrecoDinamico() {
    const totalOpcionais = escolhasAtuais.reduce((soma, e) => soma + Number(e.preco), 0);
    // Usa o preço calculado com o desconto!
    const precoBaseCalculado = calcularPrecoComDesconto(produtoEmSelecao);
    const totalGeral = precoBaseCalculado + totalOpcionais;
    document.getElementById('preco-dinamico').innerText = `R$ ${totalGeral.toFixed(2).replace('.', ',')}`;
}

function fecharModalOpcoes() { document.getElementById('modal-opcoes').style.display = 'none'; }

function confirmarEscolhasEAdicionar() {
    if (!validarMinimosPDV()) return;
    const nomeBase = produtoEmSelecao.nome;
    const listaAdicionais = escolhasAtuais.map(e => e.nome);
    const precoBaseCalculado = calcularPrecoComDesconto(produtoEmSelecao);
    const precoFinal = precoBaseCalculado + escolhasAtuais.reduce((soma, e) => soma + Number(e.preco), 0);
    
    // 🧠 MOTOR DO CMV: Compila Base + Complementos Escolhidos
    let custoTotalFicha = 0;
    let insumosConsolidados = [];

    try {
        let insumosBase = typeof produtoEmSelecao.insumos_json === 'string' ? JSON.parse(produtoEmSelecao.insumos_json || '[]') : (produtoEmSelecao.insumos_json || []);
        insumosBase.forEach(ins => {
            insumosConsolidados.push({ id_insumo: ins.id_insumo, qtd: ins.qtd, custo: ins.custo_unitario });
            custoTotalFicha += (ins.qtd * ins.custo_unitario);
        });
    } catch(e) {}

    escolhasAtuais.forEach(escolha => {
        const grupo = gruposGlobais.find(g => g.id === escolha.grupoId);
        if (grupo) {
            const itemBanco = grupo.itens.find(i => i.nome === escolha.nome);
            if (itemBanco && itemBanco.insumos_json) {
                try {
                    let insumosAdic = typeof itemBanco.insumos_json === 'string' ? JSON.parse(itemBanco.insumos_json || '[]') : (itemBanco.insumos_json || []);
                    insumosAdic.forEach(ins => {
                        insumosConsolidados.push({ id_insumo: ins.id_insumo, qtd: ins.qtd, custo: ins.custo_unitario });
                        custoTotalFicha += (ins.qtd * ins.custo_unitario);
                    });
                } catch(e) {}
            }
        }
    });

    adicionarAoCarrinho(nomeBase, listaAdicionais, precoFinal, custoTotalFicha, insumosConsolidados);
    fecharModalOpcoes();
}

// ==========================================
// MÓDULO DE DESCONTOS E ACRÉSCIMOS MANUAIS
// ==========================================
function pedirDesconto() {
    let valor = prompt("✏️ Digite o valor do DESCONTO GERAL em R$ (Ex: 5.50)\n(Ou deixe em branco para zerar):");
    if (valor !== null) {
        descontoGlobal = parseFloat(valor.replace(',', '.')) || 0;
        atualizarTotais();
    }
}

function pedirAcrescimo() {
    let valor = prompt("✏️ Digite o valor do ACRÉSCIMO/TAXA em R$ (Ex: 2.00)\n(Ou deixe em branco para zerar):");
    if (valor !== null) {
        acrescimoGlobal = parseFloat(valor.replace(',', '.')) || 0;
        atualizarTotais();
    }
}

function atualizarTotais() {
    totalFinalGlobal = subtotalGlobalPDV - descontoGlobal + acrescimoGlobal;
    if (totalFinalGlobal < 0) totalFinalGlobal = 0; 

    const divDesconto = document.getElementById('pdv-desconto');
    const divAcrescimo = document.getElementById('pdv-acrescimo');
    const divTotal = document.getElementById('pdv-total');

    if (divDesconto) divDesconto.innerText = `- R$ ${descontoGlobal.toFixed(2).replace('.', ',')}`;
    if (divAcrescimo) divAcrescimo.innerText = `+ R$ ${acrescimoGlobal.toFixed(2).replace('.', ',')}`;
    if (divTotal) divTotal.innerText = `R$ ${totalFinalGlobal.toFixed(2).replace('.', ',')}`;

    const checkoutTotal = document.getElementById('checkout-total');
    if (checkoutTotal) checkoutTotal.innerText = `R$ ${totalFinalGlobal.toFixed(2).replace('.', ',')}`;
    
    if (typeof calcularTroco === "function") calcularTroco(); 
}

// ==========================================
// GESTÃO DO CARRINHO (COM EDIÇÃO DE QUANTIDADE E AUTO-AGRUPAMENTO)
// ==========================================
function adicionarAoCarrinho(nomeBase, adicionais, preco, custoUnitario = 0, insumosUsados = []) {
    const prodRef = produtoEmSelecao || produtosDaNuvem.find(p => p.nome === nomeBase);
    const produtoId = prodRef ? prodRef.id : null;

    // 🧠 MÁGICA: Verifica se já existe um item exato no carrinho para agrupar!
    const itemExistente = carrinho.find(item => 
        item.nomeBase === nomeBase && 
        JSON.stringify(item.adicionais) === JSON.stringify(adicionais) && 
        item.preco === Number(preco)
    );

    if (itemExistente) {
        itemExistente.qtd += 1;
    } else {
        carrinho.push({ produtoId, nomeBase, adicionais, preco: Number(preco), qtd: 1, custo_unitario: custoUnitario, insumos: insumosUsados });
    }
    renderizarCarrinho();
}

function removerDoCarrinho(index) {
    carrinho.splice(index, 1);
    renderizarCarrinho();
}

// 👇 NOVA FUNÇÃO: Altera a quantidade direto no carrinho com trava de estoque real
function alterarQuantidade(index, delta) {
    if (delta > 0) {
        const item = carrinho[index];
        const prod = produtosDaNuvem.find(p => Number(p.id) === Number(item.produtoId) || p.nome === item.nomeBase);
        if (prod && !validarEstoquePDV(prod, delta)) {
            return; // Corta o aumento se não houver mais unidades na geladeira
        }
    }

    carrinho[index].qtd += delta;
    if (carrinho[index].qtd <= 0) {
        removerDoCarrinho(index); // Se chegar a zero, remove da lista automaticamente
    } else {
        renderizarCarrinho();
    }
}

function renderizarCarrinho() {
    const container = document.getElementById('lista-carrinho');
    if (carrinho.length === 0) {
        container.innerHTML = '<div class="carrinho-vazio">Nenhum item adicionado</div>';
        document.getElementById('pdv-subtotal').innerText = "R$ 0,00";
        subtotalGlobalPDV = 0;
        atualizarTotais(); 
        return;
    }

    container.innerHTML = '';
    let subtotal = 0;

    carrinho.forEach((item, index) => {
        const precoTotalItem = item.preco * item.qtd; // Multiplica pela quantidade
        subtotal += precoTotalItem;
        
        let htmlAdicionais = '';
        if (item.adicionais && item.adicionais.length > 0) {
            htmlAdicionais = item.adicionais.map(adc => {
                if (adc.startsWith('▶️')) { // Cabeçalho do Item do Combo
                    return `<div style="color: #e65100; font-size: 0.95rem; font-weight: 800; padding-left: 15px; margin-top: 6px; margin-bottom: 2px;">${adc}</div>`;
                }
                if (adc.startsWith('  (')) { // Mensagem de "(Sem adicionais)"
                    return `<div style="color: #999; font-size: 0.8rem; padding-left: 30px; font-style: italic;">${adc}</div>`;
                }
                // Adicional normal
                return `<div style="color: #666; font-size: 0.85rem; padding-left: 30px; margin-top: 3px;">${adc.startsWith('  +') ? adc : '+ ' + adc}</div>`;
            }).join('');
        }

        container.innerHTML += `
            <div style="display:flex; justify-content:space-between; align-items:start; padding:15px 0; border-bottom:1px dashed #ddd;">
                <div style="flex:1;">
                    <div style="display:flex; align-items: center; gap: 10px;">
                        
                        <div style="display:flex; align-items:center; background:#f0f2f5; border-radius:6px; overflow:hidden; border: 1px solid #ddd;">
                            <button onclick="alterarQuantidade(${index}, -1)" style="border:none; background:#fff; padding:4px 10px; cursor:pointer; font-weight:bold; color:#f44336; font-size: 1.1rem; transition:0.2s;">-</button>
                            <span style="font-weight:800; font-size:0.95rem; color:#333; padding:0 10px; min-width: 15px; text-align: center;">${item.qtd}</span>
                            <button onclick="alterarQuantidade(${index}, 1)" style="border:none; background:#fff; padding:4px 10px; cursor:pointer; font-weight:bold; color:#25D366; font-size: 1.1rem; transition:0.2s;">+</button>
                        </div>
                        
                        <span onclick="editarItemCarrinho(${index})" style="font-weight:700; font-size:1.1rem; line-height:1.2; color:#00bcd4; cursor:pointer; text-decoration:underline;" title="Clique para editar complementos">${item.nomeBase}</span>
                    </div>
                    ${htmlAdicionais}
                    <div style="color:#e91e63; font-weight:800; margin-top: 8px; padding-left: 30px;">R$ ${precoTotalItem.toFixed(2).replace('.', ',')}</div>
                </div>
                <button onclick="removerDoCarrinho(${index})" style="background:none; border:none; color:#f44336; cursor:pointer; font-size:1.3rem; padding:5px; transition: 0.2s;" title="Remover Item">🗑️</button>
            </div>
        `;
    });

    subtotalGlobalPDV = subtotal;
    document.getElementById('pdv-subtotal').innerText = `R$ ${subtotal.toFixed(2).replace('.', ',')}`;
    atualizarTotais(); 
}

function limparCarrinho() {
    if (confirm("Deseja limpar todo o pedido?")) {
        carrinho = [];
        descontoGlobal = 0;
        acrescimoGlobal = 0;
        renderizarCarrinho();
    }
}

// ==========================================
// SISTEMA DE COBRANÇA (CHECKOUT DIVIDIDO)
// ==========================================
let isPagamentoDividido = false;

function abrirModalCheckout() {
    if (caixaAtual.status === 'Fechado') {
        return alert("⚠️ O Caixa está FECHADO! Clique no indicador no topo da tela para abrir o caixa antes de cobrar.");
    }
    
    document.getElementById('checkout-total').innerText = `R$ ${totalFinalGlobal.toFixed(2).replace('.', ',')}`;
    isPagamentoDividido = false;
    document.getElementById('area-pagamento-2').style.display = 'none';
    document.getElementById('btn-add-pagamento').style.display = 'block';
    
    document.getElementById('checkout-metodo-1').value = '';
    document.getElementById('checkout-valor-1').value = totalFinalGlobal.toFixed(2);
    document.getElementById('checkout-valor-1').readOnly = true; 
    
    document.getElementById('checkout-recebido').value = '';
    document.getElementById('checkout-troco').innerText = 'R$ 0,00';
    document.getElementById('checkout-troco').style.color = '#25D366';
    
    document.getElementById('modal-checkout').style.display = 'flex';
    document.getElementById('checkout-telefone').value = '';
    document.getElementById('checkout-nome').value = '';
    verificarMetodoPagamento(); 
    
    setTimeout(() => {
        if(document.getElementById('checkout-metodo-1').value === 'Dinheiro'){
            document.getElementById('checkout-recebido').focus();
        }
    }, 100);
}

function fecharModalCheckout() { document.getElementById('modal-checkout').style.display = 'none'; }

function togglePagamentoDividido() {
    isPagamentoDividido = !isPagamentoDividido;
    const areaPag2 = document.getElementById('area-pagamento-2');
    const btnAdd = document.getElementById('btn-add-pagamento');
    const inputValor1 = document.getElementById('checkout-valor-1');
    
    if (isPagamentoDividido) {
        areaPag2.style.display = 'block';
        btnAdd.style.display = 'none';
        inputValor1.readOnly = false; 
        inputValor1.focus();
        inputValor1.select();
        document.getElementById('checkout-metodo-2').value = ''; // 👈 TRAVA DE SEGURANÇA
    } else {
        areaPag2.style.display = 'none';
        btnAdd.style.display = 'block';
        inputValor1.readOnly = true; 
    }
    calcularTroco();
    verificarMetodoPagamento();
}

function verificarMetodoPagamento() {
    const m1 = document.getElementById('checkout-metodo-1').value;
    const m2 = isPagamentoDividido ? document.getElementById('checkout-metodo-2').value : null;
    const areaTroco = document.getElementById('area-troco');
    
    if (m1 === 'Dinheiro' || m2 === 'Dinheiro') {
        areaTroco.style.display = 'block';
    } else {
        areaTroco.style.display = 'none';
        document.getElementById('checkout-recebido').value = ''; 
    }
    calcularTroco();
}

function calcularTroco() {
    let v1 = parseFloat(document.getElementById('checkout-valor-1').value) || 0;
    
    if (v1 > totalFinalGlobal) {
        v1 = totalFinalGlobal; 
        document.getElementById('checkout-valor-1').value = v1.toFixed(2);
    }
    
    let v2 = 0;
    if (isPagamentoDividido) {
        v2 = totalFinalGlobal - v1;
        document.getElementById('checkout-valor-2').value = v2.toFixed(2); 
    } else {
        v1 = totalFinalGlobal;
        document.getElementById('checkout-valor-1').value = v1.toFixed(2);
    }

    const m1 = document.getElementById('checkout-metodo-1').value;
    const m2 = isPagamentoDividido ? document.getElementById('checkout-metodo-2').value : null;
    
    let dinheiroEsperado = 0;
    if (m1 === 'Dinheiro') dinheiroEsperado += v1;
    if (m2 === 'Dinheiro') dinheiroEsperado += v2;

    const recebido = parseFloat(document.getElementById('checkout-recebido').value) || 0;
    const displayTroco = document.getElementById('checkout-troco');

    if (dinheiroEsperado > 0) {
        const troco = recebido - dinheiroEsperado;
        if (troco >= 0) {
            displayTroco.innerText = `R$ ${troco.toFixed(2).replace('.', ',')}`;
            displayTroco.style.color = '#25D366';
        } else {
            displayTroco.innerText = `Faltam R$ ${Math.abs(troco).toFixed(2).replace('.', ',')}`;
            displayTroco.style.color = '#f44336'; 
        }
    } else {
        displayTroco.innerText = `R$ 0,00`;
        displayTroco.style.color = '#25D366';
    }
}

async function finalizarVendaPDV() {
    if (carrinho.length === 0) return alert("Carrinho vazio!");

    const m1 = document.getElementById('checkout-metodo-1').value;
    if (!m1) return alert("⚠️ Selecione a forma de pagamento principal!"); // 👈 TRAVA DE SEGURANÇA
    
    const v1 = parseFloat(document.getElementById('checkout-valor-1').value) || 0;
    let metodoFinalTexto = m1;
    
    if (isPagamentoDividido) {
        const m2 = document.getElementById('checkout-metodo-2').value;
        if (!m2) return alert("⚠️ Selecione a segunda forma de pagamento!"); // 👈 TRAVA DE SEGURANÇA
        const v2 = parseFloat(document.getElementById('checkout-valor-2').value) || 0;
        if (v1 <= 0 || v2 <= 0) return alert("⚠️ Ambos os valores devem ser maiores que zero na divisão.");
        if (m1 === m2) return alert("⚠️ As duas formas de pagamento não podem ser iguais.");
        metodoFinalTexto = `${m1} e ${m2}`; 
    }
    
    let dinheiroEsperado = 0;
    if (m1 === 'Dinheiro') dinheiroEsperado += v1;
    if (isPagamentoDividido && document.getElementById('checkout-metodo-2').value === 'Dinheiro') {
        dinheiroEsperado += parseFloat(document.getElementById('checkout-valor-2').value);
    }

    const recebido = parseFloat(document.getElementById('checkout-recebido').value) || 0;
    let trocoComprovante = 0;

    if (dinheiroEsperado > 0) {
        if (recebido < dinheiroEsperado) {
            return alert(`⚠️ O cliente precisa entregar pelo menos R$ ${dinheiroEsperado.toFixed(2)} em dinheiro.`);
        }
        trocoComprovante = recebido - dinheiroEsperado;
    }

    const itensFormatados = carrinho.map(item => {
        let nomeCompleto = "Delivery: " + item.nomeBase;
        if (item.adicionais && item.adicionais.length > 0) {
            nomeCompleto += " (" + item.adicionais.join(', ') + ")";
        }
        return { 
            produtoId: item.produtoId || null,
            nome: nomeCompleto, 
            preco: item.preco, 
            quantidade: item.qtd,
            custo_unitario: item.custo_unitario || 0,
            insumos: item.insumos || []
        };
    });
    
    // Puxa o telefone e nome (Se não tiver, vai vazio)
    const telefoneBruto = document.getElementById('checkout-telefone').value.trim();
    const clienteTelefone = telefoneBruto ? padronizarTelefonePDV(telefoneBruto) : '';
    const clienteNome = document.getElementById('checkout-nome').value.trim() || 'Cliente Balcão';

    // 🧠 MÁGICA FINANCEIRA: Separa os valores exatos de cada método
    let pagamentosObj = { dinheiro: 0, pix: 0, cartao: 0, outros: 0 };
    function classificarMetodo(metodo, valor) {
        if (!metodo) return;
        let m = metodo.toLowerCase();
        if (m.includes('dinheiro')) pagamentosObj.dinheiro += valor;
        else if (m.includes('pix')) pagamentosObj.pix += valor;
        else if (m.includes('cartão') || m.includes('cartao')) pagamentosObj.cartao += valor;
        else pagamentosObj.outros += valor;
    }
    
    classificarMetodo(m1, v1);
    if (isPagamentoDividido) {
        const m2 = document.getElementById('checkout-metodo-2').value;
        const v2 = parseFloat(document.getElementById('checkout-valor-2').value) || 0;
        classificarMetodo(m2, v2);
    }

    const dadosDaVenda = {
        itens: JSON.stringify(itensFormatados), 
        produto_nome: "Venda Balcão", 
        valor_total: totalFinalGlobal,
        total: totalFinalGlobal,
        forma_pagamento: metodoFinalTexto, 
        status: "Concluída",
        origem: document.getElementById('checkout-origem').value,
        cliente_nome: clienteNome,
        cliente_telefone: clienteTelefone,
        pagamentos_detalhes: pagamentosObj // 👈 NOVO: Envia os valores destrinchados pro servidor
    };

    try {
        const resposta = await fetch(`${API_URL}/vendas`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(dadosDaVenda)
        });

        if (resposta.ok) {
            const querImprimir = document.getElementById('checkout-imprimir').checked;
            if (querImprimir) {
                const valorImpressao = dinheiroEsperado > 0 ? recebido : totalFinalGlobal; 
                imprimirComanda(metodoFinalTexto, valorImpressao, trocoComprovante); 
            }

            alert(`✅ Venda Finalizada!\nPagamento: ${metodoFinalTexto}\nTotal: R$ ${totalFinalGlobal.toFixed(2).replace('.', ',')}`);
            carrinho = []; 
            descontoGlobal = 0;
            acrescimoGlobal = 0;
            renderizarCarrinho(); 
            fecharModalCheckout(); 
            await carregarDadosIniciais(); // 🔄 Atualiza o estoque e esconde itens que acabaram de esgotar
        } else {
            alert("Erro ao salvar no banco de dados.");
        }
    } catch (e) {
        alert("Erro de conexão com o servidor. Verifique a internet.");
    }
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'F12') {
        e.preventDefault(); 
        abrirModalCheckout();
    }
    if (e.key === 'F9') {
        e.preventDefault();
        guardarPedidoEmEspera();
    }
    if (e.key === 'F8') {
        e.preventDefault();
        abrirModalPedidosEspera();
    }
    if (e.key === 'Escape') {
        const modalEspera = document.getElementById('modal-pedidos-espera');
        if (modalEspera && modalEspera.style.display === 'flex') {
            fecharModalPedidosEspera();
        }
    }
    if (e.key === 'Enter' && document.getElementById('modal-checkout').style.display === 'flex') {
        finalizarVendaPDV(); 
    }
});

// ==========================================
// MÓDULO DE IMPRESSÃO (ELGIN i8 - 80mm)
// ==========================================
function imprimirComanda(metodoPagamento, valorRecebido, troco) {
    const cupom = document.getElementById('cupom-impressao');
    const dataHora = new Date().toLocaleString('pt-BR');

    let itensHtml = '';
    carrinho.forEach(item => {
        const precoTotalItem = item.preco * item.qtd;
        let textoAdicionais = '';
        if (item.adicionais && item.adicionais.length > 0) {
            textoAdicionais = item.adicionais.map(adc => {
                if (adc.startsWith('▶️')) { // Destaca forte para a cozinha saber qual é o item!
                    return `<div style="font-size: 14px; font-weight: bold; margin-top: 6px; padding-left: 5px;">${adc.replace('▶️ ', '')}</div>`;
                }
                if (adc.startsWith('  (')) { 
                     return `<div style="font-size: 13px; padding-left: 15px; font-style: italic;">${adc}</div>`;
                }
                // Hífen pro adicional normal
                return `<div style="font-size: 13px; padding-left: 15px;">${adc.startsWith('  +') ? adc.replace('  +', '-') : '- ' + adc}</div>`;
            }).join('');
        }

        itensHtml += `
            <div style="margin-bottom: 10px;">
                <div style="display: flex; justify-content: space-between; font-size: 15px;">
                    <span style="font-weight: 900;">${item.qtd}x ${item.nomeBase}</span>
                    <span style="font-weight: 900;">R$ ${item.preco.toFixed(2).replace('.', ',')}</span>
                </div>
                ${textoAdicionais}
            </div>
        `;
    });

    // 👇 LÓGICA FINANCEIRA DA NOVA NOTA 👇
    let linhaDescontoHtml = '';
    if (descontoGlobal > 0) {
        linhaDescontoHtml = `<div>Desconto/Cupom = - R$ ${descontoGlobal.toFixed(2).replace('.', ',')}</div>`;
    }

    let linhaAcrescimoHtml = '';
    if (acrescimoGlobal > 0) {
        linhaAcrescimoHtml = `<div>Acréscimo/Taxa = + R$ ${acrescimoGlobal.toFixed(2).replace('.', ',')}</div>`;
    }
    // 👆 FIM DA LÓGICA 👇

    cupom.innerHTML = `
        <div style="text-align: center; margin-bottom: 15px;">
            <h2 style="margin: 0; font-size: 24px; font-weight: 900;">SORVETERIA ICESOFT</h2>
            <p style="margin: 2px 0; font-size: 14px;">Cupom Não Fiscal</p>
            <p style="margin: 2px 0; font-size: 14px;">${dataHora}</p>
        </div>
        
        <div style="margin-bottom: 10px; font-size: 15px;">
            <strong>📦 Itens do Pedido:</strong>
        </div>

        <div style="border-top: 2px dashed #000; border-bottom: 2px dashed #000; padding: 10px 0; margin-bottom: 10px;">
            ${itensHtml}
        </div>
        
        <!-- 👇 RODAPÉ FINANCEIRO ATUALIZADO 👇 -->
        <div style="text-align: right; font-size: 15px; margin-bottom: 10px; line-height: 1.4;">
            <div>Total do Pedido = R$ ${subtotalGlobalPDV.toFixed(2).replace('.',',')}</div>
            ${linhaAcrescimoHtml}
            ${linhaDescontoHtml}
            <div style="font-size: 18px; font-weight: bold; margin-top: 6px;">Valor a Pagar = R$ ${totalFinalGlobal.toFixed(2).replace('.',',')}</div>
        </div>
        <!-- 👆 FIM DO RODAPÉ FINANCEIRO 👆 -->
        
        <div style="margin-bottom: 10px; font-size: 15px; border-top: 2px dashed black; padding-top: 10px;">
            <strong>PAGAMENTO:</strong><br> 
            <span style="font-size: 16px; font-weight: bold;">${metodoPagamento}</span><br>
            ${metodoPagamento.includes('Dinheiro') ? `
            <span style="font-size: 14px;">Recebido: R$ ${valorRecebido.toFixed(2).replace('.',',')}</span><br>
            <span style="font-size: 14px;">Troco: R$ ${troco.toFixed(2).replace('.',',')}</span>
            ` : ''}
        </div>
        <div style="text-align: center; margin-top: 20px; font-size: 12px;">
            <p style="margin: 2px 0;">Obrigado pela preferência!</p>
            <p style="margin: 2px 0;">-- Icesoft Sistema PDV --</p>
        </div>
    `;

    cupom.style.display = 'block';
    window.print();
    cupom.style.display = 'none';
}

// ==========================================
// DEMAIS CÓDIGOS (Caixa, Mesas, Delivery) Mantidos perfeitamente
// ==========================================
let tipoMovimentacaoAtual = ''; 

async function verificarStatusCaixa() {
    try {
        const resposta = await fetch(`${API_URL}/caixa/status`);
        caixaAtual = await resposta.json();
        
        const bolinha = document.getElementById('dot-caixa');
        const texto = document.getElementById('texto-status-caixa');
        
        if (caixaAtual.status === 'Aberto') {
            bolinha.style.backgroundColor = '#25D366';
            texto.innerText = `Caixa Aberto`;
        } else {
            bolinha.style.backgroundColor = '#f44336';
            texto.innerText = `Caixa Fechado`;
        }
    } catch (e) { console.error("Erro ao verificar caixa:", e); }
}

function abrirPainelCaixa() {
    const container = document.getElementById('conteudo-modal-caixa');
    
    if (caixaAtual.status === 'Fechado') {
        container.innerHTML = `
            <h2 style="color:#333; margin-top:0;">🔑 Abrir Caixa</h2>
            <p style="color:#666; font-size:0.95rem; margin-bottom: 20px;">Informe o Fundo de Caixa (Troco Inicial) para iniciar as vendas.</p>
            <div style="background:#f9f9f9; padding:15px; border-radius:8px; margin-bottom:20px; border: 1px solid #eee;">
                <label style="color:#555; font-weight:600; font-size:1rem;">Valor em Dinheiro (R$)</label>
                <input type="number" id="input-valor-caixa" class="input-padrao" placeholder="Ex: 100.00" style="width:100%; margin-top:10px; font-size:1.5rem; text-align: center; padding: 10px; border: 1px solid #ccc; border-radius: 8px;">
            </div>
            <div style="display: flex; gap: 10px;">
                <button onclick="document.getElementById('modal-caixa').style.display='none'" style="flex: 1; padding: 12px; font-size: 1rem; border: 1px solid #ccc; background: #f0f0f0; border-radius: 8px; cursor: pointer;">Cancelar</button>
                <button onclick="processarCaixa('abrir')" style="flex: 2; padding: 12px; font-size: 1.1rem; background-color: #25D366; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold;">ABRIR CAIXA</button>
            </div>
        `;
    } else {
        const dataAbertura = new Date(caixaAtual.data_abertura).toLocaleString('pt-BR');
        container.innerHTML = `
            <h2 style="color:#333; margin-top:0;">💵 Gerenciar Caixa</h2>
            <p style="color:#666; font-size:0.85rem; margin-bottom: 20px;">Aberto em: ${dataAbertura}</p>
            <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 20px;">
                <button onclick="abrirModalMovimentacao('Suprimento')" style="padding: 15px; font-size: 1.1rem; background-color: #2196F3; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold;">➕ Suprimento (Entrada)</button>
                <button onclick="abrirModalMovimentacao('Sangria')" style="padding: 15px; font-size: 1.1rem; background-color: #FF9800; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold;">➖ Sangria (Retirada)</button>
            </div>
            <hr style="border: 0; border-top: 1px solid #eee; margin-bottom: 20px;">
            <button onclick="abrirTelaFechamento()" style="width: 100%; padding: 15px; font-size: 1.1rem; background-color: #f44336; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold;">🔒 INICIAR FECHAMENTO</button>
            <button onclick="document.getElementById('modal-caixa').style.display='none'" style="width: 100%; padding: 12px; margin-top: 10px; font-size: 1rem; border: 1px solid #ccc; background: #f0f0f0; border-radius: 8px; cursor: pointer;">Voltar</button>
        `;
    }
    document.getElementById('modal-caixa').style.display = 'flex';
}

async function abrirTelaFechamento() {
    const container = document.getElementById('conteudo-modal-caixa');
    container.innerHTML = `<div style="text-align: center; padding: 30px;"><h2 style="color:#333; margin-bottom: 10px;">⏳ Calculando...</h2><p style="color: #666;">Buscando vendas e movimentações no servidor.</p></div>`;

    try {
        const res = await fetch(`${API_URL}/caixa/resumo/${caixaAtual.id}`);
        const resumo = await res.json();
        if (!res.ok) throw new Error(resumo.erro || "Falha ao calcular resumo");

        window.esperadoAtual = resumo.esperado; 

        container.innerHTML = `
            <h2 style="color:#333; margin-top:0; border-bottom: 2px solid #eee; padding-bottom: 10px;">Conferência de Caixa</h2>
            <div style="text-align: left; margin-bottom: 20px; font-size: 0.95rem; color: #555;">
                <div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>Abertura de Caixa (+)</span><span style="color: #25D366; font-weight: bold;">R$ ${resumo.fundo.toFixed(2).replace('.', ',')}</span></div>
                <div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>Vendas em Dinheiro (+)</span><span style="color: #25D366; font-weight: bold;">R$ ${resumo.vendas_dinheiro.toFixed(2).replace('.', ',')}</span></div>
                <div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>Reforços/Suprimento (+)</span><span style="color: #2196F3; font-weight: bold;">R$ ${resumo.suprimentos.toFixed(2).replace('.', ',')}</span></div>
                <div style="display: flex; justify-content: space-between; padding: 5px 0;"><span>Retiradas/Sangrias (-)</span><span style="color: #f44336; font-weight: bold;">R$ ${resumo.sangrias.toFixed(2).replace('.', ',')}</span></div>
                <hr style="border: 0; border-top: 1px dashed #ccc; margin: 10px 0;">
                <div style="display: flex; justify-content: space-between; padding: 5px 0; font-size: 1.1rem; color: #333;"><strong>Esperado na Gaveta</strong><strong>R$ ${resumo.esperado.toFixed(2).replace('.', ',')}</strong></div>
            </div>
            <div style="background:#f9f9f9; padding:15px; border-radius:8px; margin-bottom:10px; border: 1px solid #ccc;">
                <label style="color:#333; font-weight:700; font-size:1rem;">Dinheiro Real na Gaveta</label>
                <input type="number" id="input-valor-caixa" class="input-padrao" placeholder="Ex: 150.00" style="width:100%; margin-top:10px; font-size:1.5rem; text-align: center; padding: 10px; border: 1px solid #00bcd4; border-radius: 8px; font-weight: bold;" onkeyup="calcularDiferencaCaixa()" onchange="calcularDiferencaCaixa()">
            </div>
            <div id="area-diferenca" style="margin-bottom: 20px; font-size: 1.1rem; font-weight: bold; height: 25px;"></div>
            <div style="display: flex; gap: 10px;">
                <button onclick="abrirPainelCaixa()" style="flex: 1; padding: 12px; font-size: 1rem; border: 1px solid #ccc; background: #f0f0f0; border-radius: 8px; cursor: pointer;">Voltar</button>
                <button onclick="processarCaixa('fechar')" style="flex: 2; padding: 12px; font-size: 1rem; background-color: #f44336; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold;">🔒 CONFIRMAR</button>
            </div>
        `;
    } catch(e) {
        container.innerHTML = `
            <div style="text-align: center; padding: 20px;">
                <h2 style="color: #f44336; margin-top: 0;">❌ Ops! Erro</h2>
                <p style="color: #555;">Falha ao calcular os valores.<br><span style="font-size: 0.8rem; color: #f44336; font-weight:bold;">${e.message}</span></p>
                <button onclick="abrirPainelCaixa()" style="margin-top: 15px; width: 100%; padding: 12px; border-radius: 8px; border: 1px solid #ccc; background: #f0f0f0; cursor: pointer; font-weight: bold;">Tentar Novamente</button>
            </div>
        `;
    }
}

async function processarCaixa(acao) {
    const valor = parseFloat(document.getElementById('input-valor-caixa').value) || 0;
    try {
        if (acao === 'abrir') {
            await fetch(`${API_URL}/caixa/abrir`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ valor_inicial: valor })
            });
            alert(`✅ Caixa ABERTO! Fundo: R$ ${valor.toFixed(2)}`);
        } else if (acao === 'fechar') {
            if(!confirm("Atenção: Conferiu os valores? O caixa será fechado definitivamente.")) return;
            await fetch(`${API_URL}/caixa/fechar/${caixaAtual.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ valor_informado: valor, valor_sistema: window.esperadoAtual }) 
            });
            alert(`🔒 Caixa FECHADO com sucesso!`);
        }
        document.getElementById('modal-caixa').style.display = 'none';
        await verificarStatusCaixa(); 
    } catch (e) { alert("❌ Erro ao comunicar com o servidor."); }
}

function calcularDiferencaCaixa() {
    const valorInformado = parseFloat(document.getElementById('input-valor-caixa').value);
    const divDiferenca = document.getElementById('area-diferenca');
    
    if (isNaN(valorInformado)) { divDiferenca.innerHTML = ""; return; }
    const esperado = window.esperadoAtual || 0;
    const diferenca = valorInformado - esperado;

    if (Math.abs(diferenca) < 0.01) { 
        divDiferenca.innerHTML = `<span style="color: #25D366;">✅ Bateu! Nenhuma diferença.</span>`;
    } else if (diferenca < 0) {
        divDiferenca.innerHTML = `<span style="color: #f44336;">⚠️ Quebra (Falta): - R$ ${Math.abs(diferenca).toFixed(2).replace('.', ',')}</span>`;
    } else {
        divDiferenca.innerHTML = `<span style="color: #2196F3;">⚠️ Sobra: + R$ ${diferenca.toFixed(2).replace('.', ',')}</span>`;
    }
}

function abrirModalMovimentacao(tipo) {
    tipoMovimentacaoAtual = tipo;
    document.getElementById('titulo-movimentacao').innerText = `Registrar ${tipo}`;
    document.getElementById('input-valor-mov').value = '';
    document.getElementById('input-motivo-mov').value = '';
    
    // 👇 Preenche a lista de categorias do Yampa dinamicamente (Receita ou Despesa)
    const selectCat = document.getElementById('input-categoria-mov');
    if (selectCat) {
        selectCat.innerHTML = '<option value="">🔄 Movimentação Interna (Oculta no DRE)</option>';
        
        const tipoFin = tipo === 'Sangria' ? 'Despesa' : 'Receita';
        const catFiltradas = categoriasPlanosDeContas.filter(c => c.tipo === tipoFin);
        
        const nomesDRE = {
            'receita_bruta': '1 - Receitas Operacionais', 'deducoes': '2 - Custos Tributários',
            'cmv': '3 - Custos Variáveis (CMV)', 'despesas_operacionais': '4 - Despesas Operacionais',
            'despesas_vendas': '5 - Despesas Comerciais', 'investimentos': '6 - Investimentos',
            'despesas_financeiras': '7 - Despesas Financeiras', 'distribuicao_lucros': '8 - Distribuição de Lucros',
            'nao_operacional': '9 - Saídas Não Operacionais', 'aporte_capital': '10 - Outras Receitas / Aportes',
            'movimentacao_interna': '11 - Movimentações Internas'
        };

        const agrupadas = {};
        catFiltradas.forEach(c => {
            if(!agrupadas[c.dre_ref]) agrupadas[c.dre_ref] = [];
            agrupadas[c.dre_ref].push(c);
        });

        let indexPaiContador = 1;
        Object.keys(agrupadas).forEach((dre_ref) => {
            const nomePai = nomesDRE[dre_ref] || dre_ref;
            let optgroup = `<optgroup label="${nomePai}">`;
            
            agrupadas[dre_ref].forEach((cat, indexFilho) => {
                const numeroBadge = `${indexPaiContador}.${indexFilho + 1}`;
                optgroup += `<option value="${cat.id}">[${numeroBadge}] ${cat.nome}</option>`;
            });
            
            optgroup += `</optgroup>`;
            selectCat.innerHTML += optgroup;
            indexPaiContador++;
        });
    }

    document.getElementById('btn-salvar-mov').style.backgroundColor = (tipo === 'Sangria') ? '#FF9800' : '#2196F3';
    document.getElementById('modal-movimentacao').style.display = 'flex';
}

async function salvarMovimentacao() {
    const valor = parseFloat(document.getElementById('input-valor-mov').value);
    const motivo = document.getElementById('input-motivo-mov').value;
    const catSelect = document.getElementById('input-categoria-mov');
    const categoria_id = catSelect ? catSelect.value : null; // 👈 Pega a categoria
    
    if (!valor || valor <= 0) return alert("Digite um valor válido!");
    if (!motivo) return alert("Informe o motivo da movimentação!");

    try {
        const resposta = await fetch(`${API_URL}/caixa/movimentacao`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ caixa_id: caixaAtual.id, tipo: tipoMovimentacaoAtual, valor: valor, motivo: motivo, categoria_id: categoria_id }) // 👈 Envia pro servidor
        });
        if (resposta.ok) {
            alert(`✅ ${tipoMovimentacaoAtual} de R$ ${valor.toFixed(2)} registrada!`);
            document.getElementById('modal-movimentacao').style.display = 'none';
        } else alert("Erro ao registrar no banco de dados.");
    } catch (e) { alert("Erro de conexão com o servidor."); }
}

async function verificarStatusLoja() {
    try {
        const res = await fetch(`${API_URL}/loja/status`);
        if (res.ok) {
            const dados = await res.json();
            const checkbox = document.getElementById('toggle-delivery');
            if (checkbox) checkbox.checked = (dados.status === 'aberto');
        }
    } catch (e) { console.log("Aguardando servidor carregar status..."); }
}

async function carregarStatusLoja() { await verificarStatusLoja(); }

async function alterarStatusLoja() {
    const checkbox = document.getElementById('toggle-delivery');
    const novoStatus = checkbox.checked ? 'aberto' : 'fechado';
    try {
        if (checkbox.parentElement) checkbox.parentElement.style.opacity = '0.5';
        await fetch(`${API_URL}/loja/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: novoStatus })
        });
        if (checkbox.parentElement) setTimeout(() => checkbox.parentElement.style.opacity = '1', 500);
    } catch(e) {
        alert("🔌 Erro ao ligar/desligar a loja. Verifique a internet.");
        checkbox.checked = !checkbox.checked; 
    }
}

function mostrarAvisoFlutuante(mensagem, cor) {
    const avisoAntigo = document.getElementById('aviso-toast');
    if (avisoAntigo) avisoAntigo.remove();
    const div = document.createElement('div');
    div.id = 'aviso-toast';
    div.innerText = mensagem;
    div.style.cssText = `position: fixed; top: 20px; right: 20px; background: ${cor}; color: white; padding: 15px 25px; border-radius: 8px; font-weight: bold; z-index: 9999; box-shadow: 0 4px 15px rgba(0,0,0,0.2); transition: opacity 0.5s ease-out;`;
    document.body.appendChild(div);
    setTimeout(() => { div.style.opacity = '0'; }, 3000);
    setTimeout(() => { div.remove(); }, 3500);
}

window.addEventListener('DOMContentLoaded', () => {
    verificarStatusLoja();
    setInterval(verificarStatusLoja, 30000);
});

async function abrirModalTransferirMesa() {
    if (carrinho.length === 0) return alert("⚠️ O carrinho está vazio! Adicione itens antes de transferir.");
    document.getElementById('modal-transferir-mesa').style.display = 'flex';
    const grid = document.getElementById('grid-mesas-livres');
    grid.innerHTML = '<p style="grid-column: 1 / -1; text-align: center; color: #666;">Buscando mesas livres...</p>';

    try {
        const resposta = await fetch(`${API_URL}/mesas`);
        const mesasOcupadas = await resposta.json();
        const numerosOcupados = mesasOcupadas.map(m => m.numero);
        
        grid.innerHTML = '';
        let temMesaLivre = false;

        for (let i = 1; i <= 15; i++) {
            const numeroFormatado = String(i).padStart(2, '0');
            if (!numerosOcupados.includes(numeroFormatado)) {
                temMesaLivre = true;
                grid.innerHTML += `
                    <button onclick="transferirParaMesa('${numeroFormatado}')" style="background: #e0f7fa; border: 1px solid #00bcd4; color: #00838f; padding: 15px 10px; border-radius: 8px; font-weight: bold; font-size: 1.1rem; cursor: pointer; transition: 0.2s;">
                        Mesa ${numeroFormatado}
                    </button>`;
            }
        }
        if (!temMesaLivre) grid.innerHTML = '<p style="grid-column: 1 / -1; text-align: center; color: #f44336; font-weight: bold;">Todas as 15 mesas estão ocupadas no momento!</p>';
    } catch (e) { grid.innerHTML = '<p style="grid-column: 1 / -1; text-align: center; color: red;">Erro ao buscar mesas.</p>'; }
}

function fecharModalTransferirMesa() { document.getElementById('modal-transferir-mesa').style.display = 'none'; }

async function transferirParaMesa(numeroMesa) {
    const itensParaMesa = carrinho.map(item => {
        const listaAdicionais = item.adicionais || [];
        const nomeCompleto = listaAdicionais.length > 0 ? `${item.nomeBase} (${listaAdicionais.join(', ')})` : item.nomeBase;
        return { produtoId: item.produtoId || null, nomeBase: item.nomeBase, adicionais: listaAdicionais, nome: nomeCompleto, preco: item.preco, quantidade: item.qtd };
    });

    try {
        const resposta = await fetch(`${API_URL}/mesas`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ numero: numeroMesa, itens: itensParaMesa })
        });
        if (resposta.ok) {
            mostrarAvisoFlutuante(`✅ Pedido transferido para a Mesa ${numeroMesa}!`, "#4CAF50");
            carrinho = []; descontoGlobal = 0; acrescimoGlobal = 0; renderizarCarrinho(); fecharModalTransferirMesa();
        } else alert("Erro ao transferir pedido para a mesa.");
    } catch (e) { alert("Erro de conexão. Verifique a internet."); }
}

// ==========================================
// ABRIR O MODAL E LIMPAR OS CAMPOS (INCLUINDO A TAXA)
// ==========================================
function abrirModalDeliveryPDV() {
    if (carrinho.length === 0) return alert("⚠️ Adicione produtos ao carrinho antes de lançar o Delivery!");
    document.getElementById('pdv-cliente-telefone').value = '';
    document.getElementById('pdv-cliente-nome').value = '';
    document.getElementById('pdv-cliente-bairro').value = '';
    document.getElementById('pdv-cliente-rua').value = '';
    document.getElementById('pdv-cliente-numero').value = '';
    document.getElementById('pdv-cliente-complemento').value = '';
    document.getElementById('pdv-cliente-troco').value = '';
    document.getElementById('pdv-taxa-entrega').value = ''; // 👈 NOVO: Limpando a taxa
    document.getElementById('badge-crm-pdv').style.display = 'none';
    document.getElementById('modal-delivery-pdv').style.display = 'flex';
}

function fecharModalDeliveryPDV() { document.getElementById('modal-delivery-pdv').style.display = 'none'; }

document.getElementById('pdv-cliente-telefone').addEventListener('input', function (e) {
    let x = e.target.value.replace(/\D/g, '').match(/(\d{0,2})(\d{0,5})(\d{0,4})/);
    e.target.value = !x[2] ? x[1] : '(' + x[1] + ') ' + x[2] + (x[3] ? '-' + x[3] : '');

    if (e.target.value.length === 15) {
        buscarDadosClientePDV(e.target.value);
    } else {
        document.getElementById('badge-crm-pdv').style.display = 'none';
    }
});

async function buscarDadosClientePDV(telefoneFormatado) {
    const badge = document.getElementById('badge-crm-pdv');
    badge.innerText = '⏳ Buscando...';
    badge.style.background = '#FF9800';
    badge.style.display = 'inline-block';

    try {
        const cracha = localStorage.getItem('icesoft_token');
        const res = await fetch(`${API_URL}/vendas`, {
            headers: { 'Authorization': `Bearer ${cracha}` }
        });
        const vendas = await res.json();
        const compras = vendas.filter(v => v.cliente_telefone === telefoneFormatado);

        if(compras.length > 0) {
            const ultimo = compras.reduce((max, p) => p.id > max.id ? p : max, compras[0]);
            document.getElementById('pdv-cliente-nome').value = ultimo.cliente_nome || '';

            const endereco = ultimo.cliente_endereco || '';
            if(endereco && !endereco.includes('Retirada')) {
                let partes = endereco.split(' - ');
                let bairroSalvo = partes.pop().trim();
                document.getElementById('pdv-cliente-bairro').value = bairroSalvo;

                if (partes.length > 0) {
                    let ruaNum = partes[0].split(',');
                    document.getElementById('pdv-cliente-rua').value = ruaNum[0] ? ruaNum[0].trim() : '';
                    document.getElementById('pdv-cliente-numero').value = ruaNum[1] ? ruaNum[1].trim() : '';
                    let comp = partes.length > 1 ? partes.slice(1).join(' - ').trim() : '';
                    document.getElementById('pdv-cliente-complemento').value = comp;
                }
            }
            badge.innerText = '✅ Cliente Encontrado';
            badge.style.background = '#25D366';
        } else {
            badge.style.display = 'none';
        }
    } catch(e) { badge.style.display = 'none'; }
}

function padronizarTelefonePDV(numeroBruto) {
    let limpo = numeroBruto.replace(/\D/g, ''); 
    if (limpo.startsWith('55') && limpo.length > 11) limpo = limpo.substring(2); 
    if (limpo.length === 11) return `(${limpo.substring(0,2)}) ${limpo.substring(2,7)}-${limpo.substring(7,11)}`;
    if (limpo.length === 10) return `(${limpo.substring(0,2)}) ${limpo.substring(2,6)}-${limpo.substring(6,10)}`;
    return numeroBruto; 
}

// ==========================================
// FINALIZAR O PEDIDO SOMANDO A TAXA
// ==========================================
async function finalizarDeliveryPDV() {
    const btnSalvar = document.querySelector('#modal-delivery-pdv button[onclick="finalizarDeliveryPDV()"]');
    const telefoneBruto = document.getElementById('pdv-cliente-telefone').value.trim();
    if (!telefoneBruto) return alert("O número de WhatsApp é obrigatório!");
    
    const telefone = padronizarTelefonePDV(telefoneBruto);
    const nome = document.getElementById('pdv-cliente-nome').value.trim() || "Cliente Balcão/Telefone";
    const bairro = document.getElementById('pdv-cliente-bairro').value.trim();
    const rua = document.getElementById('pdv-cliente-rua').value.trim();
    const numero = document.getElementById('pdv-cliente-numero').value.trim();
    const complemento = document.getElementById('pdv-cliente-complemento').value.trim();
    
    let enderecoCompleto = "Retirada na Loja";
    if (rua && numero && bairro) enderecoCompleto = `${rua}, ${numero} ${complemento ? '- ' + complemento : ''} - ${bairro}`;

    let pagamento = document.getElementById('pdv-forma-pagamento').value;
    if (!pagamento) return alert("⚠️ Selecione a forma de pagamento do Delivery!"); // 👈 TRAVA DE SEGURANÇA
    
    const troco = document.getElementById('pdv-cliente-troco').value.trim();
    if (pagamento === 'Dinheiro' && troco) pagamento += ` (Troco para ${troco})`;

    // 👇 NOVO: Lendo a taxa de entrega digitada
    const taxaInput = document.getElementById('pdv-taxa-entrega').value.replace(',', '.');
    const taxaEntrega = parseFloat(taxaInput) || 0;

    // 👇 NOVO: Somando a taxa ao total do pedido
    let totalCobranca = totalFinalGlobal + taxaEntrega;
    
    const itensFormatados = carrinho.map(item => {
        let nomeCompleto = "Delivery: " + item.nomeBase;
        if (item.adicionais && item.adicionais.length > 0) {
            nomeCompleto += " (" + item.adicionais.join(', ') + ")";
        }
        return { 
            produtoId: item.produtoId || null,
            nome: nomeCompleto, 
            preco: item.preco, 
            quantidade: item.qtd,
            custo_unitario: item.custo_unitario || 0,
            insumos: item.insumos || []
        };
    });

    // 👇 NOVO: Inserindo a taxa de entrega como um item para aparecer na cozinha e no Kanban
    if (taxaEntrega > 0) {
        itensFormatados.push({ nome: "🛵 Taxa de Entrega", preco: taxaEntrega });
    }

    btnSalvar.innerText = 'Enviando...';
    btnSalvar.disabled = true;

    try {
        const res = await fetch(`${API_URL}/vendas`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                itens: JSON.stringify(itensFormatados),
                produto_nome: "Pedido Lançado via PDV",
                valor_total: totalCobranca,
                total: totalCobranca,
                forma_pagamento: pagamento,
                status: "Pendente Delivery", 
                cliente_nome: nome,
                cliente_telefone: telefone,
                cliente_endereco: enderecoCompleto,
                origem: document.getElementById('pdv-origem-delivery').value,
                observacoes: "Lançado internamente pelo PDV"
            })
        });

        if (res.ok) {
            fecharModalDeliveryPDV();
            alert("✅ Pedido de Delivery enviado para a cozinha com sucesso!");
            carrinho = [];
            descontoGlobal = 0;
            acrescimoGlobal = 0;
            renderizarCarrinho(); 
            await carregarDadosIniciais(); // 🔄 Atualiza o estoque na tela do PDV imediatamente 
        } else {
            alert("❌ Erro ao enviar pedido. Verifique a conexão.");
        }
    } catch (e) {
        alert("❌ Erro de rede ao conectar com o servidor.");
    } finally {
        btnSalvar.innerText = '🚀 Enviar p/ Cozinha';
        btnSalvar.disabled = false;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const barraCategorias = document.getElementById('barra-categorias');
    if (barraCategorias) {
        barraCategorias.addEventListener('wheel', (evento) => {
            if (evento.deltaY !== 0) {
                evento.preventDefault();
                barraCategorias.scrollLeft += evento.deltaY * 2; 
            }
        });
    }
});

// ==========================================
// 🔍 PESQUISA RÁPIDA DE PRODUTOS (INTELIGENTE) - PDV
// ==========================================
function pesquisarProdutoPDV() {
    const input = document.getElementById('input-busca-pdv');
    const termo = input.value.toLowerCase();
    
    // 🧠 MÁGICA INTELIGENTE: Se começar a digitar, muda pra "Todos" para pesquisar na loja inteira!
    if (termo.length > 0 && categoriaAtiva !== 'Todos') {
        categoriaAtiva = 'Todos';
        renderizarBotoesCategoria();
        filtrarE_RenderizarProdutos();
        input.focus(); // Mantém o cursor piscando para o caixa não perder o ritmo
    }
    
    // 🎯 Acha os cards de produtos do PDV
    const todosProdutosNaTela = document.querySelectorAll('[onclick^="verificarAdicao("]');
    
    todosProdutosNaTela.forEach(cardProduto => {
        const textoCard = cardProduto.innerText.toLowerCase();
        
        if (textoCard.includes(termo)) {
            cardProduto.style.display = ''; 
        } else {
            cardProduto.style.display = 'none'; 
        }
    });
}

// Função para buscar mesas ativas e atualizar o ícone no menu lateral
async function atualizarBadgeMesasGlobal() {
    try {
        // Usa a sua API da Icesoft para verificar
        const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';
        const resposta = await fetch(`${API_URL}/mesas`);
        const mesasAbertas = await resposta.json();
        
        const badge = document.getElementById('mesas-notification-badge');
        if (badge) {
            if (mesasAbertas.length > 0) {
                badge.textContent = mesasAbertas.length;
                badge.style.display = 'flex';
            } else {
                badge.style.display = 'none';
            }
        }
    } catch (e) {
        console.log("Aviso: Não foi possível checar as mesas abertas para o menu.", e);
    }
}

// ==========================================
// MÁSCARA E AUTOPREENCHIMENTO DO CRM NO PDV
// ==========================================
const inputTelCheckout = document.getElementById('checkout-telefone');
if(inputTelCheckout) {
    inputTelCheckout.addEventListener('input', function (e) {
        let limpo = e.target.value.replace(/\D/g, '');
        if (limpo.startsWith('55') && limpo.length >= 12) limpo = limpo.substring(2);
        
        let x = limpo.match(/(\d{0,2})(\d{0,5})(\d{0,4})/);
        e.target.value = !x[2] ? x[1] : '(' + x[1] + ') ' + x[2] + (x[3] ? '-' + x[3] : '');
        
        // Se bater 15 caracteres exatos, busca no banco se já conhecemos o cliente!
        if (e.target.value.length === 15) {
            buscarNomeClienteCheckout(e.target.value);
        }
    });
}

async function buscarNomeClienteCheckout(telefoneFormatado) {
    try {
        const cracha = localStorage.getItem('icesoft_token');
        const res = await fetch(`${API_URL}/vendas`, {
            headers: { 'Authorization': `Bearer ${cracha}` }
        });
        const vendas = await res.json();
        const compras = vendas.filter(v => v.cliente_telefone === telefoneFormatado);

        if(compras.length > 0) {
            const ultimo = compras.reduce((max, p) => p.id > max.id ? p : max, compras[0]);
            if(ultimo.cliente_nome) {
                document.getElementById('checkout-nome').value = ultimo.cliente_nome;
            }
        }
    } catch(e) { console.error("Erro na busca de cliente no checkout", e); }
}

// ==========================================
// REEDIÇÃO DE COMPLEMENTOS DO CARRINHO (CORRIGIDO)
// ==========================================
function editarItemCarrinho(index) {
    const itemNoCarrinho = carrinho[index];
    const produtoOriginal = produtosDaNuvem.find(p => p.nome === itemNoCarrinho.nomeBase);
    
    if (!produtoOriginal) {
        alert("Não foi possível reconfigurar este produto.");
        return;
    }

    // 1. Abre o modal com os dados do produto original avisando que é modo edição (true)
    verificarAdicao(produtoOriginal.id, true);

    // 2. Aguarda o modal desenhar na tela (150ms)
    setTimeout(() => {
        // 3. Transforma o botão "Inserir" em "Salvar Alteração"
        const btnConfirmar = document.getElementById('btn-confirmar-opcoes');
        if (btnConfirmar) {
            btnConfirmar.setAttribute('onclick', `salvarEdicaoCarrinho(${index})`);
            btnConfirmar.innerText = "💾 Salvar Alterações";
            btnConfirmar.style.backgroundColor = "#2196F3"; // Azul para destacar
        }

        // 4. Marca os complementos simulando o clique do operador do caixa
        if (itemNoCarrinho.adicionais && itemNoCarrinho.adicionais.length > 0) {
            itemNoCarrinho.adicionais.forEach(nomeAdicional => {
                const todosCards = document.querySelectorAll('.item-opcional-card');
                todosCards.forEach(card => {
                    const spanNome = card.querySelector('span');
                    if (spanNome && spanNome.innerText.trim() === nomeAdicional) {
                        card.click(); // Faz a mágica de clicar e somar o preço!
                    }
                });
            });
        }
    }, 150);
}

function salvarEdicaoCarrinho(index) {
    if (!validarMinimosPDV()) return;
    const precoBaseCalculado = calcularPrecoComDesconto(produtoEmSelecao);
    const precoFinal = precoBaseCalculado + escolhasAtuais.reduce((soma, e) => soma + Number(e.preco), 0);

    let novosAdicionais = [];
    
    // Verifica se o item editado é um Combo para reconstruir as divisórias
    if (produtoEmSelecao.is_combo === true || produtoEmSelecao.is_combo === 'true') {
        let comboItens = [];
        try { comboItens = typeof produtoEmSelecao.combo_itens === 'string' ? JSON.parse(produtoEmSelecao.combo_itens) : produtoEmSelecao.combo_itens; } catch(e){}

        comboItens.forEach((itemCombo, indexFilho) => {
            const produtoFilho = produtosDaNuvem.find(p => p.id === itemCombo.produto_id);
            if (!produtoFilho) return;

            for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
                const tituloItem = itemCombo.quantidade > 1 ? `${produtoFilho.nome} (${qtd}/${itemCombo.quantidade})` : produtoFilho.nome;
                const prefixSecao = `${indexFilho}_${qtd}_`;
                const escolhasDesteFilho = escolhasAtuais.filter(e => e.secaoId && e.secaoId.startsWith(prefixSecao));
                
                novosAdicionais.push(`▶️ [${tituloItem}]`);
                if (escolhasDesteFilho.length > 0) {
                    escolhasDesteFilho.forEach(e => novosAdicionais.push(`  + ${e.nome}`));
                } else {
                    novosAdicionais.push(`  (Sem adicionais)`);
                }
            }
        });
    } else {
        novosAdicionais = escolhasAtuais.map(e => e.nome);
    }

    carrinho[index].adicionais = novosAdicionais;
    carrinho[index].preco = precoFinal;

    fecharModalOpcoes();
    renderizarCarrinho();
}

// ==========================================
// FUNÇÃO PARA LIMPAR COMPLETAMENTE O CARRINHO
// ==========================================
function limparCarrinhoCompleto() {
    // Pede confirmação para o caixa não apagar sem querer
    if (confirm("⚠️ Tem certeza que deseja limpar todo o carrinho e começar um novo pedido?")) {
        carrinho = [];          // Esvazia a lista de itens
        descontoGlobal = 0;     // Zera descontos
        acrescimoGlobal = 0;    // Zera acréscimos
        subtotalGlobalPDV = 0;  // Zera o subtotal
        totalFinalGlobal = 0;   // Zera o total final
        
        // Se houver campos de cupom ou observações no seu PDV, limpamos eles aqui também:
        const inputDesconto = document.getElementById('pdv-desconto');
        const inputAcrescimo = document.getElementById('pdv-acrescimo');
        if (inputDesconto) inputDesconto.value = '';
        if (inputAcrescimo) inputAcrescimo.value = '';

        // Atualiza o visual do carrinho para mostrar "Nenhum item adicionado" e recalcula os totais
        renderizarCarrinho();
    }
}

// ==========================================
// 📦 MOTOR DE DESEMPACOTAMENTO DE COMBOS
// ==========================================
function abrirModalCombo(produtoCombo) {
    produtoEmSelecao = produtoCombo;
    escolhasAtuais = [];
    
    // Configura o botão verde para Salvar Combo
    const btnConfirmar = document.getElementById('btn-confirmar-opcoes');
    if (btnConfirmar) {
        btnConfirmar.setAttribute('onclick', 'confirmarEscolhasCombo()');
        btnConfirmar.innerText = "Confirmar Combo";
        btnConfirmar.style.backgroundColor = "#00e676";
    }

    // Título do Modal
    document.getElementById('detalhes-produto-topo').innerHTML = `
        <h2 style="margin:0; color:#022344; font-size: 1.5rem; font-weight: 800;">📦 ${produtoCombo.nome}</h2>
        <p style="color:#ff9800; font-size:0.85rem; margin:0; font-weight: bold;">Monte os itens do seu combo abaixo:</p>
    `;

    const container = document.getElementById('container-grupos-opcoes');
    container.innerHTML = '';
    
    let comboItens = [];
    try { comboItens = typeof produtoCombo.combo_itens === 'string' ? JSON.parse(produtoCombo.combo_itens || '[]') : (produtoCombo.combo_itens || []); } catch(e) {}

    let indexGlobalGrupos = 0; 

    // Lê a caixa do combo e puxa os filhos
    comboItens.forEach((itemCombo, indexFilho) => {
        const produtoFilho = produtosDaNuvem.find(p => p.id === itemCombo.produto_id);
        if (!produtoFilho) return;

        // Se o combo tiver "2x Açaí", ele repete a tela de adicionais 2 vezes!
        for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
            const tituloItem = itemCombo.quantidade > 1 ? `${produtoFilho.nome} (${qtd} de ${itemCombo.quantidade})` : produtoFilho.nome;
            
            // Cabeçalho Laranja dividindo os itens
            container.innerHTML += `
                <div style="background: #fff3e0; border-left: 4px solid #ff9800; padding: 10px 15px; margin: 15px 0 5px 0; font-weight: bold; color: #e65100; border-radius: 4px;">
                    ▶️ ${tituloItem.toUpperCase()}
                </div>
            `;

            if (!produtoFilho.grupos_ids || produtoFilho.grupos_ids.length === 0) {
                container.innerHTML += `<p style="padding: 0 15px; color: #777; font-size: 0.85rem; font-style: italic;">(Nenhum adicional para este item)</p>`;
                continue;
            }

            const gruposDoFilho = produtoFilho.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);

            gruposDoFilho.forEach((grupo) => {
                // 🔥 Sobe os adicionais em promoção para o topo nos Combos também
                const itensAtivos = (grupo.itens || [])
                    .filter(item => item.ativo !== false)
                    .sort((a, b) => (b.em_promocao === true ? 1 : 0) - (a.em_promocao === true ? 1 : 0));
                if (itensAtivos.length === 0) return;
                
                // Isolamos o limite de escolhas para não dar conflito (ex: Cobertura do açaí vs Cobertura do brownie)
                const secaoId = `${indexFilho}_${qtd}_${grupo.id}`; 
                const limiteAtual = obterLimiteDoGrupoNoProdutoPDV(grupo.id, produtoFilho);
                const minimoAtual = obterMinimoDoGrupoNoProdutoPDV(grupo.id, produtoFilho);
                const textoRegra = formatarRegraGrupoPDV(minimoAtual, limiteAtual);
                const badgeObrig = minimoAtual > 0
                    ? `<span style="background:#ef4444; color:white; font-size:0.7rem; font-weight:700; padding:2px 7px; border-radius:10px; margin-left:8px;">Obrigatório</span>`
                    : `<span style="background:rgba(255,255,255,0.2); color:white; font-size:0.7rem; font-weight:600; padding:2px 7px; border-radius:10px; margin-left:8px;">Opcional</span>`;

                let itensHtml = itensAtivos.map((item, idx) => {
                    const chkId = `pdv-chk-${secaoId}-${idx}`;
                    const nomeSeguro = item.nome.replace(/'/g, "\\'");

                    let precoNormalPdv = Number(item.preco) || 0;
                    if (item.preco_pdv !== undefined && item.preco_pdv !== null && item.preco_pdv !== "") {
                        precoNormalPdv = Number(item.preco_pdv);
                    }

                    const temPromo = item.em_promocao === true && item.preco_promocional !== undefined && item.preco_promocional !== null && !isNaN(Number(item.preco_promocional));
                    const precoReal = temPromo ? Number(item.preco_promocional) : precoNormalPdv;

                    let precoAdc = '';
                    if (temPromo) {
                        const textoNovoPreco = precoReal > 0 ? `+ R$ ${precoReal.toFixed(2).replace('.', ',')}` : 'Grátis';
                        precoAdc = `
                            <div style="display:flex; align-items:center; gap:8px;">
                                ${precoNormalPdv > 0 ? `<span style="text-decoration:line-through; color:#999; font-size:0.85rem;">R$ ${precoNormalPdv.toFixed(2).replace('.', ',')}</span>` : ''}
                                <span style="color:#e91e63; font-weight:700;">${textoNovoPreco}</span>
                            </div>
                        `;
                    } else if (precoReal > 0) {
                        precoAdc = `<span style="color:#25D366; font-weight:600;">+ R$ ${precoReal.toFixed(2).replace('.', ',')}</span>`;
                    }

                    const badgePromo = temPromo
                        ? `<span style="background:#e91e63; color:white; font-size:0.7rem; font-weight:700; padding:2px 7px; border-radius:10px;">🔥 PROMO</span>`
                        : '';

                    const estiloLinha = temPromo
                        ? 'display:flex; justify-content:space-between; align-items:center; padding:12px 10px; margin:4px 0; background:#fff0f5; border:1px solid #ffb2ce; border-radius:8px; cursor:pointer;'
                        : 'display:flex; justify-content:space-between; align-items:center; padding:12px 0; border-bottom:1px solid #eee; cursor:pointer;';
                    
                    return `
                    <div class="item-opcional-card" onclick="toggleOpcionalCombo('${secaoId}', '${nomeSeguro}', ${precoReal}, '${chkId}', ${limiteAtual})" 
                         style="${estiloLinha}">
                        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                            <input type="checkbox" id="${chkId}" style="width:20px; height:20px; accent-color:${temPromo ? '#e91e63' : '#022344'}; pointer-events:none;">
                            <span style="font-weight: ${temPromo ? '700' : '400'}; color: ${temPromo ? '#ad1457' : '#022344'}; font-size: 1.1rem;">${item.nome}</span>
                            ${badgePromo}
                        </div>
                        ${precoAdc}
                    </div>`;
                }).join('');

                const isOpen = (indexGlobalGrupos === 0);
                const displayBody = isOpen ? 'block' : 'none';
                const bgHeader = isOpen ? '#0d4a82' : '#022344'; 
                const iconHtml = isOpen ? `<span style="background:white; color:#022344; font-size:0.85rem; font-weight:bold; padding:4px 10px; border-radius:4px;">${textoRegra}</span>` : `<span class="material-symbols-outlined" style="color:white;">arrow_drop_down</span>`;

                container.innerHTML += `
                    <div id="pdv-grupo-opcoes-${secaoId}" style="margin-bottom:10px; margin-left: 10px;">
                        <div class="pdv-accordion-header" onclick="toggleAccordionPDV(this)" style="background:${bgHeader}; color:white; padding:12px 15px; border-radius:6px; display:flex; justify-content:space-between; align-items:center; cursor:pointer; transition: 0.2s;">
                            <strong style="font-size: 1.1rem; font-weight: 400; display:flex; align-items:center; flex-wrap:wrap;">${grupo.nome}: ${badgeObrig}</strong>
                            <div class="grupo-icon-area">${iconHtml}</div>
                            <input type="hidden" class="grupo-limite-val" value="${textoRegra}">
                        </div>
                        <div class="grupo-body-pdv" style="display:${displayBody}; padding: 5px 15px 10px 15px; border: 1px solid #eee; border-top: none; border-radius: 0 0 8px 8px;">
                            ${itensHtml}
                        </div>
                    </div>
                `;
                indexGlobalGrupos++;
            });
        }
    });

    atualizarPrecoDinamicoCombo();
    document.getElementById('modal-opcoes').style.display = 'flex';
}

function toggleOpcionalCombo(secaoId, nomeItem, preco, chkId, limiteGrupo) {
    const chk = document.getElementById(chkId);
    const index = escolhasAtuais.findIndex(e => e.nome === nomeItem && e.secaoId === secaoId);

    if (index > -1) {
        escolhasAtuais.splice(index, 1);
        chk.checked = false;
    } else {
        const escolhasNoGrupo = escolhasAtuais.filter(e => e.secaoId === secaoId);
        if (limiteGrupo === 1) {
            if (escolhasNoGrupo.length > 0) {
                const idxAnterior = escolhasAtuais.indexOf(escolhasNoGrupo[0]);
                escolhasAtuais.splice(idxAnterior, 1);
                document.querySelectorAll(`input[id^="pdv-chk-${secaoId}-"]`).forEach(c => c.checked = false);
            }
        } else if (escolhasNoGrupo.length >= limiteGrupo) {
            alert(`Limite atingido para este grupo.`);
            return;
        }
        escolhasAtuais.push({ secaoId, nome: nomeItem, preco: Number(preco) });
        chk.checked = true;
    }
    atualizarPrecoDinamicoCombo();
}

function atualizarPrecoDinamicoCombo() {
    const totalOpcionais = escolhasAtuais.reduce((soma, e) => soma + Number(e.preco), 0);
    const precoBaseCalculado = calcularPrecoComDesconto(produtoEmSelecao);
    const totalGeral = precoBaseCalculado + totalOpcionais;
    document.getElementById('preco-dinamico').innerText = `R$ ${totalGeral.toFixed(2).replace('.', ',')}`;
}

function confirmarEscolhasCombo() {
    if (!validarMinimosPDV()) return;
    const nomeBase = produtoEmSelecao.nome;
    const precoBaseCalculado = calcularPrecoComDesconto(produtoEmSelecao);
    const precoFinal = precoBaseCalculado + escolhasAtuais.reduce((soma, e) => soma + Number(e.preco), 0);
    
    let listaAdicionais = [];
    let custoTotalFicha = 0;
    let insumosConsolidados = [];

    // Baixa o CMV do Combo Principal
    try {
        let insumosBase = typeof produtoEmSelecao.insumos_json === 'string' ? JSON.parse(produtoEmSelecao.insumos_json || '[]') : (produtoEmSelecao.insumos_json || []);
        insumosBase.forEach(ins => { insumosConsolidados.push(ins); custoTotalFicha += (ins.qtd * ins.custo_unitario); });
    } catch(e) {}

    let comboItens = [];
    try { comboItens = typeof produtoEmSelecao.combo_itens === 'string' ? JSON.parse(produtoEmSelecao.combo_itens) : produtoEmSelecao.combo_itens; } catch(e){}

    comboItens.forEach((itemCombo, indexFilho) => {
        const produtoFilho = produtosDaNuvem.find(p => p.id === itemCombo.produto_id);
        if (!produtoFilho) return;

        for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
            // Baixa o CMV dos Filhos do Combo
            try {
                let insumosFilho = typeof produtoFilho.insumos_json === 'string' ? JSON.parse(produtoFilho.insumos_json || '[]') : (produtoFilho.insumos_json || []);
                insumosFilho.forEach(ins => { insumosConsolidados.push(ins); custoTotalFicha += (ins.qtd * ins.custo_unitario); });
            } catch(e) {}
            
            const tituloItem = itemCombo.quantidade > 1 ? `${produtoFilho.nome} (${qtd}/${itemCombo.quantidade})` : produtoFilho.nome;
            const prefixSecao = `${indexFilho}_${qtd}_`;
            const escolhasDesteFilho = escolhasAtuais.filter(e => e.secaoId.startsWith(prefixSecao));
            
            // 📌 O PULO DO GATO: Cria as divisórias visuais para o Carrinho e Impressora!
            listaAdicionais.push(`▶️ [${tituloItem}]`);
            
            if (escolhasDesteFilho.length > 0) {
                escolhasDesteFilho.forEach(e => {
                    listaAdicionais.push(`  + ${e.nome}`);
                    
                    // Baixa o CMV dos Adicionais Escolhidos
                    const grupoIdOriginal = Number(e.secaoId.split('_')[2]);
                    const grupo = gruposGlobais.find(g => g.id === grupoIdOriginal);
                    if (grupo) {
                        const itemBanco = grupo.itens.find(i => i.nome === e.nome);
                        if (itemBanco && itemBanco.insumos_json) {
                            try {
                                let insumosAdic = typeof itemBanco.insumos_json === 'string' ? JSON.parse(itemBanco.insumos_json || '[]') : (itemBanco.insumos_json || []);
                                insumosAdic.forEach(ins => { insumosConsolidados.push(ins); custoTotalFicha += (ins.qtd * ins.custo_unitario); });
                            } catch(e) {}
                        }
                    }
                });
            } else {
                listaAdicionais.push(`  (Sem adicionais)`);
            }
        }
    });

    adicionarAoCarrinho(nomeBase, listaAdicionais, precoFinal, custoTotalFicha, insumosConsolidados);
    fecharModalOpcoes();
}

// ==========================================
// ⏸️ MÓDULO DE PEDIDOS EM ESPERA (FILA RÁPIDA)
// ==========================================
const CHAVE_PEDIDOS_ESPERA = 'icesoft_pdv_pedidos_espera';
let pedidosEmEspera = [];

function escaparHtmlPDV(texto) {
    return String(texto || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function carregarPedidosEmEspera() {
    try {
        const salvo = localStorage.getItem(CHAVE_PEDIDOS_ESPERA);
        pedidosEmEspera = salvo ? JSON.parse(salvo) : [];
        if (!Array.isArray(pedidosEmEspera)) pedidosEmEspera = [];
    } catch (e) {
        pedidosEmEspera = [];
    }
    atualizarBadgePedidosEspera();
}

function salvarPedidosEmEspera() {
    localStorage.setItem(CHAVE_PEDIDOS_ESPERA, JSON.stringify(pedidosEmEspera));
    atualizarBadgePedidosEspera();
}

function atualizarBadgePedidosEspera() {
    const badge = document.getElementById('badge-pedidos-espera');
    const btn = document.getElementById('btn-abrir-espera');
    if (!badge || !btn) return;

    badge.innerText = pedidosEmEspera.length;
    if (pedidosEmEspera.length > 0) {
        btn.style.background = '#e65100';
        badge.style.background = 'white';
        badge.style.color = '#e65100';
    } else {
        btn.style.background = '#022344';
        badge.style.background = 'rgba(255,255,255,0.2)';
        badge.style.color = 'white';
    }
}

function guardarPedidoEmEspera(nomeAutomatico = null) {
    if (carrinho.length === 0) {
        return mostrarAvisoFlutuante("⚠️ O carrinho está vazio!", "#FF9800");
    }

    let identificacao = nomeAutomatico;
    if (identificacao === null) {
        identificacao = prompt(
            "⏸️ GUARDAR PEDIDO EM ESPERA\n\nDigite um nome ou referência rápida (Ex: Maria, Camisa azul)\n(Ou aperte OK em branco para salvar automaticamente):"
        );
        if (identificacao === null) return; // Operador cancelou
    }

    const numeroPadrao = pedidosEmEspera.length + 1;
    const nomeFinal = identificacao.trim() || `Espera #${numeroPadrao}`;
    const horaAtual = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    const pedidoPausado = {
        id: Date.now(),
        identificacao: nomeFinal,
        hora: horaAtual,
        itens: JSON.parse(JSON.stringify(carrinho)),
        desconto: descontoGlobal,
        acrescimo: acrescimoGlobal,
        total: totalFinalGlobal
    };

    pedidosEmEspera.unshift(pedidoPausado);
    salvarPedidosEmEspera();

    // Limpa o caixa atual para atender o próximo cliente na hora
    carrinho = [];
    descontoGlobal = 0;
    acrescimoGlobal = 0;
    renderizarCarrinho();

    mostrarAvisoFlutuante(`⏸️ Pedido "${nomeFinal}" guardado na espera!`, "#ff9800");
}

function abrirModalPedidosEspera() {
    renderizarListaPedidosEspera();
    document.getElementById('modal-pedidos-espera').style.display = 'flex';
}

function fecharModalPedidosEspera() {
    document.getElementById('modal-pedidos-espera').style.display = 'none';
}

function renderizarListaPedidosEspera() {
    const container = document.getElementById('lista-pedidos-espera');
    if (!container) return;

    if (pedidosEmEspera.length === 0) {
        container.innerHTML = `
            <div style="text-align: center; padding: 35px 15px; color: #888;">
                <div style="font-size: 2rem; margin-bottom: 8px;">📋</div>
                <strong>Nenhum pedido em espera no momento.</strong>
                <p style="font-size: 0.85rem; margin-top: 6px;">Use o botão <strong>Guardar (F9)</strong> quando precisar pausar uma venda para atender outro cliente.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = pedidosEmEspera.map(p => {
        const qtdItens = (p.itens || []).reduce((soma, it) => soma + (Number(it.qtd) || 1), 0);
        const resumoItens = (p.itens || [])
            .map(it => `${it.qtd}x ${escaparHtmlPDV(it.nomeBase)}`)
            .join(', ');

        return `
            <div style="border: 1px solid #ffe082; background: #fffdf5; border-radius: 10px; padding: 14px; display: flex; justify-content: space-between; align-items: center; gap: 12px;">
                <div style="flex: 1; min-width: 0;">
                    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
                        <strong style="color: #022344; font-size: 1.05rem;">${escaparHtmlPDV(p.identificacao)}</strong>
                        <span style="background: #ffe082; color: #7a4f01; font-size: 0.75rem; font-weight: 700; padding: 2px 7px; border-radius: 10px;">🕒 ${p.hora}</span>
                        <span style="color: #666; font-size: 0.8rem;">(${qtdItens} ${qtdItens === 1 ? 'item' : 'itens'})</span>
                    </div>
                    <div style="font-size: 0.85rem; color: #555; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 6px;" title="${resumoItens}">
                        ${resumoItens}
                    </div>
                    <div style="color: #e91e63; font-weight: 800; font-size: 1.05rem;">
                        R$ ${Number(p.total || 0).toFixed(2).replace('.', ',')}
                    </div>
                </div>
                <div style="display: flex; flex-direction: column; gap: 6px; flex-shrink: 0;">
                    <button onclick="retomarPedidoEspera(${p.id})" style="background: #25D366; color: white; border: none; padding: 9px 14px; border-radius: 7px; font-weight: 700; cursor: pointer; font-size: 0.9rem;">
                        ▶️ Retomar
                    </button>
                    <button onclick="excluirPedidoEspera(${p.id})" style="background: white; color: #f44336; border: 1px solid #ffcdd2; padding: 6px 10px; border-radius: 7px; font-weight: 600; cursor: pointer; font-size: 0.8rem;">
                        🗑️ Descartar
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function retomarPedidoEspera(id) {
    const index = pedidosEmEspera.findIndex(p => p.id === id);
    if (index === -1) return;

    // 🛡️ Proteção: se já existir outro pedido sendo montado no caixa, oferece guardar antes
    if (carrinho.length > 0) {
        const querGuardarAtual = confirm(
            "⚠️ Já existe um pedido em andamento no carrinho.\n\nDeseja GUARDAR o pedido atual na lista de espera antes de retomar este?"
        );
        if (!querGuardarAtual) return;
        guardarPedidoEmEspera(`Pausado (${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })})`);
    }

    // Reencontra o índice caso o pedido atual tenha entrado no topo da lista
    const indexAtualizado = pedidosEmEspera.findIndex(p => p.id === id);
    if (indexAtualizado === -1) return;

    const [pedido] = pedidosEmEspera.splice(indexAtualizado, 1);
    salvarPedidosEmEspera();

    carrinho = JSON.parse(JSON.stringify(pedido.itens || []));
    descontoGlobal = Number(pedido.desconto) || 0;
    acrescimoGlobal = Number(pedido.acrescimo) || 0;

    fecharModalPedidosEspera();
    renderizarCarrinho();

    // 📦 Checagem rápida de estoque para evitar vender algo que esgotou enquanto estava pausado
    const alertasEstoque = [];
    carrinho.forEach(item => {
        if (!item.produtoId) return;
        const prodAtual = produtosDaNuvem.find(p => Number(p.id) === Number(item.produtoId));
        if (!prodAtual) {
            alertasEstoque.push(`• ${item.nomeBase} (esgotado ou desativado)`);
        } else if (prodAtual.controlar_estoque === true && Number(item.qtd) > Number(prodAtual.estoque || 0)) {
            alertasEstoque.push(`• ${item.nomeBase} (pedido tem ${item.qtd}, mas restam ${prodAtual.estoque} no estoque)`);
        }
    });

    if (alertasEstoque.length > 0) {
        alert(`⚠️ Atenção ao estoque dos itens retomados:\n\n${alertasEstoque.join('\n')}`);
    }

    mostrarAvisoFlutuante(`▶️ Pedido "${pedido.identificacao}" retomado no caixa!`, "#25D366");
}

function excluirPedidoEspera(id) {
    const pedido = pedidosEmEspera.find(p => p.id === id);
    if (!pedido) return;
    if (!confirm(`Deseja descartar o pedido "${pedido.identificacao}" da lista de espera?`)) return;

    pedidosEmEspera = pedidosEmEspera.filter(p => p.id !== id);
    salvarPedidosEmEspera();
    renderizarListaPedidosEspera();
}