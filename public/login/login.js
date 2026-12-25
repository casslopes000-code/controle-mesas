function abrirSistema(u) {
  usuario = u;
  document.getElementById('entrada').classList.add('hidden');
  document.getElementById('sistema').classList.remove('hidden');
  document.getElementById('sair').classList.remove('hidden');
  document.getElementById('quem').textContent = `${u.empresa} · ${u.nome}`;
  document.body.classList.toggle('garcom', u.papel !== 'admin');
  aplicarCores(u.cores);
  atualizar();
}

for (const [id, rota] of [['entrar', '/api/login'], ['cadastro', '/api/empresas']]) {
  document.getElementById(id).onsubmit = async e => {
    e.preventDefault();
    try {
      abrirSistema(await api(rota, 'POST', Object.fromEntries(new FormData(e.target))));
      e.target.reset();
      avisar('');
    } catch (err) {
      avisar(err.message);
    }
  };
}

document.getElementById('sair').onclick = async () => {
  await api('/api/logout', 'POST').catch(() => {});
  location.reload();
};

document.querySelectorAll('.tabs button').forEach(b => {
  b.onclick = async () => {
    showTab(b.dataset.tab);
    try {
      if (b.dataset.tab === 'aparencia') preencherCores();
      else aplicarCores(usuario.cores); // descarta cores não salvas
      if (b.dataset.tab === 'equipe') await carregarEquipe();
      if (b.dataset.tab === 'relatorios') {
        [sales, drinks] = await Promise.all([api('/api/vendas'), api('/api/relatorios/bebidas')]);
        renderReports();
      }
    } catch (err) {
      aviso('Não foi possível carregar', err.message);
    }
  };
});

setInterval(() => {
  if (document.visibilityState === 'visible') atualizar();
}, 4000);

api('/api/eu').then(abrirSistema).catch(() => document.getElementById('entrada').classList.remove('hidden'));
