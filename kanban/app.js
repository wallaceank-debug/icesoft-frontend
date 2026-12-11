const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';

// 🧠 O MAPEAMENTO DAS COLUNAS QUE HAVIA SUMIDO
const COLUNAS_ID = {
    'Pendente Delivery': 'corpo-analise',
    'A Preparar': 'corpo-preparar',
    'Saiu p/ Entrega': 'corpo-entrega',
    'Pronto para Retirada': 'corpo-entrega', // 👈 MUDANÇA: Ambos caem na mesma coluna visual
    'Entregue': 'corpo-entregue',
    'Cancelado': 'corpo-cancelado',
    'Cancelada (Pix Expirado)': 'corpo-cancelado' // 👈 Exibe os Pix não pagos na coluna Cancelado
};

let pedidosGlobais = []; 
let pedidosJaAlertados = null; 
let pedidosJaImpressos = [];

// ==========================================
// ⏱️ MOTOR DO CRONÔMETRO (SLA)
// ==========================================
let tempoEntregaGlobal = 45; // Tempo padrão (será substituído pelo banco)

function atualizarCronometros() {
    document.querySelectorAll('.badge-cronometro').forEach(badge => {
        if (!badge.getAttribute('data-hora')) return;

        const dataPedido = new Date(badge.getAttribute('data-hora'));
        const agora = new Date();
        const diferencaMs = agora - dataPedido;
        const SLA_ms = tempoEntregaGlobal * 60 * 1000;
        const tempoRestanteMs = SLA_ms - diferencaMs;

        if (tempoRestanteMs >= 0) {
            // 🟢 No prazo (Verde)
            const minutos = Math.floor(tempoRestanteMs / 60000);
            const segundos = Math.floor((tempoRestanteMs % 60000) / 1000);
            badge.innerHTML = `${minutos.toString().padStart(2, '0')}:${segundos.toString().padStart(2, '0')}`;
            badge.style.background = '#00e676'; 
        } else {
            // 🔴 Atrasado (Vermelho)
            const atrasoMs = Math.abs(tempoRestanteMs);
            const minutos = Math.floor(atrasoMs / 60000);
            const segundos = Math.floor((atrasoMs % 60000) / 1000);
            badge.innerHTML = `ATRASADO: ${minutos.toString().padStart(2, '0')}:${segundos.toString().padStart(2, '0')}`;
            badge.style.background = '#f44336'; 
        }
    });
}
// Faz o relógio rodar a cada 1 segundo
setInterval(atualizarCronometros, 1000);

