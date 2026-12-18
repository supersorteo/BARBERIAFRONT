import { ChangeDetectorRef, Component, Input, OnInit } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AlertService } from '../../shared/alert.service';

interface ClaveApi {
  id: number;
  nombre: string;
  prefijo: string;
  activa: boolean;
  creadaAt: string;
  ultimoUsoAt: string | null;
  revocadaAt: string | null;
}

@Component({
  selector: 'app-integraciones',
  standalone: true,
  imports: [FormsModule, DatePipe],
  templateUrl: './integraciones.component.html',
  styleUrls: ['./integraciones.component.css']
})
export class IntegracionesComponent implements OnInit {
  @Input({ required: true }) tenantId = '';

  readonly urlDocs = `${environment.apiBase.replace(/\/api\/v1\/?$/, '')}/api/public/docs`;

  claves: ClaveApi[] = [];
  nombre = '';
  ocupado = false;
  valorNuevo = '';
  copiada = false;

  constructor(private http: HttpClient, private alert: AlertService, private cdr: ChangeDetectorRef) {}

  private get base(): string { return `${environment.apiBase}/integraciones/${encodeURIComponent(this.tenantId)}/claves`; }

  ngOnInit() { this.cargar(); }

  get activas(): number { return this.claves.filter(c => c.activa).length; }

  crear() {
    const nombre = this.nombre.trim();
    if (!nombre || this.ocupado) return;
    this.ocupado = true;
    this.http.post<{ clave: ClaveApi; valor: string }>(this.base, { nombre }).subscribe({
      next: r => {
        this.valorNuevo = r.valor;
        this.copiada = false;
        this.nombre = '';
        this.ocupado = false;
        this.cargar();
      },
      error: (e: HttpErrorResponse) => this.fallo(e)
    });
  }

  copiar() {
    navigator.clipboard.writeText(this.valorNuevo).then(() => { this.copiada = true; this.cdr.detectChanges(); });
  }

  cerrarValor() {
    this.valorNuevo = '';
    this.copiada = false;
  }

  async revocar(c: ClaveApi) {
    const ok = await this.alert.confirm({
      title: 'Revocar clave',
      html: `Los sistemas que usen «${this.escapar(c.nombre)}» dejarán de funcionar de inmediato. No se puede deshacer.`,
      confirmText: 'Revocar'
    });
    if (!ok) return;
    this.ocupado = true;
    this.http.delete(`${this.base}/${c.id}`).subscribe({
      next: () => { this.ocupado = false; this.cargar(); },
      error: (e: HttpErrorResponse) => this.fallo(e)
    });
  }

  private escapar(texto: string): string {
    return texto.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
  }

  private cargar() {
    this.http.get<ClaveApi[]>(this.base).subscribe({
      next: r => { this.claves = r; this.cdr.detectChanges(); },
      error: (e: HttpErrorResponse) => this.fallo(e)
    });
  }

  private fallo(e: HttpErrorResponse) {
    this.ocupado = false;
    this.alert.error('No se pudo completar', e.error?.error || e.error?.message || 'Probá de nuevo en un momento');
    this.cdr.detectChanges();
  }
}
