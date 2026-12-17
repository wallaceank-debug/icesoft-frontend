const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';

// ⚙️ CONFIGURAÇÕES ESTRATÉGICAS 2026/2027 (AJUSTE AQUI QUANDO QUISER)
let WHATSAPP_LOJA_AJUDA = '5524992308585'; // Atualizado automaticamente pelo Painel Gestão Delivery
const META_FRETE_GRATIS_SACOLA = 45.00; // Meta 2 da Barra Dupla na Sacola
const CIDADES_FRETE_GRATIS = ['Porto Real']; // 👈 Se liberar frete grátis > R$ 45 em Quatis também, mude para ['Porto Real', 'Quatis']

function obterHeadersCliente() {
    const token = localStorage.getItem('icesoft_cliente_token');
    return token ? { 'Authorization': `Bearer ${token}` } : {};
}

let carrinho = [];
let produtosDaNuvem = [];
let gruposGlobais = [];
let produtoEmSelecao = null;
let escolhasAtuais = [];
let editandoIndex = -1; // ✏️ Memória de qual item estamos editando
let idsDestaquesGlobais = [];
let lojaAberta = true; // Impede adicionar se estiver fechada
let idsUpsellGlobais = [];
let descontoUpsellGlobal = 0;
let categoriasGlobaisDelivery = [];
let categoriasCompletasDoBanco = []; // 🗺️ NOVA: Memória de todas as categorias
let pedidoMinimoDeliveryGlobal = 0;
let topAdicionaisGlobais = []; // 🏆 Memória dos Adicionais Favoritos
let cuponsGlobais = [];
let cupomAtivo = null;
let bairrosGlobais = []; // 🗺️ NOVA VARIÁVEL GLOBAL
let tipoFidelidadeGlobal = 'fixo'; // 🎁 Memória do Prêmio
let valorPremioFidelidadeGlobal = 0; // 🎁 Memória do Prêmio

// ==========================================
// 📊 SENSORES DO FUNIL DE VENDAS
// ==========================================
// Cria um "crachá" único para saber que os cliques são da mesma pessoa
const sessao_id = "sessao_" + Math.random().toString(36).substr(2, 9);

async function registrarEventoFunil(nomeEvento, nomeProduto = null) {
    try {
        await fetch(`${API_URL}/funil`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                evento: nomeEvento,
                produto_nome: nomeProduto,
                sessao_id: sessao_id
            })
        });
    } catch (e) {
        console.log("Sensor do funil falhou silenciosamente (não afeta o cliente):", e);
    }
}

// SENSOR 1: O cliente abriu a página!
registrarEventoFunil('Visitou o Cardápio');
// ==========================================

// ==========================================
// ⏱️ MOTOR DE PROMOÇÕES AGENDADAS (Relógio Biológico)
// ==========================================
function isPromocaoAtivaAgora(p) {
    // Se não tem promoção configurada, já corta aqui
    if (!p.tipo_promocao || p.tipo_promocao === 'nenhuma' || !(p.valor_promocao > 0)) return false;

    // Se o produto não tiver os novos campos de agendamento preenchidos, a promoção funciona 24h (modo antigo)
    if ((!p.promo_dias || p.promo_dias === '') && (!p.promo_inicio || p.promo_inicio === '')) return true;

    const agora = new Date();
    const diaAtual = agora.getDay().toString(); // 0=Dom, 1=Seg, 2=Ter, 3=Qua, 4=Qui, 5=Sex, 6=Sáb
    const horaAtualStr = agora.toTimeString().substring(0, 5); // Ex: "19:30"

    // 1. Checa o Dia da Semana (Ex: p.promo_dias = "4" para Quinta, ou "1,3,5" para Seg/Qua/Sex)
    if (p.promo_dias && p.promo_dias.trim() !== '') {
        if (!p.promo_dias.includes(diaAtual)) return false; // Se hoje não for o dia marcado, esconde a promo
    }

    // 2. Checa o Horário (Ex: das "18:00" às "23:59")
    if (p.promo_inicio && p.promo_fim && p.promo_inicio !== '' && p.promo_fim !== '') {
        if (horaAtualStr < p.promo_inicio || horaAtualStr > p.promo_fim) return false;
    }

    return true; // Se passou pelos testes de tempo, a promoção brilha na tela!
}

// ==========================================
// ⏱️ MOTOR DE CATEGORIAS AGENDADAS
// ==========================================
function isCategoriaAtivaAgora(cat) {
    // Se não tem agendamento configurado, a categoria fica visível 24h
    if ((!cat.dias_semana || cat.dias_semana === '') && (!cat.hora_inicio || cat.hora_inicio === '')) return true;

    const agora = new Date();
    const diaAtual = agora.getDay().toString(); // 0=Dom, 1=Seg...
    const horaAtualStr = agora.toTimeString().substring(0, 5); // Ex: "12:26"

    // 1. Checa o Dia da Semana
    if (cat.dias_semana && cat.dias_semana.trim() !== '') {
        if (!cat.dias_semana.includes(diaAtual)) return false; // Se hoje não for o dia marcado, esconde
    }

    // 2. Checa o Horário (Ex: das "14:00" às "18:00")
    if (cat.hora_inicio && cat.hora_fim && cat.hora_inicio !== '' && cat.hora_fim !== '') {
        if (cat.hora_fim < cat.hora_inicio) {
            // Lógica para lojas que viram a madrugada (Ex: 18:00 às 02:00)
            if (horaAtualStr < cat.hora_inicio && horaAtualStr > cat.hora_fim) return false;
        } else {
            // Horário normal no mesmo dia (Ex: 14:00 às 18:00)
            if (horaAtualStr < cat.hora_inicio || horaAtualStr > cat.hora_fim) return false;
        }
    }

    return true; // Se passou nos testes, exibe a categoria!
}

async function carregarTudo() {
    try {
        // 🌐 Busca apenas os dados realmente exibidos no cardápio (sem chamadas duplicadas)
        const [resProd, resGrupos, resBairros, resCat, resRankingAdic] = await Promise.all([
            fetch(`${API_URL}/produtos`),
            fetch(`${API_URL}/grupos`),
            fetch(`${API_URL}/bairros`),
            fetch(`${API_URL}/categorias`),
            fetch(`${API_URL}/ranking/adicionais`)
        ]);

        try { topAdicionaisGlobais = await resRankingAdic.json(); } catch(e) { topAdicionaisGlobais = []; }

        let produtosBrutos = await resProd.json();
        
        // 📸 O NOVO FILTRO BLINDADO (COM TRAVA DE ESTOQUE E AUDITORIA DE COMBOS)
        const produtosComImagem = produtosBrutos.map(p => {
            if (p.imagem_url && !p.imagem_url.includes('ibb.co')) {
                const nomeArquivo = p.imagem_url.split('/').pop(); 
                p.imagem_url = `https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/uploads/${nomeArquivo}`;
            }
            return p;
        });

        produtosDaNuvem = produtosComImagem.filter(p => {
            const controlaEstoque = (p.controlar_estoque === true || p.controlar_estoque === 'true');
            const estoqueZerado = controlaEstoque && (Number(p.estoque) || 0) <= 0;
            const inativoManual = (p.ativo === false || p.ativo === 'false' || p.ativo === 0) && !estoqueZerado;

            // 1. Produto desativado manualmente continua oculto; se zerou estoque hoje, fica visível como "Esgotado hoje"
            if (inativoManual) return false;
            p._esgotadoHoje = estoqueZerado;

            // 2. Se for um Combo, checa os itens internos
            if (p.is_combo === true || p.is_combo === 'true') {
                let itensDoCombo = [];
                try { itensDoCombo = typeof p.combo_itens === 'string' ? JSON.parse(p.combo_itens || '[]') : (p.combo_itens || []); } catch(e) {}
                
                for (let itemFilho of itensDoCombo) {
                    const prodFilho = produtosComImagem.find(x => Number(x.id) === Number(itemFilho.produto_id));
                    const qtdNecessaria = Number(itemFilho.quantidade) || 1;
                    if (!prodFilho) return false;

                    const filhoControla = (prodFilho.controlar_estoque === true || prodFilho.controlar_estoque === 'true');
                    const filhoSemEstoque = filhoControla && (Number(prodFilho.estoque) || 0) < qtdNecessaria;
                    const filhoInativoManual = (prodFilho.ativo === false || prodFilho.ativo === 'false' || prodFilho.ativo === 0) && !filhoSemEstoque;

                    if (filhoInativoManual) return false;
                    if (filhoSemEstoque) p._esgotadoHoje = true;
                }
            }
            return true;
        });

        let gruposBrutos = await resGrupos.json();
        gruposGlobais = gruposBrutos.filter(g => g.ativo !== false).map(g => {
            if (g.itens) {
                g.itens = g.itens.map(item => {
                    if (item.imagem_url && !item.imagem_url.includes('http')) {
                        const nomeArquivo = item.imagem_url.split('/').pop();
                        item.imagem_url = `https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/uploads/${nomeArquivo}`;
                    }
                    return item;
                });
            }
            return g;
        });
        
        bairrosGlobais = await resBairros.json(); 
        
        const todasCategorias = await resCat.json();
        categoriasCompletasDoBanco = todasCategorias.map(c => c.nome); 

        categoriasGlobaisDelivery = todasCategorias.filter(c => 
            c.ativo !== false && 
            c.mostrar_cardapio !== false &&
            isCategoriaAtivaAgora(c)
        );

        renderizarCardapio(produtosDaNuvem);
        renderizarMenuCategorias(produtosDaNuvem);
        renderizarCidades(); 
        renderizarBairros(); 
        renderizarVitrineClube();
        restaurarCarrinhoDaMemoria(); // 🛍️ NOVO: Restaura a sacola guardada no celular (até 4h)
        carregarModuloPecaDeNovo(); // ⚡ NOVO: Ativa o módulo "Peça de Novo em 1 Toque"
        carregarVitrineClima(); // 🌦️ Sugestão inteligente pelo clima de Quatis/Porto Real

        // 🚀 UX OTIMIZADA: Carrosséis e Banners foram desativados para focar 
        // na conversão direta do cardápio e reduzir a fadiga de decisão (Lei de Hick).
        // O sistema agora roda muito mais leve no celular do cliente.

    } catch (e) { 
        console.error("Erro ao carregar do servidor novo:", e); 
    }
}

// ==========================================
// 🗺️ DESENHAR CIDADES E BAIRROS NO CHECKOUT
// ==========================================
function renderizarCidades() {
    const selectCidade = document.getElementById('cliente-cidade');
    if (!selectCidade) return;

    selectCidade.innerHTML = '<option value="" disabled selected>🏙️ Selecione sua Cidade</option>';

    // O sistema extrai as cidades automaticamente. 
    // Se a API ainda não tiver o campo 'cidade', ele usa "Quatis" como porto seguro.
    const cidadesUnicas = [...new Set(bairrosGlobais.map(b => b.cidade || 'Quatis'))];

    cidadesUnicas.forEach(cidade => {
        selectCidade.innerHTML += `<option value="${cidade}">${cidade}</option>`;
    });
}

function aoMudarCidade() {
    coordenadasGPSCliente = null; // Limpa pino antigo se o cliente trocou de cidade manualmente
    const selectCidade = document.getElementById('cliente-cidade');
    const cidadeEscolhida = selectCidade.value;
    renderizarBairros(cidadeEscolhida);
    atualizarTotalCheckout(); // Recalcula o total caso a taxa de entrega zere
}

function renderizarBairros(cidadeFiltro = null) {
    const selectBairro = document.getElementById('cliente-bairro');
    if (!selectBairro) return;

    selectBairro.innerHTML = '<option value="" data-taxa="0" disabled selected>📍 Selecione seu Bairro</option>';

    if (cidadeFiltro) {
        selectBairro.disabled = false; // Destrava a caixinha
        
        // Filtra apenas os bairros que pertencem à cidade escolhida
        const bairrosFiltrados = bairrosGlobais.filter(b => (b.cidade || 'Quatis') === cidadeFiltro);

        bairrosFiltrados.forEach(b => {
            const ehQuatis = String(cidadeFiltro).trim().toLowerCase() === 'quatis';
            const taxa = ehQuatis ? 0 : Number(b.taxa);
            const textoTaxa = taxa > 0 ? `Taxa: R$ ${taxa.toFixed(2).replace('.', ',')}` : 'Entrega Grátis';
            selectBairro.innerHTML += `<option value="${b.nome}" data-taxa="${taxa}">${b.nome} - ${textoTaxa}</option>`;
        });
    } else {
        selectBairro.disabled = true; // Mantém travado
        selectBairro.innerHTML = '<option value="" data-taxa="0" disabled selected>📍 Selecione primeiro a Cidade</option>';
    }
}

// ==========================================
// 🎨 O NOVO CARDÁPIO DINÂMICO (COM CATEGORIAS, FOTOS E TAGS!)
// ==========================================
function obterOrdemDasCategorias(listaProdutosAtual) {
    const categoriasPermitidas = categoriasGlobaisDelivery.map(c => c.nome);
    
    // Coleta TODAS as categorias usadas (Principais e Adicionais) pelos produtos
    let todasCategoriasUsadas = new Set();
    
    listaProdutosAtual.forEach(p => {
        todasCategoriasUsadas.add(p.categoria && p.categoria !== 'null' ? p.categoria : 'Diversos');
        
        if (p.categorias_adicionais) {
            try {
                let extras = typeof p.categorias_adicionais === 'string' ? JSON.parse(p.categorias_adicionais) : p.categorias_adicionais;
                if (Array.isArray(extras)) {
                    extras.forEach(ext => todasCategoriasUsadas.add(ext));
                }
            } catch(e) {}
        }
    });

    // 🛑 A CORTINA DE FERRO DAS CATEGORIAS:
    // Pega as categorias usadas, mas SÓ adiciona como "Extra" se ela não existir no banco de dados (ex: 'Diversos').
    // Se ela existe no banco (categoriasCompletasDoBanco), mas NÃO está nas permitidas, significa que ela está BLOQUEADA ou AGENDADA, então deve ser ESCONDIDA!
    const categoriasExtras = [...todasCategoriasUsadas].filter(c => 
        !categoriasPermitidas.includes(c) && !categoriasCompletasDoBanco.includes(c)
    );

    return [...categoriasPermitidas, ...categoriasExtras];
}

const NOME_CATEGORIA_OFERTAS = '🔥 Ofertas de Hoje';

function produtoPertenceACategoria(p, catNome) {
    let catPrincipal = (p.categoria && p.categoria !== 'null') ? p.categoria : 'Diversos';
    if (catPrincipal === catNome) return true;

    if (p.categorias_adicionais) {
        try {
            let extras = typeof p.categorias_adicionais === 'string' ? JSON.parse(p.categorias_adicionais) : p.categorias_adicionais;
            if (Array.isArray(extras) && extras.includes(catNome)) return true;
        } catch(e) {}
    }
    return false;
}

function obterProdutosEmOfertaVisiveis(lista, categoriasOrdenadas) {
    return lista.filter(p => {
        if (!isPromocaoAtivaAgora(p)) return false;
        return categoriasOrdenadas.some(catNome => produtoPertenceACategoria(p, catNome));
    });
}

