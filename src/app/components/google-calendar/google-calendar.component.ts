import { ChangeDetectorRef, Component, Input, OnInit } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AlertService } from '../../shared/alert.service';

@Component({
  selector: 'app-google-calendar',
  standalone: true,
  templateUrl: './google-calendar.component.html',
  styleUrls: ['./google-calendar.component.css']
})
export class GoogleCalendarComponent implements OnInit {
  @Input({ required: true }) tenantId = '';

  disponible = false;
  conectado = false;
  ocupado = false;

  constructor(
    private http: HttpClient,
    private route: ActivatedRoute,
    private router: Router,
    private alert: AlertService,
    private cdr: ChangeDetectorRef
  ) {}

  private get base(): string { return `${environment.apiBase}/google/${encodeURIComponent(this.tenantId)}`; }

  ngOnInit() {
    const params = this.route.snapshot.queryParamMap;
    const codigo = params.get('google_code');
    const state = params.get('google_state');
    const resultado = params.get('google');
    if (codigo || resultado) {
      this.router.navigate([], {
        queryParams: { google_code: null, google_state: null, google: null },
        queryParamsHandling: 'merge', replaceUrl: true
      });
    }
    if (resultado === 'cancelado') this.alert.error('No se conectó Google Calendar', 'Cancelaste la autorización');
    if (codigo && state) this.conectar(codigo, state);
    else this.cargar();
  }

  autorizar() {
    this.ocupado = true;
    this.http.post<{ url: string }>(`${this.base}/autorizacion`, null).subscribe({
      next: r => window.location.assign(r.url),
      error: (e: HttpErrorResponse) => this.fallo(e)
    });
  }

  desconectar() {
    this.ocupado = true;
    this.http.delete(`${this.base}/conexion`).subscribe({
      next: () => { this.ocupado = false; this.cargar(); },
      error: (e: HttpErrorResponse) => this.fallo(e)
    });
  }

  private conectar(codigo: string, state: string) {
    this.ocupado = true;
    this.http.post(`${this.base}/conexion`, { codigo, state }).subscribe({
      next: () => { this.ocupado = false; this.alert.success('Google Calendar conectado'); this.cargar(); },
      error: (e: HttpErrorResponse) => { this.fallo(e); this.cargar(); }
    });
  }

  private cargar() {
    this.http.get<{ disponible: boolean; conectado: boolean }>(this.base).subscribe({
      next: r => { this.disponible = r.disponible; this.conectado = r.conectado; this.cdr.detectChanges(); },
      error: () => {}
    });
  }

  private fallo(e: HttpErrorResponse) {
    this.ocupado = false;
    this.alert.error('No se pudo completar', e.error?.message || 'Probá de nuevo en un momento');
    this.cdr.detectChanges();
  }
}
