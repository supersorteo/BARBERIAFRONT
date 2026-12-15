import { enlaceWhatsapp, textoRecordatorio } from './whatsapp';

describe('enlaceWhatsapp', () => {
  const uy = { prefijo: '598', digitos: 8 };
  const ar = { prefijo: '549', digitos: 10 };

  it('no repite el prefijo cuando el teléfono ya lo trae con +', () => {
    expect(enlaceWhatsapp('+59896123456', '', uy)).toBe('whatsapp://send?phone=59896123456');
  });

  it('no repite el prefijo cuando lo trae sin +', () => {
    expect(enlaceWhatsapp('59896123456', '', uy)).toBe('whatsapp://send?phone=59896123456');
  });

  it('agrega el prefijo a un número local', () => {
    expect(enlaceWhatsapp('96 123 456', '', uy)).toBe('whatsapp://send?phone=59896123456');
  });

  it('usa el prefijo del país del negocio', () => {
    expect(enlaceWhatsapp('11 1234 5678', '', ar)).toBe('whatsapp://send?phone=5491112345678');
  });

  it('deja intacto un número de otro país ya completo', () => {
    expect(enlaceWhatsapp('+5491112345678', '', uy)).toBe('whatsapp://send?phone=5491112345678');
  });

  it('codifica el mensaje', () => {
    expect(enlaceWhatsapp('+59896123456', 'Hola, ¿qué tal?', uy))
      .toBe('whatsapp://send?phone=59896123456&text=Hola%2C%20%C2%BFqu%C3%A9%20tal%3F');
  });

  it('devuelve vacío sin teléfono', () => {
    expect(enlaceWhatsapp('', 'x', uy)).toBe('');
    expect(enlaceWhatsapp(undefined, 'x', uy)).toBe('');
    expect(enlaceWhatsapp('abc', 'x', uy)).toBe('');
  });
});

describe('textoRecordatorio', () => {
  it('incluye el barbero y la fecha en formato día/mes/año', () => {
    expect(textoRecordatorio({ paciente: 'Juan', negocio: 'El Corte', fecha: '2026-12-19', hora: '10:30', barbero: 'Pedro' }))
      .toBe('Hola Juan, te recordamos tu turno en El Corte el 19/12/2026 a las 10:30 con Pedro. ¡Te esperamos!');
  });

  it('omite al barbero si no se conoce', () => {
    expect(textoRecordatorio({ paciente: 'Juan', negocio: 'El Corte', fecha: '2026-12-19', hora: '10:30', barbero: '—' }))
      .toBe('Hola Juan, te recordamos tu turno en El Corte el 19/12/2026 a las 10:30. ¡Te esperamos!');
  });
});
