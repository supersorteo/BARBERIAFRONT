import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { forkJoin, Subject, takeUntil, timer } from 'rxjs';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SuperAdminService, TenantResumen, Resumen, CodigoItem, PlanPrecio, TipoCodigo, DemoBarbero, DemoServicio, DemoGaleria, DemoCategoria, DemoConfig, TasaCambio } from '../../superadmin.service';
import { AuthService } from '../../auth.service';
import { AlertService } from '../../shared/alert.service';
import { SuperAdminDeactivatable } from '../../guards/superadmin-deactivate.guard';
import { NegocioService, HorarioNegocioDia } from '../../negocio.service';
import { PagosAdminComponent } from '../../components/pagos-admin/pagos-admin.component';
import { ConocimientoAdminComponent } from '../../components/conocimiento-admin/conocimiento-admin.component';
import { PhoneValidatorService } from '../../services/phone-validator.service';

@Component({
  selector: 'app-superadmin',
  standalone: true,
  imports: [CommonModule, FormsModule, PagosAdminComponent, ConocimientoAdminComponent],
  templateUrl: './superadmin.component.html',
  styleUrl: './superadmin.component.css'
})
export class SuperAdminComponent implements OnInit, OnDestroy, SuperAdminDeactivatable {
  allowNavigation = false;
  private manifestLink: HTMLLinkElement | null = null;
  private reload$ = new Subject<void>();
  private destroy$ = new Subject<void>();
  resumen: Resumen | null = null;
  tenants: TenantResumen[] = [];
  codigos: CodigoItem[] = [];
  cantidad = 1;
  tipoGeneracion: string = 'PLAN_EMPRENDEDOR';
  filtroTipo: string = 'todos';
  generando = false;
  mensajeCodigo = '';
  errorCodigo = '';
  planPrecios: PlanPrecio[] = [];
  tasasCambio: TasaCambio | null = null;
  eliminandoLegacy = false;
  preciosModal: {
    pais: 'UY' | 'AR' | null;
    tasaUyu: number;
    tasaArs: number;
    planes: { tipo: TipoCodigo; usd: number }[];
    guardando: boolean;
    tasaActualizando: boolean;
    tasaError: string | null;
  } | null = null;
  togglingSlug = '';
  cargando = true;

  readonly DEMO_SLUG = 'barberia-demo';

  // ── Sidebar navigation ────────────────────────────────────────────────────
  tabActiva = 'resumen';
  demoSubTab: 'barberos' | 'servicios' | 'galeria' | 'categorias' | null = null;
  sidebarOpen = false;
  sidebarCollapsed = false;
  demoExpanded = false;

  toggleSidebar(): void {
    if (window.innerWidth > 768) {
      this.sidebarCollapsed = !this.sidebarCollapsed;
    } else {
      this.sidebarOpen = !this.sidebarOpen;
    }
  }

  toggleDemo(): void {
    this.demoExpanded = !this.demoExpanded;
  }

  activarDemo(sub: 'barberos' | 'servicios' | 'galeria' | 'categorias'): void {
    this.tabActiva = 'demo';
    this.demoSubTab = sub;
    this.demoExpanded = true;
    this.sidebarOpen = false;
  }

  get saUsername(): string { return this.auth.getUser()?.username || 'SuperAdmin'; }

  imgUrl(path: string | null | undefined): string { return this.negocio.resolveImageUrl(path ?? undefined); }

  // ── Paginación ────────────────────────────────────────────────────────────
  paginaNegocios = 1;
  paginaCodigos = 1;
  readonly PAGE_SIZE_NEGOCIOS = 8;
  readonly PAGE_SIZE_CODIGOS = 10;

  get tenantsPagina(): TenantResumen[] {
    const start = (this.paginaNegocios - 1) * this.PAGE_SIZE_NEGOCIOS;
    return this.tenants.slice(start, start + this.PAGE_SIZE_NEGOCIOS);
  }

  get totalPaginasNegocios(): number {
    return Math.max(1, Math.ceil(this.tenants.length / this.PAGE_SIZE_NEGOCIOS));
  }

  get codigosPagina(): CodigoItem[] {
    const start = (this.paginaCodigos - 1) * this.PAGE_SIZE_CODIGOS;
    return this.codigosFiltrados.slice(start, start + this.PAGE_SIZE_CODIGOS);
  }

  get totalPaginasCodigos(): number {
    return Math.max(1, Math.ceil(this.codigosFiltrados.length / this.PAGE_SIZE_CODIGOS));
  }

  onFiltroChange(): void {
    this.paginaCodigos = 1;
  }

  // ── Config demo (wizard modal) ────────────────────────────────────────────
  mostrarModalDemoConfig = false;
  configDemoWizardStep = 1;
  readonly DEMO_CONFIG_STEPS = [
    { label: 'Identidad' },
    { label: 'Contacto' },
    { label: 'Horarios' },
    { label: 'Apariencia' },
  ];
  demoConfig: DemoConfig | null = null;
  cargandoDemoConfig = false;
  demoConfigForm: Partial<DemoConfig> | null = null;
  guardandoDemoConfig = false;

  // ── WA / Email validación en modal config demo ───────────────────────────
  configDemoWaLocal = '';
  waDemoTouched = false;
  demoEmailTouched = false;

  get waDemoCfg() { return this.negocio.paisTelCfg(this.demoConfigForm?.paisCodigo || 'UY'); }
  get waDemoPrefijo(): string { return '+' + this.waDemoCfg.prefijo; }
  get waDemoValido(): boolean {
    if (!this.configDemoWaLocal) return true;
    return this.phoneValidator.validate(this.configDemoWaLocal, this.demoConfigForm?.paisCodigo || 'UY').ok;
  }
  get waDemoValidation() {
    return this.phoneValidator.validate(this.configDemoWaLocal, this.demoConfigForm?.paisCodigo || 'UY', this.waDemoTouched);
  }
  get waDemoMaxLength(): number { return this.phoneValidator.maxLength(this.demoConfigForm?.paisCodigo || 'UY'); }
  get demoEmailError(): string | null {
    if (!this.demoEmailTouched) return null;
    return this.phoneValidator.validateEmail(this.demoConfigForm?.email || '');
  }

  private readonly TZ_MAP_DEMO: Record<string, { paisCodigo: string; moneda: string }> = {
    'America/Montevideo':                  { paisCodigo: 'UY', moneda: 'UYU' },
    'America/Argentina/Buenos_Aires':      { paisCodigo: 'AR', moneda: 'ARS' },
    'America/Argentina/Cordoba':           { paisCodigo: 'AR', moneda: 'ARS' },
    'America/Santiago':                    { paisCodigo: 'CL', moneda: 'CLP' },
    'America/Bogota':                      { paisCodigo: 'CO', moneda: 'COP' },
    'America/Lima':                        { paisCodigo: 'PE', moneda: 'PEN' },
    'America/Asuncion':                    { paisCodigo: 'PY', moneda: 'PYG' },
    'America/La_Paz':                      { paisCodigo: 'BO', moneda: 'BOB' },
  };

  onDemoTimeZoneChange(tz: string): void {
    const m = this.TZ_MAP_DEMO[tz];
    if (m && this.demoConfigForm) {
      this.demoConfigForm.paisCodigo = m.paisCodigo;
      this.demoConfigForm.moneda = m.moneda;
      this._syncDemoWaLocal();
    }
  }

  private _syncDemoWaLocal(): void {
    const cfg = this.waDemoCfg;
    const full = (this.demoConfigForm?.whatsapp || '').replace(/\D/g, '');
    this.configDemoWaLocal = full.startsWith(cfg.prefijo) ? full.slice(cfg.prefijo.length) : full;
  }

