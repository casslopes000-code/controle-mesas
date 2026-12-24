const diaDe = d => new Date(d).toLocaleDateString('sv-SE');

function renderReports() {
  const de = document.getElementById('de').value;
  const ate = document.getElementById('ate').value;
  const periodo = sales.filter(x => (!de || diaDe(x.criado_em) >= de) && (!ate || diaDe(x.criado_em) <= ate));
  const somaPor = chave => {
    const g = new Map();
    periodo.forEach(x => g.set(chave(x), (g.get(chave(x)) || 0) + Number(x.total || 0)));
    return [...g].map(([n, v]) => `<div class="product"><b>${esc(n)}</b><b>${money(v)}</b></div>`).join('') || '<div class="empty">Sem vendas no período.</div>';
  };
  document.getElementById('dias').innerHTML = somaPor(x => diaDe(x.criado_em).split('-').reverse().join('/'));
  document.getElementById('pagamentos').innerHTML = somaPor(x => x.pagamento || 'Não informado');
  const revenue = periodo.reduce((s, x) => s + Number(x.total || 0), 0);
  const units = periodo.reduce((s, x) => s + (Array.isArray(x.itens) ? x.itens : []).reduce((a, b) => a + Number(b.quantidade || 0), 0), 0);
  document.getElementById('stats').innerHTML =
    `<div class="stat">Faturamento registrado<b>${money(revenue)}</b></div><div class="stat">Contas fechadas<b>${periodo.length}</b></div><div class="stat">Itens vendidos<b>${units}</b></div>`;

  const rank = new Map();
  periodo.forEach(s => (Array.isArray(s.itens) ? s.itens : []).forEach(i => rank.set(i.nome, (rank.get(i.nome) || 0) + Number(i.quantidade || 0))));
  const entries = [...rank].sort((a, b) => b[1] - a[1]);
  const max = entries[0]?.[1] || 1;
  document.getElementById('ranking').innerHTML = entries.length
    ? entries.map(([n, q]) => `<div class="barrow"><span>${esc(n)}</span><div class="bar"><i style="width:${Number(q) / max * 100}%"></i></div><b>${Number(q)}</b></div>`).join('')
    : '<div class="empty">Feche uma mesa para começar a gerar relatórios.</div>';

  document.getElementById('drinks').innerHTML = drinks.length
    ? drinks.map(d => `<div class="product"><div><b>${esc(d.nome)}</b><small>${Number(d.total_unidades || 0)} vendidos</small></div><b>${money(d.faturamento)}</b></div>`).join('')
    : '<div class="empty">Nenhuma bebida vendida ainda.</div>';
}

document.getElementById('de').onchange = document.getElementById('ate').onchange = renderReports;
