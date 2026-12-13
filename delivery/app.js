const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';
let produtosGlobais = []; 
let cuponsSalvos = []; 
let bannersSalvos = [];

function obterHeadersAuth(comJson = false) {
    const headers = { 'Authorization': `Bearer ${localStorage.getItem('icesoft_token')}` };
    if (comJson) headers['Content-Type'] = 'application/json';
    return headers;
}

window.onload = async () => {
    await carregarProdutos(); 
    await carregarConfiguracoes(); 
    atualizarBadgeMesasGlobal();
    carregarPainelKpisSemanal(7);
};

async function carregarProdutos() {
    try {
        const res = await fetch(`${API_URL}/produtos`);
        const produtos = await res.json();
        produtosGlobais = produtos.filter(p => p.ativo !== false);
    } catch (e) {
        console.error("Erro ao carregar cardápio:", e);
    }
}

async function carregarConfiguracoes() {
    try {
        const res = await fetch(`${API_URL}/configuracoes`);
        const configs = await res.json();
        
        // Card 1
        if (configs.nome_loja) document.getElementById('config-nome').value = configs.nome_loja;
        if (configs.cor_primaria) document.getElementById('config-cor').value = configs.cor_primaria;
        if (configs.mensagem_boas_vindas) document.getElementById('config-mensagem').value = configs.mensagem_boas_vindas;
        if (configs.endereco_loja) document.getElementById('config-endereco').value = configs.endereco_loja;
        if (configs.horarios_loja) document.getElementById('config-horarios').value = configs.horarios_loja;
        if (configs.pagamentos_loja) document.getElementById('config-pagamentos').value = configs.pagamentos_loja;
        if (configs.pedido_minimo_delivery) document.getElementById('config-pedido-minimo').value = configs.pedido_minimo_delivery;
        if (configs.whatsapp_ajuda && document.getElementById('config-whatsapp-ajuda')) {
            document.getElementById('config-whatsapp-ajuda').value = configs.whatsapp_ajuda;
        }
        
        // 🖼️ Puxa as Imagens Salvas para mostrar no Preview
        if (configs.banner_loja) document.getElementById('preview-img-banner').src = configs.banner_loja;
        if (configs.logo_loja) document.getElementById('preview-img-logo').src = configs.logo_loja;

        // Card 2
        if (document.getElementById('input-titulo-destaques')) {
            document.getElementById('input-titulo-destaques').value = configs.titulo_carrossel_destaques || 'Destaques da Casa';
        }
        
        let destaquesSalvos = [];
        if (configs.carrossel_destaques) {
            try { destaquesSalvos = JSON.parse(configs.carrossel_destaques); } catch(e) {}
        }
        renderizarListaDestaques(destaquesSalvos);

        // Card 3
        if (configs.cupons_delivery) {
            try { cuponsSalvos = JSON.parse(configs.cupons_delivery); } catch(e) {}
        }
        renderizarListaCupons();

        // Card 4 (UPSELL NO CHECKOUT)
        if (configs.upsell_desconto) document.getElementById('config-upsell-desconto').value = configs.upsell_desconto;
        let upsellSalvos = [];
        if (configs.carrossel_upsell) {
            try { upsellSalvos = JSON.parse(configs.carrossel_upsell); } catch(e) {}
        }
        renderizarListaUpsell(upsellSalvos);

        // 👇 NOVO: Carrega Banners e Recompensas
        if (configs.banners_promocionais) {
            try { 
                let parsed = JSON.parse(configs.banners_promocionais); 
                // Proteção: Transforma os banners antigos em formato inteligente (com botão ativo/inativo)
                bannersSalvos = parsed.map(b => typeof b === 'string' ? { url: b, ativo: true } : b);
            } catch(e) {}
        }

        renderizarListaBanners();

        let recompensasSalvas = [];
        if (configs.carrossel_recompensas) {
            try { recompensasSalvas = JSON.parse(configs.carrossel_recompensas); } catch(e) {}
        }
        renderizarListaRecompensas(recompensasSalvas);

        // Puxa a escala de horários salva (AGORA DENTRO DO TRY)
        if (configs.horarios_funcionamento_auto) {
            try {
                const horarios = JSON.parse(configs.horarios_funcionamento_auto);
                for (let i = 0; i <= 6; i++) {
                    if (horarios[i]) {
                        document.getElementById(`chk-dia-${i}`).checked = horarios[i].ativo;
                        document.getElementById(`abre-dia-${i}`).value = horarios[i].abre;
                        document.getElementById(`fecha-dia-${i}`).value = horarios[i].fecha;
                    }
                }
            } catch(e) {}
        }

        // Puxa o SLA de Tempo de Entrega (Card novo)
        if (configs.tempo_entrega) {
            marcarBotaoTempo(parseInt(configs.tempo_entrega));
        } else {
            marcarBotaoTempo(45); // Se não tiver nada salvo, marca 45 min
        }

    } catch (e) {
        console.error("Erro ao carregar configurações:", e);
    }
}

