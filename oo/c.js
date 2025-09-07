// Variáveis globais
let ordensServico = [];
let tecnicos = [];
let usuarios = [
    { id: 1, usuario: 'admin', senha: 'admin123', nome: 'Administrador', tipo: 'admin' }
];
let proximoId = 1;
let usuarioLogado = null;

// Sistema de navegação
let historicoNavegacao = ['dashboard'];
let paginaAtual = 'dashboard';

// Sistema de sincronização
const STORAGE_KEY = 'sistemaOS_dados';
const SYNC_INTERVAL = 30000; // 30 segundos
let syncTimer = null;

// Inicialização
document.addEventListener('DOMContentLoaded', function () {
    inicializarSistema();
});

// Sistema de Sincronização de Dados em Nuvem
let FIREBASE_URL = localStorage.getItem('firebaseURL') || 'https://teste-b4489-default-rtdb.firebaseio.com/dados/tecnicos/0'; // URL do Firebase
let isOnline = navigator.onLine;
let syncQueue = []; // Fila de sincronização para quando estiver offline

function inicializarSistema() {
    verificarConexao();
    carregarDados();
    verificarLogin();
    iniciarSincronizacao();
}

function verificarConexao() {
    window.addEventListener('online', () => {
        isOnline = true;
        atualizarStatusSync('success', 'Online');
        processarFilaSincronizacao();
    });

    window.addEventListener('offline', () => {
        isOnline = false;
        atualizarStatusSync('offline', 'Offline');
    });
}

async function carregarDados() {
    try {
        atualizarStatusSync('syncing', 'Carregando dados...');

        // Tentar carregar da nuvem primeiro
        if (isOnline) {
            const dadosNuvem = await carregarDaNuvem();
            if (dadosNuvem) {
                ordensServico = dadosNuvem.ordensServico || [];
                tecnicos = dadosNuvem.tecnicos || [];
                usuarios = dadosNuvem.usuarios || [
                    { id: 1, usuario: 'admin', senha: 'admin123', nome: 'Administrador', tipo: 'admin' }
                ];
                proximoId = dadosNuvem.proximoId || 1;

                // Salvar localmente como backup
                salvarLocal();
                console.log('Dados carregados da nuvem');
                atualizarStatusSync('success', 'Sincronizado');
                return;
            }
        }

        // Se não conseguir da nuvem, carregar do localStorage
        const dadosLocal = localStorage.getItem(STORAGE_KEY);
        if (dadosLocal) {
            const dados = JSON.parse(dadosLocal);
            ordensServico = dados.ordensServico || [];
            tecnicos = dados.tecnicos || [];
            usuarios = dados.usuarios || [
                { id: 1, usuario: 'admin', senha: 'admin123', nome: 'Administrador', tipo: 'admin' }
            ];
            proximoId = dados.proximoId || 1;
            console.log('Dados carregados do localStorage');

            if (isOnline) {
                // Tentar sincronizar dados locais com a nuvem
                await salvarNaNuvem();
            } else {
                atualizarStatusSync('offline', 'Offline - Dados locais');
            }
        } else {
            // Dados padrão se não houver nada
            usuarios = [{ id: 1, usuario: 'admin', senha: 'admin123', nome: 'Administrador', tipo: 'admin' }];
            proximoId = 1;
            if (isOnline) {
                await salvarNaNuvem();
            }
        }
    } catch (error) {
        console.error('Erro ao carregar dados:', error);
        atualizarStatusSync('error', 'Erro ao carregar');
        mostrarToast('Erro ao carregar dados da nuvem. Usando dados locais.', 'error');
    }
}

async function carregarDaNuvem() {
    try {
        const response = await fetch(`${FIREBASE_URL}/dados.json`);
        if (response.ok) {
            const dados = await response.json();
            return dados;
        }
        return null;
    } catch (error) {
        console.error('Erro ao carregar da nuvem:', error);
        return null;
    }
}

async function salvarNaNuvem() {
    if (!isOnline) {
        // Adicionar à fila se estiver offline
        syncQueue.push('salvar');
        return;
    }

    try {
        const dados = {
            ordensServico: ordensServico,
            tecnicos: tecnicos,
            usuarios: usuarios,
            proximoId: proximoId,
            ultimaAtualizacao: new Date().toISOString(),
            versao: Date.now() // Para controle de versão
        };

        const response = await fetch(`${FIREBASE_URL}/dados.json`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(dados)
        });

        if (response.ok) {
            console.log('Dados salvos na nuvem');
            localStorage.setItem('ultimaSincronizacao', new Date().toISOString());
            atualizarStatusSync('success', 'Sincronizado');
            return true;
        } else {
            throw new Error('Erro ao salvar na nuvem');
        }
    } catch (error) {
        console.error('Erro ao salvar na nuvem:', error);
        atualizarStatusSync('error', 'Erro na sincronização');
        syncQueue.push('salvar');
        return false;
    }
}

function salvarLocal() {
    try {
        const dados = {
            ordensServico: ordensServico,
            tecnicos: tecnicos,
            usuarios: usuarios,
            proximoId: proximoId,
            ultimaAtualizacao: new Date().toISOString()
        };

        localStorage.setItem(STORAGE_KEY, JSON.stringify(dados));

        // Manter compatibilidade
        localStorage.setItem('ordensServico', JSON.stringify(ordensServico));
        localStorage.setItem('tecnicos', JSON.stringify(tecnicos));
        localStorage.setItem('usuarios', JSON.stringify(usuarios));
        localStorage.setItem('proximoId', proximoId.toString());
    } catch (error) {
        console.error('Erro ao salvar localmente:', error);
    }
}

async function salvarDados() {
    try {
        // Sempre salvar localmente primeiro
        salvarLocal();

        // Tentar salvar na nuvem
        if (isOnline) {
            atualizarStatusSync('syncing', 'Sincronizando...');
            await salvarNaNuvem();
        } else {
            atualizarStatusSync('offline', 'Salvo localmente');
            syncQueue.push('salvar');
        }
    } catch (error) {
        console.error('Erro ao salvar dados:', error);
        atualizarStatusSync('error', 'Erro ao salvar');
    }
}

async function processarFilaSincronizacao() {
    if (!isOnline || syncQueue.length === 0) return;

    atualizarStatusSync('syncing', 'Sincronizando pendências...');

    while (syncQueue.length > 0) {
        const acao = syncQueue.shift();
        if (acao === 'salvar') {
            await salvarNaNuvem();
        }
    }
}

async function sincronizarComServidor() {
    if (!isOnline) {
        atualizarStatusSync('offline', 'Offline');
        return;
    }

    try {
        atualizarStatusSync('syncing', 'Verificando atualizações...');

        // Verificar se há dados mais recentes na nuvem
        const dadosNuvem = await carregarDaNuvem();
        if (dadosNuvem && dadosNuvem.versao) {
            const dadosLocal = localStorage.getItem(STORAGE_KEY);
            let versaoLocal = 0;

            if (dadosLocal) {
                const dados = JSON.parse(dadosLocal);
                versaoLocal = dados.versao || 0;
            }

            // Se a versão da nuvem é mais recente, atualizar dados locais
            if (dadosNuvem.versao > versaoLocal) {
                ordensServico = dadosNuvem.ordensServico || [];
                tecnicos = dadosNuvem.tecnicos || [];
                usuarios = dadosNuvem.usuarios || [];
                proximoId = dadosNuvem.proximoId || 1;

                salvarLocal();

                // Atualizar interface se necessário
                if (usuarioLogado) {
                    atualizarDashboard();
                    carregarListaOS();
                    carregarTecnicos();
                    carregarConfiguracoes();
                }

            }
        }

        atualizarStatusSync('success', 'Sincronizado');
    } catch (error) {
        console.error('Erro na sincronização:', error);
        atualizarStatusSync('error', 'Erro na sincronização');
    }
}

function atualizarStatusSync(status, texto) {
    const iconSync = document.getElementById('iconSync');
    const textSync = document.getElementById('textSync');
    const statusSync = document.getElementById('statusSync');

    if (!iconSync || !textSync || !statusSync) return;

    statusSync.classList.remove('hidden');

    switch (status) {
        case 'success':
            iconSync.className = 'fas fa-cloud text-green-400';
            textSync.textContent = texto;
            break;
        case 'error':
            iconSync.className = 'fas fa-exclamation-triangle text-red-400';
            textSync.textContent = texto;
            break;
        case 'syncing':
            iconSync.className = 'fas fa-sync-alt fa-spin text-blue-400';
            textSync.textContent = texto;
            break;
        case 'offline':
            iconSync.className = 'fas fa-wifi text-gray-400';
            textSync.textContent = 'Offline';
            break;
    }

    // Esconder status após 3 segundos se for sucesso
    if (status === 'success') {
        setTimeout(() => {
            statusSync.classList.add('hidden');
        }, 3000);
    }
}

function iniciarSincronizacao() {
    // Sincronizar periodicamente
    syncTimer = setInterval(() => {
        sincronizarComServidor();
    }, SYNC_INTERVAL);

    // Sincronizar quando a página ganhar foco
    window.addEventListener('focus', () => {
        sincronizarComServidor();
    });

    // Detectar se está online/offline
    window.addEventListener('online', () => {
        atualizarStatusSync('success', 'Online');
        sincronizarComServidor();
    });

    window.addEventListener('offline', () => {
        atualizarStatusSync('offline', 'Offline');
    });
}

// Sistema de Navegação com Histórico
function adicionarAoHistorico(pagina) {
    if (paginaAtual !== pagina) {
        historicoNavegacao.push(paginaAtual);
        paginaAtual = pagina;
        atualizarBotaoVoltar();
    }
}

function voltarPaginaAnterior() {
    if (historicoNavegacao.length > 0) {
        const paginaAnterior = historicoNavegacao.pop();
        paginaAtual = paginaAnterior;
        showTab(paginaAnterior, false); // false para não adicionar ao histórico novamente
        atualizarBotaoVoltar();
    }
}

function atualizarBotaoVoltar() {
    const btnVoltar = document.getElementById('btnVoltarMobile');
    if (btnVoltar) {
        if (historicoNavegacao.length > 0 && window.innerWidth < 768) {
            btnVoltar.style.display = 'block';
        } else {
            btnVoltar.style.display = 'none';
        }
    }
}

// Atualizar quando a tela for redimensionada
window.addEventListener('resize', atualizarBotaoVoltar);

// Sistema de Login
function verificarLogin() {
    const loginSalvo = localStorage.getItem('usuarioLogado');
    if (loginSalvo) {
        usuarioLogado = JSON.parse(loginSalvo);
        iniciarSistema();
    } else {
        document.getElementById('loginScreen').classList.remove('hidden');
        document.getElementById('mainSystem').classList.add('hidden');
    }
}

document.getElementById('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const usuario = document.getElementById('loginUser').value;
    const senha = document.getElementById('loginPassword').value;

    const usuarioEncontrado = usuarios.find(u => u.usuario === usuario && u.senha === senha);

    if (usuarioEncontrado) {
        usuarioLogado = usuarioEncontrado;
        localStorage.setItem('usuarioLogado', JSON.stringify(usuarioLogado));
        iniciarSistema();
    } else {
        mostrarToast('Usuário ou senha incorretos!', 'error');
    }
});

// Formulário de cadastro
document.getElementById('cadastroForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const nome = document.getElementById('cadastroNome').value;
    const usuario = document.getElementById('cadastroUser').value;
    const senha = document.getElementById('cadastroPassword').value;
    const confirmarSenha = document.getElementById('cadastroConfirmPassword').value;
    const tipo = document.getElementById('cadastroTipo').value;

    // Validações
    if (senha !== confirmarSenha) {
        mostrarToast('As senhas não coincidem!', 'error');
        return;
    }

    if (senha.length < 3) {
        mostrarToast('A senha deve ter pelo menos 3 caracteres!', 'error');
        return;
    }

    // Verificar se o usuário já existe
    if (usuarios.find(u => u.usuario === usuario)) {
        mostrarToast('Nome de usuário já existe!', 'error');
        return;
    }

    // Criar novo usuário
    const novoUsuario = {
        id: Date.now(),
        usuario: usuario,
        senha: senha,
        nome: nome,
        tipo: tipo,
        dataUltimoCadastro: new Date().toISOString()
    };

    usuarios.push(novoUsuario);
    salvarDados();

    // Limpar formulário
    document.getElementById('cadastroForm').reset();

    // Voltar para login
    mostrarTabLogin();

    mostrarToast('Conta criada com sucesso! Faça login para continuar.');
});

// Funções para alternar entre login e cadastro
function mostrarTabLogin() {
    document.getElementById('loginForm').classList.remove('hidden');
    document.getElementById('cadastroForm').classList.add('hidden');

    document.getElementById('tabLogin').className = 'flex-1 py-3 text-sm font-medium border-b-2 border-blue-500 text-blue-600';
    document.getElementById('tabCadastro').className = 'flex-1 py-3 text-sm font-medium border-b-2 border-gray-200 text-gray-500';
}

function mostrarTabCadastro() {
    document.getElementById('loginForm').classList.add('hidden');
    document.getElementById('cadastroForm').classList.remove('hidden');

    document.getElementById('tabLogin').className = 'flex-1 py-3 text-sm font-medium border-b-2 border-gray-200 text-gray-500';
    document.getElementById('tabCadastro').className = 'flex-1 py-3 text-sm font-medium border-b-2 border-blue-500 text-blue-600';
}

function iniciarSistema() {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('mainSystem').classList.remove('hidden');

    // Configurar interface baseada no tipo de usuário
    configurarInterface();

    // Inicializar sistema
    atualizarHora();
    setInterval(atualizarHora, 1000);
    carregarTecnicos();
    atualizarDashboard();
    carregarListaOS();

    // Mostrar informações do usuário
    document.getElementById('userInfo').textContent = usuarioLogado.nome;
    document.getElementById('userRole').textContent = getTipoUsuarioTexto(usuarioLogado.tipo);

    // Definir tab inicial baseada no tipo de usuário
    if (usuarioLogado.tipo === 'funcionario') {
        showTab('lista', false);
    } else {
        showTab('dashboard', false);
    }
}

function configurarInterface() {
    const tipo = usuarioLogado.tipo;

    // Elementos que só admin pode ver
    const adminElements = ['usuariosSection', 'backupSection', 'senhaAdminSection'];
    adminElements.forEach(id => {
        const element = document.getElementById(id);
        if (element) {
            element.style.display = tipo === 'admin' ? 'block' : 'none';
        }
    });

    // Elementos que admin e funcionário podem ver (criar OS)
    const adminFuncElements = ['novaOSBtn', 'novaOSBtnDesktop', 'fabBtn'];
    adminFuncElements.forEach(id => {
        const element = document.getElementById(id);
        if (element) {
            element.style.display = (tipo === 'admin' || tipo === 'funcionario') ? 'block' : 'none';
        }
    });

    // Dashboard - apenas admin e mecânico podem ver
    const dashboardElements = ['dashboardBtnDesktop'];
    dashboardElements.forEach(id => {
        const element = document.getElementById(id);
        if (element) {
            element.style.display = (tipo === 'admin' || tipo === 'mecanico') ? 'block' : 'none';
        }
    });

    // Configurações - todos podem ver, mas com diferentes permissões
    const configElements = ['configBtn', 'configBtnDesktop'];
    configElements.forEach(id => {
        const element = document.getElementById(id);
        if (element) {
            element.style.display = 'block';
        }
    });

    // Seção de técnicos - apenas admin pode ver
    const tecnicosSection = document.getElementById('tecnicosSection');
    if (tecnicosSection) {
        tecnicosSection.style.display = tipo === 'admin' ? 'block' : 'none';
    }

    // Tab de gestão de mecânicos - apenas admin pode ver
    const adminMecanicosTab = document.getElementById('adminMecanicosTab');
    if (adminMecanicosTab) {
        if (tipo === 'admin') {
            adminMecanicosTab.classList.remove('hidden');
        } else {
            adminMecanicosTab.classList.add('hidden');
        }
    }

    // Tab específica do mecânico
    if (tipo === 'mecanico') {
        document.getElementById('mecanicoTab').classList.remove('hidden');

        // Configurar navegação mobile para mecânico
        const mobileNav = document.getElementById('mobileNav');
        mobileNav.innerHTML = `
                    <button onclick="showTab('dashboard')" class="tab-btn flex-1 py-3 text-center text-xs tab-active">
                        <i class="fas fa-home block mb-1"></i>
                        <span>Início</span>
                    </button>
                    <button onclick="showTab('lista')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-list block mb-1"></i>
                        <span>Todas</span>
                    </button>
                    <button onclick="showTab('mecanico')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-wrench block mb-1"></i>
                        <span>Minhas</span>
                    </button>
                    <button onclick="showTab('config')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-cog block mb-1"></i>
                        <span>Config</span>
                    </button>
                `;
    } else if (tipo === 'admin') {
        // Configurar navegação mobile para admin
        const mobileNav = document.getElementById('mobileNav');
        mobileNav.innerHTML = `
                    <button onclick="showTab('dashboard')" class="tab-btn flex-1 py-3 text-center text-xs tab-active">
                        <i class="fas fa-home block mb-1"></i>
                        <span>Início</span>
                    </button>
                    <button onclick="showTab('lista')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-list block mb-1"></i>
                        <span>Lista</span>
                    </button>
                    <button onclick="showTab('nova')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-plus block mb-1"></i>
                        <span>Nova</span>
                    </button>
                    <button onclick="showTab('adminMecanicos')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-users-cog block mb-1"></i>
                        <span>Mecânicos</span>
                    </button>
                    <button onclick="showTab('config')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-cog block mb-1"></i>
                        <span>Config</span>
                    </button>
                `;
    } else if (tipo === 'funcionario') {
        // Configurar navegação mobile para funcionário (sem dashboard)
        const mobileNav = document.getElementById('mobileNav');
        mobileNav.innerHTML = `
                    <button onclick="showTab('lista')" class="tab-btn flex-1 py-3 text-center text-xs tab-active">
                        <i class="fas fa-list block mb-1"></i>
                        <span>Lista</span>
                    </button>
                    <button onclick="showTab('nova')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-plus block mb-1"></i>
                        <span>Nova</span>
                    </button>
                    <button onclick="showTab('config')" class="tab-btn flex-1 py-3 text-center text-xs text-gray-500">
                        <i class="fas fa-cog block mb-1"></i>
                        <span>Config</span>
                    </button>
                `;
    }
}

