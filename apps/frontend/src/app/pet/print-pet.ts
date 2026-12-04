/**
 * Imprime só o documento da PET.
 *
 * O documento é copiado para um filho direto do <body> e o resto da página é
 * retirado da impressão (ver styles.scss). Imprimir no lugar onde ele fica,
 * dentro do aplicativo ou de um diálogo, não pagina: o navegador corta ou
 * repete a primeira folha por cima das seguintes.
 */
export async function printPetDocument(source: Element | null): Promise<void> {
  if (!source) return;
  document.querySelectorAll('body > .pet-print-root').forEach((old) => old.remove());

  const copy = source.cloneNode(true) as HTMLElement;
  copy.classList.add('pet-print-root');
  const printedAt = copy.querySelector('[data-printed-at]');
  if (printedAt) {
    printedAt.textContent = new Date()
      .toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
      .replace(',', '');
  }
  document.body.appendChild(copy);
  document.body.classList.add('pet-detail-printing');

  const cleanup = () => {
    copy.remove();
    document.body.classList.remove('pet-detail-printing');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  // Logotipo e foto precisam estar decodificados, senão saem em branco.
  await Promise.all(Array.from(copy.querySelectorAll('img'), (img) => img.decode?.().catch(() => undefined)));
  window.print();
}