  onWaDemoInput(e: Event): void {
    const input = e.target as HTMLInputElement;
    const val = input.value.replace(/\D/g, '');
    const max = this.waDemoMaxLength;
    this.configDemoWaLocal = val.length > max ? val.slice(0, max) : val;
    input.value = this.configDemoWaLocal;
    if (this.demoConfigForm)
      this.demoConfigForm.whatsapp = this.configDemoWaLocal ? this.waDemoCfg.prefijo + this.configDemoWaLocal : '';
    if (!this.configDemoWaLocal) this.waDemoTouched = false;
  }

  onWaDemoBlur(): void { this.waDemoTouched = true; }

  constructor(
    private sa: SuperAdminService,
    private auth: AuthService,
    private alert: AlertService,
    private router: Router,
    readonly cdr: ChangeDetectorRef,
    private negocio: NegocioService,
    private phoneValidator: PhoneValidatorService
  ) {}

  ngOnDestroy(): void {
    if (this.manifestLink) this.manifestLink.href = '/manifest.webmanifest';
    this.destroy$.next();
    this.destroy$.complete();
    this.reload$.next();
    this.reload$.complete();
  }

  ngOnInit(): void {
    this.manifestLink = document.querySelector('link[rel="manifest"]');
    if (this.manifestLink) this.manifestLink.href = '/manifest-admin.webmanifest';
    timer(0, 30000).pipe(takeUntil(this.destroy$)).subscribe(() => this.cargar());
    // Guardar de dónde vino el super admin para poder volver al salir
    const prevUrl = this.router.lastSuccessfulNavigation()?.previousNavigation?.finalUrl?.toString();
    if (prevUrl && prevUrl !== '/superadmin') {
      try { sessionStorage.setItem('sa_return_url', prevUrl); } catch {}
    }
  }

  private returnUrl(): string {
    try { return sessionStorage.getItem('sa_return_url') || '/'; } catch { return '/'; }
  }

  private loginUrlFrom(url: string): string {
    const match = url.match(/^\/([^\/]+)/);
    const slug = match?.[1];
    return (slug && !['superadmin', 'admin', 'login', 'registro'].includes(slug))
      ? `/${slug}/login`
      : '/';
  }

  cargar(): void {
    this.reload$.next(); // cancela cualquier carga anterior en vuelo
    this.cargando = true;
    this.cdr.detectChanges();

    const until$ = this.reload$;

    this.sa.getResumen().pipe(takeUntil(until$)).subscribe({
      next: (r) => { this.resumen = r; this.cdr.detectChanges(); },
      error: () => { this.cdr.detectChanges(); }
    });

    this.sa.getTenants().pipe(takeUntil(until$)).subscribe({
      next: (t) => { this.tenants = this.ordenarTenants(t); this.cargando = false; this.cdr.detectChanges(); },
      error: () => { this.cargando = false; this.cdr.detectChanges(); }
    });

    this.sa.getCodigos().pipe(takeUntil(until$)).subscribe({
      next: (c) => { this.codigos = c; this.cdr.detectChanges(); },
      error: () => { this.cdr.detectChanges(); }
    });

    this.sa.getPlanPrecios().pipe(takeUntil(until$)).subscribe({
      next: (p) => { this.planPrecios = p; this.cdr.detectChanges(); },
      error: () => {}
    });

    this.sa.getTasasCambio().subscribe({
      next: (t) => { this.tasasCambio = t; this.cdr.detectChanges(); },
      error: () => {}
    });

    this.cargarDemoBarberos();
    this.cargarDemoServicios();
    this.cargarDemoGaleria();
    this.cargardemoCategorias();
    this.cargarDemoConfig();
  }

  actualizarManual(): void { this.cargar(); }

  private ordenarTenants(list: TenantResumen[]): TenantResumen[] {
    const demo = list.filter(t => t.slug === this.DEMO_SLUG);
    const rest = list
      .filter(t => t.slug !== this.DEMO_SLUG)
      .sort((a, b) => {
        const da = a.fechaRegistro ? new Date(a.fechaRegistro).getTime() : 0;
        const db = b.fechaRegistro ? new Date(b.fechaRegistro).getTime() : 0;
        return db - da;
      });
    return [...demo, ...rest];
  }

  etiquetaPlan(planTipo: string | null): string {
    if (!planTipo || planTipo === 'PLAN_TRIAL') return 'Trial';
    if (planTipo === 'PLAN_EMPRENDEDOR') return 'Emprendedor';
    return 'Profesional';
  }

  abrirPreciosModal(): void {
    const tasaUyu = this.tasasCambio?.tasaUyu ?? 0;
    const tasaArs = this.tasasCambio?.tasaArs ?? 0;
    this.preciosModal = {
      pais: null,
      tasaUyu,
      tasaArs,
      planes: this.planPrecios.map(p => ({ tipo: p.tipo as TipoCodigo, usd: p.precioUsd })),
      guardando: false,
      tasaActualizando: false,
      tasaError: null
    };
    this.cdr.detectChanges();
  }

  actualizarTasaEnModal(): void {
    if (!this.preciosModal || this.preciosModal.tasaActualizando) return;
    this.preciosModal.tasaActualizando = true;
    this.preciosModal.tasaError = null;
    this.sa.actualizarTasasCambioDesdeApi().subscribe({
      next: (t) => {
        if (!this.preciosModal) return;
        this.preciosModal.tasaActualizando = false;
        if (t.tasaUyu) this.preciosModal.tasaUyu = t.tasaUyu;
        if (t.tasaArs) this.preciosModal.tasaArs = t.tasaArs;
        this.tasasCambio = t;
        this.cdr.detectChanges();
      },
      error: (err) => {
        if (!this.preciosModal) return;
        this.preciosModal.tasaActualizando = false;
        this.preciosModal.tasaError = 'No se pudo obtener la tasa desde la API. Ingresala manualmente.';
        this.cdr.detectChanges();
      }
    });
  }

  cerrarPreciosModal(): void {
    if (this.preciosModal?.guardando) return;
    this.preciosModal = null;
    this.cdr.detectChanges();
  }

  seleccionarPaisModal(pais: 'UY' | 'AR' | null): void {
    if (!this.preciosModal) return;
    this.preciosModal.pais = pais;
    this.cdr.detectChanges();
  }

  getTasaActual(): number {
    if (!this.preciosModal?.pais) return 0;
    return this.preciosModal.pais === 'UY' ? this.preciosModal.tasaUyu : this.preciosModal.tasaArs;
  }

  onTasaChange(valor: number): void {
    if (!this.preciosModal) return;
    const v = +valor || 0;
    if (this.preciosModal.pais === 'UY') this.preciosModal.tasaUyu = v;
    else this.preciosModal.tasaArs = v;
    this.cdr.detectChanges();
  }

  calcLocal(tipo: TipoCodigo): number {
    if (!this.preciosModal?.pais) return 0;
    const plan = this.preciosModal.planes.find(p => p.tipo === tipo);
    if (!plan) return 0;
    const tasa = this.preciosModal.pais === 'UY' ? this.preciosModal.tasaUyu : this.preciosModal.tasaArs;
    return Math.round(plan.usd * tasa);
  }

  guardarPrecios(): void {
    if (!this.preciosModal?.pais || this.preciosModal.guardando) return;
    this.preciosModal.guardando = true;
    const { tasaUyu, tasaArs, planes } = this.preciosModal;
    const saves = planes.map(plan =>
      this.sa.updatePlanPrecio(plan.tipo, {
        precioUsd: plan.usd,
        precioUyu: Math.round(plan.usd * tasaUyu),
        precioArs: Math.round(plan.usd * tasaArs)
      })
    );
    forkJoin(saves).subscribe({
      next: results => {
        this.planPrecios = results;
        this.preciosModal = null;
        this.cdr.detectChanges();
        this.alert.success('Precios actualizados', 'Los 2 planes fueron actualizados correctamente.');
        if (tasaUyu > 0 && tasaArs > 0) {
          this.sa.putTasasCambio(tasaUyu, tasaArs).subscribe({
            next: () => {
              this.tasasCambio = { tasaUyu, tasaArs, actualizadoEn: new Date().toISOString() };
            },
            error: () => {}
          });
        }
      },
      error: () => {
        if (this.preciosModal) this.preciosModal.guardando = false;
        this.alert.error('Error al guardar los precios');
        this.cdr.detectChanges();
      }
    });
  }