// Alterar senha do admin
document.getElementById('alterarSenhaForm').addEventListener('submit', function (e) {
    e.preventDefault();

    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    const senhaAtual = document.getElementById('senhaAtual').value;
    const novaSenha = document.getElementById('novaSenha').value;
    const confirmarSenha = document.getElementById('confirmarSenha').value;

    // Verificar senha atual
    if (senhaAtual !== usuarioLogado.senha) {
        mostrarToast('Senha atual incorreta!', 'error');
        return;
    }

    // Verificar se as senhas coincidem
    if (novaSenha !== confirmarSenha) {
        mostrarToast('As senhas não coincidem!', 'error');
        return;
    }

    // Verificar se a nova senha não está vazia
    if (novaSenha.length < 3) {
        mostrarToast('A nova senha deve ter pelo menos 3 caracteres!', 'error');
        return;
    }

    // Atualizar senha
    const adminUser = usuarios.find(u => u.tipo === 'admin');
    if (adminUser) {
        adminUser.senha = novaSenha;
        usuarioLogado.senha = novaSenha;

        salvarDados();
        localStorage.setItem('usuarioLogado', JSON.stringify(usuarioLogado));

        // Limpar formulário
        document.getElementById('alterarSenhaForm').reset();

        mostrarToast('Senha alterada com sucesso!');
    }
});

function logout() {
    localStorage.removeItem('usuarioLogado');
    usuarioLogado = null;
    document.getElementById('loginScreen').classList.remove('hidden');
    document.getElementById('mainSystem').classList.add('hidden');
    document.getElementById('loginUser').value = '';
    document.getElementById('loginPassword').value = '';
}

function getTipoUsuarioTexto(tipo) {
    const tipos = {
        'admin': 'Administrador',
        'funcionario': 'Funcionário',
        'mecanico': 'Mecânico'
    };
    return tipos[tipo] || tipo;
}

function atualizarHora() {
    const now = new Date();
    document.getElementById('currentTime').textContent =
        now.toLocaleDateString('pt-BR') + ' ' + now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function showTab(tabName, adicionarHistorico = true) {
    // Verificar permissões
    if (!podeAcessarTab(tabName)) {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    // Adicionar ao histórico se necessário
    if (adicionarHistorico) {
        adicionarAoHistorico(tabName);
    }

    // Esconder todas as tabs
    document.querySelectorAll('.tab-content').forEach(tab => {
        tab.classList.add('hidden');
    });

    // Remover classe ativa de todos os botões
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('tab-active');
        btn.classList.add('text-gray-500');
    });

    // Mostrar tab selecionada
    document.getElementById(tabName).classList.remove('hidden');

    // Ativar botão correspondente - buscar por onclick que corresponde à tab
    document.querySelectorAll('.tab-btn').forEach(btn => {
        const onclick = btn.getAttribute('onclick');
        if (onclick && onclick.includes(`showTab('${tabName}')`)) {
            btn.classList.remove('text-gray-500');
            btn.classList.add('tab-active');
        }
    });


    // Ações específicas por tab
    if (tabName === 'dashboard') {
        atualizarDashboard();
    } else if (tabName === 'lista') {
        carregarListaOS();
    } else if (tabName === 'nova') {
        // Inicializar formulário de nova OS
        currentStep = 1;
        atualizarStep();
        atualizarProximoNumero();
    } else if (tabName === 'mecanico') {
        carregarMinhasOS();
    } else if (tabName === 'adminMecanicos') {
        carregarTodasOSMecanicos();
    } else if (tabName === 'config') {
        carregarConfiguracoes();
    }

}

function podeAcessarTab(tabName) {
    const tipo = usuarioLogado.tipo;

    if (tipo === 'admin') return true;

    if (tipo === 'funcionario') {
        return ['lista', 'nova', 'config'].includes(tabName);
    }

    if (tipo === 'mecanico') {
        return ['dashboard', 'lista', 'mecanico', 'config'].includes(tabName);
    }

    return false;
}

// Modais
function abrirModalUsuario() {
    document.getElementById('modalUsuario').classList.remove('hidden');
}

function fecharModalUsuario() {
    document.getElementById('modalUsuario').classList.add('hidden');
    document.getElementById('usuarioForm').reset();
}

function abrirModalTecnico() {
    carregarUsuariosMecanicos();
    document.getElementById('modalTecnico').classList.remove('hidden');
}

function fecharModalTecnico() {
    document.getElementById('modalTecnico').classList.add('hidden');
    document.getElementById('tecnicoForm').reset();
}

function abrirModalAdmin() {
    document.getElementById('modalAdmin').classList.remove('hidden');
}

function fecharModalAdmin() {
    document.getElementById('modalAdmin').classList.add('hidden');
    document.getElementById('adminForm').reset();
}

function carregarUsuariosMecanicos() {
    const select = document.getElementById('usuarioTecnico');
    select.innerHTML = '<option value="">Nenhum usuário vinculado</option>';

    const mecanicos = usuarios.filter(u => u.tipo === 'mecanico');
    mecanicos.forEach(mecanico => {
        const option = document.createElement('option');
        option.value = mecanico.usuario;
        option.textContent = `${mecanico.nome} (${mecanico.usuario})`;
        select.appendChild(option);
    });
}

// Formulários
document.getElementById('usuarioForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const nome = document.getElementById('nomeUsuario').value;
    const login = document.getElementById('loginUsuario').value;
    const senha = document.getElementById('senhaUsuario').value;
    const tipo = document.getElementById('tipoUsuario').value;

    // Verificar se o usuário já existe
    if (usuarios.find(u => u.usuario === login)) {
        mostrarToast('Nome de usuário já existe!', 'error');
        return;
    }

    const novoUsuario = {
        id: Date.now(),
        usuario: login,
        senha: senha,
        nome: nome,
        tipo: tipo,
        dataUltimoCadastro: new Date().toISOString()
    };

    usuarios.push(novoUsuario);
    salvarDados();

    fecharModalUsuario();
    carregarListaUsuarios();
    mostrarToast('Usuário criado com sucesso!');
});

document.getElementById('tecnicoForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const nome = document.getElementById('nomeTecnico').value;
    const especialidade = document.getElementById('especialidadeTecnico').value;
    const usuario = document.getElementById('usuarioTecnico').value;

    const novoTecnico = {
        id: Date.now(),
        nome: nome,
        especialidade: especialidade,
        usuario: usuario || null
    };

    tecnicos.push(novoTecnico);
    salvarDados();

    fecharModalTecnico();
    carregarTecnicos();
    carregarListaTecnicos();
    mostrarToast('Técnico criado com sucesso!');
});

document.getElementById('adminForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const nome = document.getElementById('nomeAdmin').value;
    const login = document.getElementById('loginAdmin').value;
    const senha = document.getElementById('senhaAdmin').value;

    // Verificar se o usuário já existe
    if (usuarios.find(u => u.usuario === login)) {
        mostrarToast('Nome de usuário já existe!', 'error');
        return;
    }

    const novoAdmin = {
        id: Date.now(),
        usuario: login,
        senha: senha,
        nome: nome,
        tipo: 'admin',
        dataUltimoCadastro: new Date().toISOString()
    };

    usuarios.push(novoAdmin);
    salvarDados();

    fecharModalAdmin();
    carregarListaUsuarios();
    mostrarToast('Administrador criado com sucesso!');
});

function carregarTecnicos() {
    const select = document.getElementById('tecnico');
    select.innerHTML = '<option value="">Selecione um técnico</option>';

    tecnicos.forEach(tecnico => {
        const option = document.createElement('option');
        option.value = tecnico.id;
        option.textContent = `${tecnico.nome} - ${tecnico.especialidade}`;
        select.appendChild(option);
    });
}

function carregarConfiguracoes() {
    // Atualizar informações pessoais
    atualizarInformacoesPessoais();

    if (usuarioLogado.tipo === 'admin') {
        carregarListaUsuarios();
        carregarListaTecnicos();
        atualizarStatusBanco();
    }
}

// Funções de gerenciamento do banco de dados
function atualizarStatusBanco() {
    const statusConexao = document.getElementById('statusConexao');
    const indicadorConexao = document.getElementById('indicadorConexao');
    const urlBanco = document.getElementById('urlBanco');
    const ultimaSync = document.getElementById('ultimaSync');
    const dadosNaFila = document.getElementById('dadosNaFila');
    const modoOperacao = document.getElementById('modoOperacao');

    if (urlBanco) {
    urlBanco.value = 'https://teste-b4489-default-rtdb.firebaseio.com/';
}

    if (statusConexao && indicadorConexao) {
        if (isOnline) {
            statusConexao.textContent = 'Conectado à nuvem';
            indicadorConexao.className = 'w-4 h-4 rounded-full bg-green-500';
        } else {
            statusConexao.textContent = 'Offline - Usando dados locais';
            indicadorConexao.className = 'w-4 h-4 rounded-full bg-red-500';
        }
    }

    if (ultimaSync) {
        const ultimaSincronizacao = localStorage.getItem('ultimaSincronizacao');
        if (ultimaSincronizacao) {
            ultimaSync.textContent = new Date(ultimaSincronizacao).toLocaleString('pt-BR');
        } else {
            ultimaSync.textContent = 'Nunca';
        }
    }

    if (dadosNaFila) {
        dadosNaFila.textContent = syncQueue.length;
    }

    if (modoOperacao) {
        modoOperacao.textContent = isOnline ? 'Online' : 'Offline';
    }
}

async function testarConexao() {
    const FIREBASE_URL = 'https://teste-b4489-default-rtdb.firebaseio.com/';
    const urlInput = document.getElementById('urlBanco');
    
    // Preencher o input com a URL fixa
    urlInput.value = FIREBASE_URL;

    try {
        atualizarStatusSync('syncing', 'Testando conexão...');

        const response = await fetch(`${FIREBASE_URL}.json`);

        if (response.ok) {
            localStorage.setItem('firebaseURL', FIREBASE_URL);

            mostrarToast('Conexão testada com sucesso!');
            atualizarStatusSync('success', 'Conectado');
            atualizarStatusBanco(); // Se você tiver essa função
        } else {
            throw new Error('Erro na conexão');
        }
    } catch (error) {
        console.error('Erro ao testar conexão:', error);
        mostrarToast('Erro ao conectar com o banco de dados!', 'error');
        atualizarStatusSync('error', 'Erro na conexão');
    }
}


async function sincronizarManual() {
    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    try {
        atualizarStatusSync('syncing', 'Sincronizando manualmente...');
        await sincronizarComServidor();
        mostrarToast('Sincronização manual concluída!');
        atualizarStatusBanco();
    } catch (error) {
        console.error('Erro na sincronização manual:', error);
        mostrarToast('Erro na sincronização manual!', 'error');
    }
}

async function forcarUpload() {
    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    if (!confirm('Forçar upload dos dados locais para a nuvem?\n\nIsso pode sobrescrever dados na nuvem.')) {
        return;
    }

    try {
        atualizarStatusSync('syncing', 'Enviando dados para nuvem...');
        const sucesso = await salvarNaNuvem();

        if (sucesso) {
            localStorage.setItem('ultimaSincronizacao', new Date().toISOString());
            mostrarToast('Dados enviados para a nuvem com sucesso!');
            atualizarStatusBanco();
        } else {
            mostrarToast('Erro ao enviar dados para a nuvem!', 'error');
        }
    } catch (error) {
        console.error('Erro no upload forçado:', error);
        mostrarToast('Erro ao enviar dados!', 'error');
    }
}

async function forcarDownload() {
    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    if (!confirm('Forçar download dos dados da nuvem?\n\nIsso pode sobrescrever dados locais.')) {
        return;
    }

    try {
        atualizarStatusSync('syncing', 'Baixando dados da nuvem...');
        const dadosNuvem = await carregarDaNuvem();

        if (dadosNuvem) {
            ordensServico = dadosNuvem.ordensServico || [];
            tecnicos = dadosNuvem.tecnicos || [];
            usuarios = dadosNuvem.usuarios || [
                { id: 1, usuario: 'admin', senha: 'admin123', nome: 'Administrador', tipo: 'admin' }
            ];
            proximoId = dadosNuvem.proximoId || 1;

            salvarLocal();
            localStorage.setItem('ultimaSincronizacao', new Date().toISOString());

            // Atualizar interface
            atualizarDashboard();
            carregarListaOS();
            carregarTecnicos();
            carregarConfiguracoes();

            mostrarToast('Dados baixados da nuvem com sucesso!');
            atualizarStatusBanco();
        } else {
            mostrarToast('Nenhum dado encontrado na nuvem!', 'error');
        }
    } catch (error) {
        console.error('Erro no download forçado:', error);
        mostrarToast('Erro ao baixar dados da nuvem!', 'error');
    }
}