// === FUNÇÕES DO CARD 1 (AGORA COM UPLOAD DE IMAGEM) ===
async function salvarPersonalizacao() {
    const btn = document.getElementById('btn-salvar-aparencia');
    const textoOriginal = btn.innerText;
    btn.innerText = "⏳ Fazendo Upload...";
    btn.style.backgroundColor = "#FF9800"; 
    btn.disabled = true;

    const payload = {
        nome_loja: document.getElementById('config-nome').value,
        cor_primaria: document.getElementById('config-cor').value,
        mensagem_boas_vindas: document.getElementById('config-mensagem').value
    };

    try {
        const baseUrl = API_URL.replace('/api', '');

        // 1. UPLOAD DO BANNER (Se o usuário selecionou algum arquivo)
        const inputBanner = document.getElementById('arquivo-banner');
        if (inputBanner.files && inputBanner.files.length > 0) {
            const formDataBanner = new FormData();
            formDataBanner.append('imagem', inputBanner.files[0]);
            const resBanner = await fetch(`${API_URL}/upload`, { method: 'POST', headers: obterHeadersAuth(), body: formDataBanner });
            const dataBanner = await resBanner.json();
            if (dataBanner.sucesso) {
                payload.banner_loja = baseUrl + dataBanner.url;
            } else {
                alert("Erro no upload do Banner.");
            }
        }

        // 2. UPLOAD DA LOGO (Se o usuário selecionou algum arquivo)
        const inputLogo = document.getElementById('arquivo-logo');
        if (inputLogo.files && inputLogo.files.length > 0) {
            const formDataLogo = new FormData();
            formDataLogo.append('imagem', inputLogo.files[0]);
            const resLogo = await fetch(`${API_URL}/upload`, { method: 'POST', headers: obterHeadersAuth(), body: formDataLogo });
            const dataLogo = await resLogo.json();
            if (dataLogo.sucesso) {
                payload.logo_loja = baseUrl + dataLogo.url;
            } else {
                alert("Erro no upload da Logo.");
            }
        }

        btn.innerText = "Salvando Configurações...";
        
        // 3. Envia os links e as cores pro servidor de configurações
        await enviarParaNuvem(payload, btn, textoOriginal, "#4CAF50");

        // Limpa os campos de arquivo para não fazer upload duplo se clicar de novo sem querer
        inputBanner.value = '';
        inputLogo.value = '';

    } catch(e) {
        alert("Erro de comunicação ao salvar imagens.");
        btn.innerText = textoOriginal;
        btn.style.backgroundColor = "#4CAF50";
    } finally {
        btn.disabled = false;
    }
}

// === FUNÇÕES DO CARD 2 (CARROSSEL COM ORDENAÇÃO) ===

// 1. Variável global para guardar a ordem exata na memória
let carrosselAtual = []; 

function renderizarListaDestaques(destaquesSalvos = null) {
    const container = document.getElementById('lista-produtos-destaque');
    container.innerHTML = '';
    
    if (produtosGlobais.length === 0) {
        return container.innerHTML = '<p style="color:#888; text-align:center;">Nenhum produto cadastrado.</p>';
    }

    // Se estivermos carregando do banco de dados na primeira vez
    if (destaquesSalvos !== null) {
        carrosselAtual = destaquesSalvos;
    }

    // 2. Separa os produtos: Os que estão no carrossel (na ordem salva) e os que não estão
    let selecionados = [];
    carrosselAtual.forEach(idSalvo => {
        const p = produtosGlobais.find(prod => Number(prod.id) === Number(idSalvo));
        if (p) selecionados.push(p);
    });

    let naoSelecionados = produtosGlobais.filter(p => !carrosselAtual.includes(Number(p.id)));

    // 3. Renderiza os SELECIONADOS no topo (Com fundo azul e botão de arrastar ☰)
    selecionados.forEach((p, index) => {
        container.innerHTML += `
            <label class="item-linha" draggable="true" ondragstart="dragStartDestaque(${index})" ondragover="dragOverDestaque(event)" ondrop="dropDestaque(${index})" style="display:flex; align-items:center; gap:10px; padding:10px; background:#e0f7fa; border-radius:5px; border:1px solid #00bcd4; cursor:grab; margin-bottom: 5px; transition: 0.2s;">
                <span style="color: #00bcd4; font-size: 1.2rem; cursor: grab; padding-right: 5px;" title="Arraste para reordenar">☰</span>
                <input type="checkbox" class="chk-destaque" value="${p.id}" checked onchange="toggleDestaque(${p.id}, this.checked)" style="width:20px; height:20px; accent-color:#FF9800; cursor: pointer;">
                <span style="font-weight:600; color:#00838f;">${p.nome}</span>
                <span style="margin-left:auto; color:#25D366; font-weight:bold;">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</span>
            </label>
        `;
    });

    // 4. Renderiza os NÃO SELECIONADOS em baixo (Brancos e normais)
    naoSelecionados.forEach(p => {
        container.innerHTML += `
            <label style="display:flex; align-items:center; gap:10px; padding:10px; background:white; border-radius:5px; border:1px solid #ddd; cursor:pointer; margin-bottom: 5px; transition: 0.2s;">
                <span style="color: transparent; font-size: 1.2rem; width: 1.2rem; display:inline-block; padding-right: 5px;"></span>
                <input type="checkbox" class="chk-destaque" value="${p.id}" onchange="toggleDestaque(${p.id}, this.checked)" style="width:20px; height:20px; accent-color:#FF9800; cursor: pointer;">
                <span style="font-weight:600; color:#333;">${p.nome}</span>
                <span style="margin-left:auto; color:#25D366; font-weight:bold;">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</span>
            </label>
        `;
    });
}

