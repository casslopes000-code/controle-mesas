// Carregado no <head> para aplicar o tema antes de a tela aparecer. O escuro é o padrão.
try { document.documentElement.dataset.tema = localStorage.getItem('tema') || 'escuro'; } catch {}
document.addEventListener('DOMContentLoaded', () => {
  const raiz = document.documentElement;
  const botao = document.getElementById('tema');
  const rotular = () => (botao.textContent = raiz.dataset.tema === 'claro' ? '🌙 Escuro' : '☀️ Claro');
  botao.onclick = () => {
    raiz.dataset.tema = raiz.dataset.tema === 'claro' ? 'escuro' : 'claro';
    try { localStorage.setItem('tema', raiz.dataset.tema); } catch {}
    rotular();
  };
  rotular();
});
