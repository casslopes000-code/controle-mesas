// Carregado no <head> para aplicar o tema antes de a tela aparecer. O escuro é o padrão.
try { document.documentElement.dataset.tema = localStorage.getItem('tema') || 'escuro'; } catch {}
document.addEventListener('DOMContentLoaded', () => {
  const raiz = document.documentElement;
  const botao = document.getElementById('tema');
  // Desenhos no lugar dos emojis, para as cores serem escolhidas no CSS.
  const icone = (classe, desenho) => `<svg class="${classe}" viewBox="0 0 24 24" aria-hidden="true">${desenho}</svg>`;
  const sol = icone('sol', '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>');
  const lua = icone('lua', '<path d="M20 14.5A8.5 8.5 0 0 1 9.500 4a8.5 8.5 0 1 0 10.500 10.500z"/>');
  const rotular = () => (botao.innerHTML = raiz.dataset.tema === 'claro' ? `${lua} Escuro` : `${sol} Claro`);
  botao.onclick = () => {
    raiz.dataset.tema = raiz.dataset.tema === 'claro' ? 'escuro' : 'claro';
    try { localStorage.setItem('tema', raiz.dataset.tema); } catch {}
    rotular();
  };
  rotular();
});
