const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';
let clientesGlobais = [];
let configsFidelidade = { ativo: false, meta: 10, tipo: 'porcentagem', valor: 0, minPonto: 0, minResgate: 0 };

async function iniciarCRM() {
    await carregarConfigs();
    await carregarClientes();
}

async function carregarConfigs() {
    try {
        const res = await fetch(`${API_URL}/configuracoes`);
        const configs = await res.json();
        
        configsFidelidade.ativo = configs.fidelidade_ativo === 'true';
        configsFidelidade.meta = Number(configs.fidelidade_meta) || 10;
        configsFidelidade.tipo = configs.fidelidade_tipo || 'porcentagem';
        configsFidelidade.valor = Number(configs.fidelidade_valor) || 0;
        // 👇 Carrega as novas regras do banco
        configsFidelidade.minPonto = Number(configs.fidelidade_min_ponto) || 0;
        configsFidelidade.minResgate = Number(configs.fidelidade_min_resgate) || 0;

        document.getElementById('fidelidade-ativo').value = configs.fidelidade_ativo || 'false';
        document.getElementById('fidelidade-meta').value = configsFidelidade.meta;
        document.getElementById('fidelidade-tipo').value = configsFidelidade.tipo;
        document.getElementById('fidelidade-valor').value = configsFidelidade.valor;
        // 👇 Preenche as caixinhas na tela
        document.getElementById('fidelidade-min-ponto').value = configsFidelidade.minPonto;
        document.getElementById('fidelidade-min-resgate').value = configsFidelidade.minResgate;
    } catch (e) {
        console.error("Erro ao carregar configurações de fidelidade:", e);
    }
}