// 5. Função que joga o produto pra cima (selecionado) ou pra baixo (desmarcado) na hora do clique
function toggleDestaque(idProduto, isChecked) {
    const idNum = Number(idProduto);
    if (isChecked) {
        if (!carrosselAtual.includes(idNum)) carrosselAtual.push(idNum);
    } else {
        carrosselAtual = carrosselAtual.filter(id => id !== idNum);
    }
    renderizarListaDestaques(); // Atualiza a tela instantaneamente
}

// ==========================================
// INTELIGÊNCIA DE ARRASTAR E SOLTAR (☰)
// ==========================================
let arrastadoDestaqueIndex = null;

function dragStartDestaque(index) {
    arrastadoDestaqueIndex = index;
}

function dragOverDestaque(event) {
    event.preventDefault(); // Permite que o item "caia" aqui
}

function dropDestaque(indexDestino) {
    if (arrastadoDestaqueIndex === null || arrastadoDestaqueIndex === indexDestino) return;

    // Remove o item da posição antiga e encaixa na nova
    const itemArrastadoId = carrosselAtual.splice(arrastadoDestaqueIndex, 1)[0];
    carrosselAtual.splice(indexDestino, 0, itemArrastadoId);

    // Atualiza a tela com a nova ordem
    renderizarListaDestaques();
}

// 6. Função de salvar preservando a ordem exata do arrastar e soltar
async function salvarDestaques() {
    const btn = document.getElementById('btn-salvar-destaques');
    const textoOriginal = btn.innerText;
    btn.innerText = "Salvando...";
    btn.style.backgroundColor = "#888";

    const novoTitulo = document.getElementById('input-titulo-destaques') ? document.getElementById('input-titulo-destaques').value.trim() || 'Destaques da Casa' : 'Destaques da Casa';

    enviarParaNuvem({ 
        carrossel_destaques: JSON.stringify(carrosselAtual),
        titulo_carrossel_destaques: novoTitulo
    }, btn, textoOriginal, "#FF9800");
}

// === FUNÇÕES DO CARD 3 (CUPONS AVANÇADOS) ===
function abrirModalCupom(index = null) {
    if (index !== null) {
        const c = cuponsSalvos[index];
        document.getElementById('titulo-modal-cupom').innerText = `Editar Cupom: ${c.codigo}`;
        document.getElementById('cupom-index').value = index;
        document.getElementById('cupom-codigo').value = c.codigo;
        document.getElementById('cupom-tipo').value = c.tipo;
        document.getElementById('cupom-valor').value = c.valor;
        document.getElementById('cupom-minimo').value = c.minimo || 0; 
        document.getElementById('cupom-validade').value = c.validade || '';
        document.getElementById('cupom-limite').value = c.limite || 0;
        document.getElementById('cupom-publico').value = c.publico || 'todos';
        // 👉 NOVO: Puxa se ele era destaque ou não
        document.getElementById('cupom-destaque').checked = c.destaque_rodape || false;
    } else {
        document.getElementById('titulo-modal-cupom').innerText = `Criar Novo Cupom`;
        document.getElementById('cupom-index').value = '';
        document.getElementById('cupom-codigo').value = '';
        document.getElementById('cupom-tipo').value = 'porcentagem';
        document.getElementById('cupom-valor').value = '';
        document.getElementById('cupom-minimo').value = 0; 
        document.getElementById('cupom-validade').value = '';
        document.getElementById('cupom-limite').value = 0;
        document.getElementById('cupom-publico').value = 'todos';
        // 👉 NOVO: Começa desmarcado
        document.getElementById('cupom-destaque').checked = false;
    }
    document.getElementById('modal-cupom').style.display = 'flex';
}

function fecharModalCupom() {
    document.getElementById('modal-cupom').style.display = 'none';
}

function salvarCupomModal() {
    const index = document.getElementById('cupom-index').value;
    const codigo = document.getElementById('cupom-codigo').value.trim().toUpperCase();
    const tipo = document.getElementById('cupom-tipo').value;
    const valor = parseFloat(document.getElementById('cupom-valor').value);
    const minimo = parseFloat(document.getElementById('cupom-minimo').value) || 0; 
    const validade = document.getElementById('cupom-validade').value;
    const limite = parseInt(document.getElementById('cupom-limite').value) || 0;
    const publico = document.getElementById('cupom-publico').value;
    
    // 👉 NOVO: Captura o botão de destaque
    const destaque_rodape = document.getElementById('cupom-destaque').checked;

    if (!codigo || isNaN(valor) || valor <= 0) return alert("⚠️ Preencha o código e um valor de desconto válido!");
    
    const indexExistente = cuponsSalvos.findIndex(c => c.codigo === codigo);
    if (indexExistente !== -1 && indexExistente !== Number(index) && index === "") {
        return alert("⚠️ Este código já está em uso!");
    }

    // 👉 NOVO: Se esse for o escolhido, tira a coroa dos outros para não quebrar o cardápio
    if (destaque_rodape) {
        cuponsSalvos.forEach(c => c.destaque_rodape = false);
    }

    const cupomData = {
        codigo, tipo, valor, minimo, validade, limite, publico, destaque_rodape, // 👉 Adicionado aqui
        usos_atuais: 0, 
        receita_gerada: 0
    };

    if (index !== "") {
        cupomData.usos_atuais = cuponsSalvos[index].usos_atuais || 0;
        cupomData.receita_gerada = cuponsSalvos[index].receita_gerada || 0;
        cuponsSalvos[index] = cupomData;
    } else {
        cuponsSalvos.push(cupomData);
    }

    fecharModalCupom();
    salvarCuponsNuvem();
}