function renderizarCardapio(lista) {
    const container = document.getElementById('lista-produtos');
    let htmlCardapio = '<h2 style="margin-bottom: 16px; color: #0f172a; font-weight: 800;">Cardápio</h2>';

    const categoriasOrdenadas = obterOrdemDasCategorias(lista);
    const inputBuscaEl = document.getElementById('busca-produtos');
    const estaBuscando = inputBuscaEl && inputBuscaEl.value.trim() !== '';

    const secoesParaRenderizar = [];

    // 🔥 CATEGORIA AUTOMÁTICA NO TOPO (Só aparece se houver ofertas ativas agora e fora da busca)
    if (!estaBuscando) {
        const produtosEmOferta = obterProdutosEmOfertaVisiveis(lista, categoriasOrdenadas);
        if (produtosEmOferta.length > 0) {
            secoesParaRenderizar.push({
                nome: NOME_CATEGORIA_OFERTAS,
                produtos: produtosEmOferta,
                isOfertasTopo: true,
                qtdPromos: produtosEmOferta.length
            });
        }
    }

    // Categorias normais do cardápio
    categoriasOrdenadas.forEach((catNome) => {
        const produtosDestaCategoria = lista.filter(p => produtoPertenceACategoria(p, catNome));
        if (produtosDestaCategoria.length === 0) return;

        const qtdPromos = produtosDestaCategoria.filter(p => isPromocaoAtivaAgora(p)).length;
        secoesParaRenderizar.push({
            nome: catNome,
            produtos: produtosDestaCategoria,
            isOfertasTopo: false,
            qtdPromos: qtdPromos
        });
    });

    let primeiraVisivel = true;

    secoesParaRenderizar.forEach((secao) => {
        const catNome = secao.nome;
        const produtosDestaCategoria = secao.produtos;
        const catId = 'categoria-' + catNome.replace(/[^a-zA-Z0-9]/g, '');
        const conteudoId = 'conteudo-' + catId;

        const isPrimeira = primeiraVisivel;
        primeiraVisivel = false;
        const displayInicial = isPrimeira ? 'block' : 'none';
        const rotacaoSeta = isPrimeira ? 'transform: rotate(180deg);' : 'transform: rotate(0deg);';

        let produtosHtml = '';

        produtosDestaCategoria.forEach((p, idxProd) => {
            const isEsgotado = Boolean(p._esgotadoHoje);

            // SELOS SEMÂNTICOS / TAGS
            let tagHtml = '';
            if (p.tag && p.tag !== '' && !isEsgotado) {
                const nomesTags = { 'so_hoje': 'Só hoje', 'mais_pedido': 'Mais pedido', 'oferta': 'Oferta', 'novidade': 'Novidade', 'poucas_unidades': 'Poucas Unidades' };
                tagHtml = `<div class="tag-flutuante tag-${p.tag}" style="top: -6px; left: -6px;">${nomesTags[p.tag] || p.tag}</div>`;
            }

            // TAG DE ESTOQUE DINÂMICA (GATILHO DE ESCASSEZ)
            if (!isEsgotado && p.controlar_estoque && p.mostrar_estoque) {
                const qtdEstoque = Number(p.estoque) || 0;
                let corFundo = qtdEstoque > 5 ? '#dcfce7' : '#fef3c7'; 
                let corTexto = qtdEstoque > 5 ? '#15803d' : '#b45309'; 
                if (qtdEstoque <= 2) { corFundo = '#fee2e2'; corTexto = '#b91c1c'; } 
                tagHtml += `<div style="position: absolute; bottom: 6px; left: 6px; right: 6px; background: ${corFundo}f5; color:${corTexto}; font-size: 0.65rem; font-weight: 800; padding: 3px 6px; border-radius: 8px; text-align: center; box-shadow: 0 2px 6px rgba(0,0,0,0.12); z-index: 15;">📦 Restam ${qtdEstoque}</div>`;
            }

            // PREÇO 2026: R$ discreto + tabular-nums (Lei 10.962/04 + clareza imediata)
            let valorNormal = Number(p.preco).toFixed(2).replace('.', ',');
            let precoHtml = `
                <div style="display: flex; flex-direction: column; align-items: flex-start;">
                    <strong class="preco-numerico" style="font-size: 1.28rem; color: #0f172a; font-weight: 800; font-family: 'Plus Jakarta Sans', 'Inter', sans-serif; letter-spacing: -0.02em; line-height: 1;"><span class="cifrao-discreto">R$</span>${valorNormal}</strong>
                </div>
            `;
            
            if (isPromocaoAtivaAgora(p)) {
                let precoComDesconto = Number(p.preco);
                if (p.tipo_promocao === 'porcentagem') {
                    precoComDesconto -= precoComDesconto * (Number(p.valor_promocao) / 100);
                } else if (p.tipo_promocao === 'fixo') {
                    precoComDesconto -= Number(p.valor_promocao);
                }
                if (precoComDesconto < 0) precoComDesconto = 0;
                
                precoHtml = `
                    <div style="display: flex; flex-direction: column; align-items: flex-start; line-height: 1.1; gap: 2px;">
                        <span class="preco-numerico" style="text-decoration: line-through; color: #94a3b8; font-size: 0.82rem; font-weight: 600;">R$ ${valorNormal}</span>
                        <strong class="preco-numerico" style="color: #059669; font-size: 1.32rem; font-weight: 800; font-family: 'Plus Jakarta Sans', 'Inter', sans-serif; letter-spacing: -0.02em; line-height: 1;"><span class="cifrao-discreto" style="color: #059669;">R$</span>${precoComDesconto.toFixed(2).replace('.', ',')}</strong>
                    </div>
                `;
            }

            // BADGES DO CLUBE ICESOFT
            let badgePontosGanhos = '';
            let badgeResgate = '';
            
            if (p.pontos_ganhos > 0 && !isEsgotado) {
                badgePontosGanhos = `<span style="background: #ecfeff; color: #0e7490; border: 1px solid #a5f3fc; font-size: 0.7rem; font-weight: 800; padding: 3px 8px; border-radius: 999px; flex-shrink: 0;">+${p.pontos_ganhos} pts</span>`;
            }
            if (p.pontos_resgate > 0 && !isEsgotado) {
                let txtResgate = p.resgate_dinheiro > 0 ? `${p.pontos_resgate} pts + R$ ${Number(p.resgate_dinheiro).toFixed(2).replace('.', ',')}` : `${p.pontos_resgate} pts`;
                badgeResgate = `<div style="margin-top: 8px;"><span style="background: #f0fdfa; color: #0f766e; border: 1px solid #99f6e4; font-size: 0.7rem; font-weight: 700; padding: 3px 10px; border-radius: 8px; display: inline-flex; align-items: center; gap: 4px;">🎁 Troque por ${txtResgate}</span></div>`;
            }

            // FOTO DO PRODUTO (Sem lazy nos 3 primeiros cards da primeira dobra para LCP máximo)
            const atributoCargaImg = (isPrimeira && idxProd < 3) ? 'fetchpriority="high" decoding="async"' : 'loading="lazy" decoding="async"';
            const altSeguro = String(p.nome || 'Produto Icesoft').replace(/"/g, '&quot;');
            const visualProduto = p.imagem_url 
                ? `<div style="position: relative; width: 108px; height: 108px;">
                       ${tagHtml}
                       <img src="${p.imagem_url}" alt="${altSeguro}" width="108" height="108" ${atributoCargaImg} style="width: 108px; height: 108px; object-fit: cover; border-radius: 16px; display: block;">
                       <span style="display:none;"></span>
                   </div>`
                : `<div style="position: relative; width: 108px; height: 108px;">
                       ${tagHtml}
                       <div style="font-size: 2.6rem; width: 108px; height: 108px; background: #f8fafc; border-radius: 16px; display: flex; justify-content: center; align-items: center; border: 1px solid #e2e8f0;">${p.emoji || '🍦'}</div>
                       <span style="display:none;"></span>
                   </div>`;

            // DESCRIÇÃO SENSORIAL (Limitada a 2 linhas curtas no mobile)
            const descricaoLimpa = p.descricao && p.descricao !== 'null' ? p.descricao : '';
            const htmlDescricao = descricaoLimpa 
                ? `<p style="margin: 5px 0 0 0; color: #475569; font-size: 0.84rem; line-height: 1.42; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${descricaoLimpa}</p>` 
                : ``;

            const acaoClique = isEsgotado ? '' : `onclick="verificarAdicao(${p.id})"`;
            const classeCard = isEsgotado ? 'produto-card produto-esgotado' : 'produto-card';
            const botaoCard = isEsgotado
                ? `<span class="badge-esgotado-hoje">Esgotado hoje</span>`
                : `<span style="background: var(--cor-primaria, #e91e63); color: white; font-size: 0.88rem; font-weight: 700; padding: 9px 18px; border-radius: 999px; box-shadow: 0 4px 12px rgba(233, 30, 99, 0.22); flex-shrink: 0;">+ Adicionar</span>`;

            produtosHtml += `
            <div class="${classeCard}" ${acaoClique} style="display: flex; gap: 16px; background: #ffffff; margin-top: 14px; padding: 14px; border-radius: 20px; border: 1px solid #e2e8f0; cursor: pointer; align-items: stretch;">
                <div style="flex-shrink: 0; display: flex; align-items: center;">
                    ${visualProduto}
                </div>
                
                <div style="flex: 1; display: flex; flex-direction: column; justify-content: space-between; min-width: 0;">
                    <div>
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                            <h3 style="margin: 0; color: #0f172a; font-size: 1.02rem; font-weight: 700; line-height: 1.28;">${p.nome}</h3>
                            ${badgePontosGanhos}
                        </div>
                        ${htmlDescricao}
                        ${badgeResgate}
                    </div>
                    
                    <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 10px; margin-top: 12px; padding-top: 6px;">
                        ${precoHtml}
                        ${botaoCard}
                    </div>
                </div>
            </div>
            `;
        });

        // Classe e selo de curiosidade com quantidade de itens em oferta
        const classePromoHeader = secao.isOfertasTopo
            ? 'categoria-ofertas-topo'
            : (secao.qtdPromos > 0 ? 'categoria-com-promo' : '');

        let badgePromoCategoria = '';
        if (secao.qtdPromos > 0) {
            const textoQtdOfertas = secao.qtdPromos === 1 ? '1 oferta' : `${secao.qtdPromos} ofertas`;
            badgePromoCategoria = secao.isOfertasTopo
                ? `<span class="badge-cat-promo badge-cat-promo-topo">${textoQtdOfertas}</span>`
                : `<span class="badge-cat-promo">🔥 ${textoQtdOfertas}</span>`;
        }

        const catNomeSeguro = catNome.replace(/"/g, '&quot;');

        htmlCardapio += `
            <div style="margin-bottom: 18px;">
                <h3 id="${catId}" data-categoria="${catNomeSeguro}" class="${classePromoHeader}" onclick="toggleCategoriaCardapio('${conteudoId}', this)" style="margin: 0 0 10px 0; padding: 16px 20px; display: flex; justify-content: space-between; align-items: center; gap: 10px; cursor: pointer; font-size: 1.05rem; border-radius: 16px; user-select: none;">
                    <span style="flex: 1; padding-right: 6px; line-height: 1.3; word-break: break-word; font-weight: 800;">${catNome}</span>
                    <div style="display: flex; align-items: center; gap: 10px; flex-shrink: 0;">
                        ${badgePromoCategoria}
                        <span class="seta-categoria" style="transition: transform 0.3s; font-size: 1.05rem; flex-shrink: 0; display: flex; align-items: center; justify-content: center; ${rotacaoSeta}">▼</span>
                    </div>
                </h3>
                
                <div id="${conteudoId}" style="display: ${displayInicial}; padding: 2px 0;">
                    ${produtosHtml}
                </div>
            </div>
        `;
    });

    container.innerHTML = htmlCardapio;
}

function rolarParaCategoria(id) {
    const elemento = document.getElementById(id);
    if (elemento) {
        const y = elemento.getBoundingClientRect().top + window.scrollY - 20; 
        window.scrollTo({ top: y, behavior: 'smooth' });
    }
}

// ==========================================
// SISTEMA DE ADIÇÃO E MODAL DE PRODUTO
// ==========================================
let quantidadeModal = 1; 

// 👇 Função que decide qual quantidade MÁXIMA usar (Personalizada no Produto ou Padrão do Grupo)
function obterLimiteDoGrupoNoProduto(grupoId, produtoRef = produtoEmSelecao) {
    const prod = produtoRef || produtoEmSelecao;
    if (!prod) return 1;
    
    let limitesCustomizados = {};
    try {
        limitesCustomizados = typeof prod.limites_grupos === 'string' 
            ? JSON.parse(prod.limites_grupos) 
            : (prod.limites_grupos || {});
    } catch(e) {}

    // Se existe um limite personalizado salvo na gestão para este produto, usamos ele
    if (limitesCustomizados[grupoId] !== undefined && limitesCustomizados[grupoId] !== null && limitesCustomizados[grupoId] !== '') {
        return Math.max(1, Number(limitesCustomizados[grupoId]) || 1);
    }
    
    // Se não existir, caímos para o limite padrão do grupo
    const grupo = gruposGlobais.find(g => Number(g.id) === Number(grupoId));
    return grupo ? Math.max(1, Number(grupo.limite) || 1) : 1;
}

// 👇 Função que decide qual quantidade MÍNIMA usar (Personalizada no Produto ou Padrão do Grupo)
function obterMinimoDoGrupoNoProduto(grupoId, produtoRef = produtoEmSelecao) {
    const prod = produtoRef || produtoEmSelecao;
    if (!prod) return 0;

    let minimosCustomizados = {};
    try {
        minimosCustomizados = typeof prod.minimos_grupos === 'string'
            ? JSON.parse(prod.minimos_grupos)
            : (prod.minimos_grupos || {});
    } catch(e) {}

    // Se existe mínimo salvo no produto, ele manda (0 = Opcional, 1+ = Obrigatório escolher pelo menos X)
    if (minimosCustomizados[grupoId] !== undefined && minimosCustomizados[grupoId] !== null && minimosCustomizados[grupoId] !== '') {
        const minSalvo = Math.max(0, Number(minimosCustomizados[grupoId]) || 0);
        const maxAtual = obterLimiteDoGrupoNoProduto(grupoId, prod);
        return Math.min(minSalvo, maxAtual);
    }

    // Fallback para produtos antigos: usa a chavinha "Obrigatório" do grupo
    const grupo = gruposGlobais.find(g => Number(g.id) === Number(grupoId));
    if (!grupo) return 0;
    const isObrigatorioPadrao = (grupo.obrigatorio == 1 || grupo.obrigatorio == true || grupo.obrigatorio === 'true');
    return isObrigatorioPadrao ? 1 : 0;
}

// 🛡️ Descobre o limite máximo individual de um adicional (ou usa o limite do grupo se estiver livre)
function obterLimiteDoAdicional(grupo, nomeItem, limiteGrupo) {
    if (!grupo || !Array.isArray(grupo.itens)) return limiteGrupo;
    const nomeLimpo = String(nomeItem || '').replace(/\\'/g, "'").trim();
    const itemBanco = grupo.itens.find(i => String(i.nome || '').trim() === nomeLimpo);
    const limItem = itemBanco ? (Number(itemBanco.limite_max) || 0) : 0;
    return limItem > 0 ? Math.min(limItem, limiteGrupo) : limiteGrupo;
}

// 📦 MOTOR DE AUDITORIA DE ESTOQUE NO CARRINHO (PRODUTOS AVULSOS + COMBOS)
function contarUsoProdutoNoCarrinho(idProdutoAlvo, ignorarIndex = -1) {
    let totalNoCarrinho = 0;
    carrinho.forEach((item, idx) => {
        if (idx === ignorarIndex) return;
        
        // 1. Conta se o próprio produto está no carrinho
        if (Number(item.produtoId) === Number(idProdutoAlvo)) {
            totalNoCarrinho += 1;
        }
        
        // 2. Conta se este item do carrinho é um Combo que usa o produto alvo lá dentro
        const prodNoCarrinho = produtosDaNuvem.find(p => Number(p.id) === Number(item.produtoId));
        if (prodNoCarrinho && (prodNoCarrinho.is_combo === true || prodNoCarrinho.is_combo === 'true')) {
            let filhos = [];
            try { filhos = typeof prodNoCarrinho.combo_itens === 'string' ? JSON.parse(prodNoCarrinho.combo_itens || '[]') : (prodNoCarrinho.combo_itens || []); } catch(e) {}
            filhos.forEach(f => {
                if (Number(f.produto_id) === Number(idProdutoAlvo)) {
                    totalNoCarrinho += (Number(f.quantidade) || 1);
                }
            });
        }
    });
    return totalNoCarrinho;
}

function validarEstoqueParaAdicao(produto, qtdParaAdicionar, ignorarIndex = -1) {
    if (!produto || produto._esgotadoHoje) return false;

    // 1. Verifica o estoque do próprio produto
    if (produto.controlar_estoque === true) {
        const estoqueTotal = Number(produto.estoque) || 0;
        const jaNoCarrinho = contarUsoProdutoNoCarrinho(produto.id, ignorarIndex);
        if (jaNoCarrinho + qtdParaAdicionar > estoqueTotal) {
            const disponivel = Math.max(0, estoqueTotal - jaNoCarrinho);
            if (disponivel === 0) {
                alert(`⚠️ Você já colocou no carrinho todas as ${estoqueTotal} unidade(s) disponíveis de "${produto.nome}"!`);
            } else {
                alert(`⚠️ Temos apenas ${estoqueTotal} unidade(s) de "${produto.nome}" no momento (você já tem ${jaNoCarrinho} no carrinho).`);
            }
            return false;
        }
    }

    // 2. Se for um Combo, verifica o estoque de cada produto que faz parte dele
    if (produto.is_combo === true || produto.is_combo === 'true') {
        let filhos = [];
        try { filhos = typeof produto.combo_itens === 'string' ? JSON.parse(produto.combo_itens || '[]') : (produto.combo_itens || []); } catch(e) {}
        
        for (let f of filhos) {
            const prodFilho = produtosDaNuvem.find(p => Number(p.id) === Number(f.produto_id));
            if (prodFilho && prodFilho.controlar_estoque === true) {
                const estoqueFilho = Number(prodFilho.estoque) || 0;
                const jaNoCarrinhoFilho = contarUsoProdutoNoCarrinho(prodFilho.id, ignorarIndex);
                const qtdNecessaria = (Number(f.quantidade) || 1) * qtdParaAdicionar;
                
                if (jaNoCarrinhoFilho + qtdNecessaria > estoqueFilho) {
                    alert(`⚠️ Estoque insuficiente de "${prodFilho.nome}" para adicionar mais unidades deste combo (Restam ${estoqueFilho} un. no total).`);
                    return false;
                }
            }
        }
    }

    return true;
}

function verificarAdicao(id) {
    const produto = produtosDaNuvem.find(p => p.id === id);
    if (!produto) return;

    // 🛑 Verifica se ainda há estoque disponível (descontando o que já está no carrinho) antes de abrir o modal
    if (!validarEstoqueParaAdicao(produto, 1)) return;
    
    // 🍔 CÉREBRO DOS COMBOS (NOVO)
    if (produto.is_combo === true || produto.is_combo === 'true') {
        abrirModalCombo(produto);
        return;
    }
    
    abrirModalEscolha(produto);
}

function abrirModalEscolha(produto, isEditing = false) {
    produtoEmSelecao = produto;
    
    if (isEditing) {
        escolhasAtuais = JSON.parse(JSON.stringify(carrinho[editandoIndex].escolhas || []));
        quantidadeModal = 1;
        const seletorQtd = document.getElementById('seletor-quantidade-modal');
        if(seletorQtd) seletorQtd.style.display = 'none';
    } else {
        escolhasAtuais = [];
        quantidadeModal = 1; 
        editandoIndex = -1;
        const seletorQtd = document.getElementById('seletor-quantidade-modal');
        if(seletorQtd) seletorQtd.style.display = 'flex';
    }
    
    if(!isEditing) registrarEventoFunil('Visualizou Produto', produto.nome);

    if(document.getElementById('quantidade-modal-display')) {
        document.getElementById('quantidade-modal-display').innerText = quantidadeModal;
    }

    const topo = document.getElementById('detalhes-produto-topo');
    
    const descricaoHTML = produto.descricao && produto.descricao !== 'null'
        ? `<p style="color: #64748b; font-size: 0.92rem; margin-top: 8px; line-height: 1.45; text-align: left;">${produto.descricao}</p>`
        : ``;

    const visualTopo = produto.imagem_url
        ? `<div id="area-arraste" style="position: relative; margin: -20px -20px 16px -20px; width: calc(100% + 40px);">
               <div style="position: absolute; top: 12px; left: 50%; transform: translateX(-50%); width: 48px; height: 5px; background: rgba(255,255,255,0.92); border-radius: 999px; z-index: 10; box-shadow: 0 2px 6px rgba(0,0,0,0.3);"></div>
               <img src="${produto.imagem_url}" onclick="abrirFotoInteira(this.src)" style="width: 100%; height: 230px; object-fit: cover; border-top-left-radius: 28px; border-top-right-radius: 28px; display: block; background: #f8fafc; cursor: pointer;">
           </div>`
        : `<div id="area-arraste" style="position: relative; font-size: 4rem; padding-top: 20px; padding-bottom: 10px; text-align: center;">
               <div style="position: absolute; top: 6px; left: 50%; transform: translateX(-50%); width: 48px; height: 5px; background: #cbd5e1; border-radius: 999px; z-index: 10;"></div>
               ${produto.emoji || '🍦'}
           </div>`;

    const temAdicionais = produto.grupos_ids && produto.grupos_ids.length > 0;
    const htmlFaixaComplementos = temAdicionais 
        ? `<div style="background: #f1f5f9; margin: 16px -20px 0 -20px; padding: 12px 20px; border-top: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0;">
            <p style="color: #0f172a; margin: 0; font-weight: 800; font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.05em; text-align: left;">Personalize seu pedido</p>
           </div>`
        : ``;

    topo.innerHTML = `
        ${visualTopo}
        <h2 style="margin: 0; color: #0f172a; font-size: 1.38rem; font-weight: 800; text-align: left;">${produto.nome}</h2>
        ${descricaoHTML}
        ${htmlFaixaComplementos}
    `;

    const container = document.getElementById('container-grupos-opcoes');
    container.innerHTML = '';
    
    if (temAdicionais) {
        const gruposDoProduto = produto.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);
        
        gruposDoProduto.forEach(grupo => {
            // 🔥 Sobe automaticamente os adicionais em promoção para o topo da lista
            const itensAtivos = (grupo.itens || [])
                .filter(item => item.ativo !== false)
                .sort((a, b) => (b.em_promocao === true ? 1 : 0) - (a.em_promocao === true ? 1 : 0));
            if (itensAtivos.length === 0) return;

            const limiteAtual = obterLimiteDoGrupoNoProduto(grupo.id);

            let itensHtml = itensAtivos.map((item, idx) => {
                let precoNormal = Number(item.preco) || 0;
                const temPromo = item.em_promocao === true && item.preco_promocional !== undefined && item.preco_promocional !== null && !isNaN(Number(item.preco_promocional));
                let precoSeguro = temPromo ? Number(item.preco_promocional) : precoNormal;
                let nomeCompleto = item.nome.replace(/'/g, "\\'"); 
                let identificador = `opc-${grupo.id}-${idx}`;

                const escolhaExistente = escolhasAtuais.find(e => e.nome === nomeCompleto && e.grupoId === grupo.id);
                const qtdExistente = escolhaExistente ? escolhaExistente.quantidade : 0;
                const isChecked = qtdExistente > 0 ? 'checked' : '';

                let tagHtml = '';
                let nomeLimpoVisual = nomeCompleto;
                const matchTag = nomeCompleto.match(/\[(.*?)\]/); 
                
                if (matchTag) {
                    tagHtml += `<span class="tag-recomendacao">${matchTag[1]}</span>`;
                    nomeLimpoVisual = nomeCompleto.replace(/\[.*?\]/, '').trim(); 
                }

                const limiteItemRaw = Number(item.limite_max) || 0;
                const limiteDoItem = (limiteItemRaw > 0) ? Math.min(limiteItemRaw, limiteAtual) : limiteAtual;

                if (temPromo) {
                    let textoBadgePromo = '🔥 PROMO';
                    if (precoSeguro === 0) {
                        textoBadgePromo = '🔥 GRÁTIS HOJE';
                    } else if (precoNormal > 0 && precoSeguro < precoNormal) {
                        const pctOff = Math.round(((precoNormal - precoSeguro) / precoNormal) * 100);
                        if (pctOff >= 5) textoBadgePromo = `🔥 -${pctOff}% OFF`;
                    }
                    tagHtml += `<span class="badge-promo-adicional">${textoBadgePromo}</span>`;
                } else if (topAdicionaisGlobais.includes(nomeLimpoVisual.trim())) {
                    tagHtml += `<span style="font-size: 0.65rem; background: #dcfce7; color: #15803d; padding: 3px 8px; border-radius: 999px; font-weight: 800; border: 1px solid #bbf7d0; margin-left: 6px; vertical-align: middle;">🔥 Favorito</span>`;
                }

                if (limiteItemRaw > 0 && limiteDoItem < limiteAtual) {
                    tagHtml += `<span style="font-size: 0.65rem; background: #fff7ed; color: #c2410c; padding: 3px 8px; border-radius: 999px; font-weight: 800; border: 1px solid #fed7aa; margin-left: 6px; vertical-align: middle;">Máx. ${limiteDoItem}x</span>`;
                }

                const imgThumb = item.imagem_url
                    ? `<img src="${item.imagem_url}" onclick="event.stopPropagation(); abrirFotoInteira(this.src)" style="width: 52px; height: 52px; border-radius: 12px; object-fit: cover; border: ${temPromo ? '2px solid #fb7185' : '1px solid #e2e8f0'}; flex-shrink: 0; cursor: zoom-in;">`
                    : ``; 

                const precoVisualHtml = temPromo
                    ? `<div style="display: flex; align-items: center; gap: 6px;">
                           ${precoNormal > 0 ? `<span style="text-decoration: line-through; color: #94a3b8; font-size: 0.8rem; font-weight: 600;">+ ${precoNormal.toFixed(2).replace('.', ',')}</span>` : ''}
                           <span style="color: #10b981; font-size: 0.92rem; font-weight: 800;">${precoSeguro > 0 ? '+ ' + precoSeguro.toFixed(2).replace('.', ',') : 'Grátis!'}</span>
                       </div>`
                    : `<span style="color: ${precoSeguro > 0 ? '#64748b' : '#10b981'}; font-size: 0.84rem; font-weight: 700;">${precoSeguro > 0 ? '+ ' + precoSeguro.toFixed(2).replace('.', ',') : 'Grátis'}</span>`;

                const nomePrecoHtml = `
                    <div style="display: flex; flex-direction: column; gap: 3px; justify-content: center;">
                        <div style="display: flex; align-items: center; flex-wrap: wrap;">
                            <span style="font-weight: ${temPromo ? '800' : '600'}; color: ${temPromo ? '#9f1239' : '#0f172a'}; font-size: 0.95rem; line-height: 1.25;">${nomeLimpoVisual}</span>
                            ${tagHtml}
                        </div>
                        ${precoVisualHtml}
                    </div>
                `;

                const classeCardPromo = temPromo ? 'item-opcional-card item-opcional-promo' : 'item-opcional-card';

                if (limiteAtual === 1) { 
                    return `
                    <div class="${classeCardPromo}" onclick="toggleOpcional(${grupo.id}, '${nomeCompleto}', ${precoSeguro}, '${identificador}')" style="display:flex; justify-content:space-between; align-items:center; padding: 12px 8px; border-bottom: 1px solid #f1f5f9; cursor:pointer;">
                        <div style="display:flex; align-items:center; gap:12px; flex: 1;">
                            ${imgThumb}
                            ${nomePrecoHtml}
                        </div>
                        <div style="flex-shrink: 0; padding-left: 10px; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px;">
                            <input type="checkbox" id="${identificador}" ${isChecked} style="accent-color:var(--cor-primaria, #e91e63); pointer-events:none; flex-shrink: 0; width: 22px; height: 22px; margin: 0;">
                        </div>
                    </div>`;
                } else {
                    const displayBtnIni = qtdExistente > 0 ? 'none' : 'flex';
                    const displayControle = qtdExistente > 0 ? 'flex' : 'none';
                    return `
                    <div class="${classeCardPromo}" style="display:flex; justify-content:space-between; align-items:center; padding: 12px 8px; border-bottom: 1px solid #f1f5f9;">
                        <div style="display:flex; align-items:center; gap:12px; flex: 1;">
                            ${imgThumb}
                            ${nomePrecoHtml}
                        </div>
                        <div style="flex-shrink: 0; padding-left: 10px;">
                            <div id="btn-add-ini-${identificador}" onclick="alterarQtdOpcional(${grupo.id}, '${nomeCompleto}', ${precoSeguro}, 1, '${identificador}')" style="background: ${temPromo ? '#e91e63' : '#f8fafc'}; color: ${temPromo ? '#ffffff' : 'var(--cor-primaria, #e91e63)'}; border-radius: 12px; width: 44px; height: 44px; display: ${displayBtnIni}; justify-content: center; align-items: center; font-weight: 800; font-size: 1.4rem; cursor: pointer; border: 1.5px solid ${temPromo ? '#e91e63' : '#e2e8f0'}; transition: 0.2s;">
                                +
                            </div>
                            <div id="controle-qtd-${identificador}" style="display: ${displayControle}; align-items: center; background: #ffffff; border: 1.5px solid var(--cor-primaria, #e91e63); border-radius: 999px; padding: 2px; box-shadow: 0 2px 8px rgba(233, 30, 99, 0.12);">
                                <button onclick="alterarQtdOpcional(${grupo.id}, '${nomeCompleto}', ${precoSeguro}, -1, '${identificador}')" style="background: none; border: none; font-size: 1.25rem; font-weight: 700; color: #475569; cursor: pointer; width: 38px; height: 40px; display: flex; justify-content: center; align-items: center;">-</button>
                                <span id="${identificador}" style="font-weight: 800; font-size: 0.98rem; color: #0f172a; min-width: 24px; text-align: center;">${qtdExistente}</span>
                                <button id="btn-mais-${identificador}" onclick="alterarQtdOpcional(${grupo.id}, '${nomeCompleto}', ${precoSeguro}, 1, '${identificador}')" style="background: none; border: none; font-size: 1.25rem; font-weight: 700; color: var(--cor-primaria, #e91e63); cursor: pointer; width: 38px; height: 40px; display: flex; justify-content: center; align-items: center; opacity: ${qtdExistente >= limiteDoItem ? '0.35' : '1'}; transition: opacity 0.2s;">+</button>
                            </div>
                        </div>
                    </div>`;
                }
            }).join('');

            const minimoAtual = obterMinimoDoGrupoNoProduto(grupo.id);
            const isObrigatorio = minimoAtual > 0;
            const textoObrigatorio = minimoAtual > 1
                ? (minimoAtual === limiteAtual ? `Obrigatório (${minimoAtual})` : `Obrigatório (mín. ${minimoAtual})`)
                : 'Obrigatório';
            const badgeObrigatorio = isObrigatorio
                ? `<span style="font-size:0.68rem; color: #b91c1c; background: #fee2e2; padding: 3px 8px; border-radius: 999px; margin-left: 8px; font-weight: 800;">${textoObrigatorio}</span>`
                : `<span style="font-size:0.68rem; color: #64748b; background: #e2e8f0; padding: 3px 8px; border-radius: 999px; margin-left: 8px; font-weight: 700;">Opcional</span>`;

            // 👇 CORRIGIDO: Adicionado id="cabecalho-grupo-${grupo.id}" e class="badge-contador-grupo"
            container.innerHTML += `
                <div id="grupo-opcoes-${grupo.id}" style="margin-bottom: 22px; margin-top: 16px; scroll-margin-top: 16px;">
                    <div id="cabecalho-grupo-${grupo.id}" class="cabecalho-grupo" style="background: #f8fafc; border: 1px solid #e2e8f0; padding: 12px 14px; border-radius: 14px; display:flex; justify-content:space-between; align-items: center; transition: all 0.25s ease;">
                        <strong style="color:#0f172a; font-size: 0.98rem; display: flex; align-items: center; flex-wrap: wrap;">${grupo.nome} ${badgeObrigatorio}</strong>
                        <span class="badge-contador-grupo" style="font-size:0.72rem; color: white; background: #0f172a; padding: 4px 10px; border-radius: 999px; font-weight: 700; flex-shrink: 0; transition: all 0.25s ease;">0/${limiteAtual}</span>
                    </div>
                    ${itensHtml}
                </div>`;
        });

        // Inicializa o visual dos contadores (especialmente útil ao Editar um item)
        gruposDoProduto.forEach(grupo => {
            atualizarContadorGrupo(grupo.id, obterLimiteDoGrupoNoProduto(grupo.id));
        });
    }
    
    atualizarPrecoDinamico();

    const btnResgate = document.getElementById('btn-resgatar-pontos');
    const btnAddNormal = document.getElementById('btn-adicionar-normal');
    const clienteSalvo = localStorage.getItem('icesoft_cliente');
    let clienteLogado = null;
    try { if (clienteSalvo) clienteLogado = JSON.parse(clienteSalvo); } catch(e) {}

    if (btnAddNormal) {
        btnAddNormal.setAttribute('onclick', 'confirmarEscolhasEAdicionar(false)');
        
        if (isEditing) {
            btnAddNormal.innerHTML = `<span style="font-weight: 700; font-size: 1rem;">Salvar Edição</span><strong id="preco-dinamico" style="font-size: 1.1rem; font-weight: 800;">R$ 0,00</strong>`;
            btnAddNormal.style.background = '#00bcd4';
        } else {
            btnAddNormal.innerHTML = `<span style="font-weight: 700; font-size: 1rem;">Adicionar</span><strong id="preco-dinamico" style="font-size: 1.1rem; font-weight: 800;">R$ 0,00</strong>`;
            btnAddNormal.style.background = 'var(--cor-primaria, #e91e63)';
        }
    }

    if (btnResgate) {
        if (produto.pontos_resgate > 0 && !isEditing) {
            btnResgate.style.display = 'flex';
            let txtCusto = produto.resgate_dinheiro > 0 
                ? `${produto.pontos_resgate} pts + R$ ${Number(produto.resgate_dinheiro).toFixed(2).replace('.', ',')}` 
                : `${produto.pontos_resgate} pts (Grátis)`;

            if (clienteLogado && Number(clienteLogado.pontos_acumulados) >= Number(produto.pontos_resgate)) {
                btnResgate.setAttribute('onclick', 'confirmarEscolhasEAdicionar(true)');
                btnResgate.style.background = '#ecfeff';
                btnResgate.style.color = '#0e7490';
                btnResgate.style.border = '2px solid #06b6d4';
                document.getElementById('texto-resgate-dinamico').innerText = `🎁 Trocar meus pontos: ${txtCusto}`;
            } else if (clienteLogado) {
                let saldoAtual = Number(clienteLogado.pontos_acumulados) || 0;
                let faltamPts = Number(produto.pontos_resgate) - saldoAtual;
                btnResgate.setAttribute('onclick', `alert('🍦 Você tem ${saldoAtual} pontos de troca e este produto precisa de ${produto.pontos_resgate} pontos.\\n\\nFaltam apenas ${faltamPts} pontos! Continue comprando produtos com o selo (+ pts) para juntar e trocar.')`);
                btnResgate.style.background = '#f8fafc';
                btnResgate.style.color = '#64748b';
                btnResgate.style.border = '1px dashed #cbd5e1';
                document.getElementById('texto-resgate-dinamico').innerText = `🔒 Troque por ${txtCusto} (Faltam ${faltamPts} pts)`;
            } else {
                btnResgate.setAttribute('onclick', `fecharModalOpcoes(); mudarAba('aba-clube', document.querySelectorAll('.bottom-nav .nav-item')[1]); iniciarLoginCliente();`);
                btnResgate.style.background = '#fffbeb';
                btnResgate.style.color = '#b45309';
                btnResgate.style.border = '1px dashed #fcd34d';
                document.getElementById('texto-resgate-dinamico').innerText = `🔑 Faça login p/ trocar por ${txtCusto}`;
            }
        } else {
            btnResgate.style.display = 'none';
        }
    }

    document.getElementById('modal-opcoes').style.display = 'flex';
    document.body.style.overflow = 'hidden'; 
    aplicarGestoSwipe();
}

// ==========================================
// 🎨 ATUALIZAÇÃO DO CONTADOR E AUTO-SCROLL
// ==========================================
function atualizarContadorGrupo(grupoId, limiteAtual) {
    const grupoHeader = document.getElementById(`cabecalho-grupo-${grupoId}`);
    if (!grupoHeader) return;

    const minimoAtual = obterMinimoDoGrupoNoProduto(grupoId);

    let totalSelecionado = 0;
    escolhasAtuais.forEach(e => {
        if (e.grupoId === grupoId) totalSelecionado += e.quantidade;
    });

    const badgeContador = grupoHeader.querySelector('.badge-contador-grupo');
    if (!badgeContador) return;

    if (totalSelecionado >= limiteAtual) {
        badgeContador.innerHTML = `${totalSelecionado}/${limiteAtual} Completo ✓`;
        badgeContador.style.background = '#10b981';
        badgeContador.style.color = '#ffffff';
        grupoHeader.style.background = '#ecfdf5';
        grupoHeader.style.borderColor = '#a7f3d0';
    } else if (minimoAtual > 0 && totalSelecionado >= minimoAtual) {
        badgeContador.innerHTML = `${totalSelecionado}/${limiteAtual} Mín. OK ✓`;
        badgeContador.style.background = '#10b981';
        badgeContador.style.color = '#ffffff';
        grupoHeader.style.background = '#ecfdf5';
        grupoHeader.style.borderColor = '#a7f3d0';
    } else if (totalSelecionado > 0) {
        const faltam = minimoAtual > totalSelecionado ? ` • Falta ${minimoAtual - totalSelecionado}` : ' escolhidos';
        badgeContador.innerHTML = `${totalSelecionado}/${limiteAtual}${faltam}`;
        badgeContador.style.background = '#f59e0b';
        badgeContador.style.color = '#ffffff';
        grupoHeader.style.background = '#fffbeb';
        grupoHeader.style.borderColor = '#fde68a';
    } else {
        const textoRegra = minimoAtual > 0
            ? (minimoAtual === limiteAtual ? `Escolha ${minimoAtual}` : `Mín. ${minimoAtual}`)
            : `Até ${limiteAtual}`;
        badgeContador.innerHTML = `0/${limiteAtual} • ${textoRegra}`;
        badgeContador.style.background = '#0f172a';
        badgeContador.style.color = '#ffffff';
        grupoHeader.style.background = '#f8fafc';
        grupoHeader.style.borderColor = '#e2e8f0';
    }
}

// 🪄 GATILHO DE AUTO-SCROLL: Desliza suavemente para o próximo grupo assim que o atual é completado
function verificarProximoGrupoPendente(grupoAtualId) {
    if (!produtoEmSelecao || !produtoEmSelecao.grupos_ids) return;

    const gruposDoProduto = produtoEmSelecao.grupos_ids
        .map(id => gruposGlobais.find(g => g.id === Number(id)))
        .filter(g => g && g.ativo !== false);

    const indexAtual = gruposDoProduto.findIndex(g => g.id === grupoAtualId);
    if (indexAtual === -1) return;

    // Procura o próximo grupo abaixo que ainda não atingiu o limite máximo
    for (let i = indexAtual + 1; i < gruposDoProduto.length; i++) {
        let proximoGrupo = gruposDoProduto[i];
        let limiteProximo = obterLimiteDoGrupoNoProduto(proximoGrupo.id);
        let selecionadosNesse = escolhasAtuais
            .filter(e => e.grupoId === proximoGrupo.id)
            .reduce((s, e) => s + e.quantidade, 0);

        if (selecionadosNesse < limiteProximo) {
            const elementoProximo = document.getElementById(`grupo-opcoes-${proximoGrupo.id}`);
            if (elementoProximo) {
                setTimeout(() => {
                    elementoProximo.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 220);
            }
            break;
        }
    }
}

function toggleOpcional(grupoId, nomeItem, preco, chkId) {
    const grupo = gruposGlobais.find(g => g.id === grupoId);
    const limiteAtual = obterLimiteDoGrupoNoProduto(grupoId); 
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
                document.querySelectorAll(`input[id^="opc-${grupoId}-"]`).forEach(c => c.checked = false);
            }
        } else {
            if (escolhasNoGrupo.length >= limiteAtual) {
                alert(`⚠️ Você só pode escolher até ${limiteAtual} opção(ões) em ${grupo.nome}.`);
                return; 
            }
        }
        
        escolhasAtuais.push({ grupoId, nome: nomeItem, preco: Number(preco), quantidade: 1 });
        chk.checked = true;

        // Verifica quantos itens ficaram selecionados neste grupo e dispara o Auto-Scroll se completou
        const totalAgora = escolhasAtuais
            .filter(e => e.grupoId === grupoId)
            .reduce((s, e) => s + e.quantidade, 0);

        if (totalAgora >= limiteAtual) {
            verificarProximoGrupoPendente(grupoId);
        }
    }

    atualizarContadorGrupo(grupoId, limiteAtual);
    atualizarPrecoDinamico();
}

function alterarQtdOpcional(grupoId, nomeItem, preco, delta, spanId) {
    const grupo = gruposGlobais.find(g => g.id === grupoId);
    const limiteAtual = obterLimiteDoGrupoNoProduto(grupoId);
    const limiteDoItem = obterLimiteDoAdicional(grupo, nomeItem, limiteAtual);
    
    let totalSelecionadoNoGrupo = 0;
    escolhasAtuais.forEach(e => {
        if (e.grupoId === grupoId) totalSelecionadoNoGrupo += e.quantidade;
    });

    const index = escolhasAtuais.findIndex(e => e.nome === nomeItem && e.grupoId === grupoId);
    let itemAtual = index > -1 ? escolhasAtuais[index] : null;
    let qtdAtual = itemAtual ? itemAtual.quantidade : 0;

    if (delta > 0) { 
        if (qtdAtual >= limiteDoItem) {
            const nomeExib = String(nomeItem || '').replace(/\[.*?\]/, '').trim();
            return alert(`⚠️ Você pode escolher no máximo ${limiteDoItem}x "${nomeExib}" por produto.`);
        }
        if (totalSelecionadoNoGrupo >= limiteAtual) {
            return alert(`Você só pode escolher até ${limiteAtual} opção(ões) em ${grupo.nome}`);
        }
        qtdAtual++;
        totalSelecionadoNoGrupo++;
        if (itemAtual) {
            itemAtual.quantidade = qtdAtual;
        } else {
            escolhasAtuais.push({ grupoId, nome: nomeItem, preco: Number(preco), quantidade: qtdAtual });
        }
    } else if (delta < 0) { 
        if (qtdAtual > 0) {
            qtdAtual--;
            totalSelecionadoNoGrupo--;
            if (qtdAtual === 0) {
                escolhasAtuais.splice(index, 1); 
            } else {
                itemAtual.quantidade = qtdAtual;
            }
        }
    }

    document.getElementById(spanId).innerText = qtdAtual;
    
    const btnIni = document.getElementById(`btn-add-ini-${spanId}`);
    const controleQtd = document.getElementById(`controle-qtd-${spanId}`);
    if (btnIni && controleQtd) {
        if (qtdAtual > 0) {
            btnIni.style.display = 'none';
            controleQtd.style.display = 'flex';
        } else {
            btnIni.style.display = 'flex';
            controleQtd.style.display = 'none';
        }
    }

    const btnMais = document.getElementById(`btn-mais-${spanId}`);
    if (btnMais) {
        btnMais.style.opacity = qtdAtual >= limiteDoItem ? '0.35' : '1';
    }

    atualizarContadorGrupo(grupoId, limiteAtual);
    atualizarPrecoDinamico();

    // Se o cliente acabou de atingir o limite máximo do grupo (ex: 3/3), desliza para o próximo grupo!
    if (delta > 0 && totalSelecionadoNoGrupo >= limiteAtual) {
        verificarProximoGrupoPendente(grupoId);
    }
}

function alterarQuantidadeModal(delta) {
    let novaQuantidade = quantidadeModal + delta;
    
    if (delta > 0) {
        if (!validarEstoqueParaAdicao(produtoEmSelecao, novaQuantidade, editandoIndex)) {
            return;
        }
    }

    quantidadeModal = novaQuantidade;
    if (quantidadeModal < 1) quantidadeModal = 1; 
    
    const display = document.getElementById('quantidade-modal-display');
    if(display) display.innerText = quantidadeModal;
    
    atualizarPrecoDinamico();
}

function atualizarPrecoDinamico() {
    let precoBase = Number(produtoEmSelecao.preco);
    if (isPromocaoAtivaAgora(produtoEmSelecao)) {
        if (produtoEmSelecao.tipo_promocao === 'porcentagem') {
            precoBase -= precoBase * (Number(produtoEmSelecao.valor_promocao) / 100);
        } else if (produtoEmSelecao.tipo_promocao === 'fixo') {
            precoBase -= Number(produtoEmSelecao.valor_promocao);
        }
        if (precoBase < 0) precoBase = 0;
    }

    const valorComplementos = escolhasAtuais.reduce((soma, e) => soma + (Number(e.preco) * e.quantidade), 0);
    const valorUnidade = precoBase + valorComplementos;
    const totalGeral = valorUnidade * quantidadeModal;
    
    document.getElementById('preco-dinamico').innerText = `R$ ${totalGeral.toFixed(2).replace('.', ',')}`;
}

// 👇 FUNÇÃO RESTAURADA: Confirma as escolhas e adiciona o produto na sacola
function confirmarEscolhasEAdicionar(isResgate = false) {
    registrarEventoFunil('Adicionou ao Carrinho', produtoEmSelecao.nome);

    if (produtoEmSelecao.grupos_ids && produtoEmSelecao.grupos_ids.length > 0) {
        const gruposDoProduto = produtoEmSelecao.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);
        for (let grupo of gruposDoProduto) {
            const itensAtivos = (grupo.itens || []).filter(item => item.ativo !== false);
            if (itensAtivos.length === 0) continue;

            const minimoAtual = obterMinimoDoGrupoNoProduto(grupo.id);
            if (minimoAtual > 0) {
                const totalNesteGrupo = escolhasAtuais
                    .filter(e => e.grupoId === grupo.id)
                    .reduce((soma, e) => soma + (Number(e.quantidade) || 1), 0);

                if (totalNesteGrupo < minimoAtual) {
                    const faltam = minimoAtual - totalNesteGrupo;
                    const grupoElemento = document.getElementById(`grupo-opcoes-${grupo.id}`);
                    if (grupoElemento) {
                        grupoElemento.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        
                        const cabecalho = grupoElemento.querySelector('.cabecalho-grupo');
                        if (cabecalho) {
                            cabecalho.style.border = '2px solid #ef4444';
                            cabecalho.style.boxShadow = '0 0 15px rgba(239, 68, 68, 0.25)';
                            setTimeout(() => {
                                cabecalho.style.border = '1px solid #e2e8f0';
                                cabecalho.style.boxShadow = 'none';
                            }, 1500);
                        }
                    }
                    
                    setTimeout(() => {
                        const msgQtd = minimoAtual === 1
                            ? `Por favor, selecione pelo menos 1 opção!`
                            : `Por favor, selecione pelo menos ${minimoAtual} opções (faltam ${faltam})!`;
                        alert(`⚠️ O grupo "${grupo.nome}" exige no mínimo ${minimoAtual} escolha(s).\n${msgQtd}`);
                    }, 250);
                    
                    return; 
                }
            }
        }
    }

    let nomeFinal = produtoEmSelecao.nome;
    if (escolhasAtuais.length > 0) {
        let stringComplementos = escolhasAtuais.map(e => {
            if (e.quantidade > 1) return `${e.quantidade}x ${e.nome}`;
            return e.nome;
        }).join(', ');
        nomeFinal += ` (${stringComplementos})`;
    }

    let precoBase = Number(produtoEmSelecao.preco);
    if (isPromocaoAtivaAgora(produtoEmSelecao)) {
        if (produtoEmSelecao.tipo_promocao === 'porcentagem') {
            precoBase -= precoBase * (Number(produtoEmSelecao.valor_promocao) / 100);
        } else if (produtoEmSelecao.tipo_promocao === 'fixo') {
            precoBase -= Number(produtoEmSelecao.valor_promocao);
        }
        if (precoBase < 0) precoBase = 0; 
    }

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
                        let qtdMultiplicada = ins.qtd * (escolha.quantidade || 1);
                        insumosConsolidados.push({ id_insumo: ins.id_insumo, qtd: qtdMultiplicada, custo: ins.custo_unitario });
                        custoTotalFicha += (qtdMultiplicada * ins.custo_unitario);
                    });
                } catch(e) {}
            }
        }
    });

    const valorComplementos = escolhasAtuais.reduce((soma, e) => soma + (Number(e.preco) * e.quantidade), 0);
    let precoFinal = Number((precoBase + valorComplementos).toFixed(2));

    let pontosUsados = 0;
    let pontosGanhos = 0;

    if (isResgate) {
        precoFinal = Number(((Number(produtoEmSelecao.resgate_dinheiro) || 0) + valorComplementos).toFixed(2));
        pontosUsados = Number(produtoEmSelecao.pontos_resgate) || 0;
        nomeFinal = "🎁 [RESGATE] " + nomeFinal;
    } else {
        pontosGanhos = Number(produtoEmSelecao.pontos_ganhos) || 0;
    }
    
    if (editandoIndex > -1) {
        carrinho[editandoIndex] = {
            nome: nomeFinal,
            preco: precoFinal,
            custo_unitario: custoTotalFicha,
            insumos: insumosConsolidados,
            isResgate: isResgate,
            pontosUsados: pontosUsados,
            pontosGanhos: pontosGanhos,
            produtoId: produtoEmSelecao.id,
            escolhas: JSON.parse(JSON.stringify(escolhasAtuais))
        };
        editandoIndex = -1;
        atualizarBarraCarrinho();
        
        if (document.getElementById('modal-checkout').style.display === 'flex') {
            renderizarResumoCarrinho();
        } else if (document.getElementById('modal-carrinho-cliente').style.display === 'flex') {
            renderizarListaCarrinhoCliente();
        }
    } else {
        for (let i = 0; i < quantidadeModal; i++) {
            const escolhasClonadas = JSON.parse(JSON.stringify(escolhasAtuais));
            adicionarAoCarrinho(nomeFinal, precoFinal, custoTotalFicha, insumosConsolidados, isResgate, pontosUsados, pontosGanhos, produtoEmSelecao.id, escolhasClonadas);
        }
    }
    
    fecharModalOpcoes();
}

function fecharModalOpcoes() {
    editandoIndex = -1;
    document.getElementById('modal-opcoes').style.display = 'none';
    document.body.style.overflow = 'auto'; 
}

// ✏️ O GATILHO DA EDIÇÃO
function editarItemCarrinho(index) {
    const item = carrinho[index];
    if (!item.produtoId) {
        alert("⚠️ Este item não pode ser editado. Por favor, remova-o e adicione novamente.");
        return;
    }
    const produtoOriginal = produtosDaNuvem.find(p => p.id === item.produtoId);
    if (!produtoOriginal) {
        alert("⚠️ O produto original não foi encontrado no cardápio.");
        return;
    }
    
    editandoIndex = index;
    
    // 🍔 Manda o cliente para a tela certa de edição
    if (produtoOriginal.is_combo === true || produtoOriginal.is_combo === 'true') {
        abrirModalCombo(produtoOriginal, true);
    } else {
        abrirModalEscolha(produtoOriginal, true); 
    }
}

function adicionarAoCarrinho(nome, preco, custoUnitario = 0, insumosUsados = [], isResgate = false, pontosUsados = 0, pontosGanhos = 0, produtoId = null, escolhas = []) { 
    // 👇 Guardando o DNA completo do item, incluindo as escolhas e o ID
    carrinho.push({ nome, preco: Number(preco), custo_unitario: custoUnitario, insumos: insumosUsados, isResgate, pontosUsados, pontosGanhos, produtoId, escolhas }); 
    atualizarBarraCarrinho();
    
    const modalCheckout = document.getElementById('modal-checkout');
    if (modalCheckout && modalCheckout.style.display === 'flex') {
        renderizarResumoCarrinho(); 
    }
}

function atualizarBarraCarrinho() {
    const barra = document.getElementById('carrinho-flutuante');
    
    // 1. Atualiza primeiro a barra de cupom para saber se ela está visível na tela
    if (typeof atualizarBarraCupom === 'function') atualizarBarraCupom();

    if (carrinho.length > 0) {
        barra.classList.replace('carrinho-oculto', 'carrinho-visivel');
        barra.style.display = 'flex';

        // 👇 POSICIONAMENTO INTELIGENTE: Se a barra de cupom estiver ativa, a pílula da sacola flutua acima dela (148px). Se não, fica em 84px.
        const barraCupom = document.getElementById('barra-cupom-flutuante');
        const cupomVisivel = barraCupom && barraCupom.style.display !== 'none';
        barra.style.setProperty('bottom', cupomVisivel ? '148px' : '84px', 'important');

        // Gatilho da pulsação suave
        const btnCarrinho = barra.querySelector('.btn-whatsapp');
        if (btnCarrinho) {
            btnCarrinho.classList.remove('botao-pulsando');
            void btnCarrinho.offsetWidth;
            btnCarrinho.classList.add('botao-pulsando');
        }
        
        let subtotal = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
        
        let desconto = 0;
        if (cupomAtivo) {
            let valorCupomNum = Number(cupomAtivo.valor) || 0;
            desconto = cupomAtivo.tipo === 'porcentagem' ? subtotal * (valorCupomNum / 100) : valorCupomNum;
        }
        
        let totalFinal = subtotal - desconto;
        if(totalFinal < 0) totalFinal = 0;

        document.getElementById('carrinho-qtd').innerText = `${carrinho.length} item(ns)`;
        document.getElementById('carrinho-total').innerText = `R$ ${totalFinal.toFixed(2).replace('.', ',')}`;
    } else {
        barra.classList.replace('carrinho-visivel', 'carrinho-oculto');
        barra.style.display = 'none';
    }

    // 🛍️ Salva a sacola no celular e avisa o radar de recuperação
    if (typeof salvarCarrinhoNaMemoria === 'function') salvarCarrinhoNaMemoria();
    if (typeof sincronizarCarrinhoNuvem === 'function') sincronizarCarrinhoNuvem();
}

function renderizarResumoCarrinho() {
    const container = document.getElementById('lista-resumo-itens');
    if (carrinho.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:#999; font-size:0.8rem;">Carrinho vazio</p>';
        return fecharModalCheckout();
    }
    container.innerHTML = '';
    carrinho.forEach((item, index) => {
        let nomePrincipal = item.nome;
        if (nomePrincipal.includes('(')) {
            nomePrincipal = nomePrincipal.substring(0, nomePrincipal.indexOf('(')).trim();
            nomePrincipal += ` <span style="font-size: 0.75rem; color: #888; font-weight: normal; display: block; margin-top: 2px;">(Detalhes definidos no carrinho)</span>`;
        }

        container.innerHTML += `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; font-size:0.85rem; border-bottom:1px solid #eee; padding-bottom:5px;">
                <div style="flex:1; padding-right: 10px;"><strong>${nomePrincipal}</strong><br><span style="color:var(--cor-primaria, #e91e63); font-weight: bold;">R$ ${item.preco.toFixed(2).replace('.', ',')}</span></div>
                <div style="display: flex; gap: 8px; flex-shrink: 0;">
                    <button onclick="editarItemCarrinho(${index})" style="background:none; border:none; color:#00bcd4; cursor:pointer; padding:5px; display: flex; align-items: center;" title="Editar"><span class="material-symbols-outlined" style="font-size: 1.4rem;">edit</span></button>
                    <button onclick="removerItemCarrinho(${index})" style="background:none; border:none; color:#f44336; cursor:pointer; padding:5px; display: flex; align-items: center;" title="Remover"><span class="material-symbols-outlined" style="font-size: 1.4rem;">delete</span></button>
                </div>
            </div>
        `;
    });
    atualizarTotalCheckout();
}

function removerItemCarrinho(index) { 
    carrinho.splice(index, 1); 
    atualizarBarraCarrinho(); // Recalcula a matemática e invalida cupons primeiro!
    renderizarResumoCarrinho(); // Depois desenha o checkout
}

async function aplicarCupom() {
    const input = document.getElementById('input-cupom');
    const codigo = input.value.trim().toUpperCase();
    const msg = document.getElementById('msg-cupom');
    
    // Captura o telefone para o servidor investigar
    const telefoneBruto = document.getElementById('cliente-telefone').value.trim();

    let subtotal = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);

    if (!codigo) { 
        cupomAtivo = null; 
        msg.style.display = 'none'; 
        atualizarTotalCheckout(); 
        return; 
    }

    if (!telefoneBruto) {
        msg.innerText = "⚠️ Preencha seu WhatsApp primeiro para podermos validar o cupom!";
        msg.style.color = "#FF9800";
        msg.style.display = 'block';
        cupomAtivo = null;
        atualizarTotalCheckout();
        return;
    }

    const telefoneFormatado = padronizarTelefone(telefoneBruto);

    msg.innerText = "⏳ Validando cupom...";
    msg.style.color = "#555";
    msg.style.display = 'block';

    try {
        // Envia o código e o telefone para a rota blindada que criamos no server.js
        const res = await fetch(`${API_URL}/cupons/validar`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ codigo: codigo, telefone: telefoneFormatado, subtotal: subtotal })
        });

        const data = await res.json();

        // Se o servidor barrar (já usado, limite, etc), mostra o erro e anula o cupom
        if (!res.ok || data.erro) {
            msg.innerText = `❌ ${data.erro || "Cupom inválido."}`;
            msg.style.color = "#f44336";
            msg.style.display = 'block';
            cupomAtivo = null;
            atualizarTotalCheckout();
            return;
        }

        // ✅ Passou na auditoria blindada do servidor!
        cupomAtivo = data.cupom;
        const textoDesconto = cupomAtivo.tipo === 'porcentagem' ? `${cupomAtivo.valor}%` : `R$ ${Number(cupomAtivo.valor).toFixed(2).replace('.', ',')}`;
        msg.innerText = `✅ Cupom de ${textoDesconto} aplicado!`;
        msg.style.color = "#25D366";
        msg.style.display = 'block';
        
        atualizarTotalCheckout();

    } catch (e) {
        msg.innerText = "❌ Erro ao validar. Verifique a internet e tente de novo.";
        msg.style.color = "#f44336";
        cupomAtivo = null;
        atualizarTotalCheckout();
    }
}