function atualizarInformacoesPessoais() {
    // Atualizar perfil
    const perfilNome = document.getElementById('perfilNome');
    const perfilTipo = document.getElementById('perfilTipo');
    const perfilLogin = document.getElementById('perfilLogin');
    const perfilIcone = document.getElementById('perfilIcone');

    if (perfilNome) perfilNome.textContent = usuarioLogado.nome;
    if (perfilTipo) perfilTipo.textContent = getTipoUsuarioTexto(usuarioLogado.tipo);
    if (perfilLogin) perfilLogin.textContent = `Login: ${usuarioLogado.usuario}`;

    // Atualizar ícone/foto baseado no perfil do usuário
    if (perfilIcone) {
        if (usuarioLogado.fotoPerfil) {
            perfilIcone.innerHTML = `<img src="${usuarioLogado.fotoPerfil}" alt="Foto do perfil" class="w-full h-full object-cover rounded-full">`;
        } else {
            const icone = usuarioLogado.tipo === 'admin' ? '👑' :
                usuarioLogado.tipo === 'funcionario' ? '👨‍💼' : '🔧';
            perfilIcone.innerHTML = icone;
        }
    }

    // Atualizar estatísticas pessoais
    const estatisticas = document.getElementById('minhasEstatisticas');
    if (estatisticas) {
        let osComoSolicitante = 0;
        let osComoTecnico = 0;
        let osConcluidas = 0;

        if (usuarioLogado.tipo === 'funcionario' || usuarioLogado.tipo === 'admin') {
            osComoSolicitante = ordensServico.filter(os => os.criadoPor === usuarioLogado.nome).length;
        }

        if (usuarioLogado.tipo === 'mecanico') {
            const tecnicoLogado = tecnicos.find(t => t.usuario === usuarioLogado.usuario);
            if (tecnicoLogado) {
                osComoTecnico = ordensServico.filter(os => os.tecnicoId === tecnicoLogado.id).length;
                osConcluidas = ordensServico.filter(os => os.tecnicoId === tecnicoLogado.id && os.status === 'concluida').length;
            }
        }

        let estatisticasHTML = '';

        if (usuarioLogado.tipo === 'admin') {
            estatisticasHTML = `
                        <div class="text-center">
                            <div class="font-bold text-blue-600 text-xl">${ordensServico.length}</div>
                            <div class="text-gray-600">Total de OS</div>
                        </div>
                        <div class="text-center">
                            <div class="font-bold text-green-600 text-xl">${usuarios.length}</div>
                            <div class="text-gray-600">Usuários</div>
                        </div>
                        <div class="text-center">
                            <div class="font-bold text-purple-600 text-xl">${tecnicos.length}</div>
                            <div class="text-gray-600">Técnicos</div>
                        </div>
                        <div class="text-center">
                            <div class="font-bold text-orange-600 text-xl">${osComoSolicitante}</div>
                            <div class="text-gray-600">OS Criadas</div>
                        </div>
                    `;
        } else if (usuarioLogado.tipo === 'funcionario') {
            estatisticasHTML = `
                        <div class="text-center">
                            <div class="font-bold text-blue-600 text-xl">${osComoSolicitante}</div>
                            <div class="text-gray-600">OS Criadas</div>
                        </div>
                        <div class="text-center">
                            <div class="font-bold text-green-600 text-xl">${ordensServico.filter(os => os.criadoPor === usuarioLogado.nome && os.status === 'concluida').length}</div>
                            <div class="text-gray-600">Concluídas</div>
                        </div>
                    `;
        } else if (usuarioLogado.tipo === 'mecanico') {
            estatisticasHTML = `
                        <div class="text-center">
                            <div class="font-bold text-blue-600 text-xl">${osComoTecnico}</div>
                            <div class="text-gray-600">OS Atribuídas</div>
                        </div>
                        <div class="text-center">
                            <div class="font-bold text-green-600 text-xl">${osConcluidas}</div>
                            <div class="text-gray-600">Concluídas</div>
                        </div>
                        <div class="text-center">
                            <div class="font-bold text-orange-600 text-xl">${ordensServico.filter(os => os.tecnicoId === tecnicos.find(t => t.usuario === usuarioLogado.usuario)?.id && os.status === 'andamento').length}</div>
                            <div class="text-gray-600">Em Andamento</div>
                        </div>
                        <div class="text-center">
                            <div class="font-bold text-red-600 text-xl">${ordensServico.filter(os => os.tecnicoId === tecnicos.find(t => t.usuario === usuarioLogado.usuario)?.id && os.status === 'pendente').length}</div>
                            <div class="text-gray-600">Pendentes</div>
                        </div>
                    `;
        }

        estatisticas.innerHTML = estatisticasHTML;
    }

    // Atualizar informações do técnico
    const infoTecnicoContainer = document.getElementById('infoTecnicoContainer');
    const infoTecnico = document.getElementById('infoTecnico');

    if (usuarioLogado.tipo === 'mecanico') {
        if (infoTecnicoContainer) infoTecnicoContainer.style.display = 'block';

        if (infoTecnico) {
            const tecnicoLogado = tecnicos.find(t => t.usuario === usuarioLogado.usuario);
            if (tecnicoLogado) {
                infoTecnico.innerHTML = `
                            <div><strong>Especialidade:</strong> ${tecnicoLogado.especialidade}</div>
                            <div><strong>ID do Técnico:</strong> ${tecnicoLogado.id}</div>
                            <div class="mt-2 text-xs text-gray-500">
                                Você está vinculado como técnico no sistema e pode executar ordens de serviço.
                            </div>
                        `;
            } else {
                infoTecnico.innerHTML = `
                            <div class="text-orange-600">
                                <i class="fas fa-exclamation-triangle mr-2"></i>
                                Usuário mecânico não vinculado a um técnico.
                            </div>
                            <div class="text-xs text-gray-500 mt-1">
                                Entre em contato com o administrador para vincular sua conta.
                            </div>
                        `;
            }
        }
    } else {
        if (infoTecnicoContainer) infoTecnicoContainer.style.display = 'none';
    }
}

function editarMeuPerfil() {
    // Preencher dados atuais no modal
    document.getElementById('editarNomePerfil').value = usuarioLogado.nome;
    document.getElementById('editarUsuarioPerfil').value = usuarioLogado.usuario;
    document.getElementById('editarTipoPerfil').value = getTipoUsuarioTexto(usuarioLogado.tipo);

    // Carregar foto atual se existir
    const previewFoto = document.getElementById('previewFotoPerfil');
    if (usuarioLogado.fotoPerfil) {
        previewFoto.innerHTML = `<img src="${usuarioLogado.fotoPerfil}" alt="Foto do perfil" class="w-full h-full object-cover rounded-full">`;
    } else {
        const icone = usuarioLogado.tipo === 'admin' ? '👑' :
            usuarioLogado.tipo === 'funcionario' ? '👨‍💼' : '🔧';
        previewFoto.innerHTML = icone;
    }

    document.getElementById('modalEditarPerfil').classList.remove('hidden');
}

function fecharModalEditarPerfil() {
    document.getElementById('modalEditarPerfil').classList.add('hidden');
    document.getElementById('editarPerfilForm').reset();
}

function previewFoto(input) {
    if (input.files && input.files[0]) {
        const reader = new FileReader();
        reader.onload = function (e) {
            const previewFoto = document.getElementById('previewFotoPerfil');
            previewFoto.innerHTML = `<img src="${e.target.result}" alt="Preview" class="w-full h-full object-cover rounded-full">`;
        };
        reader.readAsDataURL(input.files[0]);
    }
}

function removerFotoPerfil() {
    const previewFoto = document.getElementById('previewFotoPerfil');
    const icone = usuarioLogado.tipo === 'admin' ? '👑' :
        usuarioLogado.tipo === 'funcionario' ? '👨‍💼' : '🔧';
    previewFoto.innerHTML = icone;
    document.getElementById('inputFotoPerfil').value = '';
}

// Formulário de editar perfil
document.getElementById('editarPerfilForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const novoNome = document.getElementById('editarNomePerfil').value;
    const inputFoto = document.getElementById('inputFotoPerfil');

    // Atualizar nome
    const usuarioIndex = usuarios.findIndex(u => u.id === usuarioLogado.id);
    if (usuarioIndex !== -1) {
        usuarios[usuarioIndex].nome = novoNome;
        usuarios[usuarioIndex].perfilAtualizado = new Date().toISOString();
        usuarioLogado.nome = novoNome;

        // Atualizar foto se foi selecionada
        if (inputFoto.files && inputFoto.files[0]) {
            const reader = new FileReader();
            reader.onload = function (e) {
                usuarios[usuarioIndex].fotoPerfil = e.target.result;
                usuarioLogado.fotoPerfil = e.target.result;

                localStorage.setItem('usuarios', JSON.stringify(usuarios));
                localStorage.setItem('usuarioLogado', JSON.stringify(usuarioLogado));

                atualizarInformacoesPessoais();
                atualizarFotoHeader();
                fecharModalEditarPerfil();
                mostrarToast('Perfil atualizado com sucesso!');
            };
            reader.readAsDataURL(inputFoto.files[0]);
        } else {
            // Se não há nova foto, verificar se deve remover a atual
            const previewFoto = document.getElementById('previewFotoPerfil');
            if (!previewFoto.querySelector('img')) {
                usuarios[usuarioIndex].fotoPerfil = null;
                usuarioLogado.fotoPerfil = null;
            }

            localStorage.setItem('usuarios', JSON.stringify(usuarios));
            localStorage.setItem('usuarioLogado', JSON.stringify(usuarioLogado));

            atualizarInformacoesPessoais();
            atualizarFotoHeader();
            fecharModalEditarPerfil();
            mostrarToast('Perfil atualizado com sucesso!');
        }
    } else {
        mostrarToast('Erro ao atualizar perfil!', 'error');
    }
});

function atualizarFotoHeader() {
    // Atualizar informações do usuário no header se necessário
    document.getElementById('userInfo').textContent = usuarioLogado.nome;
}

function alterarMinhaSenha() {
    const senhaAtual = prompt('Digite sua senha atual:');
    if (!senhaAtual) return;

    if (senhaAtual !== usuarioLogado.senha) {
        mostrarToast('Senha atual incorreta!', 'error');
        return;
    }

    const novaSenha = prompt('Digite a nova senha:');
    if (!novaSenha) return;

    if (novaSenha.length < 3) {
        mostrarToast('A nova senha deve ter pelo menos 3 caracteres!', 'error');
        return;
    }

    const confirmarSenha = prompt('Confirme a nova senha:');
    if (novaSenha !== confirmarSenha) {
        mostrarToast('As senhas não coincidem!', 'error');
        return;
    }

    // Atualizar senha no array de usuários
    const usuarioIndex = usuarios.findIndex(u => u.id === usuarioLogado.id);
    if (usuarioIndex !== -1) {
        usuarios[usuarioIndex].senha = novaSenha;
        usuarios[usuarioIndex].senhaAlterada = new Date().toISOString();
        usuarioLogado.senha = novaSenha;

        salvarDados();
        localStorage.setItem('usuarioLogado', JSON.stringify(usuarioLogado));

        mostrarToast('Senha alterada com sucesso!');
    } else {
        mostrarToast('Erro ao alterar senha!', 'error');
    }
}

function carregarListaUsuarios() {
    const lista = document.getElementById('listaUsuarios');
    if (!lista) return;

    lista.innerHTML = '';

    // Filtrar usuários (não mostrar admin para não-admins)
    let usuariosParaMostrar = usuarios;
    if (usuarioLogado.tipo !== 'admin') {
        usuariosParaMostrar = usuarios.filter(u => u.tipo !== 'admin');
    }

    usuariosParaMostrar.forEach(usuario => {
        const div = document.createElement('div');
        div.className = 'flex items-center justify-between p-3 bg-gray-50 rounded-lg';

        let iconeHtml = '';
        if (usuario.fotoPerfil) {
            iconeHtml = `<img src="${usuario.fotoPerfil}" alt="Foto" class="w-8 h-8 rounded-full object-cover inline-block mr-2">`;
        } else {
            const icone = usuario.tipo === 'admin' ? '👑' :
                usuario.tipo === 'funcionario' ? '👨‍💼' : '🔧';
            iconeHtml = `<span class="mr-2">${icone}</span>`;
        }

        div.innerHTML = `
                    <div class="flex-1">
                        <div class="font-medium flex items-center">${iconeHtml}${usuario.nome}</div>
                        <div class="text-sm text-gray-500">${usuario.usuario} - ${getTipoUsuarioTexto(usuario.tipo)}</div>
                        ${usuario.dataUltimoCadastro ? `<div class="text-xs text-green-600">Criado em: ${new Date(usuario.dataUltimoCadastro).toLocaleDateString('pt-BR')}</div>` : ''}
                    </div>
                    <div class="flex flex-wrap gap-1">
                        ${usuarioLogado.tipo === 'admin' && usuario.tipo !== 'admin' ? `
                            <select onchange="alterarTipoUsuario(${usuario.id}, this.value)" class="text-xs border border-gray-300 rounded px-2 py-1">
                                <option value="">Alterar tipo</option>
                                <option value="funcionario" ${usuario.tipo === 'funcionario' ? 'selected' : ''}>👨‍💼 Funcionário</option>
                                <option value="mecanico" ${usuario.tipo === 'mecanico' ? 'selected' : ''}>🔧 Mecânico</option>
                            </select>
                        ` : ''}
                        ${usuarioLogado.tipo === 'admin' && usuario.tipo !== 'admin' ? `
                            <button onclick="resetarSenhaUsuario(${usuario.id})" class="bg-yellow-500 hover:bg-yellow-600 text-white px-2 py-1 rounded text-xs" title="Resetar Senha">
                                <i class="fas fa-key"></i>
                            </button>
                        ` : ''}
                        ${usuarioLogado.tipo === 'admin' && usuario.tipo !== 'admin' && usuario.id !== usuarioLogado.id ? `
                            <button onclick="removerUsuario(${usuario.id})" class="bg-red-500 hover:bg-red-600 text-white px-2 py-1 rounded text-xs" title="Remover Usuário">
                                <i class="fas fa-trash"></i>
                            </button>
                        ` : ''}
                    </div>
                `;
        lista.appendChild(div);
    });
}

function carregarListaTecnicos() {
    const lista = document.getElementById('listaTecnicos');
    if (!lista) return;

    lista.innerHTML = '';

    tecnicos.forEach(tecnico => {
        const div = document.createElement('div');
        div.className = 'flex items-center justify-between p-3 bg-gray-50 rounded-lg';

        const usuarioVinculado = tecnico.usuario ?
            usuarios.find(u => u.usuario === tecnico.usuario) : null;

        div.innerHTML = `
                    <div>
                        <div class="font-medium">🔧 ${tecnico.nome}</div>
                        <div class="text-sm text-gray-500">${tecnico.especialidade}</div>
                        ${usuarioVinculado ?
                `<div class="text-xs text-blue-600">Usuário: ${usuarioVinculado.nome}</div>` :
                '<div class="text-xs text-gray-400">Sem usuário vinculado</div>'
            }
                    </div>
                    <button onclick="removerTecnico(${tecnico.id})" class="text-red-500 hover:text-red-700 p-2">
                        <i class="fas fa-trash"></i>
                    </button>
                `;
        lista.appendChild(div);
    });
}

function alterarTipoUsuario(id, novoTipo) {
    if (!novoTipo) return;

    const usuario = usuarios.find(u => u.id === id);
    if (!usuario) return;

    const tipoAnterior = usuario.tipo;
    const nomeNovoTipo = getTipoUsuarioTexto(novoTipo);

    if (confirm(`Alterar "${usuario.nome}" de ${getTipoUsuarioTexto(tipoAnterior)} para ${nomeNovoTipo}?`)) {
        usuario.tipo = novoTipo;
        usuario.dataAlteracao = new Date().toISOString();
        salvarDados();
        carregarListaUsuarios();
        mostrarToast(`${usuario.nome} alterado para ${nomeNovoTipo}!`);
    } else {
        // Recarregar a lista para resetar o select
        carregarListaUsuarios();
    }
}

function removerUsuario(id) {
    const usuario = usuarios.find(u => u.id === id);
    if (!usuario) return;

    // Verificar se não é o próprio usuário logado
    if (usuario.id === usuarioLogado.id) {
        mostrarToast('Você não pode remover sua própria conta!', 'error');
        return;
    }

    // Verificar se não é admin (proteção extra)
    if (usuario.tipo === 'admin') {
        mostrarToast('Não é possível remover administradores!', 'error');
        return;
    }

    if (confirm(`Remover o usuário "${usuario.nome}"?\n\nEsta ação não pode ser desfeita.`)) {
        // Remover usuário
        usuarios = usuarios.filter(u => u.id !== id);

        // Se o usuário era mecânico, remover também da lista de técnicos se estiver vinculado
        if (usuario.tipo === 'mecanico') {
            const tecnicoVinculado = tecnicos.find(t => t.usuario === usuario.usuario);
            if (tecnicoVinculado) {
                if (confirm(`O usuário "${usuario.nome}" estava vinculado ao técnico "${tecnicoVinculado.nome}". Deseja remover também o técnico?`)) {
                    tecnicos = tecnicos.filter(t => t.id !== tecnicoVinculado.id);
                    carregarTecnicos();
                    carregarListaTecnicos();
                } else {
                    // Apenas desvincular
                    tecnicoVinculado.usuario = null;
                }
            }
        }

        salvarDados();

        carregarListaUsuarios();
        mostrarToast('Usuário removido com sucesso!');
    }
}



function resetarSenhaUsuario(id) {
    const usuario = usuarios.find(u => u.id === id);
    if (!usuario) return;

    const novaSenha = prompt(`Resetar senha de "${usuario.nome}"?\n\nDigite a nova senha:`);
    if (novaSenha && novaSenha.length >= 3) {
        usuario.senha = novaSenha;
        usuario.senhaResetada = new Date().toISOString();
        salvarDados();
        mostrarToast(`Senha de ${usuario.nome} resetada!`);
    } else if (novaSenha) {
        mostrarToast('Senha deve ter pelo menos 3 caracteres!', 'error');
    }
}

function verHistoricoUsuario(id) {
    const usuario = usuarios.find(u => u.id === id);
    if (!usuario) return;

    let historico = `HISTÓRICO DO USUÁRIO: ${usuario.nome}\n\n`;
    historico += `Tipo atual: ${getTipoUsuarioTexto(usuario.tipo)}\n`;
    historico += `Login: ${usuario.usuario}\n\n`;

    if (usuario.dataUltimoCadastro) {
        historico += `Criado em: ${new Date(usuario.dataUltimoCadastro).toLocaleString('pt-BR')}\n`;
    }
    if (usuario.dataPromocao) {
        historico += `Promovido em: ${new Date(usuario.dataPromocao).toLocaleString('pt-BR')}\n`;
    }
    if (usuario.dataAlteracao) {
        historico += `Alterado em: ${new Date(usuario.dataAlteracao).toLocaleString('pt-BR')}\n`;
    }
    if (usuario.senhaResetada) {
        historico += `Senha resetada em: ${new Date(usuario.senhaResetada).toLocaleString('pt-BR')}\n`;
    }

    // Contar OS relacionadas
    const osComoSolicitante = ordensServico.filter(os => os.criadoPor === usuario.nome).length;
    const tecnicoVinculado = tecnicos.find(t => t.usuario === usuario.usuario);
    const osComoTecnico = tecnicoVinculado ? ordensServico.filter(os => os.tecnicoId === tecnicoVinculado.id).length : 0;

    historico += `\nESTATÍSTICAS:\n`;
    historico += `OS criadas: ${osComoSolicitante}\n`;
    if (osComoTecnico > 0) {
        historico += `OS executadas: ${osComoTecnico}\n`;
    }

    alert(historico);
}

