// auth.js - O Fiscal de Segurança da Icesoft

function verificarAcesso() {
    // 1. Procura o "crachá" (token) no bolso do navegador
    const cracha = localStorage.getItem('icesoft_token');
    
    // 2. Se o crachá não existir, memoriza a tela atual e envia para o login
    if (!cracha) {
        localStorage.setItem('icesoft_retorno_login', window.location.href);
        window.location.href = '../login/index.html'; // Ajuste o caminho se necessário
        return false;
    }
    
    // 3. Se tiver crachá, deixa a tela carregar normalmente
    return true;
}

// 4. Cria o botão de sair (destrói o crachá e expulsa da tela)
function fazerLogout() {
    localStorage.removeItem('icesoft_token');
    localStorage.removeItem('icesoft_usuario');
    window.location.href = '../login/index.html';
}

// Executa a verificação no exato milissegundo que a tela abre
verificarAcesso();

// 🛡️ BLINDAGEM AUTOMÁTICA: Envia o crachá em todas as chamadas das telas internas para a API
(function ativarCrachaGlobal() {
    const API_BASE_ICESOFT = 'https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host/api';
    const fetchOriginal = window.fetch;

    window.fetch = async function(url, options = {}) {
        if (typeof url === 'string' && url.startsWith(API_BASE_ICESOFT)) {
            const token = localStorage.getItem('icesoft_token');
            const opts = { ...options };
            const headers = new Headers(opts.headers || {});

            if (token && !headers.has('Authorization')) {
                headers.set('Authorization', `Bearer ${token}`);
            }
            opts.headers = headers;

            const resposta = await fetchOriginal(url, opts);

            // Se o crachá venceu no meio do expediente, salva a tela atual e pede novo login
            if ((resposta.status === 401 || resposta.status === 403) && !url.includes('/api/login')) {
                localStorage.setItem('icesoft_retorno_login', window.location.href);
                localStorage.removeItem('icesoft_token');
                window.location.href = '../login/index.html';
            }
            return resposta;
        }
        return fetchOriginal(url, options);
    };
})();

// ==========================================
// 📡 RADAR GLOBAL DE CLIENTES ONLINE
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
    // 1. Verifica se a página atual tem o menu lateral com a bolinha do radar
    const badgeRadar = document.getElementById('online-notification-badge');
    if (!badgeRadar) return; // Se for a tela de login (que não tem menu), ele ignora

    // 2. Injeta a antena do Socket.IO silenciosamente no HTML se ela não existir
    if (typeof io === 'undefined') {
        const script = document.createElement('script');
        script.src = "https://cdn.socket.io/4.7.2/socket.io.min.js";
        script.onload = ligarRadarGlobal;
        document.head.appendChild(script);
    } else {
        ligarRadarGlobal();
    }

    // 3. Liga o rádio
    function ligarRadarGlobal() {
        try {
            const socket = io('https://icesoft-sistema-icesoft-api-v2.tm3i9u.easypanel.host');
            
            socket.on('atualiza_clientes_online', (quantidade) => {
                const badge = document.getElementById('online-notification-badge');
                if (badge) {
                    if (quantidade > 0) {
                        badge.textContent = quantidade;
                        badge.style.display = 'flex';
                        badge.title = `${quantidade} cliente(s) navegando no cardápio agora!`;
                    } else {
                        badge.style.display = 'none';
                    }
                }
            });
        } catch(e) {
            console.log("⚠️ Radar global offline: ", e);
        }
    }
});