async function salvarConfigFidelidade() {
    const btn = document.querySelector('.btn-salvar');
    btn.innerText = 'Salvando...';

    const payload = {
        fidelidade_ativo: document.getElementById('fidelidade-ativo').value,
        fidelidade_meta: document.getElementById('fidelidade-meta').value,
        fidelidade_tipo: document.getElementById('fidelidade-tipo').value,
        fidelidade_valor: document.getElementById('fidelidade-valor').value,
        // 👇 Adicionamos as novas regras no pacote que vai pro servidor
        fidelidade_min_ponto: document.getElementById('fidelidade-min-ponto').value,
        fidelidade_min_resgate: document.getElementById('fidelidade-min-resgate').value
    };

    try {
        const cracha = localStorage.getItem('icesoft_token');
        const res = await fetch(`${API_URL}/configuracoes`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${cracha}`
            },
            body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('Falha ao salvar');
        
        await carregarConfigs();
        await carregarClientes(); // Recalcula pedidos válidos no servidor e atualiza a tabela!
        
        btn.innerText = 'Salvo! ✅';
        setTimeout(() => btn.innerText = 'Salvar Regras', 2000);
    } catch (e) {
        alert("Erro ao salvar regras de fidelidade.");
        btn.innerText = 'Salvar Regras';
    }
}

async function carregarClientes() {  
 try {  
 // 1. Pega o crachá do bolso do navegador
 const cracha = localStorage.getItem('icesoft_token');
 
 // 2. Mostra o crachá na porta do servidor
 const res = await fetch(`${API_URL}/crm/clientes`, {
     method: 'GET',
     headers: {
         'Authorization': `Bearer ${cracha}`
     }
 });  
 
 // Se o servidor expulsar (token inválido), manda pro login
 if (res.status === 401 || res.status === 403) {
     fazerLogout();
     return;
 }
 
 clientesGlobais = await res.json();  
 filtrarClientes();  
 atualizarContadoresKPI();
 } catch (e) {
        document.getElementById('tabela-clientes').innerHTML = '<tr><td colspan="4" style="text-align:center; color:red;">Erro ao carregar clientes.</td></tr>';
    }
}

function renderizarTabela(lista) {
    const tbody = document.getElementById('tabela-clientes');
    tbody.innerHTML = '';

    if (lista.length === 0) {
        return tbody.innerHTML = '<tr><td colspan="4" style="text-align: center;">Nenhum cliente registrado ainda.</td></tr>';
    }

    lista.forEach(cliente => {
        const nomeLimpo = cliente.nome || "Cliente não identificado";
        const totalGasto = Number(cliente.total_gasto).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        
        // --- INÍCIO: FAROL DE RETENÇÃO ---
        const dataUltimaCompra = new Date(cliente.ultima_compra);
        const hoje = new Date();
        const diffDias = Math.floor((hoje - dataUltimaCompra) / (1000 * 60 * 60 * 24));
        
        let corFarol = '#25D366'; // Verde (Ativo - < 15 dias)
        let textoStatus = 'Ativo';
        
        // 🛡️ Previne falha caso a data seja inválida ou muito antiga
        if (isNaN(diffDias) || diffDias >= 30) {
            corFarol = '#f44336'; 
            textoStatus = 'Inativo'; 
        } else if (diffDias >= 15) {
            corFarol = '#ff9800'; 
            textoStatus = 'Em Risco'; 
        }

        const textoExibicaoDias = isNaN(diffDias) ? 'Desconhecido' : `há ${diffDias} dias`;

        // Monta a data com a bolinha colorida e o contador de dias
        const ultimaCompra = `
            <div style="display: flex; align-items: center; gap: 8px;">
                <span style="width: 12px; height: 12px; border-radius: 50%; background-color: ${corFarol}; box-shadow: 0 0 5px ${corFarol};" title="${textoStatus}"></span>
                <span style="font-weight: 600;">${isNaN(dataUltimaCompra.getTime()) ? '--/--/----' : dataUltimaCompra.toLocaleDateString('pt-BR')}</span>
            </div>
            <div style="font-size: 0.8rem; color: #888; margin-top: 3px; margin-left: 20px;">
                ${textoExibicaoDias} (${textoStatus})
            </div>
        `;
        // --- FIM: FAROL DE RETENÇÃO ---

        // 👇 Contagem real de pedidos que atingiram o valor mínimo (ex: R$ 30,00)
        const pedidosFeitos = Number(cliente.pedidos_fidelidade !== undefined ? cliente.pedidos_fidelidade : cliente.total_pedidos);
        const totalPedidosGeral = Number(cliente.total_pedidos || 0);
        const premiosUsados = Number(cliente.premios_usados || 0);

        // Lógica Visual da Fidelidade (Sincronizada com o Cardápio Digital)
        let htmlFidelidade = '<span style="color:#999; font-size: 0.85rem;">Programa Desligado</span>';
        
        let faltamParaPremio = 0;
        let premiosDispCliente = 0;

        if (configsFidelidade.ativo) {
            const meta = configsFidelidade.meta;
            const premiosGanhos = Math.floor(pedidosFeitos / meta);
            const premiosDisponiveis = Math.max(0, premiosGanhos - premiosUsados);
            const progressoAtual = pedidosFeitos % meta; 
            const temPremioAguardando = premiosDisponiveis > 0;

            // Progresso Dotado: espelha exatamente a cartela do cliente (+1 selo presente de boas-vindas)
            const metaExibicao = meta + 1;
            const selosExibidos = progressoAtual + 1;
            faltamParaPremio = meta - progressoAtual;
            premiosDispCliente = premiosDisponiveis;
            
            const porcentagemBarra = (temPremioAguardando && progressoAtual === 0) ? 100 : (selosExibidos / metaExibicao) * 100;
            const corBarra = temPremioAguardando ? '#25D366' : '#e91e63';
            const badgeQuaseLa = (!temPremioAguardando && faltamParaPremio <= 2)
                ? `<span style="background: #fff3e0; color: #e65100; border: 1px solid #ffcc80; padding: 2px 6px; border-radius: 10px; font-size: 0.68rem; font-weight: 800; margin-left: 5px;">🔥 Falta ${faltamParaPremio}</span>`
                : '';
            
            const textoStatus = temPremioAguardando 
                ? `<span class="premio-destravado">🎁 ${premiosDisponiveis} Prêmio(s) Disponível(is)!</span> <span style="font-size: 0.75rem; color: #666; font-weight: bold; margin-left: 4px;">(${selosExibidos}/${metaExibicao})</span>`
                : `<span class="status-fidelidade">${selosExibidos} / ${metaExibicao} selos</span>${badgeQuaseLa}`;

            htmlFidelidade = `
                <div>
                    ${textoStatus}
                    <div class="barra-fundo">
                        <div class="barra-progresso" style="width: ${porcentagemBarra}%; background-color: ${corBarra};"></div>
                    </div>
                    <div style="font-size: 0.7rem; color: #888; margin-top: 3px;">
                        Cartela: <strong>🎁 + ${progressoAtual}/${meta}</strong> (mín. R$ ${configsFidelidade.minPonto}) • Válidos: <strong>${pedidosFeitos}</strong> de ${totalPedidosGeral} | Usados: <strong>${premiosUsados}</strong>
                    </div>
                </div>
            `;
        }

        tbody.innerHTML += `
            <tr>
                <td>
                    <div style="font-weight: bold; color: #333; font-size: 1.05rem;">${nomeLimpo}</div>
                    <div style="color: #888; font-size: 0.85rem; margin-top: 2px;">📱 ${cliente.telefone}</div>
                    <div style="margin-top: 6px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <span style="background: #fff3e0; color: #e65100; font-size: 0.72rem; font-weight: 700; padding: 3px 8px; border-radius: 6px; border: 1px solid #ffe0b2; display: inline-flex; align-items: center; gap: 4px;" title="Produto mais comprado por este cliente">
                            ❤️ ${cliente.produto_favorito || 'Diversos'}
                        </span>
                        <!-- 👇 A MÁGICA: Badge de Pontos do Clube -->
                        <span style="background: #e0f7fa; color: #00838f; font-size: 0.72rem; font-weight: 700; padding: 3px 8px; border-radius: 6px; border: 1px solid #b2ebf2; display: inline-flex; align-items: center; gap: 4px;" title="Pontos atuais no Clube Icesoft">
                            🎁 ${cliente.pontos_clube || 0} pts
                        </span>
                        <button onclick="abrirModalZap('${cliente.telefone}', '${nomeLimpo.replace(/'/g, "\\'")}', '${String(cliente.produto_favorito || 'nosso cardápio').replace(/'/g, "\\'")}', ${premiosDispCliente}, ${faltamParaPremio})" style="background: #25D366; color: white; border: none; padding: 3px 8px; border-radius: 6px; cursor: pointer; font-size: 0.72rem; font-weight: 700; box-shadow: 0 2px 4px rgba(37,211,102,0.3); transition: 0.2s;">
                            💬 Enviar Promoção
                        </button>
                    </div>
                </td>
                <td style="font-weight: 900; color: #00bcd4;">${totalGasto}</td>
                <td style="color: #555;">${ultimaCompra}</td>
                <td style="width: 250px;">${htmlFidelidade}</td>
            </tr>
        `;
    });
}

// ==========================================
// SISTEMA DE FILTRO UNIFICADO (TEXTO + CARDS)
// ==========================================
let filtroStatusAtual = 'todos';
let limiteClientesAtual = 50;

function mudarLimite() {
    const select = document.getElementById('limite-exibicao');
    limiteClientesAtual = select.value === 'todos' ? 'todos' : Number(select.value);
    filtrarClientes();
}

function filtrarPorStatus(status) {
    // 1. Efeito Toggle: Se clicar no mesmo cartão que já está ativo, desmarca
    if (filtroStatusAtual === status) {
        filtroStatusAtual = 'todos';
    } else {
        filtroStatusAtual = status;
    }

    // 2. Atualiza o visual dos cartões na tela (Destaca o selecionado e apaga os outros)
    document.querySelectorAll('.card-kpi').forEach(card => {
        if (filtroStatusAtual === 'todos') {
            card.style.opacity = '1';
            card.style.transform = 'scale(1)';
        } else {
            if (card.dataset.status === filtroStatusAtual) {
                card.style.opacity = '1';
                card.style.transform = 'scale(1.02)'; // Dá um leve zoom no selecionado
            } else {
                card.style.opacity = '0.5'; // Apaga os não selecionados
                card.style.transform = 'scale(0.98)';
            }
        }
    });

    // 3. Roda a inteligência que redesenha a tabela
    filtrarClientes();
}

function filtrarClientes() {
    const termo = document.getElementById('busca-cliente').value.toLowerCase();
    const hoje = new Date();

    const filtrados = clientesGlobais.filter(c => {
        // --- REGRA 1: Passa no filtro de Texto? ---
        const nome = (c.nome || '').toLowerCase();
        const tel = (c.telefone || '').toLowerCase();
        const passouTexto = nome.includes(termo) || tel.includes(termo);

        // --- REGRA 2: Passa no filtro do Cartão (KPI)? ---
        let passouStatus = true;
        
        if (filtroStatusAtual !== 'todos') {
            let diffDias = 999; // Se não tem data, consideramos inativo
            if (c.ultima_compra) {
                const dataCompra = new Date(c.ultima_compra);
                if (!isNaN(dataCompra.getTime())) {
                    diffDias = Math.floor((hoje - dataCompra) / (1000 * 60 * 60 * 24));
                }
            }

            if (filtroStatusAtual === 'ativos') {
                passouStatus = (diffDias < 15);
            } else if (filtroStatusAtual === 'risco') {
                passouStatus = (diffDias >= 15 && diffDias < 30);
            } else if (filtroStatusAtual === 'inativos') {
                passouStatus = (diffDias >= 30);
            }
        }

        // O cliente só aparece na tabela se passar nos dois testes
        return passouTexto && passouStatus;
    });

    // 👇 A MÁGICA: Corta a lista de acordo com o limite escolhido
    let filtradosLimitados = filtrados;
    if (limiteClientesAtual !== 'todos') {
        filtradosLimitados = filtrados.slice(0, limiteClientesAtual);
    }

    renderizarTabela(filtradosLimitados); // Desenha só os cortados!
}

// ==========================================
// FUNÇÕES DE DISPARO WHATSAPP
// ==========================================
function abrirModalZap(telefone, nome, produtoFavorito = '', premiosDisponiveis = 0, faltamSelos = 0) {
    if (!telefone || telefone === 'undefined') return alert("Este cliente não tem um telefone registrado válido.");
    document.getElementById('zap-telefone-cliente').value = telefone;
    document.getElementById('zap-nome-cliente').innerText = nome;

    const primeiroNome = String(nome || 'Cliente').split(' ')[0];
    const favTexto = produtoFavorito && produtoFavorito !== 'Diversos' ? ` (${produtoFavorito})` : '';
    let sugestao = '';

    if (premiosDisponiveis > 0) {
        sugestao = `Oi, ${primeiroNome}! 🍦 Passando para lembrar que você já tem prêmio liberado no seu Cartão Fidelidade da Icesoft! Que tal aproveitar hoje? Peça em: https://icesoftsorvetes.com.br`;
    } else if (faltamSelos > 0 && faltamSelos <= 2) {
        const palavra = faltamSelos === 1 ? 'falta apenas 1 pedido' : `faltam só ${faltamSelos} pedidos`;
        sugestao = `Oi, ${primeiroNome}! ⭐ Vi aqui na sua cartela da Icesoft que ${palavra} para você destravar seu prêmio! Bateu vontade do seu favorito${favTexto}? Peça aqui: https://icesoftsorvetes.com.br`;
    }

    document.getElementById('zap-mensagem').value = sugestao;
    document.getElementById('modal-zap').style.display = 'flex';
}

