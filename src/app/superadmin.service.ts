import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../environments/environment';
import { HorarioNegocioDia } from './negocio.service';

const BASE = environment.apiBase.replace('/api/v1', '') + '/api/superadmin';
const BASE_V1 = environment.apiBase.replace('/api/v1', '') + '/api/v1';

export interface TenantResumen { slug: string; nombre: string; activo: boolean; adminUsername: string; fechaRegistro: string | null; fechaVencimientoSuscripcion: string | null; planTipo: string | null; }
export interface DemoBarbero { id: number; nombre: string; especialidad: string | null; foto: string | null; activo: boolean; horarios: { diaSemana: number; horaInicio: string; horaFin: string }[]; }
export interface DemoServicio { id: number; nombre: string; descripcion: string | null; precio: number; duracionMinutos: number | null; emoji: string | null; categoria: string | null; imagenUrl: string | null; imagenUrl2: string | null; imagenUrl3: string | null; activo: boolean; }
export interface DemoGaleria { id: number; titulo: string; descripcion: string | null; imagenUrl: string | null; categoria: string | null; servicioId: number | null; activo: boolean; }
export interface DemoCategoria { id: number; nombre: string; emoji: string | null; imagenUrl: string | null; orden: number; activo: boolean; }
export interface Resumen { totalTenants: number; tenantActivos: number; totalAdmins: number; codigosDisponibles: number; }
export type TipoCodigo = 'PLAN_TRIAL' | 'PLAN_EMPRENDEDOR' | 'PLAN_PROFESIONAL';
export interface CodigoItem { codigo: string; tipo: TipoCodigo | null; usado: boolean; usadoPorUsername: string | null; usadoAt: string | null; fechaVencimiento: string | null; creadoAt: string; }
export interface PlanPrecio { tipo: TipoCodigo; precioUsd: number; precioUyu: number; precioArs: number; }
export interface TasaCambio { tasaUyu: number; tasaArs: number; actualizadoEn: string; }
export interface DemoConfig {
  tenantId?: string;
  nombre: string | null;
  tagline: string | null;
  heroTitulo1: string | null;
  heroTitulo2: string | null;
  heroDesc: string | null;
  footerDesc: string | null;
  direccion: string | null;
  telefono: string | null;
  email: string | null;
  whatsapp: string | null;
  instagramHandle: string | null;
  timeZone: string | null;
  colorPrimario: string | null;
  colorFondo: string | null;
  colorTexto: string | null;
  logoUrl: string | null;
  heroBgUrl: string | null;
  moneda: string | null;
  paisCodigo: string | null;
  horario1: string | null;
  horario2: string | null;
  horario3: string | null;
}

export interface PagoAdmin {
  referencia: string;
  creadoAt: string;
  proveedor: string;
  plan: string;
  monto: number;
  moneda: string;
  estado: string;
  email: string | null;
  tenantId: string | null;
  codigo: string | null;
}

@Injectable({ providedIn: 'root' })
export class SuperAdminService {
  constructor(private http: HttpClient) {}

  getResumen(): Observable<Resumen> {
    return this.http.get<Resumen>(`${BASE}/resumen`);
  }

  getTenants(): Observable<TenantResumen[]> {
    return this.http.get<TenantResumen[]>(`${BASE}/tenants`);
  }

  toggleTenant(slug: string): Observable<{ activo: boolean; slug: string }> {
    return this.http.patch<{ activo: boolean; slug: string }>(`${BASE}/tenants/${slug}/toggle`, {});
  }

  getPagos(email: string): Observable<PagoAdmin[]> {
    return this.http.get<PagoAdmin[]>(`${BASE}/pagos`, { params: email ? { email } : {} });
  }

  getCodigos(): Observable<CodigoItem[]> {
    return this.http.get<CodigoItem[]>(`${BASE}/codigos`);
  }

  generarCodigos(cantidad: number, tipo: string): Observable<{ codigo: string; tipo: string; creadoAt: string }[]> {
    return this.http.post<{ codigo: string; tipo: string; creadoAt: string }[]>(`${BASE}/codigos/generar`, { cantidad, tipo });
  }

