const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';

// Variáveis para guardar as instâncias dos gráficos
let chartEvolucao, chartPagamentos, chartOrigem, chartProdutos, chartDias, chartHorarios, chartTicketMedio, chartRitmo;

// Estado dos filtros do Radar de Ritmo do Dia
let ritmoConfig = { metrica: 'pedidos', canal: 'todos' };
let intervaloRadar = null;

window.onload = () => {
    carregarDashboard();
    carregarRadarRitmo();
    if (intervaloRadar) clearInterval(intervaloRadar);
    intervaloRadar = setInterval(carregarRadarRitmo, 5 * 60 * 1000); // Atualiza de 5 em 5 minutos
};

async function carregarDashboard() {
    let inicioInput = document.getElementById('filtro-inicio').value;
    let fimInput = document.getElementById('filtro-fim').value;

    // 1. Preenche as datas automaticamente se for a primeira vez
    if (!inicioInput || !fimInput) {
        const hoje = new Date();
        const trintaDias = new Date();
        trintaDias.setDate(hoje.getDate() - 30);
        
        // 👇 NOVO: Força o fuso brasileiro para não adiantar 1 dia por causa do UTC
        const formatarYMD = (data) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(data);
        
        inicioInput = formatarYMD(trintaDias);
        fimInput = formatarYMD(hoje);
        
        document.getElementById('filtro-inicio').value = inicioInput;
        document.getElementById('filtro-fim').value = fimInput;
    }

    try {
        // 2. Busca as vendas com a fechadura de segurança
        const cracha = localStorage.getItem('icesoft_token');
        const resposta = await fetch(`${API_URL}/vendas?inicio=${inicioInput}&fim=${fimInput}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${cracha}`
            }
        });

        // Se o servidor expulsar (token inválido), manda pro login
        if (resposta.status === 401 || resposta.status === 403) {
             fazerLogout();
             return;
        }

        let vendas = await resposta.json();
        
        // 3. Remove TODOS os cancelamentos (incluindo Pix Expirado) e pedidos ainda Aguardando Pagamento
        const vendasValidas = vendas.filter(v => {
            const st = String(v.status || '').toLowerCase().trim();
            return !st.includes('cancelad') && st !== 'aguardando pagamento';
        });

        // --- COMEÇO DO CÓDIGO DE HORÁRIOS E TICKET MÉDIO ---
        let contagemHorarios = new Array(24).fill(0);
        let valorHorarios = new Array(24).fill(0); // Guarda o dinheiro ganho em cada hora

        vendasValidas.forEach(v => {
            if (v.data_hora) {
                let dataDoPedido = new Date(v.data_hora);
                // Força o fuso de Brasília igual aos gráficos diários
                let horaTexto = new Intl.DateTimeFormat('pt-BR', {
                    timeZone: 'America/Sao_Paulo',
                    hour: '2-digit',
                    hour12: false
                }).format(dataDoPedido);
                let horaQueSaiu = parseInt(horaTexto, 10) % 24;
                
                contagemHorarios[horaQueSaiu]++; // Conta 1 pedido
                valorHorarios[horaQueSaiu] += parseFloat(v.valor_total || 0); // Soma o dinheiro
            }
        });

        // Calcula a média dividindo o dinheiro ganho pelos pedidos feitos na hora
        let ticketMedioHorarios = new Array(24).fill(0);
        for(let i = 0; i < 24; i++) {
            if (contagemHorarios[i] > 0) {
                // Arredonda para 2 casas decimais como número
                ticketMedioHorarios[i] = Number((valorHorarios[i] / contagemHorarios[i]).toFixed(2));
            }
        }

        desenharGraficoHorarios(contagemHorarios);
        desenharGraficoTicketMedio(ticketMedioHorarios);
        // --- FIM DO CÓDIGO DE HORÁRIOS E TICKET MÉDIO ---

        processarMetricasEGraficos(vendasValidas);

    } catch (erro) {
        console.error("Erro ao carregar Dashboard:", erro);
        alert("Falha ao puxar os dados. Verifique sua conexão com o servidor Icesoft.");
    }
}

