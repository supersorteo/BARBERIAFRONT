export interface PrefijoPais {
  prefijo: string;
  digitos: number;
}

export function enlaceWhatsapp(telefono: string | undefined | null, mensaje: string, pais: PrefijoPais): string {
  const digitos = (telefono ?? '').replace(/\D/g, '');
  if (!digitos) return '';
  // Los teléfonos se guardan con prefijo; solo se agrega si es un número local sin él
  const completo = digitos.length <= pais.digitos ? pais.prefijo + digitos : digitos;
  return `whatsapp://send?phone=${completo}` + (mensaje ? `&text=${encodeURIComponent(mensaje)}` : '');
}

export function textoRecordatorio(d: { paciente: string; negocio: string; fecha: string; hora: string; barbero?: string }): string {
  const [anio, mes, dia] = d.fecha.split('-');
  const fecha = anio && mes && dia ? `${dia}/${mes}/${anio}` : d.fecha;
  const con = d.barbero && d.barbero !== '—' ? ` con ${d.barbero}` : '';
  return `Hola ${d.paciente}, te recordamos tu turno en ${d.negocio} el ${fecha} a las ${d.hora}${con}. ¡Te esperamos!`;
}