function renderizarListaCupons() {
    const container = document.getElementById('lista-cupons');
    container.innerHTML = '';
    if (cuponsSalvos.length === 0) return container.innerHTML = '<p style="color:#888; text-align:center; font-size: 0.9rem;">Nenhum cupom ativo no momento.</p>';

    cuponsSalvos.forEach((cupom, index) => {
        const valorExibicao = cupom.tipo === 'porcentagem' ? `${cupom.valor}%` : `R$ ${Number(cupom.valor).toFixed(2).replace('.', ',')}`;
        
        let infoExtra = '';
        // 🛒 Mostra a nova regra na tela
        if (cupom.minimo > 0) infoExtra += `🛒 Compras a partir de: R$ ${Number(cupom.minimo).toFixed(2).replace('.', ',')} <br>`;
        
        if (cupom.validade) {
            const dataParts = cupom.validade.split('-');
            infoExtra += `⏳ Até: ${dataParts[2]}/${dataParts[1]}/${dataParts[0]} &nbsp;|&nbsp; `;
        } else {
            infoExtra += `⏳ Sem validade &nbsp;|&nbsp; `;
        }

        if (cupom.limite > 0) infoExtra += `🎯 Usos: ${cupom.usos_atuais || 0} de ${cupom.limite} &nbsp;|&nbsp; `;
        else infoExtra += `🎯 Usos: ${cupom.usos_atuais || 0} (Ilimitado) &nbsp;|&nbsp; `;

        let descPublico = cupom.publico === 'novos' ? 'Só Clientes Novos' : 
                          cupom.publico === 'recorrentes' ? 'Só Recorrentes' : 
                          cupom.publico === 'unico' ? '1 Uso por Cliente' : 
                          'Todos os Clientes (Livres)';
        infoExtra += `👤 ${descPublico}`;

        // 👉 INJETE ESTA VALIDAÇÃO AQUI
        if (cupom.destaque_rodape) {
            infoExtra += `<span style="display:inline-block; margin-top:8px; color:#d84315; font-weight:bold; background:#fff3e0; padding:2px 8px; border-radius:4px;">⭐ Destaque na Barra do Cliente</span>`;
        }

        container.innerHTML += `
            <div style="background:#fdfdfd; border:1px solid #e1bee7; border-radius:10px; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 2px 5px rgba(0,0,0,0.02); flex-shrink: 0;">
                
                <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 15px; background: white; border-bottom: 1px dashed #e1bee7;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <strong style="color:#8e24aa; font-size: 1.2rem; letter-spacing: 1px;">${cupom.codigo}</strong> 
                        <span style="background: #9c27b0; padding: 4px 10px; border-radius: 20px; font-size: 0.8rem; font-weight: bold; color: white;">- ${valorExibicao}</span>
                    </div>
                    <div style="display: flex; gap: 8px;">
                        <button onclick="abrirModalCupom(${index})" style="background:#e3f2fd; border:none; color:#1976d2; border-radius: 6px; padding: 8px; cursor:pointer; font-size: 1rem; transition: 0.2s;" title="Editar Regras">✏️</button>
                        <button onclick="removerCupom(${index})" style="background:#ffebee; border:none; color:#d32f2f; border-radius: 6px; padding: 8px; cursor:pointer; font-size: 1rem; transition: 0.2s;" title="Apagar Definitivamente">🗑️</button>
                    </div>
                </div>

                <div style="padding: 10px 15px; font-size: 0.8rem; color: #555; font-weight: 500; line-height: 1.4;">
                    ${infoExtra}
                </div>

                <div style="padding: 10px 15px; background: #e8f5e9; font-size: 0.9rem; color: #2e7d32; font-weight: bold; border-top: 1px solid #c8e6c9;">
                    💰 Ganhos com este cupom: R$ ${Number(cupom.receita_gerada || 0).toFixed(2).replace('.', ',')}
                </div>
            </div>
        `;
    });
}

function removerCupom(index) {
    if(confirm(`Tem certeza que deseja apagar o cupom ${cuponsSalvos[index].codigo}? Os clientes não conseguirão mais usá-lo.`)) { 
        cuponsSalvos.splice(index, 1); 
        salvarCuponsNuvem(); 
    }
}

async function salvarCuponsNuvem() {
    renderizarListaCupons();
    try {
        await fetch(`${API_URL}/configuracoes`, { 
            method: 'PUT', 
            headers: obterHeadersAuth(true), 
            body: JSON.stringify({ cupons_delivery: JSON.stringify(cuponsSalvos) }) 
        });
    } catch (e) {
        console.error("Falha silenciosa ao salvar cupom na nuvem", e);
    }
}