function processarMetricasEGraficos(vendas) {
    let faturamentoTotal = 0;
    let pedidosValidos = vendas.length;

    // 👇 NOVAS VARIÁVEIS PARA TICKET MÉDIO SEPARADO
    let faturamentoDelivery = 0;
    let pedidosDelivery = 0;
    let faturamentoSalo = 0;
    let pedidosSalo = 0;

    let contagemPagamentos = {};
    let contagemOrigem = {};
    let contagemProdutos = {};
    let faturamentoPorDiaDaSemana = [0, 0, 0, 0, 0, 0, 0]; 
    let faturamentoPorData = {}; 

    vendas.forEach(v => {
        let valor = parseFloat(v.valor_total || v.total || 0);
        faturamentoTotal += valor;

        // --- FORMA DE PAGAMENTO (Lê pagamentos divididos igual ao Fechamento de Caixa) ---
        let usouDetalhes = false;
        if (v.pagamentos_detalhes) {
            let pd = v.pagamentos_detalhes;
            if (typeof pd === 'string') {
                try { pd = JSON.parse(pd); } catch (e) { pd = null; }
            }
            if (pd && typeof pd === 'object') {
                const vDin = parseFloat(pd.dinheiro || 0);
                const vPix = parseFloat(pd.pix || 0);
                const vCartao = parseFloat(pd.cartao || 0);
                const vOutros = parseFloat(pd.outros || 0);
                if (vDin + vPix + vCartao + vOutros > 0) {
                    if (vDin > 0) contagemPagamentos['Dinheiro'] = (contagemPagamentos['Dinheiro'] || 0) + vDin;
                    if (vPix > 0) contagemPagamentos['Pix'] = (contagemPagamentos['Pix'] || 0) + vPix;
                    if (vCartao > 0) contagemPagamentos['Cartão'] = (contagemPagamentos['Cartão'] || 0) + vCartao;
                    if (vOutros > 0) contagemPagamentos['Outros'] = (contagemPagamentos['Outros'] || 0) + vOutros;
                    usouDetalhes = true;
                }
            }
        }
        if (!usouDetalhes) {
            let pag = v.forma_pagamento ? String(v.forma_pagamento).split('(')[0].trim() : 'Não Informado';
            if (pag.toLowerCase().includes('pix')) pag = 'Pix';
            contagemPagamentos[pag] = (contagemPagamentos[pag] || 0) + valor;
        }

        // --- ORIGEM (CANAIS) E TICKET MÉDIO SEPARADO ---
        let origem = v.origem || 'Balcão';
        contagemOrigem[origem] = (contagemOrigem[origem] || 0) + 1;

        // 👇 LÓGICA DE SEPARAÇÃO: DELIVERY (Próprio + Apps + WhatsApp) VS SALÃO (Balcão/Mesas)
        const origemLower = origem.toLowerCase();
        const ehDelivery = origemLower.includes('delivery') ||
            origemLower.includes('ifood') ||
            origemLower.includes('aiqfome') ||
            origemLower.includes('whatsapp') ||
            origemLower.includes('cardápio') ||
            origemLower.includes('cardapio') ||
            origemLower.includes('online');

        if (ehDelivery) {
            faturamentoDelivery += valor;
            pedidosDelivery++;
        } else {
            faturamentoSalo += valor;
            pedidosSalo++;
        }

        // --- DATAS E DIAS DA SEMANA ---
        if (v.data_hora) {
            let dataGeral = new Date(v.data_hora);
            let dataFormatadaLocal = new Intl.DateTimeFormat('fr-CA', { 
                timeZone: 'America/Sao_Paulo', 
                year: 'numeric', 
                month: '2-digit', 
                day: '2-digit' 
            }).format(dataGeral);
            
            const [anoV, mesV, diaV] = dataFormatadaLocal.split('-');
            let dataObjeto = new Date(anoV, mesV - 1, diaV, 12, 0, 0); 

            faturamentoPorDiaDaSemana[dataObjeto.getDay()] += valor;
            faturamentoPorData[dataFormatadaLocal] = (faturamentoPorData[dataFormatadaLocal] || 0) + valor;
        }

        // --- PRODUTOS (Respeita a quantidade real vendida e limpa prefixos) ---
        let itensLidos = v.itens;
        if (typeof itensLidos === 'string') {
            if (itensLidos.includes("[object")) return; 
            if (itensLidos.trim().startsWith('[')) {
                try { itensLidos = JSON.parse(itensLidos); } catch(e) {}
            }
        }

        if (Array.isArray(itensLidos)) {
            itensLidos.forEach(item => {
                let nome = typeof item === 'string' ? item : (item.nome || item.produto_nome || item.nomeBase || "");
                let qtd = (typeof item === 'object' && item !== null) ? (Number(item.quantidade) || 1) : 1;
                if (nome && !nome.toLowerCase().includes('taxa de entrega')) {
                    let nomeLimpo = nome
                        .replace(/^(delivery:|balcão:|balcao:|🔥 oferta:|🎁 \[resgate\])\s*/gi, '')
                        .split('(')[0]
                        .trim();
                    if (nomeLimpo) contagemProdutos[nomeLimpo] = (contagemProdutos[nomeLimpo] || 0) + qtd;
                }
            });
        } else if (typeof itensLidos === 'string') {
            let textoLimpo = itensLidos.replace(/(Balcão:|Delivery:|Mesa\s\d+\s?-)\s*/gi, '');
            let nomeBase = textoLimpo.split('(')[0].trim();
            if (nomeBase && !nomeBase.toLowerCase().includes('taxa de entrega')) {
                contagemProdutos[nomeBase] = (contagemProdutos[nomeBase] || 0) + 1;
            }
        }
    });

    // --- ATUALIZAR OS KPIs VISUAIS ---
    document.getElementById('kpi-faturamento').innerText = `R$ ${faturamentoTotal.toFixed(2).replace('.', ',')}`;
    document.getElementById('kpi-pedidos').innerText = pedidosValidos;
    
    // Ticket Geral
    let ticketGeral = pedidosValidos > 0 ? (faturamentoTotal / pedidosValidos).toFixed(2) : '0.00';
    document.getElementById('kpi-ticket').innerText = `R$ ${ticketGeral.replace('.', ',')}`;

    // 👇 NOVO: Calculando e injetando os tickets separados
    let ticketDelivery = pedidosDelivery > 0 ? (faturamentoDelivery / pedidosDelivery).toFixed(2) : '0.00';
    let ticketSalo = pedidosSalo > 0 ? (faturamentoSalo / pedidosSalo).toFixed(2) : '0.00';

    const elTicketDelivery = document.getElementById('ticket-delivery');
    const elTicketBalcao = document.getElementById('ticket-balcao');

    if(elTicketDelivery) {
        elTicketDelivery.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1.1rem;">two_wheeler</span> Delivery: R$ ${ticketDelivery.replace('.', ',')}`;
    }
    if(elTicketBalcao) {
        elTicketBalcao.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1.1rem;">storefront</span> Salão: R$ ${ticketSalo.replace('.', ',')}`;
    }

    // --- DESENHAR OS GRÁFICOS ---
    desenharGraficoEvolucao(faturamentoPorData);
    desenharGraficoDonut('graficoPagamentos', contagemPagamentos, chartPagamentos, (c) => chartPagamentos = c);
    desenharGraficoDonut('graficoOrigem', contagemOrigem, chartOrigem, (c) => chartOrigem = c, ['#00bcd4', '#e91e63', '#ff9800', '#4CAF50', '#9C27B0']);
    desenharGraficoTopProdutos(contagemProdutos);
    desenharGraficoDiasSemana(faturamentoPorDiaDaSemana);
}