function removerTecnico(id) {
    const tecnico = tecnicos.find(t => t.id === id);
    if (!tecnico) return;

    if (confirm(`Remover o técnico "${tecnico.nome}"?`)) {
        tecnicos = tecnicos.filter(t => t.id !== id);
        salvarDados();
        carregarTecnicos();
        carregarListaTecnicos();
        mostrarToast('Técnico removido!');
    }
}

// Variáveis para controle dos steps
let currentStep = 1;
const totalSteps = 4;

// Inicializar próximo número da OS
function atualizarProximoNumero() {
    const proximoNum = proximoId.toString().padStart(3, '0');
    const elemento = document.getElementById('proximoNumeroOS');
    if (elemento) {
        elemento.textContent = `#${proximoNum}`;
    }
}

// Funções de navegação entre steps
function proximoStep() {
    if (validarStepAtual()) {
        if (currentStep < totalSteps) {
            currentStep++;
            atualizarStep();
        }
    }
}

function anteriorStep() {
    if (currentStep > 1) {
        currentStep--;
        atualizarStep();
    }
}

function irParaStep(step) {
    if (step >= 1 && step <= totalSteps) {
        currentStep = step;
        atualizarStep();
    }
}

function atualizarStep() {
    // Esconder todos os steps
    document.querySelectorAll('.form-step').forEach(step => {
        step.classList.remove('active');
    });

    // Mostrar step atual
    document.getElementById(`step${currentStep}`).classList.add('active');

    // Atualizar navegação
    document.querySelectorAll('.step-nav').forEach((nav, index) => {
        const stepNum = index + 1;
        const circle = nav.querySelector('.w-8');

        nav.classList.remove('active', 'completed');

        if (stepNum === currentStep) {
            nav.classList.add('active');
        } else if (stepNum < currentStep) {
            nav.classList.add('completed');
            circle.innerHTML = '<i class="fas fa-check text-sm"></i>';
        } else {
            circle.textContent = stepNum;
        }
    });

    // Atualizar progress bar
    const progress = (currentStep / totalSteps) * 100;
    document.getElementById('progressBar').style.width = `${progress}%`;
    document.getElementById('progressText').textContent = `${currentStep} de ${totalSteps}`;

    // Atualizar botões
    const btnAnterior = document.getElementById('btnAnterior');
    const btnProximo = document.getElementById('btnProximo');
    const btnFinalizar = document.getElementById('btnFinalizar');

    btnAnterior.style.display = currentStep === 1 ? 'none' : 'flex';
    btnProximo.style.display = currentStep === totalSteps ? 'none' : 'flex';
    btnFinalizar.style.display = currentStep === totalSteps ? 'flex' : 'none';

    // Atualizar resumo no último step
    if (currentStep === totalSteps) {
        atualizarResumo();
    }
}

function validarStepAtual() {
    const step = document.getElementById(`step${currentStep}`);
    const inputs = step.querySelectorAll('input[required], select[required], textarea[required]');

    let valido = true;
    inputs.forEach(input => {
        if (!input.value.trim()) {
            input.focus();
            input.classList.add('border-red-500');
            setTimeout(() => input.classList.remove('border-red-500'), 3000);
            valido = false;
            return false;
        }
    });

    if (!valido) {
        mostrarToast('Preencha todos os campos obrigatórios!', 'error');
    }

    return valido;
}

function atualizarResumo() {
    const resumo = document.getElementById('resumoOS');
    const solicitante = document.getElementById('solicitante').value;
    const setor = document.getElementById('setor').value;
    const equipamento = document.getElementById('equipamento').value;
    const localizacao = document.getElementById('localizacao').value;
    const tipoServico = document.getElementById('tipoServico').value;
    const tecnicoId = document.getElementById('tecnico').value;
    const prioridade = document.getElementById('prioridade').value;
    const descricao = document.getElementById('descricao').value;

    const tecnico = tecnicos.find(t => t.id == tecnicoId);

    resumo.innerHTML = `
                <div class="resumo-item">
                    <strong>Solicitante:</strong> ${solicitante} (${setor})
                </div>
                <div class="resumo-item">
                    <strong>Equipamento:</strong> ${equipamento} - ${localizacao}
                </div>
                <div class="resumo-item">
                    <strong>Tipo de Serviço:</strong> ${tipoServico}
                </div>
                <div class="resumo-item">
                    <strong>Técnico:</strong> ${tecnico ? tecnico.nome : 'Não selecionado'}
                </div>
                <div class="resumo-item">
                    <strong>Prioridade:</strong> ${getPriorityText(prioridade)}
                </div>
                <div class="resumo-item">
                    <strong>Descrição:</strong> ${descricao.substring(0, 100)}${descricao.length > 100 ? '...' : ''}
                </div>
            `;
}

// Event listeners para navegação por clique
document.addEventListener('DOMContentLoaded', function () {
    // Navegação por clique nos steps
    document.querySelectorAll('.step-nav').forEach((nav, index) => {
        nav.addEventListener('click', () => {
            const targetStep = index + 1;
            if (targetStep <= currentStep || validarStepsAnteriores(targetStep)) {
                irParaStep(targetStep);
            }
        });
    });

    // Atualizar próximo número quando a tab for aberta
    atualizarProximoNumero();
});

function validarStepsAnteriores(targetStep) {
    for (let i = 1; i < targetStep; i++) {
        const step = document.getElementById(`step${i}`);
        const inputs = step.querySelectorAll('input[required], select[required], textarea[required]');

        for (let input of inputs) {
            if (!input.value.trim()) {
                mostrarToast(`Complete o Step ${i} primeiro!`, 'error');
                return false;
            }
        }
    }
    return true;
}

// Formulário de nova OS
document.getElementById('osForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const tecnicoId = parseInt(document.getElementById('tecnico').value);

    const novaOS = {
        id: proximoId++,
        solicitante: document.getElementById('solicitante').value,
        setor: document.getElementById('setor').value,
        equipamento: document.getElementById('equipamento').value,
        localizacao: document.getElementById('localizacao').value,
        tipoServico: document.getElementById('tipoServico').value,
        tecnicoId: tecnicoId,
        prioridade: document.getElementById('prioridade').value,
        dataPrevista: document.getElementById('dataPrevista').value,
        tempoEstimado: document.getElementById('tempoEstimado').value,
        descricao: document.getElementById('descricao').value,
        materiais: document.getElementById('materiais').value,
        observacoes: document.getElementById('observacoes').value,
        contatoSolicitante: document.getElementById('contatoSolicitante').value,
        numeroSerie: document.getElementById('numeroSerie').value,
        status: 'pendente',
        dataAbertura: new Date().toISOString(),
        dataInicio: null,
        dataConclusao: null,
        relatorioServico: null,
        materiaisUtilizados: null,
        observacoesFinais: null,
        criadoPor: usuarioLogado.nome
    };

    ordensServico.push(novaOS);
    salvarDados();

    limparForm();
    atualizarDashboard();
    atualizarGraficos();
    mostrarToast(`OS #${novaOS.id} criada com sucesso!`);
    showTab('dashboard');
});

function limparForm() {
    document.getElementById('osForm').reset();
    document.getElementById('prioridade').value = 'media';

    // Resetar para o primeiro step
    currentStep = 1;
    atualizarStep();
    atualizarProximoNumero();

    // Limpar resumo
    document.getElementById('resumoOS').innerHTML = '';
}

function atualizarDashboard() {
    let osParaContar = ordensServico;

    // Se for mecânico, mostrar apenas suas OS
    if (usuarioLogado.tipo === 'mecanico') {
        const tecnicoLogado = tecnicos.find(t => t.usuario === usuarioLogado.usuario);
        if (tecnicoLogado) {
            osParaContar = ordensServico.filter(os => os.tecnicoId === tecnicoLogado.id);
        }
    }

    const total = osParaContar.length;
    const concluidas = osParaContar.filter(os => os.status === 'concluida').length;
    const andamento = osParaContar.filter(os => os.status === 'andamento').length;
    const pendentes = osParaContar.filter(os => os.status === 'pendente').length;

    document.getElementById('totalOS').textContent = total;
    document.getElementById('concluidasOS').textContent = concluidas;
    document.getElementById('andamentoOS').textContent = andamento;
    document.getElementById('pendentesOS').textContent = pendentes;

    // Atualizar percentuais
    const percentualConcluidas = total > 0 ? Math.round((concluidas / total) * 100) : 0;
    const percentualAndamento = total > 0 ? Math.round((andamento / total) * 100) : 0;
    const percentualPendentes = total > 0 ? Math.round((pendentes / total) * 100) : 0;

    const elemPercentualConcluidas = document.getElementById('percentualConcluidas');
    const elemPercentualAndamento = document.getElementById('percentualAndamento');
    const elemPercentualPendentes = document.getElementById('percentualPendentes');

    if (elemPercentualConcluidas) elemPercentualConcluidas.textContent = `${percentualConcluidas}%`;
    if (elemPercentualAndamento) elemPercentualAndamento.textContent = `${percentualAndamento}%`;
    if (elemPercentualPendentes) elemPercentualPendentes.textContent = `${percentualPendentes}%`;

    // OS Recentes
    const osRecentes = osParaContar
        .sort((a, b) => new Date(b.dataAbertura) - new Date(a.dataAbertura))
        .slice(0, 5);

    const containerRecentes = document.getElementById('osRecentes');
    containerRecentes.innerHTML = '';

    if (osRecentes.length === 0) {
        containerRecentes.innerHTML = '<p class="text-gray-500 text-center py-4">Nenhuma OS encontrada</p>';
    } else {
        osRecentes.forEach(os => {
            const tecnico = tecnicos.find(t => t.id === os.tecnicoId);
            const div = document.createElement('div');
            div.className = 'flex items-center justify-between p-3 bg-gray-50 rounded-lg card-hover cursor-pointer';
            div.onclick = () => verDetalhes(os.id);
            div.innerHTML = `
                        <div class="flex-1">
                            <div class="flex items-center mb-1">
                                <span class="font-medium text-gray-900">#${os.id}</span>
                                <span class="ml-2 px-2 py-1 text-xs rounded-full status-${os.status}">${getStatusText(os.status)}</span>
                                <span class="ml-2 px-2 py-1 text-xs rounded-full priority-${os.prioridade}">${getPriorityIcon(os.prioridade)}</span>
                            </div>
                            <div class="text-sm text-gray-600">${os.solicitante} - ${os.setor}</div>
                            <div class="text-xs text-gray-500">${tecnico ? tecnico.nome : 'Sem técnico'}</div>
                        </div>
                        <i class="fas fa-chevron-right text-gray-400"></i>
                        
                    `;
            containerRecentes.appendChild(div);
        });
    }

    // OS Urgentes
    const osUrgentes = osParaContar.filter(os => os.prioridade === 'urgente' && os.status !== 'concluida');
    const containerUrgentes = document.getElementById('osUrgentes');
    const contadorUrgentes = document.getElementById('contadorUrgentes');

    if (contadorUrgentes) {
        contadorUrgentes.textContent = osUrgentes.length;
    }

    containerUrgentes.innerHTML = '';

    if (osUrgentes.length === 0) {
        containerUrgentes.innerHTML = '<p class="text-gray-500 text-center py-4">Nenhuma OS urgente</p>';
    } else {
        osUrgentes.forEach(os => {
            const tecnico = tecnicos.find(t => t.id === os.tecnicoId);
            const div = document.createElement('div');
            div.className = 'flex items-center justify-between p-3 bg-red-50 border border-red-200 rounded-lg card-hover cursor-pointer';
            div.onclick = () => verDetalhes(os.id);
            div.innerHTML = `
                        <div class="flex-1">
                            <div class="font-medium text-red-800">#${os.id} - ${os.solicitante}</div>
                            <div class="text-sm text-red-600">${os.setor} | ${tecnico ? tecnico.nome : 'Sem técnico'}</div>
                        </div>
                        <i class="fas fa-chevron-right text-red-400"></i>
                    `;
            containerUrgentes.appendChild(div);
        });
    }

    // Atualizar gráficos se for admin
    if (usuarioLogado.tipo === 'admin') {
        setTimeout(() => atualizarGraficos(), 100);
    }
}