  getPlanPrecios(): Observable<PlanPrecio[]> {
    return this.http.get<PlanPrecio[]>(`${BASE}/plan-precios`);
  }

  updatePlanPrecio(tipo: TipoCodigo, precios: Partial<Pick<PlanPrecio, 'precioUsd' | 'precioUyu' | 'precioArs'>>): Observable<PlanPrecio> {
    return this.http.put<PlanPrecio>(`${BASE}/plan-precios/${tipo}`, precios);
  }

  eliminarCodigosLegacy(): Observable<{ eliminados: number }> {
    return this.http.delete<{ eliminados: number }>(`${BASE}/codigos/legacy`);
  }

  generarCodigoRenovacion(slug: string, planTipo: string): Observable<{ codigo: string; tipo: string; vence: string }> {
    return this.http.post<{ codigo: string; tipo: string; vence: string }>(`${BASE}/tenants/${slug}/codigo-renovacion`, { planTipo });
  }

  eliminarCodigo(codigo: string): Observable<{ eliminado: string }> {
    return this.http.delete<{ eliminado: string }>(`${BASE}/codigos/${codigo}`);
  }

  eliminarTenant(slug: string): Observable<{ eliminado: string }> {
    return this.http.delete<{ eliminado: string }>(`${BASE}/tenants/${slug}`);
  }

  resetPassword(slug: string, password?: string): Observable<{ username: string; password: string }> {
    const body = password ? { password } : {};
    return this.http.patch<{ username: string; password: string }>(`${BASE}/tenants/${slug}/reset-password`, body);
  }

  actualizarSuscripcion(slug: string, fechaVencimiento: string, tipoPlan: TipoCodigo, fechaRegistro?: string): Observable<TenantResumen> {
    return this.http.patch<TenantResumen>(`${BASE}/tenants/${slug}/suscripcion`, { fechaVencimiento, tipoPlan, fechaRegistro });
  }

  resetDemo(): Observable<{ reset: boolean }> {
    return this.http.post<{ reset: boolean }>(`${BASE}/tenants/barberia-demo/reset`, {});
  }

  getDemoBarberos(): Observable<DemoBarbero[]> {
    return this.http.get<DemoBarbero[]>(`${BASE}/tenants/barberia-demo/barberos`);
  }

  crearDemoBarbero(nombre: string, especialidad: string, password: string, imagenUrl?: string): Observable<{ id: number; nombre: string; username: string }> {
    const body: Record<string, unknown> = { nombre, especialidad, password };
    if (imagenUrl) body['imagenUrl'] = imagenUrl;
    return this.http.post<{ id: number; nombre: string; username: string }>(`${BASE}/tenants/barberia-demo/barberos`, body);
  }

  actualizarDemoBarbero(id: number, datos: Partial<Pick<DemoBarbero, 'nombre' | 'especialidad' | 'activo' | 'foto'>>): Observable<DemoBarbero> {
    return this.http.put<DemoBarbero>(`${BASE}/tenants/barberia-demo/barberos/${id}`, datos);
  }

  eliminarDemoBarbero(id: number): Observable<{ eliminado: number }> {
    return this.http.delete<{ eliminado: number }>(`${BASE}/tenants/barberia-demo/barberos/${id}`);
  }

  guardarHorarioDemoBarbero(barberoId: number, dia: number, horaInicio: string, horaFin: string): Observable<{ id: number; barberoId: number; diaSemana: number; horaInicio: string; horaFin: string }> {
    return this.http.put<any>(`${BASE}/tenants/barberia-demo/barberos/${barberoId}/horarios/${dia}`, { horaInicio, horaFin });
  }

  eliminarHorarioDemoBarbero(barberoId: number, dia: number): Observable<{ eliminado: number }> {
    return this.http.delete<{ eliminado: number }>(`${BASE}/tenants/barberia-demo/barberos/${barberoId}/horarios/${dia}`);
  }

  resetPasswordDemoBarbero(barberoId: number, password: string): Observable<{ username: string; updated: boolean }> {
    return this.http.patch<{ username: string; updated: boolean }>(`${BASE}/tenants/barberia-demo/barberos/${barberoId}/reset-password`, { password });
  }