  eliminarLegacy(): void {
    this.alert.confirm({
      title: 'Eliminar códigos legacy',
      html: 'Se eliminarán todos los códigos <strong>sin tipo de plan</strong> (formato anterior de 10 caracteres). Esta acción es irreversible.',
      confirmText: 'Sí, eliminar legacy',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.eliminandoLegacy = true;
      this.sa.eliminarCodigosLegacy().subscribe({
        next: (res) => {
          this.codigos = this.codigos.filter(c => c.tipo !== null);
          this.eliminandoLegacy = false;
          this.cdr.detectChanges();
          this.alert.success('Códigos eliminados', `${res.eliminados} código${res.eliminados !== 1 ? 's' : ''} legacy eliminado${res.eliminados !== 1 ? 's' : ''}.`);
        },
        error: () => {
          this.eliminandoLegacy = false;
          this.alert.error('Error al eliminar los códigos legacy');
          this.cdr.detectChanges();
        }
      });
    });
  }

  eliminandoSlug = '';
  reseteandoSlug = '';
  reseteandoDemo = false;
  generandoCodRenovacion = '';
  codigoRenovacion: { slug: string; codigo: string; tipo: string; vence: string } | null = null;
  renovModal: { tenant: TenantResumen; planTipo: 'PLAN_EMPRENDEDOR' | 'PLAN_PROFESIONAL' } | null = null;
  eliminandoCodigo = '';

  // ── Barberos demo ─────────────────────────────────────────────────────────
  demoBarberos: DemoBarbero[] = [];
  cargandoDemoBarberos = false;
  demoBarberoForm: { nombre: string; especialidad: string; activo: boolean; foto: string | null; password: string } | null = null;
  demoBarberoFoto: { file: File | null; preview: string; url: string } = { file: null, preview: '', url: '' };
  demoBarberoEditando: DemoBarbero | null = null;
  eliminandoDemoBarberoId: number | null = null;
  toggleandoBarberoId: number | null = null;
  horariosBarberoModal: DemoBarbero | null = null;
  readonly DIAS_SEMANA = [1, 2, 3, 4, 5, 6, 7];
  guardandoHorarioDia: number | null = null;
  resetPasswordBarberoModal: DemoBarbero | null = null;
  resetPasswordBarberoInput = '';
  resetPasswordBarberoGuardando = false;
  subiendoDemoBarberoFoto = false;

  // ── Servicios demo ────────────────────────────────────────────────────────
  demoServicios: DemoServicio[] = [];
  cargandoDemoServicios = false;
  demoServicioForm: { nombre: string; descripcion: string; precio: number; duracionMinutos: number | null; emoji: string; categoria: string; activo: boolean; imagenUrl: string | null } | null = null;
  demoServicioEditando: DemoServicio | null = null;
  eliminandoDemoServicioId: number | null = null;
  demoServicioFoto: { file: File | null; preview: string; url: string } = { file: null, preview: '', url: '' };
  subiendoDemoServicioFoto = false;

  // ── Galería demo ──────────────────────────────────────────────────────────
  demoGaleria: DemoGaleria[] = [];
  cargandoDemoGaleria = false;
  demoGaleriaForm: { titulo: string; descripcion: string; imagenUrl: string | null; categoria: string; activo: boolean } | null = null;
  demoGaleriaEditando: DemoGaleria | null = null;
  eliminandoDemoGaleriaId: number | null = null;
  demoGaleriaFoto: { file: File | null; preview: string; url: string } = { file: null, preview: '', url: '' };
  subiendoDemoGaleriaFoto = false;

  // ── Categorías demo ───────────────────────────────────────────────────────
  demoCategorias: DemoCategoria[] = [];
  cargandoDemoCategorias = false;
  demoCategoriaForm: { nombre: string; emoji: string; orden: number; activo: boolean } | null = null;
  demoCategoriaEditando: DemoCategoria | null = null;
  eliminandoDemoCategoriaId: number | null = null;
  credencialReset: { username: string; password: string; slug: string } | null = null;

  passModal: { tenant: TenantResumen; modo: 'auto' | 'manual'; customPass: string; showCustomPass: boolean } | null = null;
  passModalError = '';

  editModal: {
    tenant: TenantResumen;
    fechaInicio: string;
    tipoPlan: TipoCodigo;
    fechaVencCalc: string;
    guardando: boolean;
  } | null = null;

  get hoy(): string { return new Date().toISOString().slice(0, 10); }

  abrirPassModal(t: TenantResumen): void {
    this.passModal = { tenant: t, modo: 'auto', customPass: '', showCustomPass: false };
    this.passModalError = '';
    this.cdr.detectChanges();
  }

  cerrarPassModal(): void {
    this.passModal = null;
    this.passModalError = '';
    this.cdr.detectChanges();
  }

  confirmarPassReset(): void {
    if (!this.passModal) return;
    const { tenant, modo, customPass } = this.passModal;
    if (modo === 'manual' && (!customPass || customPass.length < 6)) {
      this.passModalError = 'La contraseña debe tener al menos 6 caracteres.';
      this.cdr.detectChanges();
      return;
    }
    this.reseteandoSlug = tenant.slug;
    const password = modo === 'manual' ? customPass : undefined;
    this.sa.resetPassword(tenant.slug, password).subscribe({
      next: res => {
        this.reseteandoSlug = '';
        this.credencialReset = { ...res, slug: tenant.slug };
        this.cerrarPassModal();
        this.cdr.detectChanges();
      },
      error: () => {
        this.reseteandoSlug = '';
        this.passModalError = 'Error al cambiar la contraseña.';
        this.cdr.detectChanges();
      }
    });
  }

  copiarCredencial(): void {
    if (!this.credencialReset) return;
    const texto = `Usuario: ${this.credencialReset.username}\nContraseña: ${this.credencialReset.password}`;
    navigator.clipboard.writeText(texto)
      .then(() => this.alert.success('Credenciales copiadas'))
      .catch(() => this.alert.error('No se pudo copiar'));
  }

  showResetPass: Record<string, boolean> = {};
  toggleResetPassView(slug: string): void {
    this.showResetPass[slug] = !this.showResetPass[slug];
    this.cdr.detectChanges();
  }

  eliminarTenant(t: TenantResumen): void {
    this.alert.confirm({
      title: `Eliminar "${t.nombre}"`,
      html: `
        <p style="margin-bottom:10px">Esta acción es <strong>irreversible</strong>. Se eliminará:</p>
        <div style="text-align:left;font-size:13px;line-height:2">
          <div>🗑️ El negocio y su configuración</div>
          <div>🗑️ El admin y todos sus barberos</div>
          <div>🗑️ Servicios, turnos y galería</div>
        </div>`,
      confirmText: 'Sí, eliminar todo',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.eliminandoSlug = t.slug;
      this.alert.loading('Eliminando...');
      this.sa.eliminarTenant(t.slug).subscribe({
        next: () => {
          this.alert.close();
          this.tenants = this.tenants.filter(x => x.slug !== t.slug);
          if (this.resumen) {
            this.resumen = {
              ...this.resumen,
              totalTenants: this.resumen.totalTenants - 1,
              tenantActivos: t.activo ? this.resumen.tenantActivos - 1 : this.resumen.tenantActivos,
              totalAdmins: this.resumen.totalAdmins - 1,
            };
          }
          this.eliminandoSlug = '';
          this.cdr.detectChanges();
          this.alert.success('Barbería eliminada', `"${t.nombre}" fue eliminada correctamente.`);
        },
        error: (e) => {
          this.alert.close();
          this.eliminandoSlug = '';
          this.alert.error(e?.error?.error || 'Error al eliminar la barbería');
          this.cdr.detectChanges();
        }
      });
    });
  }

