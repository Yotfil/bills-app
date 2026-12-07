import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MoneyInput } from './MoneyInput';
import { DecimalInput } from './DecimalInput';

const paste = (text: string) => ({ clipboardData: { getData: () => text } });

describe('MoneyInput', () => {
  it('pegar un monto con decimales no lo multiplica por 100', () => {
    const onChange = vi.fn();
    render(<MoneyInput value="" onChange={onChange} />);
    fireEvent.paste(screen.getByRole('textbox'), paste('$ 45.000,00'));
    expect(onChange).toHaveBeenCalledWith('45000');
  });

  it('pegar un texto sin número no borra lo escrito', () => {
    const onChange = vi.fn();
    render(<MoneyInput value="1650" onChange={onChange} />);
    fireEvent.paste(screen.getByRole('textbox'), paste('hola'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('al escribir, los puntos siguen siendo de miles', () => {
    const onChange = vi.fn();
    render(<MoneyInput value="1650" onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '1.6500' } });
    expect(onChange).toHaveBeenCalledWith('16500');
  });
});

describe('DecimalInput', () => {
  it('pegar un monto con punto de miles lo conserva entero', () => {
    const onChange = vi.fn();
    render(<DecimalInput value="" onChange={onChange} />);
    fireEvent.paste(screen.getByRole('textbox'), paste('1.250,00'));
    expect(onChange).toHaveBeenCalledWith('1250');
  });

  it('al escribir, la coma es el separador decimal', () => {
    const onChange = vi.fn();
    render(<DecimalInput value="12" onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '12,5' } });
    expect(onChange).toHaveBeenCalledWith('12.5');
  });
});