// === FUNÇÕES DO CARD 4 (UPSELL) ===
function renderizarListaUpsell(upsellSalvos) {
    const container = document.getElementById('lista-produtos-upsell');
    container.innerHTML = '';
    if (produtosGlobais.length === 0) return container.innerHTML = '<p style="color:#888; text-align:center;">Nenhum produto cadastrado.</p>';

    produtosGlobais.forEach(p => {
        const isChecked = upsellSalvos.includes(Number(p.id)) ? 'checked' : '';
        container.innerHTML += `
            <label style="display:flex; align-items:center; gap:10px; padding:10px; background:white; border-radius:5px; border:1px solid #ddd; cursor:pointer; flex-shrink: 0;">
                <input type="checkbox" class="chk-upsell" value="${p.id}" ${isChecked} style="width:20px; height:20px; accent-color:#e91e63; cursor: pointer;">
                <span style="font-weight:600; color:#333;">${p.nome}</span>
                <span style="margin-left:auto; color:#25D366; font-weight:bold;">R$ ${Number(p.preco).toFixed(2).replace('.', ',')}</span>
            </label>
        `;
    });
}
async function salvarUpsell() {
    const btn = document.getElementById('btn-salvar-upsell');
    const textoOriginal = btn.innerText;
    btn.innerText = "Salvando..."; btn.style.backgroundColor = "#888";
    
    const desconto = document.getElementById('config-upsell-desconto').value;
    const checkboxes = document.querySelectorAll('.chk-upsell:checked');
    const idsSelecionados = Array.from(checkboxes).map(chk => Number(chk.value));

    enviarParaNuvem({ upsell_desconto: desconto || 0, carrossel_upsell: JSON.stringify(idsSelecionados) }, btn, textoOriginal, "#e91e63");
}

// === FUNÇÃO DE ENVIO UNIVERSAL ===
async function enviarParaNuvem(payload, botao, textoOriginal, corOriginal) {
    try {
        const res = await fetch(`${API_URL}/configuracoes`, { method: 'PUT', headers: obterHeadersAuth(true), body: JSON.stringify(payload) });
        if (res.ok) {
            botao.style.backgroundColor = "#25D366"; botao.innerText = "✅ Salvo com sucesso!";
            setTimeout(() => { botao.style.backgroundColor = corOriginal; botao.innerText = textoOriginal; }, 3000);
        } else { alert("Erro ao salvar."); botao.innerText = textoOriginal; botao.style.backgroundColor = corOriginal; }
    } catch (e) { alert("Erro de conexão."); botao.innerText = textoOriginal; botao.style.backgroundColor = corOriginal; }
}

function preencherPadraoIcesoft() {
    document.getElementById('config-endereco').value = 'Rua Vítor Marcondes Sampaio, 170 - Centro, Quatis - RJ (Entregamos em Quatis com frete grátis e em Porto Real com frete grátis acima de R$ 45,00)';
    document.getElementById('config-horarios').value = 'Terça a Domingo: 14h às 21h\nSegunda-feira: Fechado';
    document.getElementById('config-pagamentos').value = 'Pix Online (aprovação na hora), Cartão de Crédito/Débito, Vale-Alimentação (Pluxee, VR e Ticket), Dinheiro e opção de dividir em 2 formas.';
    alert('✨ Campos preenchidos com o padrão da Icesoft! Confira o WhatsApp de Ajuda e clique em "Salvar Informações".');
}

async function salvarInformacoesLoja() {
    const btn = document.getElementById('btn-salvar-infos');
    const textoOriginal = btn.innerText;
    btn.innerText = "Salvando...";
    btn.style.backgroundColor = "#888";

    const whatsappLimpo = (document.getElementById('config-whatsapp-ajuda')?.value || '').replace(/\D/g, '');

    const payload = {
        endereco_loja: document.getElementById('config-endereco').value.trim(),
        whatsapp_ajuda: whatsappLimpo,
        horarios_loja: document.getElementById('config-horarios').value.trim(),
        pagamentos_loja: document.getElementById('config-pagamentos').value.trim(),
        pedido_minimo_delivery: parseFloat(document.getElementById('config-pedido-minimo').value) || 0
    };

    enviarParaNuvem(payload, btn, textoOriginal, "#2196F3");
}

async function salvarHorariosLoja() {
    const btn = document.getElementById('btn-salvar-horarios');
    const textoOriginal = btn.innerText;
    btn.innerText = "Salvando...";
    
    const horarios = {};
    for (let i = 0; i <= 6; i++) {
        horarios[i] = {
            ativo: document.getElementById(`chk-dia-${i}`).checked,
            abre: document.getElementById(`abre-dia-${i}`).value,
            fecha: document.getElementById(`fecha-dia-${i}`).value
        };
    }
    
    enviarParaNuvem({ horarios_funcionamento_auto: JSON.stringify(horarios) }, btn, textoOriginal, "#FF9800");
}

// ==========================================
// ⏱️ CONTROLE DO TEMPO DE ENTREGA (SLA)
// ==========================================
function marcarBotaoTempo(tempo) {
    document.querySelectorAll('.btn-tempo').forEach(btn => {
        btn.classList.remove('ativo'); // Apaga todos
        if (parseInt(btn.getAttribute('data-tempo')) === tempo) {
            btn.classList.add('ativo'); // Acende só o escolhido
        }
    });
}

async function salvarTempoEntrega(tempo, botaoClicado) {
    // Já acende o botão na mesma hora para o usuário sentir que funcionou
    marcarBotaoTempo(tempo);
    const textoOriginal = botaoClicado.innerText;
    botaoClicado.innerText = "⏳"; // Dá um feedback visual de carregando
    
    try {
        await fetch(`${API_URL}/configuracoes`, {
            method: 'PUT',
            headers: obterHeadersAuth(true),
            body: JSON.stringify({ tempo_entrega: tempo })
        });
        botaoClicado.innerText = "✅";
        setTimeout(() => { botaoClicado.innerText = textoOriginal; }, 2000);
    } catch (e) {
        alert("Erro ao salvar o tempo.");
        botaoClicado.innerText = textoOriginal;
    }
}