// ==========================================
// FUNÇÕES DE DESENHO (CHART.JS)
// ==========================================

function desenharGraficoEvolucao(dadosPorData) {
    const ctx = document.getElementById('graficoEvolucao').getContext('2d');
    if (chartEvolucao) chartEvolucao.destroy();

    // Ordena as datas cronologicamente (YYYY-MM-DD)
    const datasOrdenadas = Object.keys(dadosPorData).sort();
    const valores = datasOrdenadas.map(data => dadosPorData[data]);
    
    // Formata a data para Dia/Mês apenas para a exibição na tela
    const labelsFormatadas = datasOrdenadas.map(d => d.split('-').reverse().slice(0, 2).join('/'));

    chartEvolucao = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labelsFormatadas,
            datasets: [{
                label: 'Faturamento (R$)',
                data: valores,
                borderColor: '#00bcd4',
                backgroundColor: 'rgba(0, 188, 212, 0.2)',
                borderWidth: 3,
                pointBackgroundColor: '#e91e63',
                fill: true,
                tension: 0.4
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { y: { beginAtZero: true } }
        }
    });
}

function desenharGraficoDonut(idCanvas, dadosObjeto, chartAtual, setChartRef, coresCustomizadas) {
    const ctx = document.getElementById(idCanvas).getContext('2d');
    if (chartAtual) chartAtual.destroy();

    const labels = Object.keys(dadosObjeto);
    const valores = Object.values(dadosObjeto);
    const cores = coresCustomizadas || ['#25D366', '#e91e63', '#00bcd4', '#FFC107', '#9C27B0'];

    const novoChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{ data: valores, backgroundColor: cores, borderWidth: 2, borderColor: '#fff' }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            cutout: '65%',
            plugins: {
                legend: { position: 'right', labels: { boxWidth: 12, font: { family: 'Poppins' } } }
            }
        }
    });
    setChartRef(novoChart);
}