function atualizarBotaoCTA() {
    const btnAvancar = document.getElementById('btn-avancar-checkout');
    if (!btnAvancar) return;

    if (passoCheckoutAtual === 1) {
        btnAvancar.innerText = 'Continuar para Pagamento';
        btnAvancar.style.background = 'var(--cor-primaria)';
        return;
    }

    const totalDisplay = document.getElementById('total-checkout-display');
    const valorTotalStr = totalDisplay ? totalDisplay.textContent : 'R$ 0,00';
    
    const chkDividido = document.getElementById('chk-pagamento-dividido');
    const isDividido = chkDividido && chkDividido.checked;

    if (isDividido) {
        const metodo1 = document.getElementById('pag-div-1-metodo').value;
        if (metodo1 === 'Pagamento via Pix Online') {
            btnAvancar.innerHTML = `Gerar Pix Parcial Seguro`;
            btnAvancar.style.background = '#32BCAD';
        } else {
            btnAvancar.innerHTML = `Finalizar Pedido • <strong>${valorTotalStr}</strong>`;
            btnAvancar.style.background = '#25D366';
        }
        return;
    }

    const pagamentoSelecionado = document.querySelector('input[name="forma_pag"]:checked');
    if (pagamentoSelecionado) {
        const pag = pagamentoSelecionado.value;
        if (pag === 'Pagamento via Pix Online') {
            btnAvancar.innerHTML = `Gerar Pix Seguro • <strong>${valorTotalStr}</strong>`;
            btnAvancar.style.background = '#32BCAD';
        } else {
            btnAvancar.innerHTML = `Finalizar Pedido • <strong>${valorTotalStr}</strong>`;
            btnAvancar.style.background = '#25D366';
        }
    } else {
        btnAvancar.innerHTML = `Finalizar Pedido • <strong>${valorTotalStr}</strong>`;
        btnAvancar.style.background = 'var(--cor-primaria)';
    }
}

// ==========================================
// 🚀 NOVO SISTEMA DE CHECKOUT EM PASSOS
// ==========================================
let passoCheckoutAtual = 1;

function restaurarDadosEntregaLocais() {
    try {
        const salvo = localStorage.getItem('icesoft_dados_entrega_local');
        if (!salvo) return;
        const dados = JSON.parse(salvo);

        const elNome = document.getElementById('cliente-nome');
        const elTel = document.getElementById('cliente-telefone');
        const elCidade = document.getElementById('cliente-cidade');
        const elBairro = document.getElementById('cliente-bairro');
        const elRua = document.getElementById('cliente-rua');
        const elNum = document.getElementById('cliente-numero');
        const elComp = document.getElementById('cliente-complemento');

        if (dados.nome && elNome && !elNome.value) elNome.value = dados.nome;
        if (dados.telefone && elTel && !elTel.value) elTel.value = dados.telefone;
        if (dados.cidade && elCidade && !elCidade.value) {
            elCidade.value = dados.cidade;
            renderizarBairros(dados.cidade);
        }
        if (dados.bairro && elBairro && !elBairro.value) elBairro.value = dados.bairro;
        if (dados.rua && elRua && !elRua.value) elRua.value = dados.rua;
        if (dados.numero && elNum && !elNum.value) elNum.value = dados.numero;
        if (dados.complemento && elComp && !elComp.value) elComp.value = dados.complemento;
        atualizarTotalCheckout();
    } catch (e) {}
}

function finalizarPedidoWhatsApp() {
    irParaPasso(1);
    restaurarDadosEntregaLocais();
    renderizarResumoCarrinho();
    document.getElementById('modal-checkout').style.display = 'flex';
    document.body.style.overflow = 'hidden';

    // 👇 NOVO: Restaura a Barrinha de Fidelidade!
    // Se o telefone já estiver preenchido pelo Login Inteligente, força a busca no CRM na mesma hora.
    const telInput = document.getElementById('cliente-telefone');
    if (telInput && telInput.value.length === 15) {
        buscarDadosClienteCRM(telInput.value);
    }
}

function fecharModalCheckout() { 
    document.getElementById('modal-checkout').style.display = 'none'; 
    document.body.style.overflow = 'auto';
}

function mudarTipoEntrega() {
    const tipo = document.querySelector('input[name="tipo_entrega"]:checked').value;
    const areaEndereco = document.getElementById('area-endereco');
    
    document.getElementById('label-entrega').classList.remove('ativo');
    document.getElementById('label-retirada').classList.remove('ativo');
    document.querySelectorAll('#label-entrega .radio-customizado, #label-retirada .radio-customizado').forEach(el => el.classList.remove('marcado'));

    if (tipo === 'delivery') {
        document.getElementById('label-entrega').classList.add('ativo');
        document.querySelector('#label-entrega .radio-customizado').classList.add('marcado');
        areaEndereco.style.display = 'block';
    } else {
        document.getElementById('label-retirada').classList.add('ativo');
        document.querySelector('#label-retirada .radio-customizado').classList.add('marcado');
        areaEndereco.style.display = 'none';
        document.getElementById('cliente-bairro').value = "Retirada no Local";
    }
    atualizarTotalCheckout();
}

function selecionarPagamento(elemento, forma) {
    document.querySelectorAll('input[name="forma_pag"]').forEach(radio => radio.checked = false);
    elemento.querySelector('input').checked = true;
    
    document.querySelectorAll('#checkout-passo-2 .card-selecao').forEach(card => {
        card.classList.remove('ativo');
        card.querySelector('.radio-customizado').classList.remove('marcado');
    });
    
    elemento.classList.add('ativo');
    elemento.querySelector('.radio-customizado').classList.add('marcado');

    const areaTroco = document.getElementById('area-troco');
    if (forma === 'Dinheiro') {
        areaTroco.style.display = 'block';
    } else {
        areaTroco.style.display = 'none';
        document.getElementById('cliente-troco').value = '';
    }

    atualizarBotaoCTA();
}

function validarPasso1() {
    const nome = document.getElementById('cliente-nome').value.trim();
    const tel = document.getElementById('cliente-telefone').value.trim();
    const tipo = document.querySelector('input[name="tipo_entrega"]:checked').value;
    
    if (!nome || !tel) return "Preencha seu Nome e WhatsApp.";
    
    if (tipo === 'delivery') {
        let subtotal = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
        if (pedidoMinimoDeliveryGlobal > 0 && subtotal < pedidoMinimoDeliveryGlobal) {
            return `O valor mínimo para Delivery é R$ ${pedidoMinimoDeliveryGlobal.toFixed(2).replace('.', ',')}.\nSeu subtotal é R$ ${subtotal.toFixed(2).replace('.', ',')}.\n\nAdicione mais itens ou altere para "Retirada na Loja".`;
        }

        const selectCidade = document.getElementById('cliente-cidade');
        const cidade = selectCidade ? selectCidade.value : null;
        const bairro = document.getElementById('cliente-bairro').value;
        const rua = document.getElementById('cliente-rua').value.trim();
        const numero = document.getElementById('cliente-numero').value.trim();
        
        // Agora o sistema barra o cliente se ele não escolher a Cidade!
        if (!cidade || !bairro || !rua || !numero) return "Preencha Cidade, Bairro, Rua e Número para a entrega.";
    }
    return null;
}

function validarPasso2() {
    const chkDividido = document.getElementById('chk-pagamento-dividido');
    const isDividido = chkDividido && chkDividido.checked;
    
    if (isDividido) {
        let totalFinal = getValorTotalCheckout();
        let campoValor = document.getElementById('pag-div-1-valor');
        let valor1 = campoValor ? parseFloat(campoValor.value.replace(',', '.')) : 0;
        
        if (isNaN(valor1) || valor1 <= 0 || valor1 >= totalFinal) {
            return "No pagamento dividido, você precisa informar um valor válido para o primeiro método. Ele não pode ser vazio nem igual ao total.";
        }
        return null;
    }

    const pag = document.querySelector('input[name="forma_pag"]:checked');
    if (!pag) return "Selecione uma forma de pagamento.";
    return null;
}


function avancarPassoCheckout() {
    if (passoCheckoutAtual === 1) {
        const erro = validarPasso1();
        if (erro) return alert("⚠️ " + erro);
        irParaPasso(2);
        
        // 🛡️ RE-VALIDAÇÃO BLINDADA DO CUPOM
        // Se houver algum cupom no campo (seja digitado pelo cliente ou auto-aplicado pela gamificação),
        // forçamos a validação agora que temos o número do celular dele!
        if (document.getElementById('input-cupom').value.trim() !== '') {
            aplicarCupom();
        }
    } 
    else if (passoCheckoutAtual === 2) {
        const erro = validarPasso2();
        if (erro) return alert("⚠️ " + erro);
        
        const chkDividido = document.getElementById('chk-pagamento-dividido');
        const isDividido = chkDividido && chkDividido.checked;
        let temPix = false;
        let valorParaOPix = null;

        if (isDividido) {
            const met1 = document.getElementById('pag-div-1-metodo').value;
            if (met1 === 'Pagamento via Pix Online') { 
                temPix = true; 
                valorParaOPix = parseFloat(document.getElementById('pag-div-1-valor').value.replace(',', '.')) || 0;
            }
        } else {
            const pag = document.querySelector('input[name="forma_pag"]:checked').value;
            if (pag === 'Pagamento via Pix Online') temPix = true;
        }

        if (temPix) {
            gerarEPagarPix(valorParaOPix);
        } else {
            processarEnvioWhatsApp();
        }
    }
}

function voltarPassoCheckout() {
    if (passoCheckoutAtual > 1) {
        irParaPasso(passoCheckoutAtual - 1);
    }
}

function irParaPasso(passo) {
    passoCheckoutAtual = passo;
    
    document.querySelectorAll('.checkout-passo').forEach(el => el.classList.remove('ativo'));
    document.getElementById(`checkout-passo-${passo}`).classList.add('ativo');

    // Agora o loop vai apenas até 2
    for (let i = 1; i <= 2; i++) {
        const indicador = document.getElementById(`ind-passo-${i}`);
        if(indicador) {
            indicador.className = 'progresso-passo'; 
            if (i < passo) indicador.classList.add('concluido');
            else if (i === passo) indicador.classList.add('ativo');
        }
    }

    const btnVoltar = document.getElementById('btn-voltar-topo');
    
    if (passo === 1) {
        btnVoltar.style.display = 'none';
    } else if (passo === 2) {
        btnVoltar.style.display = 'block';
    }
    
    // Atualiza o visual do botão dependendo do passo atual
    atualizarBotaoCTA();
}

function atualizarTotalCheckout() {
    let subtotal = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
    const subtotalDisplay = document.getElementById('subtotal-display');
    if (subtotalDisplay) subtotalDisplay.innerText = `R$ ${subtotal.toFixed(2).replace('.', ',')}`;
    
    const tipoEntregaChecked = document.querySelector('input[name="tipo_entrega"]:checked');
    const tipoEntrega = tipoEntregaChecked ? tipoEntregaChecked.value : 'delivery';
    let taxaEntrega = 0;
    
    const taxaDisplay = document.getElementById('taxa-entrega-display');
    
    // 👇 MÁGICA VISUAL: Prepara a caixinha de aviso abaixo da Cidade
    const selectCidade = document.getElementById('cliente-cidade');
    let avisoPromo = document.getElementById('aviso-promo-cidade');
    if (selectCidade && !avisoPromo) {
        avisoPromo = document.createElement('div');
        avisoPromo.id = 'aviso-promo-cidade';
        selectCidade.parentNode.insertBefore(avisoPromo, selectCidade.nextSibling);
    }

    if (tipoEntrega === 'delivery') {
        const selectBairro = document.getElementById('cliente-bairro');
        const nomeCidade = selectCidade ? selectCidade.value : '';

        // 🚀 EXIBE O ALERTA LOGO APÓS ESCOLHER A CIDADE (Antes do bairro!)
        if (avisoPromo) {
            if (nomeCidade === 'Porto Real') {
                if (subtotal < 45.00) {
                    let faltaPromo = 45.00 - subtotal;
                    avisoPromo.innerHTML = `
                        <div style="background: #fff8e1; border: 1px dashed #ffb300; padding: 12px; border-radius: 8px; margin-bottom: 10px; margin-top: -5px; text-align: center; animation: fadeIn 0.3s;">
                            <span style="color: #f57f17; font-size: 0.85rem; font-weight: bold;">🛵 Frete Grátis para Porto Real!</span><br>
                            <span onclick="fecharModalCheckout()" style="color: #f57f17; font-size: 0.85rem; font-weight: bold; cursor: pointer; text-decoration: underline; display: inline-block; margin-top: 5px;">
                                + Adicione R$ ${faltaPromo.toFixed(2).replace('.', ',')} ao carrinho e não pague entrega!
                            </span>
                        </div>
                    `;
                } else {
                    avisoPromo.innerHTML = `
                        <div style="background: #e8f5e9; border: 1px solid #4CAF50; padding: 10px; border-radius: 8px; margin-bottom: 10px; margin-top: -5px; text-align: center; animation: fadeIn 0.3s;">
                            <span style="color: #2e7d32; font-size: 0.85rem; font-weight: bold;">🎉 Você ganhou Frete Grátis para Porto Real!</span>
                        </div>
                    `;
                }
            } else if (nomeCidade === 'Quatis') {
                avisoPromo.innerHTML = `
                    <div style="background: #ecfdf5; border: 1px solid #10b981; padding: 10px; border-radius: 10px; margin-bottom: 10px; margin-top: -5px; text-align: center;">
                        <span style="color: #047857; font-size: 0.85rem; font-weight: 800;">🎉 Entrega SEMPRE Grátis em Quatis!</span>
                    </div>
                `;
            } else {
                avisoPromo.innerHTML = '';
            }
        }

        // Matemática da Taxa
        if (selectBairro && selectBairro.value && selectBairro.value !== "Retirada no Local") {
            const opcaoSelecionada = selectBairro.options[selectBairro.selectedIndex];
            taxaEntrega = Number(opcaoSelecionada.getAttribute('data-taxa')) || 0;

            // Quatis é sempre grátis; Porto Real zera a partir de R$ 45,00
            if (nomeCidade === 'Quatis' || (nomeCidade === 'Porto Real' && subtotal >= 45.00) || taxaEntrega === 0) {
                taxaEntrega = 0; 
                if (taxaDisplay) {
                    taxaDisplay.innerHTML = `<span style="background: #e8f5e9; color: #2e7d32; padding: 2px 8px; border-radius: 8px; font-size: 0.85rem; font-weight: bold;">🎉 Grátis!</span>`;
                }
            } else {
                if (taxaDisplay) {
                    taxaDisplay.innerText = `R$ ${taxaEntrega.toFixed(2).replace('.', ',')}`;
                    taxaDisplay.style.color = "#666";
                }
            }
        } else {
            if (taxaDisplay) taxaDisplay.innerText = `Selecione o bairro`;
        }
    } else {
        // Se for retirada, zera tudo e esconde o aviso
        if (avisoPromo) avisoPromo.innerHTML = '';
        if (taxaDisplay) {
            taxaDisplay.innerText = `Grátis`;
            taxaDisplay.style.color = "#25D366";
        }
    }

    let desconto = 0;
    const linhaDesconto = document.getElementById('desconto-display-linha');
    const valorDesconto = document.getElementById('desconto-display-valor');

    if (cupomAtivo) {
        const minCupom = cupomAtivo.codigo === 'FIDELIDADE_VIP'
            ? (Number(window.minimoParaResgatarGlobal) || 0)
            : (Number(cupomAtivo.minimo) || 0);

        if (minCupom > 0 && subtotal < minCupom) {
            cupomAtivo = null;
            const msgCup = document.getElementById('msg-cupom');
            if (msgCup) msgCup.style.display = 'none';
            if (linhaDesconto) linhaDesconto.style.display = 'none';
        } else {
            let valorCupomNum = Number(cupomAtivo.valor) || 0;
            if (cupomAtivo.tipo === 'porcentagem') {
                desconto = subtotal * (valorCupomNum / 100);
            } else {
                desconto = valorCupomNum;
            }
            desconto = Number(Math.min(subtotal, Math.max(0, desconto)).toFixed(2));

            if (linhaDesconto) linhaDesconto.style.display = 'flex';
            if (valorDesconto) valorDesconto.innerText = `- R$ ${desconto.toFixed(2).replace('.', ',')}`;
        }
    } else {
        if (linhaDesconto) linhaDesconto.style.display = 'none';
    }

    let totalFinal = Number(Math.max(0, (subtotal - desconto) + taxaEntrega).toFixed(2));
    
    const totalDisplay = document.getElementById('total-checkout-display');
    if (totalDisplay) totalDisplay.innerText = `R$ ${totalFinal.toFixed(2).replace('.', ',')}`;

    // 👇 Atualização segura do pagamento dividido (Blindado contra quebras no modal oculto)
    const chkDividido = document.getElementById('chk-pagamento-dividido');
    if(typeof calcularRestanteDividido === 'function' && chkDividido && chkDividido.checked) {
        calcularRestanteDividido();
    }

    atualizarBotaoCTA();
}