function carregarListaOS() {
    const container = document.getElementById('listaOS');
    let osFiltradas = [...ordensServico];

    // Se for mecânico, mostrar apenas suas OS
    if (usuarioLogado.tipo === 'mecanico') {
        const tecnicoLogado = tecnicos.find(t => t.usuario === usuarioLogado.usuario);
        if (tecnicoLogado) {
            osFiltradas = osFiltradas.filter(os => os.tecnicoId === tecnicoLogado.id);
        }
    }

    // Aplicar filtros
    const filtroStatus = document.getElementById('filtroStatus').value;
    const filtroPrioridade = document.getElementById('filtroPrioridade').value;
    const filtroBusca = document.getElementById('filtroBusca').value.toLowerCase();

    if (filtroStatus) {
        osFiltradas = osFiltradas.filter(os => os.status === filtroStatus);
    }

    if (filtroPrioridade) {
        osFiltradas = osFiltradas.filter(os => os.prioridade === filtroPrioridade);
    }

    if (filtroBusca) {
        osFiltradas = osFiltradas.filter(os =>
            os.solicitante.toLowerCase().includes(filtroBusca) ||
            os.setor.toLowerCase().includes(filtroBusca) ||
            os.equipamento.toLowerCase().includes(filtroBusca) ||
            os.id.toString().includes(filtroBusca)
        );
    }

    // Ordenar por data (mais recentes primeiro)
    osFiltradas.sort((a, b) => new Date(b.dataAbertura) - new Date(a.dataAbertura));

    container.innerHTML = '';

    if (osFiltradas.length === 0) {
        container.innerHTML = '<p class="text-gray-500 text-center py-8">Nenhuma OS encontrada</p>';
        return;
    }

    osFiltradas.forEach(os => {
        const tecnico = tecnicos.find(t => t.id === os.tecnicoId);
        const div = document.createElement('div');
        div.className = 'bg-gray-50 rounded-lg p-4 card-hover';

        const acoes = getAcoesOS(os);
        div.innerHTML = `
    <div class="relative bg-gradient-to-br from-white to-gray-50 rounded-xl shadow-lg hover:shadow-xl transition-all duration-300 border border-gray-100 overflow-hidden">
        <!-- Header com gradiente personalizado -->
        <div class="px-6 py-4 border-b border-gray-100" style="background: linear-gradient(135deg, #0a1f44, #1e3a8a, #2563eb);">
            <div class="flex items-start justify-between">
                <div class="flex items-center space-x-3">
                    <!-- ID com gradiente personalizado mais escuro -->
                    <div class="text-white px-3 py-1 rounded-lg font-bold text-lg shadow-md bg-black bg-opacity-20 backdrop-blur-sm border border-white border-opacity-20">
                        #${os.id}
                    </div>
                    
                    <!-- Status com animação -->
                    <div class="relative">
                        <span class="px-3 py-1.5 text-xs font-semibold rounded-full status-${os.status} shadow-sm transform hover:scale-105 transition-transform duration-200 bg-white bg-opacity-90">
                            ${getStatusText(os.status)}
                        </span>
                        <div class="absolute -top-1 -right-1 w-3 h-3 bg-yellow-400 rounded-full animate-pulse status-indicator-${os.status}"></div>
                    </div>
                    
                    <!-- Prioridade com ícone melhorado -->
                    <div class="flex items-center space-x-1 px-3 py-1.5 text-xs font-semibold rounded-full priority-${os.prioridade} shadow-sm bg-white bg-opacity-90">
                        <span class="text-sm">${getPriorityIcon(os.prioridade)}</span>
                    </div>
                </div>
                
                <!-- Botão de detalhes melhorado -->
                <button onclick="verDetalhes(${os.id})" class="group relative bg-white bg-opacity-20 hover:bg-opacity-30 text-white hover:text-blue-100 p-3 rounded-lg shadow-md hover:shadow-lg transition-all duration-200 border border-white border-opacity-30 backdrop-blur-sm">
                    <i class="fas fa-eye text-lg group-hover:scale-110 transition-transform duration-200"></i>
                    <div class="absolute -top-2 -right-2 w-2 h-2 bg-yellow-400 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-200"></div>
                </button>
            </div>
        </div>

        <!-- Corpo principal com layout em grid -->
        <div class="p-6">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
                <!-- Coluna esquerda -->
                <div class="space-y-3">
                    <div class="flex items-center space-x-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors duration-200">
                        <div class="w-8 h-8 rounded-full flex items-center justify-center text-white" style="background: linear-gradient(135deg, #0a1f44, #1e3a8a, #2563eb);">
                            <i class="fas fa-user text-sm"></i>
                        </div>
                        <div>
                            <span class="text-xs text-gray-500 uppercase tracking-wide font-medium">Solicitante</span>
                            <div class="font-semibold text-gray-800">${os.solicitante}</div>
                        </div>
                    </div>
                    
                    <div class="flex items-center space-x-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors duration-200">
                        <div class="w-8 h-8 bg-gradient-to-r from-purple-400 to-purple-500 rounded-full flex items-center justify-center">
                            <i class="fas fa-building text-white text-sm"></i>
                        </div>
                        <div>
                            <span class="text-xs text-gray-500 uppercase tracking-wide font-medium">Setor</span>
                            <div class="font-semibold text-gray-800">${os.setor}</div>
                        </div>
                    </div>
                    
                    <div class="flex items-center space-x-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors duration-200">
                        <div class="w-8 h-8 bg-gradient-to-r from-orange-400 to-orange-500 rounded-full flex items-center justify-center">
                            <i class="fas fa-cogs text-white text-sm"></i>
                        </div>
                        <div>
                            <span class="text-xs text-gray-500 uppercase tracking-wide font-medium">Equipamento</span>
                            <div class="font-semibold text-gray-800">${os.equipamento}</div>
                        </div>
                    </div>
                </div>

                <!-- Coluna direita -->
                <div class="space-y-3">
                    <div class="flex items-center space-x-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors duration-200">
                        <div class="w-8 h-8 rounded-full flex items-center justify-center text-white" style="background: linear-gradient(135deg, #0a1f44, #1e3a8a, #2563eb);">
                            <i class="fas fa-wrench text-sm"></i>
                        </div>
                        <div>
                            <span class="text-xs text-gray-500 uppercase tracking-wide font-medium">Técnico</span>
                            <div class="font-semibold text-gray-800">${tecnico ? tecnico.nome : 'Não atribuído'}</div>
                            ${!tecnico ? '<div class="text-xs text-amber-600 font-medium">⚠️ Aguardando atribuição</div>' : ''}
                        </div>
                    </div>
                    
                    <div class="flex items-center space-x-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors duration-200">
                        <div class="w-8 h-8 bg-gradient-to-r from-indigo-400 to-indigo-500 rounded-full flex items-center justify-center">
                            <i class="fas fa-calendar text-white text-sm"></i>
                        </div>
                        <div>
                            <span class="text-xs text-gray-500 uppercase tracking-wide font-medium">Data de Abertura</span>
                            <div class="font-semibold text-gray-800">${new Date(os.dataAbertura).toLocaleDateString('pt-BR')}</div>
                        </div>
                    </div>
                    
                    ${os.criadoPor ? `
                    <div class="flex items-center space-x-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors duration-200">
                        <div class="w-8 h-8 bg-gradient-to-r from-teal-400 to-teal-500 rounded-full flex items-center justify-center">
                            <i class="fas fa-user-plus text-white text-sm"></i>
                        </div>
                        <div>
                            <span class="text-xs text-gray-500 uppercase tracking-wide font-medium">Criado por</span>
                            <div class="font-semibold text-gray-800">${os.criadoPor}</div>
                        </div>
                    </div>
                    ` : ''}
                </div>
            </div>

            <!-- Linha divisória elegante -->
            <div class="relative mb-6">
                <div class="absolute inset-0 flex items-center">
                    <div class="w-full border-t border-gray-200"></div>
                </div>
            </div>
            ${acoes}

        </div>

        <!-- Indicador de hover com gradiente personalizado -->
        <div class="absolute top-0 left-0 w-full h-1 transform scale-x-0 hover:scale-x-100 transition-transform duration-300 origin-left" style="background: linear-gradient(135deg, #0a1f44, #1e3a8a, #2563eb);"></div>
        
        <!-- Sombra interna sutil -->
        <div class="absolute inset-0 rounded-xl ring-1 ring-inset ring-gray-900/5 pointer-events-none"></div>
        
    </div>

    <style>
        /* Estilos para status */
        .status-aberto { @apply text-yellow-800 border border-yellow-200; }
        .status-andamento { @apply text-blue-800 border border-blue-200; }
        .status-concluido { @apply text-green-800 border border-green-200; }
        .status-cancelado { @apply text-red-800 border border-red-200; }
        
        /* Indicadores de status animados */
        .status-indicator-aberto { @apply bg-yellow-400; }
        .status-indicator-andamento { @apply bg-blue-400; }
        .status-indicator-concluido { @apply bg-green-400; }
        .status-indicator-cancelado { @apply bg-red-400; }
        
        /* Estilos para prioridade */
        .priority-baixa { @apply text-green-700 border border-green-200; }
        .priority-media { @apply text-yellow-700 border border-yellow-200; }
        .priority-alta { @apply text-orange-700 border border-orange-200; }
        .priority-urgente { @apply text-red-700 border border-red-200; }
        
        /* Animações personalizadas */
        @keyframes pulse-soft {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.7; }
        }
        
        .animate-pulse-soft {
            animation: pulse-soft 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }
        
        /* Efeitos de hover melhorados */
        .hover-lift:hover {
            transform: translateY(-2px);
        }
        
        /* Sombras personalizadas */
        .shadow-custom {
            box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
        }
        
        .shadow-custom-hover:hover {
            box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
        }
    </style>
`;


        container.appendChild(div);
    });
    function getAcoesOS(os) {
        return `
            <div class="max-w-4xl mx-auto">
        <div class="relative mb-6  rounded-2xl  p-8">
            <!-- Decorative line -->
            <div class="absolute inset-x-8 top-0 flex items-center">
                <div class="w-full border-t-2 border-gradient-to-r from-blue-200 via-purple-200 to-pink-200"></div>
            </div>
            
            <!-- Button container with perfect mobile responsiveness -->
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-6">
                <!-- Concluir button -->
                <button onclick="Concluida(1)" 
                    class="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 
                           text-white px-4 py-3 rounded-xl transition-all duration-300 transform hover:scale-105 
                           shadow-lg hover:shadow-xl active:scale-95 flex items-center justify-center gap-2 font-medium
                           w-full text-sm sm:text-base">
                    <i class="fas fa-check text-sm sm:text-lg"></i>
                    <span class="whitespace-nowrap"> Concluído</span>
                </button>

                <!-- Editar button -->
                <button onclick="editarOSModal(1)"
                    class="bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 
                           text-white px-4 py-3 rounded-xl transition-all duration-300 transform hover:scale-105 
                           shadow-lg hover:shadow-xl active:scale-95 flex items-center justify-center gap-2 font-medium
                           w-full text-sm sm:text-base">
                    <i class="fas fa-edit text-sm sm:text-lg"></i>
                    <span class="whitespace-nowrap">Editar OS</span>
                </button>

                <!-- Atribuir Técnico button -->
                <button onclick="atribuirTecnico(1)"
                    class="bg-gradient-to-r from-yellow-500 to-yellow-600 hover:from-yellow-600 hover:to-yellow-700 
                           text-white px-4 py-3 rounded-xl transition-all duration-300 transform hover:scale-105 
                           shadow-lg hover:shadow-xl active:scale-95 flex items-center justify-center gap-2 font-medium
                           w-full text-sm sm:text-base">
                    <i class="fas fa-user-plus text-sm sm:text-lg"></i>
                    <span class="whitespace-nowrap">Atribuir Técnico</span>
                </button>

                <!-- Excluir button -->
                <button onclick="excluirOS(1)"
                    class="bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 
                           text-white px-4 py-3 rounded-xl transition-all duration-300 transform hover:scale-105 
                           shadow-lg hover:shadow-xl active:scale-95 flex items-center justify-center gap-2 font-medium
                           w-full text-sm sm:text-base">
                    <i class="fas fa-trash text-sm sm:text-lg"></i>
                    <span class="whitespace-nowrap">Excluir OS</span>
                </button>
            </div>
        </div>
    </div>

    `;
    }

}

function carregarMinhasOS() {
    const container = document.getElementById('minhasOS');
    const tecnicoLogado = tecnicos.find(t => t.usuario === usuarioLogado.usuario);

    if (!tecnicoLogado) {
        container.innerHTML = '<p class="text-gray-500 text-center py-8">Técnico não encontrado</p>';
        return;
    }

    const minhasOS = ordensServico.filter(os => os.tecnicoId === tecnicoLogado.id);

    if (minhasOS.length === 0) {
        container.innerHTML = '<p class="text-gray-500 text-center py-8">Nenhuma OS atribuída</p>';
        return;
    }

    // Ordenar por prioridade e status
    minhasOS.sort((a, b) => {
        const prioridadeOrder = { 'urgente': 4, 'alta': 3, 'media': 2, 'baixa': 1 };
        const statusOrder = { 'pendente': 3, 'andamento': 2, 'concluida': 1, 'cancelada': 0 };

        if (a.prioridade !== b.prioridade) {
            return prioridadeOrder[b.prioridade] - prioridadeOrder[a.prioridade];
        }
        return statusOrder[b.status] - statusOrder[a.status];
    });

    container.innerHTML = '';

    minhasOS.forEach(os => {
        const div = document.createElement('div');
        div.className = 'bg-gray-50 rounded-lg p-4 card-hover';

        const acoes = getAcoesOS(os);

        div.innerHTML = `
                    <div class="flex items-start justify-between mb-3">
                        <div class="flex items-center space-x-2">
                            <span class="font-bold text-lg">#${os.id}</span>
                            <span class="px-2 py-1 text-xs rounded-full status-${os.status}">${getStatusText(os.status)}</span>
                            <span class="px-2 py-1 text-xs rounded-full priority-${os.prioridade}">${getPriorityIcon(os.prioridade)}</span>
                        </div>
                        <button onclick="verDetalhes(${os.id})" class="text-blue-600 hover:text-blue-800 p-2">
                            <i class="fas fa-eye"></i>
                        </button>
                    </div>
                    <div class="space-y-2 text-sm mb-4">
                        <div><span class="font-medium">Solicitante:</span> ${os.solicitante}</div>
                        <div><span class="font-medium">Setor:</span> ${os.setor}</div>
                        <div><span class="font-medium">Equipamento:</span> ${os.equipamento}</div>
                        <div><span class="font-medium">Data:</span> ${new Date(os.dataAbertura).toLocaleDateString('pt-BR')}</div>
                    </div>
                    <div class="bg-blue-50 p-3 rounded-lg mb-4">
                        <p class="text-sm"><strong>Descrição:</strong> ${os.descricao}</p>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        ${acoes}
                    </div>
                `;
        container.appendChild(div);
    });
}

function getAcoesOS(os) {
    let acoes = '';
    const podeEditar = usuarioLogado.tipo === 'admin' ||
        (usuarioLogado.tipo === 'mecanico' && tecnicos.find(t => t.usuario === usuarioLogado.usuario && t.id === os.tecnicoId));

    if (podeEditar) {
        if (os.status === 'pendente') {
            acoes += `<button onclick="iniciarOS(${os.id})" class="bg-green-500 hover:bg-green-600 text-white px-3 py-2 rounded-lg text-xs">
                        <i class="fas fa-play mr-1"></i>Iniciar
                    </button>`;
        }

        if (os.status === 'andamento') {
            acoes += `<button onclick="concluirOS(${os.id})" class="bg-blue-500 hover:bg-blue-600 text-white px-3 py-2 rounded-lg text-xs">
                        <i class="fas fa-check mr-1"></i>Concluir
                    </button>`;
        }

        if (os.status !== 'cancelada' && os.status !== 'concluida') {
            acoes += `<button onclick="cancelarOS(${os.id})" class="bg-red-500 hover:bg-red-600 text-white px-3 py-2 rounded-lg text-xs">
                        <i class="fas fa-ban mr-1"></i>Cancelar
                    </button>`;
        }
    }

    return acoes;
}

function iniciarOS(id) {
    const os = ordensServico.find(o => o.id === id);
    if (os) {
        os.status = 'andamento';
        os.dataInicio = new Date().toISOString();
        salvarDados();
        carregarListaOS();
        carregarMinhasOS();
        carregarTodasOSMecanicos();
        atualizarDashboard();
        mostrarToast('OS iniciada!');
    }
}

// Função para carregar todas as OS dos mecânicos (Admin)
function carregarTodasOSMecanicos() {
    if (usuarioLogado.tipo !== 'admin') return;

    // Carregar filtro de mecânicos
    const filtroMecanico = document.getElementById('filtroMecanicoAdmin');
    if (filtroMecanico) {
        filtroMecanico.innerHTML = '<option value="">Todos os Mecânicos</option>';
        tecnicos.forEach(tecnico => {
            const option = document.createElement('option');
            option.value = tecnico.id;
            option.textContent = tecnico.nome;
            filtroMecanico.appendChild(option);
        });
    }

    // Aplicar filtros
    let osFiltradas = ordensServico.filter(os => os.tecnicoId); // Apenas OS com técnico atribuído

    const filtroMecanicoId = document.getElementById('filtroMecanicoAdmin')?.value;
    const filtroStatus = document.getElementById('filtroStatusAdmin')?.value;
    const filtroBusca = document.getElementById('filtroBuscaAdmin')?.value?.toLowerCase();

    if (filtroMecanicoId) {
        osFiltradas = osFiltradas.filter(os => os.tecnicoId === parseInt(filtroMecanicoId));
    }

    if (filtroStatus) {
        osFiltradas = osFiltradas.filter(os => os.status === filtroStatus);
    }

    if (filtroBusca) {
        osFiltradas = osFiltradas.filter(os =>
            os.solicitante.toLowerCase().includes(filtroBusca) ||
            os.equipamento.toLowerCase().includes(filtroBusca) ||
            os.setor.toLowerCase().includes(filtroBusca) ||
            os.id.toString().includes(filtroBusca)
        );
    }

    // Ordenar por prioridade e data
    osFiltradas.sort((a, b) => {
        const prioridadeOrder = { 'urgente': 4, 'alta': 3, 'media': 2, 'baixa': 1 };
        if (a.prioridade !== b.prioridade) {
            return prioridadeOrder[b.prioridade] - prioridadeOrder[a.prioridade];
        }
        return new Date(b.dataAbertura) - new Date(a.dataAbertura);
    });

    // Atualizar estatísticas por mecânico
    atualizarEstatisticasMecanicos();

    // Renderizar lista
    const container = document.getElementById('todasOSMecanicos');
    if (!container) return;

    container.innerHTML = '';

    if (osFiltradas.length === 0) {
        container.innerHTML = '<p class="text-gray-500 text-center py-8">Nenhuma OS encontrada</p>';
        return;
    }

    osFiltradas.forEach(os => {
        const tecnico = tecnicos.find(t => t.id === os.tecnicoId);
        const div = document.createElement('div');
        div.className = 'bg-gray-50 rounded-lg p-4 card-hover border-l-4';

        // Cor da borda baseada no status
        const corBorda = {
            'pendente': 'border-red-500',
            'andamento': 'border-yellow-500',
            'concluida': 'border-green-500',
            'cancelada': 'border-gray-500'
        };
        div.classList.add(corBorda[os.status] || 'border-gray-300');

        div.innerHTML = `
                    <div class="flex items-start justify-between mb-3">
                        <div class="flex items-center space-x-2">
                            <span class="font-bold text-lg">#${os.id}</span>
                            <span class="px-2 py-1 text-xs rounded-full status-${os.status}">${getStatusText(os.status)}</span>
                            <span class="px-2 py-1 text-xs rounded-full priority-${os.prioridade}">${getPriorityIcon(os.prioridade)}</span>
                        </div>
                        <button onclick="verDetalhesCompletos(${os.id})" class="text-blue-600 hover:text-blue-800 p-2">
                            <i class="fas fa-eye"></i>
                        </button>
                    </div>
                    
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        <div class="space-y-2 text-sm">
                            <div><span class="font-medium">Solicitante:</span> ${os.solicitante}</div>
                            <div><span class="font-medium">Setor:</span> ${os.setor}</div>
                            <div><span class="font-medium">Equipamento:</span> ${os.equipamento}</div>
                            <div><span class="font-medium">Técnico:</span> ${tecnico ? tecnico.nome : 'Não atribuído'}</div>
                        </div>
                        <div class="space-y-2 text-sm">
                            <div><span class="font-medium">Abertura:</span> ${new Date(os.dataAbertura).toLocaleDateString('pt-BR')}</div>
                            ${os.dataInicio ? `<div><span class="font-medium">Início:</span> ${new Date(os.dataInicio).toLocaleDateString('pt-BR')}</div>` : ''}
                            ${os.dataConclusao ? `<div><span class="font-medium">Conclusão:</span> ${new Date(os.dataConclusao).toLocaleDateString('pt-BR')}</div>` : ''}
                            <div><span class="font-medium">Criado por:</span> ${os.criadoPor}</div>
                        </div>
                    </div>

                    ${os.relatorioServico ? `
                        <div class="bg-green-50 p-3 rounded-lg mb-3">
                            <h5 class="font-semibold text-green-800 mb-2">Relatório do Serviço:</h5>
                            <p class="text-sm text-green-700">${os.relatorioServico}</p>
                            ${os.materiaisUtilizados ? `
                                <div class="mt-2">
                                    <span class="font-medium">Materiais:</span> ${os.materiaisUtilizados}
                                </div>
                            ` : ''}
                            ${os.observacoesFinais ? `
                                <div class="mt-2">
                                    <span class="font-medium">Observações:</span> ${os.observacoesFinais}
                                </div>
                            ` : ''}
                        </div>
                    ` : ''}

                    <div class="bg-blue-50 p-3 rounded-lg mb-4">
                        <p class="text-sm"><strong>Descrição:</strong> ${os.descricao}</p>
                    </div>
                `;
        container.appendChild(div);
    });
}

