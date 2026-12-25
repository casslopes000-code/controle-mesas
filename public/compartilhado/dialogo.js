// Janelas do app, no lugar de alert/confirm/prompt do navegador.
// Devolve os valores dos campos ao confirmar, ou null ao cancelar.
function dialogo({ titulo, texto = '', campos = [], ok = 'OK', cancelar = 'Cancelar', perigo = false }) {
  const d = document.createElement('dialog');
  d.className = 'janela';
  d.innerHTML = `<form method="dialog"><h3>${esc(titulo)}</h3>${texto ? `<p>${esc(texto)}</p>` : ''}${campos.map(c =>
    `<label class="field">${esc(c.rotulo)}<input name="${esc(c.nome)}" value="${esc(c.valor ?? '')}" type="${c.tipo || 'text'}" ${c.tipo === 'number' ? `min="0" step="${c.passo || 1}"` : ''} required></label>`
  ).join('')}<div class="acoes">${cancelar ? `<button type="button" class="secondary">${esc(cancelar)}</button>` : ''}<button value="ok" class="${perigo ? 'danger' : ''}">${esc(ok)}</button></div></form>`;
  document.body.append(d);
  d.querySelector('button[type=button]')?.addEventListener('click', () => d.close());
  return new Promise(resolve => {
    d.addEventListener('close', () => {
      resolve(d.returnValue === 'ok' ? Object.fromEntries(new FormData(d.querySelector('form'))) : null);
      d.remove();
    });
    d.showModal();
  });
}

const aviso = (titulo, texto) => dialogo({ titulo, texto, cancelar: '' });