// ==========================================
// BUSCAR PEDIDOS NO SERVIDOR
// ==========================================
async function carregarPedidos() {
    try {
        // 👇 1. Pega o crachá
        const cracha = localStorage.getItem('icesoft_token');
        
        // 👇 2. Mostra o crachá
        const res = await fetch(`${API_URL}/vendas`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${cracha}`
            }
        });
        
        // 👇 3. Bloqueio de Segurança
        if (res.status === 401 || res.status === 403) {
             window.location.href = '../login/index.html';
             return;
        }

        const vendas = await res.json();
        
        const hoje = new Date().toDateString();

        const pedidosDelivery = vendas.filter(v => {
            const statusLimpo = v.status ? v.status.trim() : '';
            if (!Object.keys(COLUNAS_ID).includes(statusLimpo)) return false;

            if (v.data_hora) {
                const dataPedido = new Date(v.data_hora).toDateString();
                if ((statusLimpo === 'Entregue' || statusLimpo === 'Cancelado' || statusLimpo === 'Cancelada (Pix Expirado)') && dataPedido !== hoje) {
                    return false; 
                }
            }
            return true; 
        });

        const pendentesAgora = pedidosDelivery.filter(p => p.status.trim() === 'Pendente Delivery');
        
        // Na primeira carga da página, apenas registra os pedidos atuais para não reimprimir tudo
        if (pedidosJaAlertados === null) {
            pedidosJaAlertados = pendentesAgora.map(p => p.id);
            pedidosJaImpressos = pendentesAgora.map(p => p.id);
        } else {
            pendentesAgora.forEach(pedido => {
                if (!pedidosJaImpressos.includes(pedido.id)) {
                    tocarCampainha();
                    imprimirComandaKanban(pedido);
                    pedidosJaImpressos.push(pedido.id);
                }
            });
        }

        pedidosGlobais = pedidosDelivery; 
        renderizarKanban(pedidosDelivery);
    } catch (e) {
        console.error("Erro ao buscar pedidos da nuvem:", e);
    }
}

// ==========================================
// SISTEMA DE ÁUDIO E CAMPAINHA
// ==========================================
let somAtivado = false;
const audioCampainha = new Audio('campainha.mp3');

function ativarSom() {
    const btn = document.getElementById('btn-som');
    somAtivado = !somAtivado; 

    if (somAtivado) {
        localStorage.setItem('statusSomKanban', 'ligado'); 
        btn.innerHTML = '🔔 Alerta Sonoro: ATIVADO';
        btn.style.background = '#4CAF50'; 
        
        audioCampainha.volume = 0.1;
        audioCampainha.play().then(() => {
            setTimeout(() => { audioCampainha.volume = 1.0; }, 500);
        }).catch(e => console.log("Navegador aguardando interação."));
    } else {
        localStorage.setItem('statusSomKanban', 'desligado'); 
        btn.innerHTML = '🔇 Alerta Sonoro: Desativado';
        btn.style.background = '#f44336'; 
    }
}

function restaurarMemoriaDoSom() {
    const memoria = localStorage.getItem('statusSomKanban');
    const btn = document.getElementById('btn-som');
    
    if (memoria === 'ligado') {
        somAtivado = true;
        if(btn) {
            btn.innerHTML = '🔔 Alerta Sonoro: ATIVADO';
            btn.style.background = '#4CAF50';
        }
    }
}

function tocarCampainha() {
    if (!somAtivado) return; 
    try {
        audioCampainha.currentTime = 0; 
        audioCampainha.volume = 1.0; 
        audioCampainha.play();
    } catch(e) { console.log("Erro ao tocar a campainha:", e); }
}

// ==========================================
// CALCULADORA DE TROCO
// ==========================================
function formatarPagamentoComTroco(pagamentoOriginal, valorTotal) {
    if (!pagamentoOriginal) return 'N/A';
    const textoPagamento = pagamentoOriginal.toString();
    
    if (textoPagamento.includes('Troco para')) {
        try {
            const match = textoPagamento.match(/Troco para ([\d.,]+)/i);
            if (match && match[1]) {
                const valorParaTroco = parseFloat(match[1].replace(',', '.'));
                const totalPedido = parseFloat(valorTotal);
                
                if (!isNaN(valorParaTroco) && !isNaN(totalPedido)) {
                    const valorTrocoCalculado = valorParaTroco - totalPedido;
                    if (valorTrocoCalculado > 0) return `Dinheiro (Levar R$ ${valorTrocoCalculado.toFixed(2).replace('.', ',')} de troco)`;
                    else if (valorTrocoCalculado === 0) return `Dinheiro (Sem troco)`;
                    else return `Dinheiro (⚠️ Troco solicitado é MENOR que o pedido)`;
                }
            }
        } catch (e) {}
    }
    return textoPagamento;
}

// ==========================================
// 🎨 RENDERIZAR KANBAN (DESIGN LIMPO DO MOCKUP)
// ==========================================
function renderizarKanban(pedidos) {
    // 1. Limpa todas as colunas
    Object.values(COLUNAS_ID).forEach(id => {
        const coluna = document.getElementById(id);
        if(coluna) coluna.innerHTML = '';
        const badge = document.getElementById(id.replace('corpo-', 'qtd-'));
        if(badge) badge.innerText = '0';
    });

    // 👇 MUDANÇA AQUI: Contadores baseados na coluna da tela para evitar conflito de status
    const contadoresColunas = {
        'corpo-analise': 0,
        'corpo-preparar': 0,
        'corpo-entrega': 0,
        'corpo-entregue': 0,
        'corpo-cancelado': 0
    };

    if (pedidos.length === 0) {
        const corpoAnalise = document.getElementById('corpo-analise');
        if(corpoAnalise) corpoAnalise.innerHTML = '<p style="text-align: center; color: #999; font-size: 0.9rem; margin-top: 20px;">Nenhum pedido novo.</p>';
        return;
    }

    pedidos.forEach(pedido => {
        const colunaId = COLUNAS_ID[pedido.status];
        if (!colunaId) return;

        contadoresColunas[colunaId]++; // 👇 Soma na coluna correta visualmente

        // Formatações
        const horaVenda = pedido.data_hora ? new Date(pedido.data_hora).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : 'Hoje';
        const totalFormatado = Number(pedido.valor_total || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const pagamentoDisplay = formatarPagamentoComTroco(pedido.forma_pagamento, pedido.valor_total);

        // Botões Dinâmicos (Exatamente com as cores e formatos do seu desenho)
        let botoesHtml = '';
        const estiloBtnAcao = "background: #2196F3; color: white; border: none; padding: 12px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 1.05rem; flex-grow: 1; transition: 0.2s;";
        const estiloBtnX = "background: #f44336; color: white; border: none; padding: 12px 18px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 1.1rem; transition: 0.2s;";

        // 👇 MUDANÇA AQUI: Identificamos primeiro se é retirada para desenhar o botão e o status certos!
        let isRetirada = false;
        if (!pedido.cliente_endereco || pedido.cliente_endereco.toLowerCase().includes('retirada')) isRetirada = true;
        const tagEntregaTexto = isRetirada ? 'Retirada na Loja' : 'Delivery';

        if (pedido.status === 'Pendente Delivery') {
            botoesHtml = `
                <button onclick="mudarStatus(${pedido.id}, 'A Preparar')" style="${estiloBtnAcao}">Avançar Pedido</button>
                <button onclick="mudarStatus(${pedido.id}, 'Cancelado')" style="${estiloBtnX}" title="Cancelar Pedido">X</button>
            `;
        } else if (pedido.status === 'A Preparar') {
            // Se for retirada, o botão e o status mudam automaticamente!
            const textoBotao = isRetirada ? 'Avisar Retirada' : 'Enviar Pedido';
            const statusDestino = isRetirada ? 'Pronto para Retirada' : 'Saiu p/ Entrega';
            
            botoesHtml = `
                <button onclick="mudarStatus(${pedido.id}, '${statusDestino}')" style="background: #FF9800; color: white; border: none; padding: 12px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 1.05rem; flex-grow: 1; transition: 0.2s;">${textoBotao}</button>
                <button onclick="mudarStatus(${pedido.id}, 'Cancelado')" style="${estiloBtnX}" title="Cancelar Pedido">X</button>
            `;
        } else if (pedido.status === 'Saiu p/ Entrega' || pedido.status === 'Pronto para Retirada') {
            botoesHtml = `
                <button onclick="mudarStatus(${pedido.id}, 'Entregue')" style="background: #4CAF50; color: white; border: none; padding: 12px; border-radius: 8px; font-weight: bold; cursor: pointer; font-size: 1.05rem; flex-grow: 1; transition: 0.2s;">Concluir Pedido</button>
            `;
        }
        
        // Pega apenas os dois primeiros nomes para não quebrar a tela
        const nomeCliente = (pedido.cliente_nome || "Anônimo").split(' ').slice(0, 2).join(' '); 
        
        // 🛠️ CORREÇÃO DO BUG DO NÚMERO (Puxa o diário e coloca o zero à esquerda)
        const numeroVisual = String(pedido.numero_diario || pedido.id).padStart(2, '0');

        // ⏱️ CRIA O SELO DO CRONÔMETRO (Apenas para pedidos não entregues)
        let timerBadgeHtml = '';
        if (pedido.status === 'Pendente Delivery' || pedido.status === 'A Preparar') {
            timerBadgeHtml = `<span class="badge-cronometro" data-hora="${pedido.data_hora}" style="padding: 4px 10px; border-radius: 20px; font-weight: bold; font-size: 0.85rem; color: white; background: #ccc; margin-left: 5px;">--:--</span>`;
        }

        // O NOVO CARD - COM NÚMERO DIÁRIO E CRONÔMETRO!
        const cardHtml = `
            <div style="background: white; border-radius: 12px; padding: 15px; box-shadow: 0 4px 10px rgba(0,0,0,0.05); border-left: 6px solid var(--cor-borda, #ffb74d); display: flex; flex-direction: column; gap: 10px; box-sizing: border-box;">

                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <strong style="color: #333; font-size: 1.7rem; line-height: 1;">#${numeroVisual}</strong>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <span style="color: #555; font-size: 0.95rem; font-weight: 600;">⏱️ ${horaVenda}</span>
                        ${timerBadgeHtml}
                        <button onclick="imprimirComandaKanban(pedidosGlobais.find(v => v.id === ${pedido.id}))" style="background: none; color: #555; border: none; padding: 0; cursor: pointer; font-size: 1.4rem; transition: transform 0.2s;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'" title="Reimprimir Comanda">🖨️</button>
                        <button onclick="abrirDetalhes(${pedido.id})" style="background: none; border: none; padding: 0; cursor: pointer; font-size: 1.4rem; transition: transform 0.2s;" onmouseover="this.style.transform='scale(1.1)'" onmouseout="this.style.transform='scale(1)'" title="Ver Detalhes do Pedido">🔍</button>
                    </div>
                </div>

                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 5px; align-items: center; margin-top: 5px;">
                    <div style="display: flex; flex-direction: column; overflow: hidden; gap: 4px;">
                        <strong style="color: #333; font-size: 1.15rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${pedido.cliente_nome}">${nomeCliente}</strong>
                        <span style="color: #666; font-size: 1rem;">${tagEntregaTexto}</span>
                    </div>
                    <div style="display: flex; flex-direction: column; align-items: flex-end; text-align: right; gap: 4px;">
                        <strong style="color: #e91e63; font-size: 1.7rem; font-weight: 800; line-height: 1;">${totalFormatado}</strong>
                        <span style="color: #333; font-size: 0.8rem; font-weight: bold; line-height: 1.1; max-width: 130px;">${pagamentoDisplay}</span>
                    </div>
                </div>

                <div style="border-top: 1px dashed #ccc; margin: 8px 0;"></div>

                <div style="display: flex; gap: 10px; align-items: stretch;">
                    ${botoesHtml}
                </div>
            </div>
        `;

        document.getElementById(colunaId).innerHTML += cardHtml;
    });

    // 👇 MUDANÇA AQUI: Atualiza os números no topo das colunas com a nova lógica à prova de falhas
    Object.entries(contadoresColunas).forEach(([colunaId, qtd]) => {
        const spanId = colunaId.replace('corpo-', 'qtd-');
        const badge = document.getElementById(spanId);
        if (badge) badge.innerText = qtd;
    });

    // Colore a faixa lateral de cada card dependendo da coluna em que ele está
    document.querySelectorAll('#corpo-analise > div').forEach(c => c.style.setProperty('--cor-borda', '#ffb74d'));
    document.querySelectorAll('#corpo-preparar > div').forEach(c => c.style.setProperty('--cor-borda', '#64b5f6'));
    document.querySelectorAll('#corpo-entrega > div').forEach(c => c.style.setProperty('--cor-borda', '#ff8a65'));
    document.querySelectorAll('#corpo-entregue > div').forEach(c => c.style.setProperty('--cor-borda', '#81c784'));
    document.querySelectorAll('#corpo-cancelado > div').forEach(c => c.style.setProperty('--cor-borda', '#e57373'));
}

// ==========================================
// AÇÕES DO KANBAN
// ==========================================
async function mudarStatus(id, novoStatus) {
    try {
        const cracha = localStorage.getItem('icesoft_token');
        await fetch(`${API_URL}/vendas/${id}/status`, {
            method: 'PUT',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${cracha}` // 👈 O Crachá injetado aqui!
            },
            body: JSON.stringify({ status: novoStatus })
        });
        carregarPedidos();
    } catch (e) { alert("Erro ao tentar mover o pedido."); }
}