// 🚀 Atualizada para receber o Status e o ID da transação do Pix (se houver)
async function salvarVendaDelivery(statusForcado = "Pendente Delivery", transacaoId = null) {
    let subtotal = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
    let desconto = 0;
    
    if (cupomAtivo) {
        let valorCupomNum = Number(cupomAtivo.valor) || 0;
        desconto = cupomAtivo.tipo === 'porcentagem' ? subtotal * (valorCupomNum / 100) : valorCupomNum;
        desconto = Number(Math.min(subtotal, Math.max(0, desconto)).toFixed(2));
    }
    
    const tipoEntrega = document.querySelector('input[name="tipo_entrega"]:checked').value;
    let taxaEntrega = 0;
    let endereco = "Retirada na Loja";
    
    if(tipoEntrega === 'delivery') {
        const selectCidade = document.getElementById('cliente-cidade');
        const cidade = selectCidade && selectCidade.value ? selectCidade.value : '';
        const selectBairro = document.getElementById('cliente-bairro');
        const opcaoSelecionada = selectBairro.options[selectBairro.selectedIndex];
        taxaEntrega = Number(opcaoSelecionada.getAttribute('data-taxa')) || 0;
        
        // ✨ CORREÇÃO: Quatis sempre grátis e Porto Real grátis acima de R$ 45
        if (cidade === 'Quatis' || (cidade === 'Porto Real' && subtotal >= 45.00)) {
            taxaEntrega = 0;
        }
        
        const bairro = selectBairro.value;
        const rua = document.getElementById('cliente-rua').value.trim();
        const num = document.getElementById('cliente-numero').value.trim();
        const comp = document.getElementById('cliente-complemento').value.trim();
        endereco = `${rua}, ${num} ${comp ? '- ' + comp : ''} - ${bairro} ${cidade ? '(' + cidade + ')' : ''}`;
    }

    let totalFinal = (subtotal - desconto) + taxaEntrega;
    if (totalFinal < 0) totalFinal = 0;

    // Chama o orquestrador inteligente
    let pagamento = obterFormaPagamentoFinal();
    let detalhesPagamento = obterPagamentosDetalhes(); // 👇 NOVO: Captura os valores matemáticos exatos

    const nome = document.getElementById('cliente-nome').value.trim();
    const telefone = padronizarTelefone(document.getElementById('cliente-telefone').value.trim());
    
    // ⚡ MEMÓRIA LOCAL (LGPD): Salva telefone e endereço apenas no celular do próprio cliente
    if (telefone) localStorage.setItem('icesoft_ultimo_telefone', telefone);
    try {
        localStorage.setItem('icesoft_dados_entrega_local', JSON.stringify({
            nome,
            telefone,
            cidade: document.getElementById('cliente-cidade')?.value || '',
            bairro: tipoEntrega === 'delivery' ? (document.getElementById('cliente-bairro')?.value || '') : '',
            rua: tipoEntrega === 'delivery' ? (document.getElementById('cliente-rua')?.value.trim() || '') : '',
            numero: tipoEntrega === 'delivery' ? (document.getElementById('cliente-numero')?.value.trim() || '') : '',
            complemento: tipoEntrega === 'delivery' ? (document.getElementById('cliente-complemento')?.value.trim() || '') : ''
        }));
    } catch (e) {}
    const itensNormaisParaMemoria = carrinho.filter(item => !item.isResgate && !String(item.nome).includes('[RESGATE]'));
    if (itensNormaisParaMemoria.length > 0) {
        localStorage.setItem('icesoft_ultimo_pedido_local', JSON.stringify(itensNormaisParaMemoria));
    }
    
    // 🚀 CRM: Salva na observação se o cliente gastou o prêmio Fidelidade ou outro cupom
    let observacao = document.getElementById('cliente-observacao').value.trim();
    if (cupomAtivo) {
        observacao = observacao ? `${observacao} | [Cupom: ${cupomAtivo.codigo}]` : `[Cupom: ${cupomAtivo.codigo}]`;
    }

    const itensFormatados = carrinho.map(item => ({ 
        produtoId: item.produtoId || null,
        nome: "Delivery: " + item.nome, 
        preco: item.preco,
        quantidade: 1,
        custo_unitario: item.custo_unitario || 0,
        insumos: item.insumos || [],
        escolhas: item.escolhas || [],
        isResgate: Boolean(item.isResgate),
        pontosGanhos: item.pontosGanhos || 0,
        pontosUsados: item.pontosUsados || 0
    }));
    
    const bairroEntregaEnvio = tipoEntrega === 'delivery' ? (document.getElementById('cliente-bairro')?.value || '') : '';
    const cidadeEntregaEnvio = tipoEntrega === 'delivery' ? (document.getElementById('cliente-cidade')?.value || '') : '';

    try {
        const res = await fetch(`${API_URL}/vendas`, {
            method: 'POST', 
            headers: { 'Content-Type': 'application/json', ...obterHeadersCliente() },
            body: JSON.stringify({ 
                itens: JSON.stringify(itensFormatados), 
                produto_nome: "Pedido App Delivery", 
                valor_total: totalFinal, 
                total: totalFinal, 
                forma_pagamento: pagamento, 
                status: statusForcado,
                cliente_nome: nome,
                cliente_telefone: telefone,
                cliente_endereco: endereco,
                bairro_entrega: bairroEntregaEnvio,
                cidade_entrega: cidadeEntregaEnvio,
                origem: tipoEntrega === 'delivery' ? "Delivery" : "Balcão (App)",
                observacoes: observacao,
                transacao_id: transacaoId,
                taxa_entrega: taxaEntrega,
                desconto: desconto,
                cupom_usado: cupomAtivo ? cupomAtivo.codigo : null,
                pagamentos_detalhes: detalhesPagamento,
                cliente_lat: (tipoEntrega === 'delivery' && coordenadasGPSCliente) ? coordenadasGPSCliente.lat : null,
                cliente_lng: (tipoEntrega === 'delivery' && coordenadasGPSCliente) ? coordenadasGPSCliente.lng : null
            })
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            if (errData.erro) alert("⚠️ " + errData.erro);
            console.log("Aviso: Falha ao registrar na nuvem.");
            return false;
        } else {
            const resData = await res.json().catch(() => ({}));

            // 👇 Atualiza a "carteirinha" salva na memória do celular do cliente imediatamente
            let clienteSalvo = localStorage.getItem('icesoft_cliente');
            if (clienteSalvo) {
                let cliente = JSON.parse(clienteSalvo);
                let pontosGanhosPedido = carrinho.reduce((soma, item) => soma + (Number(item.pontosGanhos) || 0), 0);
                let pontosUsadosPedido = carrinho.reduce((soma, item) => soma + (Number(item.pontosUsados) || 0), 0);
                cliente.pontos_acumulados = (Number(cliente.pontos_acumulados) || 0) + pontosGanhosPedido - pontosUsadosPedido;
                localStorage.setItem('icesoft_cliente', JSON.stringify(cliente));
                atualizarInterfaceLogin(cliente); 
            }
            return {
                sucesso: true,
                venda_id: resData.venda_id || null,
                valor_total: Number(resData.valor_total ?? totalFinal),
                valor_pix: Number(resData.valor_pix ?? totalFinal)
            };
        }
    } catch (e) { 
        console.log("Aviso: Falha de rede ao registrar.");
        return false;
    }
}

// ==========================================
// 📲 ENVIO PARA O WHATSAPP E RASTREIO
// ==========================================
let rastreioIntervalo = null;
let rastreioPedidoId = null;
let rastreioTelefoneCliente = "";

// ==========================================
// 📲 ENVIO DIRETO PARA A NUVEM E DISPARO DO PIXEL
// ==========================================
async function processarEnvioWhatsApp() {
    const btn = document.getElementById('btn-avancar-checkout');
    if(btn) {
        btn.innerText = "⏳ Enviando Pedido...";
        btn.disabled = true;
    }

    // 1. Salva o pedido direto no Banco de Dados
    const salvou = await salvarVendaDelivery("Pendente Delivery");
    if (!salvou) {
        if (btn) {
            btn.disabled = false;
            atualizarBotaoCTA();
        }
        return;
    }

    // 2. Calcula os valores totais exatos (Subtotal + Taxa - Desconto)
    let subtotal = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
    let desconto = 0;
    let taxaEntrega = 0;

    if (cupomAtivo) {
        let valorCupomNum = Number(cupomAtivo.valor) || 0;
        desconto = cupomAtivo.tipo === 'porcentagem' ? subtotal * (valorCupomNum / 100) : valorCupomNum;
    }

    const tipoEntregaChecked = document.querySelector('input[name="tipo_entrega"]:checked');
    if (tipoEntregaChecked && tipoEntregaChecked.value === 'delivery') {
        const selectBairro = document.getElementById('cliente-bairro');
        if (selectBairro && selectBairro.selectedIndex >= 0 && selectBairro.value !== "Retirada no Local") {
            taxaEntrega = Number(selectBairro.options[selectBairro.selectedIndex].getAttribute('data-taxa')) || 0;
            
            // ✨ CORREÇÃO: Zera a taxa no envio do WhatsApp se for Porto Real e atingiu a meta
            const selectCidade = document.getElementById('cliente-cidade');
            const cidade = selectCidade && selectCidade.value ? selectCidade.value : '';
            if (cidade === 'Porto Real' && subtotal >= 45.00) {
                taxaEntrega = 0;
            }
        }
    }

    let totalFinal = (subtotal + taxaEntrega) - desconto;
    if (totalFinal < 0) totalFinal = 0;

    // A contagem do cupom agora é feita de forma segura e única direto no servidor ao registrar a venda

    // 📸 3. META PIXEL: Avisa o Facebook da Compra (COM O VALOR REAL) ANTES de limpar o carrinho!
    try {
        console.log("🎯 Disparando Pixel de Compra (Entrega). Valor BRL:", totalFinal);
        if (typeof fbq === 'function') {
            fbq('track', 'Purchase', { currency: 'BRL', value: totalFinal });
        }
    } catch(e) { console.log("⚠️ Erro no Pixel:", e); }

    // 4. Limpa o carrinho e esconde a tela de checkout
    ignorandoSyncAposCompra = true;
    cupomAtivo = null;
    carrinho = [];
    atualizarBarraCarrinho();
    fecharModalCheckout();
    
    // 5. Captura o telefone para o Radar e abre a tela de rastreio instantaneamente
    rastreioTelefoneCliente = padronizarTelefone(document.getElementById('cliente-telefone').value.trim());
    abrirTelaRastreio();

    if(btn) {
        btn.innerText = "Enviar Pedido 🚀";
        btn.disabled = false;
    }
}
// ==========================================
// 📡 RADAR DE RASTREIO E FIDELIDADE
// ==========================================
async function abrirTelaRastreio() {
    document.getElementById('modal-rastreio').style.display = 'flex';
    document.body.style.overflow = 'hidden';
    exibirConvitePWANoRastreio();
    
    try {
        // Puxa as vendas para achar o ID exato desse pedido recém-criado e contar a fidelidade
        const res = await fetch(`${API_URL}/vendas/cliente/${encodeURIComponent(rastreioTelefoneCliente)}`);
        const comprasDesteCliente = await res.json();
        
        if (comprasDesteCliente.length > 0) {
            // O pedido mais recente é o de maior ID
            const ultimoPedido = comprasDesteCliente.reduce((max, p) => p.id > max.id ? p : max, comprasDesteCliente[0]);
            rastreioPedidoId = ultimoPedido.id;
            
            // 🧠 SINCRONIZADO COM O CRM: Conta apenas pedidos válidos que atingiram o valor mínimo (ex: R$ 30)
            const minPonto = Number(window.minimoParaGanharPontoGlobal) || 0;
            const comprasValidas = comprasDesteCliente.filter(c => 
                c.status !== 'Cancelado' && 
                c.status !== 'Cancelada' && 
                !String(c.status || '').toLowerCase().includes('cancelad') &&
                c.status !== 'Aguardando Pagamento' &&
                Number(c.valor_total) >= minPonto
            );
            const totalPedidos = comprasValidas.length;
            const metaPontos = window.metaFidelidadeGlobal || 5; 
            
            let pontosNaCartela = totalPedidos % metaPontos;
            if (totalPedidos > 0 && pontosNaCartela === 0) pontosNaCartela = metaPontos;
            
            // Progresso Dotado: +1 selo de boas-vindas já carimbado (ex: 6 espaços)
            const selosExibidosRastreio = pontosNaCartela + 1;
            document.getElementById('rastreio-fidelidade-qtd').innerText = `${selosExibidosRastreio} de ${metaPontos + 1}`;
            
            // Atualiza a cor visual na tela
            atualizarStatusVisualRastreio(ultimoPedido.status);
            
            // Liga o radar (Busca no servidor a cada 10 segundos)
            if(rastreioIntervalo) clearInterval(rastreioIntervalo);
            rastreioIntervalo = setInterval(buscarStatusAtualizado, 10000);
        }
    } catch (e) {
        console.log("Erro ao iniciar o radar de rastreio.", e);
    }
}

async function buscarStatusAtualizado() {
    if (!rastreioPedidoId) return;
    try {
        const res = await fetch(`${API_URL}/vendas/cliente/${encodeURIComponent(rastreioTelefoneCliente)}`);
        const vendas = await res.json();
        const pedidoVigiado = vendas.find(v => v.id === rastreioPedidoId);
        
        if (pedidoVigiado) {
            atualizarStatusVisualRastreio(pedidoVigiado.status);
        }
    } catch(e) {}
}

function atualizarStatusVisualRastreio(statusKanban) {
    const passos = ['step-pendente', 'step-preparando', 'step-entrega', 'step-entregue'];
    
    // Zera tudo
    passos.forEach(p => document.getElementById(p).classList.remove('ativo', 'concluido'));

    let nivelAtivo = 0;
    const statusLimpo = statusKanban ? statusKanban.trim() : '';

    const stepEntregaEl = document.getElementById('step-entrega');

    if (statusLimpo === 'Pendente Delivery') nivelAtivo = 0;
    else if (statusLimpo === 'A Preparar') nivelAtivo = 1;
    else if (statusLimpo === 'Saiu p/ Entrega') {
        nivelAtivo = 2;
        if (stepEntregaEl) stepEntregaEl.innerHTML = '<div class="icon-rastreio">🛵</div><div class="text-rastreio">Saiu para entrega</div>';
    }
    else if (statusLimpo === 'Pronto para Retirada') {
        nivelAtivo = 2;
        if (stepEntregaEl) stepEntregaEl.innerHTML = '<div class="icon-rastreio">🏬</div><div class="text-rastreio">Pronto para retirada na loja!</div>';
    }
    else if (statusLimpo === 'Entregue' || statusLimpo === 'Concluída') nivelAtivo = 3;
    else if (statusLimpo.toLowerCase().includes('cancelad')) {
        document.getElementById('step-pendente').innerHTML = '<div class="icon-rastreio" style="background:#f44336; color:white;">❌</div><div class="text-rastreio" style="color:#f44336;">Pedido Cancelado</div>';
        document.getElementById('step-pendente').classList.add('ativo');
        if(rastreioIntervalo) clearInterval(rastreioIntervalo);
        return;
    }

    // Pinta de verde (concluído) tudo o que ficou para trás
    for (let i = 0; i < nivelAtivo; i++) {
        document.getElementById(passos[i]).classList.add('concluido');
    }
    
    // Pinta de laranja piscante o passo atual
    document.getElementById(passos[nivelAtivo]).classList.add('ativo');
    
    // Se foi entregue, desliga o radar para economizar internet E MOSTRA botão de avaliar
    const btnAvaliar = document.getElementById('btn-avaliar-pedido');
    if (nivelAtivo === 3) {
        if (rastreioIntervalo) clearInterval(rastreioIntervalo);
        if (btnAvaliar) btnAvaliar.style.display = 'block';
    } else {
        if (btnAvaliar) btnAvaliar.style.display = 'none';
    }
}

function fecharTelaRastreio() {
    document.getElementById('modal-rastreio').style.display = 'none';
    document.body.style.overflow = 'auto';
    if(rastreioIntervalo) clearInterval(rastreioIntervalo);
}

async function carregarConfiguracoesLoja() {
    try {
        const res = await fetch(`${API_URL}/configuracoes`);
        const configs = await res.json();
        
        if (configs.cor_primaria) document.documentElement.style.setProperty('--cor-primaria', configs.cor_primaria);
        if (configs.nome_loja && document.getElementById('loja-nome-exibicao')) document.getElementById('loja-nome-exibicao').innerText = `${configs.nome_loja}`;
        
        // Exibe a mensagem de boas vindas apenas se houver texto cadastrado
        if (configs.mensagem_boas_vindas && configs.mensagem_boas_vindas.trim() !== '' && document.getElementById('loja-mensagem-exibicao')) {
            const msgBox = document.getElementById('loja-mensagem-exibicao');
            msgBox.innerText = configs.mensagem_boas_vindas;
            msgBox.style.display = 'block';
        }
        if (configs.carrossel_destaques) { try { idsDestaquesGlobais = JSON.parse(configs.carrossel_destaques); } catch(e) {} }
        if (configs.upsell_desconto) descontoUpsellGlobal = Number(configs.upsell_desconto);
        if (configs.carrossel_upsell) { try { idsUpsellGlobais = JSON.parse(configs.carrossel_upsell); } catch(e) {} }
        if (configs.cupons_delivery) { try { cuponsGlobais = JSON.parse(configs.cupons_delivery); atualizarBarraCupom(); } catch(e) {} }
        if (configs.banner_loja && document.getElementById('img-banner-loja')) document.getElementById('img-banner-loja').src = configs.banner_loja;
        if (configs.logo_loja && document.getElementById('img-logo-loja')) document.getElementById('img-logo-loja').src = configs.logo_loja;
        if (configs.pedido_minimo_delivery) pedidoMinimoDeliveryGlobal = parseFloat(configs.pedido_minimo_delivery) || 0;
        
        // 👇 Lendo as regras do CRM para a Barrinha Expansível e Travas de Ticket Médio
        if (configs.fidelidade_tipo) tipoFidelidadeGlobal = configs.fidelidade_tipo;
        if (configs.fidelidade_valor) valorPremioFidelidadeGlobal = Number(configs.fidelidade_valor) || 0;
        // 👇 Os novos limites e a meta global para o Cardápio obedecer
        window.metaFidelidadeGlobal = Number(configs.fidelidade_meta) || 10;
        window.minimoParaGanharPontoGlobal = Number(configs.fidelidade_min_ponto) || 0;
        window.minimoParaResgatarGlobal = Number(configs.fidelidade_min_resgate) || 0;

        if (configs.endereco_loja) {
            if(document.getElementById('loja-endereco-texto')) document.getElementById('loja-endereco-texto').innerText = configs.endereco_loja;
            if(document.getElementById('modal-endereco-texto')) document.getElementById('modal-endereco-texto').innerText = configs.endereco_loja;
        }
        if (configs.horarios_loja && document.getElementById('modal-horarios-texto')) document.getElementById('modal-horarios-texto').innerText = configs.horarios_loja;
        if (configs.pagamentos_loja && document.getElementById('modal-pagamentos-texto')) document.getElementById('modal-pagamentos-texto').innerText = configs.pagamentos_loja;

        if (configs.whatsapp_ajuda && String(configs.whatsapp_ajuda).trim() !== '') {
            WHATSAPP_LOJA_AJUDA = String(configs.whatsapp_ajuda).replace(/\D/g, '');
        }

        const status = configs.status_delivery || 'aberto';
        // 🐛 CORREÇÃO: ID correto que está no HTML
        const statusText = document.getElementById('indicador-status-loja'); 
        
        if (status === 'fechado') {
            lojaAberta = false;
            let textoAbertura = "em breve";
            
            try {
                const horarios = JSON.parse(configs.horarios_funcionamento_auto);
                const diasSemana = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
                const hoje = new Date();
                const diaAtual = hoje.getDay(); 
                const horaAtual = hoje.getHours() * 60 + hoje.getMinutes();

                if (horarios[diaAtual] && horarios[diaAtual].ativo && horarios[diaAtual].abre) {
                    const [h, m] = horarios[diaAtual].abre.split(':').map(Number);
                    if (horaAtual < (h * 60 + m)) textoAbertura = `hoje às ${horarios[diaAtual].abre}`;
                }
                
                if (textoAbertura === "em breve") {
                    for (let i = 1; i <= 6; i++) {
                        let proximoDia = (diaAtual + i) % 7;
                        if (horarios[proximoDia] && horarios[proximoDia].ativo) {
                            const nomeDia = (i === 1) ? "Amanhã" : diasSemana[proximoDia];
                            textoAbertura = `${nomeDia} às ${horarios[proximoDia].abre}`;
                            break;
                        }
                    }
                }
            } catch(e) {}

            // 🛡️ TRAVA DE SEGURANÇA
            if (statusText) {
                statusText.innerText = `🔴 Estamos fechados, abre ${textoAbertura}`;
                statusText.style.color = "#f44336"; 
            }
            
            const telaPreta = document.getElementById('overlay-loja-fechada');
            if (telaPreta) telaPreta.style.display = 'none';

            // ⏱️ Oculta o tempo de entrega se a loja estiver fechada
            const indicadorTempo = document.getElementById('indicador-tempo-entrega');
            if (indicadorTempo) indicadorTempo.style.display = 'none';

        } else {
            lojaAberta = true;
            if (statusText) {
                statusText.innerText = "🟢 Recebendo pedidos";
                statusText.style.color = "#25D366"; 
            }
            
            // ⏱️ Exibe o tempo de entrega em tempo real sincronizado com a Gestão!
            const indicadorTempo = document.getElementById('indicador-tempo-entrega');
            if (indicadorTempo) {
                indicadorTempo.innerHTML = `⏱️ Tempo de Entrega: ~ ${configs.tempo_entrega || 45} min`;
                indicadorTempo.style.display = 'flex';
            }
        }

    } catch (e) { console.error("Erro configurações:", e); }
}

// 3. DESTAQUES DA CASA (ESCOLHIDOS NA GESTÃO)
function renderizarCarrossel(produtos) {
    const secao = document.getElementById('secao-destaques');
    const carrossel = document.getElementById('carrossel-produtos');
    if (!secao || !carrossel) return;

    // 1. Array vazio para guardar os produtos na ordem EXATA do painel
    const produtosDestaqueOrdenados = [];

    // 2. Lê a lista de IDs que foi salva no Gestão Delivery e adiciona na ordem
    idsDestaquesGlobais.forEach(idSalvo => {
        const prod = produtos.find(p => Number(p.id) === Number(idSalvo) && p.ativo !== false);
        if (prod) {
            produtosDestaqueOrdenados.push(prod);
        }
    });

    // Se não tiver nenhum destaque ativo, esconde a seção
    if (produtosDestaqueOrdenados.length === 0) return secao.style.display = 'none';

    secao.style.display = 'block'; 
    carrossel.innerHTML = '';
    
    // 3. Renderiza os produtos ordenados perfeitamente
    produtosDestaqueOrdenados.forEach(p => {
        // 🚀 O CÉREBRO DAS TAGS TAMBÉM NO CARROSSEL
        let tagHtml = '';
        if (p.tag && p.tag !== '') {
            const nomesTags = { 'so_hoje': 'Só hoje', 'mais_pedido': 'Mais pedido', 'oferta': 'Oferta', 'novidade': 'Novidade', 'poucas_unidades': 'Poucas Unidades' };
            tagHtml = `<div class="tag-flutuante tag-${p.tag}">${nomesTags[p.tag] || p.tag}</div>`;
        }

        // 💰 MATEMÁTICA DA PROMOÇÃO (Sincronizada com o Carrossel)
        let precoHtml = `<div class="preco" style="color: var(--cor-primaria); font-weight: bold; font-size: 1.1rem;">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</div>`;
        
        if (isPromocaoAtivaAgora(p)) {
            let precoComDesconto = Number(p.preco);
            if (p.tipo_promocao === 'porcentagem') {
                precoComDesconto -= precoComDesconto * (Number(p.valor_promocao) / 100);
            } else if (p.tipo_promocao === 'fixo') {
                precoComDesconto -= Number(p.valor_promocao);
            }
            if (precoComDesconto < 0) precoComDesconto = 0;
            
            // Layout com preço riscado empilhado para caber bonitinho no card do carrossel
            precoHtml = `
                <div style="display: flex; flex-direction: column; align-items: flex-start; margin-bottom: 5px;">
                    <span style="text-decoration: line-through; color: #999; font-size: 0.8rem; margin-bottom: -2px;">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</span>
                    <strong class="preco" style="color: #25D366; font-size: 1.1rem;">R$ ${precoComDesconto.toFixed(2).replace('.', ',')}</strong>
                </div>
            `;
        }

        // 👇 A MÁGICA: Exibição dos pontos do Clube exatamente igual ao Cardápio
        let badgePontos = '';
        if (p.pontos_ganhos > 0) {
            badgePontos += `<span style="background: #fff8e1; color: #f57f17; font-size: 0.65rem; font-weight: 800; padding: 2px 6px; border-radius: 12px; border: 1px solid #ffe082;">🎁 +${p.pontos_ganhos} pts</span>`;
        }
        if (p.pontos_resgate > 0) {
            let txtResgate = p.resgate_dinheiro > 0 ? `${p.pontos_resgate} pts + R$ ${Number(p.resgate_dinheiro).toFixed(2).replace('.', ',')}` : `${p.pontos_resgate} pts`;
            badgePontos += `<span style="background: #e0f7fa; color: #00838f; font-size: 0.65rem; font-weight: 800; padding: 2px 6px; border-radius: 12px; border: 1px solid #b2ebf2;">⭐ Resgate: ${txtResgate}</span>`;
        }
        if (badgePontos !== '') {
            precoHtml += `<div style="margin-top: 4px; display: flex; flex-wrap: wrap; gap: 4px;">${badgePontos}</div>`;
        }

        const visualProduto = p.imagem_url 
            ? `<div style="position: relative;">
                   ${tagHtml}
                   <img src="${p.imagem_url}" loading="lazy" style="width: 100%; height: 110px; object-fit: cover; border-radius: 10px; margin-bottom: 10px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
               </div>`
            : `<div style="position: relative;">
                   ${tagHtml}
                   <div style="font-size: 3.5rem; text-align: center; margin-bottom: 10px; height: 110px; display: flex; align-items: center; justify-content: center; background: #f8f9fa; border-radius: 10px;">${p.emoji || '🍦'}</div>
               </div>`;

        carrossel.innerHTML += `
            <div class="card-destaque" onclick="verificarAdicao(${p.id})" style="display: flex; flex-direction: column; justify-content: space-between;">
                ${visualProduto}
                <div>
                    <h4 style="margin: 0 0 5px 0; font-size: 0.95rem;">${p.nome}</h4>
                    ${precoHtml}
                </div>
                <button class="btn-add-destaque">+ Adicionar</button>
            </div>
        `;
    });
}

function renderizarUpsellCheckout() {
    const area = document.getElementById('area-upsell-checkout');
    const carrossel = document.getElementById('carrossel-upsell');
    if (!area || !carrossel) return;

    const subtotal = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
    const minPonto = Number(window.minimoParaGanharPontoGlobal) > 0 ? Number(window.minimoParaGanharPontoGlobal) : 30;
    const idsNoCarrinho = new Set(carrinho.map(i => Number(i.produtoId)));

    // Calcula quanto falta para a próxima conquista (Quatis: foco no Selo | Porto Real: Selo -> Frete Grátis)
    const ehQuatis = obterCidadeClienteAtual().toLowerCase() === 'quatis';
    let faltaProximaMeta = 0;
    let nomeProximaMeta = '';
    if (subtotal < minPonto) {
        faltaProximaMeta = minPonto - subtotal;
        nomeProximaMeta = 'seu Selo Fidelidade';
    } else if (!ehQuatis && subtotal < META_FRETE_GRATIS_SACOLA) {
        faltaProximaMeta = META_FRETE_GRATIS_SACOLA - subtotal;
        nomeProximaMeta = 'Entrega Grátis (PR)';
    }

    const categoriasLiberadasDelivery = obterOrdemDasCategorias(produtosDaNuvem);
    const produtoVisivelNoDelivery = (p) =>
        categoriasLiberadasDelivery.some(catNome => produtoPertenceACategoria(p, catNome));

    const idsSeguros = idsUpsellGlobais.map(id => Number(id));
    const baseUpsell = produtosDaNuvem.filter(p =>
        !p._esgotadoHoje &&
        produtoVisivelNoDelivery(p) &&
        !idsNoCarrinho.has(Number(p.id)) &&
        idsSeguros.includes(Number(p.id))
    );

    // Motor de Produto-Ponte: busca itens prontos (sem grupo obrigatório) próximos ao valor faltante
    let produtosSugeridos = [...baseUpsell];
    if (faltaProximaMeta > 0) {
        const candidatosPonte = produtosDaNuvem.filter(p => {
            if (p._esgotadoHoje || !produtoVisivelNoDelivery(p) || idsNoCarrinho.has(Number(p.id)) || p.is_combo) return false;
            const temObrigatorio = (p.grupos_ids || []).some(gid => obterMinimoDoGrupoNoProduto(gid, p) > 0);
            return !temObrigatorio && Number(p.preco) >= faltaProximaMeta && Number(p.preco) <= Math.max(faltaProximaMeta * 1.6, faltaProximaMeta + 12);
        }).sort((a, b) => Math.abs(Number(a.preco) - (faltaProximaMeta * 1.2)) - Math.abs(Number(b.preco) - (faltaProximaMeta * 1.2)));

        const pontesTop2 = candidatosPonte.slice(0, 2);
        const idsPonte = new Set(pontesTop2.map(p => Number(p.id)));
        produtosSugeridos = [...pontesTop2, ...baseUpsell.filter(p => !idsPonte.has(Number(p.id)))].slice(0, 5);
    }

    if (produtosSugeridos.length === 0) {
        area.style.display = 'none';
        return;
    }

    area.style.display = 'block';
    carrossel.innerHTML = '';
    
    const tituloUpsell = area.querySelector('h4');
    if (tituloUpsell) {
        if (faltaProximaMeta > 0) {
            tituloUpsell.innerText = `🎯 Adicione em 1 toque e libere ${nomeProximaMeta}:`;
        } else {
            tituloUpsell.innerText = descontoUpsellGlobal > 0 ? "🔥 Complete seu pedido com desconto!" : "🔥 Peça também e deixe seu pedido completo!";
        }
    }

    produtosSugeridos.forEach(p => {
        const precoNormal = Number(p.preco);
        const ehDoUpsellComDesconto = idsSeguros.includes(Number(p.id)) && descontoUpsellGlobal > 0;
        const descontoReal = ehDoUpsellComDesconto ? descontoUpsellGlobal : 0;
        let precoFinal = precoNormal;

        if (ehDoUpsellComDesconto) {
            precoFinal = precoNormal - (precoNormal * (descontoReal / 100));
        } else if (isPromocaoAtivaAgora(p)) {
            if (p.tipo_promocao === 'porcentagem') precoFinal -= precoFinal * (Number(p.valor_promocao) / 100);
            else if (p.tipo_promocao === 'fixo') precoFinal -= Number(p.valor_promocao);
            if (precoFinal < 0) precoFinal = 0;
        }
        precoFinal = Number(precoFinal.toFixed(2));
        const nomeLimpo = p.nome.replace(/'/g, "\\'");
        const fechaMeta = faltaProximaMeta > 0 && precoFinal >= faltaProximaMeta;

        const badgePonte = fechaMeta
            ? `<div style="background: #dcfce7; color: #15803d; font-size: 0.66rem; font-weight: 800; padding: 2px 7px; border-radius: 999px; margin-bottom: 6px; display: inline-block;">✓ Libera ${nomeProximaMeta}</div>`
            : '';

        const visualProduto = p.imagem_url 
            ? `<img src="${p.imagem_url}" alt="${p.nome.replace(/"/g, '&quot;')}" loading="lazy" width="120" height="82" style="width: 100%; height: 82px; object-fit: cover; border-radius: 12px; margin-bottom: 8px;">`
            : `<div style="font-size: 2.4rem; text-align: center; margin-bottom: 8px; height: 82px; display: flex; align-items: center; justify-content: center; background:#f8fafc; border-radius: 12px;">${p.emoji || '🍦'}</div>`;

        let htmlPreco = descontoReal > 0
            ? `<div style="margin: 4px 0;"><div class="preco-numerico" style="text-decoration: line-through; color: #94a3b8; font-size: 0.74rem; font-weight: 600;">R$ ${precoNormal.toFixed(2).replace('.', ',')}</div><div class="preco-numerico" style="font-weight: 800; color: #059669; font-size: 1.05rem;"><span class="cifrao-discreto" style="color:#059669;">R$</span>${precoFinal.toFixed(2).replace('.', ',')}</div></div>`
            : `<div style="margin: 4px 0;"><div class="preco-numerico" style="font-weight: 800; color: #0f172a; font-size: 1.05rem;"><span class="cifrao-discreto">R$</span>${precoNormal.toFixed(2).replace('.', ',')}</div></div>`;

        carrossel.innerHTML += `
            <div style="flex: 0 0 150px; background: white; border-radius: 16px; padding: 10px; display: flex; flex-direction: column; justify-content: space-between; text-align: center; border: 1.5px solid ${fechaMeta ? '#86efac' : '#fecdd3'}; box-shadow: 0 4px 12px rgba(15, 23, 42, 0.04);">
                <div>
                    ${badgePonte}
                    ${visualProduto}
                    <h5 style="margin: 0 0 4px 0; font-size: 0.84rem; font-weight: 700; color: #0f172a; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${p.nome}</h5>
                </div>
                <div>
                    ${htmlPreco}
                    <button type="button" onclick="adicionarOfertaAoCarrinho('${nomeLimpo}', ${precoFinal}, ${p.id})" style="margin-top: 6px; width: 100%; background: var(--cor-primaria, #e91e63); color: white; border: none; padding: 8px 10px; min-height: 44px; border-radius: 999px; font-weight: 700; cursor: pointer; font-size: 0.82rem; box-shadow: 0 2px 8px rgba(233, 30, 99, 0.2);">+ Adicionar</button>
                </div>
            </div>
        `;
    });
}

function adicionarOfertaAoCarrinho(nome, precoDesconto, prodId) {
    let custoFicha = 0;
    let insumos = [];
    if (prodId) {
        const prod = produtosDaNuvem.find(p => p.id === prodId);
        if (prod) {
            // 🛑 Impede adicionar pelo Upsell se já atingiu o limite do estoque no carrinho
            if (!validarEstoqueParaAdicao(prod, 1)) return;
            try {
                let insBase = typeof prod.insumos_json === 'string' ? JSON.parse(prod.insumos_json || '[]') : (prod.insumos_json || []);
                insBase.forEach(ins => {
                    insumos.push({ id_insumo: ins.id_insumo, qtd: ins.qtd, custo: ins.custo_unitario });
                    custoFicha += (ins.qtd * ins.custo_unitario);
                });
            } catch(e) {}
        }
    }
    adicionarAoCarrinho("🔥 Oferta: " + nome, precoDesconto, custoFicha, insumos, false, 0, 0, prodId, []);
    renderizarListaCarrinhoCliente();
}

// ==========================================
// 🛑 SISTEMA DE TRAVA: A CORTINA DE FERRO
// ==========================================
async function verificarStatusLoja() {
    try {
        const res = await fetch(`${API_URL}/status`);
        const data = await res.json();

        const statusAtual = data.status ? data.status.toLowerCase().trim() : '';

        if (statusAtual === 'fechado') {
            let cortina = document.getElementById('cortina-loja-fechada');
            if (!cortina) {
                cortina = document.createElement('div');
                cortina.id = 'cortina-loja-fechada';
                cortina.style.cssText = "position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.85); z-index: 99999; display: flex; flex-direction: column; justify-content: center; align-items: center; color: white; text-align: center; padding: 20px; box-sizing: border-box; backdrop-filter: blur(5px);";
                cortina.innerHTML = `
                    <h1 style="font-size: 4rem; margin: 0;">😴</h1>
                    <h2 style="margin: 10px 0; color: #ffeb3b; font-family: 'Inter', sans-serif;">Poxa, estamos fechados!</h2>
                    <p style="font-size: 1.1rem; max-width: 400px; font-family: 'Inter', sans-serif; color: #ccc;">Nossa loja não está recebendo pedidos no momento. Volte mais tarde!</p>
                `;
                document.body.appendChild(cortina);
                document.body.style.overflow = 'hidden'; 
            }
        } else {
            const cortina = document.getElementById('cortina-loja-fechada');
            if (cortina) {
                cortina.remove();
                document.body.style.overflow = 'auto'; 
            }
        }
    } catch (e) {
        console.log("Servidor dormindo ou internet oscilou. Tentando de novo na próxima rodada silenciosamente...");
    }
}

// ==========================================
// 📸 SENSOR DE NAVEGADOR EMBUTIDO (INSTAGRAM, FACEBOOK E TIKTOK)
// ==========================================
function verificarNavegadorInstagram() {
    const ua = navigator.userAgent || navigator.vendor || window.opera || '';
    if (/Instagram|FBAN|FBAV|Bytedance|TikTok|musical_ly/i.test(ua)) {
        const bannerInsta = document.getElementById('banner-instagram');
        if (bannerInsta) bannerInsta.style.display = 'block';
    }
}

window.addEventListener('DOMContentLoaded', async () => {
    verificarNavegadorInstagram();
    await Promise.all([carregarConfiguracoesLoja(), carregarTudo()]);
});

// ==========================================
// 🎨 MENU DE CATEGORIAS EM PÍLULAS DESLIZANTES
// ==========================================
function renderizarMenuCategorias(lista) {
    const container = document.getElementById('menu-categorias-dinamico');
    if (!container) return;

    const categoriasOrdenadas = obterOrdemDasCategorias(lista);
    const produtosEmOferta = obterProdutosEmOfertaVisiveis(lista, categoriasOrdenadas);
    let pilulas = [];

    // 🔥 Primeira pílula automática se houver ofertas ativas no momento
    if (produtosEmOferta.length > 0) {
        pilulas.push({
            nome: NOME_CATEGORIA_OFERTAS,
            label: '🔥 Ofertas',
            isOfertasTopo: true,
            qtdPromos: produtosEmOferta.length
        });
    }

    // Filtra apenas categorias que possuem produtos ativos hoje e conta quantos estão em oferta
    categoriasOrdenadas.forEach(catNome => {
        const produtosCat = lista.filter(p => produtoPertenceACategoria(p, catNome));
        if (produtosCat.length > 0) {
            const qtdPromos = produtosCat.filter(p => isPromocaoAtivaAgora(p)).length;
            pilulas.push({
                nome: catNome,
                label: catNome,
                isOfertasTopo: false,
                qtdPromos: qtdPromos
            });
        }
    });

    if (pilulas.length === 0) return;

    // Injeta o estilo para ocultar a barra de rolagem feia mantendo o deslize suave no dedo
    if (!document.getElementById('estilo-pilulas-categorias')) {
        const style = document.createElement('style');
        style.id = 'estilo-pilulas-categorias';
        style.innerHTML = `
            #trilho-pilulas-categorias::-webkit-scrollbar { display: none; }
            #trilho-pilulas-categorias { -ms-overflow-style: none; scrollbar-width: none; }
            .pilula-categoria-btn:active { transform: scale(0.95); }
        `;
        document.head.appendChild(style);
    }

    // Constrói as pílulas horizontais (a primeira já nasce ativa)
    let htmlPilulas = pilulas.map((item, idx) => {
        const catIdLimpo = item.nome.replace(/[^a-zA-Z0-9]/g, '');
        const classes = ['pilula-categoria-btn'];
        if (idx === 0) classes.push('ativa');
        if (item.isOfertasTopo) classes.push('pilula-ofertas-topo');
        else if (item.qtdPromos > 0) classes.push('pilula-com-promo');

        let badgePilula = '';
        if (item.isOfertasTopo) {
            badgePilula = `<span class="badge-pilula-qtd">${item.qtdPromos}</span>`;
        } else if (item.qtdPromos > 0) {
            badgePilula = `<span class="badge-pilula-promo">OFF</span>`;
        }

        return `
            <button type="button"
                id="pilula-cat-${catIdLimpo}"
                class="${classes.join(' ')}"
                onclick="selecionarCategoriaPilula('${item.nome.replace(/'/g, "\\'")}')"
                style="flex: 0 0 auto; min-height: 44px; padding: 8px 18px; border-radius: 999px; font-family: 'Plus Jakarta Sans', 'Inter', sans-serif; font-weight: 700; font-size: 0.88rem; cursor: pointer; transition: all 0.2s ease; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; outline: none;">
                ${item.label}${badgePilula}
            </button>
        `;
    }).join('');

    container.innerHTML = `
        <div id="trilho-pilulas-categorias" style="display: flex; align-items: center; gap: 8px; overflow-x: auto; padding: 8px 20px 14px 20px; scroll-behavior: smooth; -webkit-overflow-scrolling: touch;">
            ${htmlPilulas}
        </div>
    `;
}

// Atualiza a cor da pílula ativa e centraliza ela suavemente na barra superior
window.destacarPilulaAtiva = function(catNome) {
    const catIdLimpo = catNome.replace(/[^a-zA-Z0-9]/g, '');
    const todasPilulas = document.querySelectorAll('.pilula-categoria-btn');
    
    todasPilulas.forEach(btn => btn.classList.remove('ativa'));

    const pilulaAlvo = document.getElementById(`pilula-cat-${catIdLimpo}`);
    if (pilulaAlvo) {
        pilulaAlvo.classList.add('ativa');
        
        // Desliza a barra horizontalmente para deixar a pílula clicada centralizada na tela
        pilulaAlvo.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
};

// Ação ao clicar em uma pílula no topo
window.selecionarCategoriaPilula = function(catNome) {
    destacarPilulaAtiva(catNome);
    rolarParaCategoria(catNome);
};

// Ação que abre e fecha a sanfona ao clicar direto na barra da categoria no cardápio
window.toggleCategoriaCardapio = function(conteudoId, elementoHeader) {
    const conteudo = document.getElementById(conteudoId);
    const seta = elementoHeader.querySelector('.seta-categoria');
    
    if (conteudo.style.display === 'none' || conteudo.style.display === '') {
        conteudo.style.display = 'block';
        conteudo.classList.remove('animar-sanfona');
        void conteudo.offsetWidth;
        conteudo.classList.add('animar-sanfona');

        if (seta) seta.style.transform = 'rotate(180deg)';

        // Sincroniza a pílula lá no topo quando o cliente abre a categoria manualmente
        const nomeCat = elementoHeader.getAttribute('data-categoria') || (elementoHeader.querySelector('span:first-child') ? elementoHeader.querySelector('span:first-child').innerText.trim() : '');
        if (nomeCat) destacarPilulaAtiva(nomeCat);
    } else {
        conteudo.style.display = 'none';
        if (seta) seta.style.transform = 'rotate(0deg)';
    }
};

// Abre a categoria escolhida, fecha as demais para evitar poluição visual e rola a tela
window.rolarParaCategoria = function(nomeCategoria) {
    const catId = 'categoria-' + nomeCategoria.replace(/[^a-zA-Z0-9]/g, '');
    const headerElement = document.getElementById(catId);
    
    if (headerElement) {
        const todasAsCategorias = document.querySelectorAll('[id^="conteudo-categoria-"]');
        const todasAsSetas = document.querySelectorAll('.seta-categoria');
        
        todasAsCategorias.forEach(conteudo => {
            conteudo.style.display = 'none';
        });
        
        todasAsSetas.forEach(seta => {
            seta.style.transform = 'rotate(0deg)';
        });

        const conteudoId = 'conteudo-' + catId;
        const conteudo = document.getElementById(conteudoId);
        const seta = headerElement.querySelector('.seta-categoria');
        
        if (conteudo) {
            conteudo.style.display = 'block';
            conteudo.classList.remove('animar-sanfona');
            void conteudo.offsetWidth; 
            conteudo.classList.add('animar-sanfona');

            if (seta) seta.style.transform = 'rotate(180deg)';
        }

        const y = headerElement.getBoundingClientRect().top + window.scrollY - 90; 
        window.scrollTo({ top: y, behavior: 'smooth' });
    }
};

// ==========================================
// 🔍 SISTEMA DE BUSCA EM TEMPO REAL (COM DEBOUNCE)
// ==========================================
const inputBusca = document.getElementById('busca-produtos');
let timerBuscaProdutos = null;

if (inputBusca) {
    inputBusca.addEventListener('input', function() {
        const valorDigitado = this.value;
        clearTimeout(timerBuscaProdutos);

        timerBuscaProdutos = setTimeout(() => {
            const termo = valorDigitado.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

            const produtosFiltrados = produtosDaNuvem.filter(p => {
                const nome = p.nome.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
                const descricao = p.descricao && p.descricao !== 'null' ? p.descricao.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";
                
                return nome.includes(termo) || descricao.includes(termo);
            });

            renderizarCardapio(produtosFiltrados);
        }, 220);
    });
}

// ==========================================
// 👆 GESTO DE DESLIZAR PARA FECHAR (SWIPE TO CLOSE)
// ==========================================
function aplicarGestoSwipe() {
    const areaArraste = document.getElementById('area-arraste');
    const modalBox = document.querySelector('#modal-opcoes > div'); 
    
    if (!areaArraste || !modalBox) return;

    let startY = 0;
    let currentY = 0;
    let isDragging = false;

    const novaArea = areaArraste.cloneNode(true);
    areaArraste.parentNode.replaceChild(novaArea, areaArraste);

    novaArea.addEventListener('touchstart', (e) => {
        startY = e.touches[0].clientY;
        isDragging = true;
        modalBox.style.transition = 'none'; 
    }, { passive: true });

    novaArea.addEventListener('touchmove', (e) => {
        if (!isDragging) return;
        currentY = e.touches[0].clientY;
        const diferenca = currentY - startY;

        if (diferenca > 0) {
            modalBox.style.transform = `translateY(${diferenca}px)`;
        }
    }, { passive: true });

    novaArea.addEventListener('touchend', (e) => {
        if (!isDragging) return;
        isDragging = false;
        const diferenca = currentY - startY;

        modalBox.style.transition = 'transform 0.3s ease-out';

        if (diferenca > 100) {
            fecharModalOpcoes();
            setTimeout(() => { modalBox.style.transform = 'translateY(0)'; }, 300);
        } else {
            modalBox.style.transform = 'translateY(0)';
        }
    });
}

// ==========================================
// MODAL DE INFORMAÇÕES DA LOJA
// ==========================================
function abrirModalInfoLoja() {
    document.getElementById('modal-info-loja').style.display = 'flex';
    document.body.style.overflow = 'hidden'; 
}

function fecharModalInfoLoja() {
    document.getElementById('modal-info-loja').style.display = 'none';
    document.body.style.overflow = 'auto'; 
}

// ==========================================
// 🛡️ CRM INTELIGENTE: MÁSCARA E AUTOPREENCHIMENTO
// ==========================================
const inputTelefone = document.getElementById('cliente-telefone');
if(inputTelefone) {
    inputTelefone.addEventListener('input', function (e) {
        // 1. Tira tudo que não é número
        let numeroLimpo = e.target.value.replace(/\D/g, '');

        // 2. O PULO DO GATO: Se começar com 55 e tiver números suficientes, arranca o 55 fora!
        if (numeroLimpo.startsWith('55') && numeroLimpo.length >= 12) {
            numeroLimpo = numeroLimpo.substring(2);
        }

        // 3. Aplica a Máscara Visual (XX) XXXXX-XXXX
        let x = numeroLimpo.match(/(\d{0,2})(\d{0,5})(\d{0,4})/);
        if (!x) {
            e.target.value = '';
        } else {
            e.target.value = !x[2] ? x[1] : '(' + x[1] + ') ' + x[2] + (x[3] ? '-' + x[3] : '');
        }

        // 4. O Gatilho do CRM: Se o número estiver completinho (15 caracteres)
        if (e.target.value.length === 15) {
            buscarDadosClienteCRM(e.target.value);
            if (typeof sincronizarCarrinhoNuvem === 'function') sincronizarCarrinhoNuvem();
        } else {
            // Se ele apagar um número, esconde o selo CRM e a Barrinha Fidelidade
            if (document.getElementById('badge-crm')) document.getElementById('badge-crm').style.display = 'none';
            
            const areaFid = document.getElementById('area-fidelidade-checkout');
            if (areaFid) areaFid.style.display = 'none';
        }
    });
}

function padronizarTelefone(numeroBruto) {
    let limpo = numeroBruto.replace(/\D/g, ''); 
    if (limpo.startsWith('55') && limpo.length > 11) limpo = limpo.substring(2); 
    
    if (limpo.length === 11) {
        return `(${limpo.substring(0,2)}) ${limpo.substring(2,7)}-${limpo.substring(7,11)}`;
    } else if (limpo.length === 10) {
        return `(${limpo.substring(0,2)}) ${limpo.substring(2,6)}-${limpo.substring(6,10)}`;
    }
    return numeroBruto; 
}

// 3. A Mágica de Puxar a Ficha do Cliente
async function buscarDadosClienteCRM(telefoneFormatado) {
    const badge = document.getElementById('badge-crm');
    
    try {
        if(badge) {
            badge.innerText = '⏳ Buscando...';
            badge.style.background = '#FF9800';
            badge.style.boxShadow = 'none';
            badge.style.display = 'block';
        }

        const res = await fetch(`${API_URL}/vendas/cliente/${encodeURIComponent(telefoneFormatado)}`, {
            headers: obterHeadersCliente()
        });
        const compras = await res.json();
        
        if (compras.length > 0) {
            // Filtra pedidos cancelados para não dar pontos indevidos (Cobre os dois gêneros de palavras)
            const comprasValidas = compras.filter(c => c.status !== 'Cancelado' && c.status !== 'Cancelada');
            
            // Pega o pedido mais recente dele
            const ultimoPedido = compras.reduce((max, p) => p.id > max.id ? p : max, compras[0]);
            
            // 👉 NOVA LÓGICA: VERIFICAR SE FICOU DEVENDO AVALIAÇÃO
            verificarAvaliacaoPendente(ultimoPedido);

            // 🎯 Preenche o NOME
            if (ultimoPedido.cliente_nome) {
                document.getElementById('cliente-nome').value = ultimoPedido.cliente_nome;
            }

            // 🎯 Preenche o ENDEREÇO
            const endereco = ultimoPedido.cliente_endereco;
            if (endereco && !endereco.includes("Retirada")) {
                document.querySelector('input[name="tipo_entrega"][value="delivery"]').checked = true;
                mudarTipoEntrega();

                let partes = endereco.split(' - ');
                let bairroSalvo = partes.pop().trim(); 
                
                const selectBairro = document.getElementById('cliente-bairro');
                let optionBairro = Array.from(selectBairro.options).find(opt => opt.value === bairroSalvo);
                if(optionBairro) {
                    selectBairro.value = bairroSalvo;
                    atualizarTotalCheckout(); 
                }

                if (partes.length > 0) {
                    let ruaNum = partes[0].split(',');
                    document.getElementById('cliente-rua').value = ruaNum[0] ? ruaNum[0].trim() : '';
                    document.getElementById('cliente-numero').value = ruaNum[1] ? ruaNum[1].trim() : '';
                    let complemento = partes.length > 1 ? partes.slice(1).join(' - ').trim() : '';
                    document.getElementById('cliente-complemento').value = complemento;
                }
            }

            if(badge) {
                badge.innerText = '✅ Cliente Encontrado';
                badge.style.background = '#25D366';
                badge.style.boxShadow = '0 2px 5px rgba(37, 211, 102, 0.3)';
            }
            
            // 🚀 CHAMA A BARRINHA DE FIDELIDADE PASSANDO O HISTÓRICO COMPLETO
            ativarBarrinhaFidelidade(comprasValidas);

        } else {
            // Cliente novo, nunca comprou
            if(badge) badge.style.display = 'none'; 
            
            // 🚀 CHAMA A BARRINHA ZERADA
            ativarBarrinhaFidelidade([]);
        }

    } catch (e) {
        console.log("Falha ao buscar CRM invisível:", e);
        if(badge) badge.style.display = 'none';
    }
}

// ==========================================
// 🛒 VISUALIZAÇÃO DO CARRINHO (PRÉ-CHECKOUT)
// ==========================================
function abrirModalCarrinho() {
    // A trava de loja fechada foi removida daqui para permitir a visualização do carrinho e upsell
    
    if (carrinho.length === 0) {
        alert("Seu carrinho está vazio! Adicione algumas delícias primeiro.");
        return;
    }
    
    renderizarListaCarrinhoCliente();
    renderizarUpsellCheckout(); // 🚀 AGORA ELE CARREGA O CARROSSEL AQUI
    document.getElementById('modal-carrinho-cliente').style.display = 'flex';
    document.body.style.overflow = 'hidden'; 
}

function fecharModalCarrinho() {
    document.getElementById('modal-carrinho-cliente').style.display = 'none';
    document.body.style.overflow = 'auto';
}

function renderizarListaCarrinhoCliente() {
    const container = document.getElementById('lista-itens-carrinho-cliente');
    container.innerHTML = '';
    
    let subtotal = 0;
    
    carrinho.forEach((item, index) => {
        subtotal += Number(item.preco);
        
        let desc = '';
        if (item.nome.includes('(')) {
            const partes = item.nome.split('(');
            const nomePrincipal = partes[0].trim();
            const adicionaisString = partes.slice(1).join('(').replace(/\)$/, '');
            
            // Organiza os adicionais e destaca os Combos
            const listaAdicionais = adicionaisString.split(',').map(a => a.trim()).filter(a => a !== '');
            let htmlAdic = listaAdicionais.map(adc => {
                if (adc.startsWith('▶️')) {
                    return `<div style="color: var(--cor-primaria, #e91e63); font-size: 0.88rem; font-weight: 800; margin-top: 8px; margin-bottom: 2px;">${adc.replace('▶️ ', '')}</div>`;
                } else if (adc.startsWith('(') && adc.includes('Sem adicionais')) {
                    return `<div style="color: #94a3b8; font-size: 0.8rem; padding-left: 10px; font-style: italic;">${adc}</div>`;
                } else {
                    let adicLimpo = adc.replace(/^\+\s*/, '');
                    return `<div style="color: #64748b; font-size: 0.8rem; padding-left: 10px; margin-top: 2px;">+ ${adicLimpo}</div>`;
                }
            }).join('');

            desc = `
                <div style="font-weight: 700; color: #0f172a; font-size: 1.02rem;">1x ${nomePrincipal.replace('Delivery: ', '').replace('🎁 [RESGATE] ', '🎁 ')}</div>
                <div style="margin-top: 4px; line-height: 1.35;">${htmlAdic}</div>
            `;
        } else {
            desc = `<div style="font-weight: 700; color: #0f172a; font-size: 1.02rem;">1x ${item.nome.replace('Delivery: ', '')}</div>`;
        }

        container.innerHTML += `
            <div class="item-carrinho-cliente">
                <div style="flex: 1; padding-right: 15px;">
                    ${desc}
                    <div style="color: var(--cor-primaria, #e91e63); font-weight: 800; margin-top: 6px; font-size: 1.08rem;">R$ ${Number(item.preco).toFixed(2).replace('.', ',')}</div>
                </div>
                <div style="display: flex; gap: 10px; align-items: center;">
                    <button onclick="editarItemCarrinho(${index})" class="btn-editar-item" title="Editar item"><span class="material-symbols-outlined" style="font-size: 1.3rem;">edit</span></button>
                    <button onclick="removerItemCarrinhoCliente(${index})" class="btn-remover-item" title="Remover item"><span class="material-symbols-outlined" style="font-size: 1.3rem;">delete</span></button>
                </div>
            </div>
        `;
    });

    // 🚀 ATUALIZA A BARRA DE PROGRESSO DO SELO FIDELIDADE DENTRO DA SACOLA
    renderizarProgressoFidelidadeSacola(subtotal);
    
    // MATEMÁTICA DO DESCONTO NO CARRINHO
    let desconto = 0;
    let htmlDesconto = '';
    
    if (cupomAtivo) {
        let valorCupomNum = Number(cupomAtivo.valor) || 0;
        desconto = cupomAtivo.tipo === 'porcentagem' ? subtotal * (valorCupomNum / 100) : valorCupomNum;
        htmlDesconto = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 8px; font-size: 0.92rem; color: #10b981; font-weight: 700;">
                <span>Desconto (${cupomAtivo.codigo})</span>
                <strong>- R$ ${desconto.toFixed(2).replace('.', ',')}</strong>
            </div>
        `;
    }

    let totalFinal = subtotal - desconto;
    if(totalFinal < 0) totalFinal = 0;

    const areaTotais = document.getElementById('area-totais-carrinho');
    if(areaTotais) {
        areaTotais.innerHTML = `
            <div style="width: 100%;">
                <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.95rem; color: #64748b; font-weight: 600;">
                    <span>Subtotal:</span>
                    <span>R$ ${subtotal.toFixed(2).replace('.', ',')}</span>
                </div>
                ${htmlDesconto}
                <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 10px; padding-top: 10px; border-top: 1px solid #e2e8f0;">
                    <span style="font-size: 1.08rem; color: #0f172a; font-weight: 800;">Total:</span>
                    <strong style="font-size: 1.45rem; color: var(--cor-primaria, #e91e63); font-weight: 800;">R$ ${totalFinal.toFixed(2).replace('.', ',')}</strong>
                </div>
            </div>
        `;
    }
    
    if (carrinho.length === 0) {
        fecharModalCarrinho();
        if (typeof atualizarBarraCarrinho === "function") atualizarBarraCarrinho();
    }
}

// Helper para detectar a cidade atual do cliente (Checkout ou último pedido salvo)
function obterCidadeClienteAtual() {
    const sel = document.getElementById('cliente-cidade');
    if (sel && sel.value) return sel.value;
    try {
        const salvo = JSON.parse(localStorage.getItem('icesoft_dados_entrega_local') || '{}');
        if (salvo && salvo.cidade) return salvo.cidade;
    } catch (e) {}
    return '';
}

// ⭐ BARRA INTELIGENTE NA SACOLA (QUATIS = SEMPRE GRÁTIS | PORTO REAL = DUPLA META R$ 30 -> R$ 45)
function renderizarProgressoFidelidadeSacola(subtotal) {
    const areaUpsell = document.getElementById('area-upsell-checkout');
    const listaItens = document.getElementById('lista-itens-carrinho-cliente');
    const containerPai = areaUpsell ? areaUpsell.parentNode : (listaItens ? listaItens.parentNode : null);
    if (!containerPai) return;

    let boxFidelidade = document.getElementById('barra-fidelidade-sacola');
    if (!boxFidelidade) {
        boxFidelidade = document.createElement('div');
        boxFidelidade.id = 'barra-fidelidade-sacola';
        if (areaUpsell) containerPai.insertBefore(boxFidelidade, areaUpsell);
        else containerPai.appendChild(boxFidelidade);
    }

    const minPonto = Number(window.minimoParaGanharPontoGlobal) > 0 ? Number(window.minimoParaGanharPontoGlobal) : 30;
    const metaFretePR = 45.00;
    const cidadeAtual = obterCidadeClienteAtual();
    const ehQuatis = cidadeAtual.toLowerCase() === 'quatis';
    const ehPortoReal = cidadeAtual.toLowerCase() === 'porto real';

    // MODO QUATIS: Entrega já é sempre grátis -> foco 100% no Selo Fidelidade (R$ 30)
    if (ehQuatis) {
        const falta = Math.max(0, minPonto - subtotal);
        const pct = Math.min(100, Math.max(subtotal > 0 ? 6 : 0, (subtotal / minPonto) * 100));
        const bateu = falta <= 0;

        boxFidelidade.style.cssText = bateu
            ? "background: linear-gradient(135deg, #ecfdf5, #d1fae5); border: 1px solid #6ee7b7; border-radius: 16px; padding: 13px 14px; margin-bottom: 14px;"
            : "background: linear-gradient(135deg, #fffbeb, #fef3c7); border: 1px solid #fde68a; border-radius: 16px; padding: 13px 14px; margin-bottom: 14px;";

        boxFidelidade.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; gap: 8px;">
                <span style="font-size: 0.84rem; font-weight: 800; color: #0f172a;">${bateu ? '🎉 +1 Selo Fidelidade Garantido!' : '⭐ Meta: +1 Selo Fidelidade'}</span>
                <span style="background: ${bateu ? '#10b981' : '#f59e0b'}; color: white; font-size: 0.72rem; font-weight: 800; padding: 3px 9px; border-radius: 999px;">${bateu ? 'Liberado ✓' : 'Faltam R$ ' + falta.toFixed(2).replace('.', ',')}</span>
            </div>
            <div style="background: rgba(255,255,255,0.9); border-radius: 999px; height: 9px; width: 100%; overflow: hidden;">
                <div style="background: ${bateu ? '#10b981' : 'linear-gradient(90deg, #f59e0b, #ea580c)'}; width: ${pct}%; height: 100%; border-radius: 999px; transition: width 0.35s ease;"></div>
            </div>
            <p style="margin: 8px 0 0 0; font-size: 0.79rem; color: #334155; line-height: 1.38; text-align: center;">
                ${bateu
                    ? '🛵 <strong>Entrega Grátis em Quatis</strong> + <strong>+1 Selo</strong> garantidos neste pedido!'
                    : `Faltam só <strong>R$ ${falta.toFixed(2).replace('.', ',')}</strong> para carimbar seu selo! <br><span style="color:#047857; font-weight:700;">🛵 Sua entrega em Quatis já é GRÁTIS!</span>`}
            </p>
        `;
        if (typeof renderizarUpsellCheckout === 'function') renderizarUpsellCheckout();
        return;
    }

    // MODO PORTO REAL OU VISITANTE NOVO: Barra Dupla transparente (Selo R$ 30 -> Frete Grátis Porto Real R$ 45)
    const pctBarra = Math.min(100, Math.max(subtotal > 0 ? 6 : 0, (subtotal / metaFretePR) * 100));
    const marcaMeta1 = Math.round((minPonto / metaFretePR) * 100);
    const notaQuatis = ehPortoReal ? '' : '<br><span style="color:#047857; font-weight:700;">🛵 Mora em Quatis? Sua entrega é SEMPRE GRÁTIS!</span>';

    let titulo = '', pill = '', msg = '', estiloBox = '', corBarra = '';

    if (subtotal < minPonto) {
        const falta = (minPonto - subtotal).toFixed(2).replace('.', ',');
        titulo = '⭐ Meta 1: Selo Fidelidade';
        pill = `Faltam R$ ${falta}`;
        msg = `Faltam só <strong>R$ ${falta}</strong> para ganhar <strong>+1 Selo</strong> (em Porto Real, acima de R$ 45 o frete é grátis).${notaQuatis}`;
        estiloBox = "background: linear-gradient(135deg, #fffbeb, #fef3c7); border: 1px solid #fde68a; border-radius: 16px; padding: 13px 14px; margin-bottom: 14px;";
        corBarra = 'linear-gradient(90deg, #f59e0b, #ea580c)';
    } else if (subtotal < metaFretePR) {
        const faltaFrete = (metaFretePR - subtotal).toFixed(2).replace('.', ',');
        titulo = '✓ +1 Selo garantido! Meta 2: Frete Grátis (Porto Real)';
        pill = `Faltam R$ ${faltaFrete}`;
        msg = `Faltam só <strong>R$ ${faltaFrete}</strong> para liberar <strong>Entrega Grátis em Porto Real</strong>!${notaQuatis}`;
        estiloBox = "background: linear-gradient(135deg, #f0fdf4, #ecfeff); border: 1px solid #99f6e4; border-radius: 16px; padding: 13px 14px; margin-bottom: 14px;";
        corBarra = 'linear-gradient(90deg, #10b981, #06b6d4)';
    } else {
        titulo = '🎉 Selo + Entrega Grátis liberados!';
        pill = '2/2 Conquistas ✓';
        msg = 'Parabéns! Seu pedido garantiu <strong>+1 Selo Fidelidade</strong> e <strong>Entrega Grátis</strong> em Quatis e Porto Real.';
        estiloBox = "background: linear-gradient(135deg, #ecfdf5, #d1fae5); border: 1px solid #6ee7b7; border-radius: 16px; padding: 13px 14px; margin-bottom: 14px;";
        corBarra = '#10b981';
    }

    boxFidelidade.style.cssText = estiloBox;
    boxFidelidade.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px;">
            <span style="font-size: 0.83rem; font-weight: 800; color: #0f172a;">${titulo}</span>
            <span style="background: #0f172a; color: white; font-size: 0.72rem; font-weight: 800; padding: 3px 9px; border-radius: 999px; flex-shrink: 0;">${pill}</span>
        </div>
        <div style="position: relative; background: rgba(255,255,255,0.9); border-radius: 999px; height: 10px; width: 100%; overflow: visible;">
            <div style="background: ${corBarra}; width: ${pctBarra}%; height: 100%; border-radius: 999px; transition: width 0.35s ease;"></div>
            <div style="position: absolute; top: -3px; left: ${marcaMeta1}%; width: 16px; height: 16px; border-radius: 50%; background: ${subtotal >= minPonto ? '#10b981' : '#f59e0b'}; border: 2px solid #fff; transform: translateX(-50%); box-shadow: 0 1px 4px rgba(0,0,0,0.2);"></div>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 0.7rem; font-weight: 700; color: #475569; margin-top: 6px;">
            <span>R$ 0</span>
            <span>⭐ R$ ${minPonto.toFixed(0)} Selo</span>
            <span>🛵 R$ 45 Grátis (PR)</span>
        </div>
        <p style="margin: 8px 0 0 0; font-size: 0.79rem; color: #334155; line-height: 1.38; text-align: center;">${msg}</p>
    `;

    if (typeof renderizarUpsellCheckout === 'function') renderizarUpsellCheckout();
}

function removerItemCarrinhoCliente(index) {
    carrinho.splice(index, 1);
    atualizarBarraCarrinho(); // Recalcula a matemática e invalida cupons primeiro!
    renderizarListaCarrinhoCliente(); // Depois desenha o carrinho
}

function irParaCheckout() {
    // 🛑 TRAVA DE SEGURANÇA: Impede ir pro checkout se a loja fechou
    if (!isLojaAbertaGlobal) {
        alert(`⚠️ ${mensagemFechadaGlobal}\nNão é possível finalizar pedidos no momento.`);
        return; 
    }

    // SENSOR 4: Cliente foi para a tela de pagamento/endereço!
    registrarEventoFunil('Iniciou Checkout');

    fecharModalCarrinho();
    finalizarPedidoWhatsApp(); // Avança para a tela do formulário e pagamento
}

// ==========================================
// 🕒 INTELIGÊNCIA DE HORÁRIOS E TRAVAS
// ==========================================
let isLojaAbertaGlobal = true;
let mensagemFechadaGlobal = "Estamos fechados no momento.";

// Inicia a vigilância assim que o cardápio carrega
setTimeout(iniciarVerificacaoHorario, 500);

async function iniciarVerificacaoHorario() {
    await verificarSeLojaEstaAberta();
    // O sistema fica checando silenciosamente a cada 1 minuto (60000 ms)
    setInterval(verificarSeLojaEstaAberta, 60000); 
}

async function verificarSeLojaEstaAberta() {
    try {
        const [resStatus, resConfig] = await Promise.all([
            fetch(`${API_URL}/loja/status`),
            fetch(`${API_URL}/configuracoes`)
        ]);
        
        const statusData = await resStatus.json();
        const configData = await resConfig.json();
        
        // 1. CHECA A TRAVA MANUAL DE EMERGÊNCIA (Botão do PDV)
        if (statusData.status === 'fechado') {
            bloquearLoja("Pausamos os pedidos momentaneamente. Voltamos em breve!");
            return;
        }

        // 2. CHECA A ESCALA AUTOMÁTICA
        if (!configData.horarios_funcionamento_auto) {
            liberarLoja(); 
            return;
        }

        const horarios = JSON.parse(configData.horarios_funcionamento_auto);
        const agora = new Date();
        const diaHoje = agora.getDay(); // Retorna 0 (Dom) a 6 (Sáb)
        const configHoje = horarios[diaHoje];

        // Se o checkbox do dia estiver desmarcado
        if (!configHoje || !configHoje.ativo) {
            bloquearLoja("Estamos fechados hoje! Voltamos no nosso próximo dia de funcionamento.");
            return;
        }

        // Converte as horas para "minutos desde a meia-noite" para a matemática funcionar
        const horaAtual = agora.getHours() * 60 + agora.getMinutes();
        const [hAbre, mAbre] = configHoje.abre.split(':').map(Number);
        const [hFecha, mFecha] = configHoje.fecha.split(':').map(Number);
        
        const minutosAbre = hAbre * 60 + mAbre;
        const minutosFecha = hFecha * 60 + mFecha;

        let abertoAgora = false;

        if (minutosFecha < minutosAbre) {
            // Lógica para lojas que viram a madrugada (Ex: 18:00 às 02:00)
            if (horaAtual >= minutosAbre || horaAtual <= minutosFecha) {
                abertoAgora = true;
            }
        } else {
            // Horário normal (Ex: 14:00 às 22:00)
            if (horaAtual >= minutosAbre && horaAtual <= minutosFecha) {
                abertoAgora = true;
            }
        }

        if (abertoAgora) {
            liberarLoja();
        } else {
            bloquearLoja(`Estamos fechados! Nosso horário hoje é das ${configHoje.abre} às ${configHoje.fecha}.`);
        }

    } catch(e) {
        console.log("Falha ao verificar horário, mantendo aberto por segurança:", e);
    }
}

function bloquearLoja(mensagem) {
    isLojaAbertaGlobal = false;
    mensagemFechadaGlobal = mensagem;

    const indicador = document.getElementById('indicador-status-loja');
    if (indicador) {
        indicador.innerHTML = `🔴 ${mensagem}`;
        indicador.style.color = '#b91c1c';
        indicador.style.background = '#fee2e2';
    }
    const indicadorTempo = document.getElementById('indicador-tempo-entrega');
    if (indicadorTempo) indicadorTempo.style.display = 'none';
}

function liberarLoja() {
    isLojaAbertaGlobal = true;

    const indicador = document.getElementById('indicador-status-loja');
    if (indicador) {
        indicador.innerHTML = '🟢 Recebendo pedidos';
        indicador.style.color = '#047857';
        indicador.style.background = '#ecfdf5';
    }
    const indicadorTempo = document.getElementById('indicador-tempo-entrega');
    if (indicadorTempo) indicadorTempo.style.display = 'flex';
}

// ==========================================
// 🎟️ MÁQUINA DE CUPONS (GRAVAR USO E RENDA)
// ==========================================
async function registrarUsoCupomNaNuvem(codigoCupom, valorFinalPedido) {
    try {
        const res = await fetch(`${API_URL}/configuracoes`, { cache: 'no-store' });
        const configs = await res.json();
        
        if (configs.cupons_delivery) {
            let cupons = JSON.parse(configs.cupons_delivery);
            
            // Procura o cupom forçando tudo para maiúsculo e tirando espaços falsos
            const codigoFormatado = codigoCupom.trim().toUpperCase();
            const index = cupons.findIndex(c => c.codigo.trim().toUpperCase() === codigoFormatado);
            
            if (index !== -1) {
                // Soma como número para evitar falhas
                cupons[index].usos_atuais = Number(cupons[index].usos_atuais || 0) + 1;
                cupons[index].receita_gerada = Number(cupons[index].receita_gerada || 0) + Number(valorFinalPedido);
                
                await fetch(`${API_URL}/configuracoes`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ cupons_delivery: JSON.stringify(cupons) })
                });
            }
        }
    } catch (e) {
        console.error("Falha silenciosa ao registrar uso do cupom:", e);
    }
}

// ==========================================
// ⭐ BARRINHA DE FIDELIDADE DINÂMICA (ACUMULATIVA)
// ==========================================
function ativarBarrinhaFidelidade(comprasValidas) {
    let areaFidelidade = document.getElementById('area-fidelidade-checkout');
    
    if (!areaFidelidade) {
        areaFidelidade = document.createElement('div');
        areaFidelidade.id = 'area-fidelidade-checkout';
        areaFidelidade.style.cssText = "background: #fff; padding: 15px; border-radius: 12px; margin-bottom: 15px; border: 1px solid #e0e0e0; box-shadow: 0 2px 8px rgba(0,0,0,0.02); transition: 0.3s;";
        
        // 🚀 BARRINHA ANCORADA NO TOPO DO RESUMO!
        const ancoraFidelidade = document.getElementById('ancora-fidelidade');
        if (ancoraFidelidade && ancoraFidelidade.parentNode) {
            ancoraFidelidade.parentNode.insertBefore(areaFidelidade, ancoraFidelidade);
        }

        if(!document.getElementById('animacao-fidelidade')) {
            const style = document.createElement('style');
            style.id = 'animacao-fidelidade';
            style.innerHTML = `@keyframes piscarBarraFutura { 0% { opacity: 0.4; } 100% { opacity: 1; } }`;
            document.head.appendChild(style);
        }
    }

    areaFidelidade.style.display = 'block';

    // 🧮 A MATEMÁTICA DO ACÚMULO DE PRÊMIOS (100% Sincronizada com o CRM)
    const metaPontos = window.metaFidelidadeGlobal || 5; 
    const minPonto = Number(window.minimoParaGanharPontoGlobal) || 0;
    const comprasQuePontuam = comprasValidas.filter(v => 
        !String(v.status || '').toLowerCase().includes('cancelad') && 
        v.status !== 'Aguardando Pagamento' && 
        Number(v.valor_total) >= minPonto
    );
    const totalPedidos = comprasQuePontuam.length;
    
    // Progresso atual na cartela
    const pontosNaCartela = totalPedidos % metaPontos;
    
    // Quantos prêmios ele já conquistou nas compras acima do valor mínimo
    const premiosGanhos = Math.floor(totalPedidos / metaPontos);
    
    // Quantos ele já usou (compatível com modo autenticado e modo anônimo LGPD)
    const premiosUsados = comprasValidas.filter(v => 
        !String(v.status || '').toLowerCase().includes('cancelad') &&
        v.status !== 'Aguardando Pagamento' &&
        (v.usou_fidelidade === true || (v.observacoes && v.observacoes.includes('FIDELIDADE_VIP')) || v.cupom_usado === 'FIDELIDADE_VIP')
    ).length;
    
    // O saldo real de prêmios que ele pode resgatar hoje
    let premiosDisponiveis = premiosGanhos - premiosUsados;
    if (premiosDisponiveis < 0) premiosDisponiveis = 0;

    // 📊 UI DO PRÊMIO DISPONÍVEL (Fica no topo se ele tiver saldo)
    let htmlPremio = '';
    let subtotalAtual = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
    
    if (premiosDisponiveis > 0) {
        // 🛑 TRAVA DE RESGATE: Libera o botão só se bater o mínimo
        if (window.minimoParaResgatarGlobal > 0 && subtotalAtual < window.minimoParaResgatarGlobal) {
            let faltaParaResgatar = window.minimoParaResgatarGlobal - subtotalAtual;
            htmlPremio = `
                <div style="background: #fdfdfd; border: 1px dashed #ccc; padding: 12px; border-radius: 8px; margin-bottom: 15px; text-align: center;">
                    <strong style="color: #666; font-size: 1.05rem;">🎁 Você tem ${premiosDisponiveis} prêmio(s) aguardando!</strong>
                    <p style="font-size: 0.85rem; color: #f44336; margin: 5px 0 0 0; font-weight: bold;">
                        Falta R$ ${faltaParaResgatar.toFixed(2).replace('.', ',')} em produtos para liberar o resgate.
                    </p>
                </div>
            `;
        } else {
            htmlPremio = `
                <div style="background: linear-gradient(135deg, #fffbeb, #fff8e1); border: 1px solid #ffe082; padding: 12px; border-radius: 8px; margin-bottom: 15px; text-align: center;">
                    <strong style="color: #f57f17; font-size: 1.05rem;">🎁 Você tem ${premiosDisponiveis} prêmio(s) disponível(is)!</strong>
                    <p style="font-size: 0.85rem; color: #555; margin: 5px 0 10px 0;">Use agora ou guarde para o próximo pedido.</p>
                    <button id="btn-resgatar-fidelidade" onclick="resgatarFidelidade()" style="width: 100%; padding: 10px; background: #FF9800; color: white; border: none; border-radius: 6px; font-weight: bold; cursor: pointer; animation: piscarBarraFutura 1s infinite alternate;">
                        Resgatar Prêmio Agora
                    </button>
                </div>
            `;
        }
    }

    // 📊 UI DA BARRA DE PROGRESSO COM PROGRESSO DOTADO (1º selo presente de boas-vindas)
    const metaExibicao = metaPontos + 1;
    const selosExibidos = pontosNaCartela + 1;
    const porcentagemAtual = (selosExibidos / metaExibicao) * 100;
    
    // 🛑 TRAVA DE ACÚMULO: Mostra se vai ganhar ou se falta valor
    let vaiGanharPonto = true;
    let porcentagemFutura = (1 / metaExibicao) * 100;
    let mensagem = `Você tem <strong>${selosExibidos}</strong> selos e ganhará <strong style="color: #FF9800;">+ 1</strong> neste pedido!`;
    
    if (window.minimoParaGanharPontoGlobal > 0 && subtotalAtual < window.minimoParaGanharPontoGlobal) {
        vaiGanharPonto = false;
        porcentagemFutura = 0;
        let faltaParaPonto = window.minimoParaGanharPontoGlobal - subtotalAtual;
        mensagem = `Adicione mais <strong>R$ ${faltaParaPonto.toFixed(2).replace('.', ',')}</strong> para ganhar +1 selo nesta compra!`;
    } else {
        if (pontosNaCartela === metaPontos - 1) {
            mensagem = `Você tem <strong>${selosExibidos}</strong> selos. Este pedido vai <strong>completar sua cartela!</strong> 🎉`;
        } else if (pontosNaCartela === 0 && totalPedidos === 0) {
            mensagem = `Você já começou com <strong>1 selo de presente 🎁</strong>! Ganhe o 2º ao finalizar este pedido!`;
        } else if (pontosNaCartela === 0 && totalPedidos > 0) {
            mensagem = `Cartela nova já com <strong>1 selo presente 🎁</strong>! Ganhe mais 1 ao finalizar!`;
        }
    }

    // 👇 Traduz a linguagem do Painel CRM para o Cardápio
    let tipoTexto = (tipoFidelidadeGlobal === 'Desconto em %' || tipoFidelidadeGlobal === 'porcentagem' || tipoFidelidadeGlobal === '%') ? 'porcentagem' : 'fixo';
    let textoPremios = tipoTexto === 'porcentagem' ? `${valorPremioFidelidadeGlobal}% OFF` : `R$ ${valorPremioFidelidadeGlobal.toFixed(2).replace('.', ',')} de Desconto`;

    let htmlExpansivelPremio = ``;
    if (valorPremioFidelidadeGlobal > 0) {
        let regrasTexto = '';
        if (window.minimoParaGanharPontoGlobal > 0) {
            regrasTexto += `<br>• Pedido mínimo p/ pontuar: <strong>R$ ${window.minimoParaGanharPontoGlobal.toFixed(2).replace('.', ',')}</strong>`;
        }
        if (window.minimoParaResgatarGlobal > 0) {
            regrasTexto += `<br>• Pedido mínimo p/ resgatar: <strong>R$ ${window.minimoParaResgatarGlobal.toFixed(2).replace('.', ',')}</strong>`;
        }

        htmlExpansivelPremio = `
            <div style="text-align: center; margin-top: 8px;">
                <span onclick="document.getElementById('detalhe-premio-fidelidade').style.display='block'; this.style.display='none';" style="cursor: pointer; color: var(--cor-primaria, #e91e63); font-size: 0.85rem; font-weight: bold; text-decoration: underline;">
                    Como funciona o prêmio?
                </span>
                <div id="detalhe-premio-fidelidade" style="display: none; background: #fffdf5; border: 1px dashed #ffe082; padding: 12px; border-radius: 8px; margin-top: 8px; animation: fadeIn 0.3s; text-align: left;">
                    <strong style="color: #f57f17; font-size: 0.95rem; display: block; text-align: center; margin-bottom: 5px;">🎁 Junte ${metaPontos} pontos e ganhe ${textoPremios}!</strong>
                    <span style="font-size: 0.8rem; color: #666; line-height: 1.5;">
                        <strong>Regras do Clube:</strong>
                        ${regrasTexto || '<br>• Ganhe 1 ponto a cada pedido finalizado.'}
                    </span>
                </div>
            </div>
        `;
    }

    areaFidelidade.innerHTML = `
        ${htmlPremio}
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
            <strong style="color: #333; font-size: 1rem;">⭐ Cartão Fidelidade</strong>
            <span style="background: var(--cor-primaria, #e91e63); color: white; padding: 3px 8px; border-radius: 12px; font-size: 0.8rem; font-weight: bold;">${selosExibidos} / ${metaExibicao}</span>
        </div>
        <div style="background: #f0f0f0; border-radius: 10px; height: 12px; width: 100%; overflow: hidden; display: flex; position: relative;">
            <div style="background: #4CAF50; height: 100%; width: ${porcentagemAtual}%; transition: 1s ease-in-out;"></div>
            <div style="background: #FF9800; height: 100%; width: ${porcentagemFutura}%; transition: 1s ease-in-out; animation: piscarBarraFutura 1s infinite alternate;" title="Ponto que será ganho hoje"></div>
        </div>
        <p style="font-size: 0.85rem; color: #666; margin-top: 10px; margin-bottom: 0; text-align: center;">
            ${mensagem}
        </p>
        ${htmlExpansivelPremio}
    `;
}

async function resgatarFidelidade() {
    // 🛑 TRAVA DE SEGURANÇA NO CLIQUE
    let subtotalAtual = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
    if (window.minimoParaResgatarGlobal > 0 && subtotalAtual < window.minimoParaResgatarGlobal) {
        alert(`Você precisa de pelo menos R$ ${window.minimoParaResgatarGlobal.toFixed(2).replace('.', ',')} no carrinho para usar seu prêmio.`);
        return;
    }

    // 1. Muda o botão para "carregando" enquanto busca as regras na nuvem
    const btn = document.getElementById('btn-resgatar-fidelidade');
    if (btn) {
        btn.innerHTML = '⏳ Resgatando...';
        btn.disabled = true;
    }

    try {
        // 2. Busca as configurações fresquinhas lá do seu Painel de Gestão
        const res = await fetch(`${API_URL}/configuracoes`);
        const configs = await res.json();
        
        // 3. Lê DIRETAMENTE as gavetas que o seu F12 encontrou!
        const tipoGravado = configs.fidelidade_tipo || 'Valor Fixo';
        const VALOR_DO_PREMIO = Number(configs.fidelidade_valor) || 0;

        // 4. Traduz a linguagem do Painel CRM para a linguagem do Carrinho
        let tipoDoCupom = 'fixo';
        if (tipoGravado === 'Desconto em %' || tipoGravado === 'porcentagem' || tipoGravado === '%') {
            tipoDoCupom = 'porcentagem';
        }

        // 5. Se o cliente já tiver digitado outro cupom, a gente pergunta se ele quer trocar
        if (cupomAtivo && cupomAtivo.codigo !== 'FIDELIDADE_VIP') {
            if(!confirm("Você já tem um cupom aplicado. Deseja substituí-lo pelo prêmio de fidelidade?")) {
                if (btn) {
                    btn.innerHTML = '🎁 Resgatar Prêmio Agora';
                    btn.disabled = false;
                }
                return; 
            }
        }

        // 6. Criamos o "Cupom Fantasma" com os dados exatos do seu CRM
        cupomAtivo = { 
            codigo: 'FIDELIDADE_VIP', 
            tipo: tipoDoCupom, 
            valor: VALOR_DO_PREMIO 
        };

        // 7. Refaz as contas do carrinho para abater o valor
        atualizarTotalCheckout();

        // 8. Muda o botão visualmente para dar aquele efeito de satisfação
        if (btn) {
            btn.innerHTML = '✅ Desconto Aplicado com Sucesso!';
            btn.style.background = '#4CAF50';
            btn.style.boxShadow = 'none';
            btn.style.animation = 'none';
            btn.disabled = true; 
        }

        // 9. Mostra o textinho verde dinâmico (R$ ou %) logo acima do botão Finalizar
        const msg = document.getElementById('msg-cupom');
        if (msg) {
            const textoPremio = tipoDoCupom === 'porcentagem' ? `${VALOR_DO_PREMIO}%` : `R$ ${VALOR_DO_PREMIO.toFixed(2).replace('.', ',')}`;
            msg.innerText = `✅ Prêmio Fidelidade de ${textoPremio} aplicado!`;
            msg.style.color = "#25D366";
            msg.style.display = 'block';
        }

        // 10. Limpa a caixinha de texto de cupons normais para não confundir
        const inputCupom = document.getElementById('input-cupom');
        if (inputCupom) inputCupom.value = '';

    } catch (erro) {
        console.error("Falha ao ler o CRM:", erro);
        alert("⚠️ Houve um pequeno erro ao se conectar com o sistema de fidelidade. Tente novamente.");
        if (btn) {
            btn.innerHTML = '🎁 Resgatar Prêmio Agora';
            btn.disabled = false;
        }
    }
}

// ==========================================
// 💸 MOTOR DE PIX DINÂMICO MERCADO PAGO (COM RECUPERAÇÃO AUTOMÁTICA)
// ==========================================
let verificadorPix = null;
let timerContagemPix = null;
let pixConfirmadoEmAndamento = false;
const CHAVE_PIX_STORAGE = 'icesoft_pix_pendente';
const TEMPO_VALIDADE_PIX_MS = 9.5 * 60 * 1000; // 9 min e 30s (margem segura antes dos 10 min do servidor)

function salvarPixPendenteNaMemoria(dadosPix) {
    try {
        localStorage.setItem(CHAVE_PIX_STORAGE, JSON.stringify(dadosPix));
    } catch (e) {
        console.log("Não foi possível salvar Pix na memória do aparelho:", e);
    }
}

function lerPixPendenteDaMemoria(ignorarExpiracao = false) {
    try {
        const salvo = localStorage.getItem(CHAVE_PIX_STORAGE);
        if (!salvo) return null;
        const dados = JSON.parse(salvo);
        if (!dados || !dados.transacao_id || !dados.qr_code_copia_cola) {
            localStorage.removeItem(CHAVE_PIX_STORAGE);
            return null;
        }
        if (!ignorarExpiracao && Date.now() >= dados.expira_em) {
            return null;
        }
        return dados;
    } catch (e) {
        localStorage.removeItem(CHAVE_PIX_STORAGE);
        return null;
    }
}

function limparPixPendenteDaMemoria() {
    localStorage.removeItem(CHAVE_PIX_STORAGE);
    if (verificadorPix) {
        clearInterval(verificadorPix);
        verificadorPix = null;
    }
    if (timerContagemPix) {
        clearInterval(timerContagemPix);
        timerContagemPix = null;
    }
    const banner = document.getElementById('banner-pix-pendente');
    if (banner) banner.style.display = 'none';
}

async function copiarTextoSeguro(texto) {
    if (navigator.clipboard && window.isSecureContext) {
        try {
            await navigator.clipboard.writeText(texto);
            return true;
        } catch (e) {}
    }
    try {
        const areaTemp = document.createElement('textarea');
        areaTemp.value = texto;
        areaTemp.style.position = 'fixed';
        areaTemp.style.left = '-9999px';
        document.body.appendChild(areaTemp);
        areaTemp.focus();
        areaTemp.select();
        areaTemp.setSelectionRange(0, 99999);
        const copiou = document.execCommand('copy');
        document.body.removeChild(areaTemp);
        return copiou;
    } catch (e) {
        return false;
    }
}

function formatarTempoRestantePix(ms) {
    const totalSegundos = Math.max(0, Math.floor(ms / 1000));
    const minutos = String(Math.floor(totalSegundos / 60)).padStart(2, '0');
    const segundos = String(totalSegundos % 60).padStart(2, '0');
    return `${minutos}:${segundos}`;
}

function iniciarMonitoramentoVisualPix() {
    if (timerContagemPix) clearInterval(timerContagemPix);

    const atualizarRelogio = () => {
        if (pixConfirmadoEmAndamento) return;

        const pixSalvo = lerPixPendenteDaMemoria(true);
        const banner = document.getElementById('banner-pix-pendente');
        const modalPix = document.getElementById('modal-pix');
        const modalAberto = modalPix && modalPix.style.display === 'flex';

        if (!pixSalvo) {
            if (banner) banner.style.display = 'none';
            if (timerContagemPix) clearInterval(timerContagemPix);
            return;
        }

        const restanteMs = pixSalvo.expira_em - Date.now();
        if (restanteMs <= 0) {
            clearInterval(timerContagemPix);
            timerContagemPix = null;
            // Faz uma última checagem no banco caso o cliente tenha pago no último segundo
            checarStatusPagamento(pixSalvo.transacao_id, true);
            return;
        }

        const tempoFmt = formatarTempoRestantePix(restanteMs);

        // Atualiza o relógio dentro do modal (se estiver aberto) ou mostra o banner no topo (se o modal estiver fechado)
        if (modalAberto) {
            if (banner) banner.style.display = 'none';
            const statusTexto = document.getElementById('pix-status-texto');
            if (statusTexto) {
                statusTexto.innerHTML = `⏳ Aguardando pagamento... (${tempoFmt})`;
                statusTexto.style.color = "#f59e0b";
            }
        } else if (banner) {
            const valorEl = document.getElementById('banner-pix-valor');
            const timerEl = document.getElementById('banner-pix-timer');
            if (valorEl) valorEl.innerText = `R$ ${Number(pixSalvo.valor || 0).toFixed(2).replace('.', ',')}`;
            if (timerEl) timerEl.innerText = `⏳ Expira em ${tempoFmt} • Toque para pagar`;
            banner.style.display = 'block';
        }
    };

    atualizarRelogio();
    timerContagemPix = setInterval(atualizarRelogio, 1000);
}

function reabrirModalPixPendente() {
    const pixSalvo = lerPixPendenteDaMemoria();
    if (!pixSalvo) {
        limparPixPendenteDaMemoria();
        alert("⏰ Este código Pix já expirou. Finalize novamente no carrinho para gerar um novo código.");
        return;
    }

    const banner = document.getElementById('banner-pix-pendente');
    if (banner) banner.style.display = 'none';

    const elValorPix = document.getElementById('pix-valor-display');
    if (elValorPix) elValorPix.innerText = `Valor do Pix: R$ ${Number(pixSalvo.valor || 0).toFixed(2).replace('.', ',')}`;
    document.getElementById('pix-qr-code').src = `data:image/jpeg;base64,${pixSalvo.qr_code_base64}`;
    document.getElementById('pix-copia-cola').value = pixSalvo.qr_code_copia_cola;
    document.getElementById('btn-copiar-pix').innerText = "📋 Copiar Código Pix";
    document.getElementById('pix-qr-code').style.opacity = "1";
    document.getElementById('modal-pix').style.display = 'flex';

    iniciarMonitoramentoVisualPix();
    checarStatusPagamento(pixSalvo.transacao_id);

    if (verificadorPix) clearInterval(verificadorPix);
    verificadorPix = setInterval(() => checarStatusPagamento(pixSalvo.transacao_id), 5000);
}

async function copiarPixDoBanner() {
    const pixSalvo = lerPixPendenteDaMemoria();
    if (!pixSalvo) {
        limparPixPendenteDaMemoria();
        alert("⏰ Este código Pix já expirou. Gere um novo pedido no carrinho.");
        return;
    }

    await copiarTextoSeguro(pixSalvo.qr_code_copia_cola);
    const btn = document.getElementById('btn-copiar-pix-banner');
    if (btn) {
        btn.innerText = "✅ Código Copiado!";
        btn.style.background = "#10b981";
        setTimeout(() => {
            btn.innerText = "📋 Copiar Código";
            btn.style.background = "#32BCAD";
        }, 3000);
    }
}

function descartarPixPendenteBanner() {
    if (confirm("Deseja remover o aviso deste Pix pendente? Se você já pagou no banco, aguarde um instante para confirmarmos automaticamente.")) {
        limparPixPendenteDaMemoria();
    }
}

async function verificarPixPendenteNaMemoria() {
    const pixSalvo = lerPixPendenteDaMemoria(true);
    if (!pixSalvo) return;

    // Se já passou do tempo limite, faz a conferência final para ver se não foi pago antes de descartar
    if (Date.now() >= pixSalvo.expira_em) {
        await checarStatusPagamento(pixSalvo.transacao_id, true);
        return;
    }

    // Checa imediatamente se o pagamento já caiu enquanto a página estava fechada
    await checarStatusPagamento(pixSalvo.transacao_id);

    // Se ainda não foi pago, ativa o banner de recuperação e o sonar em segundo plano
    if (lerPixPendenteDaMemoria()) {
        iniciarMonitoramentoVisualPix();
        if (!verificadorPix) {
            verificadorPix = setInterval(() => checarStatusPagamento(pixSalvo.transacao_id), 5000);
        }
    }
}

async function gerarEPagarPix(valorEspecifico = null) {
    const btn = document.getElementById('btn-avancar-checkout');
    btn.innerText = "⏳ Conferindo pedido e gerando Pix...";
    btn.disabled = true;
    pixConfirmadoEmAndamento = false;

    const nome = document.getElementById('cliente-nome').value.trim();
    const telefone = padronizarTelefone(document.getElementById('cliente-telefone').value.trim());

    try {
        // 1. PRIMEIRO salva e audita o pedido no servidor para obter o valor oficial e o ID
        const vendaSalva = await salvarVendaDelivery("Aguardando Pagamento", null);
        if (!vendaSalva || !vendaSalva.venda_id) {
            btn.disabled = false;
            atualizarBotaoCTA();
            return;
        }

        // 2. DEPOIS pede ao servidor para gerar o Pix usando APENAS o venda_id oficial do banco
        const res = await fetch(`${API_URL}/pagamento/pix`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                venda_id: vendaSalva.venda_id,
                cliente_nome: nome,
                cliente_telefone: telefone
            })
        });

        const data = await res.json();

        if (res.ok && data.sucesso) {
            const valorOficialPix = Number(data.valor_cobrado || vendaSalva.valor_pix || 0);
            const valorTotalOficial = Number(vendaSalva.valor_total || valorOficialPix);

            // 🛡️ Guarda na memória do celular com o valor oficial confirmado pelo servidor
            salvarPixPendenteNaMemoria({
                transacao_id: data.transacao_id.toString(),
                qr_code_base64: data.qr_code_base64,
                qr_code_copia_cola: data.qr_code_copia_cola,
                valor: valorOficialPix,
                valor_total_pedido: valorTotalOficial,
                telefone: telefone,
                criado_em: Date.now(),
                expira_em: Date.now() + TEMPO_VALIDADE_PIX_MS
            });

            // 3. Exibe o QR Code e o valor exato na tela
            const elValorPix = document.getElementById('pix-valor-display');
            if (elValorPix) elValorPix.innerText = `Valor do Pix: R$ ${valorOficialPix.toFixed(2).replace('.', ',')}`;

            document.getElementById('pix-qr-code').src = `data:image/jpeg;base64,${data.qr_code_base64}`;
            document.getElementById('pix-copia-cola').value = data.qr_code_copia_cola;
            document.getElementById('btn-copiar-pix').innerText = "📋 Copiar Código Pix";
            document.getElementById('pix-status-texto').innerHTML = "⏳ Aguardando pagamento...";
            document.getElementById('pix-status-texto').style.color = "#f59e0b";
            document.getElementById('pix-qr-code').style.opacity = "1";

            document.getElementById('modal-pix').style.display = 'flex';
            fecharModalCheckout();
            iniciarMonitoramentoVisualPix();

            // 4. Liga o Sonar a cada 5 segundos
            if (verificadorPix) clearInterval(verificadorPix);
            verificadorPix = setInterval(() => checarStatusPagamento(data.transacao_id), 5000);
        } else {
            alert(`⚠️ ${data.erro || "Não foi possível gerar o Pix. Selecione outra forma de pagamento."}`);
            btn.disabled = false;
            atualizarBotaoCTA();
        }
    } catch (e) {
        alert("❌ Erro de conexão ao tentar gerar o Pix.");
        btn.disabled = false;
        atualizarBotaoCTA();
    }
}

async function copiarPix() {
    const input = document.getElementById('pix-copia-cola');
    if (!input) return;
    await copiarTextoSeguro(input.value);
    const btnCopiar = document.getElementById('btn-copiar-pix');
    if (btnCopiar) {
        btnCopiar.innerText = "✅ Código Copiado!";
        setTimeout(() => {
            btnCopiar.innerText = "📋 Copiar Código Pix";
        }, 3000);
    }
}

function cancelarPix() {
    limparPixPendenteDaMemoria();
    document.getElementById('modal-pix').style.display = 'none';
    document.getElementById('modal-checkout').style.display = 'flex';
    const btn = document.getElementById('btn-avancar-checkout');
    if (btn) btn.disabled = false;
    atualizarBotaoCTA();
}

// ==========================================
// 📡 SONAR DO PIX COM DISPARO DE PIXEL META
// ==========================================
async function checarStatusPagamento(transacaoId, encerrarSeNaoPago = false) {
    if (!transacaoId || pixConfirmadoEmAndamento) return;

    try {
        const resStatus = await fetch(`${API_URL}/pagamento/pix/${transacaoId}/status`);
        const dataStatus = await resStatus.json();

        if (dataStatus.pago) {
            pixConfirmadoEmAndamento = true;
            const pixSalvo = lerPixPendenteDaMemoria(true);
            limparPixPendenteDaMemoria();

            const statusTexto = document.getElementById('pix-status-texto');
            const qrImg = document.getElementById('pix-qr-code');
            if (statusTexto) {
                statusTexto.innerHTML = "✅ Pagamento Confirmado!";
                statusTexto.style.color = "#4CAF50";
            }
            if (qrImg) qrImg.style.opacity = "0.2";

            // Calcula o valor para o Pixel (ou usa o valor salvo na memória caso a página tenha sido recarregada)
            let subtotalPix = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
            let descontoPix = 0;
            if (cupomAtivo) {
                let valorCupomNum = Number(cupomAtivo.valor) || 0;
                descontoPix = cupomAtivo.tipo === 'porcentagem' ? subtotalPix * (valorCupomNum / 100) : valorCupomNum;
            }

            let taxaPixel = 0;
            const tipoEntregaChecked = document.querySelector('input[name="tipo_entrega"]:checked');
            if (tipoEntregaChecked && tipoEntregaChecked.value === 'delivery') {
                const selectBairro = document.getElementById('cliente-bairro');
                if (selectBairro && selectBairro.selectedIndex >= 0 && selectBairro.value !== "Retirada no Local") {
                    taxaPixel = Number(selectBairro.options[selectBairro.selectedIndex].getAttribute('data-taxa')) || 0;

                    const selectCidade = document.getElementById('cliente-cidade');
                    const cidade = selectCidade && selectCidade.value ? selectCidade.value : '';
                    if (cidade === 'Porto Real' && subtotalPix >= 45.00) {
                        taxaPixel = 0;
                    }
                }
            }

            let totalPix = Math.max(0, (subtotalPix - descontoPix) + taxaPixel);
            if (totalPix <= 0 && pixSalvo) {
                totalPix = Number(pixSalvo.valor_total_pedido || pixSalvo.valor || 0);
            }

            // 📸 META PIXEL: Avisa o Facebook da Compra via PIX!
            try {
                console.log("🎯 Disparando Pixel de Compra (Pix). Valor BRL:", totalPix);
                if (typeof fbq === 'function') {
                    fbq('track', 'Purchase', { currency: 'BRL', value: totalPix });
                }
            } catch (e) { console.log("⚠️ Erro no Pixel:", e); }

            const inputTel = document.getElementById('cliente-telefone');
            const telTela = inputTel ? inputTel.value.trim() : '';
            const telFinal = telTela || (pixSalvo && pixSalvo.telefone) || localStorage.getItem('icesoft_ultimo_telefone') || '';

            const modalPix = document.getElementById('modal-pix');
            const modalEstavaAberto = modalPix && modalPix.style.display === 'flex';

            setTimeout(() => {
                if (modalPix) modalPix.style.display = 'none';
                ignorandoSyncAposCompra = true;
                cupomAtivo = null;
                carrinho = [];
                atualizarBarraCarrinho();

                rastreioTelefoneCliente = padronizarTelefone(telFinal);
                abrirTelaRastreio();
                pixConfirmadoEmAndamento = false;
            }, modalEstavaAberto ? 2000 : 300);

        } else if (encerrarSeNaoPago) {
            limparPixPendenteDaMemoria();
            const modalPix = document.getElementById('modal-pix');
            if (modalPix && modalPix.style.display === 'flex') {
                const statusTexto = document.getElementById('pix-status-texto');
                if (statusTexto) {
                    statusTexto.innerHTML = "⏰ Este código Pix expirou. Volte e gere um novo.";
                    statusTexto.style.color = "#ef4444";
                }
            }
        }
    } catch (e) { }
}

// 🔄 Verifica automaticamente se existe Pix pendente ao abrir o cardápio ou ao voltar do app do banco
window.addEventListener('DOMContentLoaded', () => {
    verificarPixPendenteNaMemoria();
});
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
        verificarPixPendenteNaMemoria();
    }
});

// ==========================================
// EFEITO FOTO EXPANDIDA (LIGHTBOX)
// ==========================================
function abrirFotoInteira(urlImagem) {
    const lightbox = document.getElementById('lightbox-foto');
    const img = document.getElementById('lightbox-img');
    
    img.src = urlImagem;
    lightbox.style.display = 'flex';
    
    // Pequeno atraso para a animação do CSS funcionar graciosamente
    setTimeout(() => {
        lightbox.style.opacity = '1';
        img.style.transform = 'scale(1)';
    }, 10);
}

function fecharFotoInteira() {
    const lightbox = document.getElementById('lightbox-foto');
    const img = document.getElementById('lightbox-img');
    
    // Faz o efeito reverso (encolhe e some)
    lightbox.style.opacity = '0';
    img.style.transform = 'scale(0.8)';
    
    setTimeout(() => {
        lightbox.style.display = 'none';
        img.src = ''; // Limpa a memória
    }, 300);
}

// ==========================================
// 🎟️ GAMIFICAÇÃO: BARRA DE PROGRESSO DO CUPOM
// ==========================================
function atualizarBarraCupom() {
    const barraCupom = document.getElementById('barra-cupom-flutuante');
    if (!barraCupom) return;

    // Busca nas configurações se existe algum cupom marcado para aparecer no rodapé
    // (A variável 'destaque_rodape' será criada no Gestão Delivery depois)
    const cupomDestaque = cuponsGlobais.find(c => c.destaque_rodape === true);

    if (!cupomDestaque || !cupomDestaque.minimo || Number(cupomDestaque.minimo) <= 0) {
        barraCupom.style.display = 'none';
        return;
    }

    barraCupom.style.display = 'block';

    const subtotal = carrinho.reduce((soma, item) => soma + Number(item.preco), 0);
    const minimo = Number(cupomDestaque.minimo);
    const falta = minimo - subtotal;
    
    let porcentagem = (subtotal / minimo) * 100;
    if (porcentagem > 100) porcentagem = 100;

    const textoChamada = document.getElementById('texto-cupom-chamada');
    const textoFalta = document.getElementById('texto-cupom-falta');
    const barraProgresso = document.getElementById('barra-cupom-progresso');

    const valorDescontoTxt = cupomDestaque.tipo === 'porcentagem' ? `${cupomDestaque.valor}% OFF` : `${Number(cupomDestaque.valor).toFixed(2).replace('.', ',')} OFF`;

    if (falta > 0) {
        textoChamada.innerHTML = `🎟️ Desbloqueie ${valorDescontoTxt}`;
        textoFalta.innerHTML = `Falta ${falta.toFixed(2).replace('.', ',')}`;
        barraProgresso.style.background = '#FF9800'; // Laranja enquanto enche
        
        // Se o cliente remover algo e cair do mínimo, removemos o auto-aplicar
        if (cupomAtivo && cupomAtivo.codigo === cupomDestaque.codigo) {
            cupomAtivo = null;
            document.getElementById('input-cupom').value = '';
            document.getElementById('msg-cupom').style.display = 'none';
        }
    } else {
        textoChamada.innerHTML = `🎉 ${valorDescontoTxt} Liberado!`;
        textoFalta.innerHTML = `Aplicado no carrinho`;
        barraProgresso.style.background = '#25D366'; // Verde quando atinge a meta
        
        // Auto-aplica o cupom! (Se ele já não tiver outro cupom melhor digitado)
        if (!cupomAtivo || cupomAtivo.codigo === cupomDestaque.codigo) {
            cupomAtivo = cupomDestaque;
            const inputCupom = document.getElementById('input-cupom');
            const msgCupom = document.getElementById('msg-cupom');
            
            if (inputCupom && msgCupom) {
                inputCupom.value = cupomDestaque.codigo;
                msgCupom.innerText = `✅ Cupom de ${valorDescontoTxt} aplicado automaticamente!`;
                msgCupom.style.color = "#25D366";
                msgCupom.style.display = 'block';
            }
        }
    }

    barraProgresso.style.width = `${porcentagem}%`;

    // Mantém a barra do cupom sempre encaixada perfeitamente no Menu Inferior
    barraCupom.style.bottom = '68px';
    
    // Atualiza a matemática do checkout
    if (typeof atualizarTotalCheckout === 'function') atualizarTotalCheckout();
}

// ==========================================
// 📡 AVISAR O PDV QUE ESTOU ONLINE (SOCKET.IO)
// ==========================================
try {
    const socket = io('https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host');
    socket.on('connect', () => {
        socket.emit('entrou_no_cardapio'); // Avisa o servidor "Olá, abri o menu!"
    });
} catch(e) {
    console.log("⚠️ Falha ao conectar no radar", e);
}

// ==========================================
// 📱 UX MOBILE: EVITAR QUE O TECLADO CUBRA OS CAMPOS
// ==========================================
document.addEventListener('focusin', function(e) {
    const tag = e.target.tagName;
    
    // Verifica se o cliente tocou em um campo de digitação ou seleção
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        setTimeout(() => {
            // Empurra o campo suavemente para o centro do espaço livre da tela
            e.target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 400); // 400ms é o tempo exato para o teclado terminar a animação de subida no Android/iOS
    }
});

// ==========================================
// 📲 MÁGICA DO APP NATIVO (PWA)
// ==========================================
let eventoInstalacaoPWA;

// 1. Acorda o Trabalhador Invisível
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').then(() => {
        console.log("✅ Motor do App (PWA) ativado com sucesso!");
    }).catch(err => console.log("⚠️ Erro no motor do App:", err));
}

// 2. Guarda a permissão do PWA para oferecer apenas após o pedido confirmado (sem interromper a compra)
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    eventoInstalacaoPWA = e;
});

function exibirConvitePWANoRastreio() {
    const card = document.getElementById('card-instalar-pwa-rastreio');
    const btn = document.getElementById('btn-instalar-pwa-rastreio');
    const txt = document.getElementById('texto-pwa-rastreio');
    if (!card) return;

    const jaInstalado = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (jaInstalado) { card.style.display = 'none'; return; }

    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (eventoInstalacaoPWA) {
        card.style.display = 'block';
        if (btn) btn.style.display = 'block';
    } else if (isIOS) {
        card.style.display = 'block';
        if (txt) txt.innerHTML = 'No Safari, toque em <strong>Compartilhar (⬆️)</strong> e escolha <strong>"Adicionar à Tela de Início"</strong> para pedir em 1 toque!';
        if (btn) btn.style.display = 'none';
    }
}

// ==========================================
// 💬 AJUDA CONSISTENTE NO WHATSAPP (WCAG 3.2.6)
// ==========================================
function abrirAjudaWhatsApp(contexto = 'Preciso de ajuda com meu pedido') {
    const num = String(WHATSAPP_LOJA_AJUDA || '').replace(/\D/g, '');
    const msg = encodeURIComponent(`Olá, Icesoft! ${contexto}`);
    window.open(`https://wa.me/${num}?text=${msg}`, '_blank');
}

// ==========================================
// 📍 CHECKOUT 2026: GPS + VIACEP + COMPLEMENTO EXPANSÍVEL
// ==========================================
function toggleCampoComplemento() {
    const wrap = document.getElementById('wrap-complemento');
    const btn = document.getElementById('btn-mostrar-complemento');
    if (wrap) wrap.style.display = 'block';
    if (btn) btn.style.display = 'none';
    document.getElementById('cliente-complemento')?.focus();
}

function normalizarTextoEnd(txt) {
    return String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function mostrarStatusLocalizacao(msg, tipo = 'info') {
    const el = document.getElementById('status-localizacao');
    if (!el) return;
    const cores = {
        info: { bg: '#eff6ff', fg: '#1d4ed8' },
        ok: { bg: '#ecfdf5', fg: '#047857' },
        erro: { bg: '#fef2f2', fg: '#b91c1c' }
    };
    const c = cores[tipo] || cores.info;
    el.style.display = 'block';
    el.style.background = c.bg;
    el.style.color = c.fg;
    el.innerText = msg;
}

function aplicarEnderecoAutomatico({ rua, bairro, cidade }) {
    if (rua) {
        const elRua = document.getElementById('cliente-rua');
        if (elRua) elRua.value = rua;
    }

    const selectCidade = document.getElementById('cliente-cidade');
    if (selectCidade && cidade) {
        const cidadeNorm = normalizarTextoEnd(cidade);
        const optCidade = Array.from(selectCidade.options).find(o => o.value && (normalizarTextoEnd(o.value) === cidadeNorm || cidadeNorm.includes(normalizarTextoEnd(o.value))));
        if (optCidade) {
            selectCidade.value = optCidade.value;
            renderizarBairros(optCidade.value);
        }
    }

    const selectBairro = document.getElementById('cliente-bairro');
    if (selectBairro && !selectBairro.disabled && bairro) {
        const bairroNorm = normalizarTextoEnd(bairro);
        const optBairro = Array.from(selectBairro.options).find(o => o.value && (normalizarTextoEnd(o.value) === bairroNorm || normalizarTextoEnd(o.value).includes(bairroNorm) || bairroNorm.includes(normalizarTextoEnd(o.value))));
        if (optBairro) {
            selectBairro.value = optBairro.value;
        }
    }

    atualizarTotalCheckout();
}

function aoDigitarCep(input) {
    let v = input.value.replace(/\D/g, '').slice(0, 8);
    input.value = v.length > 5 ? `${v.slice(0, 5)}-${v.slice(5)}` : v;
    if (v.length === 8) buscarCepViaCEP(v);
}

let coordenadasGPSCliente = null; // 📍 Guarda o pino exato (lat/lng) quando o cliente usa o GPS

async function buscarCepViaCEP(cepValor) {
    coordenadasGPSCliente = null; // Buscou outro CEP manualmente -> limpa pino GPS anterior
    const cep = String(cepValor || '').replace(/\D/g, '');
    if (cep.length !== 8) {
        mostrarStatusLocalizacao('Digite um CEP com 8 números (ex: 27410-000).', 'erro');
        return;
    }
    mostrarStatusLocalizacao('⏳ Buscando endereço pelo CEP...', 'info');
    try {
        const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
        const data = await res.json();
        if (data.erro) {
            mostrarStatusLocalizacao('CEP não encontrado. Preencha os campos abaixo manualmente.', 'erro');
            return;
        }
        aplicarEnderecoAutomatico({ rua: data.logradouro, bairro: data.bairro, cidade: data.localidade });
        mostrarStatusLocalizacao('✅ Endereço encontrado! Confira o bairro e informe apenas o número.', 'ok');
        document.getElementById('cliente-numero')?.focus();
    } catch (e) {
        mostrarStatusLocalizacao('Não foi possível consultar o CEP agora. Preencha manualmente.', 'erro');
    }
}

function usarLocalizacaoGPS() {
    if (!navigator.geolocation) {
        mostrarStatusLocalizacao('Seu navegador não suporta GPS. Use o campo de CEP abaixo.', 'erro');
        return;
    }
    mostrarStatusLocalizacao('📡 Obtendo sua localização exata...', 'info');
    navigator.geolocation.getCurrentPosition(async (pos) => {
        const { latitude, longitude } = pos.coords;
        // Guarda o marcador exato imediatamente (mesmo se a busca do nome da rua falhar)
        coordenadasGPSCliente = {
            lat: Number(latitude.toFixed(7)),
            lng: Number(longitude.toFixed(7))
        };

        try {
            const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&accept-language=pt-BR`);
            const data = await res.json();
            const addr = data.address || {};
            const rua = addr.road || addr.pedestrian || '';
            const bairro = addr.suburb || addr.neighbourhood || addr.quarter || '';
            const cidade = addr.city || addr.town || addr.municipality || '';
            const cep = (addr.postcode || '').replace(/\D/g, '');
            if (cep.length === 8) {
                const elCep = document.getElementById('cliente-cep');
                if (elCep) elCep.value = `${cep.slice(0, 5)}-${cep.slice(5)}`;
            }
            aplicarEnderecoAutomatico({ rua, bairro, cidade });
            mostrarStatusLocalizacao('📍 Marcador exato capturado! Confira seu bairro e informe o número.', 'ok');
            document.getElementById('cliente-numero')?.focus();
        } catch (e) {
            mostrarStatusLocalizacao('📍 Localização salva! Complete os campos abaixo manualmente.', 'ok');
        }
    }, () => {
        coordenadasGPSCliente = null;
        mostrarStatusLocalizacao('Permissão de localização negada. Digite seu CEP abaixo.', 'erro');
    }, { enableHighAccuracy: true, timeout: 10000 });
}

// Se o cliente digitar manualmente outra rua, limpa o pino GPS para evitar divergência
const campoRuaGps = document.getElementById('cliente-rua');
if (campoRuaGps) {
    campoRuaGps.addEventListener('input', () => { coordenadasGPSCliente = null; });
}

// 3. Ação do botão Instalar
window.instalarPWA = function() {
    const banner = document.getElementById('pwa-install-banner');
    if (banner) banner.style.display = 'none';
    
    if (eventoInstalacaoPWA) {
        eventoInstalacaoPWA.prompt(); // Mostra a telinha oficial de instalação do celular
        eventoInstalacaoPWA.userChoice.then((escolha) => {
            if (escolha.outcome === 'accepted') {
                console.log('🎉 Cliente instalou o App Icesoft!');
            }
            eventoInstalacaoPWA = null;
        });
    }
};

// 4. Ação do botão "Agora não"
window.fecharBannerPWA = function() {
    const banner = document.getElementById('pwa-install-banner');
    if (banner) banner.style.display = 'none';
};

// ==========================================
// 🧮 LÓGICA DE PAGAMENTO DIVIDIDO
// ==========================================
function togglePagamentoDividido() {
    const chkDividido = document.getElementById('chk-pagamento-dividido');
    const isDividido = chkDividido && chkDividido.checked;
    
    document.getElementById('area-pagamento-unico').style.display = isDividido ? 'none' : 'block';
    document.getElementById('area-pagamento-dividido').style.display = isDividido ? 'flex' : 'none';
    document.getElementById('area-pagamento-dividido').style.flexDirection = 'column';
    
    if (isDividido) {
        document.querySelectorAll('input[name="forma_pag"]').forEach(radio => radio.checked = false);
        document.querySelectorAll('#area-pagamento-unico .card-selecao').forEach(card => {
            card.classList.remove('ativo');
            card.querySelector('.radio-customizado').classList.remove('marcado');
        });
        document.getElementById('area-troco').style.display = 'none';
        calcularRestanteDividido();
    }
    atualizarBotaoCTA();
}

function getValorTotalCheckout() {
    const totalDisplay = document.getElementById('total-checkout-display');
    if (!totalDisplay) return 0;
    // Usando textContent pois o innerText falha e trava tudo se o modal estiver escondido
    const totalTexto = totalDisplay.textContent; 
    return parseFloat(totalTexto.replace('R$ ', '').replace(',', '.')) || 0;
}

function calcularRestanteDividido() {
    let totalFinal = getValorTotalCheckout();
    let campoValor1 = document.getElementById('pag-div-1-valor');
    if (!campoValor1) return;

    let valor1 = parseFloat(campoValor1.value.replace(',', '.')) || 0;
    
    if (valor1 > totalFinal) {
        valor1 = totalFinal;
        campoValor1.value = valor1.toFixed(2);
    }
    
    let restante = totalFinal - valor1;
    const displayRestante = document.getElementById('pag-div-2-valor-display');
    if (displayRestante) displayRestante.innerText = `R$ ${restante.toFixed(2).replace('.', ',')}`;
    
    atualizarBotaoCTA();
}

function obterFormaPagamentoFinal() {
    const chkDividido = document.getElementById('chk-pagamento-dividido');
    const isDividido = chkDividido && chkDividido.checked;
    
    if (isDividido) {
        const met1 = document.getElementById('pag-div-1-metodo').value;
        const met2 = document.getElementById('pag-div-2-metodo').value;
        
        let campoValor1 = document.getElementById('pag-div-1-valor');
        let val1 = campoValor1 ? (parseFloat(campoValor1.value.replace(',', '.')) || 0) : 0;
        
        let total = getValorTotalCheckout();
        let val2 = total - val1;
        
        return `${met1} (R$ ${val1.toFixed(2).replace('.', ',')}) + ${met2} (R$ ${val2.toFixed(2).replace('.', ',')})`;
    } else {
        let selecionado = document.querySelector('input[name="forma_pag"]:checked');
        if (!selecionado) return "Não informado";
        
        let pagamento = selecionado.value;
        if (pagamento === 'Dinheiro') {
            const troco = document.getElementById('cliente-troco').value.trim();
            if (troco) pagamento += ` (Troco para ${troco})`;
        }
        return pagamento;
    }
}

// 👇 NOVA FUNÇÃO: Separa os valores em "gavetas" exatas para o Servidor Financeiro não errar a conta
function obterPagamentosDetalhes() {
    const chkDividido = document.getElementById('chk-pagamento-dividido');
    const isDividido = chkDividido && chkDividido.checked;
    let detalhes = { dinheiro: 0, pix: 0, cartao: 0, outros: 0 };
    let total = getValorTotalCheckout();

    const classificarPagamento = (metodo, valor) => {
        let m = metodo.toLowerCase();
        if (m.includes('dinheiro')) detalhes.dinheiro += valor;
        else if (m.includes('pix')) detalhes.pix += valor;
        else if (m.includes('cartão') || m.includes('cartao')) detalhes.cartao += valor;
        else detalhes.outros += valor;
    };

    if (isDividido) {
        const met1 = document.getElementById('pag-div-1-metodo').value;
        const met2 = document.getElementById('pag-div-2-metodo').value;
        let val1 = parseFloat(document.getElementById('pag-div-1-valor').value.replace(',', '.')) || 0;
        let val2 = total - val1;
        
        classificarPagamento(met1, val1);
        classificarPagamento(met2, val2);
    } else {
        let selecionado = document.querySelector('input[name="forma_pag"]:checked');
        if (selecionado) {
            classificarPagamento(selecionado.value, total);
        }
    }
    return detalhes;
}

// ==========================================
// 💳 UX: MENU EXPANSÍVEL DE VOUCHERS
// ==========================================
window.toggleVouchers = function() {
    const lista = document.getElementById('lista-vouchers');
    const seta = document.getElementById('seta-vouchers');
    
    // Desmarca qualquer opção de rádio se o menu for fechado
    if (lista.style.display === 'none' || lista.style.display === '') {
        lista.style.display = 'flex';
        lista.style.animation = 'slideUp 0.3s ease-out';
        if(seta) seta.style.transform = 'rotate(180deg)';
    } else {
        lista.style.display = 'none';
        if(seta) seta.style.transform = 'rotate(0deg)';
    }
};

// ==========================================
// NAVEGAÇÃO DO APP (ABAS)
// ==========================================
window.mudarAba = function(abaId, elementoClicado) {
    // Esconde todas as abas
    document.querySelectorAll('.aba-conteudo').forEach(aba => aba.classList.remove('ativa'));
    // Remove a cor ativa de todos os botões do menu
    document.querySelectorAll('.bottom-nav .nav-item').forEach(btn => btn.classList.remove('ativa'));
    
    // Mostra a aba escolhida e pinta o botão correspondente
    document.getElementById(abaId).classList.add('ativa');
    if(elementoClicado) elementoClicado.classList.add('ativa');

    // Se o cliente abriu a aba Clube, redesenha a vitrine para garantir que apenas produtos ativos apareçam
    if (abaId === 'aba-clube' && typeof renderizarVitrineClube === 'function') {
        renderizarVitrineClube();
    }
    
    // Rola suavemente pro topo para o cliente não ficar perdido
    window.scrollTo({ top: 0, behavior: 'smooth' });
};

// ==========================================
// 🎁 SISTEMA DO CLUBE ICESOFT (LOGIN E PERFIL COM 2FA)
// ==========================================
async function iniciarLoginCliente() {
    const clienteSalvo = localStorage.getItem('icesoft_cliente');
    
    if (clienteSalvo) {
        if (confirm("Você já está logado! Deseja sair da sua conta?")) {
            localStorage.removeItem('icesoft_cliente');
            localStorage.removeItem('icesoft_cliente_token');
            atualizarInterfaceLogin(null);
        }
        return;
    }

    const telefoneBruto = prompt("📱 Digite seu WhatsApp com DDD para entrar no Clube Icesoft:");
    if (!telefoneBruto) return;

    const telefoneFormatado = padronizarTelefone(telefoneBruto);
    const nomeTopo = document.getElementById('nome-cliente-topo');

    try {
        if (nomeTopo) nomeTopo.innerText = 'Enviando código...';

        // 1. SOLICITA O CÓDIGO VIA WHATSAPP (Avisa o servidor)
        const resCodigo = await fetch(`${API_URL}/clientes/solicitar-codigo`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ telefone: telefoneFormatado })
        });

        const dataCodigo = await resCodigo.json();

        // Se o seu servidor do Zap estiver desligado, ele avisa
        if (!resCodigo.ok || !dataCodigo.sucesso) {
            alert(`⚠️ ${dataCodigo.erro || "Não foi possível enviar o código. Verifique se o robô do WhatsApp está ativo."}`);
            if (nomeTopo) nomeTopo.innerText = 'Fazer Login';
            return;
        }

        // 2. PEDE O CÓDIGO AO CLIENTE
        const codigoDigitado = prompt(`💬 Um código de 6 dígitos foi enviado no WhatsApp para o número ${telefoneFormatado}.\n\nDigite o código de acesso abaixo:`);
        
        if (!codigoDigitado || codigoDigitado.trim() === '') {
            alert("⚠️ Acesso cancelado. O código de segurança é obrigatório.");
            if (nomeTopo) nomeTopo.innerText = 'Fazer Login';
            return;
        }

        if (nomeTopo) nomeTopo.innerText = 'Autenticando...';

        // 3. TENTA FAZER LOGIN ENVIANDO O CÓDIGO COMO SENHA
        let res = await fetch(`${API_URL}/clientes/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ telefone: telefoneFormatado, nome: "", codigo: codigoDigitado.trim() })
        });

        let data = await res.json();

        if (data.sucesso) {
            // Se for cliente novo, pede o nome
            if (data.cliente.nome === 'Cliente VIP' || data.cliente.nome.trim() === '') {
                const nomeDigitado = prompt("✅ Código verificado!\nÉ a sua primeira vez aqui, digite seu nome completo:");
                
                if (!nomeDigitado || nomeDigitado.trim() === '') {
                    alert("⚠️ O nome é obrigatório para criar a sua carteirinha de pontos.");
                    if (nomeTopo) nomeTopo.innerText = 'Fazer Login';
                    return;
                }

                // Manda o nome de volta pro servidor atualizar (mandamos o código junto para ele deixar passar)
                res = await fetch(`${API_URL}/clientes/login`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ telefone: telefoneFormatado, nome: nomeDigitado, codigo: codigoDigitado.trim() })
                });
                data = await res.json();
            }

            // Sucesso Total: Guarda a carteirinha e o crachá blindado de 30 dias!
            localStorage.setItem('icesoft_cliente', JSON.stringify(data.cliente));
            if (data.token_cliente) {
                localStorage.setItem('icesoft_cliente_token', data.token_cliente);
            }
            alert(`🎉 Autenticado com sucesso! Bem-vindo(a) ao Clube, ${data.cliente.nome}!`);
            atualizarInterfaceLogin(data.cliente);
        } else {
            alert(`⚠️ ${data.erro || "Código incorreto ou expirado. Tente novamente."}`);
            if (nomeTopo) nomeTopo.innerText = 'Fazer Login';
        }
    } catch (e) {
        alert("🔌 Erro de conexão ao tentar fazer login.");
        if (nomeTopo) nomeTopo.innerText = 'Fazer Login';
    }
}

