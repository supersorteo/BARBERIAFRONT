import { ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AlertService } from '../../shared/alert.service';
import { AyudaAdminComponent } from '../ayuda-admin/ayuda-admin.component';

const BASE = environment.apiBase.replace('/api/v1', '') + '/api/superadmin/ayuda';
const MAX_BYTES = 5 * 1024 * 1024;

interface Asistente { nombre: string; saludo: string; icono?: string | null; }
interface Documento { id: number; nombre: string; trozos: number; actualizadoEn: string; }

@Component({
  selector: 'app-conocimiento-admin',
  standalone: true,
  imports: [DatePipe, AyudaAdminComponent],
  templateUrl: './conocimiento-admin.component.html',
  styleUrls: ['./conocimiento-admin.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ConocimientoAdminComponent {
  private readonly http = inject(HttpClient);
  private readonly alert = inject(AlertService);

  readonly documentos = signal<Documento[]>([]);
  readonly cargando = signal(true);
  readonly subiendo = signal(false);
  readonly error = signal('');
  readonly aviso = signal('');
  readonly version = signal(0);
  readonly asistente = signal<Asistente>({ nombre: 'Don Fígaro', saludo: '' });
  readonly cambiandoIcono = signal(false);
  readonly icono = computed(() => this.asistente().icono || '/icons/figaro-avatar-v2.webp');
  readonly conPersonalidad = computed(() => this.documentos().some(d => d.nombre.startsWith('personalidad.')));
  private readonly chat = viewChild.required(AyudaAdminComponent);

  constructor() {
    this.cargar();
  }

  probar() {
    this.chat().abierto.set(true);
  }

  async subirIcono(input: HTMLInputElement) {
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo || this.cambiandoIcono()) return;
    this.error.set('');
    this.aviso.set('');
    this.cambiandoIcono.set(true);
    const datos = new FormData();
    try {
      datos.append('archivo', await recortar(archivo), 'icono');
    } catch {
      this.cambiandoIcono.set(false);
      this.error.set('No se pudo leer la imagen. Probá con un PNG o JPG.');
      return;
    }
    this.guardarIcono(this.http.post<Asistente>(`${BASE}/icono`, datos), 'Listo: el icono nuevo ya se usa en todos los chats.');
  }

  async restaurarIcono() {
    const confirmado = await this.alert.confirm({
      title: 'Volver al icono original',
      html: 'Se va a quitar la imagen que subiste.',
      confirmText: 'Restaurar',
      danger: false
    });
    if (!confirmado) return;
    this.cambiandoIcono.set(true);
    this.guardarIcono(this.http.delete<Asistente>(`${BASE}/icono`), 'Volviste al icono original.');
  }

  private guardarIcono(pedido: Observable<Asistente>, mensaje: string) {
    pedido.subscribe({
      next: a => {
        this.asistente.set(a);
        this.cambiandoIcono.set(false);
        this.aviso.set(mensaje);
        this.version.update(v => v + 1);
      },
      error: (e: HttpErrorResponse) => { this.cambiandoIcono.set(false); this.fallo(e); }
    });
  }

  cargar() {
    this.http.get<Asistente>(`${BASE}/asistente`).subscribe({ next: a => this.asistente.set(a), error: () => {} });
    this.http.get<Documento[]>(`${BASE}/documentos`).subscribe({
      next: d => { this.documentos.set(d); this.cargando.set(false); },
      error: (e: HttpErrorResponse) => { this.fallo(e); this.cargando.set(false); }
    });
  }

  async subir(input: HTMLInputElement) {
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo || this.subiendo()) return;
    this.error.set('');
    this.aviso.set('');
    if (archivo.size > MAX_BYTES) {
      this.error.set('El archivo supera los 5 MB.');
      return;
    }
    const existe = this.documentos().some(d => d.nombre === archivo.name);
    if (existe && !await this.alert.confirm({
      title: 'Reemplazar documento',
      html: `Ya existe <strong>${escapar(archivo.name)}</strong>. Se va a reemplazar por el nuevo.`,
      confirmText: 'Reemplazar',
      danger: false
    })) return;

    const datos = new FormData();
    datos.append('archivo', archivo);
    this.subiendo.set(true);
    this.http.post<Documento>(`${BASE}/documentos`, datos).subscribe({
      next: d => {
        this.subiendo.set(false);
        this.aviso.set(`Listo: se guardó "${d.nombre}".`);
        this.cambio();
      },
      error: (e: HttpErrorResponse) => { this.subiendo.set(false); this.fallo(e); }
    });
  }

  async borrar(documento: Documento) {
    const confirmado = await this.alert.confirm({
      title: 'Borrar documento',
      html: `Don Fígaro dejará de usar <strong>${escapar(documento.nombre)}</strong>.`,
      confirmText: 'Borrar'
    });
    if (!confirmado) return;
    this.error.set('');
    this.aviso.set('');
    this.http.delete(`${BASE}/documentos/${documento.id}`).subscribe({
      next: () => this.cambio(),
      error: (e: HttpErrorResponse) => this.fallo(e)
    });
  }

  private cambio() {
    this.version.update(v => v + 1);
    this.cargar();
  }

  private fallo(e: HttpErrorResponse) {
    this.error.set(e.error?.error || 'No se pudo completar la acción. Probá de nuevo.');
  }
}

// Cuadrado y chico: así el icono pesa poco en cada chat
async function recortar(archivo: File): Promise<Blob> {
  const imagen = archivo.type === 'image/svg+xml' ? await dibujarSvg(archivo) : await createImageBitmap(archivo);
  const lado = Math.min(imagen.width, imagen.height);
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = 256;
  lienzo.getContext('2d')!.drawImage(imagen, (imagen.width - lado) / 2, (imagen.height - lado) / 2, lado, lado, 0, 0, 256, 256);
  return new Promise((ok, mal) => lienzo.toBlob(b => b ? ok(b) : mal(), 'image/webp', 0.9));
}

// Se convierte a imagen acá: al backend nunca llega un SVG, que puede traer código
async function dibujarSvg(archivo: File): Promise<HTMLImageElement> {
  const svg = new DOMParser().parseFromString(await archivo.text(), 'image/svg+xml').documentElement;
  const [, , ancho, alto] = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  // Con medidas chicas o sin ellas saldría borroso o vacío
  if (ancho > 0 && alto > 0) {
    const escala = 512 / Math.min(ancho, alto);
    svg.setAttribute('width', String(ancho * escala));
    svg.setAttribute('height', String(alto * escala));
  }
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const imagen = new Image();
    imagen.src = url;
    await imagen.decode();
    return imagen;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function escapar(texto: string): string {
  return texto.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}