function desenharGraficoTopProdutos(contagemProdutos) {
    const ctx = document.getElementById('graficoTopProdutos').getContext('2d');
    if (chartProdutos) chartProdutos.destroy();

    // Pega o top 10 que mais vendeu
    const ordenado = Object.entries(contagemProdutos).sort((a, b) => b[1] - a[1]).slice(0, 10);
    
    chartProdutos = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ordenado.map(i => i[0]),
            datasets: [{
                label: 'Unidades Vendidas',
                data: ordenado.map(i => i[1]),
                backgroundColor: '#e91e63',
                borderRadius: 4
            }]
        },
        options: {
            indexAxis: 'y', // Barra horizontal
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { x: { beginAtZero: true } }
        }
    });
}

function desenharGraficoDiasSemana(dadosDaSemana) {
    const ctx = document.getElementById('graficoDiasSemana').getContext('2d');
    if (chartDias) chartDias.destroy();

    chartDias = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'],
            datasets: [{
                label: 'Faturamento Total (R$)',
                data: dadosDaSemana,
                backgroundColor: '#FF9800',
                borderRadius: 8
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { y: { beginAtZero: true } }
        }
    });
}

function desenharGraficoHorarios(dadosHorarios) {
    const ctx = document.getElementById('graficoHorarios').getContext('2d');
    if (chartHorarios) chartHorarios.destroy();

    const labelsHoras = [
        '00h', '01h', '02h', '03h', '04h', '05h', '06h', '07h', 
        '08h', '09h', '10h', '11h', '12h', '13h', '14h', '15h', 
        '16h', '17h', '18h', '19h', '20h', '21h', '22h', '23h'
    ];

    chartHorarios = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labelsHoras,
            datasets: [{
                label: 'Qtd. de Pedidos',
                data: dadosHorarios,
                backgroundColor: '#9C27B0', // Cor roxa para destacar!
                borderRadius: 4
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } }
        }
    });
}

function desenharGraficoTicketMedio(dadosTicket) {
    const ctx = document.getElementById('graficoTicketMedio').getContext('2d');
    if (chartTicketMedio) chartTicketMedio.destroy();

    const labelsHoras = [
        '00h', '01h', '02h', '03h', '04h', '05h', '06h', '07h', 
        '08h', '09h', '10h', '11h', '12h', '13h', '14h', '15h', 
        '16h', '17h', '18h', '19h', '20h', '21h', '22h', '23h'
    ];

    chartTicketMedio = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labelsHoras,
            datasets: [{
                label: 'Ticket Médio (R$)',
                data: dadosTicket,
                borderColor: '#4CAF50', // Verde dinheiro!
                backgroundColor: 'rgba(76, 175, 80, 0.2)',
                borderWidth: 3,
                pointBackgroundColor: '#4CAF50',
                pointRadius: 4,
                fill: true,
                tension: 0.4 // Deixa a linha suave e curvada
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { 
                y: { 
                    beginAtZero: true,
                    ticks: { callback: function(value) { return 'R$ ' + value; } }
                },
                x: { grid: { display: false } }
            }
        }
    });
}

