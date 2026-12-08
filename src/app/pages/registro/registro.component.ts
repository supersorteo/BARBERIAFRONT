import { Component, ChangeDetectorRef, OnInit } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../auth.service';
import { TenantContextService } from '../../tenant-context.service';
import { FEATURES_PLAN, etiquetaPlan, PAISES } from '../../pagos-opciones';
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
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './registro.component.html',
  styleUrl: './registro.component.css'
})
export class RegistroComponent implements OnInit {
  vista: 'pais' | 'plan' | 'form' | 'exito' = 'pais';
  paisSeleccionado: 'UY' | 'AR' = 'UY';
  planPreseleccionado: 'EMPRENDEDOR' | 'PROFESIONAL' | null = null;
  planObjetivo = '';
  readonly FEATURES_PLAN = FEATURES_PLAN;
  form = { nombreNegocio: '', adminNombre: '', email: '', username: '', password: '', confirmar: '' };
  aceptaTerminos = false;
  slugPreview = '';
  loading = false;
  error = '';
  resultado: RegistroResponse | null = null;
  showPass    = false;
  showConfirm = false;
  contador    = 3;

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
  ) {}

  ngOnInit(): void {
    const plan = this.route.snapshot.queryParams['plan'] as string | undefined;
    if (plan) {
      const stripped = plan.toUpperCase().replace('PLAN_', '');
      if (stripped === 'EMPRENDEDOR' || stripped === 'PROFESIONAL') {
        this.planPreseleccionado = stripped as 'EMPRENDEDOR' | 'PROFESIONAL';
        this.planObjetivo = 'PLAN_' + stripped;
      }
    }
    this.vista = 'pais';
  }

  elegirPais(pais: 'UY' | 'AR'): void {
    this.paisSeleccionado = pais;
    this.vista = this.planPreseleccionado ? 'form' : 'plan';
  }

  get waContactoUrl(): string {
    const pais = PAISES.find(p => p.id === this.paisSeleccionado) ?? PAISES[1];
    const msg = encodeURIComponent(
      `Hola, acabo de registrar mi barbería en Corteo y quiero que me activen la cuenta.\n\nPaís: ${pais.nombre}\nNegocio: ${this.resultado?.slug ?? ''}`
    );
    return `https://wa.me/${pais.telefonoWhatsapp}?text=${msg}`;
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
    this.planObjetivo = 'PLAN_' + tipo;
    this.vista = 'form';
  }

  volverAtras(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      this.router.navigate(['/']);
    }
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

  onClickRegistrar(): void {
    ['nombreNegocio', 'adminNombre', 'email', 'username', 'password', 'confirmar']
      .forEach(f => this.tocado[f] = true);
    const err = this.validarSinCodigo();
    if (err) { this.error = err; return; }
    this.error = '';
    this.submit();
  }

  private submit(): void {
    this.loading = true;
    this.error = '';
    this.http.post<RegistroResponse>(this.apiUrl, {
      nombreNegocio: this.form.nombreNegocio.trim(),
      adminNombre:   this.form.adminNombre.trim(),
      email:         this.form.email.trim(),
      username:      this.form.username,
      password:      this.form.password,
      planObjetivo:  this.planObjetivo || null
    }).subscribe({
      next: (res) => {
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