// Essa função troca as peças da tela dependendo se o cliente está logado ou não
async function atualizarInterfaceLogin(cliente) {
    const nomeTopo = document.getElementById('nome-cliente-topo');
    const telaLoginClube = document.getElementById('tela-login-clube');
    const areaClubeLogado = document.getElementById('area-clube-logado');

    if (cliente) {
        // 1. Atualiza o Topo da Aba Início (Coloca o nome dele)
        if (nomeTopo) nomeTopo.innerText = cliente.nome;

        // 2. Esconde o painel deslogado e mostra o Painel VIP do Cliente
        if (telaLoginClube) telaLoginClube.style.display = 'none';
        if (areaClubeLogado) {
            areaClubeLogado.style.display = 'block';
            areaClubeLogado.innerHTML = `<p style="text-align: center; color: #888; padding: 20px;">⏳ Carregando seus benefícios...</p>`;

            // Busca o histórico real de pedidos e o saldo atualizado de pontos direto do servidor
            let comprasValidas = [];
            const telFormatado = padronizarTelefone(cliente.telefone || '');
            try {
                const headersCli = obterHeadersCliente();
                const [resVendas, resSaldo] = await Promise.all([
                    fetch(`${API_URL}/vendas/cliente/${encodeURIComponent(telFormatado)}`, { headers: headersCli }),
                    fetch(`${API_URL}/clientes/saldo/${encodeURIComponent(telFormatado)}`, { headers: headersCli })
                ]);

                // Se for sessão antiga sem token ou vencida, pede novo login 2FA com segurança
                if (resSaldo.status === 401 || resSaldo.status === 403) {
                    localStorage.removeItem('icesoft_cliente');
                    localStorage.removeItem('icesoft_cliente_token');
                    atualizarInterfaceLogin(null);
                    return;
                }

                const todasCompras = await resVendas.json();
                if (Array.isArray(todasCompras)) {
                    comprasValidas = todasCompras.filter(c => !String(c.status || '').toLowerCase().includes('cancelad') && c.status !== 'Aguardando Pagamento');
                }
                if (resSaldo.ok) {
                    const dadosSaldo = await resSaldo.json();
                    if (dadosSaldo.pontos_acumulados !== undefined) {
                        cliente.pontos_acumulados = Number(dadosSaldo.pontos_acumulados) || 0;
                        localStorage.setItem('icesoft_cliente', JSON.stringify(cliente));
                    }
                }
            } catch (e) {
                console.log("Erro ao sincronizar histórico e saldo:", e);
            }

            const metaPontos = window.metaFidelidadeGlobal || 5;
            const minPonto = Number(window.minimoParaGanharPontoGlobal) || 30;
            const minResgate = Number(window.minimoParaResgatarGlobal) || 30;
            const valorPremio = valorPremioFidelidadeGlobal || 15;

            // Matemática real do Cartão Fidelidade (apenas pedidos >= minPonto, idêntico ao CRM)
            const comprasQuePontuam = comprasValidas.filter(c => Number(c.valor_total) >= minPonto);
            const totalPedidos = comprasQuePontuam.length;
            const pontosNaCartela = totalPedidos % metaPontos;
            const premiosGanhos = Math.floor(totalPedidos / metaPontos);
            const premiosUsados = comprasValidas.filter(v => (v.observacoes && v.observacoes.includes('FIDELIDADE_VIP')) || v.cupom_usado === 'FIDELIDADE_VIP').length;
            let premiosDisponiveis = premiosGanhos - premiosUsados;
            if (premiosDisponiveis < 0) premiosDisponiveis = 0;

            // Efeito do Progresso Dotado: cartela de 6 selos com o 1º selo de boas-vindas já carimbado!
            const metaExibicao = metaPontos + 1;
            const selosExibidos = pontosNaCartela + 1;
            const porcentagemAtual = (selosExibidos / metaExibicao) * 100;
            const pontosProdutosTotais = Number(cliente.pontos_acumulados) || 0;

            let tipoTexto = (tipoFidelidadeGlobal === 'Desconto em %' || tipoFidelidadeGlobal === 'porcentagem' || tipoFidelidadeGlobal === '%') ? 'porcentagem' : 'fixo';
            let textoPremios = tipoTexto === 'porcentagem' ? `${valorPremio}% OFF` : `R$ ${Number(valorPremio).toFixed(2).replace('.', ',')} de Desconto`;

            let htmlPremioAlerta = '';
            if (premiosDisponiveis > 0) {
                htmlPremioAlerta = `
                    <div style="background: linear-gradient(135deg, #fffbeb, #fff8e1); border: 2px solid #ffb300; padding: 16px; border-radius: 14px; margin-bottom: 20px; text-align: center; box-shadow: 0 4px 12px rgba(255, 152, 0, 0.15);">
                        <strong style="color: #e65100; font-size: 1.1rem; display: block;">🎉 Você tem ${premiosDisponiveis} desconto(s) de ${textoPremios} liberado(s)!</strong>
                        <p style="font-size: 0.85rem; color: #555; margin: 6px 0 12px 0;">Adicione pelo menos R$ ${Number(minResgate).toFixed(2).replace('.', ',')} no carrinho e clique em <strong>"Resgatar Prêmio Agora"</strong> na tela de pagamento!</p>
                        <button onclick="mudarAba('aba-cardapio', document.querySelectorAll('.bottom-nav .nav-item')[0])" style="background: #FF9800; color: white; border: none; padding: 10px 20px; border-radius: 25px; font-weight: bold; font-size: 0.9rem; cursor: pointer;">Ir para o Cardápio Usar ➔</button>
                    </div>
                `;
            }

            // Desenha as bolinhas (selos) da Cartela Fidelidade (1º selo presente de boas-vindas)
            let bolinhasHtml = '';
            for (let i = 1; i <= metaExibicao; i++) {
                const ehPresente = (i === 1);
                const conquistado = i <= selosExibidos;
                bolinhasHtml += `
                    <div title="${ehPresente ? '1º selo presente de boas-vindas!' : 'Selo ' + i}" style="width: 42px; height: 42px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 0.95rem; ${ehPresente ? 'background: linear-gradient(135deg, #f59e0b, #ea580c); color: white; box-shadow: 0 3px 8px rgba(245,158,11,0.35);' : (conquistado ? 'background: #10b981; color: white; box-shadow: 0 3px 8px rgba(16,185,129,0.3);' : 'background: #f4f7f6; color: #94a3b8; border: 2px dashed #cbd5e1;')}">
                        ${ehPresente ? '🎁' : (conquistado ? '✓' : i)}
                    </div>
                `;
            }

            areaClubeLogado.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                    <div>
                        <span style="font-size: 0.8rem; color: #777;">Olá, membro VIP</span>
                        <h2 style="margin: 0; color: #333; font-size: 1.3rem;">${cliente.nome} 👋</h2>
                    </div>
                    <button onclick="iniciarLoginCliente()" style="background: #fff0f4; color: #e91e63; border: 1px solid #ffb3c6; padding: 8px 14px; border-radius: 10px; font-weight: bold; cursor: pointer; font-size: 0.8rem;">Sair</button>
                </div>

                ${htmlPremioAlerta}

                <!-- BENEFÍCIO 1: CARTÃO FIDELIDADE (SELos DE COMPRA) -->
                <div style="background: white; padding: 20px; border-radius: 16px; box-shadow: 0 4px 15px rgba(0,0,0,0.05); border: 1px solid #ffe082; border-top: 5px solid #FF9800; margin-bottom: 20px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <div>
                            <strong style="color: #333; font-size: 1.05rem; display: block;">⭐ Benefício 1: Cartão Fidelidade</strong>
                            <span style="font-size: 0.8rem; color: #f57f17; font-weight: 700;">Prêmio: ${textoPremios}</span>
                        </div>
                        <span style="background: #fff3e0; color: #e65100; border: 1px solid #ffe082; padding: 4px 10px; border-radius: 20px; font-size: 0.85rem; font-weight: 800;">
                            ${selosExibidos} / ${metaExibicao} selos
                        </span>
                    </div>

                    <!-- Bolinhas dos Selos -->
                    <div style="display: flex; justify-content: space-around; align-items: center; margin: 18px 0; flex-wrap: wrap; gap: 8px;">
                        ${bolinhasHtml}
                    </div>

                    <div style="background: #f0f0f0; border-radius: 10px; height: 10px; width: 100%; overflow: hidden; margin-bottom: 12px;">
                        <div style="background: #4CAF50; height: 100%; width: ${porcentagemAtual}%; transition: 1s ease-in-out;"></div>
                    </div>

                    <p style="font-size: 0.88rem; color: #555; text-align: center; margin: 0 0 12px 0;">
                        ${metaPontos - pontosNaCartela === 1 
                            ? `🎉 Falta apenas <strong>1 pedido</strong> (mín. R$ ${Number(minPonto).toFixed(2).replace('.', ',')}) para ganhar <strong>${textoPremios}</strong>!` 
                            : `Faltam <strong>${metaPontos - pontosNaCartela} pedidos</strong> (mín. R$ ${Number(minPonto).toFixed(2).replace('.', ',')}) para liberar seu desconto!`}
                    </p>

                    <div style="background: #fffdf5; border: 1px dashed #ffe082; padding: 12px; border-radius: 10px; font-size: 0.8rem; color: #666; line-height: 1.5;">
                        <strong style="color: #e65100; display: block; margin-bottom: 4px;">📌 Como funciona e como usar:</strong>
                        • Cada pedido finalizado a partir de <strong>R$ ${Number(minPonto).toFixed(2).replace('.', ',')}</strong> ganha <strong>1 selo</strong>.<br>
                        • Ao juntar <strong>${metaPontos} selos</strong>, você ganha <strong>${textoPremios}</strong>.<br>
                        • Para usar: monte um pedido de no mínimo <strong>R$ ${Number(minResgate).toFixed(2).replace('.', ',')}</strong> e, na etapa de pagamento, clique no botão laranja <em>"Resgatar Prêmio Agora"</em>!
                    </div>
                </div>

                <!-- BENEFÍCIO 2: CARTEIRA DE PONTOS (TROCA POR PRODUTOS) -->
                <div style="background: white; padding: 20px; border-radius: 16px; box-shadow: 0 4px 15px rgba(0,0,0,0.05); border: 1px solid #b2ebf2; border-top: 5px solid #00bcd4;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <div style="display: flex; align-items: center; gap: 10px;">
                            <span class="material-symbols-outlined" style="color: #00bcd4; font-size: 2.2rem;">redeem</span>
                            <div>
                                <strong style="color: #333; font-size: 1.05rem; display: block;">🍦 Benefício 2: Pontos de Produtos</strong>
                                <span style="color: #00838f; font-size: 0.8rem; font-weight: 700;">Troque por produtos grátis do cardápio</span>
                            </div>
                        </div>
                        <div style="text-align: right; background: #e0f7fa; padding: 6px 12px; border-radius: 12px; border: 1px solid #b2ebf2;">
                            <strong style="color: #00838f; font-size: 1.4rem; display: block; line-height: 1;">${pontosProdutosTotais}</strong>
                            <span style="color: #00acc1; font-size: 0.7rem; font-weight: bold;">pts disponíveis</span>
                        </div>
                    </div>

                    <div style="background: #f0fdfa; border: 1px dashed #b2ebf2; padding: 12px; border-radius: 10px; font-size: 0.8rem; color: #555; line-height: 1.5;">
                        <strong style="color: #00838f; display: block; margin-bottom: 4px;">📌 Como ganhar e como trocar:</strong>
                        • <strong>Como ganhar:</strong> Comprando produtos do cardápio que possuem a etiqueta azul <span style="background: #00bcd4; color: white; font-size: 0.65rem; font-weight: bold; padding: 2px 5px; border-radius: 4px;">+ X pts</span>.<br>
                        • <strong>Como trocar:</strong> Veja na lista abaixo os produtos disponíveis para troca! Basta clicar no produto desejado e apertar o botão azul <em>"🎁 Trocar meus pontos"</em>!
                    </div>
                </div>
            `;
        }

        // 3. Preenche automaticamente o Checkout para o cliente não precisar digitar os dados de novo
        const inputNomeCheckout = document.getElementById('cliente-nome');
        const inputTelCheckout = document.getElementById('cliente-telefone');
        if (inputNomeCheckout) inputNomeCheckout.value = cliente.nome;
        if (inputTelCheckout) inputTelCheckout.value = cliente.telefone;

        // 4. Atualiza a vitrine de produtos de troca na aba Clube com o saldo do cliente
        renderizarVitrineClube();

        // 5. Aciona o radar de histórico silenciosamente
        buscarDadosClienteCRM(cliente.telefone);

    } else {
        // Se o usuário clicou em Sair da Conta (Limpa tudo)
        if (nomeTopo) nomeTopo.innerText = 'Fazer Login';
        if (telaLoginClube) telaLoginClube.style.display = 'block';
        if (areaClubeLogado) areaClubeLogado.style.display = 'none';
        
        // Limpa o checkout
        const inputNomeCheckout = document.getElementById('cliente-nome');
        const inputTelCheckout = document.getElementById('cliente-telefone');
        if (inputNomeCheckout) inputNomeCheckout.value = '';
        if (inputTelCheckout) inputTelCheckout.value = '';

        // Atualiza a vitrine de produtos de troca no modo visitante
        renderizarVitrineClube();
    }
}

// 🎁 NOVA FUNÇÃO: Desenha todos os produtos que podem ser trocados por pontos direto na aba Clube!
function renderizarVitrineClube() {
    const container = document.getElementById('vitrine-troca-clube');
    if (!container) return;

    // Pega apenas as categorias que estão ativas e liberadas neste horário no cardápio
    const categoriasAtivas = obterOrdemDasCategorias(produtosDaNuvem || []);

    const produtosResgataveis = (produtosDaNuvem || []).filter(p => {
        // 1. Precisa ter pontos de resgate configurados
        if (!(Number(p.pontos_resgate) > 0)) return false;

        // 2. Precisa estar ativo e com estoque disponível
        if (p.ativo === false || p.ativo === 'false' || p.ativo === 0) return false;
        if ((p.controlar_estoque === true || p.controlar_estoque === 'true') && (Number(p.estoque) || 0) <= 0) return false;

        // 3. Precisa pertencer a uma categoria que esteja visível/ativa no cardápio
        let catPrincipal = (p.categoria && p.categoria !== 'null') ? p.categoria : 'Diversos';
        let categoriaLiberada = categoriasAtivas.includes(catPrincipal);

        if (!categoriaLiberada && p.categorias_adicionais) {
            try {
                let extras = typeof p.categorias_adicionais === 'string' ? JSON.parse(p.categorias_adicionais) : p.categorias_adicionais;
                if (Array.isArray(extras) && extras.some(ext => categoriasAtivas.includes(ext))) {
                    categoriaLiberada = true;
                }
            } catch (e) {}
        }

        return categoriaLiberada;
    });

    if (produtosResgataveis.length === 0) {
        container.innerHTML = '';
        return;
    }

    let saldoCliente = 0;
    let isLogado = false;
    try {
        const salvo = localStorage.getItem('icesoft_cliente');
        if (salvo) {
            const cli = JSON.parse(salvo);
            saldoCliente = Number(cli.pontos_acumulados) || 0;
            isLogado = true;
        }
    } catch (e) {}

    // Ordena do menor custo em pontos para o maior (facilita o cliente ver o que está mais perto de alcançar)
    produtosResgataveis.sort((a, b) => Number(a.pontos_resgate) - Number(b.pontos_resgate));

    let cardsHtml = produtosResgataveis.map(p => {
        const custoPts = Number(p.pontos_resgate);
        const taxaExtra = Number(p.resgate_dinheiro) || 0;
        const txtCusto = taxaExtra > 0 ? `${custoPts} pts + R$ ${taxaExtra.toFixed(2).replace('.', ',')}` : `${custoPts} pontos`;
        const podeResgatar = isLogado && saldoCliente >= custoPts;

        const imgHtml = p.imagem_url
            ? `<img src="${p.imagem_url}" loading="lazy" style="width: 75px; height: 75px; border-radius: 10px; object-fit: cover; flex-shrink: 0;">`
            : `<div style="width: 75px; height: 75px; border-radius: 10px; background: #e0f7fa; display: flex; align-items: center; justify-content: center; font-size: 2rem; flex-shrink: 0;">${p.emoji || '🍦'}</div>`;

        let statusBotao = '';
        if (podeResgatar) {
            statusBotao = `<span style="background: #25D366; color: white; font-size: 0.78rem; font-weight: 800; padding: 6px 12px; border-radius: 20px; display: inline-block;">🔓 Resgatar Agora!</span>`;
        } else if (isLogado) {
            let faltam = custoPts - saldoCliente;
            statusBotao = `<span style="background: #f0f2f5; color: #666; font-size: 0.75rem; font-weight: 700; padding: 5px 10px; border-radius: 20px; display: inline-block;">Faltam ${faltam} pts</span>`;
        } else {
            statusBotao = `<span style="background: #e0f7fa; color: #00838f; font-size: 0.75rem; font-weight: 700; padding: 5px 10px; border-radius: 20px; display: inline-block;">Ver produto ➔</span>`;
        }

        return `
            <div onclick="verificarAdicao(${p.id})" style="background: white; border: 1px solid ${podeResgatar ? '#25D366' : '#e0e0e0'}; border-radius: 12px; padding: 12px; display: flex; align-items: center; gap: 12px; cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,0.03);">
                ${imgHtml}
                <div style="flex: 1; min-width: 0;">
                    <strong style="color: #333; font-size: 0.95rem; display: block; margin-bottom: 3px;">${p.nome}</strong>
                    <div style="color: #00838f; font-weight: 800; font-size: 0.85rem; margin-bottom: 6px;">⭐ Troque por: ${txtCusto}</div>
                    ${statusBotao}
                </div>
            </div>
        `;
    }).join('');

    container.innerHTML = `
        <div style="background: #ffffff; padding: 18px; border-radius: 16px; border: 1px solid #eee; box-shadow: 0 4px 15px rgba(0,0,0,0.03);">
            <h3 style="margin: 0 0 5px 0; color: #00838f; font-size: 1.05rem; display: flex; align-items: center; gap: 6px;">
                🎁 Catálogo de Produtos para Trocar com Pontos
            </h3>
            <p style="margin: 0 0 15px 0; color: #777; font-size: 0.82rem;">
                Toque em qualquer produto abaixo para escolher seus complementos e trocar pelos seus pontos acumulados:
            </p>
            <div style="display: flex; flex-direction: column; gap: 10px;">
                ${cardsHtml}
            </div>
        </div>
    `;
}

// ==========================================
// INICIALIZADOR: VERIFICA SE JÁ ESTÁ LOGADO
// ==========================================
// Isso roda automaticamente quando a página carrega
window.addEventListener('DOMContentLoaded', () => {
    const clienteSalvo = localStorage.getItem('icesoft_cliente');
    if (clienteSalvo) {
        try {
            const cliente = JSON.parse(clienteSalvo);
            atualizarInterfaceLogin(cliente);
        } catch(e) {}
    }
});

// ==========================================
// 🚀 HUB DE PROMOÇÕES (CARROSSÉIS DA ABA INÍCIO)
// ==========================================

// 1. CARROSSEL DE BANNERS PROMOCIONAIS
function renderizarBanners(listaBanners) {
    const secao = document.getElementById('secao-banners-promo');
    const carrossel = document.getElementById('carrossel-imagens-promocionais');
    if (!secao || !carrossel) return;

    if (!listaBanners || listaBanners.length === 0) {
        secao.style.display = 'none';
        return;
    }

    // 👇 A MÁGICA: O filtro de Inteligência que respeita a chavinha de "Ativo/Inativo"
    const bannersAtivos = listaBanners.filter(banner => {
        // Se for do jeito antigo (só o link), considera ativo para não sumir o que já existia
        if (typeof banner === 'string') return true; 
        // Se for do jeito novo (objeto), verifica se a chavinha "ativo" está ligada lá no painel
        return banner.ativo === true; 
    }).map(banner => {
        // Extrai apenas o link da imagem para desenhar na tela
        return typeof banner === 'string' ? banner : banner.url;
    });

    // Se depois de filtrar não sobrar nenhum banner ligado, esconde a seção para não ficar um buraco vazio
    if (bannersAtivos.length === 0) {
        secao.style.display = 'none';
        return;
    }

    secao.style.display = 'block';
    carrossel.innerHTML = '';
    
    // CSS Embutido só para os banners
    carrossel.style.cssText = "display: flex; gap: 15px; overflow-x: auto; padding-bottom: 15px; scroll-behavior: smooth; scroll-snap-type: x mandatory;";

    bannersAtivos.forEach(url => {
        carrossel.innerHTML += `
            <div style="flex: 0 0 85%; scroll-snap-align: center; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 10px rgba(0,0,0,0.1);">
                <!-- 🚀 Correção aqui: Trocamos height: 160px; object-fit: cover; por height: auto; -->
                <img src="${url}" style="width: 100%; height: auto; display: block;">
            </div>
        `;
    });
}

// 2. CARROSSEL DE MAIS VENDIDOS (RANKING TOP 6)
function renderizarRankingMaisVendidos(nomesDoRanking) {
    const secao = document.getElementById('secao-mais-vendidos');
    const carrossel = document.getElementById('carrossel-produtos-ranking');
    if (!secao || !carrossel) return;

    if (!nomesDoRanking || nomesDoRanking.length === 0) {
        secao.style.display = 'none';
        return;
    }

    // Procura os produtos reais batendo o nome com o ranking que veio do banco
    let produtosTop = [];
    nomesDoRanking.forEach(itemRanking => {
        // Verifica se o item existe e tem um nome válido antes de comparar
        if (itemRanking && itemRanking.nome) {
            const prod = produtosDaNuvem.find(p => p.nome.toLowerCase() === itemRanking.nome.toLowerCase());
            if (prod && produtosTop.length < 6) produtosTop.push(prod); // Pega só os 6 primeiros
        }
    });

    if (produtosTop.length === 0) {
        secao.style.display = 'none';
        return;
    }

    secao.style.display = 'block';
    carrossel.innerHTML = '';

    produtosTop.forEach((p, index) => {
        const badgeTop = `<div style="position: absolute; top: -8px; left: -8px; background: #ff9800; color: white; width: 28px; height: 28px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 0.85rem; box-shadow: 0 2px 5px rgba(255,152,0,0.4); z-index: 10;">#${index + 1}</div>`;
        const visualProduto = p.imagem_url 
            ? `<div style="position: relative;">${badgeTop}<img src="${p.imagem_url}" loading="lazy" style="width: 100%; height: 110px; object-fit: cover; border-radius: 10px; margin-bottom: 10px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);"></div>`
            : `<div style="position: relative;">${badgeTop}<div style="font-size: 3.5rem; text-align: center; margin-bottom: 10px; height: 110px; display: flex; align-items: center; justify-content: center; background: #f8f9fa; border-radius: 10px;">${p.emoji || '🍦'}</div></div>`;

        // 👇 A MÁGICA: Promoções de Preço Riscado no Top 6
        let precoHtml = `<div class="preco" style="color: var(--cor-primaria); font-weight: bold; font-size: 1.1rem;">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</div>`;
        
        if (isPromocaoAtivaAgora(p)) {
            let precoComDesconto = Number(p.preco);
            if (p.tipo_promocao === 'porcentagem') {
                precoComDesconto -= precoComDesconto * (Number(p.valor_promocao) / 100);
            } else if (p.tipo_promocao === 'fixo') {
                precoComDesconto -= Number(p.valor_promocao);
            }
            if (precoComDesconto < 0) precoComDesconto = 0;
            
            precoHtml = `
                <div style="display: flex; flex-direction: column; align-items: flex-start; margin-bottom: 5px;">
                    <span style="text-decoration: line-through; color: #999; font-size: 0.8rem; margin-bottom: -2px;">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</span>
                    <strong class="preco" style="color: #25D366; font-size: 1.1rem;">R$ ${precoComDesconto.toFixed(2).replace('.', ',')}</strong>
                </div>
            `;
        }

        // 👇 A MÁGICA: Exibição dos pontos do Clube exatamente igual ao Cardápio
        let badgePontos = '';
        if (p.pontos_ganhos > 0) {
            badgePontos += `<span style="background: #fff8e1; color: #f57f17; font-size: 0.65rem; font-weight: 800; padding: 2px 6px; border-radius: 12px; border: 1px solid #ffe082;">🎁 +${p.pontos_ganhos} pts</span>`;
        }
        if (p.pontos_resgate > 0) {
            let txtResgate = p.resgate_dinheiro > 0 ? `${p.pontos_resgate} pts + R$ ${Number(p.resgate_dinheiro).toFixed(2).replace('.', ',')}` : `${p.pontos_resgate} pts`;
            badgePontos += `<span style="background: #e0f7fa; color: #00838f; font-size: 0.65rem; font-weight: 800; padding: 2px 6px; border-radius: 12px; border: 1px solid #b2ebf2;">⭐ Resgate: ${txtResgate}</span>`;
        }
        if (badgePontos !== '') {
            precoHtml += `<div style="margin-top: 4px; display: flex; flex-wrap: wrap; gap: 4px;">${badgePontos}</div>`;
        }

        carrossel.innerHTML += `
            <div class="card-destaque" onclick="verificarAdicao(${p.id})" style="display: flex; flex-direction: column; justify-content: space-between;">
                ${visualProduto}
                <div>
                    <h4 style="margin: 0 0 5px 0; font-size: 0.95rem;">${p.nome}</h4>
                    ${precoHtml}
                </div>
                <button class="btn-add-destaque" style="background: #ff9800; border-radius: 30px;">+ Quero esse</button>
            </div>
        `;
    });
}