function abrirDetalhes(id) {
    const pedido = pedidosGlobais.find(p => p.id === id);
    if (!pedido) return;

    const pagamentoDisplay = formatarPagamentoComTroco(pedido.forma_pagamento, pedido.valor_total);

    document.getElementById('detalhe-id').innerText = '#' + String(pedido.numero_diario || pedido.id).padStart(2, '0');
    document.getElementById('detalhe-nome').innerText = pedido.cliente_nome || "Não informado";
    document.getElementById('detalhe-telefone').innerText = pedido.cliente_telefone || "Não informado";
    document.getElementById('detalhe-endereco').innerText = pedido.cliente_endereco || "Retirada Balcão / Não informado";
    document.getElementById('detalhe-pagamento').innerText = pagamentoDisplay;
    document.getElementById('detalhe-total').innerText = `R$ ${Number(pedido.valor_total).toFixed(2).replace('.', ',')}`;

    let itensHtml = "";
    try {
        const itensParse = typeof pedido.itens === 'string' ? JSON.parse(pedido.itens) : pedido.itens;
        if (Array.isArray(itensParse) && itensParse.length > 0) {
            itensParse.forEach(item => {
                let nomeLimpo = item.nome ? item.nome.replace('Delivery: ', '').replace('🔥 Oferta: ', '🔥 ') : 'Produto';
                let nomeBaseItem = nomeLimpo;
                let adicionaisHtml = '';
                
                if (nomeLimpo.includes('(') && nomeLimpo.includes(')')) {
                    const primeiroParentese = nomeLimpo.indexOf('(');
                    const ultimoParentese = nomeLimpo.lastIndexOf(')');
                    nomeBaseItem = nomeLimpo.substring(0, primeiroParentese).trim();
                    const recheioAdicionais = nomeLimpo.substring(primeiroParentese + 1, ultimoParentese);
                    const listaAdicionais = recheioAdicionais.split(',');
                    
                    listaAdicionais.forEach(adicional => {
                        let adic = adicional.trim();
                        if(adic !== '') {
                            if (adic.startsWith('▶️')) {
                                adicionaisHtml += `<div style="color: #e65100; font-size: 0.9rem; font-weight: bold; margin-left: 10px; margin-top: 6px;">${adic}</div>`;
                            } else if (adic.startsWith('(') && adic.includes('Sem adicionais')) {
                                adicionaisHtml += `<div style="color: #999; font-size: 0.85rem; margin-left: 20px; font-style: italic;">${adic}</div>`;
                            } else {
                                let adicLimpo = adic.replace(/^\+\s*/, '');
                                adicionaisHtml += `<div style="color: #6c757d; font-size: 0.85rem; margin-left: 20px; margin-top: 2px;">+ ${adicLimpo}</div>`;
                            }
                        }
                    });
                }

                itensHtml += `<div style="font-size: 0.95rem; padding: 12px 0; border-bottom: 1px dashed #eee; color: #444; flex-direction: column;">
                                <div style="display: flex; justify-content: space-between;">
                                    <span style="font-weight: bold;">🛒 ${item.quantidade||1}x ${nomeBaseItem}</span>
                                    <strong style="color: #e91e63;">R$ ${Number(item.preco).toFixed(2).replace('.', ',')}</strong>
                                </div>
                                ${adicionaisHtml}
                              </div>`;
            });
        }
    } catch(e) {}
    
    if (pedido.observacoes && pedido.observacoes.trim() !== '') {
        itensHtml += `
            <div style="margin-top: 15px; padding: 12px; background: #fff3cd; border: 1px dashed #ffeeba; border-radius: 8px; color: #856404; font-size: 0.95rem;">
                <strong style="display: block; margin-bottom: 5px;">📝 Observações do Cliente:</strong>
                ${pedido.observacoes}
            </div>
        `;
    }

    document.getElementById('detalhe-itens').innerHTML = itensHtml;
    document.getElementById('modal-detalhes').style.display = 'flex';
}