  uploadDemoImagen(file: File): Observable<{ url: string }> {
    const fd = new FormData();
    fd.append('file', file);
    return this.http.post<{ url: string }>(`${environment.apiBase}/upload/barberia-demo`, fd);
  }

  getDemoServicios(): Observable<DemoServicio[]> {
    return this.http.get<DemoServicio[]>(`${BASE}/tenants/barberia-demo/servicios`);
  }

  crearDemoServicio(datos: Partial<DemoServicio>): Observable<DemoServicio> {
    return this.http.post<DemoServicio>(`${BASE}/tenants/barberia-demo/servicios`, datos);
  }

  actualizarDemoServicio(id: number, datos: Partial<DemoServicio>): Observable<DemoServicio> {
    return this.http.put<DemoServicio>(`${BASE}/tenants/barberia-demo/servicios/${id}`, datos);
  }

  eliminarDemoServicio(id: number): Observable<{ eliminado: number }> {
    return this.http.delete<{ eliminado: number }>(`${BASE}/tenants/barberia-demo/servicios/${id}`);
  }

  getDemoGaleria(): Observable<DemoGaleria[]> {
    return this.http.get<DemoGaleria[]>(`${BASE}/tenants/barberia-demo/galeria`);
  }

  crearDemoGaleria(datos: Partial<DemoGaleria>): Observable<DemoGaleria> {
    return this.http.post<DemoGaleria>(`${BASE}/tenants/barberia-demo/galeria`, datos);
  }

  actualizarDemoGaleria(id: number, datos: Partial<DemoGaleria>): Observable<DemoGaleria> {
    return this.http.put<DemoGaleria>(`${BASE}/tenants/barberia-demo/galeria/${id}`, datos);
  }

  eliminarDemoGaleria(id: number): Observable<{ eliminado: number }> {
    return this.http.delete<{ eliminado: number }>(`${BASE}/tenants/barberia-demo/galeria/${id}`);
  }

  getdemoCategorias(): Observable<DemoCategoria[]> {
    return this.http.get<DemoCategoria[]>(`${BASE}/tenants/barberia-demo/categorias`);
  }

  crearDemoCategoria(datos: Partial<DemoCategoria>): Observable<DemoCategoria> {
    return this.http.post<DemoCategoria>(`${BASE}/tenants/barberia-demo/categorias`, datos);
  }

  actualizarDemoCategoria(id: number, datos: Partial<DemoCategoria>): Observable<DemoCategoria> {
    return this.http.put<DemoCategoria>(`${BASE}/tenants/barberia-demo/categorias/${id}`, datos);
  }

  eliminarDemoCategoria(id: number): Observable<{ eliminado: number }> {
    return this.http.delete<{ eliminado: number }>(`${BASE}/tenants/barberia-demo/categorias/${id}`);
  }

  getTasasCambio(): Observable<TasaCambio> {
    return this.http.get<TasaCambio>(`${BASE_V1}/tasas-cambio`);
  }

  putTasasCambio(tasaUyu: number, tasaArs: number): Observable<void> {
    return this.http.put<void>(`${BASE_V1}/superadmin/tasas-cambio`, { tasaUyu, tasaArs });
  }

  actualizarTasasCambioDesdeApi(): Observable<TasaCambio> {
    return this.http.post<TasaCambio>(`${BASE_V1}/superadmin/tasas-cambio/actualizar`, {});
  }

  getDemoConfig(): Observable<DemoConfig> {
    return this.http.get<DemoConfig>(`${BASE}/tenants/barberia-demo/config`);
  }

  updateDemoConfig(datos: Partial<DemoConfig>): Observable<DemoConfig> {
    return this.http.put<DemoConfig>(`${BASE}/tenants/barberia-demo/config`, datos);
  }

  getDemoHorarioNegocio(): Observable<HorarioNegocioDia[]> {
    return this.http.get<HorarioNegocioDia[]>(`${BASE_V1}/config/barberia-demo/horario-negocio`);
  }

  setDemoHorarioNegocio(dias: HorarioNegocioDia[]): Observable<HorarioNegocioDia[]> {
    return this.http.put<HorarioNegocioDia[]>(`${BASE_V1}/config/barberia-demo/horario-negocio`, dias);
  }
}
