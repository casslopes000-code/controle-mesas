async function carregarEquipe() {
  const lista = await api('/api/equipe');
  document.getElementById('equipeLista').innerHTML = lista.map(u =>
    `<div class="product"><div><b>${esc(u.nome)}</b><small>${esc(u.login)} · ${u.papel === 'admin' ? 'Administrador' : 'Garçom'}</small></div>${
      u.id === usuario.id ? '<span class="muted">você</span>' : `<button class="danger" onclick="removerLogin(${Number(u.id)})">Excluir</button>`}</div>`
  ).join('');
}

async function removerLogin(id) {
  if (!await dialogo({ titulo: 'Excluir este login?', ok: 'Excluir', perigo: true })) return;
  await gravar(() => api(`/api/equipe/${id}`, 'DELETE'));
  await carregarEquipe();
}

document.getElementById('novoLogin').onsubmit = async e => {
  e.preventDefault();
  const form = e.target;
  if (!await gravar(() => api('/api/equipe', 'POST', Object.fromEntries(new FormData(form))))) return;
  form.reset();
  await carregarEquipe();
};