function fecharDetalhes() { document.getElementById('modal-detalhes').style.display = 'none'; }

function imprimirComandaKanban(venda) {
    if(!venda) return;
    const areaImpressao = document.getElementById('cupom-kanban');
    
    let arrayItens = [];
    try { arrayItens = typeof venda.itens === 'string' ? JSON.parse(venda.itens) : venda.itens; } 
    catch (e) { arrayItens = []; }

    let htmlItens = '';
    arrayItens.forEach(item => {
        let nomeLimpo = item.nome ? item.nome.replace('Delivery: ', '').replace('🔥 Oferta: ', '🔥 ') : 'Produto';
        const qtd = item.quantidade || 1;
        const precoItem = Number(item.preco * qtd).toFixed(2).replace('.',',');

        let nomeBaseItem = nomeLimpo;
        let adicionaisHtml = '';
        const primeiroParentese = nomeLimpo.indexOf('(');
        const ultimoParentese = nomeLimpo.lastIndexOf(')');
        
        if (primeiroParentese !== -1 && ultimoParentese !== -1 && ultimoParentese > primeiroParentese) {
            nomeBaseItem = nomeLimpo.substring(0, primeiroParentese).trim();
            const recheioAdicionais = nomeLimpo.substring(primeiroParentese + 1, ultimoParentese);
            const listaAdicionais = recheioAdicionais.split(',');
            listaAdicionais.forEach(adicional => {
                let adic = adicional.trim();
                if(adic !== '') {
                    if (adic.startsWith('▶️')) {
                        // Negrito para o nome do item dentro do combo!
                        adicionaisHtml += `<div style="font-size: 14px; font-weight: bold; margin-top: 6px; margin-left: 5px;">${adic.replace('▶️ ', '')}</div>`;
                    } else if (adic.startsWith('(') && adic.includes('Sem adicionais')) {
                        // Aviso de item vazio
                        adicionaisHtml += `<div style="font-size: 13px; margin-left: 15px; font-style: italic;">${adic}</div>`;
                    } else {
                        // Itens normais com tracinho
                        let adicLimpo = adic.replace(/^\+\s*/, '');
                        adicionaisHtml += `<div style="font-size: 13px; margin-top: 3px; font-weight: normal; margin-left: 15px;">- ${adicLimpo}</div>`;
                    }
                }
            });
        }
        
        htmlItens += `
        <div style="margin-bottom: 8px;">
            <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 16px;">
                <span style="flex: 1;">-> ${qtd}x ${nomeBaseItem}</span>
                <span style="margin-left: 10px;">R$ ${precoItem}</span>
            </div>
            ${adicionaisHtml}
        </div>`;
    });

    const dataFormatada = new Date(venda.data_hora).toLocaleString('pt-BR');
    const pagamentoDisplay = formatarPagamentoComTroco(venda.forma_pagamento, venda.valor_total);
    
    // 👇 LÓGICA FINANCEIRA DA NOVA NOTA 👇
    const taxaEntrega = Number(venda.taxa_entrega || 0);
    const desconto = Number(venda.desconto || 0);
    const valorPagar = Number(venda.valor_total || 0);
    const totalDoPedido = valorPagar - taxaEntrega + desconto; // Extrai o valor apenas dos produtos

    let linhaDescontoHtml = '';
    if (desconto > 0) {
        linhaDescontoHtml = `<div>Desconto/Acréscimo/Cupom = - R$ ${desconto.toFixed(2).replace('.',',')}</div>`;
    }
    // 👆 FIM DA LÓGICA 👇
    
    areaImpressao.innerHTML = `
        <div style="border-bottom: 2px dashed black; padding-bottom: 10px; margin-bottom: 10px; text-align: center;">
            <h2 style="margin: 0;">ICESOFT</h2>
            <strong>COMANDA DE PRODUÇÃO</strong><br>
            ${dataFormatada}
        </div>
        
        <div style="font-size: 16px; margin-bottom: 10px; text-align: center;">
            <strong style="font-size: 20px;">PEDIDO ${venda.numero_diario || venda.id}</strong><br>
            <strong style="background: black; color: white; padding: 2px 5px;">${(venda.origem || 'Balcão').toUpperCase()}</strong>
        </div>

        <div style="margin-bottom: 10px; border-bottom: 1px dashed black; padding-bottom: 10px;">
            <strong>Cliente:</strong> ${venda.cliente_nome || 'Balcão/Mesa'}<br>
            <strong>WhatsApp:</strong> ${venda.cliente_telefone || '---'}<br>
            <strong>Endereço:</strong> ${venda.cliente_endereco || 'Retirada no Local'}
        </div>
        
        <div style="margin-bottom: 10px; font-size: 15px;">
            <strong>📦 Itens do Pedido:</strong>
        </div>

        <div style="border-bottom: 2px dashed black; padding-bottom: 10px; margin-bottom: 10px;">
            ${htmlItens}
        </div>
        
        <!-- 👇 RODAPÉ FINANCEIRO ATUALIZADO 👇 -->
        <div style="text-align: right; font-size: 15px; margin-bottom: 10px; line-height: 1.4;">
            <div>Total do Pedido = R$ ${totalDoPedido.toFixed(2).replace('.',',')}</div>
            <div>Frete = R$ ${taxaEntrega.toFixed(2).replace('.',',')}</div>
            ${linhaDescontoHtml}
            <div style="font-size: 18px; font-weight: bold; margin-top: 6px;">Valor a Pagar = R$ ${valorPagar.toFixed(2).replace('.',',')}</div>
        </div>
        <!-- 👆 FIM DO RODAPÉ FINANCEIRO 👆 -->
        
        <div style="margin-bottom: 10px; font-size: 16px; border-top: 2px dashed black; padding-top: 10px;">
            <strong>PAGAMENTO:</strong><br> 
            <span style="font-size: 18px; font-weight: bold;">${pagamentoDisplay}</span><br>
            ${venda.observacoes && venda.observacoes !== 'null' ? `<div style="margin-top: 10px; border: 2px solid black; padding: 5px;"><strong>⚠️ OBSERVAÇÃO:</strong><br>${venda.observacoes}</div>` : ''}
        </div>
        <div style="text-align: center; margin-top: 20px; font-size: 12px;">
            -- Icesoft Sistema --
        </div>
    `;

    areaImpressao.style.display = 'block';
    window.print();
    areaImpressao.style.display = 'none';
}

