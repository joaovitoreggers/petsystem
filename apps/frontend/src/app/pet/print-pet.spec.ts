import { printPetDocument } from './print-pet';

describe('printPetDocument', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"><div id="doc">PET-1 <span data-printed-at></span></div></div>';
    window.print = jest.fn();
  });

  it('imprime uma cópia solta no body e limpa depois', async () => {
    await printPetDocument(document.getElementById('doc'));

    const copy = document.querySelector('body > .pet-print-root');
    expect(copy?.textContent).toContain('PET-1');
    expect(copy?.querySelector('[data-printed-at]')?.textContent).toMatch(/\d{2}\/\d{2}\/\d{2}/);
    expect(document.body.classList.contains('pet-detail-printing')).toBe(true);
    expect(window.print).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('.pet-print-root')).toBeNull();
    expect(document.body.classList.contains('pet-detail-printing')).toBe(false);
  });

  it('não acumula cópias se a impressão anterior não avisou que terminou', async () => {
    const source = document.getElementById('doc');
    await printPetDocument(source);
    await printPetDocument(source);
    expect(document.querySelectorAll('.pet-print-root')).toHaveLength(1);
    window.dispatchEvent(new Event('afterprint'));
  });
});