function atualizarEstatisticasMecanicos() {
    const container = document.getElementById('estatisticasMecanicos');
    if (!container) return;

    container.innerHTML = '';

    tecnicos.forEach(tecnico => {
        const osDoTecnico = ordensServico.filter(os => os.tecnicoId === tecnico.id);
        const osConcluidas = osDoTecnico.filter(os => os.status === 'concluida').length;
        const osAndamento = osDoTecnico.filter(os => os.status === 'andamento').length;
        const osPendentes = osDoTecnico.filter(os => os.status === 'pendente').length;

        const div = document.createElement('div');
        div.className = 'bg-white p-4 rounded-lg border';
        div.innerHTML = `
                    <div class="text-center">
                        <h4 class="font-semibold text-gray-800 mb-2">🔧 ${tecnico.nome}</h4>
                        <div class="text-xs text-gray-600 mb-3">${tecnico.especialidade}</div>
                        <div class="grid grid-cols-2 gap-2 text-xs">
                            <div class="bg-blue-100 p-2 rounded">
                                <div class="font-bold text-blue-800">${osDoTecnico.length}</div>
                                <div class="text-blue-600">Total</div>
                            </div>
                            <div class="bg-green-100 p-2 rounded">
                                <div class="font-bold text-green-800">${osConcluidas}</div>
                                <div class="text-green-600">Concluídas</div>
                            </div>
                            <div class="bg-yellow-100 p-2 rounded">
                                <div class="font-bold text-yellow-800">${osAndamento}</div>
                                <div class="text-yellow-600">Andamento</div>
                            </div>
                            <div class="bg-red-100 p-2 rounded">
                                <div class="font-bold text-red-800">${osPendentes}</div>
                                <div class="text-red-600">Pendentes</div>
                            </div>
                        </div>
                    </div>
                `;
        container.appendChild(div);
    });
}

function verDetalhesCompletos(id) {
    const os = ordensServico.find(o => o.id === id);
    const tecnico = tecnicos.find(t => t.id === os.tecnicoId);

    if (os) {
        const detalhes = document.getElementById('detalhesOS');
        detalhes.innerHTML = `
                    <div class="space-y-4">
                        <div class="text-center">
                            <h4 class="text-xl font-bold text-gray-800">OS #${os.id}</h4>
                            <div class="flex justify-center space-x-2 mt-2">
                                <span class="px-3 py-1 text-sm rounded-full status-${os.status}">${getStatusText(os.status)}</span>
                                <span class="px-3 py-1 text-sm rounded-full priority-${os.prioridade}">${getPriorityText(os.prioridade)}</span>
                            </div>
                        </div>
                        
                        <div class="bg-gray-50 p-4 rounded-lg">
                            <h5 class="font-bold mb-2">Informações Gerais</h5>
                            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                                <div>
                                    <div><strong>Solicitante:</strong> ${os.solicitante}</div>
                                    <div><strong>Setor:</strong> ${os.setor}</div>
                                    <div><strong>Equipamento:</strong> ${os.equipamento}</div>
                                    <div><strong>Localização:</strong> ${os.localizacao}</div>
                                </div>
                                <div>
                                    <div><strong>Técnico:</strong> ${tecnico ? tecnico.nome : 'Não atribuído'}</div>
                                    <div><strong>Tipo de Serviço:</strong> ${os.tipoServico}</div>
                                    <div><strong>Criado por:</strong> ${os.criadoPor}</div>
                                    ${os.tempoEstimado ? `<div><strong>Tempo Estimado:</strong> ${os.tempoEstimado}h</div>` : ''}
                                </div>
                            </div>
                        </div>
                        
                        <div class="bg-blue-50 p-4 rounded-lg">
                            <h5 class="font-bold mb-2">Descrição do Problema</h5>
                            <p class="text-sm">${os.descricao}</p>
                            ${os.materiais ? `
                                <div class="mt-3">
                                    <strong>Materiais Necessários:</strong>
                                    <p class="text-sm mt-1">${os.materiais}</p>
                                </div>
                            ` : ''}
                            ${os.observacoes ? `
                                <div class="mt-3">
                                    <strong>Observações:</strong>
                                    <p class="text-sm mt-1">${os.observacoes}</p>
                                </div>
                            ` : ''}
                        </div>

                        ${os.relatorioServico ? `
                            <div class="bg-green-50 p-4 rounded-lg">
                                <h5 class="font-bold mb-2 text-green-800">Relatório do Serviço Executado</h5>
                                <p class="text-sm mb-3">${os.relatorioServico}</p>
                                ${os.materiaisUtilizados ? `
                                    <div class="mb-3">
                                        <strong>Materiais Utilizados:</strong>
                                        <p class="text-sm mt-1">${os.materiaisUtilizados}</p>
                                    </div>
                                ` : ''}
                                ${os.observacoesFinais ? `
                                    <div>
                                        <strong>Observações Finais:</strong>
                                        <p class="text-sm mt-1">${os.observacoesFinais}</p>
                                    </div>
                                ` : ''}
                            </div>
                        ` : ''}
                        
                        <div class="bg-green-50 p-4 rounded-lg">
                            <h5 class="font-bold mb-2">Cronologia</h5>
                            <div class="space-y-1 text-sm">
                                <div><strong>Abertura:</strong> ${new Date(os.dataAbertura).toLocaleString('pt-BR')}</div>
                                <div><strong>Início:</strong> ${os.dataInicio ? new Date(os.dataInicio).toLocaleString('pt-BR') : 'Não iniciado'}</div>
                                <div><strong>Conclusão:</strong> ${os.dataConclusao ? new Date(os.dataConclusao).toLocaleString('pt-BR') : 'Não concluído'}</div>
                                ${os.dataInicio && os.dataConclusao ? `
                                    <div><strong>Tempo Total:</strong> ${calcularTempoExecucao(os.dataInicio, os.dataConclusao)}</div>
                                ` : ''}
                            </div>
                        </div>
                    </div>
                `;
        document.getElementById('modalOS').classList.remove('hidden');
    }
}

function calcularTempoExecucao(dataInicio, dataConclusao) {
    const inicio = new Date(dataInicio);
    const conclusao = new Date(dataConclusao);
    const diffMs = conclusao - inicio;
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffMinutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

    if (diffHours > 0) {
        return `${diffHours}h ${diffMinutes}min`;
    } else {
        return `${diffMinutes}min`;
    }
}

function concluirOS(id) {
    const os = ordensServico.find(o => o.id === id);
    if (os) {
        // Preencher informações da OS no modal
        document.getElementById('osIdConclusao').value = id;
        document.getElementById('infoOSConclusao').innerHTML = `
                    <div><strong>OS #${os.id}</strong></div>
                    <div>Solicitante: ${os.solicitante}</div>
                    <div>Equipamento: ${os.equipamento}</div>
                    <div>Setor: ${os.setor}</div>
                `;

        // Limpar campos do formulário
        document.getElementById('relatorioServico').value = '';
        document.getElementById('materiaisUtilizados').value = '';
        document.getElementById('observacoesFinais').value = '';

        // Mostrar modal
        document.getElementById('modalConclusao').classList.remove('hidden');
    }
}

function fecharModalConclusao() {
    document.getElementById('modalConclusao').classList.add('hidden');
}

// Formulário de conclusão
document.getElementById('conclusaoForm').addEventListener('submit', function (e) {
    e.preventDefault();

    const osId = parseInt(document.getElementById('osIdConclusao').value);
    const relatorioServico = document.getElementById('relatorioServico').value;
    const materiaisUtilizados = document.getElementById('materiaisUtilizados').value;
    const observacoesFinais = document.getElementById('observacoesFinais').value;

    const os = ordensServico.find(o => o.id === osId);
    if (os) {
        os.status = 'concluida';
        os.dataConclusao = new Date().toISOString();
        os.relatorioServico = relatorioServico;
        os.materiaisUtilizados = materiaisUtilizados;
        os.observacoesFinais = observacoesFinais;

        salvarDados();

        fecharModalConclusao();
        carregarListaOS();
        carregarMinhasOS();
        carregarTodasOSMecanicos();
        atualizarDashboard();
        mostrarToast('OS concluída com sucesso!');
    }
});

function cancelarOS(id) {
    if (confirm('Cancelar esta OS?')) {
        const os = ordensServico.find(o => o.id === id);
        if (os) {
            os.status = 'cancelada';
            localStorage.setItem('ordensServico', JSON.stringify(ordensServico));
            carregarListaOS();
            carregarMinhasOS();
            atualizarDashboard();
            mostrarToast('OS cancelada!');
        }
    }
}

function verDetalhes(id) {
    const os = ordensServico.find(o => o.id === id);
    const tecnico = tecnicos.find(t => t.id === os.tecnicoId);

    if (os) {
        const detalhes = document.getElementById('detalhesOS');
        detalhes.innerHTML = `
    <div class="space-y-6 max-h-[80vh] overflow-y-auto">
        <!-- Header Elegante -->
        <div class="text-center relative overflow-hidden rounded-2xl p-6" style="background: linear-gradient(135deg, #0a1f44, #1e3a8a, #2563eb);">
            <div class="absolute inset-0 bg-black bg-opacity-10"></div>
            <div class="relative text-white">
                <h4 class="text-3xl font-bold mb-3">OS #${os.id}</h4>
                <div class="flex justify-center space-x-3">
                    <span class="px-4 py-2 text-sm font-semibold rounded-full bg-white bg-opacity-20 backdrop-blur-sm border border-white border-opacity-30 status-${os.status}">
                        ${getStatusText(os.status)}
                    </span>
                    <span class="px-4 py-2 text-sm font-semibold rounded-full bg-white bg-opacity-20 backdrop-blur-sm border border-white border-opacity-30 priority-${os.prioridade}">
                        ${getPriorityText(os.prioridade)}
                    </span>
                </div>
            </div>
        </div>
        
        <!-- Grid de Informações -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <!-- Informações Principais -->
            <div class="bg-gradient-to-br from-gray-50 to-white p-5 rounded-2xl shadow-lg border border-gray-100">
                <div class="flex items-center mb-4">
                    <div class="w-8 h-8 rounded-full flex items-center justify-center text-white mr-3" style="background: linear-gradient(135deg, #0a1f44, #1e3a8a, #2563eb);">
                        <i class="fas fa-info-circle text-sm"></i>
                    </div>
                    <h5 class="font-bold text-lg text-gray-800">Informações</h5>
                </div>
                <div class="space-y-3">
                    <div class="flex items-center p-2 bg-white rounded-lg shadow-sm">
                        <div class="w-6 h-6 bg-green-500 rounded-full flex items-center justify-center mr-3">
                            <i class="fas fa-user text-white text-xs"></i>
                        </div>
                        <div class="flex-1">
                            <span class="text-xs text-gray-500 block">Solicitante</span>
                            <span class="font-semibold text-gray-800">${os.solicitante}</span>
                        </div>
                    </div>
                    
                    <div class="flex items-center p-2 bg-white rounded-lg shadow-sm">
                        <div class="w-6 h-6 bg-purple-500 rounded-full flex items-center justify-center mr-3">
                            <i class="fas fa-building text-white text-xs"></i>
                        </div>
                        <div class="flex-1">
                            <span class="text-xs text-gray-500 block">Setor</span>
                            <span class="font-semibold text-gray-800">${os.setor}</span>
                        </div>
                    </div>
                    
                    <div class="flex items-center p-2 bg-white rounded-lg shadow-sm">
                        <div class="w-6 h-6 bg-orange-500 rounded-full flex items-center justify-center mr-3">
                            <i class="fas fa-cogs text-white text-xs"></i>
                        </div>
                        <div class="flex-1">
                            <span class="text-xs text-gray-500 block">Equipamento</span>
                            <span class="font-semibold text-gray-800">${os.equipamento}</span>
                        </div>
                    </div>
                    
                    <div class="flex items-center p-2 bg-white rounded-lg shadow-sm">
                        <div class="w-6 h-6 rounded-full flex items-center justify-center text-white mr-3" style="background: linear-gradient(135deg, #0a1f44, #1e3a8a, #2563eb);">
                            <i class="fas fa-wrench text-xs"></i>
                        </div>
                        <div class="flex-1">
                            <span class="text-xs text-gray-500 block">Técnico</span>
                            <span class="font-semibold text-gray-800">${tecnico ? tecnico.nome : 'Não atribuído'}</span>
                            ${!tecnico ? '<div class="text-xs text-amber-600 font-medium">⚠️ Aguardando atribuição</div>' : ''}
                        </div>
                    </div>
                    
                    ${os.criadoPor ? `
                    <div class="flex items-center p-2 bg-white rounded-lg shadow-sm">
                        <div class="w-6 h-6 bg-teal-500 rounded-full flex items-center justify-center mr-3">
                            <i class="fas fa-user-plus text-white text-xs"></i>
                        </div>
                        <div class="flex-1">
                            <span class="text-xs text-gray-500 block">Criado por</span>
                            <span class="font-semibold text-gray-800">${os.criadoPor}</span>
                        </div>
                    </div>
                    ` : ''}
                </div>
            </div>
            
            <!-- Timeline de Datas -->
            <div class="bg-gradient-to-br from-green-50 to-emerald-50 p-5 rounded-2xl shadow-lg border border-green-100">
                <div class="flex items-center mb-4">
                    <div class="w-8 h-8 bg-gradient-to-r from-green-500 to-emerald-500 rounded-full flex items-center justify-center text-white mr-3">
                        <i class="fas fa-clock text-sm"></i>
                    </div>
                    <h5 class="font-bold text-lg text-gray-800">Timeline</h5>
                </div>
                <div class="space-y-4">
                    <div class="flex items-center">
                        <div class="w-3 h-3 bg-blue-500 rounded-full mr-3 flex-shrink-0"></div>
                        <div class="flex-1">
                            <div class="font-semibold text-gray-800 text-sm">Abertura</div>
                            <div class="text-xs text-gray-600">${new Date(os.dataAbertura).toLocaleString('pt-BR')}</div>
                        </div>
                    </div>
                    
                    <div class="flex items-center">
                        <div class="w-3 h-3 ${os.dataInicio ? 'bg-yellow-500' : 'bg-gray-300'} rounded-full mr-3 flex-shrink-0"></div>
                        <div class="flex-1">
                            <div class="font-semibold text-gray-800 text-sm">Início</div>
                            <div class="text-xs ${os.dataInicio ? 'text-gray-600' : 'text-gray-400'}">${os.dataInicio ? new Date(os.dataInicio).toLocaleString('pt-BR') : 'Não iniciado'}</div>
                        </div>
                    </div>
                    
                    <div class="flex items-center">
                        <div class="w-3 h-3 ${os.dataConclusao ? 'bg-green-500' : 'bg-gray-300'} rounded-full mr-3 flex-shrink-0"></div>
                        <div class="flex-1">
                            <div class="font-semibold text-gray-800 text-sm">Conclusão</div>
                            <div class="text-xs ${os.dataConclusao ? 'text-gray-600' : 'text-gray-400'}">${os.dataConclusao ? new Date(os.dataConclusao).toLocaleString('pt-BR') : 'Não concluído'}</div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        
        <!-- Descrição Expandida -->
        <div class="bg-gradient-to-br from-blue-50 to-indigo-50 p-5 rounded-2xl shadow-lg border border-blue-100">
            <div class="flex items-center mb-4">
                <div class="w-8 h-8 rounded-full flex items-center justify-center text-white mr-3" style="background: linear-gradient(135deg, #0a1f44, #1e3a8a, #2563eb);">
                    <i class="fas fa-file-alt text-sm"></i>
                </div>
                <h5 class="font-bold text-lg text-gray-800">Descrição do Problema</h5>
            </div>
            <div class="bg-white bg-opacity-60 p-4 rounded-xl border border-blue-200">
                <p class="text-gray-700 leading-relaxed">${os.descricao}</p>
            </div>
        </div>
        
        <!-- Status Atual -->
        <div class="bg-gradient-to-br from-yellow-50 to-orange-50 p-5 rounded-2xl shadow-lg border border-yellow-100">
            <div class="flex items-center mb-4">
                <div class="w-8 h-8 bg-gradient-to-r from-yellow-500 to-orange-500 rounded-full flex items-center justify-center text-white mr-3">
                    <i class="fas fa-info text-sm"></i>
                </div>
                <h5 class="font-bold text-lg text-gray-800">Status Atual</h5>
            </div>
            <div class="bg-white bg-opacity-60 p-4 rounded-xl border border-yellow-200">
                <div class="flex items-center space-x-2 mb-2">
                    <div class="w-3 h-3 rounded-full status-indicator-${os.status}"></div>
                    <span class="font-semibold text-gray-800">${getStatusText(os.status)}</span>
                </div>
                <p class="text-sm text-gray-600">
                    ${os.status === 'aberto' ? 'Aguardando início do atendimento' :
                os.status === 'andamento' ? 'Técnico trabalhando na solução' :
                    os.status === 'concluido' ? 'Serviço finalizado com sucesso' :
                        'Atendimento foi cancelado'}
                </p>
            </div>
        </div>
    
        </div>
        
     
    </div>

    <style>
        /* Estilos para status */
        .status-aberto { @apply text-yellow-100; }
        .status-andamento { @apply text-blue-100; }
        .status-concluido { @apply text-green-100; }
        .status-cancelado { @apply text-red-100; }
        
        /* Indicadores de status */
        .status-indicator-aberto { @apply bg-yellow-400; }
        .status-indicator-andamento { @apply bg-blue-400; }
        .status-indicator-concluido { @apply bg-green-400; }
        .status-indicator-cancelado { @apply bg-red-400; }
        
        /* Estilo para kbd */
        kbd {
            box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        }
    </style>
`;
        document.getElementById('modalOS').classList.remove('hidden');
    }
}