  toggleTenant(slug: string): void {
    if (this.togglingSlug || slug === this.DEMO_SLUG) return;
    const t = this.tenants.find(x => x.slug === slug);
    if (!t) return;
    const desactivando = t.activo;
    this.alert.confirm({
      title: desactivando ? `¿Desactivar "${t.nombre}"?` : `¿Activar "${t.nombre}"?`,
      html: desactivando
        ? `El admin y los barberos de <strong>${t.nombre}</strong> perderán acceso de inmediato.`
        : `<strong>${t.nombre}</strong> volverá a estar operativa.`,
      confirmText: desactivando ? 'Sí, desactivar' : 'Sí, activar',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.togglingSlug = slug;
      this.sa.toggleTenant(slug).subscribe({
        next: (res) => {
          t.activo = res.activo;
          if (this.resumen) this.resumen = { ...this.resumen, tenantActivos: this.resumen.tenantActivos + (res.activo ? 1 : -1) };
          this.togglingSlug = '';
          this.cdr.detectChanges();
          const msg = res.activo ? 'Barbería activada' : 'Barbería desactivada';
          const sub = res.activo ? `"${t.nombre}" volvió a estar operativa.` : `"${t.nombre}" ya no tiene acceso.`;
          this.alert.success(msg, sub);
        },
        error: () => {
          this.togglingSlug = '';
          this.alert.error('Error al cambiar el estado de la barbería');
          this.cdr.detectChanges();
        }
      });
    });
  }

  get codigosFiltrados(): CodigoItem[] {
    if (this.filtroTipo === 'todos') return this.codigos;
    if (this.filtroTipo === 'disponibles') return this.codigos.filter(c => !c.usado);
    return this.codigos.filter(c => c.tipo === this.filtroTipo);
  }

  labelTipo(tipo: string | null): string {
    const map: Record<string, string> = {
      PLAN_TRIAL: 'Prueba gratuita',
      PLAN_EMPRENDEDOR: 'Emprendedor',
      PLAN_PROFESIONAL: 'Profesional',
      // legacy por si hay códigos migrados con tipo viejo en caché
      PLAN_1M: 'Emprendedor', PLAN_3M: 'Emprendedor',
      PLAN_6M: 'Profesional', PLAN_12M: 'Profesional',
    };
    return tipo ? (map[tipo] ?? tipo) : 'Legacy';
  }

  generarCodigos(): void {
    const n = Math.floor(this.cantidad);
    if (n < 1 || n > 50) {
      this.errorCodigo = 'Ingresá una cantidad entre 1 y 50.';
      this.cdr.detectChanges();
      return;
    }
    const tipoLabel = this.tipoGeneracion === 'PLAN_PROFESIONAL' ? 'Profesional' : 'Emprendedor';
    this.alert.confirm({
      title: `¿Generar ${n} código${n > 1 ? 's' : ''}?`,
      html: `Se crearán <strong>${n} código${n > 1 ? 's' : ''} ${tipoLabel}</strong>. Esta acción no se puede deshacer.`,
      confirmText: `Sí, generar`,
    }).then(confirmed => {
      if (!confirmed) return;
      this.generando = true;
      this.mensajeCodigo = '';
      this.errorCodigo = '';
      this.cdr.detectChanges();
      this.sa.generarCodigos(n, this.tipoGeneracion).subscribe({
        next: (nuevos) => {
          const items: CodigoItem[] = nuevos.map(c => ({
            codigo: c.codigo,
            tipo: (c.tipo as CodigoItem['tipo']) ?? null,
            usado: false,
            usadoPorUsername: null,
            usadoAt: null,
            fechaVencimiento: null,
            creadoAt: c.creadoAt
          }));
          this.codigos = [...items, ...this.codigos];
          if (this.resumen) this.resumen = { ...this.resumen, codigosDisponibles: this.resumen.codigosDisponibles + n };
          this.mensajeCodigo = `${n} código${n > 1 ? 's generados' : ' generado'} correctamente.`;
          this.generando = false;
          this.cdr.detectChanges();
          setTimeout(() => { this.mensajeCodigo = ''; this.cdr.detectChanges(); }, 4000);
        },
        error: () => {
          this.errorCodigo = 'Error al generar los códigos.';
          this.generando = false;
          this.cdr.detectChanges();
        }
      });
    });
  }

  copiar(codigo: string): void {
    navigator.clipboard.writeText(codigo)
      .then(() => this.alert.success('Código copiado', codigo))
      .catch(() => this.alert.error('No se pudo copiar', 'Copiá el código manualmente.'));
  }

  urlSitio(slug: string): string {
    return `${window.location.origin}/${slug}`;
  }

  abrirEditModal(t: TenantResumen): void {
    const hoy = this.hoy;
    const fechaInicio = t.fechaRegistro ?? hoy;
    const tipoPlan: TipoCodigo = (t.planTipo as TipoCodigo) ?? 'PLAN_TRIAL';
    this.editModal = {
      tenant: t,
      fechaInicio,
      tipoPlan,
      fechaVencCalc: this.calcVencimiento(fechaInicio, tipoPlan),
      guardando: false
    };
    this.cdr.detectChanges();
  }

  onEditFechaChange(): void {
    if (!this.editModal) return;
    this.editModal.fechaVencCalc = this.calcVencimiento(this.editModal.fechaInicio, this.editModal.tipoPlan);
    this.cdr.detectChanges();
  }

  private calcVencimiento(fechaInicio: string, tipoPlan: TipoCodigo): string {
    const d = new Date(fechaInicio + 'T12:00:00');
    if (tipoPlan === 'PLAN_TRIAL') {
      d.setDate(d.getDate() + 14);
    } else {
      d.setMonth(d.getMonth() + 1);
    }
    return d.toISOString().slice(0, 10);
  }

  private derivarPlan(_fechaRegistro: string | null, _fechaVenc: string | null): TipoCodigo {
    return 'PLAN_EMPRENDEDOR';
  }

  cerrarEditModal(): void {
    if (this.editModal?.guardando) return;
    this.editModal = null;
    this.cdr.detectChanges();
  }

  guardarSuscripcion(): void {
    if (!this.editModal || this.editModal.guardando) return;
    this.editModal.guardando = true;
    const { tenant, fechaInicio, fechaVencCalc, tipoPlan } = this.editModal;
    this.sa.actualizarSuscripcion(tenant.slug, fechaVencCalc, tipoPlan, fechaInicio).subscribe({
      next: (updated) => {
        const idx = this.tenants.findIndex(x => x.slug === updated.slug);
        if (idx >= 0) this.tenants[idx] = updated;
        this.editModal = null;
        this.cdr.detectChanges();
        this.alert.success('Suscripción actualizada', `${updated.nombre} vence el ${updated.fechaVencimientoSuscripcion}`);
      },
      error: () => {
        if (this.editModal) this.editModal.guardando = false;
        this.alert.error('Error al actualizar la suscripción');
        this.cdr.detectChanges();
      }
    });
  }

  cargarDemoBarberos(): void {
    this.cargandoDemoBarberos = true;
    this.sa.getDemoBarberos().subscribe({
      next: b => { this.demoBarberos = b; this.cargandoDemoBarberos = false; this.cdr.detectChanges(); },
      error: () => { this.cargandoDemoBarberos = false; this.cdr.detectChanges(); }
    });
  }

  abrirFormNuevoBarbero(): void {
    this.demoBarberoForm = { nombre: '', especialidad: '', activo: true, foto: null, password: '' };
    this.demoBarberoFoto = { file: null, preview: '', url: '' };
    this.demoBarberoEditando = null;
    this.cdr.detectChanges();
  }

  verHorariosBarbero(b: DemoBarbero): void {
    this.horariosBarberoModal = b;
    this.cdr.detectChanges();
  }

  cerrarHorariosModal(): void {
    this.horariosBarberoModal = null;
    this.cdr.detectChanges();
  }

  horarioDia(dia: number): { diaSemana: number; horaInicio: string; horaFin: string } | undefined {
    return this.horariosBarberoModal?.horarios.find(h => h.diaSemana === dia);
  }