// 3. CARROSSEL DE RECOMPENSAS EXCLUSIVO (AZUL)
function renderizarRecompensas(produtos, idsRecompensas) {
    const secao = document.getElementById('secao-recompensas');
    const carrossel = document.getElementById('carrossel-produtos-recompensas');
    if (!secao || !carrossel) return;

    if (!idsRecompensas || idsRecompensas.length === 0) {
        secao.style.display = 'none';
        return;
    }

    const idsSeguros = idsRecompensas.map(id => Number(id));
    const produtosRecompensa = produtos.filter(p => idsSeguros.includes(Number(p.id)) && p.pontos_resgate > 0);

    if (produtosRecompensa.length === 0) {
        secao.style.display = 'none';
        return;
    }

    secao.style.display = 'block';
    carrossel.innerHTML = '';

    produtosRecompensa.forEach(p => {
        let txtExtra = p.resgate_dinheiro > 0 ? ` + R$ ${Number(p.resgate_dinheiro).toFixed(2).replace('.', ',')}` : '';
        
        const visualProduto = p.imagem_url 
            ? `<div><img src="${p.imagem_url}" loading="lazy" style="width: 100%; height: 90px; object-fit: cover; border-radius: 8px; margin-bottom: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);"></div>`
            : `<div><div style="font-size: 3rem; text-align: center; margin-bottom: 8px; height: 90px; display: flex; align-items: center; justify-content: center; background: #fff; border-radius: 8px;">${p.emoji || '🍦'}</div></div>`;

        carrossel.innerHTML += `
            <div onclick="verificarAdicao(${p.id})" style="flex: 0 0 140px; background: #e0f7fa; border-radius: 12px; padding: 12px; box-shadow: 0 4px 10px rgba(0,0,0,0.05); border: 1px solid #b2ebf2; display: flex; flex-direction: column; justify-content: space-between; cursor: pointer; scroll-snap-align: start;">
                ${visualProduto}
                <div>
                    <h4 style="margin: 0 0 5px 0; font-size: 0.85rem; color: #00838f; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.2;">${p.nome}</h4>
                    <div style="color: #00acc1; font-weight: 800; font-size: 0.95rem; display: flex; align-items: center; gap: 4px;">
                        <span class="material-symbols-outlined" style="font-size: 1rem;">stars</span> ${p.pontos_resgate} pts${txtExtra}
                    </div>
                </div>
            </div>
        `;
    });
}

