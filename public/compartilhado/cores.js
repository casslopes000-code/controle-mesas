// Cores escolhidas pelo administrador, valendo para todos os logins do restaurante.
const CORES_PADRAO = { principal: '#d62828', escuro: '#101010', claro: '#f5f4f2' };

// Claridade percebida, de 0 (preto) a 255 (branco).
const claridade = hex => [0.299, 0.587, 0.114].reduce((s, peso, i) => s + peso * parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16), 0);

function aplicarCores(cores) {
  let estilo = document.getElementById('cores');
  if (!estilo) {
    estilo = document.head.appendChild(document.createElement('style'));
    estilo.id = 'cores';
  }
  const { principal, escuro, claro } = { ...CORES_PADRAO, ...cores };
  let css = '';
  if (principal !== CORES_PADRAO.principal) {
    css += `:root:root{--red:${principal};--sobre:${claridade(principal) > 150 ? '#111' : '#fff'};--destaque:color-mix(in srgb,${principal} 75%,var(--txt));--ocupada:color-mix(in srgb,${principal} 14%,var(--panel))}`;
  }
  // Os painéis acompanham o fundo escolhido.
  if (escuro !== CORES_PADRAO.escuro) {
    css += `:root:not([data-tema="claro"]){--bg:${escuro};--panel:color-mix(in srgb,${escuro},#fff 5%);--panel2:color-mix(in srgb,${escuro},#fff 9%)}`;
  }
  if (claro !== CORES_PADRAO.claro) {
    css += `:root[data-tema="claro"]{--bg:${claro};--panel:color-mix(in srgb,${claro},#fff 70%);--panel2:color-mix(in srgb,${claro},#000 3%)}`;
  }
  estilo.textContent = css;
}

const camposDeCor = () => document.getElementById('coresForm').elements;

function preencherCores() {
  const cores = { ...CORES_PADRAO, ...usuario.cores };
  for (const nome in CORES_PADRAO) camposDeCor()[nome].value = cores[nome];
}

async function salvarCores(cores) {
  const salvo = await gravar(() => api('/api/cores', 'PUT', cores));
  if (!salvo) return;
  usuario.cores = salvo.cores;
  aplicarCores(salvo.cores);
  preencherCores();
}

// Mostra o resultado enquanto o administrador escolhe; só vale para todos depois de salvar.
document.getElementById('coresForm').oninput = e => aplicarCores(Object.fromEntries(new FormData(e.currentTarget)));
document.getElementById('coresForm').onsubmit = e => {
  e.preventDefault();
  salvarCores(Object.fromEntries(new FormData(e.target)));
};
document.getElementById('coresPadrao').onclick = () => salvarCores(CORES_PADRAO);