  guardarHorarioDia(dia: number, inicio: string, fin: string): void {
    if (!this.horariosBarberoModal || !inicio || !fin) return;
    this.guardandoHorarioDia = dia;
    this.sa.guardarHorarioDemoBarbero(this.horariosBarberoModal.id, dia, inicio, fin).subscribe({
      next: saved => {
        if (!this.horariosBarberoModal) return;
        const horarios = this.horariosBarberoModal.horarios.filter(h => h.diaSemana !== dia);
        horarios.push({ diaSemana: saved.diaSemana, horaInicio: saved.horaInicio, horaFin: saved.horaFin });
        this.horariosBarberoModal = { ...this.horariosBarberoModal, horarios };
        const idx = this.demoBarberos.findIndex(b => b.id === this.horariosBarberoModal?.id);
        if (idx >= 0) this.demoBarberos[idx] = { ...this.demoBarberos[idx], horarios };
        this.guardandoHorarioDia = null;
        this.cdr.detectChanges();
      },
      error: () => {
        this.guardandoHorarioDia = null;
        this.alert.error('Error al guardar el horario');
        this.cdr.detectChanges();
      }
    });
  }

  eliminarHorarioDia(dia: number): void {
    if (!this.horariosBarberoModal) return;
    const barberoId = this.horariosBarberoModal.id;
    this.sa.eliminarHorarioDemoBarbero(barberoId, dia).subscribe({
      next: () => {
        if (!this.horariosBarberoModal || this.horariosBarberoModal.id !== barberoId) return;
        const horarios = this.horariosBarberoModal.horarios.filter(h => h.diaSemana !== dia);
        this.horariosBarberoModal = { ...this.horariosBarberoModal, horarios };
        const idx = this.demoBarberos.findIndex(b => b.id === barberoId);
        if (idx >= 0) this.demoBarberos[idx] = { ...this.demoBarberos[idx], horarios };
        this.cdr.detectChanges();
      },
      error: () => this.alert.error('Error al quitar el horario')
    });
  }

  abrirResetPasswordBarbero(b: DemoBarbero): void {
    this.resetPasswordBarberoModal = b;
    this.resetPasswordBarberoInput = '';
    this.cdr.detectChanges();
  }

  cerrarResetPasswordBarbero(): void {
    this.resetPasswordBarberoModal = null;
    this.resetPasswordBarberoInput = '';
    this.cdr.detectChanges();
  }

  confirmarResetPasswordBarbero(): void {
    if (!this.resetPasswordBarberoModal || !this.resetPasswordBarberoInput.trim()) return;
    this.resetPasswordBarberoGuardando = true;
    this.sa.resetPasswordDemoBarbero(this.resetPasswordBarberoModal.id, this.resetPasswordBarberoInput).subscribe({
      next: res => {
        this.resetPasswordBarberoGuardando = false;
        this.alert.success(`Contraseña de ${res.username} actualizada`);
        this.cerrarResetPasswordBarbero();
      },
      error: () => {
        this.resetPasswordBarberoGuardando = false;
        this.alert.error('Error al resetear la contraseña');
        this.cdr.detectChanges();
      }
    });
  }

  toggleActivoBarbero(b: DemoBarbero): void {
    if (this.toggleandoBarberoId === b.id) return;
    this.toggleandoBarberoId = b.id;
    this.sa.actualizarDemoBarbero(b.id, { activo: !b.activo }).subscribe({
      next: updated => {
        const idx = this.demoBarberos.findIndex(x => x.id === updated.id);
        if (idx >= 0) this.demoBarberos[idx] = { ...updated, horarios: this.demoBarberos[idx].horarios };
        this.toggleandoBarberoId = null;
        this.cdr.detectChanges();
        this.alert.success(updated.activo ? 'Barbero activado' : 'Barbero desactivado');
      },
      error: () => {
        this.toggleandoBarberoId = null;
        this.alert.error('Error al cambiar estado del barbero');
        this.cdr.detectChanges();
      }
    });
  }

  abrirEditarBarbero(b: DemoBarbero): void {
    this.demoBarberoEditando = b;
    this.demoBarberoForm = { nombre: b.nombre, especialidad: b.especialidad ?? '', activo: b.activo, foto: b.foto, password: '' };
    const resolved = this.imgUrl(b.foto);
    this.demoBarberoFoto = { file: null, preview: resolved, url: b.foto ?? '' };
    this.cdr.detectChanges();
  }

  cancelarFormBarbero(): void {
    this.demoBarberoForm = null;
    this.demoBarberoEditando = null;
    this.demoBarberoFoto = { file: null, preview: '', url: '' };
    this.cdr.detectChanges();
  }

