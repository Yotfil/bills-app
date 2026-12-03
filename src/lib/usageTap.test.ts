import { describe, it, expect } from 'vitest';
import { tapId } from './usageTap';

function el(html: string, selector: string): Element {
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.querySelector(selector)!;
}

describe('tapId', () => {
  it('usa el nombre de data-track del elemento o de un ancestro', () => {
    expect(tapId(el('<button data-track="fijo_pagar"><span>Pagar</span></button>', 'span'))).toBe(
      'fijo_pagar',
    );
  });

  it('en un enlace usa su ruta, sin ids ni query', () => {
    expect(tapId(el('<a href="/mas/cuentas/aB3xK9pQ2LmN7vRt/movimientos?x=1">Ver</a>', 'a'))).toBe(
      'link:/mas/cuentas/:id/movimientos',
    );
  });

  it('nunca devuelve el texto de un botón sin marcar (puede traer concepto y monto)', () => {
    expect(tapId(el('<button><b>Café Juan Valdez</b> $9.500</button>', 'b'))).toBe('btn:?');
  });

  it('distingue el botón de enviar de un formulario aunque no esté marcado', () => {
    expect(tapId(el('<button type="submit">Guardar</button>', 'button'))).toBe('btn:submit');
  });

  it('ignora toques fuera de elementos interactivos', () => {
    expect(tapId(el('<p>texto</p>', 'p'))).toBeNull();
    expect(tapId(null)).toBeNull();
  });
});