function fecharModal() {
    document.getElementById('modalOS').classList.add('hidden');
}

function filtrarOS() {
    carregarListaOS();
}

function exportarDados() {
    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    const dados = {
        ordensServico: ordensServico,
        tecnicos: tecnicos,
        usuarios: usuarios,
        proximoId: proximoId,
        dataExport: new Date().toISOString()
    };

    const dataStr = JSON.stringify(dados, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });

    const link = document.createElement('a');
    link.href = URL.createObjectURL(dataBlob);
    link.download = `backup-os-${new Date().toISOString().split('T')[0]}.json`;
    link.click();

    mostrarToast('Dados exportados!');
}

function importarDados() {
    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    const fileInput = document.getElementById('importFile');
    const file = fileInput.files[0];

    if (!file) {
        alert('Selecione um arquivo para importar.');
        return;
    }

    const reader = new FileReader();
    reader.onload = function (e) {
        try {
            const dados = JSON.parse(e.target.result);

            if (confirm('Importar dados? Os dados atuais serão substituídos.')) {
                ordensServico = dados.ordensServico || [];
                tecnicos = dados.tecnicos || [];
                usuarios = dados.usuarios || [];
                proximoId = dados.proximoId || 1;

                localStorage.setItem('ordensServico', JSON.stringify(ordensServico));
                localStorage.setItem('tecnicos', JSON.stringify(tecnicos));
                localStorage.setItem('usuarios', JSON.stringify(usuarios));
                localStorage.setItem('proximoId', proximoId.toString());

                carregarTecnicos();
                atualizarDashboard();
                carregarListaOS();
                carregarConfiguracoes();
                mostrarToast('Dados importados!');
            }
        } catch (error) {
            alert('Erro ao importar arquivo.');
        }
    };
    reader.readAsText(file);
}

function limparTodos() {
    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    if (confirm('Limpar todos os dados? Esta ação não pode ser desfeita.')) {
        localStorage.clear();
        ordensServico = [];
        tecnicos = [];
        usuarios = [
            { id: 1, usuario: 'admin', senha: 'admin123', nome: 'Administrador', tipo: 'admin' }
        ];
        proximoId = 1;

        localStorage.setItem('tecnicos', JSON.stringify(tecnicos));
        localStorage.setItem('usuarios', JSON.stringify(usuarios));

        carregarTecnicos();
        atualizarDashboard();
        carregarListaOS();
        carregarConfiguracoes();
        mostrarToast('Dados limpos!');
    }
}

function mostrarToast(mensagem, tipo = 'success') {
    const toast = document.getElementById('toast');
    const toastDiv = toast.querySelector('div');

    // Cores baseadas no tipo
    if (tipo === 'error') {
        toastDiv.className = 'bg-red-500 text-white px-4 py-3 rounded-lg shadow-lg';
    } else {
        toastDiv.className = 'bg-green-500 text-white px-4 py-3 rounded-lg shadow-lg';
    }

    document.getElementById('toastMessage').textContent = mensagem;
    toast.classList.remove('hidden');
    setTimeout(() => {
        toast.classList.add('hidden');
    }, 3000);
}

// Funções auxiliares
function getStatusText(status) {
    const statusMap = {
        'pendente': 'Pendente',
        'andamento': 'Em Andamento',
        'concluida': 'Concluída',
        'cancelada': 'Cancelada'
    };
    return statusMap[status] || status;
}

function getPriorityIcon(priority) {
    const iconMap = {
        'baixa': '🟢',
        'media': '🟡',
        'alta': '🟠',
        'urgente': '🔴'
    };
    return iconMap[priority] || '';
}

function getPriorityText(priority) {
    const textMap = {
        'baixa': 'Baixa',
        'media': 'Média',
        'alta': 'Alta',
        'urgente': 'Urgente'
    };
    return textMap[priority] || priority;
}

// Variáveis para gráficos
let graficoStatusChart = null;
let graficoPrioridadeChart = null;
let graficoTecnicosChart = null;

// Função para atualizar gráficos
function atualizarGraficos() {
    if (usuarioLogado && usuarioLogado.tipo === 'admin') {
        criarGraficoStatus();
        criarGraficoPrioridade();
        criarGraficoTecnicos();
    }
}

// Gráfico de Status
function criarGraficoStatus() {
    const ctx = document.getElementById('graficoStatus');
    if (!ctx) return;

    const periodo = parseInt(document.getElementById('periodoGrafico')?.value || 30);
    const dataLimite = new Date();
    dataLimite.setDate(dataLimite.getDate() - periodo);

    const osFiltradas = ordensServico.filter(os =>
        new Date(os.dataAbertura) >= dataLimite
    );

    const dados = {
        pendente: osFiltradas.filter(os => os.status === 'pendente').length,
        andamento: osFiltradas.filter(os => os.status === 'andamento').length,
        concluida: osFiltradas.filter(os => os.status === 'concluida').length,
        cancelada: osFiltradas.filter(os => os.status === 'cancelada').length
    };

    if (graficoStatusChart) {
        graficoStatusChart.destroy();
    }
    graficoStatusChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['Pendente', 'Em Andamento', 'Concluída', 'Cancelada'],
            datasets: [{
                data: [dados.pendente, dados.andamento, dados.concluida, dados.cancelada],
                backgroundColor: ['#ef4444', '#f59e0b', '#10b981', '#6b7280'],
                borderWidth: 2,
                borderColor: '#ffffff'
            }]
        },
        options: {
            plugins: {
                legend: {
                    labels: {
                        color: 'white',
                        font: {
                            size: 14
                        }
                    }
                }
            },
            responsive: true,
            maintainAspectRatio: false
        }
    });
}

// Gráfico de Prioridades
function criarGraficoPrioridade() {
    const ctx = document.getElementById('graficoPrioridade');
    if (!ctx) return;

    const dados = {
        baixa: ordensServico.filter(os => os.prioridade === 'baixa').length,
        media: ordensServico.filter(os => os.prioridade === 'media').length,
        alta: ordensServico.filter(os => os.prioridade === 'alta').length,
        urgente: ordensServico.filter(os => os.prioridade === 'urgente').length
    };

    if (graficoPrioridadeChart) {
        graficoPrioridadeChart.destroy();
    }

    graficoPrioridadeChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Baixa', 'Média', 'Alta', 'Urgente'],
            datasets: [{
                label: 'Quantidade de OS',
                data: [dados.baixa, dados.media, dados.alta, dados.urgente],
                backgroundColor: ['#10b981', '#f59e0b', '#f97316', '#ef4444'],
                borderRadius: 8
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: false
                }
            },
            scales: {
                x: {
                    ticks: {
                        color: 'white',
                        font: {
                            size: 12
                        }
                    },
                    grid: {
                        color: 'rgba(255, 255, 255, 0.1)'
                    }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        stepSize: 1,
                        color: 'white',
                        font: {
                            size: 12
                        }
                    },
                    grid: {
                        color: 'rgba(255, 255, 255, 0.1)'
                    }
                }
            }
        }
    });
}



// Funções de relatórios
function abrirModalRelatorios() {
    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    // Carregar técnicos no select
    const selectTecnico = document.getElementById('relatorioTecnico');
    selectTecnico.innerHTML = '<option value="">Todos os Técnicos</option>';
    tecnicos.forEach(tecnico => {
        const option = document.createElement('option');
        option.value = tecnico.id;
        option.textContent = tecnico.nome;
        selectTecnico.appendChild(option);
    });

    // Carregar OS no select individual
    const selectOS = document.getElementById('osIndividual');
    selectOS.innerHTML = '<option value="">Selecione uma OS</option>';
    ordensServico.forEach(os => {
        const option = document.createElement('option');
        option.value = os.id;
        option.textContent = `#${os.id} - ${os.solicitante} - ${os.equipamento}`;
        selectOS.appendChild(option);
    });

    document.getElementById('modalRelatorios').classList.remove('hidden');
}

function fecharModalRelatorios() {
    document.getElementById('modalRelatorios').classList.add('hidden');
}

// Controle de período personalizado
document.getElementById('relatorioPeriodo')?.addEventListener('change', function () {
    const isCustom = this.value === 'custom';
    document.getElementById('dataInicioDiv').classList.toggle('hidden', !isCustom);
    document.getElementById('dataFimDiv').classList.toggle('hidden', !isCustom);
});

// Função para filtrar OS por período
function filtrarOSPorPeriodo() {
    const periodo = document.getElementById('relatorioPeriodo').value;
    let dataInicio, dataFim;

    if (periodo === 'custom') {
        dataInicio = new Date(document.getElementById('relatorioDataInicio').value);
        dataFim = new Date(document.getElementById('relatorioDataFim').value);
    } else {
        dataFim = new Date();
        dataInicio = new Date();
        dataInicio.setDate(dataInicio.getDate() - parseInt(periodo));
    }

    return ordensServico.filter(os => {
        const dataOS = new Date(os.dataAbertura);
        return dataOS >= dataInicio && dataOS <= dataFim;
    });
}

// Função para aplicar filtros do relatório
function aplicarFiltrosRelatorio(osLista = null) {
    let osFiltradas = osLista || filtrarOSPorPeriodo();

    const status = document.getElementById('relatorioStatus').value;
    const prioridade = document.getElementById('relatorioPrioridade').value;
    const tecnicoId = document.getElementById('relatorioTecnico').value;

    if (status) {
        osFiltradas = osFiltradas.filter(os => os.status === status);
    }

    if (prioridade) {
        osFiltradas = osFiltradas.filter(os => os.prioridade === prioridade);
    }

    if (tecnicoId) {
        osFiltradas = osFiltradas.filter(os => os.tecnicoId === parseInt(tecnicoId));
    }

    return osFiltradas;
}

// Relatório Individual
function gerarRelatorioIndividual(formato) {
    const osId = document.getElementById('osIndividual').value;
    if (!osId) {
        mostrarToast('Selecione uma OS!', 'error');
        return;
    }

    const os = ordensServico.find(o => o.id === parseInt(osId));
    const tecnico = tecnicos.find(t => t.id === os.tecnicoId);

    if (formato === 'pdf') {
        gerarPDFIndividual(os, tecnico);
    } else if (formato === 'word') {
        gerarWordIndividual(os, tecnico);
    }
}

// Relatório Geral
function gerarRelatorioGeral(formato) {
    const osFiltradas = aplicarFiltrosRelatorio();

    if (formato === 'pdf') {
        gerarPDFGeral(osFiltradas);
    } else if (formato === 'word') {
        gerarWordGeral(osFiltradas);
    } else if (formato === 'excel') {
        gerarExcelGeral(osFiltradas);
    }
}

// Relatório por Técnicos
function gerarRelatorioTecnicos(formato) {
    const osFiltradas = aplicarFiltrosRelatorio();

    if (formato === 'pdf') {
        gerarPDFTecnicos(osFiltradas);
    } else if (formato === 'word') {
        gerarWordTecnicos(osFiltradas);
    } else if (formato === 'excel') {
        gerarExcelTecnicos(osFiltradas);
    }
}

// Relatório por Setor
function gerarRelatorioSetor(formato) {
    const osFiltradas = aplicarFiltrosRelatorio();

    if (formato === 'pdf') {
        gerarPDFSetor(osFiltradas);
    } else if (formato === 'word') {
        gerarWordSetor(osFiltradas);
    } else if (formato === 'excel') {
        gerarExcelSetor(osFiltradas);
    }
}

// Relatório de Equipamentos
function gerarRelatorioEquipamentos(formato) {
    const osFiltradas = aplicarFiltrosRelatorio();

    if (formato === 'pdf') {
        gerarPDFEquipamentos(osFiltradas);
    } else if (formato === 'word') {
        gerarWordEquipamentos(osFiltradas);
    } else if (formato === 'excel') {
        gerarExcelEquipamentos(osFiltradas);
    }
}

// Relatório Personalizado
function gerarRelatorioPersonalizado(formato) {
    const osFiltradas = aplicarFiltrosRelatorio();

    if (formato === 'pdf') {
        gerarPDFPersonalizado(osFiltradas);
    } else if (formato === 'word') {
        gerarWordPersonalizado(osFiltradas);
    } else if (formato === 'excel') {
        gerarExcelPersonalizado(osFiltradas);
    }
}

// Funções de geração de PDF
function gerarPDFIndividual(os, tecnico) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    // Cabeçalho
    doc.setFontSize(20);
    doc.text('ORDEM DE SERVIÇO', 105, 20, { align: 'center' });

    doc.setFontSize(16);
    doc.text(`#${os.id}`, 105, 30, { align: 'center' });

    // Informações da OS
    let y = 50;
    doc.setFontSize(12);

    doc.text(`Solicitante: ${os.solicitante}`, 20, y);
    y += 10;
    doc.text(`Setor: ${os.setor}`, 20, y);
    y += 10;
    doc.text(`Equipamento: ${os.equipamento}`, 20, y);
    y += 10;
    doc.text(`Técnico: ${tecnico ? tecnico.nome : 'Não atribuído'}`, 20, y);
    y += 10;
    doc.text(`Status: ${getStatusText(os.status)}`, 20, y);
    y += 10;
    doc.text(`Prioridade: ${getPriorityText(os.prioridade)}`, 20, y);
    y += 10;
    doc.text(`Data de Abertura: ${new Date(os.dataAbertura).toLocaleDateString('pt-BR')}`, 20, y);

    if (os.descricao) {
        y += 20;
        doc.text('Descrição:', 20, y);
        y += 10;
        const descricaoLines = doc.splitTextToSize(os.descricao, 170);
        doc.text(descricaoLines, 20, y);
    }

    doc.save(`OS_${os.id}_${os.solicitante}.pdf`);
    mostrarToast('PDF gerado com sucesso!');
}

function gerarPDFGeral(osFiltradas) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    // Cabeçalho
    doc.setFontSize(18);
    doc.text('RELATÓRIO GERAL DE ORDENS DE SERVIÇO', 105, 20, { align: 'center' });

    doc.setFontSize(12);
    doc.text(`Gerado em: ${new Date().toLocaleDateString('pt-BR')}`, 105, 30, { align: 'center' });

    // Estatísticas
    let y = 50;
    const total = osFiltradas.length;
    const concluidas = osFiltradas.filter(os => os.status === 'concluida').length;
    const pendentes = osFiltradas.filter(os => os.status === 'pendente').length;
    const andamento = osFiltradas.filter(os => os.status === 'andamento').length;

    doc.text('ESTATÍSTICAS:', 20, y);
    y += 10;
    doc.text(`Total de OS: ${total}`, 20, y);
    y += 8;
    doc.text(`Concluídas: ${concluidas} (${total > 0 ? Math.round((concluidas / total) * 100) : 0}%)`, 20, y);
    y += 8;
    doc.text(`Em Andamento: ${andamento} (${total > 0 ? Math.round((andamento / total) * 100) : 0}%)`, 20, y);
    y += 8;
    doc.text(`Pendentes: ${pendentes} (${total > 0 ? Math.round((pendentes / total) * 100) : 0}%)`, 20, y);

    // Lista de OS
    y += 20;
    doc.text('LISTA DE ORDENS DE SERVIÇO:', 20, y);
    y += 10;

    osFiltradas.forEach((os, index) => {
        if (y > 270) {
            doc.addPage();
            y = 20;
        }

        const tecnico = tecnicos.find(t => t.id === os.tecnicoId);
        doc.text(`#${os.id} - ${os.solicitante} - ${os.equipamento} - ${tecnico ? tecnico.nome : 'N/A'}`, 20, y);
        y += 8;
    });

    doc.save(`Relatorio_Geral_${new Date().toISOString().split('T')[0]}.pdf`);
    mostrarToast('Relatório PDF gerado com sucesso!');
}

// Funções de geração de Excel
function gerarExcelGeral(osFiltradas) {
    const dados = osFiltradas.map(os => {
        const tecnico = tecnicos.find(t => t.id === os.tecnicoId);
        return {
            'ID': os.id,
            'Solicitante': os.solicitante,
            'Setor': os.setor,
            'Equipamento': os.equipamento,
            'Técnico': tecnico ? tecnico.nome : 'Não atribuído',
            'Status': getStatusText(os.status),
            'Prioridade': getPriorityText(os.prioridade),
            'Data Abertura': new Date(os.dataAbertura).toLocaleDateString('pt-BR'),
            'Descrição': os.descricao
        };
    });

    const ws = XLSX.utils.json_to_sheet(dados);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ordens de Serviço');

    XLSX.writeFile(wb, `Relatorio_OS_${new Date().toISOString().split('T')[0]}.xlsx`);
    mostrarToast('Relatório Excel gerado com sucesso!');
}