// ==========================================
// 📡 FUNÇÕES DO RADAR DE RITMO DO DIA
// ==========================================

function mudarFiltroRitmo(tipo, valor) {
    ritmoConfig[tipo] = valor;

    // Atualiza o destaque visual dos botões
    if (tipo === 'metrica') {
        document.getElementById('btn-ritmo-pedidos')?.classList.toggle('ativo', valor === 'pedidos');
        document.getElementById('btn-ritmo-faturamento')?.classList.toggle('ativo', valor === 'faturamento');
    } else if (tipo === 'canal') {
        document.getElementById('btn-canal-todos')?.classList.toggle('ativo', valor === 'todos');
        document.getElementById('btn-canal-delivery')?.classList.toggle('ativo', valor === 'delivery');
        document.getElementById('btn-canal-salao')?.classList.toggle('ativo', valor === 'salao');
    }

    carregarRadarRitmo();
}

function formatarValorRitmo(valor, metrica) {
    const n = Number(valor) || 0;
    if (metrica === 'faturamento') {
        return `R$ ${n.toFixed(2).replace('.', ',')}`;
    }
    return Number.isInteger(n) ? `${n} ped.` : `${n.toFixed(1).replace('.', ',')} ped.`;
}

async function carregarRadarRitmo() {
    const elSub = document.getElementById('radar-subtitulo');
    if (!elSub) return;

    try {
        const cracha = localStorage.getItem('icesoft_token');
        const url = `${API_URL}/relatorios/ritmo-hoje?metrica=${ritmoConfig.metrica}&canal=${ritmoConfig.canal}`;
        const resposta = await fetch(url, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${cracha}` }
        });

        if (resposta.status === 401 || resposta.status === 403) {
            fazerLogout();
            return;
        }
        if (!resposta.ok) throw new Error('Falha ao consultar radar');

        const dados = await resposta.json();
        const met = dados.metrica;
        const qtdRef = (dados.tabela_dias || []).length;
        const nomeCanal = dados.canal === 'delivery' ? 'Só Delivery' : (dados.canal === 'salao' ? 'Só Salão' : 'Todos os Canais');

        // 1. Cabeçalho e aviso de feriado
        const tagFeriado = dados.eh_feriado_hoje ? ' · ⚠️ Hoje é feriado (referência de dias normais)' : '';
        elSub.innerText = `${dados.dia_semana} (${nomeCanal}) · Acumulado de 5 em 5 min vs. últimos ${qtdRef} dias iguais${tagFeriado}`;
        document.getElementById('radar-badge-ao-vivo').innerText = `ATUALIZADO ${dados.hora_atual} · AUTO 5 MIN`;

        // 2. Diagnóstico + Teste no passado (Backtest)
        const boxDiag = document.getElementById('radar-diagnostico');
        boxDiag.className = `radar-diagnostico ${dados.diagnostico.status}`;
        document.getElementById('radar-diag-titulo').innerText = dados.diagnostico.titulo;
        document.getElementById('radar-diag-desc').innerText = dados.diagnostico.texto;

        const elBacktest = document.getElementById('radar-backtest-badge');
        if (dados.backtest && dados.backtest.dias_testados > 0 && dados.backtest.erro_metodo !== null) {
            const un = met === 'faturamento' ? 'R$ ' : '';
            const suf = met === 'faturamento' ? '' : ' ped.';
            const eMet = met === 'faturamento' ? dados.backtest.erro_metodo.toFixed(0) : dados.backtest.erro_metodo.toFixed(1).replace('.', ',');
            const eMed = met === 'faturamento' ? dados.backtest.erro_mediana.toFixed(0) : dados.backtest.erro_mediana.toFixed(1).replace('.', ',');
            elBacktest.style.display = 'block';
            elBacktest.innerHTML = `Precisão no passado (${dados.backtest.dias_testados} dias): erro médio <b>${un}${eMet}${suf}</b> vs. <b>${un}${eMed}${suf}</b> na mediana pura`;
        } else {
            elBacktest.style.display = 'none';
        }

        // 3. Mini KPIs
        document.getElementById('radar-hora-corte').innerText = dados.hora_corte;
        document.getElementById('radar-val-hoje').innerText = formatarValorRitmo(dados.resumo.hoje_atual, met);

        const sinalVar = dados.resumo.variacao_vs_mediana_pct > 0 ? '+' : '';
        document.getElementById('radar-comp-hoje').innerText =
            `Mediana até agora: ${formatarValorRitmo(dados.resumo.mediana_ate_agora, met)} (${sinalVar}${dados.resumo.variacao_vs_mediana_pct}%)`;

        document.getElementById('radar-val-projecao').innerText = formatarValorRitmo(dados.resumo.projecao_final, met);
        document.getElementById('radar-comp-projecao').innerText =
            `Normal: ${formatarValorRitmo(dados.resumo.q1_final, met)} a ${formatarValorRitmo(dados.resumo.q3_final, met)}`;

        const varSem = dados.pulso_semana.variacao_pct;
        const elPulso = document.getElementById('radar-val-pulso');
        elPulso.innerText = `${varSem > 0 ? '+' : ''}${varSem}%`;
        elPulso.style.color = varSem > 5 ? '#2e7d32' : (varSem < -5 ? '#d84315' : '#455a64');
        document.getElementById('radar-comp-pulso').innerText = dados.pulso_semana.dias_usados.length > 0
            ? `Baseado nos últimos ${dados.pulso_semana.dias_usados.length} dias fechados`
            : 'Sem dias fechados recentes suficientes';

        document.getElementById('radar-val-cardapio').innerText = `${dados.pulso_cardapio.visitas_hoje} visitas`;
        document.getElementById('radar-comp-cardapio').innerText =
            `Mediana até ${dados.hora_corte}: ${dados.pulso_cardapio.visitas_mediana} visitas únicas`;

        // 4. Desenha gráfico e preenche tabela de transparência
        desenharGraficoRitmo(dados);
        renderizarTabelaRitmo(dados);

    } catch (erro) {
        console.error('Erro ao carregar Radar de Ritmo:', erro);
        elSub.innerText = 'Não foi possível carregar o Radar de Ritmo agora. Tente atualizar.';
    }
}

function desenharGraficoRitmo(dados) {
    const canvas = document.getElementById('graficoRitmoHoje');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (chartRitmo) chartRitmo.destroy();

    const ehFat = dados.metrica === 'faturamento';
    const serieHoje = dados.grafico.hoje || [];

    // Destaca apenas a bolinha da última leitura de hoje
    let ultimoIdxHoje = -1;
    for (let i = serieHoje.length - 1; i >= 0; i--) {
        if (serieHoje[i] !== null && serieHoje[i] !== undefined) {
            ultimoIdxHoje = i;
            break;
        }
    }
    const raiosHoje = serieHoje.map((_, idx) => idx === ultimoIdxHoje ? 5 : 0);

    // Plugin leve para desenhar a plaquinha com o número atual na ponta da linha laranja
    const pluginBadgeHoje = {
        id: 'pluginBadgeHoje',
        afterDatasetsDraw(chart) {
            if (ultimoIdxHoje === -1) return;
            const meta = chart.getDatasetMeta(4);
            const ponto = meta?.data?.[ultimoIdxHoje];
            if (!ponto) return;

            const val = serieHoje[ultimoIdxHoje];
            const texto = ehFat ? `R$ ${Number(val).toFixed(0)}` : String(Math.round(val));
            const c = chart.ctx;
            c.save();
            c.font = '700 12px Poppins, sans-serif';
            const largura = c.measureText(texto).width + 14;
            const altura = 22;
            const x = Math.min(Math.max(ponto.x - largura / 2, chart.chartArea.left + 2), chart.chartArea.right - largura - 2);
            const y = Math.max(ponto.y - 30, chart.chartArea.top + 4);

            c.fillStyle = '#ff6f00';
            if (c.roundRect) {
                c.beginPath();
                c.roundRect(x, y, largura, altura, 6);
                c.fill();
            } else {
                c.fillRect(x, y, largura, altura);
            }
            c.fillStyle = '#ffffff';
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(texto, x + largura / 2, y + altura / 2);
            c.restore();
        }
    };

    chartRitmo = new Chart(ctx, {
        type: 'line',
        data: {
            labels: dados.grafico.labels,
            datasets: [
                {
                    label: '_q1_oculto',
                    data: dados.grafico.q1,
                    borderColor: 'transparent',
                    backgroundColor: 'transparent',
                    pointRadius: 0,
                    fill: false,
                    tension: 0.25
                },
                {
                    label: 'Faixa normal (metade do meio)',
                    data: dados.grafico.q3,
                    borderColor: 'transparent',
                    backgroundColor: 'rgba(0, 188, 212, 0.18)',
                    pointRadius: 0,
                    fill: '-1', // Preenche apenas entre Q1 e Q3
                    tension: 0.25
                },
                {
                    label: `Mediana (${dados.dia_semana})`,
                    data: dados.grafico.mediana,
                    borderColor: '#0097a7',
                    borderDash: [6, 5],
                    borderWidth: 2,
                    pointRadius: 0,
                    fill: false,
                    tension: 0.25
                },
                {
                    label: 'Projeção até fechar',
                    data: dados.grafico.projecao,
                    borderColor: 'rgba(255, 111, 0, 0.65)',
                    borderDash: [3, 4],
                    borderWidth: 2,
                    pointRadius: 0,
                    fill: false,
                    tension: 0.25
                },
                {
                    label: 'Hoje (Acumulado)',
                    data: serieHoje,
                    borderColor: '#ff6f00',
                    backgroundColor: '#ff6f00',
                    borderWidth: 3,
                    pointRadius: raiosHoje,
                    pointHoverRadius: 6,
                    fill: false,
                    tension: 0.2
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        boxWidth: 14,
                        font: { family: 'Poppins', size: 12 },
                        filter: (item) => item.text !== '_q1_oculto'
                    }
                },
                tooltip: {
                    filter: (ctxItem) => ctxItem.dataset.label !== '_q1_oculto',
                    callbacks: {
                        label: (ctxItem) => {
                            if (ctxItem.raw === null || ctxItem.raw === undefined) return null;
                            if (ctxItem.dataset.label.startsWith('Faixa normal')) {
                                const q1Val = dados.grafico.q1[ctxItem.dataIndex];
                                const q3Val = dados.grafico.q3[ctxItem.dataIndex];
                                return `Faixa normal: ${formatarValorRitmo(q1Val, dados.metrica)} a ${formatarValorRitmo(q3Val, dados.metrica)}`;
                            }
                            return `${ctxItem.dataset.label}: ${formatarValorRitmo(ctxItem.raw, dados.metrica)}`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { maxTicksLimit: 12, font: { family: 'Poppins', size: 11 } }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        font: { family: 'Poppins', size: 11 },
                        callback: (val) => ehFat ? `R$ ${val}` : val
                    }
                }
            }
        },
        plugins: [pluginBadgeHoje]
    });
}

function renderizarTabelaRitmo(dados) {
    const tbody = document.getElementById('radar-tabela-corpo');
    const thAte = document.getElementById('radar-th-ate-agora');
    const elFer = document.getElementById('radar-info-feriados');
    if (!tbody) return;

    thAte.innerText = `Até ${dados.hora_corte}`;
    elFer.innerText = (dados.feriados_pulados && dados.feriados_pulados.length > 0)
        ? `Feriados ignorados: ${dados.feriados_pulados.join(', ')}`
        : 'Nenhum feriado no recorte';

    if (!dados.tabela_dias || dados.tabela_dias.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:#888;">Ainda não há histórico suficiente para este dia da semana.</td></tr>';
        return;
    }

    tbody.innerHTML = dados.tabela_dias.map(item => `
        <tr>
            <td><strong>${item.data}</strong></td>
            <td>${formatarValorRitmo(item.ate_agora, dados.metrica)}</td>
            <td><strong>${formatarValorRitmo(item.total_dia, dados.metrica)}</strong></td>
        </tr>
    `).join('');
}