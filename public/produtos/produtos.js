async function addProduct() {
  const nome = document.getElementById('pname').value.trim();
  const raw = document.getElementById('pprice').value;
  const preco = Number(raw);
  const categoria = document.getElementById('pcat').value.trim() || 'Outros';
  const estoque = Number(document.getElementById('pstock').value);
  if (!nome || raw === '' || !Number.isFinite(preco) || preco < 0) {
    alert('Informe o nome e um preço válido.');
    return;
  }
  const salvo = await gravar(() => api('/api/produtos', 'POST', { nome, preco, categoria, estoque }));
  if (!salvo) return;
  ['pname', 'pprice', 'pcat', 'pstock'].forEach(id => (document.getElementById(id).value = ''));
}

function porCategoria() {
  const grupos = new Map();
  products.forEach(p => {
    const cat = p.categoria || 'Outros';
    grupos.set(cat, [...(grupos.get(cat) || []), p]);
  });
  return [...grupos];
}

function renderProducts() {
  document.getElementById('categorias').innerHTML = porCategoria().map(([c]) => `<option value="${esc(c)}">`).join('');
  document.getElementById('productList').innerHTML = porCategoria().map(([cat, ps]) =>
    `<div class="panel"><div class="category">${esc(cat)}</div>${ps.map(p =>
      `<div class="product"><div><b>${esc(p.nome)}</b><small>${money(p.preco)} · <span class="${p.estoque <= 5 ? 'baixo' : ''}">estoque: ${Number(p.estoque)}</span></small></div><div class="counter"><button class="secondary" onclick="editProduct(${Number(p.id)})">Editar</button><button class="danger" onclick="removeProduct(${Number(p.id)})">Excluir</button></div></div>`
    ).join('')}</div>`
  ).join('');
}

async function removeProduct(id) {
  if (!confirm('Excluir este produto? Ele também sai dos pedidos abertos.')) return;
  await gravar(() => api(`/api/produtos/${id}`, 'DELETE'));
}

async function editProduct(id) {
  const p = products.find(x => Number(x.id) === id);
  const nome = prompt('Nome', p.nome); if (nome === null) return;
  const categoria = prompt('Categoria', p.categoria); if (categoria === null) return;
  const preco = prompt('Preço (R$)', p.preco); if (preco === null) return;
  const estoque = prompt('Quantidade em estoque', p.estoque); if (estoque === null) return;
  await gravar(() => api(`/api/produtos/${id}`, 'PUT', { nome, categoria, preco: preco.replace(',', '.'), estoque }));
}