// Funções básicas de Word (simulação com HTML)
function gerarWordGeral(osFiltradas) {
    let conteudo = `
                <html>
                <head>
                    <meta charset="UTF-8">
                    <title>Relatório Geral de OS</title>
                    <style>
                        body { font-family: Arial, sans-serif; margin: 20px; }
                        h1 { text-align: center; color: #333; }
                        table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                        th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
                        th { background-color: #f2f2f2; }
                    </style>
                </head>
                <body>
                    <h1>RELATÓRIO GERAL DE ORDENS DE SERVIÇO</h1>
                    <p>Gerado em: ${new Date().toLocaleDateString('pt-BR')}</p>
                    
                    <h2>Estatísticas</h2>
                    <p>Total de OS: ${osFiltradas.length}</p>
                    <p>Concluídas: ${osFiltradas.filter(os => os.status === 'concluida').length}</p>
                    <p>Em Andamento: ${osFiltradas.filter(os => os.status === 'andamento').length}</p>
                    <p>Pendentes: ${osFiltradas.filter(os => os.status === 'pendente').length}</p>
                    
                    <h2>Lista de Ordens de Serviço</h2>
                    <table>
                        <tr>
                            <th>ID</th>
                            <th>Solicitante</th>
                            <th>Setor</th>
                            <th>Equipamento</th>
                            <th>Técnico</th>
                            <th>Status</th>
                            <th>Prioridade</th>
                            <th>Data</th>
                        </tr>
            `;

    osFiltradas.forEach(os => {
        const tecnico = tecnicos.find(t => t.id === os.tecnicoId);
        conteudo += `
                    <tr>
                        <td>${os.id}</td>
                        <td>${os.solicitante}</td>
                        <td>${os.setor}</td>
                        <td>${os.equipamento}</td>
                        <td>${tecnico ? tecnico.nome : 'N/A'}</td>
                        <td>${getStatusText(os.status)}</td>
                        <td>${getPriorityText(os.prioridade)}</td>
                        <td>${new Date(os.dataAbertura).toLocaleDateString('pt-BR')}</td>
                    </tr>
                `;
    });

    conteudo += `
                    </table>
                </body>
                </html>
            `;

    const blob = new Blob([conteudo], { type: 'application/msword' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Relatorio_OS_${new Date().toISOString().split('T')[0]}.doc`;
    link.click();

    mostrarToast('Relatório Word gerado com sucesso!');
}

// Implementar outras funções de relatório conforme necessário
function gerarPDFTecnicos(osFiltradas) {
    // Implementação similar ao PDF geral, mas agrupado por técnico
    mostrarToast('Relatório por técnicos em desenvolvimento!');
}

function gerarPDFSetor(osFiltradas) {
    // Implementação similar ao PDF geral, mas agrupado por setor
    mostrarToast('Relatório por setor em desenvolvimento!');
}

function gerarPDFEquipamentos(osFiltradas) {
    // Implementação similar ao PDF geral, mas agrupado por equipamento
    mostrarToast('Relatório por equipamentos em desenvolvimento!');
}

function gerarPDFPersonalizado(osFiltradas) {
    // Usar a função geral com os filtros aplicados
    gerarPDFGeral(osFiltradas);
}

// Implementar funções Word e Excel para outros tipos
function gerarWordIndividual(os, tecnico) { mostrarToast('Word individual em desenvolvimento!'); }
function gerarWordTecnicos(osFiltradas) { mostrarToast('Word técnicos em desenvolvimento!'); }
function gerarWordSetor(osFiltradas) { mostrarToast('Word setor em desenvolvimento!'); }
function gerarWordEquipamentos(osFiltradas) { mostrarToast('Word equipamentos em desenvolvimento!'); }
function gerarWordPersonalizado(osFiltradas) { gerarWordGeral(osFiltradas); }

function gerarExcelTecnicos(osFiltradas) { mostrarToast('Excel técnicos em desenvolvimento!'); }
function gerarExcelSetor(osFiltradas) { mostrarToast('Excel setor em desenvolvimento!'); }
function gerarExcelEquipamentos(osFiltradas) { mostrarToast('Excel equipamentos em desenvolvimento!'); }
function gerarExcelPersonalizado(osFiltradas) { gerarExcelGeral(osFiltradas); }

// Função para filtrar dashboard
function filtrarDashboard(tipo) {
    document.getElementById('filtroStatus').value = tipo === 'total' ? '' : tipo;
    showTab('lista');
    filtrarOS();
}

// Relatórios rápidos
function gerarRelatorio(tipo) {
    if (usuarioLogado.tipo !== 'admin') {
        mostrarToast('Acesso negado!', 'error');
        return;
    }

    if (tipo === 'geral') {
        gerarPDFGeral(ordensServico);
    } else if (tipo === 'mensal') {
        const dataInicio = new Date();
        dataInicio.setMonth(dataInicio.getMonth() - 1);
        const osUltimoMes = ordensServico.filter(os =>
            new Date(os.dataAbertura) >= dataInicio
        );
        gerarPDFGeral(osUltimoMes);
    } else if (tipo === 'tecnicos') {
        gerarPDFTecnicos(ordensServico);
    }
}
function criarGraficoTecnicos() {
    const ctx = document.getElementById('graficoTecnicos');
    if (!ctx) return;

    const dadosTecnicos = {};
    tecnicos.forEach(tecnico => {
        const osDoTecnico = ordensServico.filter(os => os.tecnicoId === tecnico.id);
        dadosTecnicos[tecnico.nome] = osDoTecnico.length;
    });

    const labels = Object.keys(dadosTecnicos);
    const dados = Object.values(dadosTecnicos);

    // Gerar cores diferentes para cada técnico
    const cores = labels.map((_, i) => {
        const tons = ['#10b981', '#f59e0b', '#f97316', '#ef4444', '#8b5cf6', '#3b82f6', '#6366f1', '#ec4899'];
        return tons[i % tons.length];
    });

    if (graficoTecnicosChart) {
        graficoTecnicosChart.destroy();
    }

    graficoTecnicosChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'OS Atribuídas',
                data: dados,
                backgroundColor: cores,
                borderRadius: 8
            }]
        },
        options: {
            indexAxis: 'y', // gráfico horizontal
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: false
                }
            },
            scales: {
                x: {
                    beginAtZero: true,
                    ticks: {
                        stepSize: 1,
                        color: 'white',
                        font: { size: 12 }
                    },
                    grid: {
                        color: 'rgba(255, 255, 255, 0.1)'
                    }
                },
                y: {
                    ticks: {
                        color: 'white',
                        font: { size: 12 }
                    },
                    grid: {
                        color: 'rgba(255, 255, 255, 0.1)'
                    }
                }
            }
        }
    });
}
function exportarPDF() {
    const osParaExportar = ordensServico.filter(os => {
        const filtroStatus = document.getElementById('filtroStatus').value;
        const filtroPrioridade = document.getElementById('filtroPrioridade').value;
        const filtroBusca = document.getElementById('filtroBusca').value.toLowerCase();

        if (filtroStatus && os.status !== filtroStatus) return false;
        if (filtroPrioridade && os.prioridade !== filtroPrioridade) return false;
        if (filtroBusca) {
            const busca = `${os.id} ${os.solicitante} ${os.setor} ${os.equipamento} ${os.descricao}`.toLowerCase();
            if (!busca.includes(filtroBusca)) return false;
        }
        return true;
    });

    if (osParaExportar.length === 0) {
        alert('Nenhuma OS encontrada para exportar!');
        return;
    }

    const printWindow = window.open('', '_blank');

    const htmlContent = `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Relatório de Ordens de Serviço</title>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
        <style>
            * { margin:0; padding:0; box-sizing:border-box; }
            body { font-family:'Inter', sans-serif; background:#f0f2f5; color:#1e293b; }
            .page {
                width:210mm;
                height:297mm;
                padding:20mm;
                background:white;
                display:flex;
                flex-direction:column;
                page-break-after:always;
                box-sizing:border-box;
            }
            .header { text-align:center; }
            .logo-placeholder img { width:80px; height:80px; object-fit:cover; border-radius:12px; }
            .company-name { font-weight:700; font-size:22px; color:#1e40af; margin-top:10px; }
            .company-subtitle { font-size:12px; color:#475569; margin-bottom:20px; }
            .os-id { font-size:26px; font-weight:800; color:#1e3a8a; text-align:center; margin:20px 0; }
            .badges { display:flex; justify-content:center; gap:12px; margin-bottom:20px; }
            .badge { padding:6px 14px; border-radius:20px; font-size:12px; font-weight:600; text-transform:uppercase; color:white; display:flex; align-items:center; gap:6px; }
            .status-aberto { background:#3b82f6; }
            .status-andamento { background:#2563eb; }
            .status-concluido { background:#10b981; }
            .status-cancelado { background:#ef4444; }
            .priority-baixa { background:#60a5fa; }
            .priority-media { background:#3b82f6; }
            .priority-alta { background:#1e40af; }
            .priority-urgente { background:#1e3a8a; }
            .info-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:16px; margin-bottom:20px; }
            .info-card { background:#f1f5f9; border-radius:12px; padding:14px; text-align:center; font-weight:500; box-shadow:0 2px 10px rgba(0,0,0,0.06); }
            .info-title { font-size:12px; font-weight:600; color:#1e293b; margin-bottom:4px; }
            .info-value { font-size:15px; font-weight:700; color:#111827; }
            .description-card { background:#f1f5f9; border-radius:14px; padding:18px; margin-bottom:20px; flex-grow:1; display:flex; flex-direction:column; justify-content:center; }
            .description-title { font-size:14px; font-weight:700; margin-bottom:10px; text-align:center; color:#1e40af; }
            .description-text { font-size:14px; line-height:1.6; color:#1e293b; text-align:center; }
            .footer { text-align:center; padding:12px; font-size:12px; color:#475569; border-top:1px solid #e2e8f0; margin-top:auto; }
            .icon { font-size:14px; }
            @media print { body { background:white !important; } .page { margin:0; box-shadow:none; width:100%; page-break-after:always; } }
        </style>
    </head>
    <body>
        ${osParaExportar.map((os, index) => {
        const tecnico = tecnicos.find(t => t.id === os.tecnicoId);
        return `
            <div class="page">
                <div class="header">
                    <div class="logo-placeholder">
                        <img src="https://placehold.co/80x80/ffffff/1e40af?text=LOGO" alt="Logo">
                    </div>
                    <div class="company-name">Embalagens Tatuí</div>
                    <div class="company-subtitle">Ordem de Serviço</div>
                </div>

                <div class="os-id">OS #${os.id}</div>

                <div class="badges">
                    <div class="badge status-${os.status}"><span class="icon">⚡</span> ${getStatusText(os.status)}</div>
                    <div class="badge priority-${os.prioridade}"><span class="icon">🔰</span> ${getPriorityText(os.prioridade)}</div>
                </div>

                <div class="info-grid">
                    <div class="info-card"><div class="info-title">👤 Solicitante</div><div class="info-value">${os.solicitante || '---'}</div></div>
                    <div class="info-card"><div class="info-title">🏢 Setor</div><div class="info-value">${os.setor || '---'}</div></div>
                    <div class="info-card"><div class="info-title">⚙️ Equipamento</div><div class="info-value">${os.equipamento || '---'}</div></div>
                    <div class="info-card"><div class="info-title">🔧 Técnico</div><div class="info-value">${tecnico?.nome || 'Não atribuído'}</div></div>
                    <div class="info-card"><div class="info-title">📅 Data Abertura</div><div class="info-value">${new Date(os.dataAbertura).toLocaleString('pt-BR')}</div></div>
                    <div class="info-card"><div class="info-title">⏱️ Data Início</div><div class="info-value">${os.dataInicio ? new Date(os.dataInicio).toLocaleString('pt-BR') : 'Não iniciado'}</div></div>
                </div>

                <div class="description-card">
                    <div class="description-title">📝 Descrição Detalhada</div>
                    <div class="description-text">${os.descricao || 'Nenhuma descrição fornecida.'}</div>
                </div>

                <div class="footer">Embalagens Tatuí - OS #${os.id} | Página ${index + 1} de ${osParaExportar.length}</div>
            </div>
            `;
    }).join('')}
    </body>
    </html>
    `;

    printWindow.document.write(htmlContent);
    printWindow.document.close();

    printWindow.onload = function () {
        setTimeout(() => { printWindow.print(); printWindow.close(); }, 500);
    };
}

// Função auxiliar para limpar filtros
function limparFiltros() {
    document.getElementById('filtroStatus').value = '';
    document.getElementById('filtroPrioridade').value = '';
    document.getElementById('filtroBusca').value = '';
    filtrarOS();
}

// -- Colar ESTE BLOCO no final de c.js --
// Funções expostas no escopo global para os onclicks dos botões
window.marcarConcluida = function (id) {
    const os = (typeof ordensServico !== 'undefined') ? ordensServico.find(o => o.id === id) : null;
    if (!os) { console.warn('OS não encontrada', id); return; }
    if (!confirm(`Marcar a OS #${id} como concluída?`)) return;
    os.status = 'concluida';
    os.dataConclusao = new Date().toISOString();
    if (typeof salvarDados === 'function') salvarDados();
    if (typeof carregarListaOS === 'function') carregarListaOS();
    if (typeof atualizarDashboard === 'function') atualizarDashboard();
    if (typeof mostrarToast === 'function') mostrarToast(`OS #${id} concluída com sucesso!`);
};

window.editarOSModal = function(id) {
    const os = (typeof ordensServico !== 'undefined') ? ordensServico.find(o => o.id === id) : null;
    if (!os) { console.warn('OS não encontrada', id); return; }

    // Identificações no header do modal
    document.getElementById('modal-header').textContent = `Editando OS #${id}`;
    document.getElementById('modal-os-id').textContent = id;
    document.getElementById('modal-os-solicitante').textContent = os.solicitante || '';
    document.getElementById('modal-os-setor').textContent = os.setor || '';

    // Campos editáveis
    document.getElementById('modal-solicitante').value = os.solicitante || '';
    document.getElementById('modal-setor').value = os.setor || '';
    document.getElementById('modal-equipamento').value = os.equipamento || '';
    document.getElementById('modal-descricao').value = os.descricao || '';

    // Guardar id da OS sendo editada
    window.osEditandoId = id;

    // Mostrar modal
    document.getElementById('modalEdicaoOS').classList.remove('hidden');
};

window.salvarEdicaoModal = function () {
    const id = window.osEditandoId;
    const os = ordensServico.find(o => o.id === id);
    if (!os) return;

    os.solicitante = document.getElementById('modal-solicitante').value;
    os.setor = document.getElementById('modal-setor').value;
    os.equipamento = document.getElementById('modal-equipamento').value;
    os.descricao = document.getElementById('modal-descricao').value;

    salvarDados();       // atualiza storage/backend
    carregarListaOS();   // recarrega os cards
    mostrarToast(`OS #${id} atualizada com sucesso!`);
    fecharModalEdicao();
};
window.fecharModalEdicao = function () {
    document.getElementById('modalEdicaoOS').classList.add('hidden');
};

window.atribuirTecnico = function (id) {
    const os = (typeof ordensServico !== 'undefined') ? ordensServico.find(o => o.id === id) : null;
    if (!os) { console.warn('OS não encontrada', id); return; }

    // Prompt simples (para protótipo). Recomendo trocar por modal depois.
    const tecnicoId = prompt("Digite o ID do técnico para atribuir à OS #" + id + ":");
    if (!tecnicoId) return;
    const tecnico = (typeof tecnicos !== 'undefined') ? tecnicos.find(t => t.id == tecnicoId) : null;
    if (!tecnico) {
        if (typeof mostrarToast === 'function') mostrarToast("Técnico não encontrado!", "error");
        return;
    }

    os.tecnicoId = tecnico.id;
    if (os.status === 'pendente') os.status = 'andamento';

    if (typeof salvarDados === 'function') salvarDados();
    if (typeof carregarListaOS === 'function') carregarListaOS();
    if (typeof atualizarDashboard === 'function') atualizarDashboard();
    if (typeof mostrarToast === 'function') mostrarToast(`Técnico ${tecnico.nome} atribuído à OS #${id}!`);
};

window.excluirOS = function (id) {
    if (!confirm(`Tem certeza que deseja excluir a OS #${id}?`)) return;
    if (typeof ordensServico === 'undefined') { console.warn('ordensServico indefinido'); return; }

    ordensServico = ordensServico.filter(o => o.id !== id);

    if (typeof salvarDados === 'function') salvarDados();
    if (typeof carregarListaOS === 'function') carregarListaOS();
    if (typeof atualizarDashboard === 'function') atualizarDashboard();
    if (typeof mostrarToast === 'function') mostrarToast(`OS #${id} excluída com sucesso!`);
};