  onDemoBarberoFotoSeleccionada(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.demoBarberoFoto.file = file;
    const reader = new FileReader();
    reader.onload = e => {
      this.demoBarberoFoto.preview = e.target?.result as string;
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
  }

  guardarDemoBarbero(): void {
    if (!this.demoBarberoForm) return;
    const { nombre, especialidad, activo, password } = this.demoBarberoForm;
    if (!nombre.trim()) return;
    if (!this.demoBarberoEditando && (!password || password.length < 8)) {
      this.alert.error('La contraseña debe tener al menos 8 caracteres');
      return;
    }

    const proceder = () => {
      const doGuardar = (fotoUrl?: string) => {
        if (this.demoBarberoEditando) {
          const datos: Partial<Pick<DemoBarbero, 'nombre' | 'especialidad' | 'activo' | 'foto'>> = { nombre: nombre.trim(), especialidad, activo };
          if (fotoUrl !== undefined) datos.foto = fotoUrl;
          this.sa.actualizarDemoBarbero(this.demoBarberoEditando.id, datos).subscribe({
            next: updated => {
              this.demoBarberos = this.demoBarberos.map(x =>
                x.id === updated.id ? { ...updated, horarios: x.horarios ?? [] } : x
              );
              this.demoBarberoForm = null;
              this.demoBarberoEditando = null;
              this.demoBarberoFoto = { file: null, preview: '', url: '' };
              this.negocio.notificarCambioBarberos();
              this.alert.success('Barbero actualizado');
              this.cdr.detectChanges();
            },
            error: () => { this.alert.error('Error al actualizar el barbero'); this.cdr.detectChanges(); }
          });
        } else {
          this.sa.crearDemoBarbero(nombre.trim(), especialidad, password, fotoUrl).subscribe({
            next: (res) => {
              this.demoBarberoForm = null;
              this.demoBarberoFoto = { file: null, preview: '', url: '' };
              this.cargarDemoBarberos();
              try { new BroadcastChannel('demo-barberos').postMessage('updated'); } catch {}
              this.alert.success('Barbero creado', `Usuario: <strong>${res.username}</strong> · Contraseña: <strong>${password}</strong>`);
              this.cdr.detectChanges();
            },
            error: () => { this.alert.error('Error al crear el barbero'); this.cdr.detectChanges(); }
          });
        }
      };

      if (this.demoBarberoFoto.file) {
        this.subiendoDemoBarberoFoto = true;
        this.cdr.detectChanges();
        this.sa.uploadDemoImagen(this.demoBarberoFoto.file).subscribe({
          next: res => { this.subiendoDemoBarberoFoto = false; doGuardar(res.url); },
          error: () => { this.subiendoDemoBarberoFoto = false; this.alert.error('Error al subir la foto'); this.cdr.detectChanges(); }
        });
      } else {
        doGuardar(this.demoBarberoFoto.url || undefined);
      }
    };

    if (this.demoBarberoEditando) {
      this.alert.confirm({
        title: `Guardar cambios de "${this.demoBarberoEditando.nombre}"`,
        html: '¿Confirmar los cambios en los datos del barbero?',
        confirmText: 'Guardar cambios',
        cancelText: 'Cancelar',
      }).then(confirmed => { if (confirmed) proceder(); });
    } else {
      proceder();
    }
  }

  eliminarDemoBarbero(b: DemoBarbero): void {
    this.alert.confirm({
      title: `Eliminar "${b.nombre}"`,
      html: 'Se eliminarán sus turnos, bloqueos y horarios. Esta acción es irreversible.',
      confirmText: 'Sí, eliminar',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.eliminandoDemoBarberoId = b.id;
      this.sa.eliminarDemoBarbero(b.id).subscribe({
        next: () => {
          this.demoBarberos = this.demoBarberos.filter(x => x.id !== b.id);
          this.eliminandoDemoBarberoId = null;
          try { new BroadcastChannel('demo-barberos').postMessage('updated'); } catch {}
          this.alert.success('Barbero eliminado');
          this.cdr.detectChanges();
        },
        error: () => {
          this.eliminandoDemoBarberoId = null;
          this.alert.error('Error al eliminar el barbero');
          this.cdr.detectChanges();
        }
      });
    });
  }

  // ── Servicios demo ────────────────────────────────────────────────────────

  cargarDemoServicios(): void {
    this.cargandoDemoServicios = true;
    this.sa.getDemoServicios().subscribe({
      next: s => { this.demoServicios = s; this.cargandoDemoServicios = false; this.cdr.detectChanges(); },
      error: () => { this.cargandoDemoServicios = false; this.cdr.detectChanges(); }
    });
  }

  abrirFormNuevoServicio(): void {
    this.demoServicioForm = { nombre: '', descripcion: '', precio: 0, duracionMinutos: null, emoji: '✂️', categoria: '', activo: true, imagenUrl: null };
    this.demoServicioFoto = { file: null, preview: '', url: '' };
    this.demoServicioEditando = null;
    this.cdr.detectChanges();
  }

  abrirEditarServicio(s: DemoServicio): void {
    this.demoServicioEditando = s;
    this.demoServicioForm = { nombre: s.nombre, descripcion: s.descripcion ?? '', precio: s.precio, duracionMinutos: s.duracionMinutos, emoji: s.emoji ?? '✂️', categoria: s.categoria ?? '', activo: s.activo, imagenUrl: s.imagenUrl };
    this.demoServicioFoto = { file: null, preview: s.imagenUrl ?? '', url: s.imagenUrl ?? '' };
    this.cdr.detectChanges();
  }

  cancelarFormServicio(): void {
    this.demoServicioForm = null;
    this.demoServicioEditando = null;
    this.demoServicioFoto = { file: null, preview: '', url: '' };
    this.cdr.detectChanges();
  }

  onDemoServicioFotoSeleccionada(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.demoServicioFoto.file = file;
    const reader = new FileReader();
    reader.onload = e => { this.demoServicioFoto.preview = e.target?.result as string; this.cdr.detectChanges(); };
    reader.readAsDataURL(file);
  }

  guardarDemoServicio(): void {
    if (!this.demoServicioForm) return;
    if (!this.demoServicioForm.nombre.trim()) return;

    const doGuardar = (fotoUrl?: string) => {
      const datos: Partial<DemoServicio> = {
        nombre: this.demoServicioForm!.nombre.trim(),
        descripcion: this.demoServicioForm!.descripcion || null,
        precio: this.demoServicioForm!.precio,
        duracionMinutos: this.demoServicioForm!.duracionMinutos,
        emoji: this.demoServicioForm!.emoji,
        categoria: this.demoServicioForm!.categoria || null,
        activo: this.demoServicioForm!.activo,
        imagenUrl: fotoUrl ?? (this.demoServicioFoto.url || null),
      };
      if (this.demoServicioEditando) {
        this.sa.actualizarDemoServicio(this.demoServicioEditando.id, datos).subscribe({
          next: updated => {
            const idx = this.demoServicios.findIndex(x => x.id === updated.id);
            if (idx >= 0) this.demoServicios[idx] = updated;
            this.cancelarFormServicio();
            this.alert.success('Servicio actualizado');
            this.cdr.detectChanges();
          },
          error: () => { this.alert.error('Error al actualizar el servicio'); this.cdr.detectChanges(); }
        });
      } else {
        this.sa.crearDemoServicio(datos).subscribe({
          next: nuevo => {
            this.demoServicios = [...this.demoServicios, nuevo];
            this.cancelarFormServicio();
            this.alert.success('Servicio creado');
            this.cdr.detectChanges();
          },
          error: () => { this.alert.error('Error al crear el servicio'); this.cdr.detectChanges(); }
        });
      }
    };

    if (this.demoServicioFoto.file) {
      this.subiendoDemoServicioFoto = true;
      this.cdr.detectChanges();
      this.sa.uploadDemoImagen(this.demoServicioFoto.file).subscribe({
        next: res => { this.subiendoDemoServicioFoto = false; doGuardar(res.url); },
        error: () => { this.subiendoDemoServicioFoto = false; this.alert.error('Error al subir la foto'); this.cdr.detectChanges(); }
      });
    } else {
      doGuardar();
    }
  }

  eliminarDemoServicio(s: DemoServicio): void {
    this.alert.confirm({
      title: `Eliminar "${s.nombre}"`,
      html: 'Se eliminará este servicio de la demo.',
      confirmText: 'Sí, eliminar',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.eliminandoDemoServicioId = s.id;
      this.sa.eliminarDemoServicio(s.id).subscribe({
        next: () => {
          this.demoServicios = this.demoServicios.filter(x => x.id !== s.id);
          this.eliminandoDemoServicioId = null;
          this.alert.success('Servicio eliminado');
          this.cdr.detectChanges();
        },
        error: () => { this.eliminandoDemoServicioId = null; this.alert.error('Error al eliminar'); this.cdr.detectChanges(); }
      });
    });
  }

  // ── Galería demo ──────────────────────────────────────────────────────────

  cargarDemoGaleria(): void {
    this.cargandoDemoGaleria = true;
    this.sa.getDemoGaleria().subscribe({
      next: g => { this.demoGaleria = g; this.cargandoDemoGaleria = false; this.cdr.detectChanges(); },
      error: () => { this.cargandoDemoGaleria = false; this.cdr.detectChanges(); }
    });
  }

  abrirFormNuevaGaleria(): void {
    this.demoGaleriaForm = { titulo: '', descripcion: '', imagenUrl: null, categoria: '', activo: true };
    this.demoGaleriaFoto = { file: null, preview: '', url: '' };
    this.demoGaleriaEditando = null;
    this.cdr.detectChanges();
  }

  abrirEditarGaleria(g: DemoGaleria): void {
    this.demoGaleriaEditando = g;
    this.demoGaleriaForm = { titulo: g.titulo, descripcion: g.descripcion ?? '', imagenUrl: g.imagenUrl, categoria: g.categoria ?? '', activo: g.activo };
    this.demoGaleriaFoto = { file: null, preview: this.imgUrl(g.imagenUrl), url: g.imagenUrl ?? '' };
    this.cdr.detectChanges();
  }

  cancelarFormGaleria(): void {
    this.demoGaleriaForm = null;
    this.demoGaleriaEditando = null;
    this.demoGaleriaFoto = { file: null, preview: '', url: '' };
    this.cdr.detectChanges();
  }

  onDemoGaleriaFotoSeleccionada(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.demoGaleriaFoto.file = file;
    const reader = new FileReader();
    reader.onload = e => { this.demoGaleriaFoto.preview = e.target?.result as string; this.cdr.detectChanges(); };
    reader.readAsDataURL(file);
  }

  guardarDemoGaleria(): void {
    if (!this.demoGaleriaForm) return;
    if (!this.demoGaleriaForm.titulo.trim()) return;
    if (!this.demoGaleriaEditando && !this.demoGaleriaFoto.file && !this.demoGaleriaFoto.url) {
      this.alert.error('Seleccioná una imagen para la galería');
      return;
    }

    const doGuardar = (fotoUrl?: string) => {
      const datos: Partial<DemoGaleria> = {
        titulo: this.demoGaleriaForm!.titulo.trim(),
        descripcion: this.demoGaleriaForm!.descripcion || null,
        imagenUrl: fotoUrl ?? (this.demoGaleriaFoto.url || null),
        categoria: this.demoGaleriaForm!.categoria || null,
        activo: this.demoGaleriaForm!.activo,
      };
      if (this.demoGaleriaEditando) {
        this.sa.actualizarDemoGaleria(this.demoGaleriaEditando.id, datos).subscribe({
          next: updated => {
            const idx = this.demoGaleria.findIndex(x => x.id === updated.id);
            if (idx >= 0) this.demoGaleria[idx] = updated;
            this.cancelarFormGaleria();
            this.negocio.notificarCambioGaleria();
            this.alert.success('Galería actualizada');
            this.cdr.detectChanges();
          },
          error: () => { this.alert.error('Error al actualizar'); this.cdr.detectChanges(); }
        });
      } else {
        this.sa.crearDemoGaleria(datos).subscribe({
          next: nueva => {
            this.demoGaleria = [...this.demoGaleria, nueva];
            this.cancelarFormGaleria();
            this.negocio.notificarCambioGaleria();
            this.alert.success('Imagen agregada a la galería');
            this.cdr.detectChanges();
          },
          error: () => { this.alert.error('Error al crear'); this.cdr.detectChanges(); }
        });
      }
    };

    if (this.demoGaleriaFoto.file) {
      this.subiendoDemoGaleriaFoto = true;
      this.cdr.detectChanges();
      this.sa.uploadDemoImagen(this.demoGaleriaFoto.file).subscribe({
        next: res => { this.subiendoDemoGaleriaFoto = false; doGuardar(res.url); },
        error: () => { this.subiendoDemoGaleriaFoto = false; this.alert.error('Error al subir la imagen'); this.cdr.detectChanges(); }
      });
    } else {
      doGuardar();
    }
  }

  eliminarDemoGaleriaItem(g: DemoGaleria): void {
    this.alert.confirm({
      title: `Eliminar "${g.titulo}"`,
      html: 'Se eliminará esta imagen de la galería de la demo.',
      confirmText: 'Sí, eliminar',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.eliminandoDemoGaleriaId = g.id;
      this.sa.eliminarDemoGaleria(g.id).subscribe({
        next: () => {
          this.demoGaleria = this.demoGaleria.filter(x => x.id !== g.id);
          this.eliminandoDemoGaleriaId = null;
          this.negocio.notificarCambioGaleria();
          this.alert.success('Imagen eliminada');
          this.cdr.detectChanges();
        },
        error: () => { this.eliminandoDemoGaleriaId = null; this.alert.error('Error al eliminar'); this.cdr.detectChanges(); }
      });
    });
  }

  // ── Categorías demo ───────────────────────────────────────────────────────

  cargardemoCategorias(): void {
    this.cargandoDemoCategorias = true;
    this.sa.getdemoCategorias().subscribe({
      next: c => { this.demoCategorias = c; this.cargandoDemoCategorias = false; this.cdr.detectChanges(); },
      error: () => { this.cargandoDemoCategorias = false; this.cdr.detectChanges(); }
    });
  }

  abrirFormNuevaCategoria(): void {
    this.demoCategoriaForm = { nombre: '', emoji: '', orden: this.demoCategorias.length, activo: true };
    this.demoCategoriaEditando = null;
    this.cdr.detectChanges();
  }

  abrirEditarCategoria(c: DemoCategoria): void {
    this.demoCategoriaEditando = c;
    this.demoCategoriaForm = { nombre: c.nombre, emoji: c.emoji ?? '', orden: c.orden, activo: c.activo };
    this.cdr.detectChanges();
  }

  cancelarFormCategoria(): void {
    this.demoCategoriaForm = null;
    this.demoCategoriaEditando = null;
    this.cdr.detectChanges();
  }

  guardarDemoCategoria(): void {
    if (!this.demoCategoriaForm) return;
    if (!this.demoCategoriaForm.nombre.trim()) return;
    const datos: Partial<DemoCategoria> = {
      nombre: this.demoCategoriaForm.nombre.trim(),
      emoji: this.demoCategoriaForm.emoji || null,
      orden: this.demoCategoriaForm.orden,
      activo: this.demoCategoriaForm.activo,
    };
    if (this.demoCategoriaEditando) {
      this.sa.actualizarDemoCategoria(this.demoCategoriaEditando.id, datos).subscribe({
        next: updated => {
          const idx = this.demoCategorias.findIndex(x => x.id === updated.id);
          if (idx >= 0) this.demoCategorias[idx] = updated;
          this.cancelarFormCategoria();
          this.alert.success('Categoría actualizada');
          this.cdr.detectChanges();
        },
        error: () => { this.alert.error('Error al actualizar la categoría'); this.cdr.detectChanges(); }
      });
    } else {
      this.sa.crearDemoCategoria(datos).subscribe({
        next: nueva => {
          this.demoCategorias = [...this.demoCategorias, nueva];
          this.cancelarFormCategoria();
          this.alert.success('Categoría creada');
          this.cdr.detectChanges();
        },
        error: () => { this.alert.error('Error al crear la categoría'); this.cdr.detectChanges(); }
      });
    }
  }

  eliminarDemoCategoria(c: DemoCategoria): void {
    this.alert.confirm({
      title: `Eliminar "${c.nombre}"`,
      html: 'Se eliminará esta categoría de la demo.',
      confirmText: 'Sí, eliminar',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.eliminandoDemoCategoriaId = c.id;
      this.sa.eliminarDemoCategoria(c.id).subscribe({
        next: () => {
          this.demoCategorias = this.demoCategorias.filter(x => x.id !== c.id);
          this.eliminandoDemoCategoriaId = null;
          this.alert.success('Categoría eliminada');
          this.cdr.detectChanges();
        },
        error: () => { this.eliminandoDemoCategoriaId = null; this.alert.error('Error al eliminar'); this.cdr.detectChanges(); }
      });
    });
  }

  cargarDemoConfig(): void {
    this.cargandoDemoConfig = true;
    this.sa.getDemoConfig().subscribe({
      next: (cfg) => { this.demoConfig = cfg; this.cargandoDemoConfig = false; this.cdr.detectChanges(); },
      error: () => { this.cargandoDemoConfig = false; this.cdr.detectChanges(); }
    });
  }

  abrirModalDemoConfig(): void {
    this.configDemoWizardStep = 1;
    this.waDemoTouched = false;
    this.demoEmailTouched = false;
    this.demoConfigForm = this.demoConfig ? { ...this.demoConfig } : {
      nombre: null, tagline: null, heroTitulo1: null, heroTitulo2: null,
      heroDesc: null, footerDesc: null, direccion: null, telefono: null,
      email: null, whatsapp: null, instagramHandle: null, timeZone: 'America/Montevideo',
      colorPrimario: '#c9a84c', colorFondo: '#0A0A10', colorTexto: '#F0ECE0',
      logoUrl: null, heroBgUrl: null, moneda: 'UYU', paisCodigo: 'UY',
      horario1: null, horario2: null, horario3: null,
    };
    this._syncDemoWaLocal();
    // Cargar horarios estructurados de la demo para precargar el scheduleBuilder
    this.sa.getDemoHorarioNegocio().subscribe({ next: dias => {
      if (dias.length) {
        this.demoScheduleBuilder.forEach(row => {
          const hn = dias.find(d => d.diaSemana === row.dia);
          row.abierto = !!hn;
          if (hn) { row.inicio = hn.horaInicio; row.fin = hn.horaFin; }
        });
      }
      this.cdr.detectChanges();
    }});
    this.mostrarModalDemoConfig = true;
    this.cdr.detectChanges();
  }

  cerrarModalDemoConfig(): void {
    this.mostrarModalDemoConfig = false;
    this.demoConfigForm = null;
    this.cdr.detectChanges();
  }

  demoScheduleBuilder = [
    { dia: 1, nombre: 'Lunes',     abierto: false, inicio: '09:00', fin: '18:00' },
    { dia: 2, nombre: 'Martes',    abierto: true,  inicio: '09:00', fin: '20:00' },
    { dia: 3, nombre: 'Miércoles', abierto: true,  inicio: '09:00', fin: '20:00' },
    { dia: 4, nombre: 'Jueves',    abierto: true,  inicio: '09:00', fin: '20:00' },
    { dia: 5, nombre: 'Viernes',   abierto: true,  inicio: '09:00', fin: '20:00' },
    { dia: 6, nombre: 'Sábado',    abierto: true,  inicio: '10:00', fin: '15:00' },
    { dia: 7, nombre: 'Domingo',   abierto: false,  inicio: '10:00', fin: '15:00' },
  ];

  buildDemoHorarioStrings(): void {
    if (!this.demoConfigForm) return;
    const abiertos = this.demoScheduleBuilder.filter(d => d.abierto);
    if (!abiertos.length) {
      this.demoConfigForm.horario1 = 'Lunes a Domingo: Cerrado';
      this.demoConfigForm.horario2 = '';
      this.demoConfigForm.horario3 = '';
      return;
    }
    const grupos: string[] = [];
    let i = 0;
    while (i < abiertos.length) {
      let j = i;
      while (
        j + 1 < abiertos.length &&
        abiertos[j + 1].dia === abiertos[j].dia + 1 &&
        abiertos[j + 1].inicio === abiertos[i].inicio &&
        abiertos[j + 1].fin === abiertos[i].fin
      ) { j++; }
      const rango = i === j ? abiertos[i].nombre : `${abiertos[i].nombre} a ${abiertos[j].nombre}`;
      grupos.push(`${rango}: ${abiertos[i].inicio} – ${abiertos[i].fin}`);
      i = j + 1;
    }
    this.demoConfigForm.horario1 = grupos[0] ?? '';
    this.demoConfigForm.horario2 = grupos[1] ?? '';
    this.demoConfigForm.horario3 = grupos[2] ?? '';
  }

  guardarDemoConfig(): void {
    if (!this.demoConfigForm) return;
    this.buildDemoHorarioStrings();
    this.alert.confirm({
      title: '¿Guardar configuración?',
      html: `Los cambios del landing de la barbería demo se publicarán inmediatamente.`,
      confirmText: 'Sí, guardar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.guardandoDemoConfig = true;
      // Persistir horarios estructurados de la demo
      const diasAbiertos: HorarioNegocioDia[] = this.demoScheduleBuilder
        .filter(d => d.abierto)
        .map(d => ({ diaSemana: d.dia, horaInicio: d.inicio, horaFin: d.fin }));
      this.sa.setDemoHorarioNegocio(diasAbiertos).subscribe({ error: () => this.alert.error('Error al guardar horarios del negocio') });
      this.sa.updateDemoConfig(this.demoConfigForm!).subscribe({
        next: (cfg) => {
          this.demoConfig = cfg;
          this.mostrarModalDemoConfig = false;
          this.demoConfigForm = null;
          this.guardandoDemoConfig = false;
          this.alert.success('Configuración guardada');
          this.cdr.detectChanges();
        },
        error: () => {
          this.guardandoDemoConfig = false;
          this.alert.error('Error al guardar config');
          this.cdr.detectChanges();
        }
      });
    });
  }

  labelDia(dia: number): string {
    return ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'][dia] ?? '?';
  }

  resetearDemo(): void {
    this.alert.confirm({
      title: 'Resetear barbería demo',
      html: 'Se eliminarán todos los turnos y bloqueos de prueba, y la contraseña del admin volverá a <strong>admin123</strong>. Los barberos, servicios y galería no se tocan.',
      confirmText: 'Sí, resetear',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.reseteandoDemo = true;
      this.sa.resetDemo().subscribe({
        next: () => {
          this.reseteandoDemo = false;
          this.alert.success('Demo reseteada', 'Turnos y bloqueos eliminados. Contraseña: admin123.');
          this.cdr.detectChanges();
        },
        error: () => {
          this.reseteandoDemo = false;
          this.alert.error('Error al resetear la demo');
          this.cdr.detectChanges();
        }
      });
    });
  }

  abrirRenovModal(t: TenantResumen): void {
    this.renovModal = { tenant: t, planTipo: 'PLAN_EMPRENDEDOR' };
    this.cdr.detectChanges();
  }

  cerrarRenovModal(): void {
    if (this.generandoCodRenovacion) return;
    this.renovModal = null;
    this.cdr.detectChanges();
  }

  confirmarGenerarCodRenovacion(): void {
    if (!this.renovModal || this.generandoCodRenovacion) return;
    const { tenant, planTipo } = this.renovModal;
    this.generandoCodRenovacion = tenant.slug;
    this.cdr.detectChanges();
    this.sa.generarCodigoRenovacion(tenant.slug, planTipo).subscribe({
      next: (res) => {
        this.generandoCodRenovacion = '';
        this.codigoRenovacion = { slug: tenant.slug, ...res };
        this.renovModal = null;
        const item: CodigoItem = {
          codigo: res.codigo,
          tipo: res.tipo as CodigoItem['tipo'],
          usado: false,
          usadoPorUsername: null,
          usadoAt: null,
          fechaVencimiento: res.vence,
          creadoAt: new Date().toISOString()
        };
        this.codigos = [item, ...this.codigos];
        this.cdr.detectChanges();
      },
      error: () => {
        this.generandoCodRenovacion = '';
        this.alert.error('Error al generar el código de renovación');
        this.cdr.detectChanges();
      }
    });
  }

  copiarCodRenovacion(): void {
    if (!this.codigoRenovacion) return;
    navigator.clipboard.writeText(this.codigoRenovacion.codigo)
      .then(() => this.alert.success('Código copiado', this.codigoRenovacion!.codigo))
      .catch(() => this.alert.error('No se pudo copiar'));
  }

  eliminarCodigo(codigo: string): void {
    this.alert.confirm({
      title: 'Eliminar código',
      html: `Se eliminará el código <strong>${codigo}</strong>. Esta acción es irreversible.`,
      confirmText: 'Sí, eliminar',
      cancelText: 'Cancelar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.eliminandoCodigo = codigo;
      this.cdr.detectChanges();
      this.sa.eliminarCodigo(codigo).subscribe({
        next: () => {
          this.codigos = this.codigos.filter(c => c.codigo !== codigo);
          this.eliminandoCodigo = '';
          if (this.codigoRenovacion?.codigo === codigo) this.codigoRenovacion = null;
          this.cdr.detectChanges();
          this.alert.success('Código eliminado');
        },
        error: () => {
          this.eliminandoCodigo = '';
          this.alert.error('Error al eliminar el código');
          this.cdr.detectChanges();
        }
      });
    });
  }

  copiarUrl(slug: string, destino: 'panel' | 'web'): void {
    const url = `${window.location.origin}/${slug}${destino === 'panel' ? '/admin' : ''}`;
    navigator.clipboard.writeText(url)
      .then(() => this.alert.success('URL copiada', url))
      .catch(() => this.alert.error('No se pudo copiar', 'Copiá la URL manualmente.'));
  }

  irAlLanding(): void {
    this.allowNavigation = true;
    const url = this.returnUrl();
    try { sessionStorage.removeItem('sa_return_url'); } catch {}
    this.router.navigateByUrl(url);
  }

  logout(): void {
    this.alert.confirm({
      title: '¿Cerrar sesión?',
      html: 'Saldrás del panel de super administración.',
      confirmText: 'Sí, salir',
      cancelText: 'Quedarme',
    }).then(confirmed => {
      if (!confirmed) return;
      this.allowNavigation = true;
      const returnUrl = this.returnUrl();
      try { sessionStorage.removeItem('sa_return_url'); } catch {}
      this.auth.logout();
      this.router.navigateByUrl(returnUrl || '/');
    });
  }
}
