import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, OnInit, ViewChild, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../auth.service';
import { NegocioService } from '../../negocio.service';
import { TenantContextService } from '../../tenant-context.service';
import { DEMO_SLUG } from '../../demo-credenciales';
import { PAISES } from '../../pagos-opciones';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent implements OnInit, AfterViewInit {
  form = { username: '', password: '' };
  loading = false;
  error = '';
  showPass = false;
  fromRegistration = false;
  tab: 'dueno' | 'barbero' = this.loadTab();
  tenantInactivo = false;
  negocioVencido = false;
  readonly sitioDisponible = signal(false);
  readonly paises = PAISES;
  vista: 'gateway' | 'form' = 'gateway';
  /** true en /entrar: el negocio se deduce del usuario */
  modoEntrar = false;

  @ViewChild('registroOption') private registroOption?: ElementRef<HTMLAnchorElement>;

  /** Slug del tenant si se accede via /:slug/login, null si es /login genérico */
  tenantSlug: string | null = null;
  /** Nombre legible derivado del slug para mostrar en la UI */
  nombreNegocio = '';

  private credencialesDemo: { username: string; password: string } | null = null;
  private credencialesDemoBarbero: { username: string; password: string } | null = null;

  get credencialesDemoCargadas(): boolean {
    const d = this.credencialesDemo;
    return !!d && this.tenantSlug === DEMO_SLUG && this.tab === 'dueno'
      && this.form.username === d.username && this.form.password === d.password;
  }

  get credencialesDemoBarbeoCargadas(): boolean {
    const d = this.credencialesDemoBarbero;
    return !!d && this.tenantSlug === DEMO_SLUG && this.tab === 'barbero'
      && this.form.username === d.username && this.form.password === d.password;
  }

  // Las pide al servidor: si el superadmin cambia la contraseña de la demo, el login muestra la nueva
  private precargarDemo(): void {
    if (this.tenantSlug !== DEMO_SLUG || this.form.username || this.form.password) return;
    const aplicar = () => {
      const d = this.credencialesDemo;
      if (!d || this.form.username || this.form.password || this.tab !== 'dueno') return;
      this.form.username = d.username;
      this.form.password = d.password;
      this.cdr.detectChanges();
    };
    if (this.credencialesDemo) { aplicar(); return; }
    this.auth.getDemoCredenciales().subscribe({
      next: (d) => { this.credencialesDemo = d; aplicar(); },
      error: () => { /* sin credenciales públicas disponibles: el formulario queda vacío */ }
    });
  }

  get esDemo(): boolean {
    return !this.modoEntrar && (!this.tenantSlug || this.tenantSlug === 'barberia-demo');
  }

  constructor(
    private auth: AuthService,
    private negocio: NegocioService,
    private router: Router,
    private route: ActivatedRoute,
    private tenantCtx: TenantContextService,
    private cdr: ChangeDetectorRef
  ) {
    const state = this.router.getCurrentNavigation()?.extras?.state;
    if (state?.['registroUsername']) this.form.username = state['registroUsername'];
  }

  ngOnInit(): void {
    if (this.route.snapshot.data['entrar']) {
      this.modoEntrar = true;
      this.vista = 'form';
      return;
    }
    const slug = this.route.snapshot.paramMap.get('slug');
    if (slug) {
      this.tenantSlug = slug;
      this.nombreNegocio = this.slugToNombre(slug);
      this.tenantCtx.setSlug(slug);
      this.negocio.verificarSitioActivo().subscribe({
        next: () => this.sitioDisponible.set(true),
        error: (err) => {
          if (err?.error?.code === 'TENANT_INACTIVE') {
            this.tenantInactivo = true;
            this.cdr.detectChanges();
          } else if (err?.error?.code === 'SUBSCRIPTION_EXPIRED') {
            this.negocioVencido = true;
            this.cdr.detectChanges();
          }
        }
      });
    }
    // Solo mostrar gateway para la demo o login genérico
    // La demo con su propio slug va directo al formulario (el botón flotante de la landing apunta aquí)
    if (!this.esDemo || this.tenantSlug === DEMO_SLUG) this.vista = 'form';
    if (this.tenantSlug === DEMO_SLUG) {
      if (this.tab === 'barbero') {
        this.precargarDemoBarbero();
      } else {
        this.precargarDemo();
      }
    } else {
      this.precargarDemo();
    }

    // Post-registro: detectar si el usuario viene de registrar un negocio
    const lastSlug = (() => { try { return localStorage.getItem('lastRegisteredSlug'); } catch { return null; } })();
    if (lastSlug) {
      if (this.esDemo) {
        // Presionó atrás al gateway demo → rebotar al login de su negocio
        try { localStorage.removeItem('lastRegisteredSlug'); } catch {}
        this.router.navigate(['/', lastSlug, 'login'], { replaceUrl: true });
        return;
      }
      if (this.tenantSlug === lastSlug) {
        // Llegó al login de su negocio recién creado → mostrar banner de éxito
        this.fromRegistration = true;
        try { localStorage.removeItem('lastRegisteredSlug'); } catch {}
      }
    }
  }

  ngAfterViewInit(): void {
    if (this.vista === 'gateway') {
      queueMicrotask(() => this.registroOption?.nativeElement.focus());
    }
  }

  volverDesdeLogin(): void {
    if (this.tenantSlug === DEMO_SLUG) {
      this.router.navigate(['/barberia-demo']);
    } else {
      this.vista = 'gateway';
    }
  }

  irADemo(): void {
    if (!this.tenantSlug) {
      this.tenantSlug = 'barberia-demo';
      this.tenantCtx.setSlug('barberia-demo');
    }
    this.vista = 'form';
    this.precargarDemo();
  }

  setTab(t: 'dueno' | 'barbero'): void {
    this.tab = t;
    if (this.tenantSlug === DEMO_SLUG) {
      if (t === 'dueno') {
        if (this.credencialesDemoBarbeoCargadas) { this.form.username = ''; this.form.password = ''; }
        this.precargarDemo();
      } else {
        if (this.credencialesDemoCargadas) { this.form.username = ''; this.form.password = ''; }
        this.precargarDemoBarbero();
      }
    } else if (t === 'dueno') {
      this.precargarDemo();
    }
    try { localStorage.setItem('login_tab', t); } catch { /* safari privado */ }
  }

  private precargarDemoBarbero(): void {
    if (this.tenantSlug !== DEMO_SLUG || this.form.username || this.form.password) return;

    let barberoId: number | null = null;
    try {
      const stored = localStorage.getItem('demo_barbero_id');
      if (stored) { barberoId = parseInt(stored, 10); localStorage.removeItem('demo_barbero_id'); }
    } catch {}

    if (barberoId === null || isNaN(barberoId)) return;

    const aplicar = () => {
      const d = this.credencialesDemoBarbero;
      if (!d || this.form.username || this.form.password || this.tab !== 'barbero') return;
      this.form.username = d.username;
      this.form.password = d.password;
      this.cdr.detectChanges();
    };
    if (this.credencialesDemoBarbero) { aplicar(); return; }
    this.auth.getDemoBarberoCredenciales(barberoId).subscribe({
      next: (d) => { this.credencialesDemoBarbero = d; aplicar(); },
      error: () => {}
    });
  }

  submit(): void {
    if (!this.form.username || !this.form.password) return;
    this.loading = true;
    this.error = '';
    this.auth.login(this.form.username, this.form.password, this.tenantSlug ?? undefined).subscribe({
      next: (u) => {
        if (u.rol === 'SUPER_ADMIN') {
          this.router.navigate(['/superadmin']);
          return;
        }
        // Tab vs rol mismatch: informar al usuario y limpiar la sesión
        const tabEsBarbero = this.tab === 'barbero';
        const rolEsBarbero = u.rol === 'BARBERO';
        if (!this.modoEntrar && tabEsBarbero !== rolEsBarbero) {
          this.auth.logout();
          this.error = rolEsBarbero
            ? 'Estas credenciales son de un barbero. Usá el tab "Soy barbero".'
            : 'Estas credenciales son del dueño. Usá el tab "Soy dueño".';
          this.loading = false;
          this.cdr.detectChanges();
          return;
        }
        const slug = u.tenantId;
        if (slug) this.tenantCtx.setSlug(slug);
        if (u.rol === 'BARBERO') {
          this.router.navigate(slug ? ['/', slug, 'mi-agenda'] : ['/mi-agenda']);
        } else {
          this.router.navigate(slug ? ['/', slug, 'admin'] : ['/admin']);
        }
      },
      error: (err) => {
        if (err?.error?.code === 'TENANT_INACTIVE') {
          this.error = 'Esta barbería está desactivada. Contactá al administrador de la plataforma.';
        } else if (err?.error?.code === 'SUBSCRIPTION_EXPIRED') {
          this.error = 'La suscripción de esta barbería venció. El dueño tiene que renovar el plan desde su acceso.';
        } else {
          this.error = 'Usuario o contraseña incorrectos.';
        }
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  onKey(e: KeyboardEvent): void { if (e.key === 'Enter') this.submit(); }

  private loadTab(): 'dueno' | 'barbero' {
    try {
      return localStorage.getItem('login_tab') === 'barbero' ? 'barbero' : 'dueno';
    } catch { return 'dueno'; }
  }

  private slugToNombre(slug: string): string {
    return slug.split('-')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
}
