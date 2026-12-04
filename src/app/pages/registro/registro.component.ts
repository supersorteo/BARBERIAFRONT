import { Component, ChangeDetectorRef, OnInit } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { ActivacionModalComponent } from '../../components/activacion-modal/activacion-modal.component';
import { AuthService } from '../../auth.service';
import { TenantContextService } from '../../tenant-context.service';
import { BORRADOR_REGISTRO_KEY, CODIGO_PAGO_KEY, ESPERANDO_CODIGO_KEY } from '../../pago.service';
import { FEATURES_PLAN, etiquetaPlan } from '../../pagos-opciones';
import type { PlanTipo } from '../../pago.service';

interface RegistroResponse {
  slug: string;
  username: string;
  panelUrl: string;
  mensaje: string;
}

@Component({
  selector: 'app-registro',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ActivacionModalComponent],
  templateUrl: './registro.component.html',
  styleUrl: './registro.component.css'
})
export class RegistroComponent implements OnInit {
  vista: 'plan' | 'form' | 'exito' = 'plan';
  planPreseleccionado: 'EMPRENDEDOR' | 'PROFESIONAL' | null = null;
  readonly FEATURES_PLAN = FEATURES_PLAN;
  form = { nombreNegocio: '', adminNombre: '', email: '', username: '', password: '', confirmar: '', codigoInvitacion: '' };
  aceptaTerminos = false;
  slugPreview = '';
  loading = false;
  error = '';
  resultado: RegistroResponse | null = null;
  showPass    = false;
  showConfirm = false;
  contador    = 3;
  mostrarModalActivacion = false;
  codigoListo = false;
  esperandoCodigo = false;

  private readonly apiUrl = environment.apiBase.replace('/api/v1', '') + '/api/registro';

  tocado: Record<string, boolean> = {};

  marcarTocado(campo: string): void { this.tocado[campo] = true; }

  errorCampo(campo: string): string | null {
    if (!this.tocado[campo]) return null;
    switch (campo) {
      case 'nombreNegocio': {
        const v = this.form.nombreNegocio.trim();
        return !v || v.length < 2 || v.length > 60 ? 'Entre 2 y 60 caracteres.' : null;
      }
      case 'adminNombre': {
        const v = this.form.adminNombre.trim();
        return !v || v.length < 2 || v.length > 60 ? 'Entre 2 y 60 caracteres.' : null;
      }
      case 'email': {
        const v = this.form.email.trim();
        return !v || !/^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/.test(v)
          ? 'Email inválido (ej: juan@gmail.com).' : null;
      }
      case 'username': {
        const v = this.form.username;
        return !v || v.length < 3 || v.length > 30 || !/^[a-zA-Z0-9._-]+$/.test(v)
          ? '3-30 caracteres: letras, números, . _ -' : null;
      }
      case 'password':
        return !this.form.password || this.form.password.length < 8
          ? 'Mínimo 8 caracteres.' : null;
      case 'confirmar':
        return this.form.password && this.form.confirmar && this.form.password !== this.form.confirmar
          ? 'Las contraseñas no coinciden.' : null;
      default: return null;
    }
  }

  constructor(
    private http: HttpClient,
    private router: Router,
    private route: ActivatedRoute,
    private location: Location,
    private cdr: ChangeDetectorRef,
    private auth: AuthService,
    private tenantCtx: TenantContextService
  ) {
    this.restaurarPagoYBorrador();
  }

  ngOnInit(): void {
    const plan = this.route.snapshot.queryParams['plan'] as string | undefined;
    if (plan) {
      const stripped = plan.toUpperCase().replace('PLAN_', '');
      if (stripped === 'EMPRENDEDOR' || stripped === 'PROFESIONAL') {
        this.planPreseleccionado = stripped as 'EMPRENDEDOR' | 'PROFESIONAL';
        this.vista = 'form';
      }
    }
  }