// ==========================================
// ⭐ SISTEMA DE AVALIAÇÕES E FEEDBACK
// ==========================================
let notaCardapio = 0;
let notaPedido = 0;

function abrirModalAvaliacao() {
    document.getElementById('modal-avaliacao').style.display = 'flex';
    document.body.style.overflow = 'hidden';
    
    // Reseta o modal sempre que abrir
    notaCardapio = 0;
    notaPedido = 0;
    document.getElementById('obs-avaliacao').value = '';
    marcarEstrela('cardapio', 0);
    marcarEstrela('pedido', 0);
    
    // Sensor do funil (Opcional)
    registrarEventoFunil('Abriu Avaliação');
}

function fecharModalAvaliacao() {
    document.getElementById('modal-avaliacao').style.display = 'none';
    document.body.style.overflow = 'auto';
}

function marcarEstrela(categoria, nota) {
    if (categoria === 'cardapio') notaCardapio = nota;
    if (categoria === 'pedido') notaPedido = nota;

    const container = document.getElementById(`estrelas-${categoria}`);
    const estrelas = container.querySelectorAll('span');

    // Preenche de dourado até a estrela clicada
    estrelas.forEach((estrela, index) => {
        if (index < nota) {
            estrela.classList.add('ativa');
        } else {
            estrela.classList.remove('ativa');
        }
    });
}

