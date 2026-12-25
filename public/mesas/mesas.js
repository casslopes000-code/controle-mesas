async function atualizar() {
  if (gravando || !usuario) return;
  const antes = versao;
  try {
    const [prods, mesas] = await Promise.all([api('/api/produtos'), api('/api/mesas')]);
    if (antes !== versao) return;
    products = Array.isArray(prods) ? prods : [];
    tables = Array.isArray(mesas) ? mesas : [];
    render();
    avisar('');
  } catch (err) {
    avisar('Sem conexão com o servidor. Os dados na tela podem estar desatualizados.');
  }
}

function render() {
  renderTables();
  renderProducts();
  if (mesaAberta !== null) renderDetail();
}

function showTab(tab) {
  document.querySelectorAll('section').forEach(s => s.classList.add('hidden'));
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById(tab).classList.remove('hidden');
  if (tab !== 'detail') mesaAberta = null;
}

const itensDe = t => (Array.isArray(t?.itens) ? t.itens : []).filter(i => Number(i.quantidade) > 0);
const numeroDe = id => String(tables.find(m => Number(m.id) === Number(id))?.numero ?? id).padStart(2, '0');

function tableTotal(t) {
  if (t?.total != null && Number(t.total) > 0) return Number(t.total);
  return itensDe(t).reduce((sum, i) => sum + Number(i.preco || 0) * Number(i.quantidade || 0), 0);
}

function renderTables() {
  document.getElementById('tables').innerHTML = tables.map(t => {
    const occupied = t.status === 'ocupada' || itensDe(t).length > 0;
    return `<button class="table ${occupied ? 'occupied' : ''}" onclick="openTable(${Number(t.id)})"><strong>Mesa ${esc(numeroDe(t.id))}</strong><span class="muted">${occupied ? 'Ocupada' : 'Livre'}</span><div style="margin-top:8px">${money(tableTotal(t))}</div></button>`;
  }).join('');
}

function openTable(id) {
  showTab('detail');
  mesaAberta = id;
  document.getElementById('acrescimo').checked = false;
  renderDetail();
  atualizar();
}

// Os pedidos são enviados um de cada vez, na ordem dos toques.
let fila = Promise.resolve();

function changeQty(produtoId, delta) {
  const mesa = mesaAberta;
  const t = tables.find(m => Number(m.id) === Number(mesa));
  const prod = products.find(p => Number(p.id) === Number(produtoId));
  if (!t || !prod) return;

  const atuais = itensDe(t).map(i => ({
    produto_id: Number(i.produto_id),
    nome: String(i.nome || ''),
    quantidade: Number(i.quantidade || 0),
    preco: Number(i.preco || 0),
  }));

  const idx = atuais.findIndex(i => i.produto_id === Number(produtoId));
  if (idx >= 0) {
    atuais[idx].quantidade += Number(delta);
    if (atuais[idx].quantidade <= 0) atuais.splice(idx, 1);
  } else if (delta > 0) {
    atuais.push({
      produto_id: Number(prod.id),
      nome: String(prod.nome),
      quantidade: Number(delta),
      preco: Number(prod.preco),
    });
  }

  // Mostra na hora; o servidor é atualizado em seguida.
  t.itens = atuais;
  t.total = atuais.reduce((s, i) => s + i.preco * i.quantidade, 0);
  t.status = atuais.length > 0 ? 'ocupada' : 'livre';
  render();

  gravando++;
  versao++;
  fila = fila.then(async () => {
    try {
      await api(`/api/mesas/${mesa}`, 'PUT', { itens: atuais, status: t.status });
    } catch (err) {
      aviso('Não foi possível salvar', err.message);
    } finally {
      gravando--;
      versao++;
      await atualizar(); // só recarrega quando não há mais nada na fila
    }
  });
}

function renderDetail() {
  const t = tables.find(m => Number(m.id) === Number(mesaAberta));
  const items = itensDe(t);
  document.getElementById('tableTitle').textContent = 'Mesa ' + numeroDe(mesaAberta);
  document.getElementById('tableStatus').textContent = items.length ? 'Em atendimento' : 'Livre';

  document.getElementById('menu').innerHTML = porCategoria().map(([c, ps]) =>
    `<div class="category">${esc(c)}</div>${ps.map(p =>
      `<div class="product"><div><b>${esc(p.nome)}</b><small>${money(p.preco)}</small></div><button onclick="changeQty(${Number(p.id)},1)">+ Adicionar</button></div>`
    ).join('')}`
  ).join('') || '<div class="empty">Cadastre produtos na aba Produtos.</div>';

  document.getElementById('order').innerHTML = items.length ? items.map(item => {
    const id = Number(item.produto_id);
    const q = Number(item.quantidade);
    const preco = Number(item.preco);
    return `<div class="product"><div><b>${esc(item.nome)}</b><small>${q} × ${money(preco)} = ${money(q * preco)}</small></div><div class="counter"><button class="secondary" onclick="changeQty(${id},-1)">−</button><b>${q}</b><button onclick="changeQty(${id},1)">+</button></div></div>`;
  }).join('') : '<div class="empty">Nenhum produto adicionado ainda.</div>';

  const { acrescimo, total } = conta(t);
  document.getElementById('valorAcrescimo').textContent = acrescimo ? money(acrescimo) : '';
  document.getElementById('total').textContent = money(total);
}

function conta(t) {
  const subtotal = tableTotal(t);
  const acrescimo = document.getElementById('acrescimo').checked ? Math.round(Math.round(subtotal * 100) / 10) / 100 : 0;
  return { acrescimo, total: subtotal + acrescimo };
}

document.getElementById('acrescimo').onchange = renderDetail;

async function closeTable() {
  const mesa = mesaAberta;
  const t = tables.find(m => Number(m.id) === Number(mesa));
  const items = itensDe(t);
  if (!items.length) {
    aviso('Esta mesa não tem itens');
    return;
  }
  if (!await dialogo({ titulo: `Fechar a conta de ${money(conta(t).total)}?`, ok: 'Fechar conta' })) return;
  await fila;
  const venda = await gravar(() => api('/api/vendas', 'POST', {
    mesa_id: mesa,
    pagamento: document.getElementById('pagamento').value,
    acrescimo: document.getElementById('acrescimo').checked,
    itens: items.map(i => ({
      produto_id: Number(i.produto_id),
      nome: String(i.nome),
      quantidade: Number(i.quantidade),
      preco: Number(i.preco),
    })),
  }));
  if (!venda) return;
  showTab('mesas');
  aviso('Conta fechada', money(venda.total));
}

document.getElementById('maisMesa').onclick = () => gravar(() => api('/api/mesas', 'POST'));
document.getElementById('menosMesa').onclick = async () => {
  const ultima = tables.at(-1);
  if (ultima && await dialogo({ titulo: `Remover a mesa ${numeroDe(ultima.id)}?`, ok: 'Remover', perigo: true })) gravar(() => api(`/api/mesas/${Number(ultima.id)}`, 'DELETE'));
};
