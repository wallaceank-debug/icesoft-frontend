const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';

let mesasAbertas = [];
let produtosNuvem = [];
let categoriasGlobais = [];
let gruposGlobais = []; // NOVA MEMÓRIA: Adicionais

// Memória do Modal de Lançamento
let mesaEmEdicao = null;
let idMesaEmAdicao = null; // NOVO: Lembra se estamos apenas adicionando itens em uma mesa existente
let carrinhoLancamento = [];
let categoriaAtivaMesa = 'Todos';

// Memória dos Adicionais
let produtoEmSelecaoMesa = null;
let escolhasAtuaisMesa = [];

window.onload = async () => {
    await carregarCardapio(); 
    await carregarMesas();
    // 🛡️ O CRM agora consulta as vendas antigas dinamicamente, eliminando o erro 401 da inicialização!

    // 🖱️ MÁGICA DO SCROLL: Transforma a rolagem vertical do mouse em horizontal
    const scrollCategorias = document.getElementById('categorias-mesa');
    if (scrollCategorias) {
        scrollCategorias.addEventListener('wheel', (evento) => {
            evento.preventDefault(); // Trava a tela para ela não descer junto
            scrollCategorias.scrollLeft += evento.deltaY * 1.5; // O 1.5 deixa a rolagem um pouco mais rápida e suave!
        });
    }
};