// ==========================================
// INICIALIZAÇÃO E WEBSOCKETS
// ==========================================
window.onload = async () => {
    restaurarMemoriaDoSom();
    atualizarBadgeMesasGlobal();
    // Busca o tempo de entrega global do banco de dados
    try {
        const resConf = await fetch(`${API_URL}/configuracoes`);
        const confs = await resConf.json();
        if (confs.tempo_entrega) {
            tempoEntregaGlobal = parseInt(confs.tempo_entrega);
        }
    } catch(e) { console.log("Erro ao buscar tempo, usando 45 min padrão."); }

    carregarPedidos();

    // Conecta no rádio do servidor para atualização em tempo real
    if (typeof io !== 'undefined') {
        const socket = io('https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host');
        
        // 🔔 Canal EXCLUSIVO de Pedido Novo do Cardápio Online (Toca o sininho e atualiza)
        socket.on('novo_pedido_kanban', (dados) => {
            console.log("🔔 Novo pedido recebido do Cardápio Online!", dados);
            tocarCampainha();
            carregarPedidos(); 
        });

        // 🔇 Canal EXCLUSIVO de Mudança de Etapa / Baixa do Entregador (Apenas move os cards em silêncio)
        socket.on('status_pedido_atualizado', (dados) => {
            console.log("🔇 Etapa do pedido atualizada em silêncio:", dados);
            carregarPedidos(); 
        });

        // 🔄 Se a internet oscilar e o rádio reconectar, puxa os pedidos imediatamente
        socket.on('connect', () => {
            carregarPedidos();
        });
    }

    // 🛡️ Ronda de segurança a cada 30 segundos (caso o Wi-Fi pisque na hora do Webhook)
    setInterval(carregarPedidos, 30000);
};

// Função para buscar mesas ativas e atualizar o ícone no menu lateral
async function atualizarBadgeMesasGlobal() {
    try {
        // Usa a sua API da Icesoft para verificar
        const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';
        const cracha = localStorage.getItem('icesoft_token');
        const resposta = await fetch(`${API_URL}/mesas`, {
            headers: { 'Authorization': `Bearer ${cracha}` }
        });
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