async function enviarAvaliacao() {
    if (notaCardapio === 0 || notaPedido === 0) {
        alert("⚠️ Por favor, dê uma nota de 1 a 5 estrelas em ambas as categorias para nos ajudar!");
        return;
    }

    const obs = document.getElementById('obs-avaliacao').value.trim();
    const btn = document.getElementById('btn-enviar-avaliacao');
    btn.innerText = "⏳ Enviando Avaliação...";
    btn.disabled = true;

    try {
        // Envia para o Backend (A API receberá e processará os dados)
        await fetch(`${API_URL}/avaliacoes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                pedido_id: rastreioPedidoId,
                telefone: rastreioTelefoneCliente,
                nota_cardapio: notaCardapio,
                nota_pedido: notaPedido,
                observacao: obs
            })
        });
    } catch(e) {
        console.log("Falha silenciosa ao enviar a avaliação, interface do cliente não trava.");
    }

    // 👉 NOVA LÓGICA: Salvar no celular que este pedido já foi avaliado
    if (rastreioPedidoId) {
        let avaliados = JSON.parse(localStorage.getItem('icesoft_pedidos_avaliados') || '[]');
        if (!avaliados.includes(rastreioPedidoId)) {
            avaliados.push(rastreioPedidoId);
            localStorage.setItem('icesoft_pedidos_avaliados', JSON.stringify(avaliados));
        }
    }

    // Sucesso Visual
    btn.innerText = "✅ Muito Obrigado!";
    btn.style.background = "#25D366";
    
    registrarEventoFunil('Enviou Avaliação', `C:${notaCardapio} P:${notaPedido}`);

    setTimeout(() => {
        fecharModalAvaliacao();
        // Volta o botão para o estado original caso ele abra depois de novo
        btn.innerText = "Enviar Avaliação";
        btn.style.background = "var(--cor-primaria)";
        btn.disabled = false;
        
        // Esconde o botão da tela de rastreio para não pedir duas vezes
        const btnAvaliarExterno = document.getElementById('btn-avaliar-pedido');
        if (btnAvaliarExterno) btnAvaliarExterno.style.display = 'none';
    }, 2000);
}

// ==========================================
// 💡 BANNER FLUTUANTE DE AVALIAÇÃO PENDENTE
// ==========================================
let idPedidoPendenteAvaliacao = null;

function verificarAvaliacaoPendente(ultimoPedido) {
    // Só cobramos avaliação se o último pedido chegou com sucesso (Entregue)
    if (!ultimoPedido || ultimoPedido.status !== 'Entregue') return;

    // Lê a memória do celular para ver se ele já avaliou ou ignorou este pedido
    let avaliados = JSON.parse(localStorage.getItem('icesoft_pedidos_avaliados') || '[]');

    // Se o pedido não está na lista de avaliados, a gente solta o banner!
    if (!avaliados.includes(ultimoPedido.id)) {
        idPedidoPendenteAvaliacao = ultimoPedido.id;
        
        // Garante que o sistema saiba de quem é o pedido caso ele decida avaliar
        rastreioTelefoneCliente = padronizarTelefone(document.getElementById('cliente-telefone').value || ultimoPedido.cliente_telefone || '');

        const banner = document.getElementById('banner-avaliacao-pendente');
        if (banner) banner.style.display = 'flex';
    }
}

function abrirAvaliacaoPendente() {
    // Informa pro sistema qual pedido antigo estamos avaliando agora
    rastreioPedidoId = idPedidoPendenteAvaliacao;
    
    // Esconde o banner flutuante
    document.getElementById('banner-avaliacao-pendente').style.display = 'none';
    
    // Abre as estrelinhas!
    abrirModalAvaliacao();
}

function ignorarAvaliacaoPendente() {
    // Pega a lista da memória do celular
    let avaliados = JSON.parse(localStorage.getItem('icesoft_pedidos_avaliados') || '[]');
    
    // Coloca o ID lá dentro para o sistema pensar que já foi resolvido
    if (idPedidoPendenteAvaliacao && !avaliados.includes(idPedidoPendenteAvaliacao)) {
        avaliados.push(idPedidoPendenteAvaliacao);
        localStorage.setItem('icesoft_pedidos_avaliados', JSON.stringify(avaliados));
    }

    // Fecha o banner e não enche mais o saco
    document.getElementById('banner-avaliacao-pendente').style.display = 'none';
}

// ==========================================
// 📦 MOTOR DE DESEMPACOTAMENTO DE COMBOS (CARDÁPIO DIGITAL MOBILE)
// ==========================================
function abrirModalCombo(produtoCombo, isEditing = false) {
    produtoEmSelecao = produtoCombo;
    
    if (isEditing) {
        escolhasAtuais = JSON.parse(JSON.stringify(carrinho[editandoIndex].escolhas || []));
        quantidadeModal = 1; 
        const seletorQtd = document.getElementById('seletor-quantidade-modal');
        if(seletorQtd) seletorQtd.style.display = 'none';
    } else {
        escolhasAtuais = [];
        quantidadeModal = 1; 
        editandoIndex = -1;
        const seletorQtd = document.getElementById('seletor-quantidade-modal');
        if(seletorQtd) seletorQtd.style.display = 'flex';
    }

    if(!isEditing) registrarEventoFunil('Visualizou Produto', produtoCombo.nome);

    if(document.getElementById('quantidade-modal-display')) {
        document.getElementById('quantidade-modal-display').innerText = quantidadeModal;
    }

    const topo = document.getElementById('detalhes-produto-topo');
    const visualTopo = produtoCombo.imagem_url
        ? `<div id="area-arraste" style="position: relative; margin: -20px -20px 15px -20px; width: calc(100% + 40px);">
               <div style="position: absolute; top: 12px; left: 50%; transform: translateX(-50%); width: 45px; height: 5px; background: rgba(255,255,255,0.9); border-radius: 10px; z-index: 10; box-shadow: 0 1px 3px rgba(0,0,0,0.3);"></div>
               <img src="${produtoCombo.imagem_url}" onclick="abrirFotoInteira(this.src)" style="width: 100%; height: 220px; object-fit: cover; border-top-left-radius: 25px; border-top-right-radius: 25px; display: block; background: #f8f9fa; cursor: pointer;">
           </div>`
        : `<div id="area-arraste" style="position: relative; font-size: 4rem; padding-top: 20px; padding-bottom: 10px; text-align: center;">
               <div style="position: absolute; top: 5px; left: 50%; transform: translateX(-50%); width: 45px; height: 5px; background: #ccc; border-radius: 10px; z-index: 10;"></div>
               ${produtoCombo.emoji || '📦'}
           </div>`;

    topo.innerHTML = `
        ${visualTopo}
        <h2 style="margin: 0; color: #333; font-size: 1.4rem; text-align: left;">📦 ${produtoCombo.nome}</h2>
        <p style="color: var(--cor-primaria, #e91e63); margin: 10px 0 0 0; font-weight: bold; font-size: 0.95rem; text-transform: uppercase;">Monte os itens do seu combo</p>
    `;

    const container = document.getElementById('container-grupos-opcoes');
    container.innerHTML = '';
    
    let comboItens = [];
    try { comboItens = typeof produtoCombo.combo_itens === 'string' ? JSON.parse(produtoCombo.combo_itens || '[]') : (produtoCombo.combo_itens || []); } catch(e) {}

    let indexGlobalGrupos = 0;

    comboItens.forEach((itemCombo, indexFilho) => {
        const produtoFilho = produtosDaNuvem.find(p => p.id === itemCombo.produto_id);
        if (!produtoFilho) return;

        for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
            const tituloItem = itemCombo.quantidade > 1 ? `${produtoFilho.nome} (${qtd} de${itemCombo.quantidade})` : produtoFilho.nome;
            
            container.innerHTML += `
                <div style="background: #fff3e0; border-left: 4px solid #ff9800; padding: 10px 15px; margin: 20px -20px 5px -20px; font-weight: bold; color: #e65100;">
                    ▶️ ${tituloItem.toUpperCase()}
                </div>
            `;

            if (!produtoFilho.grupos_ids || produtoFilho.grupos_ids.length === 0) {
                container.innerHTML += `<p style="color: #777; font-size: 0.85rem; font-style: italic; margin-top: 10px;">(Nenhum complemento para este item)</p>`;
                continue;
            }

            const gruposDoFilho = produtoFilho.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);

            gruposDoFilho.forEach((grupo) => {
                // 🔥 Sobe automaticamente os adicionais em promoção para o topo também nos Combos
                const itensAtivos = (grupo.itens || [])
                    .filter(item => item.ativo !== false)
                    .sort((a, b) => (b.em_promocao === true ? 1 : 0) - (a.em_promocao === true ? 1 : 0));
                if (itensAtivos.length === 0) return;
                
                const secaoId = `${indexFilho}_${qtd}_${grupo.id}`;
                const limiteAtual = obterLimiteDoGrupoNoProduto(grupo.id, produtoFilho);
                const minimoAtual = obterMinimoDoGrupoNoProduto(grupo.id, produtoFilho);

                let itensHtml = itensAtivos.map((item, idx) => {
                    let precoNormal = Number(item.preco) || 0;
                    const temPromo = item.em_promocao === true && item.preco_promocional !== undefined && item.preco_promocional !== null && !isNaN(Number(item.preco_promocional));
                    let precoSeguro = temPromo ? Number(item.preco_promocional) : precoNormal;
                    let nomeCompleto = item.nome.replace(/'/g, "\\'"); 
                    let identificador = `opc-${secaoId}-${idx}`;

                    const escolhaExistente = escolhasAtuais.find(e => e.nome === nomeCompleto && e.secaoId === secaoId);
                    const qtdExistente = escolhaExistente ? escolhaExistente.quantidade : 0;
                    const isChecked = qtdExistente > 0 ? 'checked' : '';

                    let tagHtml = '';
                    let nomeLimpoVisual = nomeCompleto;
                    const matchTag = nomeCompleto.match(/\[(.*?)\]/); 
                    if (matchTag) {
                        tagHtml += `<span class="tag-recomendacao">${matchTag[1]}</span>`;
                        nomeLimpoVisual = nomeCompleto.replace(/\[.*?\]/, '').trim(); 
                    }
                    const limiteItemRaw = Number(item.limite_max) || 0;
                    const limiteDoItem = (limiteItemRaw > 0) ? Math.min(limiteItemRaw, limiteAtual) : limiteAtual;

                    if (temPromo) {
                        let textoBadgePromo = '🔥 PROMO';
                        if (precoSeguro === 0) {
                            textoBadgePromo = '🔥 GRÁTIS HOJE';
                        } else if (precoNormal > 0 && precoSeguro < precoNormal) {
                            const pctOff = Math.round(((precoNormal - precoSeguro) / precoNormal) * 100);
                            if (pctOff >= 5) textoBadgePromo = `🔥 -${pctOff}% OFF`;
                        }
                        tagHtml += `<span class="badge-promo-adicional">${textoBadgePromo}</span>`;
                    } else if (topAdicionaisGlobais.includes(nomeLimpoVisual.trim())) {
                        tagHtml += `<span style="font-size: 0.65rem; background: #c4eed0; color: #0f5223; padding: 3px 8px; border-radius: 12px; font-weight: bold; border: 1px solid #8fcf9e; margin-left: 6px; vertical-align: middle;">🔥 Mais Pedido</span>`;
                    }

                    if (limiteItemRaw > 0 && limiteDoItem < limiteAtual) {
                        tagHtml += `<span style="font-size: 0.65rem; background: #fff7ed; color: #c2410c; padding: 3px 8px; border-radius: 999px; font-weight: 800; border: 1px solid #fed7aa; margin-left: 6px; vertical-align: middle;">Máx. ${limiteDoItem}x</span>`;
                    }

                    const imgThumb = item.imagem_url ? `<img src="${item.imagem_url}" onclick="event.stopPropagation(); abrirFotoInteira(this.src)" style="width: 48px; height: 48px; border-radius: 8px; object-fit: cover; border: ${temPromo ? '2px solid #fb7185' : '1px solid #eee'}; flex-shrink: 0;">` : ``; 

                    const precoVisualHtml = temPromo
                        ? `<div style="display: flex; align-items: center; gap: 6px;">
                               ${precoNormal > 0 ? `<span style="text-decoration: line-through; color: #94a3b8; font-size: 0.78rem; font-weight: 600;">+ ${precoNormal.toFixed(2).replace('.', ',')}</span>` : ''}
                               <span style="color: #10b981; font-size: 0.9rem; font-weight: 800;">${precoSeguro > 0 ? '+ ' + precoSeguro.toFixed(2).replace('.', ',') : 'Grátis!'}</span>
                           </div>`
                        : `<span style="color:#25D366; font-size:0.85rem; font-weight: 600;">${precoSeguro > 0 ? '+ R$ ' + precoSeguro.toFixed(2).replace('.', ',') : 'Grátis'}</span>`;

                    const nomePrecoHtml = `
                        <div style="display: flex; flex-direction: column; gap: 3px; justify-content: center;">
                            <div style="display: flex; align-items: center; flex-wrap: wrap;"><span style="font-weight:${temPromo ? '800' : '600'}; color:${temPromo ? '#9f1239' : '#333'};">${nomeLimpoVisual}</span>${tagHtml}</div>
                            ${precoVisualHtml}
                        </div>
                    `;

                    const classeCardPromo = temPromo ? 'item-opcional-card item-opcional-promo' : 'item-opcional-card';

                    if (limiteAtual === 1) { 
                        return `
                        <div class="${classeCardPromo}" onclick="toggleOpcionalCombo('${secaoId}', '${nomeCompleto}', ${precoSeguro}, '${identificador}', ${limiteAtual})" style="display:flex; justify-content:space-between; align-items:center; padding:12px; border-bottom:1px solid #eee; cursor:pointer;">
                            <div style="display:flex; align-items:center; gap:12px; flex: 1;">${imgThumb}${nomePrecoHtml}</div>
                            <div style="flex-shrink: 0; padding-left: 10px;"><input type="checkbox" id="${identificador}" ${isChecked} style="accent-color:var(--cor-primaria, #e91e63); pointer-events:none; flex-shrink: 0; width: 22px; height: 22px; margin: 0;"></div>
                        </div>`;
                    } else {
                        const displayBtnIni = qtdExistente > 0 ? 'none' : 'flex';
                        const displayControle = qtdExistente > 0 ? 'flex' : 'none';
                        return `
                        <div class="${classeCardPromo}" style="display:flex; justify-content:space-between; align-items:center; padding:12px; border-bottom:1px solid #eee;">
                            <div style="display:flex; align-items:center; gap:12px; flex: 1;">${imgThumb}${nomePrecoHtml}</div>
                            <div style="flex-shrink: 0; padding-left: 10px;">
                                <div id="btn-add-ini-${identificador}" onclick="alterarQtdOpcionalCombo('${secaoId}', '${nomeCompleto}', ${precoSeguro}, 1, '${identificador}', ${limiteAtual}, '${grupo.nome}')" style="background: ${temPromo ? '#e91e63' : '#f0f2f5'}; color: ${temPromo ? '#ffffff' : 'var(--cor-primaria, #e91e63)'}; border-radius: 8px; width: 36px; height: 36px; display: ${displayBtnIni}; justify-content: center; align-items: center; font-weight: bold; font-size: 1.5rem; cursor: pointer; border: 1px solid ${temPromo ? '#e91e63' : '#e0e0e0'};">+</div>
                                <div id="controle-qtd-${identificador}" style="display: ${displayControle}; align-items: center; background: #f4f7f6; border: 1px solid var(--cor-primaria, #e91e63); border-radius: 8px; padding: 2px;">
                                    <button onclick="alterarQtdOpcionalCombo('${secaoId}', '${nomeCompleto}', ${precoSeguro}, -1, '${identificador}', ${limiteAtual}, '${grupo.nome}')" style="background: none; border: none; font-size: 1.2rem; color: #555; cursor: pointer; width: 32px; height: 32px;">-</button>
                                    <span id="${identificador}" style="font-weight: bold; font-size: 1rem; color: #333; min-width: 24px; text-align: center;">${qtdExistente}</span>
                                    <button id="btn-mais-${identificador}" onclick="alterarQtdOpcionalCombo('${secaoId}', '${nomeCompleto}', ${precoSeguro}, 1, '${identificador}', ${limiteAtual}, '${grupo.nome}')" style="background: none; border: none; font-size: 1.2rem; color: var(--cor-primaria, #e91e63); cursor: pointer; width: 32px; height: 32px; opacity: ${qtdExistente >= limiteDoItem ? '0.35' : '1'}; transition: opacity 0.2s;">+</button>
                                </div>
                            </div>
                        </div>`;
                    }
                }).join('');

                const isObrigatorio = minimoAtual > 0;
                const textoObrigatorio = minimoAtual > 1
                    ? (minimoAtual === limiteAtual ? `Obrigatório (${minimoAtual})` : `Obrigatório (mín. ${minimoAtual})`)
                    : 'Obrigatório';
                const badgeObrigatorio = isObrigatorio ? `<span style="font-size:0.7rem; color: white; background: #f44336; padding:3px 8px; border-radius:10px; margin-left: 8px; font-weight: bold;">${textoObrigatorio}</span>` : `<span style="font-size:0.7rem; color: #666; background: #e0e0e0; padding:3px 8px; border-radius:10px; margin-left: 8px; font-weight: bold;">Opcional</span>`;
                const textoLimiteBadge = minimoAtual > 0 && minimoAtual !== limiteAtual
                    ? `Mín. ${minimoAtual} • Até ${limiteAtual}`
                    : (minimoAtual > 0 && minimoAtual === limiteAtual ? `Escolha ${minimoAtual}` : `Até ${limiteAtual}`);

                // 👇 INSERIDO O ID PARA O COMBO ("grupo-opcoes-secaoId")
                container.innerHTML += `<div id="grupo-opcoes-${secaoId}" style="margin-bottom:20px; margin-top: 15px; scroll-margin-top: 20px;"><div class="cabecalho-grupo" style="background:#fff; border: 1px solid #eee; padding:12px; border-radius:10px; display:flex; justify-content:space-between; align-items: center; box-shadow: 0 2px 5px rgba(0,0,0,0.02); transition: 0.3s;"><strong style="color:#333; font-size: 1.05rem; display: flex; align-items: center; flex-wrap: wrap;">${grupo.nome} ${badgeObrigatorio}</strong><span style="font-size:0.75rem; color: white; background: var(--cor-primaria, #e91e63); padding:4px 10px; border-radius:20px; font-weight: bold; flex-shrink: 0;">${textoLimiteBadge}</span></div>${itensHtml}</div>`;
                indexGlobalGrupos++;
            });
        }
    });

    atualizarPrecoDinamico();

    const btnAddNormal = document.getElementById('btn-adicionar-normal');
    if (btnAddNormal) {
        // Direciona o botão para salvar com a função do Combo!
        btnAddNormal.setAttribute('onclick', 'confirmarEscolhasCombo(false)');
        if (isEditing) {
            btnAddNormal.innerHTML = `<span style="font-weight: 600; font-size: 1.05rem;">Salvar Combo</span><strong id="preco-dinamico" style="font-size: 1.15rem;">R$ 0,00</strong>`;
            btnAddNormal.style.background = '#00bcd4'; 
        } else {
            btnAddNormal.innerHTML = `<span style="font-weight: 600; font-size: 1.05rem;">Adicionar Combo</span><strong id="preco-dinamico" style="font-size: 1.15rem;">R$ 0,00</strong>`;
            btnAddNormal.style.background = 'var(--cor-primaria, #e91e63)'; 
        }
    }
    
    const btnResgate = document.getElementById('btn-resgatar-pontos');
    const clienteSalvo = localStorage.getItem('icesoft_cliente');
    let clienteLogado = null;
    try { if (clienteSalvo) clienteLogado = JSON.parse(clienteSalvo); } catch(e) {}

    if (btnResgate) {
        if (clienteLogado && produtoCombo.pontos_resgate > 0 && clienteLogado.pontos_acumulados >= produtoCombo.pontos_resgate && !isEditing) {
            btnResgate.setAttribute('onclick', 'confirmarEscolhasCombo(true)');
            btnResgate.style.display = 'flex';
            let txtResgate = produtoCombo.resgate_dinheiro > 0 ? `${produtoCombo.pontos_resgate} pts + R$ ${Number(produtoCombo.resgate_dinheiro).toFixed(2).replace('.', ',')}` : `Resgatar de Graça (${produtoCombo.pontos_resgate} pts)`;
            document.getElementById('texto-resgate-dinamico').innerText = txtResgate;
        } else {
            btnResgate.style.display = 'none';
        }
    }

    document.getElementById('modal-opcoes').style.display = 'flex';
    document.body.style.overflow = 'hidden'; 
    aplicarGestoSwipe();
}

function toggleOpcionalCombo(secaoId, nomeItem, preco, chkId, limiteAtual) {
    const chk = document.getElementById(chkId);
    const index = escolhasAtuais.findIndex(e => e.nome === nomeItem && e.secaoId === secaoId);

    if (index > -1) { 
        escolhasAtuais.splice(index, 1); 
        chk.checked = false; 
    } else {
        const escolhasNoGrupo = escolhasAtuais.filter(e => e.secaoId === secaoId);
        
        if (limiteAtual === 1) {
            if (escolhasNoGrupo.length > 0) {
                const idxAnterior = escolhasAtuais.indexOf(escolhasNoGrupo[0]);
                escolhasAtuais.splice(idxAnterior, 1);
                document.querySelectorAll(`input[id^="opc-${secaoId}-"]`).forEach(c => c.checked = false);
            }
        } else {
            if (escolhasNoGrupo.length >= limiteAtual) {
                alert(`⚠️ Limite atingido para este complemento.`);
                return; 
            }
        }
        
        escolhasAtuais.push({ secaoId, nome: nomeItem, preco: Number(preco), quantidade: 1 });
        chk.checked = true;
    }
    atualizarPrecoDinamico();
}

function alterarQtdOpcionalCombo(secaoId, nomeItem, preco, delta, spanId, limiteAtual, nomeGrupo) {
    const grupoIdOriginal = Number(String(secaoId).split('_')[2]);
    const grupo = gruposGlobais.find(g => g.id === grupoIdOriginal);
    const limiteDoItem = obterLimiteDoAdicional(grupo, nomeItem, limiteAtual);

    let totalSelecionadoNoGrupo = 0;
    escolhasAtuais.forEach(e => { if (e.secaoId === secaoId) totalSelecionadoNoGrupo += e.quantidade; });

    const index = escolhasAtuais.findIndex(e => e.nome === nomeItem && e.secaoId === secaoId);
    let itemAtual = index > -1 ? escolhasAtuais[index] : null;
    let qtdAtual = itemAtual ? itemAtual.quantidade : 0;

    if (delta > 0) { 
        if (qtdAtual >= limiteDoItem) {
            const nomeExib = String(nomeItem || '').replace(/\[.*?\]/, '').trim();
            return alert(`⚠️ Você pode escolher no máximo ${limiteDoItem}x "${nomeExib}" por item do combo.`);
        }
        if (totalSelecionadoNoGrupo >= limiteAtual) {
            return alert(`Você só pode escolher até ${limiteAtual} opção(ões) em ${nomeGrupo}`);
        }
        qtdAtual++;
        if (itemAtual) {
            itemAtual.quantidade = qtdAtual;
        } else {
            escolhasAtuais.push({ secaoId, nome: nomeItem, preco: Number(preco), quantidade: qtdAtual });
        }
    } else if (delta < 0) { 
        if (qtdAtual > 0) {
            qtdAtual--;
            if (qtdAtual === 0) {
                escolhasAtuais.splice(index, 1); 
            } else {
                itemAtual.quantidade = qtdAtual;
            }
        }
    }

    document.getElementById(spanId).innerText = qtdAtual;
    
    const btnIni = document.getElementById(`btn-add-ini-${spanId}`);
    const controleQtd = document.getElementById(`controle-qtd-${spanId}`);
    if (btnIni && controleQtd) {
        if (qtdAtual > 0) {
            btnIni.style.display = 'none';
            controleQtd.style.display = 'flex';
        } else {
            btnIni.style.display = 'flex';
            controleQtd.style.display = 'none';
        }
    }

    const btnMais = document.getElementById(`btn-mais-${spanId}`);
    if (btnMais) {
        btnMais.style.opacity = qtdAtual >= limiteDoItem ? '0.35' : '1';
    }

    atualizarPrecoDinamico();
}

function confirmarEscolhasCombo(isResgate = false) {
    registrarEventoFunil('Adicionou ao Carrinho', produtoEmSelecao.nome);

    // Validação de Grupos Obrigatórios nos Itens do Combo
    let comboItensValidacao = [];
    try { comboItensValidacao = typeof produtoEmSelecao.combo_itens === 'string' ? JSON.parse(produtoEmSelecao.combo_itens || '[]') : (produtoEmSelecao.combo_itens || []); } catch(e) {}
    
    for (let itemCombo of comboItensValidacao) {
        const produtoFilho = produtosDaNuvem.find(p => p.id === itemCombo.produto_id);
        if (!produtoFilho || !produtoFilho.grupos_ids) continue;

        const gruposDoFilho = produtoFilho.grupos_ids.map(id => gruposGlobais.find(g => g.id === Number(id))).filter(g => g && g.ativo !== false);
        
        for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
            const prefixSecao = `${comboItensValidacao.indexOf(itemCombo)}_${qtd}_`;
            for (let grupo of gruposDoFilho) {
                const itensAtivos = (grupo.itens || []).filter(item => item.ativo !== false);
                if (itensAtivos.length === 0) continue;

                const minimoAtual = obterMinimoDoGrupoNoProduto(grupo.id, produtoFilho);
                if (minimoAtual > 0) {
                    const secaoExataId = prefixSecao + grupo.id;
                    const totalNesteGrupo = escolhasAtuais
                        .filter(e => e.secaoId === secaoExataId)
                        .reduce((soma, e) => soma + (Number(e.quantidade) || 1), 0);

                    if (totalNesteGrupo < minimoAtual) {
                        const faltam = minimoAtual - totalNesteGrupo;
                        
                        // 👇 MÁGICA DA UX PARA O COMBO: Rola até o item faltante
                        const grupoElemento = document.getElementById(`grupo-opcoes-${secaoExataId}`);
                        if (grupoElemento) {
                            grupoElemento.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            
                            const cabecalho = grupoElemento.querySelector('.cabecalho-grupo');
                            if (cabecalho) {
                                cabecalho.style.border = '2px solid #f44336';
                                cabecalho.style.boxShadow = '0 0 15px rgba(244, 67, 54, 0.3)';
                                setTimeout(() => {
                                    cabecalho.style.border = '1px solid #eee';
                                    cabecalho.style.boxShadow = '0 2px 5px rgba(0,0,0,0.02)';
                                }, 1500);
                            }
                        }
                        
                        setTimeout(() => {
                            const msgQtd = minimoAtual === 1
                                ? `Por favor, selecione pelo menos 1 opção!`
                                : `Por favor, selecione pelo menos ${minimoAtual} opções (faltam ${faltam})!`;
                            alert(`⚠️ O grupo "${grupo.nome}" exige no mínimo ${minimoAtual} escolha(s) no item ${produtoFilho.nome}.\n${msgQtd}`);
                        }, 250);
                        
                        return; 
                    }
                }
            }
        }
    }

    let nomeFinal = produtoEmSelecao.nome;
    let precoBase = Number(produtoEmSelecao.preco);
    if (isPromocaoAtivaAgora(produtoEmSelecao)) {
        if (produtoEmSelecao.tipo_promocao === 'porcentagem') precoBase -= precoBase * (Number(produtoEmSelecao.valor_promocao) / 100);
        else if (produtoEmSelecao.tipo_promocao === 'fixo') precoBase -= Number(produtoEmSelecao.valor_promocao);
        if (precoBase < 0) precoBase = 0; 
    }

    let custoTotalFicha = 0;
    let insumosConsolidados = [];
    try {
        let insumosBase = typeof produtoEmSelecao.insumos_json === 'string' ? JSON.parse(produtoEmSelecao.insumos_json || '[]') : (produtoEmSelecao.insumos_json || []);
        insumosBase.forEach(ins => { insumosConsolidados.push(ins); custoTotalFicha += (ins.qtd * ins.custo_unitario); });
    } catch(e) {}

    let listaAdicionais = [];
    let comboItens = [];
    try { comboItens = typeof produtoEmSelecao.combo_itens === 'string' ? JSON.parse(produtoEmSelecao.combo_itens) : produtoEmSelecao.combo_itens; } catch(e){}

    comboItens.forEach((itemCombo, indexFilho) => {
        const produtoFilho = produtosDaNuvem.find(p => p.id === itemCombo.produto_id);
        if (!produtoFilho) return;

        for (let qtd = 1; qtd <= itemCombo.quantidade; qtd++) {
            try {
                let insumosFilho = typeof produtoFilho.insumos_json === 'string' ? JSON.parse(produtoFilho.insumos_json || '[]') : (produtoFilho.insumos_json || []);
                insumosFilho.forEach(ins => { insumosConsolidados.push(ins); custoTotalFicha += (ins.qtd * ins.custo_unitario); });
            } catch(e) {}
            
            const tituloItem = itemCombo.quantidade > 1 ? `${produtoFilho.nome} (${qtd}/${itemCombo.quantidade})` : produtoFilho.nome;
            const prefixSecao = `${indexFilho}_${qtd}_`;
            const escolhasDesteFilho = escolhasAtuais.filter(e => e.secaoId.startsWith(prefixSecao));
            
            listaAdicionais.push(`▶️ ${tituloItem}`);
            
            if (escolhasDesteFilho.length > 0) {
                escolhasDesteFilho.forEach(e => {
                    const strQtd = e.quantidade > 1 ? `${e.quantidade}x ` : '';
                    listaAdicionais.push(`  + ${strQtd}${e.nome}`);
                    
                    const grupoIdOriginal = Number(e.secaoId.split('_')[2]);
                    const grupo = gruposGlobais.find(g => g.id === grupoIdOriginal);
                    if (grupo) {
                        const itemBanco = grupo.itens.find(i => i.nome === e.nome);
                        if (itemBanco && itemBanco.insumos_json) {
                            try {
                                let insumosAdic = typeof itemBanco.insumos_json === 'string' ? JSON.parse(itemBanco.insumos_json || '[]') : (itemBanco.insumos_json || []);
                                insumosAdic.forEach(ins => { 
                                    let qtdM = ins.qtd * e.quantidade;
                                    insumosConsolidados.push({ id_insumo: ins.id_insumo, qtd: qtdM, custo: ins.custo_unitario }); 
                                    custoTotalFicha += (qtdM * ins.custo_unitario); 
                                });
                            } catch(e) {}
                        }
                    }
                });
            } else {
                listaAdicionais.push(`  (Sem adicionais)`);
            }
        }
    });

    if (listaAdicionais.length > 0) {
        nomeFinal += ` (${listaAdicionais.join(', ')})`;
    }

    const valorComplementos = escolhasAtuais.reduce((soma, e) => soma + (Number(e.preco) * e.quantidade), 0);
    let precoFinal = Number((precoBase + valorComplementos).toFixed(2));

    let pontosUsados = 0;
    let pontosGanhos = 0;

    if (isResgate) {
        precoFinal = Number(((Number(produtoEmSelecao.resgate_dinheiro) || 0) + valorComplementos).toFixed(2));
        pontosUsados = Number(produtoEmSelecao.pontos_resgate) || 0;
        nomeFinal = "🎁 [RESGATE] " + nomeFinal;
    } else {
        pontosGanhos = Number(produtoEmSelecao.pontos_ganhos) || 0;
    }
    
    if (editandoIndex > -1) {
        carrinho[editandoIndex] = {
            nome: nomeFinal,
            preco: precoFinal,
            custo_unitario: custoTotalFicha,
            insumos: insumosConsolidados,
            isResgate: isResgate,
            pontosUsados: pontosUsados,
            pontosGanhos: pontosGanhos,
            produtoId: produtoEmSelecao.id,
            escolhas: JSON.parse(JSON.stringify(escolhasAtuais))
        };
        editandoIndex = -1; 
        atualizarBarraCarrinho();
        
        if (document.getElementById('modal-checkout').style.display === 'flex') {
            renderizarResumoCarrinho();
        } else if (document.getElementById('modal-carrinho-cliente').style.display === 'flex') {
            renderizarListaCarrinhoCliente();
        }
    } else {
        for (let i = 0; i < quantidadeModal; i++) {
            const escolhasClonadas = JSON.parse(JSON.stringify(escolhasAtuais));
            adicionarAoCarrinho(nomeFinal, precoFinal, custoTotalFicha, insumosConsolidados, isResgate, pontosUsados, pontosGanhos, produtoEmSelecao.id, escolhasClonadas);
        }
    }
    
    // Retorna o botão para Adicionar Normal ao fechar
    const btnAddNormal = document.getElementById('btn-adicionar-normal');
    if(btnAddNormal) btnAddNormal.setAttribute('onclick', 'confirmarEscolhasEAdicionar(false)');

    fecharModalOpcoes();
}

// ==========================================
// ⚡ MÓDULO: PEÇA DE NOVO EM 1 TOQUE
// ==========================================
let itensUltimoPedidoCache = [];

async function carregarModuloPecaDeNovo() {
    let telefoneBusca = null;

    // 1. Tenta pegar o telefone do Clube Icesoft ou do último Guest Checkout salvo no aparelho
    try {
        const clienteSalvo = localStorage.getItem('icesoft_cliente');
        if (clienteSalvo) {
            const cli = JSON.parse(clienteSalvo);
            if (cli && cli.telefone) telefoneBusca = padronizarTelefone(cli.telefone);
        }
    } catch (e) {}

    if (!telefoneBusca) {
        const ultimoTel = localStorage.getItem('icesoft_ultimo_telefone');
        if (ultimoTel) telefoneBusca = padronizarTelefone(ultimoTel);
    }

    // Se já temos o telefone, preenche silenciosamente no checkout para facilitar o CRM
    if (telefoneBusca) {
        const inputTelCheckout = document.getElementById('cliente-telefone');
        if (inputTelCheckout && !inputTelCheckout.value) {
            inputTelCheckout.value = telefoneBusca;
        }
    }

    let itensEncontrados = [];

    // 2. Busca o último pedido real na nuvem (se houver telefone identificado)
    if (telefoneBusca) {
        try {
            const res = await fetch(`${API_URL}/vendas/cliente/${encodeURIComponent(telefoneBusca)}`, {
                headers: obterHeadersCliente()
            });
            if (res.ok) {
                const compras = await res.json();
                if (Array.isArray(compras) && compras.length > 0) {
                    const comprasValidas = compras.filter(c => 
                        !String(c.status || '').toLowerCase().includes('cancelad') && 
                        c.status !== 'Aguardando Pagamento'
                    );
                    if (comprasValidas.length > 0) {
                        const ultimoPedido = comprasValidas.reduce((max, p) => p.id > max.id ? p : max, comprasValidas[0]);
                        let itensBrutos = [];
                        try {
                            itensBrutos = typeof ultimoPedido.itens === 'string' ? JSON.parse(ultimoPedido.itens) : (ultimoPedido.itens || []);
                        } catch (e) {}

                        // Filtra brindes de resgate para não duplicar prêmios grátis
                        itensEncontrados = itensBrutos.filter(i => !i.isResgate && !(Number(i.pontosUsados) > 0) && !String(i.nome || '').includes('[RESGATE]'));
                    }
                }
            }
        } catch (e) {
            console.log("Falha silenciosa ao buscar último pedido na nuvem:", e);
        }
    }

    // 3. Fallback: Se não achou na nuvem, verifica se há um último pedido salvo localmente no aparelho
    if (itensEncontrados.length === 0) {
        try {
            const salvoLocal = localStorage.getItem('icesoft_ultimo_pedido_local');
            if (salvoLocal) {
                itensEncontrados = JSON.parse(salvoLocal);
            }
        } catch (e) {}
    }

    if (!itensEncontrados || itensEncontrados.length === 0) return;

    // 4. Audita se os produtos ainda existem e estão ativos no cardápio de hoje
    const itensDisponiveisHoje = [];
    itensEncontrados.forEach(item => {
        let nomeLimpo = String(item.nome || '').replace(/^Delivery:\s*/i, '').trim();
        let nomeBase = nomeLimpo.includes('(') ? nomeLimpo.substring(0, nomeLimpo.indexOf('(')).trim() : nomeLimpo;

        let prodOriginal = null;
        if (item.produtoId) {
            prodOriginal = produtosDaNuvem.find(p => Number(p.id) === Number(item.produtoId));
        }
        if (!prodOriginal) {
            prodOriginal = produtosDaNuvem.find(p => p.nome.toLowerCase() === nomeBase.toLowerCase());
        }

        if (prodOriginal && !prodOriginal._esgotadoHoje) {
            let precoBaseAtual = Number(prodOriginal.preco) || 0;
            if (isPromocaoAtivaAgora(prodOriginal)) {
                if (prodOriginal.tipo_promocao === 'porcentagem') precoBaseAtual -= precoBaseAtual * (Number(prodOriginal.valor_promocao) / 100);
                else if (prodOriginal.tipo_promocao === 'fixo') precoBaseAtual -= Number(prodOriginal.valor_promocao);
                if (precoBaseAtual < 0) precoBaseAtual = 0;
            }

            let somaAdicAtual = 0;
            const escolhasAtualizadas = Array.isArray(item.escolhas) ? item.escolhas.map(esc => {
                const gId = esc.grupoId ? Number(esc.grupoId) : (esc.secaoId ? Number(String(esc.secaoId).split('_')[2]) : null);
                const grupo = gruposGlobais.find(g => Number(g.id) === gId);
                let precoOpt = Number(esc.preco) || 0;
                if (grupo && Array.isArray(grupo.itens)) {
                    const opt = grupo.itens.find(o => String(o.nome || '').trim().toLowerCase() === String(esc.nome || '').replace(/\\'/g, "'").trim().toLowerCase());
                    if (opt) {
                        const temPromoOpt = opt.em_promocao === true && opt.preco_promocional !== undefined && opt.preco_promocional !== null && !isNaN(Number(opt.preco_promocional));
                        precoOpt = temPromoOpt ? Number(opt.preco_promocional) : (Number(opt.preco) || 0);
                    }
                }
                const qtdEsc = Math.max(1, parseInt(esc.quantidade) || 1);
                somaAdicAtual += precoOpt * qtdEsc;
                return { ...esc, preco: precoOpt, quantidade: qtdEsc };
            }) : [];

            let precoAtualizado = Number((precoBaseAtual + somaAdicAtual).toFixed(2));
            if (escolhasAtualizadas.length === 0 && nomeLimpo.includes('(') && Number(item.preco) > precoAtualizado) {
                precoAtualizado = Number(Number(item.preco).toFixed(2));
            }

            itensDisponiveisHoje.push({
                nomeExibicao: nomeLimpo,
                preco: precoAtualizado,
                custo_unitario: Number(item.custo_unitario) || 0,
                insumos: item.insumos || [],
                pontosGanhos: Number(prodOriginal.pontos_ganhos) || 0,
                produtoId: prodOriginal.id,
                escolhas: escolhasAtualizadas
            });
        }
    });

    if (itensDisponiveisHoje.length === 0) return;

    itensUltimoPedidoCache = itensDisponiveisHoje;
    renderizarCardPecaDeNovo(itensDisponiveisHoje);
}

function renderizarCardPecaDeNovo(itens) {
    const listaProdutosContainer = document.getElementById('lista-produtos');
    if (!listaProdutosContainer) return;

    let boxExistente = document.getElementById('box-peca-de-novo');
    if (boxExistente) boxExistente.remove();

    const totalEstimado = itens.reduce((soma, i) => soma + Number(i.preco), 0);
    const resumoNomes = itens.map(i => `• 1x ${i.nomeExibicao}`).join('<br>');

    const box = document.createElement('div');
    box.id = 'box-peca-de-novo';
    box.style.cssText = "background: linear-gradient(135deg, #ffffff, #fff1f2); border: 1.5px solid #fecdd3; border-radius: 20px; padding: 16px 18px; margin-bottom: 20px; box-shadow: 0 8px 24px -4px rgba(233, 30, 99, 0.1); animation: fadeIn 0.35s ease;";

    box.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px;">
            <div style="display: flex; align-items: center; gap: 6px;">
                <span style="background: var(--cor-primaria, #e91e63); color: white; width: 26px; height: 26px; border-radius: 8px; display: inline-flex; align-items: center; justify-content: center; font-size: 0.9rem;">⚡</span>
                <strong style="color: #0f172a; font-size: 0.98rem; font-weight: 800;">Bateu a vontade? Peça de novo!</strong>
            </div>
            <span style="font-size: 0.72rem; font-weight: 700; color: #be123c; background: #ffe4e6; padding: 3px 9px; border-radius: 999px;">Em 1 toque</span>
        </div>

        <div style="font-size: 0.82rem; color: #475569; line-height: 1.45; margin-bottom: 14px; padding-left: 4px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;">
            ${resumoNomes}
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 10px; border-top: 1px dashed #fecdd3; gap: 12px;">
            <div>
                <span style="font-size: 0.72rem; color: #64748b; display: block; font-weight: 600;">Total dos itens</span>
                <strong style="font-size: 1.15rem; color: #0f172a; font-weight: 800;">${totalEstimado.toFixed(2).replace('.', ',')}</strong>
            </div>
            <button onclick="repetirUltimoPedido()" style="background: var(--cor-primaria, #e91e63); color: white; border: none; padding: 10px 20px; min-height: 44px; border-radius: 999px; font-weight: 800; font-size: 0.88rem; cursor: pointer; box-shadow: 0 4px 14px rgba(233, 30, 99, 0.28); display: flex; align-items: center; gap: 6px; transition: transform 0.15s ease;">
                🔄 Repetir meu pedido
            </button>
        </div>
    `;

    listaProdutosContainer.insertBefore(box, listaProdutosContainer.firstChild);
}

function repetirUltimoPedido() {
    if (!itensUltimoPedidoCache || itensUltimoPedidoCache.length === 0) return;

    let adicionouAlgum = false;

    for (let item of itensUltimoPedidoCache) {
        const prodOriginal = produtosDaNuvem.find(p => Number(p.id) === Number(item.produtoId));
        if (prodOriginal && validarEstoqueParaAdicao(prodOriginal, 1)) {
            adicionarAoCarrinho(
                item.nomeExibicao,
                item.preco,
                item.custo_unitario,
                item.insumos,
                false,
                0,
                item.pontosGanhos,
                item.produtoId,
                item.escolhas
            );
            adicionouAlgum = true;
        }
    }

    if (adicionouAlgum) {
        registrarEventoFunil('Repetiu Último Pedido');
        abrirModalCarrinho(); // Já abre a sacola na hora para o cliente revisar e finalizar!
    }
}

// ==========================================
// 🛍️ SACOLA COM MEMÓRIA (4 HORAS) + RADAR DE CARRINHO ABANDONADO
// ==========================================
let timerSyncCarrinho = null;
let ignorandoSyncAposCompra = false;

function salvarCarrinhoNaMemoria() {
    try {
        if (carrinho.length === 0) {
            localStorage.removeItem('icesoft_carrinho_memoria');
        } else {
            localStorage.setItem('icesoft_carrinho_memoria', JSON.stringify({
                itens: carrinho,
                salvo_em: Date.now()
            }));
        }
    } catch (e) {}
}

function restaurarCarrinhoDaMemoria() {
    try {
        const salvo = localStorage.getItem('icesoft_carrinho_memoria');
        if (!salvo) return;

        const dados = JSON.parse(salvo);
        const quatroHorasMs = 4 * 60 * 60 * 1000;

        // Se já passou de 4 horas, limpa para não mostrar pedido velho
        if (!dados || !Array.isArray(dados.itens) || (Date.now() - dados.salvo_em) > quatroHorasMs) {
            localStorage.removeItem('icesoft_carrinho_memoria');
            return;
        }

        // Audita silenciosamente se os produtos salvos ainda estão ativos e com estoque hoje
        const itensValidos = [];
        const contagemPorProduto = {};

        for (let item of dados.itens) {
            // Não restaura brindes de resgate caso o cliente não esteja logado
            if (item.isResgate && !localStorage.getItem('icesoft_cliente')) continue;

            if (item.produtoId) {
                const prodAtual = produtosDaNuvem.find(p => Number(p.id) === Number(item.produtoId));
                if (!prodAtual || prodAtual._esgotadoHoje) continue; // Produto foi pausado ou esgotou hoje

                if (prodAtual.controlar_estoque === true) {
                    const qtdJaContada = contagemPorProduto[prodAtual.id] || 0;
                    if (qtdJaContada + 1 > (Number(prodAtual.estoque) || 0)) continue;
                    contagemPorProduto[prodAtual.id] = qtdJaContada + 1;
                }
            }
            itensValidos.push(item);
        }

        if (itensValidos.length > 0) {
            carrinho = itensValidos;
            atualizarBarraCarrinho();
        } else {
            localStorage.removeItem('icesoft_carrinho_memoria');
        }
    } catch (e) {
        localStorage.removeItem('icesoft_carrinho_memoria');
    }
}

function obterIdentificacaoParaCarrinho() {
    let telefone = '';
    let nome = '';

    // 1. Tenta ler o que foi digitado no Checkout
    const inputTel = document.getElementById('cliente-telefone');
    const inputNome = document.getElementById('cliente-nome');
    if (inputTel && inputTel.value.replace(/\D/g, '').length >= 10) {
        telefone = padronizarTelefone(inputTel.value.trim());
    }
    if (inputNome && inputNome.value.trim() !== '') {
        nome = inputNome.value.trim();
    }

    // 2. Se não estava no checkout, busca no login do Clube Icesoft
    if (!telefone) {
        try {
            const cliSalvo = localStorage.getItem('icesoft_cliente');
            if (cliSalvo) {
                const cli = JSON.parse(cliSalvo);
                if (cli && cli.telefone) telefone = padronizarTelefone(cli.telefone);
                if (!nome && cli && cli.nome) nome = cli.nome;
            }
        } catch (e) {}
    }

    // 3. Fallback: busca o último telefone usado em pedidos anteriores neste aparelho
    if (!telefone) {
        const ultimoTel = localStorage.getItem('icesoft_ultimo_telefone');
        if (ultimoTel) telefone = padronizarTelefone(ultimoTel);
    }

    return { telefone, nome };
}

function sincronizarCarrinhoNuvem() {
    if (timerSyncCarrinho) clearTimeout(timerSyncCarrinho);

    if (ignorandoSyncAposCompra) {
        ignorandoSyncAposCompra = false;
        return;
    }

    // Aguarda 2,5 segundos após a última mexida para enviar um pacote limpo ao servidor
    timerSyncCarrinho = setTimeout(async () => {
        const { telefone, nome } = obterIdentificacaoParaCarrinho();
        if (!telefone || telefone.replace(/\D/g, '').length < 10) return;

        const itensResumo = carrinho.map(item => ({
            nome: item.nome,
            preco: Number(item.preco) || 0
        }));
        const totalCarrinho = carrinho.reduce((soma, item) => soma + (Number(item.preco) || 0), 0);

        try {
            await fetch(`${API_URL}/carrinhos/sincronizar`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    telefone: telefone,
                    cliente_nome: nome,
                    itens: itensResumo,
                    valor_total: totalCarrinho
                })
            });
        } catch (e) {}
    }, 2500);
}

// Se um cliente novo digitar o nome depois do telefone no Checkout, atualiza o cadastro do carrinho
const campoNomeRec = document.getElementById('cliente-nome');
if (campoNomeRec) {
    campoNomeRec.addEventListener('change', () => {
        if (carrinho.length > 0) sincronizarCarrinhoNuvem();
    });
}

// ==========================================
// 🌦️ VITRINE SENSÍVEL AO CLIMA (QUATIS / PORTO REAL)
// ==========================================
async function carregarVitrineClima() {
    try {
        const res = await fetch(`${API_URL}/clima`);
        const clima = await res.json();
        if (!clima || clima.perfil === 'normal' || clima.temperatura === null) return;

        const container = document.getElementById('lista-produtos');
        if (!container || document.getElementById('box-vitrine-clima')) return;

        const ehCalor = clima.perfil === 'calor';
        const regexAlvo = ehCalor
            ? /(maracuj[aá]|vitamina|morango|a[çc]a[ií]|milk\s?shake|sorvete)/i
            : /(brownie|nutella|ovomaltine|trufado|chocolate|ninho|dois amores)/i;

        const categoriasLiberadasDelivery = obterOrdemDasCategorias(produtosDaNuvem);
        const produtoVisivelNoDelivery = (p) =>
            categoriasLiberadasDelivery.some(catNome => produtoPertenceACategoria(p, catNome));

        const sugestoes = produtosDaNuvem
            .filter(p =>
                !p._esgotadoHoje &&
                produtoVisivelNoDelivery(p) &&
                regexAlvo.test(`${p.nome} ${p.descricao || ''}`)
            )
            .slice(0, 3);

        if (sugestoes.length === 0) return;

        const titulo = ehCalor
            ? `☀️ ${clima.temperatura}°C hoje — Refresque seu dia!`
            : `${clima.chovendo ? '🌧️' : '❄️'} ${clima.temperatura}°C — Combina com um doce cremoso!`;

        const corBox = ehCalor
            ? 'background: linear-gradient(135deg, #ecfeff, #f0f9ff); border: 1.5px solid #a5f3fc;'
            : 'background: linear-gradient(135deg, #fff7ed, #fef3c7); border: 1.5px solid #fde68a;';

        const cardsHtml = sugestoes.map(p => {
            const img = p.imagem_url
                ? `<img src="${p.imagem_url}" alt="${p.nome.replace(/"/g, '&quot;')}" loading="lazy" width="110" height="76" style="width:100%; height:76px; object-fit:cover; border-radius:12px; margin-bottom:6px;">`
                : `<div style="height:76px; display:flex; align-items:center; justify-content:center; font-size:2rem; background:#fff; border-radius:12px; margin-bottom:6px;">${p.emoji || '🍦'}</div>`;
            return `
                <div onclick="verificarAdicao(${p.id})" style="flex: 0 0 138px; background: #fff; border-radius: 14px; padding: 8px; border: 1px solid #e2e8f0; cursor: pointer; display: flex; flex-direction: column; justify-content: space-between;">
                    ${img}
                    <strong style="font-size: 0.78rem; color: #0f172a; line-height: 1.2; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;">${p.nome}</strong>
                    <div class="preco-numerico" style="margin-top: 6px; font-weight: 800; color: var(--cor-primaria); font-size: 0.88rem;"><span class="cifrao-discreto">R$</span>${Number(p.preco).toFixed(2).replace('.', ',')}</div>
                </div>
            `;
        }).join('');

        const box = document.createElement('div');
        box.id = 'box-vitrine-clima';
        box.style.cssText = `${corBox} border-radius: 20px; padding: 14px; margin-bottom: 18px;`;
        box.innerHTML = `
            <div style="font-weight: 800; font-size: 0.92rem; color: #0f172a; margin-bottom: 10px;">${titulo}</div>
            <div class="carrossel" style="padding-bottom: 4px; gap: 10px;">${cardsHtml}</div>
        `;

        const pecaDeNovo = document.getElementById('box-peca-de-novo');
        if (pecaDeNovo && pecaDeNovo.nextSibling) {
            container.insertBefore(box, pecaDeNovo.nextSibling);
        } else {
            container.insertBefore(box, container.firstChild);
        }
    } catch (e) {}
}