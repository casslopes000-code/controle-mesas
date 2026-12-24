const money = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

let usuario = null;
let products = [];
let tables = [];
let sales = [];
let drinks = [];
let mesaAberta = null;
let versao = 0;
let gravando = 0;

// O site e a API ficam no mesmo servidor; o login vai num cookie.
async function api(path, method = 'GET', body) {
  const options = { method, cache: 'no-store' };
  if (method !== 'GET') {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body || {});
  }
  const resp = await fetch(path, options);
  const dados = await resp.json().catch(() => null);
  if (resp.status === 401 && usuario) location.reload();
  if (!resp.ok) throw new Error(dados?.error || `Erro HTTP ${resp.status}`);
  return dados;
}

async function gravar(acao) {
  gravando++;
  versao++;
  try {
    return await acao();
  } catch (err) {
    alert('Não foi possível salvar: ' + err.message);
    return null;
  } finally {
    gravando--;
    versao++;
    await atualizar();
  }
}

function avisar(texto) {
  document.getElementById('aviso').textContent = texto;
}



function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