function fecharModalZap() {
    document.getElementById('modal-zap').style.display = 'none';
}

async function enviarMensagemZap() {
    const btn = document.getElementById('btn-enviar-zap');
    const telefone = document.getElementById('zap-telefone-cliente').value;
    const mensagem = document.getElementById('zap-mensagem').value;

    if (!mensagem.trim()) return alert("Escreva uma oferta ou mensagem antes de enviar!");

    btn.innerText = 'Enviando...';
    btn.disabled = true;

    try {
        const cracha = localStorage.getItem('icesoft_token');
        const res = await fetch(`${API_URL}/whatsapp/disparo-manual`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${cracha}`
            },
            body: JSON.stringify({ telefone, mensagem })
        });
        
        const data = await res.json();
        
        if (data.sucesso) {
            alert("✅ Oferta enviada com sucesso direto para o WhatsApp do cliente!");
            fecharModalZap();
        } else {
            alert("❌ Erro: " + (data.erro || "Falha ao enviar a mensagem."));
        }
    } catch (e) {
        alert("❌ Erro de conexão com o servidor. A mensagem não foi enviada.");
    } finally {
        btn.innerText = 'Enviar Oferta 🚀';
        btn.disabled = false;
    }
}

window.onload = iniciarCRM;

// ==========================================
// NOVOS FILTROS E CONTADORES DO CRM
// ==========================================

let ordemCRM = { coluna: '', direcao: 'desc' };

// 1. Função que ordena a tabela ao clicar no título
function ordenarClientes(coluna) {
    if (ordemCRM.coluna === coluna) {
        ordemCRM.direcao = ordemCRM.direcao === 'asc' ? 'desc' : 'asc';
    } else {
        ordemCRM.coluna = coluna;
        ordemCRM.direcao = 'desc'; // Sempre começa mostrando o "Maior" primeiro
    }

    clientesGlobais.sort((a, b) => {
        let valorA, valorB;

        if (coluna === 'gasto') {
            valorA = parseFloat(a.total_gasto || 0);
            valorB = parseFloat(b.total_gasto || 0);
        } else if (coluna === 'ultima_compra') {
            valorA = new Date(a.ultima_compra).getTime();
            valorB = new Date(b.ultima_compra).getTime();
        } else if (coluna === 'fidelidade') {
            valorA = parseInt(a.pedidos_fidelidade !== undefined ? a.pedidos_fidelidade : (a.total_pedidos || 0));
            valorB = parseInt(b.pedidos_fidelidade !== undefined ? b.pedidos_fidelidade : (b.total_pedidos || 0));
        }

        if (valorA < valorB) return ordemCRM.direcao === 'asc' ? -1 : 1;
        if (valorA > valorB) return ordemCRM.direcao === 'asc' ? 1 : -1;
        return 0;
    });

    // IMPORTANTE: Se a sua função de desenhar a tabela tiver outro nome (como desenharTabela ou renderizarTabelaClientes), troque o nome abaixo:
    filtrarClientes();
}

// 2. Função que calcula as bolinhas e a Tendência (Crescimento de 30 dias)
function atualizarContadoresKPI() {
    let ativos = 0;
    let emRisco = 0;
    let inativos = 0;
    
    // Memória da "Máquina do Tempo"
    let ativosPassados = 0;
    let emRiscoPassados = 0;
    let inativosPassados = 0;
    
    const hoje = new Date();

    clientesGlobais.forEach(c => {
        // 🛡️ Segurança: Se o cliente não tem data, consideramos Inativo (Hoje e no Passado)
        if (!c.ultima_compra) {
            inativos++;
            inativosPassados++;
            return;
        }
        
        const dataCompra = new Date(c.ultima_compra);
        if (isNaN(dataCompra.getTime())) {
            inativos++;
            inativosPassados++;
            return;
        }

        // 🧠 A matemática do tempo
        const dias = Math.floor((hoje - dataCompra) / (1000 * 60 * 60 * 24));

        // 📊 1. ESTADO ATUAL (Hoje)
        if (dias < 15) {
            ativos++;        
        } else if (dias < 30) {
            emRisco++;       
        } else {
            inativos++;      
        }
        
        // ⏳ 2. ESTADO PASSADO (Como estava essa pessoa há 30 dias atrás?)
        // Quem comprou há 30~44 dias, há um mês atrás era considerado "Ativo" (< 15 dias)
        if (dias >= 30 && dias < 45) {
            ativosPassados++;
        } 
        // Quem comprou há 45~59 dias, há um mês atrás estava "Em Risco" (15 a 29 dias)
        else if (dias >= 45 && dias < 60) {
            emRiscoPassados++;
        } 
        // Quem comprou há 60+ dias, há um mês atrás já era "Inativo" (30+ dias)
        else if (dias >= 60) {
            inativosPassados++;
        }
    });

    // Atualiza os números gigantes
    document.getElementById('kpi-ativos').innerText = ativos;
    document.getElementById('kpi-risco').innerText = emRisco;
    document.getElementById('kpi-inativos').innerText = inativos;
    
    // 📈 3. CÁLCULO DAS TENDÊNCIAS (Crescimento %)
    const calcularTrend = (atual, passado) => {
        if (passado === 0) return atual > 0 ? 100 : 0;
        return Math.round(((atual - passado) / passado) * 100);
    };
    
    const gerarSeloTrend = (trend, invertido = false) => {
        if (trend === 0) return `<span style="font-size: 0.75rem; color: #999; margin-left: 8px; font-weight: normal;">= 0%</span>`;
        
        let isPositivo = trend > 0;
        // Lógica de cores: Aumentar Ativos (+) é Bom (Verde). Aumentar Inativos (+) é Ruim (Vermelho).
        let isBom = invertido ? !isPositivo : isPositivo; 
        
        let cor = isBom ? '#4CAF50' : '#F44336';
        let seta = isPositivo ? '↑' : '↓';
        let sinal = isPositivo ? '+' : '';
        
        return `<span style="font-size: 0.75rem; font-weight: bold; color: ${cor}; margin-left: 8px; padding: 2px 6px; background: ${cor}15; border-radius: 10px; display: inline-block;">${seta} ${sinal}${trend}%</span>`;
    };

    // Injeta os selinhos de porcentagem nos cards
    const trendAtivosElement = document.getElementById('trend-ativos');
    if (trendAtivosElement) trendAtivosElement.innerHTML = gerarSeloTrend(calcularTrend(ativos, ativosPassados), false);
    
    const trendRiscoElement = document.getElementById('trend-risco');
    if (trendRiscoElement) trendRiscoElement.innerHTML = gerarSeloTrend(calcularTrend(emRisco, emRiscoPassados), true); // Aumentar "Risco" é ruim
    
    const trendInativosElement = document.getElementById('trend-inativos');
    if (trendInativosElement) trendInativosElement.innerHTML = gerarSeloTrend(calcularTrend(inativos, inativosPassados), true); // Aumentar "Inativos" é ruim
}