async function carregarCardapio() {
    try {
        // AGORA PUXA OS PRODUTOS, CATEGORIAS E GRUPOS JUNTOS
        const [resProd, resCat, resGrupos] = await Promise.all([
            fetch(`${API_URL}/produtos`),
            fetch(`${API_URL}/categorias`),
            fetch(`${API_URL}/grupos`)
        ]);
        const todosProdutos = await resProd.json();
        const todosGrupos = await resGrupos.json();
        categoriasGlobais = await resCat.json();
        
        produtosNuvem = todosProdutos.filter(p => {
            // 1. Esconde se estiver inativo ou com estoque zerado
            if (p.ativo === false) return false;
            if (p.controlar_estoque === true && (Number(p.estoque) || 0) <= 0) return false;

            // 2. Se for um Combo, verifica se todos os produtos que fazem parte dele têm estoque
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
    } catch (e) {
        console.error("Erro ao carregar cardápio:", e);
    }
}

async function carregarMesas() {
    try {
        const cracha = localStorage.getItem('icesoft_token');
        const resposta = await fetch(`${API_URL}/mesas`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${cracha}` }
        });
        
        if (resposta.status === 401 || resposta.status === 403) {
             window.location.href = '../login/index.html';
             return;
        }

        mesasAbertas = await resposta.json();
        renderizarGrade();
        updateMesasNotificationBadge(mesasAbertas.length);

    } catch (e) {
        document.getElementById('container-mesas').innerHTML = '<p style="color: red;">Erro ao conectar com o servidor.</p>';
    }
}

function renderizarGrade() {
    const container = document.getElementById('container-mesas');
    container.innerHTML = '';
    const TOTAL_MESAS = 15; 

    for (let i = 1; i <= TOTAL_MESAS; i++) {
        const numeroMesa = String(i).padStart(2, '0'); 
        const mesaOcupada = mesasAbertas.find(m => m.numero === numeroMesa);

        if (mesaOcupada) {
            let totalMesa = 0;
            const itens = mesaOcupada.itens || [];
            itens.forEach(item => totalMesa += Number(item.preco));

            // 🛡️ CORREÇÃO: white-space: nowrap adicionado para impedir quebra de linha. Fonte padronizada em 1.6rem.
            container.innerHTML += `
                <div class="mesa-card mesa-ocupada" style="position: relative; padding: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between;">
                    <div onclick="abrirMesaOcupada(${mesaOcupada.id})" style="padding: 15px; flex: 1; cursor: pointer; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center;">
                        <h2 style="margin: 0; font-size: 1.6rem; color: #022344; white-space: nowrap;">Mesa ${numeroMesa}</h2>
                        <p style="margin: 8px 0 0 0; font-weight: bold; color: #333; font-size: 1.1rem;">R$ ${totalMesa.toFixed(2).replace('.', ',')}</p>
                        <p style="margin: 2px 0 0 0; font-size: 0.85rem; color: #666;">${itens.length} itens</p>
                    </div>
                    <button onclick="event.stopPropagation(); abrirAdicaoMesa(${mesaOcupada.id}, '${numeroMesa}')" style="background: #00e676; color: white; border: none; width: 100%; padding: 10px; font-size: 1.6rem; font-weight: bold; cursor: pointer; line-height: 1; transition: 0.2s;">+</button>
                </div>
            `;
        } else {
            // 🛡️ CORREÇÃO: O cartão de mesa livre agora herda a mesma estrutura Flexbox de centralização da mesa ocupada.
            container.innerHTML += `
                <div class="mesa-card mesa-livre" onclick="abrirNovaMesa('${numeroMesa}')" style="padding: 15px; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; align-items: center; min-height: 130px;">
                    <h2 style="margin: 0; font-size: 1.6rem; color: #022344; white-space: nowrap;">Mesa ${numeroMesa}</h2>
                    <p style="margin: 8px 0 0 0; color: #888; font-size: 0.95rem;">Livre</p>
                </div>
            `;
        }
    }
}

function abrirModalNovaMesa() {
    let numero = prompt("Digite o número da mesa ou comanda:");
    if (numero) abrirNovaMesa(numero.padStart(2, '0'));
}

// ==========================================
// LÓGICA DO MINI-PDV (MODAL DE LANÇAMENTO)
// ==========================================

function abrirNovaMesa(numero) {
    mesaEmEdicao = numero;
    idMesaEmAdicao = null; // Informa ao sistema que é uma mesa NOVA
    carrinhoLancamento = [];
    categoriaAtivaMesa = 'Todos';
    
    document.getElementById('titulo-modal-mesa').innerText = `Lançando na Mesa ${numero}`;
    document.getElementById('modal-lancamento').style.display = 'flex';

    renderizarCategoriasMesa();
    filtrarProdutosMesa();
    renderizarCarrinhoMesa();
}

function abrirAdicaoMesa(id, numero) {
    mesaEmEdicao = numero;
    idMesaEmAdicao = id; // Informa ao sistema que a mesa JÁ EXISTE
    carrinhoLancamento = []; // Começa com o carrinho vazio só para os itens novos
    categoriaAtivaMesa = 'Todos';

    document.getElementById('titulo-modal-mesa').innerText = `Adicionando à Mesa ${numero}`;
    document.getElementById('modal-lancamento').style.display = 'flex';

    renderizarCategoriasMesa();
    filtrarProdutosMesa();
    renderizarCarrinhoMesa();
}

function fecharModalLancamento() {
    document.getElementById('modal-lancamento').style.display = 'none';
    mesaEmEdicao = null;
}

function renderizarCategoriasMesa() {
    const nav = document.getElementById('categorias-mesa');
    nav.innerHTML = '';
    
    // Aproveita as classes "categoria-btn" e "ativo" do nosso novo Design System
    const classeTodos = categoriaAtivaMesa === 'Todos' ? 'ativo' : '';
    nav.innerHTML += `<button class="categoria-btn ${classeTodos}" onclick="mudarCategoriaMesa('Todos')">Todos</button>`;

    categoriasGlobais.forEach(cat => {
        const classeAtivo = cat.nome === categoriaAtivaMesa ? 'ativo' : '';
        nav.innerHTML += `<button class="categoria-btn ${classeAtivo}" onclick="mudarCategoriaMesa('${cat.nome}')">${cat.nome}</button>`;
    });
}

function mudarCategoriaMesa(cat) {
    categoriaAtivaMesa = cat;
    renderizarCategoriasMesa();
    filtrarProdutosMesa();
}

function filtrarProdutosMesa() {
    const container = document.getElementById('produtos-mesa');
    container.innerHTML = '';
    
    let lista = produtosNuvem;
    if (categoriaAtivaMesa !== 'Todos') {
        lista = produtosNuvem.filter(p => (p.categoria || "Outros") === categoriaAtivaMesa);
    }

    if(lista.length === 0) {
        container.innerHTML = '<p style="padding: 20px; opacity: 0.7;">Nenhum produto encontrado nesta categoria.</p>';
        return;
    }

    lista.forEach(p => {
        const temAdicional = p.grupos_ids && p.grupos_ids.length > 0;
        
        // O famoso ícone vazado com ancoragem absoluta que criamos no PDV
        const iconAdicional = temAdicional ? `<span class="material-symbols-outlined icon-add-bottom" title="Contém Adicionais">add_circle</span>` : '';

        // 🚀 MÁGICA DA VELOCIDADE: Layout compacto em blocos (Sem fotos)
        container.innerHTML += `
            <div class="pdv-card" onclick="verificarAdicaoMesa(${p.id})">
                <div class="pdv-nome-area">
                    <div class="pdv-nome">${p.nome}</div>
                </div>
                <div style="margin-top: 4px;">
                    <div class="pdv-preco">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</div>
                </div>
                ${iconAdicional}
            </div>
        `;
    });
}

// ==========================================
// MÓDULO DE ADICIONAIS NAS MESAS
// ==========================================

// 📦 AUDITOR DE ESTOQUE NAS MESAS (SOMA CARRINHO ATUAL + TODAS AS MESAS ABERTAS)
function contarUsoProdutoNasMesas(idProdutoAlvo) {
    let totalEmUso = 0;
    const prodAlvoObj = produtosNuvem.find(p => Number(p.id) === Number(idProdutoAlvo));
    const nomeAlvoLimpo = prodAlvoObj ? prodAlvoObj.nome.toLowerCase().trim() : '';

    const somarListaDeItens = (lista) => {
        (lista || []).forEach(item => {
            const qtdItem = Number(item.quantidade || item.qtd) || 1;
            const nomeItemBase = (item.nomeBase || item.nome || '').split('(')[0].toLowerCase().trim();

            // 1. Verifica se é o próprio produto (por ID ou pelo nome base)
            if (Number(item.produtoId) === Number(idProdutoAlvo) || (nomeAlvoLimpo && nomeItemBase === nomeAlvoLimpo)) {
                totalEmUso += qtdItem;
            }

            // 2. Verifica se o item lançado é um Combo que contém o produto alvo
            const prodRef = produtosNuvem.find(p => Number(p.id) === Number(item.produtoId) || p.nome.toLowerCase().trim() === nomeItemBase);
            if (prodRef && (prodRef.is_combo === true || prodRef.is_combo === 'true')) {
                let filhos = [];
                try { filhos = typeof prodRef.combo_itens === 'string' ? JSON.parse(prodRef.combo_itens || '[]') : (prodRef.combo_itens || []); } catch(e) {}
                filhos.forEach(f => {
                    if (Number(f.produto_id) === Number(idProdutoAlvo)) {
                        totalEmUso += (Number(f.quantidade) || 1) * qtdItem;
                    }
                });
            }
        });
    };

    // Soma o que está sendo lançado agora + o que já está nas mesas abertas
    somarListaDeItens(carrinhoLancamento);
    mesasAbertas.forEach(m => somarListaDeItens(m.itens));

    return totalEmUso;
}

function validarEstoqueMesa(produto, qtdParaAdicionar = 1) {
    if (!produto) return false;

    // 1. Verifica o estoque do próprio produto
    if (produto.controlar_estoque === true) {
        const estoqueTotal = Number(produto.estoque) || 0;
        const jaEmUso = contarUsoProdutoNasMesas(produto.id);
        if (jaEmUso + qtdParaAdicionar > estoqueTotal) {
            alert(`⚠️ Estoque limite atingido!\nTemos apenas ${estoqueTotal} unidade(s) de "${produto.nome}" no estoque (já contando o que está reservado nas mesas abertas).`);
            return false;
        }
    }

    // 2. Se for Combo, verifica o estoque de cada produto filho
    if (produto.is_combo === true || produto.is_combo === 'true') {
        let filhos = [];
        try { filhos = typeof produto.combo_itens === 'string' ? JSON.parse(produto.combo_itens || '[]') : (produto.combo_itens || []); } catch(e) {}
        
        for (let f of filhos) {
            const prodFilho = produtosNuvem.find(p => Number(p.id) === Number(f.produto_id));
            if (prodFilho && prodFilho.controlar_estoque === true) {
                const estoqueFilho = Number(prodFilho.estoque) || 0;
                const jaEmUsoFilho = contarUsoProdutoNasMesas(prodFilho.id);
                const qtdNecessaria = (Number(f.quantidade) || 1) * qtdParaAdicionar;
                
                if (jaEmUsoFilho + qtdNecessaria > estoqueFilho) {
                    alert(`⚠️ Estoque insuficiente do item "${prodFilho.nome}" para lançar este combo (Restam ${estoqueFilho} un. no total).`);
                    return false;
                }
            }
        }
    }

    return true;
}

function verificarAdicaoMesa(id) {
    const produtoOriginal = produtosNuvem.find(p => p.id === id);
    if (!produtoOriginal) return;

    // 🛑 Trava de estoque antes de adicionar na mesa
    if (!validarEstoqueMesa(produtoOriginal, 1)) return;

    // 🛡️ Criamos uma cópia segura para podermos mudar o nome e o preço do item sem afetar o cardápio base na memória
    let produtoAdicionado = JSON.parse(JSON.stringify(produtoOriginal));

    // 🍔 CÉREBRO DOS COMBOS NAS MESAS
    if (produtoAdicionado.is_combo === true || produtoAdicionado.is_combo === 'true') {
        abrirModalComboMesa(produtoAdicionado);
        return;
    }
    
    const nomeMinusculo = produtoAdicionado.nome.toLowerCase();

    // ⚖️ INTELIGÊNCIA DA BALANÇA: Detecta se é venda por peso
    if (nomeMinusculo.includes('kg') || nomeMinusculo.includes('kilo') || nomeMinusculo.includes('quilo') || nomeMinusculo.includes('peso')) {
        const pesoDigitado = prompt(`⚖️ BALANÇA: ${produtoAdicionado.nome}\nO valor do Quilo (1kg) é R$ ${Number(produtoAdicionado.preco).toFixed(2).replace('.', ',')}.\n\nDigite a quantidade pesada:\n(Ex: 250 para gramas ou 0.25 para Kg)`);
        
        if (!pesoDigitado) return; // Operador cancelou

        let pesoTransformado = parseFloat(pesoDigitado.replace(',', '.'));
        
        if (isNaN(pesoTransformado) || pesoTransformado <= 0) {
            alert("⚠️ Valor inválido. A adição foi cancelada.");
            return;
        }

        // Mágica: Se o operador digitar '250', o sistema entende que são gramas e converte pra 0.25kg automaticamente
        if (pesoTransformado >= 10) {
            pesoTransformado = pesoTransformado / 1000;
        }

        // Refaz o preço e o nome do produto com o peso exato e o valor fracionado
        produtoAdicionado.preco = Number(produtoOriginal.preco) * pesoTransformado;
        produtoAdicionado.nome = `${produtoOriginal.nome} (${(pesoTransformado * 1000).toFixed(0)}g)`;
    }

    // O fluxo continua: Se não tem adicionais, vai direto pro carrinho com o novo preço
    if (!produtoAdicionado.grupos_ids || produtoAdicionado.grupos_ids.length === 0) {
        adicionarAoCarrinhoMesa(produtoAdicionado.nome, [], Number(produtoAdicionado.preco));
        return;
    }
    
    // Se tiver adicionais, abre o modal já levando o valor pesado corretamente
    abrirModalEscolhaMesa(produtoAdicionado);
}

// 👇 Lê a quantidade MÁXIMA configurada no produto (ou usa a padrão do grupo)
function obterLimiteDoGrupoNoProdutoMesa(grupoId, produtoRef = produtoEmSelecaoMesa) {
    const prod = produtoRef || produtoEmSelecaoMesa;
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
function obterMinimoDoGrupoNoProdutoMesa(grupoId, produtoRef = produtoEmSelecaoMesa) {
    const prod = produtoRef || produtoEmSelecaoMesa;
    if (!prod) return 0;

    let minimosCustomizados = {};
    try {
        minimosCustomizados = typeof prod.minimos_grupos === 'string'
            ? JSON.parse(prod.minimos_grupos)
            : (prod.minimos_grupos || {});
    } catch(e) {}

    if (minimosCustomizados[grupoId] !== undefined && minimosCustomizados[grupoId] !== null && minimosCustomizados[grupoId] !== '') {
        const minSalvo = Math.max(0, Number(minimosCustomizados[grupoId]) || 0);
        const maxAtual = obterLimiteDoGrupoNoProdutoMesa(grupoId, prod);
        return Math.min(minSalvo, maxAtual);
    }

    const grupo = gruposGlobais.find(g => Number(g.id) === Number(grupoId));
    if (!grupo) return 0;
    const isObrigatorioPadrao = (grupo.obrigatorio == 1 || grupo.obrigatorio == true || grupo.obrigatorio === 'true');
    return isObrigatorioPadrao ? 1 : 0;
}

function formatarRegraGrupoMesa(minimoAtual, limiteAtual) {
    if (minimoAtual > 0) {
        return minimoAtual === limiteAtual ? `Escolha ${minimoAtual}` : `Mín. ${minimoAtual} • Até ${limiteAtual}`;
    }
    return `Até ${limiteAtual}`;
}

function validarMinimosMesa() {
    if (!produtoEmSelecaoMesa) return true;

    const abrirERolarParaGrupo = (idContainer) => {
        const bloco = document.getElementById(idContainer);
        if (!bloco) return;
        const header = bloco.querySelector('.mesa-accordion-header');
        const body = bloco.querySelector('.grupo-body-mesa');
        if (header && body && body.style.display === 'none') {
            toggleAccordionMesa(header);
        }
        bloco.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    // Caso 1: Produto Combo
    if (produtoEmSelecaoMesa.is_combo === true || produtoEmSelecaoMesa.is_combo === 'true') {
        let comboItens = [];
        try { comboItens = typeof produtoEmSelecaoMesa.combo_itens === 'string' ? JSON.parse(produtoEmSelecaoMesa.combo_itens || '[]') : (produtoEmSelecaoMesa.combo_itens || []); } catch(e) {}

        for (let indexFilho = 0; indexFilho < comboItens.length; indexFilho++) {
            const itemCombo = comboItens[indexFilho];
            const produtoFilho = produtosNuvem.find(p => p.id === itemCombo.produto_id);
            if (!produtoFilho || !produtoFilho.grupos_ids) continue;

            const gruposDoFilho = produtoFilho.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);

            for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
                for (let grupo of gruposDoFilho) {
                    const itensAtivos = (grupo.itens || []).filter(item => item.ativo !== false);
                    if (itensAtivos.length === 0) continue;

                    const minimoBruto = obterMinimoDoGrupoNoProdutoMesa(grupo.id, produtoFilho);
                    // Limita ao número de itens ativos para nunca travar o atendimento caso algum sabor esteja pausado
                    const minimoAtual = Math.min(minimoBruto, itensAtivos.length);
                    if (minimoAtual > 0) {
                        const secaoId = `${indexFilho}_${qtd}_${grupo.id}`;
                        const totalSelecionado = escolhasAtuaisMesa.filter(e => e.secaoId === secaoId).length;
                        if (totalSelecionado < minimoAtual) {
                            abrirERolarParaGrupo(`mesa-grupo-opcoes-${secaoId}`);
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
    if (produtoEmSelecaoMesa.grupos_ids && produtoEmSelecaoMesa.grupos_ids.length > 0) {
        const gruposDoProduto = produtoEmSelecaoMesa.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);
        for (let grupo of gruposDoProduto) {
            const itensAtivos = (grupo.itens || []).filter(item => item.ativo !== false);
            if (itensAtivos.length === 0) continue;

            const minimoBruto = obterMinimoDoGrupoNoProdutoMesa(grupo.id, produtoEmSelecaoMesa);
            const minimoAtual = Math.min(minimoBruto, itensAtivos.length);
            if (minimoAtual > 0) {
                const totalSelecionado = escolhasAtuaisMesa.filter(e => e.grupoId === grupo.id).length;
                if (totalSelecionado < minimoAtual) {
                    abrirERolarParaGrupo(`mesa-grupo-opcoes-${grupo.id}`);
                    const faltam = minimoAtual - totalSelecionado;
                    alert(`⚠️ O grupo "${grupo.nome}" exige no mínimo ${minimoAtual} opção(ões) (faltam ${faltam}).`);
                    return false;
                }
            }
        }
    }
    return true;
}

function abrirModalEscolhaMesa(produto) {
    produtoEmSelecaoMesa = produto;
    escolhasAtuaisMesa = [];
    
    document.getElementById('detalhes-produto-topo').innerHTML = `
        <h2 style="margin:0; color:#022344; font-size: 1.5rem; font-weight: 400;">${produto.nome}</h2>
    `;

    const container = document.getElementById('container-grupos-opcoes');
    container.innerHTML = '';
    
    const gruposDoProduto = produto.grupos_ids
        .map(id => gruposGlobais.find(g => g.id === Number(id)))
        .filter(g => g && g.ativo !== false); 

    gruposDoProduto.forEach((grupo, indexGrupo) => {
        // 🔥 Sobe os adicionais em promoção para o topo na tela das Mesas
        const itensAtivos = (grupo.itens || [])
            .filter(item => item.ativo !== false)
            .sort((a, b) => (b.em_promocao === true ? 1 : 0) - (a.em_promocao === true ? 1 : 0));
        if (itensAtivos.length === 0) return;

        const limiteAtual = obterLimiteDoGrupoNoProdutoMesa(grupo.id, produto);
        const minimoAtual = obterMinimoDoGrupoNoProdutoMesa(grupo.id, produto);
        const textoRegra = formatarRegraGrupoMesa(minimoAtual, limiteAtual);
        const badgeObrig = minimoAtual > 0
            ? `<span style="background:#ef4444; color:white; font-size:0.7rem; font-weight:700; padding:2px 7px; border-radius:10px; margin-left:8px;">Obrigatório</span>`
            : `<span style="background:rgba(255,255,255,0.2); color:white; font-size:0.7rem; font-weight:600; padding:2px 7px; border-radius:10px; margin-left:8px;">Opcional</span>`;

        let itensHtml = itensAtivos.map((item, idx) => {
            const chkId = `mesa-chk-${grupo.id}-${idx}`;
            const nomeSeguro = item.nome.replace(/'/g, "\\'");

            // Usa o preço de loja (PDV) se existir, senão usa o preço padrão
            let precoNormalLoja = Number(item.preco) || 0;
            if (item.preco_pdv !== undefined && item.preco_pdv !== null && item.preco_pdv !== "") {
                precoNormalLoja = Number(item.preco_pdv);
            }

            // 🔥 Se o adicional estiver em promoção, aplica o novo preço padronizado
            const temPromo = item.em_promocao === true && item.preco_promocional !== undefined && item.preco_promocional !== null && !isNaN(Number(item.preco_promocional));
            const precoReal = temPromo ? Number(item.preco_promocional) : precoNormalLoja;

            let precoAdc = '';
            if (temPromo) {
                const textoNovoPreco = precoReal > 0 ? `+ R$ ${precoReal.toFixed(2).replace('.', ',')}` : 'Grátis';
                precoAdc = `
                    <div style="display:flex; align-items:center; gap:8px;">
                        ${precoNormalLoja > 0 ? `<span style="text-decoration:line-through; color:#999; font-size:0.85rem;">R$ ${precoNormalLoja.toFixed(2).replace('.', ',')}</span>` : ''}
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
            <div onclick="toggleOpcionalMesa(${grupo.id}, '${nomeSeguro}', ${precoReal}, '${chkId}')" 
                 style="${estiloLinha}">
                <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                    <input type="checkbox" id="${chkId}" style="width:20px; height:20px; accent-color:${temPromo ? '#e91e63' : '#022344'}; pointer-events:none;">
                    <span style="font-weight: ${temPromo ? '700' : '400'}; color: ${temPromo ? '#ad1457' : '#022344'}; font-size: 1.1rem;">${item.nome}</span>
                    ${badgePromo}
                </div>
                ${precoAdc}
            </div>`;
        }).join('');

        // 🪄 MÁGICA: Abre a primeira categoria por padrão e fecha as demais
        const isOpen = indexGrupo === 0;
        const displayBody = isOpen ? 'block' : 'none';
        const bgHeader = isOpen ? '#0d4a82' : '#022344'; 
        const iconHtml = isOpen 
            ? `<span style="background:white; color:#022344; font-size:0.85rem; font-weight:bold; padding:4px 10px; border-radius:4px;">${textoRegra}</span>` 
            : `<span class="material-symbols-outlined" style="color:white;">arrow_drop_down</span>`;

        container.innerHTML += `
            <div id="mesa-grupo-opcoes-${grupo.id}" style="margin-bottom:10px;">
                <div class="mesa-accordion-header" onclick="toggleAccordionMesa(this)" style="background:${bgHeader}; color:white; padding:12px 15px; border-radius:6px; display:flex; justify-content:space-between; align-items:center; cursor:pointer; transition: 0.2s;">
                    <strong style="font-size: 1.1rem; font-weight: 400; display:flex; align-items:center; flex-wrap:wrap;">${grupo.nome}: ${badgeObrig}</strong>
                    <div class="grupo-icon-area">${iconHtml}</div>
                    <input type="hidden" class="grupo-limite-val" value="${textoRegra}">
                </div>
                <div class="grupo-body-mesa" style="display:${displayBody}; padding: 5px 15px 10px 15px; border: 1px solid #eee; border-top: none; border-radius: 0 0 8px 8px;">
                    ${itensHtml}
                </div>
            </div>
        `;
    });

    atualizarPrecoDinamicoMesa();
    document.getElementById('modal-opcoes').style.display = 'flex';
}

// 🪄 Controle inteligente da animação da Sanfona nas Mesas
window.toggleAccordionMesa = function(elementoHeader) {
    const body = elementoHeader.nextElementSibling;
    const iconArea = elementoHeader.querySelector('.grupo-icon-area');
    const textoRegra = elementoHeader.querySelector('.grupo-limite-val').value;

    if (body.style.display === 'none') {
        body.style.display = 'block';
        elementoHeader.style.backgroundColor = '#0d4a82';
        iconArea.innerHTML = `<span style="background:white; color:#022344; font-size:0.85rem; font-weight:bold; padding:4px 10px; border-radius:4px;">${textoRegra}</span>`;
    } else {
        body.style.display = 'none';
        elementoHeader.style.backgroundColor = '#022344';
        iconArea.innerHTML = `<span class="material-symbols-outlined" style="color:white;">arrow_drop_down</span>`;
    }
};

function toggleOpcionalMesa(grupoId, nomeItem, preco, chkId) {
    const limiteAtual = obterLimiteDoGrupoNoProdutoMesa(grupoId);
    const chk = document.getElementById(chkId);
    const index = escolhasAtuaisMesa.findIndex(e => e.nome === nomeItem && e.grupoId === grupoId);

    if (index > -1) {
        escolhasAtuaisMesa.splice(index, 1);
        chk.checked = false;
    } else {
        const escolhasNoGrupo = escolhasAtuaisMesa.filter(e => e.grupoId === grupoId);
        if (limiteAtual === 1) {
            if (escolhasNoGrupo.length > 0) {
                const idxAnterior = escolhasAtuaisMesa.indexOf(escolhasNoGrupo[0]);
                escolhasAtuaisMesa.splice(idxAnterior, 1);
                document.querySelectorAll(`input[id^="mesa-chk-${grupoId}-"]`).forEach(c => c.checked = false);
            }
        } else if (escolhasNoGrupo.length >= limiteAtual) {
            alert(`Limite de ${limiteAtual} itens atingido para este grupo.`);
            return;
        }
        
        escolhasAtuaisMesa.push({ grupoId, nome: nomeItem, preco: Number(preco) });
        chk.checked = true;
    }
    atualizarPrecoDinamicoMesa();
}

function atualizarPrecoDinamicoMesa() {
    const totalOpcionais = escolhasAtuaisMesa.reduce((soma, e) => soma + Number(e.preco), 0);
    const totalGeral = Number(produtoEmSelecaoMesa.preco) + totalOpcionais;
    document.getElementById('preco-dinamico').innerText = `R$ ${totalGeral.toFixed(2).replace('.', ',')}`;
}

function fecharModalOpcoesMesa() { 
    document.getElementById('modal-opcoes').style.display = 'none'; 
}

function confirmarEscolhasEAdicionarMesa() {
    // Se for um Combo, direciona para o fechamento inteligente de Combos
    if (produtoEmSelecaoMesa && (produtoEmSelecaoMesa.is_combo === true || produtoEmSelecaoMesa.is_combo === 'true')) {
        confirmarEscolhasComboMesa();
        return;
    }

    if (!validarMinimosMesa()) return;

    const nomeBase = produtoEmSelecaoMesa.nome;
    const listaAdicionais = escolhasAtuaisMesa.map(e => e.nome);
    const precoFinal = Number(produtoEmSelecaoMesa.preco) + escolhasAtuaisMesa.reduce((soma, e) => soma + Number(e.preco), 0);
    
    // Compila CMV (Ficha Técnica) do produto + adicionais na Mesa
    let custoTotalFicha = 0;
    let insumosConsolidados = [];
    try {
        let insumosBase = typeof produtoEmSelecaoMesa.insumos_json === 'string' ? JSON.parse(produtoEmSelecaoMesa.insumos_json || '[]') : (produtoEmSelecaoMesa.insumos_json || []);
        insumosBase.forEach(ins => {
            insumosConsolidados.push({ id_insumo: ins.id_insumo, qtd: ins.qtd, custo: ins.custo_unitario });
            custoTotalFicha += (ins.qtd * ins.custo_unitario);
        });
    } catch(e) {}

    escolhasAtuaisMesa.forEach(escolha => {
        const grupo = gruposGlobais.find(g => g.id === escolha.grupoId);
        if (grupo) {
            const itemBanco = (grupo.itens || []).find(i => i.nome === escolha.nome);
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

    adicionarAoCarrinhoMesa(nomeBase, listaAdicionais, precoFinal, produtoEmSelecaoMesa.id, custoTotalFicha, insumosConsolidados);
    fecharModalOpcoesMesa();
}

// ==========================================
// CARRINHO E ENVIO PARA NUVEM
// ==========================================

function adicionarAoCarrinhoMesa(nomeBase, adicionais, precoFinal, prodId = null, custoUnitario = 0, insumosUsados = []) {
    const prodRef = prodId ? produtosNuvem.find(p => Number(p.id) === Number(prodId)) : produtosNuvem.find(p => nomeBase.startsWith(p.nome));
    const idFinal = prodId || (prodRef ? prodRef.id : null);

    // Salvamos a estrutura detalhada (incluindo produtoId e insumos) para o servidor abater o estoque certinho!
    carrinhoLancamento.push({
        produtoId: idFinal,
        nomeBase: nomeBase,
        adicionais: adicionais || [],
        nome: adicionais.length > 0 ? `${nomeBase} (${adicionais.join(', ')})` : nomeBase,
        preco: Number(precoFinal),
        quantidade: 1,
        custo_unitario: custoUnitario,
        insumos: insumosUsados
    });
    renderizarCarrinhoMesa();
}

function removerDoCarrinhoMesa(index) {
    carrinhoLancamento.splice(index, 1);
    renderizarCarrinhoMesa();
}

function renderizarCarrinhoMesa() {
    const container = document.getElementById('carrinho-mesa');
    let subtotal = 0;

    if (carrinhoLancamento.length === 0) {
        container.innerHTML = '<p style="color:#888; text-align:center; margin-top:20px; font-size: 0.95rem;">Nenhum item selecionado.</p>';
        document.getElementById('total-lancamento').innerText = 'R$ 0,00';
        return;
    }

    container.innerHTML = '';
    carrinhoLancamento.forEach((item, index) => {
        subtotal += item.preco;
        
        let htmlAdicionais = '';
        if (item.adicionais && item.adicionais.length > 0) {
            htmlAdicionais = item.adicionais.map(adc => {
                if (adc.startsWith('▶️')) {
                    return `<div style="color: #e65100; font-size: 0.9rem; font-weight: 800; margin-top: 6px;">${adc}</div>`;
                }
                if (adc.startsWith('  (')) {
                    return `<div style="color: #999; font-size: 0.8rem; padding-left: 10px; font-style: italic;">${adc}</div>`;
                }
                return `<div style="color: #666; font-size: 0.85rem; margin-top: 2px;">${adc.startsWith('  +') ? adc : '+ ' + adc}</div>`;
            }).join('');
        }

        // 🚀 O NOVO CARD DO CARRINHO (Com bordas e lixeira Premium)
        container.innerHTML += `
            <div style="background: white; border: 1px solid #cfd8dc; padding: 15px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; box-shadow: 0 2px 4px rgba(0,0,0,0.02);">
                <div style="flex:1;">
                    <div style="font-weight: 600; color: #022344; font-size: 1.05rem;">${item.nomeBase}</div>
                    ${htmlAdicionais}
                    <div style="color: #e91e63; font-weight: 700; font-size: 1.05rem; margin-top: 8px;">R$ ${item.preco.toFixed(2).replace('.', ',')}</div>
                </div>
                <button onclick="removerDoCarrinhoMesa(${index})" style="background: none; color: #555; border: none; font-size: 1.5rem; cursor: pointer; transition: 0.2s;" title="Remover Item">
                    <span class="material-symbols-outlined">delete</span>
                </button>
            </div>
        `;
    });

    document.getElementById('total-lancamento').innerText = `R$ ${subtotal.toFixed(2).replace('.', ',')}`;
}

async function confirmarLancamentoMesa() {
    if (carrinhoLancamento.length === 0) return alert("Adicione produtos antes de confirmar!");

    try {
        const btn = document.querySelector('#modal-lancamento button.btn-confirmar') || document.activeElement;
        const textoOriginal = btn.innerText;
        btn.innerText = "Enviando...";

        const cracha = localStorage.getItem('icesoft_token');

        if (idMesaEmAdicao) {
            const mesaAtual = mesasAbertas.find(m => m.id === idMesaEmAdicao);
            const itensCombinados = (mesaAtual.itens || []).concat(carrinhoLancamento);

            const resposta = await fetch(`${API_URL}/mesas/${idMesaEmAdicao}`, {
                method: 'PUT',
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${cracha}`
                },
                body: JSON.stringify({ itens: itensCombinados })
            });

            if (resposta.ok) { fecharModalLancamento(); await carregarMesas(); } 
            else { alert("Erro ao adicionar novos itens na mesa."); }

        } else {
            const resposta = await fetch(`${API_URL}/mesas`, {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${cracha}`
                },
                body: JSON.stringify({ numero: mesaEmEdicao, itens: carrinhoLancamento })
            });

            if (resposta.ok) { fecharModalLancamento(); await carregarMesas(); } 
            else { alert("Erro ao abrir mesa no servidor."); }
        }
        
        btn.innerText = textoOriginal;
    } catch (e) {
        alert("Erro de conexão. Verifique a internet.");
    }
}

// ==========================================
// SISTEMA DE PAGAMENTO (PARCIAL E TOTAL)
// ==========================================
let idMesaEmPagamento = null;
let numeroMesaEmPagamento = '';
let itensRestantesNaMesa = []; // Lado Esquerdo
let itensSendoPagos = [];      // Lado Direito
let descontoMesa = 0;
let acrescimoMesa = 0;
let isPagamentoDivididoMesa = false; // Estado do botão de divisão

function abrirMesaOcupada(idMesa) {
    const mesa = mesasAbertas.find(m => m.id === idMesa);
    if (!mesa) return;

    idMesaEmPagamento = mesa.id;
    numeroMesaEmPagamento = mesa.numero;
    
    itensRestantesNaMesa = JSON.parse(JSON.stringify(mesa.itens || []));
    itensSendoPagos = []; 
    descontoMesa = 0;
    acrescimoMesa = 0;

    // Reseta a interface de pagamento para o padrão sempre que abrir uma mesa
    isPagamentoDivididoMesa = false;
    document.getElementById('mesa-metodo-1').value = 'Dinheiro';
    document.getElementById('recebido-pagamento-mesa').value = '';

    if (document.getElementById('mesa-cliente-telefone')) document.getElementById('mesa-cliente-telefone').value = '';
    if (document.getElementById('mesa-cliente-nome')) document.getElementById('mesa-cliente-nome').value = '';

    const areaPag2 = document.getElementById('area-pagamento-2-mesa');
    const btnAdd = document.getElementById('btn-add-pagamento-mesa');
    const inputValor1 = document.getElementById('mesa-valor-1');
    if(areaPag2) areaPag2.style.display = 'none';
    if(btnAdd) btnAdd.style.display = 'block';
    if(inputValor1) inputValor1.readOnly = true;

    document.getElementById('titulo-pagamento-mesa').innerText = `Mesa ${mesa.numero}`;
    document.getElementById('modal-pagamento-mesa').style.display = 'flex';

    renderizarTelasDePagamento();
    
    // 🛠️ CORREÇÃO: Força o sistema a mostrar a gaveta de troco se o padrão for Dinheiro
    verificarMetodoMesa(); 
}

function fecharModalPagamentoMesa() {
    document.getElementById('modal-pagamento-mesa').style.display = 'none';
}

function renderizarTelasDePagamento() {
    const listaMesa = document.getElementById('lista-itens-mesa');
    const listaPagamento = document.getElementById('lista-itens-pagamento');
    
    listaMesa.innerHTML = '';
    listaPagamento.innerHTML = '';
    let subtotalPagamento = 0;

    // 1. Itens restantes na mesa (Esquerda)
    if (itensRestantesNaMesa.length === 0) {
        listaMesa.innerHTML = '<p style="text-align:center; color:#888; font-size: 0.9rem; margin-top: 20px;">Nenhum item restando na mesa.</p>';
    } else {
        itensRestantesNaMesa.forEach((item, index) => {
            let htmlAdicionais = '';
            if (item.adicionais && item.adicionais.length > 0) {
                htmlAdicionais = item.adicionais.map(adc => `
                    <div style="color: #022344; font-size: 0.85rem; margin-top: 2px;">
                        +${adc}
                    </div>
                `).join('');
            }

            // 🚀 A MÁGICA: Cartão clicável para mover rápido!
            listaMesa.innerHTML += `
                <div style="background: white; border: 1px solid #cfd8dc; padding: 15px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center; box-shadow: 0 2px 4px rgba(0,0,0,0.02); cursor: pointer; transition: 0.2s;" onclick="moverParaPagamento(${index})" onmouseover="this.style.borderColor='#0d4a82'" onmouseout="this.style.borderColor='#cfd8dc'">
                    <div style="flex: 1;">
                        <div style="font-weight: 600; color: #022344; font-size: 1.05rem;">${item.nomeBase || item.nome}</div>
                        ${htmlAdicionais}
                        <div style="color: #1765ab; font-weight: 500; font-size: 1.05rem; margin-top: 8px;">R$ ${Number(item.preco).toFixed(2).replace('.', ',')}</div>
                    </div>
                    <div style="display: flex; gap: 10px; align-items: center;">
                        <button onclick="event.stopPropagation(); removerItemDaMesa(${index})" style="background: none; color: #ff5252; border: none; font-size: 1.5rem; cursor: pointer; transition: 0.2s;" title="Remover item da mesa"><span class="material-symbols-outlined">delete</span></button>
                        <span class="material-symbols-outlined" style="color: #00e676; font-size: 1.8rem; margin-left: 5px;">arrow_forward</span>
                    </div>
                </div>
            `;
        });
    }

    // 2. Itens sendo pagos agora (Direita)
    if (itensSendoPagos.length === 0) {
        listaPagamento.innerHTML = '<p style="text-align:center; color:#888; font-size: 0.9rem; margin-top: 20px;">Selecione os itens ao lado que serão pagos agora.</p>';
    } else {
        itensSendoPagos.forEach((item, index) => {
            subtotalPagamento += Number(item.preco);
            
            let htmlAdicionais = '';
            if (item.adicionais && item.adicionais.length > 0) {
                htmlAdicionais = item.adicionais.map(adc => `
                    <div style="color: #022344; font-size: 0.85rem; margin-top: 2px;">
                        +${adc}
                    </div>
                `).join('');
            }

            listaPagamento.innerHTML += `
                <div style="background: white; border: 1px solid #00e676; padding: 15px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center; cursor: pointer; transition: 0.2s; box-shadow: 0 2px 4px rgba(0,230,118,0.1);" onclick="voltarParaMesa(${index})">
                    <span class="material-symbols-outlined" style="color: #ff5252; font-size: 1.5rem; margin-right: 15px;">arrow_back</span>
                    <div style="flex: 1;">
                        <div style="font-weight: 600; color: #022344; font-size: 1.05rem;">${item.nomeBase || item.nome}</div>
                        ${htmlAdicionais}
                        <div style="color: #1765ab; font-weight: 500; font-size: 1.05rem; margin-top: 8px;">R$ ${Number(item.preco).toFixed(2).replace('.', ',')}</div>
                    </div>
                </div>
            `;
        });
    }

    // 3. Calcula e Atualiza Totais
    let totalFinal = subtotalPagamento - descontoMesa + acrescimoMesa;
    if (totalFinal < 0) totalFinal = 0;

    document.getElementById('subtotal-pagamento-mesa').innerText = `R$ ${subtotalPagamento.toFixed(2).replace('.', ',')}`;
    document.getElementById('desconto-pagamento-mesa').innerText = `- R$ ${descontoMesa.toFixed(2).replace('.', ',')}`;
    document.getElementById('acrescimo-pagamento-mesa').innerText = `+ R$ ${acrescimoMesa.toFixed(2).replace('.', ',')}`;
    document.getElementById('total-pagamento-mesa').innerText = `R$ ${totalFinal.toFixed(2).replace('.', ',')}`;

    document.getElementById('btn-finalizar-mesa').dataset.total = totalFinal;

    if (!isPagamentoDivididoMesa) {
        const inputValor1 = document.getElementById('mesa-valor-1');
        if(inputValor1) inputValor1.value = totalFinal.toFixed(2);
    }
    calcularTrocoMesa();
}

function moverParaPagamento(index) {
    itensSendoPagos.push(itensRestantesNaMesa.splice(index, 1)[0]);
    renderizarTelasDePagamento();
}

function voltarParaMesa(index) {
    itensRestantesNaMesa.push(itensSendoPagos.splice(index, 1)[0]);
    renderizarTelasDePagamento();
}

function moverTodosParaPagamento() {
    itensSendoPagos = itensSendoPagos.concat(itensRestantesNaMesa);
    itensRestantesNaMesa = [];
    renderizarTelasDePagamento();
}

function pedirDescontoMesa() {
    let valor = prompt("✏️ Digite o valor do DESCONTO em R$:");
    if (valor !== null) {
        descontoMesa = parseFloat(valor.replace(',', '.')) || 0;
        renderizarTelasDePagamento();
    }
}

function pedirAcrescimoMesa() {
    let valor = prompt("✏️ Digite o valor do ACRÉSCIMO em R$:");
    if (valor !== null) {
        acrescimoMesa = parseFloat(valor.replace(',', '.')) || 0;
        renderizarTelasDePagamento();
    }
}

// ==========================================
// FUNÇÕES DE DIVISÃO E TROCO (MESAS)
// ==========================================

function togglePagamentoDivididoMesa() {
    isPagamentoDivididoMesa = !isPagamentoDivididoMesa;
    const areaPag2 = document.getElementById('area-pagamento-2-mesa');
    const btnAdd = document.getElementById('btn-add-pagamento-mesa');
    const inputValor1 = document.getElementById('mesa-valor-1');
    
    if (isPagamentoDivididoMesa) {
        areaPag2.style.display = 'block';
        btnAdd.style.display = 'none';
        inputValor1.readOnly = false;
        inputValor1.focus();
        inputValor1.select();
    } else {
        areaPag2.style.display = 'none';
        btnAdd.style.display = 'block';
        inputValor1.readOnly = true;
    }
    calcularTrocoMesa();
    verificarMetodoMesa();
}

function verificarMetodoMesa() {
    const m1 = document.getElementById('mesa-metodo-1').value;
    const m2 = isPagamentoDivididoMesa ? document.getElementById('mesa-metodo-2').value : null;
    const areaTroco = document.getElementById('area-troco-mesa');
    
    if (m1 === 'Dinheiro' || m2 === 'Dinheiro') {
        areaTroco.style.display = 'block';
    } else {
        areaTroco.style.display = 'none';
        document.getElementById('recebido-pagamento-mesa').value = ''; 
    }
    calcularTrocoMesa();
}

function calcularTrocoMesa() {
    const total = Number(document.getElementById('btn-finalizar-mesa').dataset.total) || 0;
    
    let v1 = parseFloat(document.getElementById('mesa-valor-1').value) || 0;
    if (v1 > total) {
        v1 = total;
        document.getElementById('mesa-valor-1').value = v1.toFixed(2);
    }
    
    let v2 = 0;
    if (isPagamentoDivididoMesa) {
        v2 = total - v1;
        document.getElementById('mesa-valor-2').value = v2.toFixed(2);
    } else {
        v1 = total;
        document.getElementById('mesa-valor-1').value = v1.toFixed(2);
    }

    const m1 = document.getElementById('mesa-metodo-1').value;
    const m2 = isPagamentoDivididoMesa ? document.getElementById('mesa-metodo-2').value : null;
    
    let dinheiroEsperado = 0;
    if (m1 === 'Dinheiro') dinheiroEsperado += v1;
    if (m2 === 'Dinheiro') dinheiroEsperado += v2;

    const recebido = parseFloat(document.getElementById('recebido-pagamento-mesa').value) || 0;
    const display = document.getElementById('troco-pagamento-mesa');
    
    if (dinheiroEsperado > 0) {
        const troco = recebido - dinheiroEsperado;
        if (troco >= 0) {
            display.innerText = `R$ ${troco.toFixed(2).replace('.', ',')}`;
            display.style.color = '#25D366';
        } else {
            display.innerText = `Faltam R$ ${Math.abs(troco).toFixed(2).replace('.', ',')}`;
            display.style.color = '#f44336';
        }
    } else {
        display.innerText = `R$ 0,00`;
        display.style.color = '#25D366';
    }
}

// ==========================================
// FINALIZAR E MANDAR PRO SERVIDOR
// ==========================================
async function finalizarPagamentoMesa() {
    if (itensSendoPagos.length === 0) return alert("Selecione pelo menos um item para pagar!");

    const totalCobrado = Number(document.getElementById('btn-finalizar-mesa').dataset.total);
    
    const m1 = document.getElementById('mesa-metodo-1').value;
    const v1 = parseFloat(document.getElementById('mesa-valor-1').value) || 0;
    let metodoFinalTexto = m1;

    if (isPagamentoDivididoMesa) {
        const m2 = document.getElementById('mesa-metodo-2').value;
        const v2 = parseFloat(document.getElementById('mesa-valor-2').value) || 0;
        
        if (v1 <= 0 || v2 <= 0) return alert("⚠️ Ambos os valores devem ser maiores que zero na divisão.");
        if (m1 === m2) return alert("⚠️ As duas formas de pagamento não podem ser iguais.");
        
        metodoFinalTexto = `${m1} e ${m2}`;
    }

    let dinheiroEsperado = 0;
    if (m1 === 'Dinheiro') dinheiroEsperado += v1;
    if (isPagamentoDivididoMesa && document.getElementById('mesa-metodo-2').value === 'Dinheiro') {
        dinheiroEsperado += parseFloat(document.getElementById('mesa-valor-2').value);
    }

    const recebido = parseFloat(document.getElementById('recebido-pagamento-mesa').value) || 0;
    if (dinheiroEsperado > 0 && recebido < dinheiroEsperado) {
        return alert(`⚠️ O cliente precisa entregar pelo menos R$ ${dinheiroEsperado.toFixed(2)} em dinheiro.`);
    }

    const btn = document.getElementById('btn-finalizar-mesa');
    btn.innerText = "Processando...";
    btn.disabled = true;

    try {
        const itensFormatadosDashboard = itensSendoPagos.map(item => {
            return { 
                produtoId: item.produtoId || null,
                nome: `Mesa ${numeroMesaEmPagamento} - ${item.nome}`, 
                preco: item.preco,
                quantidade: item.quantidade || 1,
                custo_unitario: item.custo_unitario || 0,
                insumos: item.insumos || []
            };
        });

        // 🛠️ FIX: Cria um resumo de texto limpo para não estourar o limite do Banco de Dados
        const nomesApenas = itensSendoPagos.map(item => item.nome).join(' + ');
        const nomeCurto = nomesApenas.length > 250 ? nomesApenas.substring(0, 247) + '...' : nomesApenas;

        const clienteTelefone = document.getElementById('mesa-cliente-telefone') ? document.getElementById('mesa-cliente-telefone').value.trim() : '';
        const clienteNome = document.getElementById('mesa-cliente-nome') ? document.getElementById('mesa-cliente-nome').value.trim() : '';

        const vendaPayload = {
            itens: itensFormatadosDashboard, // Enviamos como lista, o servidor cuida da formatação pesada
            produto_nome: nomeCurto, // Título resumido que cabe perfeitamente no limite do banco
            valor_total: totalCobrado,
            total: totalCobrado,
            forma_pagamento: metodoFinalTexto, 
            status: "Concluída",
            origem: "Mesas",
            cliente_telefone: clienteTelefone,
            cliente_nome: clienteNome
        };

        const resVenda = await fetch(`${API_URL}/vendas`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(vendaPayload)
        });

        if (!resVenda.ok) throw new Error("Erro ao salvar a venda financeira.");

        if (itensRestantesNaMesa.length === 0) {
            await fetch(`${API_URL}/mesas/${idMesaEmPagamento}`, { method: 'DELETE' });
            alert(`✅ Mesa ${numeroMesaEmPagamento} encerrada com sucesso!\nPagamento: ${metodoFinalTexto}`);
        } else {
            await fetch(`${API_URL}/mesas/${idMesaEmPagamento}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ itens: itensRestantesNaMesa })
            });
            alert(`✅ Pagamento parcial registrado!\nPagamento: ${metodoFinalTexto}\nA mesa continua aberta com o restante.`);
        }

        fecharModalPagamentoMesa();
        await carregarCardapio(); // 🔄 Atualiza os saldos de estoque na memória das Mesas imediatamente
        await carregarMesas();

    } catch (e) {
        alert("Erro ao processar: " + e.message);
    } finally {
        btn.innerText = "💰 Confirmar Pagamento";
        btn.disabled = false;
    }
}

