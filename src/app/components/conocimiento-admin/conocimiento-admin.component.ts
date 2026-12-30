import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AlertService } from '../../shared/alert.service';
import { AyudaAdminComponent } from '../ayuda-admin/ayuda-admin.component';

const BASE = environment.apiBase.replace('/api/v1', '') + '/api/superadmin/ayuda';
const MAX_BYTES = 5 * 1024 * 1024;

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

  constructor() {
    this.cargar();
  }

  cargar() {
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

function escapar(texto: string): string {
  return texto.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}