// Função para buscar mesas ativas e atualizar o ícone no menu lateral
async function atualizarBadgeMesasGlobal() {
    try {
        // Usa a sua API da Icesoft para verificar
        const API_URL = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';
        const resposta = await fetch(`${API_URL}/mesas`, { headers: obterHeadersAuth() });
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
// 🖼️ MOTOR DOS BANNERS PROMOCIONAIS
// ==========================================
function renderizarListaBanners() {
    const container = document.getElementById('lista-banners-ativos');
    if(!container) return;
    container.innerHTML = '';
    
    if(bannersSalvos.length === 0) {
        container.innerHTML = '<p style="color:#888; text-align:center; font-size:0.9rem;">Nenhum banner ativo no momento.</p>';
        return;
    }
    
    bannersSalvos.forEach((banner, index) => {
        // Lê os dados novos ou antigos sem quebrar
        const url = typeof banner === 'string' ? banner : banner.url;
        const isAtivo = typeof banner === 'string' ? true : banner.ativo;
        
        // Estilos para mostrar quando está inativo
        const opacidade = isAtivo ? '1' : '0.5';
        const textoStatus = isAtivo ? '🟢 Ativo no Cardápio' : '🔴 Oculto';
        const borda = isAtivo ? '#b2ebf2' : '#ccc';

        container.innerHTML += `
            <div style="position:relative; border-radius:8px; overflow:hidden; border:2px solid ${borda}; box-shadow: 0 2px 5px rgba(0,0,0,0.05); margin-bottom: 10px; opacity: ${opacidade}; transition: 0.3s;">
                <img src="${url}" style="width:100%; height:110px; object-fit:cover; display:block;">
                
                <div style="position:absolute; bottom:8px; left:8px; background:rgba(255,255,255,0.95); padding:5px 10px; border-radius:5px; display:flex; align-items:center; gap:8px; border: 1px solid #eee;">
                    <input type="checkbox" ${isAtivo ? 'checked' : ''} onchange="toggleBannerAtivo(${index}, this.checked)" style="width:18px; height:18px; cursor:pointer; accent-color:#00bcd4;">
                    <span style="font-weight:bold; font-size:0.85rem; color:#333;">${textoStatus}</span>
                </div>

                <button onclick="removerBanner(${index})" style="position:absolute; top:8px; right:8px; background:#f44336; color:white; border:none; border-radius:50%; width:30px; height:30px; cursor:pointer; font-weight:bold; box-shadow: 0 2px 5px rgba(0,0,0,0.3);" title="Excluir Definitivamente">X</button>
            </div>
        `;
    });
}

// 👇 Função para alternar entre mostrar/esconder
function toggleBannerAtivo(index, isAtivo) {
    if (typeof bannersSalvos[index] === 'string') {
        bannersSalvos[index] = { url: bannersSalvos[index], ativo: isAtivo };
    } else {
        bannersSalvos[index].ativo = isAtivo;
    }
    renderizarListaBanners();
}

function removerBanner(index) {
    if(confirm("Remover este banner?")) {
        bannersSalvos.splice(index, 1);
        renderizarListaBanners();
    }
}

async function adicionarBannerPromocional() {
    const inputBanner = document.getElementById('arquivo-novo-banner');
    if (!inputBanner.files || inputBanner.files.length === 0) return alert("Selecione uma imagem primeiro!");
    
    const btn = document.querySelector('button[onclick="adicionarBannerPromocional()"]');
    const textoAntigo = btn.innerText;
    btn.innerText = "⏳ Enviando Foto..."; btn.disabled = true;

    const formData = new FormData();
    formData.append('imagem', inputBanner.files[0]);

    try {
        const baseUrl = API_URL.replace('/api', '');
        const res = await fetch(`${API_URL}/upload`, { method: 'POST', headers: obterHeadersAuth(), body: formData });
        const data = await res.json();
        
        if (data.sucesso) {
            // Agora salva com o status 'ativo' embutido
            bannersSalvos.push({ url: baseUrl + data.url, ativo: true });
            renderizarListaBanners();
            inputBanner.value = ''; // Limpa o campo
        } else {
            alert("Erro no upload do Banner.");
        }
    } catch(e) {
        alert("Erro de conexão ao enviar imagem.");
    } finally {
        btn.innerText = textoAntigo; btn.disabled = false;
    }
}

async function salvarBannersPromocionais() {
    const btn = document.getElementById('btn-salvar-banners');
    const textoOriginal = btn.innerText;
    btn.innerText = "Salvando..."; btn.style.backgroundColor = "#888";
    enviarParaNuvem({ banners_promocionais: JSON.stringify(bannersSalvos) }, btn, textoOriginal, "#00838f");
}

// ==========================================
// 🎁 MOTOR DO CARROSSEL DE RECOMPENSAS
// ==========================================
function renderizarListaRecompensas(recompensasSalvas) {
    const container = document.getElementById('lista-produtos-recompensas');
    if(!container) return;
    container.innerHTML = '';
    
    // Só mostra produtos que tenham pontos configurados para resgate!
    const produtosComPontos = produtosGlobais.filter(p => p.pontos_resgate > 0);
    
    if (produtosComPontos.length === 0) {
        return container.innerHTML = '<p style="color:#888; text-align:center; font-size: 0.9rem;">Nenhum produto configurado para resgate. Vá em "Gestão de Cardápio" e configure os pontos nos produtos primeiro.</p>';
    }

    produtosComPontos.forEach(p => {
        const isChecked = recompensasSalvas.includes(Number(p.id)) ? 'checked' : '';
        let txtExtra = p.resgate_dinheiro > 0 ? ` + R$ ${Number(p.resgate_dinheiro).toFixed(2).replace('.', ',')}` : '';
        
        container.innerHTML += `
            <label style="display:flex; align-items:center; gap:10px; padding:10px; background:white; border-radius:5px; border:1px solid #ddd; cursor:pointer; flex-shrink: 0;">
                <input type="checkbox" class="chk-recompensa" value="${p.id}" ${isChecked} style="width:20px; height:20px; accent-color:#f57f17; cursor: pointer;">
                <span style="font-weight:600; color:#333; flex: 1;">${p.nome}</span>
                <span style="color:#f57f17; font-weight:bold; font-size: 0.9rem;">${p.pontos_resgate} pts${txtExtra}</span>
            </label>
        `;
    });
}

async function salvarRecompensas() {
    const btn = document.getElementById('btn-salvar-recompensas');
    const textoOriginal = btn.innerText;
    btn.innerText = "Salvando..."; btn.style.backgroundColor = "#888";
    
    const checkboxes = document.querySelectorAll('.chk-recompensa:checked');
    const idsSelecionados = Array.from(checkboxes).map(chk => Number(chk.value));

    enviarParaNuvem({ carrossel_recompensas: JSON.stringify(idsSelecionados) }, btn, textoOriginal, "#f57f17");
}

// ==========================================
// 📊 PAINEL SEMANAL DE VALIDAÇÃO (KPIs 2027)
// ==========================================
async function carregarPainelKpisSemanal(dias = 7) {
    const grid = document.getElementById('grid-kpis-semanais');
    if (!grid) return;

    const btn7 = document.getElementById('btn-kpi-7d');
    const btn30 = document.getElementById('btn-kpi-30d');
    if (btn7 && btn30) {
        const ativoStyle = 'padding: 8px 14px; border-radius: 8px; border: 2px solid #e91e63; background: #e91e63; color: #fff; font-weight: 700; cursor: pointer;';
        const inativoStyle = 'padding: 8px 14px; border-radius: 8px; border: 2px solid #cbd5e1; background: #fff; color: #475569; font-weight: 700; cursor: pointer;';
        btn7.style.cssText = dias === 7 ? ativoStyle : inativoStyle;
        btn30.style.cssText = dias === 30 ? ativoStyle : inativoStyle;
    }

    grid.innerHTML = '<p style="color: #64748b; grid-column: 1 / -1; text-align: center;">⏳ Atualizando indicadores...</p>';

    try {
        const res = await fetch(`${API_URL}/relatorios/kpis-delivery-semanal?dias=${dias}`, {
            headers: obterHeadersAuth()
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.erro || 'Falha ao buscar KPIs');

        const a = d.atual;
        const ant = d.anterior;
        const rec = d.recompra_30d;

        const badgeVariacao = (atualVal, antVal, sufixo = '') => {
            if (!antVal || antVal <= 0) return '<span style="font-size:0.74rem; color:#64748b;">Sem base anterior</span>';
            const diff = ((atualVal - antVal) / antVal) * 100;
            const sinal = diff >= 0 ? '▲ +' : '▼ ';
            const cor = diff >= 0 ? '#059669' : '#dc2626';
            return `<span style="font-size:0.74rem; font-weight:700; color:${cor};">${sinal}${diff.toFixed(1)}% vs período ant.${sufixo}</span>`;
        };

        const montarCardKpi = ({ titulo, valorFmt, subtitulo, metaTexto, statusCor, statusTxt, variacaoHtml, dica }) => `
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-left: 5px solid ${statusCor}; border-radius: 12px; padding: 14px; display: flex; flex-direction: column; justify-content: space-between; gap: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 6px;">
                    <strong style="font-size: 0.84rem; color: #334155;">${titulo}</strong>
                    <span style="background: ${statusCor}1a; color: ${statusCor}; font-size: 0.68rem; font-weight: 800; padding: 3px 8px; border-radius: 999px; white-space: nowrap;">${statusTxt}</span>
                </div>
                <div>
                    <div style="font-size: 1.55rem; font-weight: 800; color: #0f172a; line-height: 1.1;">${valorFmt}</div>
                    <div style="font-size: 0.76rem; color: #64748b; margin-top: 3px;">${subtitulo}</div>
                    <div style="margin-top: 4px;">${variacaoHtml}</div>
                </div>
                <div style="border-top: 1px dashed #cbd5e1; padding-top: 8px; font-size: 0.74rem; color: #475569; line-height: 1.38;">
                    <strong style="color:#0f172a;">Meta:</strong> ${metaTexto}<br>
                    <span>${dica}</span>
                </div>
            </div>
        `;

        // 1. Conversão (CVR)
        const cvrOk = a.cvr_pct >= 15;
        const cvrMed = a.cvr_pct >= 6.2;
        const cardCvr = montarCardKpi({
            titulo: '🎯 Conversão do Cardápio',
            valorFmt: `${a.cvr_pct.toFixed(1).replace('.', ',')}%`,
            subtitulo: `${a.pedidos_site} pedido(s) em ${a.sessoes} visita(s)`,
            metaTexto: '≥ 6,2% (geral) / 15–25% (Zap/QR)',
            statusCor: cvrOk ? '#10b981' : (cvrMed ? '#f59e0b' : '#ef4444'),
            statusTxt: cvrOk ? 'Excelente' : (cvrMed ? 'Na Média' : 'Atenção'),
            variacaoHtml: badgeVariacao(a.cvr_pct, ant.cvr_pct),
            dica: cvrMed ? 'Fluxo saudável. Continue testando fotos reais.' : 'Revise fotos da 1ª dobra, tempo de entrega e clareza dos preços.'
        });

        // 2. Conclusão do Pix Online
        const temPix = a.pix_iniciados > 0;
        const pixTaxa = temPix ? a.taxa_pix_pct : 0;
        const pixOk = temPix && pixTaxa >= 85;
        const pixMed = temPix && pixTaxa >= 65;
        const cardPix = montarCardKpi({
            titulo: '💸 Conclusão Pix Online',
            valorFmt: temPix ? `${pixTaxa.toFixed(1).replace('.', ',')}%` : '—',
            subtitulo: `${a.pix_confirmados} pago(s) de ${a.pix_iniciados} gerado(s)`,
            metaTexto: '≥ 85% pagos (sair de ~55%)',
            statusCor: !temPix ? '#64748b' : (pixOk ? '#10b981' : (pixMed ? '#f59e0b' : '#ef4444')),
            statusTxt: !temPix ? 'Sem dados' : (pixOk ? 'Na Meta' : (pixMed ? 'Evoluindo' : 'Atrito Alto')),
            variacaoHtml: temPix ? badgeVariacao(pixTaxa, ant.taxa_pix_pct || 0) : '<span style="font-size:0.74rem; color:#64748b;">Aguardando pedidos Pix</span>',
            dica: pixOk ? 'Ótima conversão no Pix online!' : 'Priorize ativar Pix Biométrico (JSR) / Google Pay na próxima etapa.'
        });

        // 3. Ticket Médio (AOV) do Canal Próprio
        const aovOk = a.ticket_medio_site >= 35;
        const aovMed = a.ticket_medio_site >= 30;
        const cardAov = montarCardKpi({
            titulo: '💰 Ticket Médio (Site Próprio)',
            valorFmt: `R$ ${a.ticket_medio_site.toFixed(2).replace('.', ',')}`,
            subtitulo: `Faturamento site: R$ ${a.faturamento_site.toFixed(2).replace('.', ',')}`,
            metaTexto: '+15% a +24% (alvo R$ 35–45)',
            statusCor: aovOk ? '#10b981' : (aovMed ? '#f59e0b' : '#ef4444'),
            statusTxt: aovOk ? 'Forte' : (aovMed ? 'Selo OK' : 'Abaixo R$ 30'),
            variacaoHtml: badgeVariacao(a.ticket_medio_site, ant.ticket_medio_site),
            dica: aovOk ? 'Barra de metas + Produtos-Ponte puxando bem o ticket.' : 'Cadastre 2 itens de R$ 4 a R$ 12 nas Ofertas de Checkout (Produtos-Ponte).'
        });

        // 4. Fatia do Canal Próprio
        const fatiaOk = a.fatia_canal_proprio_pct >= 70;
        const fatiaMed = a.fatia_canal_proprio_pct >= 50;
        const cardFatia = montarCardKpi({
            titulo: '🛵 Fatia do Canal Próprio',
            valorFmt: `${a.fatia_canal_proprio_pct.toFixed(1).replace('.', ',')}%`,
            subtitulo: `Site: ${a.pedidos_site} | Apps: ${a.pedidos_marketplaces} | Zap: ${a.pedidos_whatsapp}`,
            metaTexto: '70% a 80% do delivery total',
            statusCor: fatiaOk ? '#10b981' : (fatiaMed ? '#f59e0b' : '#ef4444'),
            statusTxt: fatiaOk ? 'Independência' : (fatiaMed ? 'Migrando' : 'Depend. App'),
            variacaoHtml: badgeVariacao(a.fatia_canal_proprio_pct, ant.fatia_canal_proprio_pct),
            dica: fatiaOk ? 'Excelente preservação de margem!' : 'Coloque encarte com QR Code em 100% dos pedidos do Aiqfome.'
        });

        // 5. Recompra em 30 dias
        const recOk = rec.taxa_pct >= 30;
        const recMed = rec.taxa_pct >= 18;
        const cardRecompra = montarCardKpi({
            titulo: '🔄 Recompra em 30 Dias',
            valorFmt: `${rec.taxa_pct.toFixed(1).replace('.', ',')}%`,
            subtitulo: `${rec.recorrentes} cliente(s) voltaram de ${rec.base_ativa} ativos`,
            metaTexto: '30% a 50% (Cartela + 1º Selo)',
            statusCor: recOk ? '#10b981' : (recMed ? '#f59e0b' : '#ef4444'),
            statusTxt: recOk ? 'Fidelizado' : (recMed ? 'Moderado' : 'Baixo'),
            variacaoHtml: '<span style="font-size:0.74rem; color:#64748b;">Janela fixa dos últimos 30 dias</span>',
            dica: recOk ? 'Clube de Selos girando forte!' : 'Mande lembrete no Zap entre 14 e 21 dias p/ quem está a 1–2 selos do prêmio.'
        });

        grid.innerHTML = cardCvr + cardPix + cardAov + cardFatia + cardRecompra;
    } catch (e) {
        console.error(e);
        grid.innerHTML = '<p style="color: #dc2626; grid-column: 1 / -1; text-align: center;">⚠️ Não foi possível carregar os indicadores semanais agora.</p>';
    }
}