  get planInicialParaModal(): string | null {
    if (!this.planPreseleccionado) return null;
    return this.planPreseleccionado === 'EMPRENDEDOR' ? 'PLAN_EMPRENDEDOR' : 'PLAN_PROFESIONAL';
  }

  get nombrePlanSeleccionado(): string {
    if (!this.planPreseleccionado) return '';
    const tipo: PlanTipo = this.planPreseleccionado === 'EMPRENDEDOR' ? 'PLAN_EMPRENDEDOR' : 'PLAN_PROFESIONAL';
    return etiquetaPlan(tipo);
  }

  get featuresPlanSeleccionado() {
    if (!this.planPreseleccionado) return null;
    const tipo: PlanTipo = this.planPreseleccionado === 'EMPRENDEDOR' ? 'PLAN_EMPRENDEDOR' : 'PLAN_PROFESIONAL';
    return this.FEATURES_PLAN[tipo];
  }

  elegirPlan(tipo: 'EMPRENDEDOR' | 'PROFESIONAL'): void {
    this.planPreseleccionado = tipo;
    this.vista = 'form';
  }

  volverAtras(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      this.router.navigate(['/']);
    }
  }

  guardarBorrador(): void {
    try {
      sessionStorage.setItem(BORRADOR_REGISTRO_KEY, JSON.stringify({
        nombreNegocio: this.form.nombreNegocio,
        adminNombre: this.form.adminNombre,
        username: this.form.username
      }));
    } catch { /* storage bloqueado */ }
  }

  private restaurarPagoYBorrador(): void {
    try {
      const codigo = sessionStorage.getItem(CODIGO_PAGO_KEY);
      if (codigo) {
        this.form.codigoInvitacion = codigo;
        this.codigoListo = true;
      }
      this.esperandoCodigo = !codigo && sessionStorage.getItem(ESPERANDO_CODIGO_KEY) === '1';
      this.mostrarModalActivacion = this.esperandoCodigo;
      const borrador = sessionStorage.getItem(BORRADOR_REGISTRO_KEY);
      if (borrador) {
        const d = JSON.parse(borrador);
        this.form.nombreNegocio = String(d?.nombreNegocio ?? '').slice(0, 60);
        this.form.adminNombre = String(d?.adminNombre ?? '').slice(0, 60);
        this.form.username = String(d?.username ?? '').slice(0, 30);
        this.onNombreChange();
      }
    } catch { /* storage bloqueado o borrador corrupto */ }
  }

  private limpiarPago(): void {
    try {
      sessionStorage.removeItem(CODIGO_PAGO_KEY);
      sessionStorage.removeItem(BORRADOR_REGISTRO_KEY);
      sessionStorage.removeItem(ESPERANDO_CODIGO_KEY);
    } catch { /* storage bloqueado */ }
  }

  get pasoInicialModal(): 'pais' | 'codigo' {
    return this.codigoListo || this.esperandoCodigo ? 'codigo' : 'pais';
  }

  get codigoInicialModal(): string {
    return this.codigoListo ? this.form.codigoInvitacion : '';
  }

  marcarEsperandoCodigo(): void {
    this.esperandoCodigo = true;
    try { sessionStorage.setItem(ESPERANDO_CODIGO_KEY, '1'); } catch { /* storage bloqueado */ }
  }

  cerrarModal(): void {
    this.mostrarModalActivacion = false;
    this.esperandoCodigo = false;
    try { sessionStorage.removeItem(ESPERANDO_CODIGO_KEY); } catch { /* storage bloqueado */ }
  }

  onNombreChange(): void {
    this.slugPreview = this.generarSlug(this.form.nombreNegocio);
  }

  private generarSlug(nombre: string): string {
    return nombre
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .substring(0, 40);
  }

  private validarSinCodigo(): string | null {
    const { nombreNegocio, adminNombre, email, username, password, confirmar } = this.form;
    if (!nombreNegocio.trim() || nombreNegocio.length < 2 || nombreNegocio.length > 60)
      return 'El nombre del negocio debe tener entre 2 y 60 caracteres.';
    if (!adminNombre.trim() || adminNombre.length < 2 || adminNombre.length > 60)
      return 'Tu nombre debe tener entre 2 y 60 caracteres.';
    if (!email.trim() || !/^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/.test(email.trim()))
      return 'Ingresá un email válido (ej: juan@gmail.com).';
    if (!username || username.length < 3 || username.length > 30 || !/^[a-zA-Z0-9._-]+$/.test(username))
      return 'El usuario debe tener 3-30 caracteres (letras, números, puntos, guiones, underscore).';
    if (!password || password.length < 8)
      return 'La contraseña debe tener al menos 8 caracteres.';
    if (password !== confirmar)
      return 'Las contraseñas no coinciden.';
    if (!this.aceptaTerminos)
      return 'Debés aceptar los Términos y Condiciones para continuar.';
    return null;
  }

  private validar(): string | null {
    if (!this.form.codigoInvitacion.trim())
      return 'Ingresá el código de activación para continuar.';
    return this.validarSinCodigo();
  }

  onClickRegistrar(): void {
    ['nombreNegocio', 'adminNombre', 'email', 'username', 'password', 'confirmar']
      .forEach(f => this.tocado[f] = true);
    const err = this.validarSinCodigo();
    if (err) {
      this.error = !this.aceptaTerminos ? err : '';
      return;
    }
    this.error = '';
    this.mostrarModalActivacion = true;
  }

  onCodigoConfirmado(codigo: string): void {
    this.cerrarModal();
    this.form.codigoInvitacion = codigo;
    const err = this.validarSinCodigo();
    if (err) {
      this.codigoListo = true;
      try { sessionStorage.setItem(CODIGO_PAGO_KEY, codigo); } catch { /* storage bloqueado */ }
      this.error = err;
      return;
    }
    this.submit();
  }

  private submit(): void {
    const err = this.validar();
    if (err) { this.error = err; return; }
    this.loading = true;
    this.error = '';
    this.http.post<RegistroResponse>(this.apiUrl, {
      nombreNegocio:    this.form.nombreNegocio,
      adminNombre:      this.form.adminNombre,
      email:            this.form.email,
      username:         this.form.username,
      password:         this.form.password,
      codigoInvitacion: this.form.codigoInvitacion
    }).subscribe({
      next: (res) => {
        this.limpiarPago();
        this.resultado = res;
        this.vista     = 'exito';
        this.loading   = false;
        this.contador  = 3;
        this.cdr.detectChanges();
        const tick = setInterval(() => {
          this.contador--;
          this.cdr.detectChanges();
          if (this.contador <= 0) { clearInterval(tick); this.irAMiBarberia(); }
        }, 1000);
      },
      error: (e) => {
        this.error   = e?.error?.message ?? e?.error?.error ?? 'Ocurrió un error. Intentá de nuevo.';
        if (e?.status === 403 && this.codigoListo) {
          this.limpiarPago();
          this.codigoListo = false;
          this.form.codigoInvitacion = '';
        }
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  get urlPublica(): string {
    return window.location.origin + '/' + (this.resultado?.slug ?? '');
  }

  irAMiBarberia(): void {
    if (this.loading) return;
    const slug = this.resultado!.slug;
    this.loading = true;
    this.cdr.detectChanges();
    this.auth.login(this.form.username, this.form.password, slug).subscribe({
      next: () => {
        this.limpiarPago();
        this.tenantCtx.setSlug(slug);
        this.router.navigate(['/', slug, 'admin'], { replaceUrl: true });
      },
      error: () => {
        this.auth.logout();
        try { localStorage.setItem('lastRegisteredSlug', slug); } catch {}
        this.router.navigate(['/', slug, 'login'], {
          replaceUrl: true,
          state: { registroUsername: this.form.username }
        });
      }
    });
  }

  copiarUrl(): void {
    try { navigator.clipboard.writeText(this.urlPublica); } catch { /* sin soporte */ }
  }
}