// ==========================================
// FUNÇÃO PARA CANCELAR ITEM INDIVIDUAL DA MESA
// ==========================================
async function removerItemDaMesa(index) {
    const confirmacao = confirm("⚠️ Tem certeza que deseja cancelar este item?\nEle será removido da mesa e do sistema.");
    if (!confirmacao) return;

    // Remove o item da lista visual da esquerda
    itensRestantesNaMesa.splice(index, 1);
    
    // Junta os itens que sobraram na mesa com os que já estão separados para pagar (se houver)
    const todosItensAtuais = itensRestantesNaMesa.concat(itensSendoPagos);

    try {
        if (todosItensAtuais.length === 0) {
            // Se o operador deletou o único/último item que tinha na mesa, a mesa some do banco
            await fetch(`${API_URL}/mesas/${idMesaEmPagamento}`, { method: 'DELETE' });
            alert("✅ Último item cancelado. Mesa liberada!");
            fecharModalPagamentoMesa();
        } else {
            // Se ainda tem itens, atualiza o banco de dados apenas com o que sobrou
            await fetch(`${API_URL}/mesas/${idMesaEmPagamento}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ itens: todosItensAtuais })
            });
        }
        
        // Recarrega as telas para mostrar a alteração
        renderizarTelasDePagamento();
        await carregarMesas(); 

    } catch (e) {
        console.error("Erro ao cancelar item:", e);
        alert("🔌 Erro de conexão ao tentar cancelar o item. Verifique a internet.");
    }
}

// ==========================================
// 🔍 PESQUISA RÁPIDA DE PRODUTOS
// ==========================================
function pesquisarProdutoMesa() {
    const termo = document.getElementById('input-busca-mesa').value.toLowerCase();
    
    // 🎯 MÁGICA: Ele acha os produtos pelo clique da função, sem depender de classes ou IDs!
    const todosProdutosNaTela = document.querySelectorAll('[onclick^="verificarAdicaoMesa"]');
    
    todosProdutosNaTela.forEach(cardProduto => {
        // Pega todo o texto escrito no card do produto (Nome, Preço, etc)
        const textoCard = cardProduto.innerText.toLowerCase();
        
        // Se o que você digitou estiver no texto do card, ele mostra. Se não, ele esconde!
        if (textoCard.includes(termo)) {
            cardProduto.style.display = ''; 
        } else {
            cardProduto.style.display = 'none'; 
        }
    });
}

// Função para atualizar a bolinha vermelha no menu
function updateMesasNotificationBadge(count) {
    const badge = document.getElementById('mesas-notification-badge');
    if (!badge) return; // Proteção caso o elemento não exista na tela

    if (count > 0) {
        badge.textContent = count;
        badge.style.display = 'flex'; // Mostra o aviso se houver mesas ocupadas
    } else {
        badge.style.display = 'none'; // Esconde se estiver tudo vazio
    }
}

// ==========================================
// 🎁 INTELIGÊNCIA DE FIDELIDADE (CRM) E MÁSCARA - 100% SEGURO
// ==========================================

// 1. Ouve a digitação em tempo real, cria a máscara e busca sozinho
const inputTelMesa = document.getElementById('mesa-cliente-telefone');
if (inputTelMesa) {
    inputTelMesa.addEventListener('input', function (e) {
        // Remove tudo que não for número
        let limpo = e.target.value.replace(/\D/g, '');
        if (limpo.startsWith('55') && limpo.length >= 12) limpo = limpo.substring(2);
        
        // Aplica a máscara (XX) XXXXX-XXXX
        let x = limpo.match(/(\d{0,2})(\d{0,5})(\d{0,4})/);
        e.target.value = !x[2] ? x[1] : '(' + x[1] + ') ' + x[2] + (x[3] ? '-' + x[3] : '');
        
        // MÁGICA: Ao bater 15 caracteres exatos, busca sozinho!
        const inputNome = document.getElementById('mesa-cliente-nome');
        if (e.target.value.length === 15) {
            buscarClienteCRM(e.target.value);
        } else {
            // Se o operador apagar um número, limpa o nome para evitar confusão
            inputNome.value = ''; 
            inputNome.placeholder = "Nome do Cliente (Opcional)";
        }
    });
}

async function buscarClienteCRM(telefoneDigitado) {
    if (!telefoneDigitado) return;
    
    const numeroLimpo = telefoneDigitado.replace(/\D/g, '');
    if (numeroLimpo.length < 10) return; 
    
    const inputNome = document.getElementById('mesa-cliente-nome');
    
    try {
        // Feedback visual: avisa o operador que está pensando...
        inputNome.placeholder = "⏳ Buscando cliente...";

        // 🎯 TENTATIVA 1: Busca o telefone com a máscara exata (ex: (24) 99999-9999)
        let res = await fetch(`${API_URL}/vendas/cliente/${encodeURIComponent(telefoneDigitado)}`);
        let compras = await res.json();
        
        // 🎯 TENTATIVA 2: Se não achar com máscara, busca só os números puros (ex: 24999999999)
        if (compras.length === 0) {
            res = await fetch(`${API_URL}/vendas/cliente/${numeroLimpo}`);
            compras = await res.json();
        }
        
        // Se achou o cliente, preenche o nome e faz o brilho verde de sucesso!
        if (compras.length > 0 && compras[0].cliente_nome) {
            inputNome.value = compras[0].cliente_nome;
            
            inputNome.style.borderColor = "#00e676"; 
            inputNome.style.boxShadow = "0 0 5px rgba(0, 230, 118, 0.5)";
            setTimeout(() => {
                inputNome.style.borderColor = "#cfd8dc";
                inputNome.style.boxShadow = "none";
            }, 1500);
        } else {
            inputNome.placeholder = "Nome do Cliente (Opcional)";
        }
    } catch(e) { 
        console.log("Erro ao buscar histórico do cliente", e); 
        inputNome.placeholder = "Nome do Cliente (Opcional)";
    }
}

// ==========================================
// 📦 MOTOR DE DESEMPACOTAMENTO DE COMBOS (MESAS)
// ==========================================
function abrirModalComboMesa(produtoCombo) {
    produtoEmSelecaoMesa = produtoCombo;
    escolhasAtuaisMesa = [];

    document.getElementById('detalhes-produto-topo').innerHTML = `
        <h2 style="margin:0; color:#022344; font-size: 1.5rem; font-weight: 800;">📦 ${produtoCombo.nome}</h2>
        <p style="color:#ff9800; font-size:0.85rem; margin:0; font-weight: bold;">Monte os itens do combo para a Mesa ${mesaEmEdicao}:</p>
    `;

    const container = document.getElementById('container-grupos-opcoes');
    container.innerHTML = '';
    
    let comboItens = [];
    try { comboItens = typeof produtoCombo.combo_itens === 'string' ? JSON.parse(produtoCombo.combo_itens || '[]') : (produtoCombo.combo_itens || []); } catch(e) {}

    let indexGlobalGrupos = 0; 

    comboItens.forEach((itemCombo, indexFilho) => {
        const produtoFilho = produtosNuvem.find(p => p.id === itemCombo.produto_id);
        if (!produtoFilho) return;

        for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
            const tituloItem = itemCombo.quantidade > 1 ? `${produtoFilho.nome} (${qtd} de ${itemCombo.quantidade})` : produtoFilho.nome;
            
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
                // 🔥 Sobe os adicionais em promoção para o topo nos Combos das Mesas
                const itensAtivos = (grupo.itens || [])
                    .filter(item => item.ativo !== false)
                    .sort((a, b) => (b.em_promocao === true ? 1 : 0) - (a.em_promocao === true ? 1 : 0));
                if (itensAtivos.length === 0) return;
                
                const secaoId = `${indexFilho}_${qtd}_${grupo.id}`; 
                const limiteAtual = obterLimiteDoGrupoNoProdutoMesa(grupo.id, produtoFilho);
                const minimoAtual = obterMinimoDoGrupoNoProdutoMesa(grupo.id, produtoFilho);
                const textoRegra = formatarRegraGrupoMesa(minimoAtual, limiteAtual);
                const badgeObrig = minimoAtual > 0
                    ? `<span style="background:#ef4444; color:white; font-size:0.7rem; font-weight:700; padding:2px 7px; border-radius:10px; margin-left:8px;">Obrigatório</span>`
                    : `<span style="background:rgba(255,255,255,0.2); color:white; font-size:0.7rem; font-weight:600; padding:2px 7px; border-radius:10px; margin-left:8px;">Opcional</span>`;

                let itensHtml = itensAtivos.map((item, idx) => {
                    const chkId = `mesa-chk-${secaoId}-${idx}`;
                    const nomeSeguro = item.nome.replace(/'/g, "\\'");

                    let precoNormalLoja = Number(item.preco) || 0;
                    if (item.preco_pdv !== undefined && item.preco_pdv !== null && item.preco_pdv !== "") {
                        precoNormalLoja = Number(item.preco_pdv);
                    }

                    const temPromo = item.em_promocao === true && item.preco_promocional !== undefined && item.preco_promocional !== null && !isNaN(Number(item.preco_promocional));
                    const precoReal = temPromo ? Number(item.preco_promocional) : precoNormalLoja;

                    let precoAdc = '';
                    if (temPromo) {
                        const textoNovoPreco = precoReal > 0 ? `+ R$ ${precoReal.toFixed(2).replace('.', ',')}` : 'Grátis';
                        precoAdc = `
                            <div style="display:flex; align-items:center; gap:8px;">
                                ${precoNormalLoja > 0 ? `<span style="text-decoration:line-through; color:#999; font-size:0.85rem;">R$ ${precoNormalLoja.toFixed(2).replace('.', ',')}</span>` : ''}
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
                    <div onclick="toggleOpcionalComboMesa('${secaoId}', '${nomeSeguro}', ${precoReal}, '${chkId}', ${limiteAtual})" 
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
                    <div id="mesa-grupo-opcoes-${secaoId}" style="margin-bottom:10px; margin-left: 10px;">
                        <div class="mesa-accordion-header" onclick="toggleAccordionMesa(this)" style="background:${bgHeader}; color:white; padding:12px 15px; border-radius:6px; display:flex; justify-content:space-between; align-items:center; cursor:pointer; transition: 0.2s;">
                            <strong style="font-size: 1.1rem; font-weight: 400; display:flex; align-items:center; flex-wrap:wrap;">${grupo.nome}: ${badgeObrig}</strong>
                            <div class="grupo-icon-area">${iconHtml}</div>
                            <input type="hidden" class="grupo-limite-val" value="${textoRegra}">
                        </div>
                        <div class="grupo-body-mesa" style="display:${displayBody}; padding: 5px 15px 10px 15px; border: 1px solid #eee; border-top: none; border-radius: 0 0 8px 8px;">
                            ${itensHtml}
                        </div>
                    </div>
                `;
                indexGlobalGrupos++;
            });
        }
    });

    atualizarPrecoDinamicoMesa();
    document.getElementById('modal-opcoes').style.display = 'flex';
}

function toggleOpcionalComboMesa(secaoId, nomeItem, preco, chkId, limiteGrupo) {
    const chk = document.getElementById(chkId);
    const index = escolhasAtuaisMesa.findIndex(e => e.nome === nomeItem && e.secaoId === secaoId);

    if (index > -1) {
        escolhasAtuaisMesa.splice(index, 1);
        chk.checked = false;
    } else {
        const escolhasNoGrupo = escolhasAtuaisMesa.filter(e => e.secaoId === secaoId);
        if (limiteGrupo === 1) {
            if (escolhasNoGrupo.length > 0) {
                const idxAnterior = escolhasAtuaisMesa.indexOf(escolhasNoGrupo[0]);
                escolhasAtuaisMesa.splice(idxAnterior, 1);
                document.querySelectorAll(`input[id^="mesa-chk-${secaoId}-"]`).forEach(c => c.checked = false);
            }
        } else if (escolhasNoGrupo.length >= limiteGrupo) {
            alert(`Limite atingido para este grupo.`);
            return;
        }
        escolhasAtuaisMesa.push({ secaoId, nome: nomeItem, preco: Number(preco) });
        chk.checked = true;
    }
    atualizarPrecoDinamicoMesa();
}

function confirmarEscolhasComboMesa() {
    if (!validarMinimosMesa()) return;
    const nomeBase = produtoEmSelecaoMesa.nome;
    const precoFinal = Number(produtoEmSelecaoMesa.preco) + escolhasAtuaisMesa.reduce((soma, e) => soma + Number(e.preco), 0);
    
    let listaAdicionais = [];
    let custoTotalFicha = 0;
    let insumosConsolidados = [];

    try {
        let insumosBase = typeof produtoEmSelecaoMesa.insumos_json === 'string' ? JSON.parse(produtoEmSelecaoMesa.insumos_json || '[]') : (produtoEmSelecaoMesa.insumos_json || []);
        insumosBase.forEach(ins => { insumosConsolidados.push(ins); custoTotalFicha += (ins.qtd * ins.custo_unitario); });
    } catch(e) {}

    let comboItens = [];
    try { comboItens = typeof produtoEmSelecaoMesa.combo_itens === 'string' ? JSON.parse(produtoEmSelecaoMesa.combo_itens) : produtoEmSelecaoMesa.combo_itens; } catch(e){}

    comboItens.forEach((itemCombo, indexFilho) => {
        const produtoFilho = produtosNuvem.find(p => p.id === itemCombo.produto_id);
        if (!produtoFilho) return;

        for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
            try {
                let insumosFilho = typeof produtoFilho.insumos_json === 'string' ? JSON.parse(produtoFilho.insumos_json || '[]') : (produtoFilho.insumos_json || []);
                insumosFilho.forEach(ins => { insumosConsolidados.push(ins); custoTotalFicha += (ins.qtd * ins.custo_unitario); });
            } catch(e) {}
            
            const tituloItem = itemCombo.quantidade > 1 ? `${produtoFilho.nome} (${qtd}/${itemCombo.quantidade})` : produtoFilho.nome;
            const prefixSecao = `${indexFilho}_${qtd}_`;
            const escolhasDesteFilho = escolhasAtuaisMesa.filter(e => e.secaoId && e.secaoId.startsWith(prefixSecao));
            
            listaAdicionais.push(`▶️ [${tituloItem}]`);
            
            if (escolhasDesteFilho.length > 0) {
                escolhasDesteFilho.forEach(e => {
                    listaAdicionais.push(`  + ${e.nome}`);
                    
                    const grupoIdOriginal = Number(e.secaoId.split('_')[2]);
                    const grupo = gruposGlobais.find(g => g.id === grupoIdOriginal);
                    if (grupo) {
                        const itemBanco = (grupo.itens || []).find(i => i.nome === e.nome);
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

    adicionarAoCarrinhoMesa(nomeBase, listaAdicionais, precoFinal, produtoEmSelecaoMesa.id, custoTotalFicha, insumosConsolidados);
    fecharModalOpcoesMesa();
}