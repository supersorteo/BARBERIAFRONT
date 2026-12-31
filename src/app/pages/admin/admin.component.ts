import { Component, OnInit, AfterViewInit, OnDestroy, ChangeDetectorRef, NgZone, signal, computed } from '@angular/core';
import { gsap } from 'gsap';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { GoogleCalendarComponent } from '../../components/google-calendar/google-calendar.component';
import { IntegracionesComponent } from '../../components/integraciones/integraciones.component';
import { AyudaAdminComponent } from '../../components/ayuda-admin/ayuda-admin.component';
import { forkJoin, tap } from 'rxjs';
import {
  NegocioService, Servicio, Turno, Barbero, HorarioBarbero, HorarioNegocioDia, BloqueoHorario, Galeria, DashboardHoy, DashboardRango, ClienteResumen, SlotDisponible, UsuarioAdmin, NegocioConfig, Categoria
} from '../../negocio.service';
import { enlaceWhatsapp, textoRecordatorio } from '../../shared/whatsapp';
import { UrlSeguraPipe } from '../../shared/url-segura.pipe';
import { esEmailValido } from '../../shared/email';
import { AuthService, AuthUser } from '../../auth.service';
import { AlertService } from '../../shared/alert.service';
import { OnboardingService } from '../../onboarding.service';
import { PhoneValidatorService } from '../../services/phone-validator.service';
import { AdminAgendaComponent } from './agenda/admin-agenda.component';
import { DEMO_SLUG } from '../../demo-credenciales';
import { TenantContextService } from '../../tenant-context.service';
import { PAISES, FEATURES_PLAN, NOMBRE_PROVEEDOR, precioProveedor, formatoPrecio } from '../../pagos-opciones';
import { PagoService, PlanTipo, Proveedor } from '../../pago.service';

interface FotoSlot { file: File | null; preview: string; url: string; }

const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
type PeriodoDashboard = 'hoy' | 'semana' | 'mes';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, FormsModule, AdminAgendaComponent, GoogleCalendarComponent, IntegracionesComponent, AyudaAdminComponent, UrlSeguraPipe],
  templateUrl: './admin.component.html',
  styleUrls: ['./admin.component.css', './admin-premium.css']
})
export class AdminComponent implements OnInit, AfterViewInit, OnDestroy {
  usuario: AuthUser | null = null;

  private manifestLink: HTMLLinkElement | null = null;

  private _tabActiva: 'dashboard' | 'agenda' | 'turnos' | 'clientes' | 'servicios' | 'barberos' | 'bloqueos' | 'galeria' | 'agente' | 'integraciones' = 'dashboard';
  get tabActiva() { return this._tabActiva; }
  set tabActiva(v: typeof this._tabActiva) {
    this._tabActiva = v;
    if (v === 'agente' && !this.agenteContextoOriginal) this.cargarContextoAgente();
    if (v === 'barberos') { this.cargarUsuarios(); this.cargarTurnosHoy(); }
    if (v === 'turnos') this.cargarTurnos();
    if (v === 'clientes') this.cargarClientes();
    if (v === 'bloqueos') this.cargarBloqueos();
    if (v === 'galeria') this.cargarGaleria();
    if (v === 'dashboard') this.cargarDashboard();
    this.zone.runOutsideAngular(() => {
      setTimeout(() => {
        gsap.from('.admin-tab-panel', { y: 28, opacity: 0, duration: 0.38, ease: 'power2.out' });
      }, 0);
    });
  }
  dashboardHoy: DashboardHoy | null = null;
  dashboardRango: DashboardRango | null = null;
  cargandoRango = false;
  cargandoDashboard = false;
  errorDashboard = '';
  errorRango = '';
  errorReservasDashboard = '';
  cargandoReservasDashboard = false;
  turnosDashboard: Turno[] = [];
  private solicitudRango = 0;
  private solicitudHoy = 0;
  periodoActivo: PeriodoDashboard = 'hoy';
  periodoOffset = 0;

  readonly PERIODOS: { key: PeriodoDashboard; label: string }[] = [
    { key: 'hoy',    label: 'Hoy'    },
    { key: 'semana', label: 'Semana' },
    { key: 'mes',    label: 'Mes'    },
  ];

  diasHastaVencimiento: number | null = null;
  diasTotalesPeriodo: number = 14;
  esTrial: boolean = false;
  planNombre: string = '';
  maxFotos = 10;
  modoLectura: boolean = false;
  stripDismissed = false;

  get zonaVencimiento(): 'verde' | 'amarillo' | 'naranja' | 'rojo' | null {
    const d = this.diasHastaVencimiento;
    if (d === null || d === undefined) return null;
    if (d > 10) return 'verde';
    if (d > 3) return 'amarillo';
    if (d > 0) return 'naranja';
    return 'rojo'; // 0 = vence hoy
  }

  get galeriaLlena(): boolean {
    return this.maxFotos >= 0 && this.galeria.length >= this.maxFotos;
  }

  get mostrarLinkReactivacion(): boolean {
    return this.diasHastaVencimiento !== null && this.diasHastaVencimiento <= 7;
  }

  get pctUsado(): number {
    if (this.diasHastaVencimiento === null || !this.diasTotalesPeriodo) return 0;
    const restantes = Math.max(0, this.diasHastaVencimiento);
    return Math.min(100, Math.round(((this.diasTotalesPeriodo - restantes) / this.diasTotalesPeriodo) * 100));
  }

  dismissStrip() { this.stripDismissed = true; }

  // ── Modal renovación suscripción ─────────────────────────────────
  modalReactivacionAbierto = false;
  reacVista: 'plan' | 'pago' | 'codigo' = 'plan';
  reacPlan: 'EMPRENDEDOR' | 'PROFESIONAL' = 'EMPRENDEDOR';
  readonly REAC_FEATURES = FEATURES_PLAN;
  readonly nombreProveedor = NOMBRE_PROVEEDOR;
  reacPagando = false;
  reacProveedorActivo: import('../../pago.service').Proveedor | null = null;
  reacError = '';
  reacPrecios: import('../../pago.service').PlanPrecioPublico[] = [];
  codigoReactivacion = '';
  errorReactivacion = '';
  activandoReactivacion = false;

  irAPagoRenovar(): void {
    const slug = this.usuario?.tenantId;
    const pais = this.configForm?.paisCodigo ?? 'UY';
    this.router.navigate(['/pago/renovar'], { queryParams: { slug, pais } });
  }

  abrirModalReactivacion(): void {
    this.modalReactivacionAbierto = true;
    this.reacVista = 'plan';
    this.reacPlan = 'EMPRENDEDOR';
    this.codigoReactivacion = '';
    this.errorReactivacion = '';
    this.activandoReactivacion = false;
    if (this.reacPrecios.length === 0) {
      this.pagos.getPlanPrecios().subscribe({ next: p => { this.reacPrecios = p; this.cdr.detectChanges(); }, error: () => {} });
    }
  }

  cerrarModalReactivacion(): void {
    this.modalReactivacionAbierto = false;
    this.reacVista = 'plan';
    this.reacPlan = 'EMPRENDEDOR';
    this.reacPagando = false;
    this.reacProveedorActivo = null;
    this.reacError = '';
    this.codigoReactivacion = '';
    this.errorReactivacion = '';
    this.activandoReactivacion = false;
  }

  waReactivacionUrl(): string {
    const pais = PAISES.find(p => p.id === (this.configForm?.paisCodigo ?? 'UY')) ?? PAISES.find(p => p.id === 'UY')!;
    const slug = this.usuario?.tenantId ?? '';
    const nombre = this.configForm?.nombre || slug;
    const plan = this.reacPlan === 'PROFESIONAL' ? 'Profesional' : 'Emprendedor';
    const msg = encodeURIComponent(
      `Hola, quiero renovar la suscripción de mi barbería: ${nombre} (${slug}). Plan: ${plan}.`
    );
    return `whatsapp://send?phone=${pais.telefonoWhatsapp}&text=${msg}`;
  }

  reacPrecioFormateado(planKey: 'EMPRENDEDOR' | 'PROFESIONAL'): string {
    const tipo = planKey === 'PROFESIONAL' ? 'PLAN_PROFESIONAL' : 'PLAN_EMPRENDEDOR';
    const pais = PAISES.find(p => p.id === (this.configForm?.paisCodigo ?? 'UY')) ?? PAISES[1];
    const plan = this.reacPrecios.find(p => p.tipo === tipo);
    if (!plan) return '';
    const precio = precioProveedor(plan, pais.proveedoresOnline[0]);
    return precio ? formatoPrecio(precio) : '';
  }

  get reacProveedoresOnline(): Proveedor[] {
    return (PAISES.find(p => p.id === (this.configForm?.paisCodigo ?? 'UY'))?.proveedoresOnline ?? ['PAYPAL']) as Proveedor[];
  }

  private get reacPlanTipo(): PlanTipo {
    return this.reacPlan === 'PROFESIONAL' ? 'PLAN_PROFESIONAL' : 'PLAN_EMPRENDEDOR';
  }

  reacPagarOnline(proveedor: Proveedor): void {
    if (this.reacPagando) return;
    const slug = this.usuario?.tenantId;
    if (!slug) return;
    this.reacPagando = true;
    this.reacProveedorActivo = proveedor;
    this.reacError = '';
    this.pagos.iniciarPago(proveedor, this.reacPlanTipo, slug).subscribe({
      next: checkout => {
        try { this.pagos.irAlCheckout(checkout.checkoutUrl); }
        catch { this.reacError = 'No pudimos abrir el pago. Intentá de nuevo.'; this.reacPagando = false; this.reacProveedorActivo = null; }
      },
      error: e => { this.reacError = PagoService.mensajeError(e); this.reacPagando = false; this.reacProveedorActivo = null; }
    });
  }

  abrirWhatsAppYMostrarCodigo(): void {
    window.open(this.waReactivacionUrl(), '_blank');
    this.reacVista = 'codigo';
  }

  activarReactivacion(): void {
    if (this.activandoReactivacion) return;
    const slug = this.usuario?.tenantId;
    if (!slug) return;
    this.activandoReactivacion = true;
    this.errorReactivacion = '';
    this.negocio.renovarSuscripcion(slug, this.codigoReactivacion).subscribe({
      next: () => window.location.reload(),
      error: (e: { error?: { mensaje?: string } }) => {
        this.errorReactivacion = e.error?.mensaje || 'Código inválido o vencido';
        this.activandoReactivacion = false;
        this.cdr.detectChanges();
      }
    });
  }

  // Clientes
  clientes: ClienteResumen[] = [];
  clientesFiltro = '';
  cargandoClientes = false;
  clienteExpandido: string | null = null;
  historialCliente: Turno[] = [];
  cargandoHistorial = false;
  notaClienteEditando = '';
  guardandoNota = false;

  // Turnos
  turnos: Turno[] = [];
  fechaFiltro = '';
  reasignandoId: number | null = null;
  reasignarBarberoId = '';

  // Nueva reserva manual (admin)
  mostrarModalReserva = false;
  reservaManualForm = this.reservaManualVacia();
  rmTelLocal = '';
  slotsReservaManual: SlotDisponible[] = [];
  cargandoSlotsManual = false;
  enviandoReservaManual = false;
  errorReservaManual = '';

  get rmCfg() { return this.negocio.paisTelCfg(this.configForm.paisCodigo || 'UY'); }
  get rmPrefijo(): string { return '+' + this.rmCfg.prefijo; }
  get rmValido(): boolean {
    if (!this.rmTelLocal) return true;
    return this.phoneValidator.validate(this.rmTelLocal, this.configForm.paisCodigo || 'UY').ok;
  }
  rmTelTouched = false;
  get rmValidation() {
    return this.phoneValidator.validate(this.rmTelLocal, this.configForm.paisCodigo || 'UY', this.rmTelTouched);
  }
  get rmMaxLength(): number {
    return this.phoneValidator.maxLength(this.configForm.paisCodigo || 'UY');
  }
  onRmTelInput(e: Event) {
    const input = e.target as HTMLInputElement;
    const val = input.value.replace(/\D/g, '');
    const max = this.rmMaxLength;
    this.rmTelLocal = val.length > max ? val.slice(0, max) : val;
    input.value = this.rmTelLocal;
    if (!this.rmTelLocal) this.rmTelTouched = false;
  }
  onRmTelBlur() { this.rmTelTouched = true; }
  turnoConfirmado: { paciente: string; telefono: string; fecha: string; hora: string; barberoNombre: string } | null = null;
  readonly minDate = new Date().toISOString().split('T')[0];

  // Servicios
  servicios: Servicio[] = [];
  mostrarModalServicio = false;
  editandoServicio = false;
  servicioForm: Servicio = this.servicioVacio();
  servicioEditandoId: number | null = null;
  servicioFotos: FotoSlot[] = this.fotoSlotsVacios();
  subiendoFotos = false;

  // Barberos
  barberos: Barbero[] = [];
  mostrarModalBarbero = false;
  editandoBarbero = false;
  barberoForm: Barbero = this.barberoVacio();
  barberoEmail = '';
  private barberoEmailOriginal = '';
  barberoEditandoId: number | null = null;
  barberoFoto: FotoSlot = { file: null, preview: '', url: '' };
  subiendoBarberoFoto = false;
  barberoHorariosId: number | null = null;
  mostrarModalHorarios = false;
  horariosActivos: HorarioBarbero[] = [];
  diasSemana = [1, 2, 3, 4, 5, 6, 7];
  nombreDia = (d: number) => DIAS[d];
  horarioNegocioMap = signal<Map<number, HorarioNegocioDia>>(new Map());
  diasPermitidos = computed(() => {
    const m = this.horarioNegocioMap();
    return m.size > 0 ? Array.from(m.keys()) : this.diasSemana;
  });

  // Usuarios de barberos
  usuariosBarbero: UsuarioAdmin[] = [];
  mostrarModalCrearUsuario = false;
  mostrarModalResetPass = false;
  mostrarModalCredencial = false;
  barberoParaUsuario: Barbero | null = null;
  usuarioParaReset: UsuarioAdmin | null = null;
  nuevoUsuarioForm = { username: '', password: '' };
  nuevaPassForm = { password: '' };
  credencialMostrada: { username: string; password: string } | null = null;
  errorUsuario = '';
  // Visibilidad de contraseñas
  showAdminPass  = { actual: false, nueva: false, conf: false };
  showCrearPass  = false;
  showResetField = false;
  // Turnos por barbero (panel barberos)
  barberoExpandidoId: number | null = null;
  turnosHoy: Turno[] = [];
  cargandoTurnosHoy = false;
  // Cambio de contraseña del admin
  // En la demo la contraseña solo la cambia el superadmin: el login muestra la que él defina
  get esDemo(): boolean {
    return this.usuario?.tenantId === DEMO_SLUG;
  }

  mostrarCambioPassAdmin = false;
  cambioPassAdminForm = { actual: '', nueva: '', confirmar: '' };
  errorCambioPassAdmin = '';

  // Bloqueos
  bloqueos: BloqueoHorario[] = [];
  mostrarModalBloqueo = false;
  bloqueoForm: BloqueoHorario = this.bloqueoVacio();

  // Galería
  galeria: Galeria[] = [];
  mostrarModalGaleria = false;
  editandoGaleria = false;
  galeriaForm: Galeria = this.galeriaVacia();
  galeriaEditandoId: number | null = null;
  galeriaFoto: FotoSlot = { file: null, preview: '', url: '' };
  subiendoGaleriaFoto = false;

  // Configuración agente
  agenteContexto = '';
  agenteContextoOriginal = '';
  guardandoContexto = false;
  cargandoContexto = false;

  // Configuración dinámica del landing — wizard modal
  mostrarModalConfig = false;
  configWizardStep = 1;
  readonly CONFIG_STEPS = [
    { label: 'Identidad' },
    { label: 'Contacto' },
    { label: 'Horarios' },
    { label: 'Testimonios' },
    { label: 'Apariencia' },
  ];
  logoFile: File | null = null;
  logoPreview = '';
  subiendoLogo = false;
  heroBgPreview = '';
  subiendoHeroBg = false;

  scheduleBuilder = [
    { dia: 1, nombre: 'Lunes',     abierto: false, inicio: '09:00', fin: '18:00' },
    { dia: 2, nombre: 'Martes',    abierto: true,  inicio: '09:00', fin: '20:00' },
    { dia: 3, nombre: 'Miércoles', abierto: true,  inicio: '09:00', fin: '20:00' },
    { dia: 4, nombre: 'Jueves',    abierto: true,  inicio: '09:00', fin: '20:00' },
    { dia: 5, nombre: 'Viernes',   abierto: true,  inicio: '09:00', fin: '20:00' },
    { dia: 6, nombre: 'Sábado',    abierto: true,  inicio: '10:00', fin: '15:00' },
    { dia: 7, nombre: 'Domingo',   abierto: false,  inicio: '10:00', fin: '15:00' },
  ];

  buildHorarioStrings(): void {
    const abiertos = this.scheduleBuilder.filter(d => d.abierto);
    if (!abiertos.length) {
      this.configForm.horario1 = 'Lunes a Domingo: Cerrado';
      this.configForm.horario2 = '';
      this.configForm.horario3 = '';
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
    this.configForm.horario1 = grupos[0] ?? '';
    this.configForm.horario2 = grupos[1] ?? '';
    this.configForm.horario3 = grupos[2] ?? '';
  }

  configForm: NegocioConfig = {
    nombre: '', tagline: '', heroTitulo1: '', heroTitulo2: '',
    heroDesc: '', footerDesc: '', direccion: '', telefono: '',
    email: '', whatsapp: '', instagramHandle: '',
    timeZone: 'America/Montevideo',
    horario1: '', horario2: '', horario3: '',
    t1Nombre: '', t1Iniciales: '', t1Servicio: '', t1Texto: '',
    t2Nombre: '', t2Iniciales: '', t2Servicio: '', t2Texto: '',
    t3Nombre: '', t3Iniciales: '', t3Servicio: '', t3Texto: '',
    colorPrimario: '#c9a84c', colorFondo: '#0A0A10', colorTexto: '#F0ECE0',
    logoUrl: '', moneda: 'UYU', paisCodigo: 'UY',
  };
  cargandoConfig = false;
  guardandoConfig = false;

  configWaLocal = '';

  get waAdminCfg() { return this.negocio.paisTelCfg(this.configForm.paisCodigo || 'UY'); }
  get waAdminPrefijo(): string { return '+' + this.waAdminCfg.prefijo; }
  get waAdminValido(): boolean {
    if (!this.configWaLocal) return true;
    return this.phoneValidator.validate(this.configWaLocal, this.configForm.paisCodigo || 'UY').ok;
  }
  waTelTouched = false;
  get waAdminValidation() {
    return this.phoneValidator.validate(this.configWaLocal, this.configForm.paisCodigo || 'UY', this.waTelTouched);
  }
  get waMaxLength(): number {
    return this.phoneValidator.maxLength(this.configForm.paisCodigo || 'UY');
  }

  emailTouched = false;
  get emailError(): string | null {
    if (!this.emailTouched) return null;
    return this.phoneValidator.validateEmail(this.configForm.email || '');
  }

  private _syncWaLocal() {
    const cfg = this.waAdminCfg;
    const full = (this.configForm.whatsapp || '').replace(/\D/g, '');
    this.configWaLocal = full.startsWith(cfg.prefijo) ? full.slice(cfg.prefijo.length) : full;
  }

  onWaAdminInput(e: Event) {
    const input = e.target as HTMLInputElement;
    const val = input.value.replace(/\D/g, '');
    const max = this.waMaxLength;
    this.configWaLocal = val.length > max ? val.slice(0, max) : val;
    input.value = this.configWaLocal;
    this.configForm.whatsapp = this.configWaLocal ? this.waAdminCfg.prefijo + this.configWaLocal : '';
    if (!this.configWaLocal) this.waTelTouched = false;
  }
  onWaAdminBlur() { this.waTelTouched = true; }

  private _paletteOriginal = { primario: '#c9a84c', fondo: '#0A0A10', texto: '#F0ECE0' };

  abrirModalConfig() {
    if (this.esDemo) { this.alertDemo('config'); return; }
    this.configWizardStep = 1;
    this._paletteOriginal = {
      primario: this.configForm.colorPrimario || '#c9a84c',
      fondo:    this.configForm.colorFondo    || '#0A0A10',
      texto:    this.configForm.colorTexto    || '#F0ECE0',
    };
    this.mostrarModalConfig = true;
    if (!this.configForm.nombre) this.cargarConfig();
  }

  cerrarModalConfig() {
    this.negocio.applyBrandColor(this._paletteOriginal.primario);
    this.negocio.applyBackgroundColor(this._paletteOriginal.fondo);
    this.negocio.applyTextColor(this._paletteOriginal.texto);
    this.mostrarModalConfig = false;
  }

  resetColores() {
    this.configForm.colorPrimario = this._paletteOriginal.primario;
    this.configForm.colorFondo    = this._paletteOriginal.fondo;
    this.configForm.colorTexto    = this._paletteOriginal.texto;
    this.negocio.applyBrandColor(this._paletteOriginal.primario);
    this.negocio.applyBackgroundColor(this._paletteOriginal.fondo);
    this.negocio.applyTextColor(this._paletteOriginal.texto);
  }

  onColorInput(e: Event) {
    const hex = (e.target as HTMLInputElement).value;
    this.configForm.colorPrimario = hex;
    this.negocio.applyBrandColor(hex);
  }

  onColorHexChange(hex: string) { this.negocio.applyBrandColor(hex); }

  onFondoInput(e: Event) {
    const hex = (e.target as HTMLInputElement).value;
    this.configForm.colorFondo = hex;
    this.negocio.applyBackgroundColor(hex);
  }

  onFondoHexChange(hex: string) { this.negocio.applyBackgroundColor(hex); }

  onTextoInput(e: Event) {
    const hex = (e.target as HTMLInputElement).value;
    this.configForm.colorTexto = hex;
    this.negocio.applyTextColor(hex);
  }

  onTextoHexChange(hex: string) { this.negocio.applyTextColor(hex); }

  cargarConfig() {
    this.cargandoConfig = true;
    this.negocio.getConfig().subscribe({
      next: c => {
        const noVacios = Object.fromEntries(
          Object.entries(c).filter(([, v]) => v !== null && v !== undefined && v !== '')
        );
        this.configForm = { ...this.configForm, ...noVacios };
        this._syncWaLocal();
        if (c.diasRestantes !== undefined) {
          this.diasHastaVencimiento = c.diasRestantes;
          this.diasTotalesPeriodo = c.diasTotalesPeriodo ?? 14;
          this.esTrial = c.esTrial ?? false;
          this.planNombre = c.planNombre ?? '';
        }
        this.maxFotos = c.maxFotos ?? 10;
        this.modoLectura = !!(c.modoLectura);
        this.cargandoConfig = false;
        this.cdr.detectChanges();
      },
      error: () => { this.cargandoConfig = false; }
    });
    // Cargar horario estructurado del negocio y poblar scheduleBuilder
    this.negocio.getHorarioNegocio().subscribe({ next: dias => {
      if (dias.length) {
        this.scheduleBuilder.forEach(row => {
          const hn = dias.find(d => d.diaSemana === row.dia);
          row.abierto = !!hn;
          if (hn) { row.inicio = hn.horaInicio; row.fin = hn.horaFin; }
        });
        this.cdr.detectChanges();
      }
    }});
  }

  onLogoSeleccionado(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.logoFile = file;
    const reader = new FileReader();
    reader.onload = (e) => { this.logoPreview = e.target?.result as string; this.cdr.detectChanges(); };
    reader.readAsDataURL(file);
    this.subiendoLogo = true;
    this.negocio.uploadImagen(file).subscribe({
      next: res => { this.configForm.logoUrl = res.url; this.subiendoLogo = false; this.cdr.detectChanges(); },
      error: () => { this.subiendoLogo = false; this.alert.error('Error al subir el logo'); }
    });
  }

  onHeroBgSeleccionado(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => { this.heroBgPreview = e.target?.result as string; this.cdr.detectChanges(); };
    reader.readAsDataURL(file);
    this.subiendoHeroBg = true;
    this.negocio.uploadImagen(file).subscribe({
      next: res => { this.configForm.heroBgUrl = res.url; this.subiendoHeroBg = false; this.cdr.detectChanges(); },
      error: () => { this.subiendoHeroBg = false; this.alert.error('Error al subir la imagen de fondo'); }
    });
  }

  guardarConfig() {
    if (this.modoLectura) return;
    this.buildHorarioStrings();
    const waDigits = this.configWaLocal.replace(/\D/g, '');
    this.configForm.whatsapp = waDigits ? this.waAdminCfg.prefijo + waDigits : '';
    this.alert.confirm({
      title: '¿Guardar configuración?',
      html: `Los cambios del landing de <strong>${this.esc(this.configForm.nombre || 'el negocio')}</strong> se publicarán inmediatamente.`,
      confirmText: 'Sí, guardar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.guardandoConfig = true;
      // Guardar horarios estructurados del negocio en paralelo con la config general
      const diasAbiertos: HorarioNegocioDia[] = this.scheduleBuilder
        .filter(d => d.abierto)
        .map(d => ({ diaSemana: d.dia, horaInicio: d.inicio, horaFin: d.fin }));
      this.negocio.setHorarioNegocio(diasAbiertos).subscribe({
        next: dias => {
          const m = new Map<number, HorarioNegocioDia>();
          dias.forEach(d => m.set(d.diaSemana, d));
          this.horarioNegocioMap.set(m);
        }
      });
      this.negocio.updateConfig(this.configForm).subscribe({
        next: c => {
          this.configForm = { ...c };
          this.guardandoConfig = false;
          this.mostrarModalConfig = false;
          this.cdr.detectChanges();
          this.alert.success('Configuración guardada');
        },
        error: () => {
          this.guardandoConfig = false;
          this.alert.error('Error al guardar la configuración');
        }
      });
    });
  }

  constructor(
    private negocio: NegocioService,
    private cdr: ChangeDetectorRef,
    private auth: AuthService,
    private router: Router,
    private route: ActivatedRoute,
    private zone: NgZone,
    private pagos: PagoService,
    private alert: AlertService,
    private onboarding: OnboardingService,
    private phoneValidator: PhoneValidatorService,
    private tenantCtx: TenantContextService
  ) {}

  sidebarCollapsed = false;
  sidebarOpen = false;
  revisionAgenda = 0;
  turnoAgenda: Turno | null = null;
  private focoAgenda: HTMLElement | null = null;

  abrirDetalleAgenda(turno: Turno) {
    this.focoAgenda = document.activeElement as HTMLElement;
    this.cancelarReasignar();
    this.turnoAgenda = turno;
    setTimeout(() => document.querySelector<HTMLButtonElement>('.agenda-detail .btn-close-custom')?.focus());
  }

  cerrarDetalleAgenda() {
    this.turnoAgenda = null;
    this.cancelarReasignar();
    setTimeout(() => {
      if (this.focoAgenda?.isConnected) this.focoAgenda.focus();
      else document.querySelector<HTMLButtonElement>('#admin-tab-agenda')?.focus();
    });
  }

  nuevaReservaAgenda(datos: { fecha: string; barberoId: string }) {
    this.abrirModalReserva();
    this.reservaManualForm.fecha = datos.fecha;
    this.reservaManualForm.barberoId = datos.barberoId;
  }

  eliminarTurnoAgenda(turno: Turno) {
    this.alert.confirm({
      title: '¿Eliminar reserva?',
      html: `La reserva de <strong>${this.esc(turno.paciente)}</strong> del ${this.esc(turno.fecha)} a las ${this.esc(turno.hora)} se eliminará permanentemente.`,
      confirmText: 'Sí, eliminar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarTurno(turno.id!).subscribe({
        next: () => {
          this.turnos = this.turnos.filter(t => t.id !== turno.id);
          this.cerrarDetalleAgenda();
          this.revisionAgenda++;
          this.alert.success('Reserva eliminada');
          this.cdr.detectChanges();
        },
        error: () => this.alert.error('Error al eliminar la reserva')
      });
    });
  }

  toggleSidebar() {
    if (window.innerWidth <= 768) {
      this.sidebarOpen = !this.sidebarOpen;
    } else {
      this.sidebarCollapsed = !this.sidebarCollapsed;
    }
  }

  get tituloSeccion(): string {
    return ({ dashboard: 'Resumen del negocio', agenda: 'Agenda', turnos: 'Reservas', clientes: 'Clientes',
      servicios: 'Servicios', barberos: 'Barberos', bloqueos: 'Bloqueos',
      galeria: 'Galería', agente: 'Asistente', integraciones: 'Integraciones' })[this.tabActiva];
  }

  private fechaLocal(d = new Date()): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  verReservasHoy() {
    this.fechaFiltro = this.dashboardHoy?.fecha || this.fechaLocal();
    this.tabActiva = 'turnos';
  }

  get turnosRecientesHoy(): Turno[] {
    const hoy = this.dashboardHoy?.fecha || this.fechaLocal();
    return this.turnosDashboard
      .filter(t => t.fecha === hoy)
      .sort((a, b) => (a.hora || '').localeCompare(b.hora || '', undefined, { numeric: true }))
      .slice(0, 6);
  }

  ngAfterViewInit() {
    this.zone.runOutsideAngular(() => {
      gsap.from('.admin-topbar-pro', { y: -28, opacity: 0, duration: 0.5, ease: 'power3.out' });
      // En móvil no animar el sidebar — GSAP sobreescribiría el translateX(-100%) del CSS
      if (window.innerWidth > 768) {
        gsap.from('.admin-sidebar', { x: -28, opacity: 0, duration: 0.5, ease: 'power2.out', delay: 0.1 });
      }
      gsap.from('.admin-tab-panel', { y: 28, opacity: 0, duration: 0.45, ease: 'power2.out', delay: 0.28 });
    });
  }

  cerrarSesion() {
    const slug = this.usuario?.tenantId;
    if (slug === 'barberia-demo') {
      try { localStorage.setItem('login_tab', 'dueno'); } catch {}
      this.auth.logout();
      this.router.navigate([`/${slug}`]);
      return;
    }
    this.alert.confirm({
      title: '¿Cerrar sesión?',
      html: 'Tu sesión se cerrará. Necesitarás ingresar tus credenciales nuevamente.',
      confirmText: 'Sí, salir',
      cancelText: 'Quedarme',
    }).then(confirmed => {
      if (!confirmed) return;
      try { localStorage.setItem('login_tab', 'dueno'); } catch {}
      this.auth.logout();
      this.router.navigate([slug ? `/${slug}/login` : '/login']);
    });
  }

  get esAdminDemo(): boolean {
    return this.usuario?.tenantId === 'barberia-demo';
  }

  mostrarModalBarberoDemo = false;

  irAgendaBarberoDemo(): void {
    this.mostrarModalBarberoDemo = true;
  }

  confirmarVerBarberoDemo(barbero: Barbero): void {
    this.mostrarModalBarberoDemo = false;
    try {
      localStorage.setItem('login_tab', 'barbero');
      localStorage.setItem('demo_barbero_id', String(barbero.id!));
    } catch {}
    this.auth.logout();
    this.router.navigate(['/barberia-demo/login']);
  }

  irAlSitio() {
    const slug = this.usuario?.tenantId;
    if (slug) {
      sessionStorage.setItem('desde-panel', '1');
      this.router.navigate([`/${slug}`]);
    }
  }

  get landingUrl(): string {
    const slug = this.usuario?.tenantId;
    return slug ? `${window.location.origin}/${slug}` : '';
  }

  urlCopiada = false;
  copiarUrl(): void {
    if (!this.landingUrl || this.modoLectura) return;
    navigator.clipboard.writeText(this.landingUrl).then(() => {
      this.urlCopiada = true;
      this.cdr.detectChanges();
      setTimeout(() => { this.urlCopiada = false; this.cdr.detectChanges(); }, 2000);
    }).catch(() => {
      const el = document.createElement('textarea');
      el.value = this.landingUrl;
      el.style.position = 'fixed'; el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      this.urlCopiada = true;
      this.cdr.detectChanges();
      setTimeout(() => { this.urlCopiada = false; this.cdr.detectChanges(); }, 2000);
    });
  }

  ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('slug');
    if (slug) this.tenantCtx.setSlug(slug);
    this.usuario = this.auth.getUser();
    this.phoneValidator.loadCodes();
    this.cargarOnboarding();
    this.cargarConfig();
    this.cargarDashboard();
    this.cargarServicios();
    this.cargarCategorias();
    this.cargarBarberos();
    this.manifestLink = document.querySelector('link[rel="manifest"]');
    if (this.manifestLink) this.manifestLink.href = '/manifest-panel.webmanifest';
    this.iniciarPolling();
  }

  private pollInterval: ReturnType<typeof setInterval> | null = null;
  private demoBarberoChannel: BroadcastChannel | null = null;
  private onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      if (this.tabActiva === 'dashboard') this.refrescarStatsHoy();
      if (this.esDemo) this.cargarBarberos();
    }
  };

  private iniciarPolling() {
    this.detenerPolling();
    this.pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible' && this.tabActiva === 'dashboard') {
        this.refrescarStatsHoy();
      }
    }, 60_000);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (this.esDemo && typeof BroadcastChannel !== 'undefined') {
      this.demoBarberoChannel = new BroadcastChannel('demo-barberos');
      this.demoBarberoChannel.onmessage = () => { this.cargarBarberos(); };
    }
  }

  private detenerPolling() {
    if (this.pollInterval) { clearInterval(this.pollInterval); this.pollInterval = null; }
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.demoBarberoChannel?.close();
    this.demoBarberoChannel = null;
  }

  ngOnDestroy(): void {
    this.detenerPolling();
    if (this.manifestLink) this.manifestLink.href = '/manifest.webmanifest';
  }

  private buildSetTab(): (tab: string) => void {
    return (tab: string) => {
      this.tabActiva = tab as 'dashboard' | 'turnos' | 'clientes' | 'servicios' | 'barberos' | 'bloqueos' | 'galeria' | 'agente' | 'integraciones';
      this.cdr.detectChanges();
    };
  }

  cargarOnboarding() {
    if (this.esDemo) {
      if (!sessionStorage.getItem('corteo-demo-tour')) {
        setTimeout(() => {
          this.onboarding.iniciarTour(
            () => { sessionStorage.setItem('corteo-demo-tour', '1'); },
            this.buildSetTab()
          );
        }, 600);
      }
      return;
    }
    this.onboarding.getStatus().subscribe({
      next: s => {
        if (!s.tourVisto) {
          setTimeout(() => this.onboarding.iniciarTour(undefined, this.buildSetTab()), 600);
        }
      },
      error: () => {}
    });
  }

  relanzarTour() {
    this.onboarding.iniciarTour(undefined, this.buildSetTab());
  }

  cargarDashboard() {
    const solicitud = ++this.solicitudHoy;
    this.cargandoDashboard = true;
    this.errorDashboard = '';
    this.errorReservasDashboard = '';
    this.cargandoReservasDashboard = true;
    if (this.periodoActivo !== 'hoy') this.seleccionarPeriodo(this.periodoActivo);
    this.negocio.getDashboardHoy().subscribe({
      next: d => {
        if (solicitud !== this.solicitudHoy) return;
        this.dashboardHoy = d;
        this.cargandoDashboard = false;
        this.negocio.getTurnos(d.fecha || this.fechaLocal()).subscribe({
          next: turnos => {
            if (solicitud !== this.solicitudHoy) return;
            this.turnosDashboard = turnos;
            this.cargandoReservasDashboard = false;
            this.cdr.detectChanges();
          },
          error: () => {
            if (solicitud !== this.solicitudHoy) return;
            this.errorReservasDashboard = 'No pudimos cargar las reservas. Intentá actualizar.';
            this.cargandoReservasDashboard = false;
            this.cdr.detectChanges();
          }
        });
        this.cdr.detectChanges();
        this.animateStatCards();
      },
      error: err => {
        if (solicitud !== this.solicitudHoy) return;
        console.error('[Dashboard] Error al cargar resumen:', err);
        this.dashboardHoy = null;
        this.cargandoDashboard = false;
        this.cargandoReservasDashboard = false;
        this.errorDashboard = 'No pudimos cargar el resumen. Intentá actualizar.';
        this.cdr.detectChanges();
      }
    });
  }

  private calcSemana(): { desde: string; hasta: string } {
    const hoy = new Date();
    const diaSemana = (hoy.getDay() + 6) % 7; // 0=lun
    const lunes = new Date(hoy);
    lunes.setDate(hoy.getDate() - diaSemana + this.periodoOffset * 7);
    const domingo = new Date(lunes);
    domingo.setDate(lunes.getDate() + 6);
    return { desde: this.fechaLocal(lunes), hasta: this.fechaLocal(domingo) };
  }

  private calcMes(): { desde: string; hasta: string } {
    const hoy = new Date();
    const mes = hoy.getMonth() + this.periodoOffset;
    const desde = new Date(hoy.getFullYear(), mes, 1);
    const hasta = new Date(hoy.getFullYear(), mes + 1, 0);
    return { desde: this.fechaLocal(desde), hasta: this.fechaLocal(hasta) };
  }

  get periodoLabel(): string {
    if (this.periodoActivo === 'semana') {
      const { desde, hasta } = this.calcSemana();
      const d = new Date(desde + 'T00:00:00');
      const h = new Date(hasta + 'T00:00:00');
      const meses = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
      const inicio = `${d.getDate()} ${meses[d.getMonth()]}`;
      const fin = d.getMonth() === h.getMonth()
        ? `${h.getDate()}`
        : `${h.getDate()} ${meses[h.getMonth()]}`;
      return `${inicio}–${fin} ${h.getFullYear()}`;
    }
    if (this.periodoActivo === 'mes') {
      const hoy = new Date();
      const mes = hoy.getMonth() + this.periodoOffset;
      const fecha = new Date(hoy.getFullYear(), mes, 1);
      return fecha.toLocaleDateString('es', { month: 'long', year: 'numeric' });
    }
    return '';
  }

  navAnterior() { this.periodoOffset--; this.seleccionarPeriodo(this.periodoActivo); }
  navSiguiente() { if (this.periodoOffset < 0) { this.periodoOffset++; this.seleccionarPeriodo(this.periodoActivo); } }

  imprimir(): void { window.print(); }

  exportarDashboardCSV(): void {
    const safe = (v: unknown) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const row = (...cells: unknown[]) => cells.map(safe).join(',');
    const lines: string[] = [];

    if (this.periodoActivo === 'hoy' && this.dashboardHoy) {
      const d = this.dashboardHoy;
      lines.push(row('Resumen del día', d.fecha));
      lines.push(row('Total', 'Reservados', 'Completados', 'Cancelados', 'Ingreso estimado ($)', 'Ingreso real ($)'));
      lines.push(row(d.total, d.reservados, d.completados, d.cancelados, d.ingresoEstimado, d.ingresoReal));
      lines.push('');
      lines.push(row('Desglose por barbero'));
      lines.push(row('Barbero', 'Total', 'Completados'));
      for (const b of d.porBarbero) lines.push(row(b.nombre, b.total, b.completados));
    } else if (this.dashboardRango) {
      const d = this.dashboardRango;
      lines.push(row('Período', `${d.desde} a ${d.hasta}`));
      lines.push(row('Total', 'Reservados', 'Completados', 'Cancelados', 'Ingreso estimado ($)', 'Ingreso real ($)'));
      lines.push(row(d.total, d.reservados, d.completados, d.cancelados, d.ingresoEstimado, d.ingresoReal));
      lines.push('');
      lines.push(row('Serie diaria'));
      lines.push(row('Fecha', 'Total', 'Completados'));
      for (const s of d.serieDiaria) lines.push(row(s.fecha, s.total, s.completados));
      lines.push('');
      lines.push(row('Ranking de barberos'));
      lines.push(row('Barbero', 'Total', 'Completados', 'Ingreso ($)'));
      for (const b of d.rankingBarberos) lines.push(row(b.nombre, b.total, b.completados, b.ingreso));
      lines.push('');
      lines.push(row('Servicios más solicitados'));
      lines.push(row('Servicio', 'Cantidad'));
      for (const s of d.rankingServicios) lines.push(row(s.servicio, s.cantidad));
    }

    if (!lines.length) return;
    const csv = '﻿' + lines.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const label = this.periodoActivo === 'hoy'
      ? (this.dashboardHoy?.fecha ?? 'hoy')
      : `${this.dashboardRango?.desde}_${this.dashboardRango?.hasta}`;
    a.download = `reporte-${label}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  seleccionarPeriodo(p: PeriodoDashboard) {
    const solicitud = ++this.solicitudRango;
    this.periodoActivo = p;
    this.errorRango = '';
    this.dashboardRango = null;
    if (p === 'hoy') { this.cargandoRango = false; this.cargarDashboard(); return; }
    const fmt = (d: Date) => this.fechaLocal(d);
    let desde: string;
    let hasta: string;
    if (p === 'semana') {
      ({ desde, hasta } = this.calcSemana());
    } else {
      ({ desde, hasta } = this.calcMes());
    }
    if (!this.clientesResumen) this.cargarClientesResumen();
    this.cargandoRango = true;
    this.negocio.getDashboardRango(desde, hasta).subscribe({
      next: d => {
        if (solicitud !== this.solicitudRango) return;
        this.dashboardRango = d; this.cargandoRango = false; this.cdr.detectChanges(); this.animateStatCards();
      },
      error: () => {
        if (solicitud !== this.solicitudRango) return;
        this.cargandoRango = false;
        this.errorRango = 'No pudimos cargar este período. Intentá actualizar.';
        this.cdr.detectChanges();
      }
    });
  }

  get maxRankingBarbero(): number {
    return Math.max(1, ...(this.dashboardRango?.rankingBarberos.map(b => b.total) ?? [0]));
  }
  get maxRankingServicio(): number {
    return Math.max(1, ...(this.dashboardRango?.rankingServicios.map(s => s.cantidad) ?? [0]));
  }

  get mejorDiaDelPeriodo(): { fecha: string; total: number } | null {
    const serie = this.dashboardRango?.serieDiaria;
    if (!serie || serie.length === 0) return null;
    return serie.reduce((best, d) => d.total > best.total ? d : best);
  }

  clientesResumen: { total: number; nuevos: number; recurrentes: number } | null = null;

  get clientesNuevos(): number {
    return this.clientesResumen?.nuevos ?? 0;
  }

  get clientesRecurrentes(): number {
    return this.clientesResumen?.recurrentes ?? 0;
  }

  get clientesTotal(): number {
    return this.clientesResumen?.total ?? 0;
  }

  cargarClientesResumen() {
    this.negocio.getClientesResumen().subscribe({
      next: r => { this.clientesResumen = r; this.cdr.detectChanges(); },
      error: () => {}
    });
  }

  rankingBarberoEnPeriodo(barberoId: number) {
    return this.dashboardRango?.rankingBarberos.find(b => b.barberoId === barberoId) ?? null;
  }

  get tasaCompletado(): number {
    const d = this.dashboardRango;
    if (!d || d.total === 0) return 0;
    return Math.round((d.completados / d.total) * 100);
  }

  get maxSerieDiaria(): number {
    return Math.max(1, ...(this.dashboardRango?.serieDiaria.map(d => d.total) ?? [0]));
  }

  private animateStatCards() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.zone.runOutsideAngular(() => {
      setTimeout(() => {
        gsap.fromTo('.kpi-card', { y: 10, opacity: 0 }, {
          y: 0, opacity: 1, duration: 0.3, stagger: 0.04,
          ease: 'power2.out', clearProps: 'transform,opacity', overwrite: true
        });
      }, 0);
    });
  }

  // ── Clientes ──────────────────────────────────────────────────────

  clientesHayMas = false;
  cargandoMasClientes = false;
  private clientesPagina = 0;
  private clientesSolicitud = 0;
  private clientesBusquedaTimer: ReturnType<typeof setTimeout> | null = null;

  get clientesFiltrados(): ClienteResumen[] {
    return this.clientes;
  }

  buscarClientes() {
    if (this.clientesBusquedaTimer) clearTimeout(this.clientesBusquedaTimer);
    this.clientesBusquedaTimer = setTimeout(() => this.cargarClientes(), 300);
  }

  cargarClientes() {
    const solicitud = ++this.clientesSolicitud;
    this.clientesPagina = 0;
    this.cargandoClientes = true;
    this.negocio.getClientes(this.clientesFiltro, 0).subscribe({
      next: r => {
        if (solicitud !== this.clientesSolicitud) return;
        this.clientes = r.items;
        this.clientesHayMas = r.hayMas;
        this.cargandoClientes = false;
        this.cdr.detectChanges();
      },
      error: () => { if (solicitud === this.clientesSolicitud) { this.cargandoClientes = false; this.cdr.detectChanges(); } }
    });
  }

  cargarMasClientes() {
    if (this.cargandoMasClientes || !this.clientesHayMas) return;
    const solicitud = this.clientesSolicitud;
    this.cargandoMasClientes = true;
    this.negocio.getClientes(this.clientesFiltro, this.clientesPagina + 1).subscribe({
      next: r => {
        if (solicitud !== this.clientesSolicitud) return;
        this.clientesPagina++;
        this.clientes = [...this.clientes, ...r.items];
        this.clientesHayMas = r.hayMas;
        this.cargandoMasClientes = false;
        this.cdr.detectChanges();
      },
      error: () => { this.cargandoMasClientes = false; this.cdr.detectChanges(); }
    });
  }

  toggleHistorial(nombre: string) {
    if (this.clienteExpandido === nombre) {
      this.clienteExpandido = null;
      this.historialCliente = [];
      this.notaClienteEditando = '';
      return;
    }
    this.clienteExpandido = nombre;
    this.historialCliente = [];
    this.notaClienteEditando = '';
    this.cargandoHistorial = true;
    forkJoin({
      historial: this.negocio.getHistorialCliente(nombre),
      nota: this.negocio.getNotasCliente(nombre)
    }).subscribe({
      next: ({ historial, nota }) => {
        this.historialCliente = historial;
        this.notaClienteEditando = nota.notas;
        this.cargandoHistorial = false;
        this.cdr.detectChanges();
      },
      error: () => { this.cargandoHistorial = false; this.cdr.detectChanges(); }
    });
  }

  guardarNotaCliente(nombre: string): void {
    this.guardandoNota = true;
    this.negocio.guardarNotasCliente(nombre, this.notaClienteEditando).subscribe({
      next: () => {
        this.guardandoNota = false;
        this.alert.success('Nota guardada', '');
        this.cdr.detectChanges();
      },
      error: () => {
        this.guardandoNota = false;
        this.alert.error('Error al guardar', 'Intentá de nuevo.');
        this.cdr.detectChanges();
      }
    });
  }

  // ── Turnos ──────────────────────────────────────────────
  cargandoTurnos = false;
  errorTurnos = '';

  cargarTurnos() {
    this.cargandoTurnos = true;
    this.errorTurnos = '';
    const fecha = this.fechaFiltro || undefined;
    this.negocio.getTurnos(fecha).subscribe({
      next: t => {
        this.turnos = t; this.cargandoTurnos = false; this.cdr.detectChanges();
      },
      error: e => { this.errorTurnos = 'Error cargando reservas: ' + (e.message || e.status); this.cargandoTurnos = false; this.cdr.detectChanges(); }
    });
  }
  limpiarFecha() { this.fechaFiltro = ''; this.cargarTurnos(); }

  abrirReasignar(turno: Turno) {
    this.reasignandoId = turno.id!;
    this.reasignarBarberoId = turno.barberoId ? String(turno.barberoId) : '';
  }
  cancelarReasignar() { this.reasignandoId = null; this.reasignarBarberoId = ''; }
  confirmarReasignar(turno: Turno) {
    if (!this.reasignarBarberoId) return;
    const nuevoBarbero = this.barberos.find(b => b.id === +this.reasignarBarberoId);
    this.alert.confirm({
      title: '¿Reasignar turno?',
      html: `El turno del <strong>${this.esc(turno.fecha)} ${this.esc(turno.hora)}</strong> se asignará a <strong>${this.esc(nuevoBarbero?.nombre ?? 'otro barbero')}</strong>.`,
      confirmText: 'Sí, reasignar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.reasignarTurno(turno.id!, +this.reasignarBarberoId).subscribe({
        next: t => {
          turno.barberoId = t.barberoId;
          this.reasignandoId = null;
          this.reasignarBarberoId = '';
          this.alert.success('Turno reasignado');
          this.revisionAgenda++;
          this.cdr.detectChanges();
        },
        error: err => {
          this.alert.error(err.error?.error || 'No se pudo reasignar. El barbero puede no estar disponible en ese horario.');
          this.cancelarReasignar();
        }
      });
    });
  }

  cambiarEstado(turno: Turno, estado: string) {
    const etiqueta = estado === 'COMPLETADO' ? 'completado' : estado === 'CANCELADO' ? 'cancelado' : estado.toLowerCase();
    this.alert.confirm({
      title: '¿Cambiar estado?',
      html: `El turno de <strong>${this.esc(turno.paciente)}</strong> quedará marcado como <strong>${this.esc(etiqueta)}</strong>.`,
      confirmText: 'Sí, cambiar',
      danger: estado === 'CANCELADO',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.actualizarEstado(turno.id!, estado).subscribe({
        next: t => {
          turno.estado = t.estado;
          this.revisionAgenda++;
          // Sincronizar en la lista del dashboard si el turno aparece ahí
          const idx = this.turnosDashboard.findIndex(td => td.id === t.id);
          if (idx >= 0) this.turnosDashboard[idx].estado = t.estado;
          this.cdr.detectChanges();
          // Refrescar stats silenciosamente para reflejar completados/cancelados
          this.refrescarStatsHoy();
        },
        error: () => this.alert.error('Error al cambiar el estado')
      });
    });
  }

  private refrescarStatsHoy() {
    this.negocio.getDashboardHoy().subscribe({
      next: d => { this.dashboardHoy = d; this.cdr.detectChanges(); this.animateStatCards(); },
      error: () => {}
    });
  }
  nombreBarbero(id?: number) {
    return id ? (this.barberos.find(b => b.id === id)?.nombre ?? '—') : '—';
  }
  estadoBadge(e: string) {
    return e === 'RESERVADO' ? 'status-badge status-reservado' : e === 'COMPLETADO' ? 'status-badge status-completado' : 'status-badge status-cancelado';
  }

  // Categorías dinámicas
  categorias: Categoria[] = [];
  mostrarModalCategoria = false;
  editandoCategoria = false;
  categoriaForm: Categoria = this.categoriaVacia();
  categoriaEditandoId: number | null = null;

  readonly EMOJIS_BARBERIA = ['✂️','🪒','💈','🎨','👶','💇','💆','🧔','🕶️','🌟','💰','🔥','⭐','🏆','💎','🧴'];
  categoriaImagenPreview = '';
  subiendoCategoriaImagen = false;

  private categoriaVacia(): Categoria { return { nombre: '', emoji: '✂️', imagenUrl: '', orden: 1 }; }

  cargarCategorias() {
    this.negocio.getCategorias().subscribe({
      next: c => { this.categorias = c; this.cdr.detectChanges(); }
    });
  }

  abrirModalNuevaCategoria() {
    if (this.esDemo) { this.alertDemo('servicios'); return; }
    this.editandoCategoria = false;
    this.categoriaEditandoId = null;
    this.categoriaForm = this.categoriaVacia();
    this.categoriaForm.orden = this.categorias.length + 1;
    this.categoriaImagenPreview = '';
    this.mostrarModalCategoria = true;
  }

  abrirEditarCategoria(c: Categoria) {
    if (this.esDemo) { this.alertDemo('servicios'); return; }
    this.editandoCategoria = true;
    this.categoriaEditandoId = c.id!;
    this.categoriaForm = { ...c };
    this.categoriaImagenPreview = '';
    this.mostrarModalCategoria = true;
  }

  onCategoriaImagenSeleccionada(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => { this.categoriaImagenPreview = e.target?.result as string; this.cdr.detectChanges(); };
    reader.readAsDataURL(file);
    this.subiendoCategoriaImagen = true;
    this.negocio.uploadImagen(file).subscribe({
      next: res => { this.categoriaForm.imagenUrl = res.url; this.subiendoCategoriaImagen = false; this.cdr.detectChanges(); },
      error: () => { this.subiendoCategoriaImagen = false; this.alert.error('Error al subir la imagen'); }
    });
  }

  guardarCategoria() {
    const obs = this.editandoCategoria && this.categoriaEditandoId != null
      ? this.negocio.actualizarCategoria(this.categoriaEditandoId, this.categoriaForm)
      : this.negocio.crearCategoria(this.categoriaForm);
    obs.subscribe({
      next: () => {
        this.mostrarModalCategoria = false;
        this.cargarCategorias();
        this.alert.success(this.editandoCategoria ? 'Categoría actualizada' : 'Categoría creada');
      },
      error: () => this.alert.error('Error al guardar la categoría')
    });
  }

  eliminarCategoria(id: number) {
    if (this.esDemo) { this.alertDemo('servicios'); return; }
    this.alert.confirm({
      title: '¿Eliminar categoría?',
      html: 'Los servicios de esta categoría quedarán sin categoría asignada.',
      confirmText: 'Sí, eliminar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarCategoria(id).subscribe({
        next: () => { this.alert.success('Categoría eliminada'); this.cargarCategorias(); },
        error: () => this.alert.error('Error al eliminar la categoría')
      });
    });
  }

  readonly CATEGORIAS_DEFAULT = [
    { nombre: 'Corte',      emoji: '✂️', orden: 1 },
    { nombre: 'Barba',      emoji: '🪒', orden: 2 },
    { nombre: 'Combo',      emoji: '💈', orden: 3 },
    { nombre: 'Coloración', emoji: '🎨', orden: 4 },
  ];

  cargandoDefecto = false;

  cargarCategoriasPorDefecto() {
    this.cargandoDefecto = true;
    const requests = this.CATEGORIAS_DEFAULT.map(d =>
      this.negocio.crearCategoria({ nombre: d.nombre, emoji: d.emoji, orden: d.orden, activo: true })
    );
    let completadas = 0;
    requests.forEach(r => r.subscribe({
      next: () => { completadas++; if (completadas === requests.length) { this.cargandoDefecto = false; this.cargarCategorias(); } },
      error: () => { this.cargandoDefecto = false; this.alert.error('Error al crear categorías'); this.cargarCategorias(); }
    }));
  }

  get serviciosPorCategoria(): { categoria: string; emoji: string; items: Servicio[] }[] {
    const emojiMap = new Map(this.categorias.map(c => [c.nombre, c.emoji]));
    const ordenMap = new Map(this.categorias.map((c, i) => [c.nombre, c.orden ?? i]));
    const map = new Map<string, Servicio[]>();
    for (const s of this.servicios) {
      const cat = s.categoria || 'Sin categoría';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(s);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => (ordenMap.get(a) ?? 999) - (ordenMap.get(b) ?? 999))
      .map(([cat, items]) => ({ categoria: cat, emoji: emojiMap.get(cat) ?? '✂️', items }));
  }

  get categoriasNombres(): string[] {
    return this.categorias.map(c => c.nombre);
  }

  eliminarTurno(id: number) {
    this.alert.confirm({
      title: '¿Eliminar reserva?',
      html: 'Esta acción no se puede deshacer.',
      confirmText: 'Sí, eliminar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarTurno(id).subscribe({
        next: () => {
          this.turnos = this.turnos.filter(t => t.id !== id);
          this.alert.success('Reserva eliminada');
          this.cdr.detectChanges();
        },
        error: () => this.alert.error('Error al eliminar la reserva')
      });
    });
  }

  img(url: string | undefined): string {
    return this.negocio.resolveImageUrl(url);
  }

  private static readonly HERO_BG_DEFAULTS = [
    'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1521499892833-773a6179a0d4?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1605497788044-5a32c7078486?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1593702288056-f9454dc4a335?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1512690459411-b9245aed614b?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1585747860715-2ba37e788b70?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1567894340315-735d7c361db0?w=1920&q=80&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1634449571010-02389ed0f9b0?w=1920&q=80&auto=format&fit=crop',
  ];

  get adminBgUrl(): string {
    if (this.configForm.heroBgUrl) return this.img(this.configForm.heroBgUrl);
    const slug = this.usuario?.tenantId || 'default';
    const idx = [...slug].reduce((s, c) => s + c.charCodeAt(0), 0) % AdminComponent.HERO_BG_DEFAULTS.length;
    return AdminComponent.HERO_BG_DEFAULTS[idx];
  }

  servicioCarruselIdx = new Map<number, number>();
  servicioImagenes(s: Servicio): string[] {
    return [s.imagenUrl, s.imagenUrl2, s.imagenUrl3].filter(Boolean) as string[];
  }
  carruselIdx(id: number) { return this.servicioCarruselIdx.get(id) ?? 0; }
  carruselNext(id: number, max: number, e: Event) {
    e.stopPropagation();
    this.servicioCarruselIdx.set(id, (this.carruselIdx(id) + 1) % max);
  }
  carruselPrev(id: number, max: number, e: Event) {
    e.stopPropagation();
    this.servicioCarruselIdx.set(id, (this.carruselIdx(id) - 1 + max) % max);
  }

  // ── Servicios ────────────────────────────────────────────
  cargarServicios() {
    this.negocio.getServicios().subscribe({ next: s => { this.servicios = s; this.cdr.detectChanges(); } });
  }
  abrirModalNuevoServicio() {
    if (this.esDemo) { this.alertDemo('servicios'); return; }
    this.editandoServicio = false; this.servicioEditandoId = null;
    this.servicioForm = this.servicioVacio();
    this.servicioFotos = this.fotoSlotsVacios();
    this.mostrarModalServicio = true;
  }
  abrirModalEditarServicio(s: Servicio) {
    if (this.esDemo) { this.alertDemo('servicios'); return; }
    this.editandoServicio = true; this.servicioEditandoId = s.id!;
    this.servicioForm = { ...s };
    this.servicioFotos = [
      { file: null, preview: this.negocio.resolveImageUrl(s.imagenUrl), url: s.imagenUrl || '' },
      { file: null, preview: this.negocio.resolveImageUrl(s.imagenUrl2), url: s.imagenUrl2 || '' },
      { file: null, preview: this.negocio.resolveImageUrl(s.imagenUrl3), url: s.imagenUrl3 || '' },
    ];
    this.mostrarModalServicio = true;
  }
  onFotoSeleccionada(index: number, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      this.servicioFotos[index] = { file, preview: e.target!.result as string, url: '' };
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
  }
  eliminarFoto(index: number) {
    this.servicioFotos[index] = { file: null, preview: '', url: '' };
  }
  guardarServicio() {
    if (this.modoLectura) return;
    if (!this.servicioForm.nombre || !this.servicioForm.precio) return;
    this.alert.confirm({
      title: this.editandoServicio ? '¿Guardar cambios?' : '¿Crear servicio?',
      html: `Se ${this.editandoServicio ? 'actualizarán los datos de' : 'creará'} <strong>${this.esc(this.servicioForm.nombre)}</strong>.`,
      confirmText: 'Sí, guardar',
    }).then(confirmed => {
      if (!confirmed) return;
      const pendientes = this.servicioFotos
        .map((s, i) => ({ slot: s, i }))
        .filter(x => x.slot.file !== null);
      if (pendientes.length === 0) { this.aplicarUrlsFotos(); return; }
      this.subiendoFotos = true;
      const uploads$ = pendientes.map(x =>
        this.negocio.uploadImagen(x.slot.file!).pipe(
          tap(res => { this.servicioFotos[x.i].url = res.url; })
        )
      );
      forkJoin(uploads$).subscribe({
        next: () => { this.subiendoFotos = false; this.aplicarUrlsFotos(); },
        error: () => { this.subiendoFotos = false; this.alert.error('Error al subir las imágenes', 'Intentá de nuevo.'); }
      });
    });
  }
  private aplicarUrlsFotos() {
    this.servicioForm.imagenUrl = this.servicioFotos[0].url || undefined;
    this.servicioForm.imagenUrl2 = this.servicioFotos[1].url || undefined;
    this.servicioForm.imagenUrl3 = this.servicioFotos[2].url || undefined;
    const cat = this.categorias.find(c => c.nombre === this.servicioForm.categoria);
    if (cat?.emoji) this.servicioForm.emoji = cat.emoji;
    const esEdicion = this.editandoServicio;
    const obs = esEdicion
      ? this.negocio.actualizarServicio(this.servicioEditandoId!, this.servicioForm)
      : this.negocio.crearServicio(this.servicioForm);
    obs.subscribe({
      next: () => {
        this.mostrarModalServicio = false;
        this.cargarServicios();
        this.alert.success(esEdicion ? 'Servicio actualizado' : 'Servicio creado');
      },
      error: () => this.alert.error('Error al guardar el servicio')
    });
  }
  eliminarServicio(id: number) {
    if (this.esDemo) { this.alertDemo('servicios'); return; }
    this.alert.confirm({
      title: '¿Eliminar servicio?',
      html: 'El servicio se eliminará del catálogo.',
      confirmText: 'Sí, eliminar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarServicio(id).subscribe({
        next: () => { this.alert.success('Servicio eliminado'); this.cargarServicios(); },
        error: () => this.alert.error('Error al eliminar el servicio')
      });
    });
  }

  // ── Barberos ─────────────────────────────────────────────
  private alertDemo(tipo: 'barberos' | 'accesos' | 'servicios' | 'galeria' | 'config' = 'barberos'): Promise<void> {
    const cuerpo: Record<string, string> = {
      barberos:  'Los barberos de la demo están fijos para que todos los visitantes puedan explorar el panel libremente.',
      accesos:   'Los accesos de los barberos de la demo están fijos para mantener la experiencia estable para todos.',
      servicios: 'El catálogo de servicios de la demo está fijo para que todos los visitantes puedan explorarlo.',
      galeria:   'La galería de la demo está fija para que todos los visitantes puedan explorarla.',
      config:    'La configuración del negocio demo está fija para mantener una experiencia coherente para todos.',
    };
    return this.alert.info(
      'Función deshabilitada en la demo',
      `<p>${cuerpo[tipo]}</p>
       <p style="margin-top:10px">Para gestionar tu propio negocio, <strong>registrate gratis</strong> en corteo.app y empezá tu prueba de 14 días.</p>`
    );
  }

  cargarBarberos() {
    this.negocio.getBarberos().subscribe({ next: b => { this.barberos = b; this.cdr.detectChanges(); } });
  }
  abrirModalNuevoBarbero() {
    if (this.modoLectura) return;
    if (this.esDemo) { this.alertDemo(); return; }
    this.editandoBarbero = false; this.barberoEditandoId = null;
    this.barberoForm = this.barberoVacio();
    this.barberoEmail = '';
    this.barberoEmailOriginal = '';
    this.barberoFoto = { file: null, preview: '', url: '' };
    this.mostrarModalBarbero = true;
  }
  abrirModalEditarBarbero(b: Barbero) {
    if (this.esDemo) { this.alertDemo(); return; }
    this.editandoBarbero = true; this.barberoEditandoId = b.id!;
    this.barberoForm = { ...b };
    this.barberoEmail = '';
    this.barberoEmailOriginal = '';
    this.negocio.getEmailBarbero(b.id!).subscribe({ next: r => { this.barberoEmail = r.email; this.barberoEmailOriginal = r.email; this.cdr.detectChanges(); } });
    this.barberoFoto = { file: null, preview: this.negocio.resolveImageUrl(b.foto), url: b.foto || '' };
    this.mostrarModalBarbero = true;
  }
  onBarberoFotoSeleccionada(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      this.barberoFoto = { file, preview: e.target!.result as string, url: '' };
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
  }
  eliminarBarberoFoto() { this.barberoFoto = { file: null, preview: '', url: '' }; }
  guardarBarbero() {
    if (!this.barberoForm.nombre) return;
    if (this.barberoEmail.trim() && !esEmailValido(this.barberoEmail)) {
      this.alert.error('El email no es válido');
      return;
    }
    this.alert.confirm({
      title: this.editandoBarbero ? '¿Guardar cambios?' : '¿Crear barbero?',
      html: `Se ${this.editandoBarbero ? 'actualizarán los datos de' : 'creará'} <strong>${this.esc(this.barberoForm.nombre)}</strong>.`,
      confirmText: 'Sí, guardar',
    }).then(confirmed => {
      if (!confirmed) return;
      if (this.barberoFoto.file) {
        this.subiendoBarberoFoto = true;
        this.negocio.uploadImagen(this.barberoFoto.file).subscribe({
          next: res => { this.subiendoBarberoFoto = false; this.barberoFoto.url = res.url; this.persistirBarbero(); },
          error: () => { this.subiendoBarberoFoto = false; this.alert.error('Error al subir la foto'); }
        });
      } else {
        this.barberoFoto.url = this.barberoFoto.url || this.barberoForm.foto || '';
        this.persistirBarbero();
      }
    });
  }
  private persistirBarbero() {
    this.barberoForm.foto = this.barberoFoto.url || undefined;
    const esEdicion = this.editandoBarbero;
    const obs = esEdicion
      ? this.negocio.actualizarBarbero(this.barberoEditandoId!, this.barberoForm)
      : this.negocio.crearBarbero(this.barberoForm);
    obs.subscribe({
      next: guardado => {
        this.mostrarModalBarbero = false;
        this.cargarBarberos();
        this.alert.success(esEdicion ? 'Barbero actualizado' : 'Barbero creado');
        const id = esEdicion ? this.barberoEditandoId! : guardado.id!;
        if (this.barberoEmail.trim() !== this.barberoEmailOriginal) {
          this.negocio.guardarEmailBarbero(id, this.barberoEmail.trim()).subscribe({
            error: () => this.alert.error('El barbero se guardó, pero no se pudo guardar su email')
          });
        }
      },
      error: () => this.alert.error('Error al guardar el barbero')
    });
  }
  eliminarBarbero(id: number) {
    if (this.esDemo) { this.alertDemo(); return; }
    this.negocio.impactoBarbero(id).subscribe({
      next: impacto => {
        const turnosHtml = impacto.turnos > 0
          ? `<div style="color:#e74c3c;font-weight:600;margin-top:8px">⚠️ ${impacto.turnos} reserva${impacto.turnos !== 1 ? 's' : ''} asociada${impacto.turnos !== 1 ? 's' : ''}</div>`
          : '';
        const usuarioHtml = impacto.tieneUsuario
          ? `<div>🗑️ Acceso al panel (usuario)</div>`
          : '';
        this.alert.confirm({
          title: `Eliminar a ${impacto.nombre}`,
          html: `
            <p style="margin-bottom:12px">Esta acción <strong>no se puede deshacer</strong>. Se eliminará:</p>
            <div style="text-align:left;font-size:13px;line-height:2">
              <div>🗑️ Horarios configurados</div>
              <div>🗑️ Bloqueos de agenda</div>
              ${usuarioHtml}
              ${turnosHtml}
            </div>`,
          confirmText: 'Sí, eliminar todo',
          cancelText: 'Cancelar',
        }).then(confirmed => {
          if (!confirmed) return;
          this.alert.loading('Eliminando...');
          this.negocio.eliminarBarbero(id).subscribe({
            next: () => {
              this.alert.close();
              this.alert.success('Barbero eliminado');
              this.cargarBarberos();
              this.cdr.detectChanges();
            },
            error: () => {
              this.alert.close();
              this.alert.error('Error al eliminar el barbero');
            }
          });
        });
      },
      error: () => this.alert.error('No se pudo obtener información del barbero')
    });
  }
  verHorarios(b: Barbero) {
    this.barberoHorariosId = b.id!;
    this.mostrarModalHorarios = true;
    this.negocio.getHorarios(b.id!).subscribe({ next: h => { this.horariosActivos = h; this.cdr.detectChanges(); } });
    if (this.horarioNegocioMap().size === 0) {
      this.negocio.getHorarioNegocio().subscribe({ next: dias => {
        const m = new Map<number, HorarioNegocioDia>();
        dias.forEach(d => m.set(d.diaSemana, d));
        this.horarioNegocioMap.set(m);
        this.cdr.detectChanges();
      }});
    }
  }
  cerrarHorarios() { this.barberoHorariosId = null; this.mostrarModalHorarios = false; this.horariosActivos = []; }
  horarioDelDia(dia: number): HorarioBarbero | undefined {
    return this.horariosActivos.find(h => h.diaSemana === dia);
  }
  guardarHorarioDia(dia: number, inicio: string, fin: string) {
    if (this.esDemo) { this.alertDemo(); return; }
    if (!this.barberoHorariosId || !inicio || !fin) return;
    const negMap = this.horarioNegocioMap();
    if (negMap.size > 0) {
      const hn = negMap.get(dia);
      if (!hn) { this.alert.error('El negocio está cerrado ese día'); return; }
      if (inicio < hn.horaInicio || fin > hn.horaFin) {
        this.alert.error(`El horario debe estar dentro del rango del negocio (${hn.horaInicio}–${hn.horaFin})`);
        return;
      }
    }
    this.negocio.guardarHorario(this.barberoHorariosId, { diaSemana: dia, horaInicio: inicio, horaFin: fin }).subscribe({
      next: () => this.negocio.getHorarios(this.barberoHorariosId!).subscribe({
        next: h => { this.horariosActivos = h; this.cdr.detectChanges(); }
      })
    });
  }
  eliminarHorarioDia(dia: number) {
    if (this.esDemo) { this.alertDemo(); return; }
    if (!this.barberoHorariosId) return;
    const barberoId = this.barberoHorariosId;
    this.alert.confirm({
      title: `¿Quitar ${this.nombreDia(dia)}?`,
      html: 'El barbero no tendrá disponibilidad ese día.',
      confirmText: 'Sí, quitar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarHorario(barberoId, dia).subscribe({
        next: () => {
          this.horariosActivos = this.horariosActivos.filter(h => h.diaSemana !== dia);
          this.cdr.detectChanges();
        },
        error: () => this.alert.error('Error al quitar el horario')
      });
    });
  }

  // ── Usuarios de barberos ─────────────────────────────────
  cargarUsuarios() {
    this.negocio.getUsuarios().subscribe({ next: u => { this.usuariosBarbero = u; this.cdr.detectChanges(); } });
  }
  usuarioDelBarbero(barberoId: number): UsuarioAdmin | undefined {
    return this.usuariosBarbero.find(u => u.barberoId === barberoId);
  }
  abrirCrearUsuario(b: Barbero) {
    if (this.esDemo) { this.alertDemo('accesos'); return; }
    this.barberoParaUsuario = b;
    this.nuevoUsuarioForm = { username: b.nombre.split(' ')[0].toLowerCase(), password: '' };
    this.errorUsuario = '';
    this.mostrarModalCrearUsuario = true;
  }
  crearUsuario() {
    if (!this.nuevoUsuarioForm.username || !this.nuevoUsuarioForm.password) {
      this.errorUsuario = 'Usuario y contraseña son obligatorios.'; return;
    }
    this.errorUsuario = '';
    this.alert.confirm({
      title: '¿Crear acceso?',
      html: `Se creará el usuario <strong>${this.esc(this.nuevoUsuarioForm.username)}</strong> para <strong>${this.esc(this.barberoParaUsuario?.nombre ?? '')}</strong>.`,
      confirmText: 'Sí, crear',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.crearUsuarioBarbero({
        username: this.nuevoUsuarioForm.username,
        password: this.nuevoUsuarioForm.password,
        barberoId: this.barberoParaUsuario!.id!
      }).subscribe({
        next: res => {
          this.mostrarModalCrearUsuario = false;
          this.credencialMostrada = { username: res.username, password: res.password };
          this.mostrarModalCredencial = true;
          this.cargarUsuarios();
        },
        error: err => { this.errorUsuario = err.error?.error || 'Error al crear usuario.'; }
      });
    });
  }
  abrirResetPass(u: UsuarioAdmin) {
    if (this.esDemo) { this.alertDemo('accesos'); return; }
    this.usuarioParaReset = u;
    this.nuevaPassForm = { password: '' };
    this.errorUsuario = '';
    this.mostrarModalResetPass = true;
  }
  resetearPassword() {
    if (!this.nuevaPassForm.password) { this.errorUsuario = 'Ingresá la nueva contraseña.'; return; }
    this.errorUsuario = '';
    this.alert.confirm({
      title: '¿Resetear contraseña?',
      html: `Se cambiará la contraseña de <strong>${this.esc(this.usuarioParaReset?.username ?? '')}</strong>. El barbero deberá usar la nueva contraseña.`,
      confirmText: 'Sí, cambiar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.resetearPassword(this.usuarioParaReset!.id, this.nuevaPassForm.password).subscribe({
        next: res => {
          this.mostrarModalResetPass = false;
          this.credencialMostrada = { username: res.username, password: res.password };
          this.mostrarModalCredencial = true;
        },
        error: () => { this.errorUsuario = 'Error al resetear contraseña.'; }
      });
    });
  }
  eliminarUsuario(id: number) {
    if (this.esDemo) { this.alertDemo('accesos'); return; }
    this.alert.confirm({
      title: '¿Revocar acceso?',
      html: 'El barbero perderá acceso al panel de administración.',
      confirmText: 'Sí, revocar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarUsuario(id).subscribe({
        next: () => { this.alert.success('Acceso revocado'); this.cargarUsuarios(); },
        error: () => this.alert.error('Error al revocar el acceso')
      });
    });
  }
  // ── Turnos rápidos desde panel barberos ────────────────
  toggleTurnosBarbero(barberoId: number) {
    if (this.barberoExpandidoId === barberoId) {
      this.barberoExpandidoId = null;
      return;
    }
    this.barberoExpandidoId = barberoId;
  }

  cargarTurnosHoy() {
    const hoy = new Date().toISOString().split('T')[0];
    this.cargandoTurnosHoy = true;
    this.negocio.getTurnos(hoy).subscribe({
      next: t => { this.turnosHoy = t; this.cargandoTurnosHoy = false; this.cdr.detectChanges(); },
      error: () => { this.cargandoTurnosHoy = false; }
    });
  }

  turnosDelBarberoHoy(barberoId: number): Turno[] {
    return this.turnosHoy.filter(t => t.barberoId === barberoId);
  }

  completarTurnoRapido(turno: Turno) { this.cambiarEstado(turno, 'COMPLETADO'); }
  cancelarTurnoRapido(turno: Turno) { this.cambiarEstado(turno, 'CANCELADO'); }

  eliminarTurnoRapido(turno: Turno) {
    this.alert.confirm({
      title: '¿Eliminar turno?',
      html: `El turno de <strong>${this.esc(turno.paciente)}</strong> · ${this.esc(turno.hora)} se eliminará permanentemente.`,
      confirmText: 'Sí, eliminar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarTurno(turno.id!).subscribe({
        next: () => {
          this.turnosHoy = this.turnosHoy.filter(t => t.id !== turno.id);
          this.alert.success('Turno eliminado');
          this.cdr.detectChanges();
        },
        error: () => this.alert.error('Error al eliminar el turno')
      });
    });
  }

  // Cambio de contraseña del admin
  guardarCambioPassAdmin() {
    const { actual, nueva, confirmar } = this.cambioPassAdminForm;
    if (!actual || !nueva) { this.errorCambioPassAdmin = 'Completá todos los campos.'; return; }
    if (nueva !== confirmar) { this.errorCambioPassAdmin = 'Las contraseñas nuevas no coinciden.'; return; }
    this.errorCambioPassAdmin = '';
    this.alert.confirm({
      title: '¿Cambiar contraseña?',
      html: 'Vas a actualizar tu contraseña de administrador. Asegurate de recordar la nueva.',
      confirmText: 'Sí, cambiar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.cambiarMiPassword(actual, nueva).subscribe({
        next: () => {
          this.cambioPassAdminForm = { actual: '', nueva: '', confirmar: '' };
          this.mostrarCambioPassAdmin = false;
          this.alert.success('Contraseña actualizada correctamente');
        },
        error: err => { this.errorCambioPassAdmin = err.error?.error || 'Contraseña actual incorrecta.'; }
      });
    });
  }

  // ── Bloqueos ─────────────────────────────────────────────
  cargarBloqueos() {
    this.negocio.getBloqueos().subscribe({ next: b => { this.bloqueos = b; this.cdr.detectChanges(); } });
  }
  abrirModalBloqueo() { if (this.modoLectura) return; this.bloqueoForm = this.bloqueoVacio(); this.mostrarModalBloqueo = true; }
  guardarBloqueo() {
    if (!this.bloqueoForm.barberoId || !this.bloqueoForm.fecha) return;
    const barbero = this.barberos.find(b => b.id === +this.bloqueoForm.barberoId);
    this.alert.confirm({
      title: '¿Crear bloqueo?',
      html: `Se bloqueará a <strong>${this.esc(barbero?.nombre ?? 'barbero')}</strong> el <strong>${this.esc(this.bloqueoForm.fecha)}</strong> de ${this.esc(this.bloqueoForm.horaInicio)} a ${this.esc(this.bloqueoForm.horaFin)}.`,
      confirmText: 'Sí, bloquear',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.crearBloqueo(this.bloqueoForm).subscribe({
        next: () => {
          this.mostrarModalBloqueo = false;
          this.cargarBloqueos();
          this.alert.success('Bloqueo creado');
        },
        error: () => this.alert.error('Error al crear el bloqueo')
      });
    });
  }
  eliminarBloqueo(id: number) {
    this.alert.confirm({
      title: '¿Eliminar bloqueo?',
      html: 'Se liberará ese horario en la agenda.',
      confirmText: 'Sí, eliminar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarBloqueo(id).subscribe({
        next: () => { this.alert.success('Bloqueo eliminado'); this.cargarBloqueos(); },
        error: () => this.alert.error('Error al eliminar el bloqueo')
      });
    });
  }

  // ── Galería ──────────────────────────────────────────────
  cargarGaleria() {
    this.negocio.getGaleria().subscribe({ next: g => { this.galeria = g; this.cdr.detectChanges(); } });
  }
  abrirModalNuevaGaleria() {
    if (this.esDemo) { this.alertDemo('galeria'); return; }
    this.editandoGaleria = false; this.galeriaEditandoId = null;
    this.galeriaForm = this.galeriaVacia();
    this.galeriaFoto = { file: null, preview: '', url: '' };
    this.mostrarModalGaleria = true;
  }
  abrirModalEditarGaleria(g: Galeria) {
    if (this.esDemo) { this.alertDemo('galeria'); return; }
    this.editandoGaleria = true; this.galeriaEditandoId = g.id!;
    this.galeriaForm = { ...g };
    this.galeriaFoto = { file: null, preview: this.negocio.resolveImageUrl(g.imagenUrl), url: g.imagenUrl || '' };
    this.mostrarModalGaleria = true;
  }
  onGaleriaFotoSeleccionada(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      this.alert.error('La imagen no debe superar 2 MB. Reducí el tamaño y volvé a intentarlo.');
      (event.target as HTMLInputElement).value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      this.galeriaFoto = { file, preview: e.target!.result as string, url: '' };
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
  }
  eliminarGaleriaFoto() { this.galeriaFoto = { file: null, preview: '', url: '' }; }
  guardarGaleria() {
    if (!this.galeriaForm.titulo) return;
    this.alert.confirm({
      title: this.editandoGaleria ? '¿Guardar cambios?' : '¿Agregar imagen?',
      html: `<strong>${this.esc(this.galeriaForm.titulo)}</strong> se ${this.editandoGaleria ? 'actualizará en' : 'agregará a'} la galería.`,
      confirmText: 'Sí, guardar',
    }).then(confirmed => {
      if (!confirmed) return;
      if (this.galeriaFoto.file) {
        this.subiendoGaleriaFoto = true;
        this.negocio.uploadImagen(this.galeriaFoto.file).subscribe({
          next: res => { this.subiendoGaleriaFoto = false; this.galeriaFoto.url = res.url; this.persistirGaleria(); },
          error: () => { this.subiendoGaleriaFoto = false; this.alert.error('Error al subir la imagen'); }
        });
      } else {
        this.galeriaFoto.url = this.galeriaFoto.url || this.galeriaForm.imagenUrl || '';
        this.persistirGaleria();
      }
    });
  }
  private persistirGaleria() {
    this.galeriaForm.imagenUrl = this.galeriaFoto.url || '';
    const esEdicion = this.editandoGaleria;
    const obs = esEdicion
      ? this.negocio.actualizarGaleria(this.galeriaEditandoId!, this.galeriaForm)
      : this.negocio.crearGaleria(this.galeriaForm);
    obs.subscribe({
      next: () => {
        this.mostrarModalGaleria = false;
        this.cargarGaleria();
        this.alert.success(esEdicion ? 'Imagen actualizada' : 'Imagen agregada a la galería');
      },
      error: () => this.alert.error('Error al guardar la imagen')
    });
  }
  eliminarGaleria(id: number) {
    if (this.esDemo) { this.alertDemo('galeria'); return; }
    this.alert.confirm({
      title: '¿Eliminar imagen?',
      html: 'La imagen se eliminará de la galería.',
      confirmText: 'Sí, eliminar',
    }).then(confirmed => {
      if (!confirmed) return;
      this.negocio.eliminarGaleria(id).subscribe({
        next: () => { this.alert.success('Imagen eliminada'); this.cargarGaleria(); },
        error: () => this.alert.error('Error al eliminar la imagen')
      });
    });
  }

  // ── Configuración agente ─────────────────────────────────────────
  cargarContextoAgente() {
    this.cargandoContexto = true;
    this.negocio.getNegocio().subscribe({
      next: n => {
        this.agenteContexto = n.contexto;
        this.agenteContextoOriginal = n.contexto;
        this.cargandoContexto = false;
        this.cdr.detectChanges();
      },
      error: () => { this.cargandoContexto = false; }
    });
  }
  guardarContextoAgente() {
    if (!this.agenteContexto.trim()) return;
    this.guardandoContexto = true;
    this.negocio.updateContexto(this.agenteContexto).subscribe({
      next: () => {
        this.agenteContextoOriginal = this.agenteContexto;
        this.guardandoContexto = false;
        this.cdr.detectChanges();
        this.alert.success('Prompt del agente guardado');
      },
      error: () => { this.guardandoContexto = false; this.alert.error('Error al guardar el prompt'); }
    });
  }
  get agenteContextoCambiado(): boolean {
    return this.agenteContexto !== this.agenteContextoOriginal;
  }

  // ── Exportar CSV ────────────────────────────────────────────────

  exportarCSV() {
    const safe = (v: unknown) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const fecha = this.fechaFiltro || 'todos';
    const cabecera = 'Fecha,Hora,Fin,Cliente,Telefono,Servicio,Barbero,Estado';
    const filas = this.turnos.map(t =>
      [t.fecha, t.hora, t.horaFin || '', t.paciente,
       t.telefono || '', t.servicio || '',
       this.nombreBarbero(t.barberoId), t.estado || ''].map(safe).join(',')
    );
    const csv = [cabecera, ...filas].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reservas-${fecha}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ── Nueva reserva manual ────────────────────────────────────────

  abrirModalReserva() {
    if (this.modoLectura) return;
    this.reservaManualForm = this.reservaManualVacia();
    this.rmTelLocal = '';
    this.slotsReservaManual = [];
    this.errorReservaManual = '';
    this.turnoConfirmado = null;
    this.mostrarModalReserva = true;
  }

  cerrarModalReserva() {
    this.mostrarModalReserva = false;
    this.rmTelLocal = '';
    this.turnoConfirmado = null;
  }

  get whatsappConfirmacion(): string {
    const t = this.turnoConfirmado;
    if (!t || !t.telefono) return '';
    const nombreNegocio = this.configForm.nombre || 'El Corte';
    const msg = `Hola ${t.paciente}! Tu turno en ${nombreNegocio} está confirmado para el ${t.fecha} a las ${t.hora} con ${t.barberoNombre}. ¡Te esperamos!`;
    return enlaceWhatsapp(t.telefono, msg, this.paisTel);
  }

  private readonly TZ_MAP: Record<string, { paisCodigo: string; moneda: string }> = {
    // América Latina activa
    'America/Montevideo':                    { paisCodigo: 'UY', moneda: 'UYU' },
    'America/Argentina/Buenos_Aires':        { paisCodigo: 'AR', moneda: 'ARS' },
    'America/Argentina/Cordoba':             { paisCodigo: 'AR', moneda: 'ARS' },
    'America/Santiago':                      { paisCodigo: 'CL', moneda: 'CLP' },
    'America/Bogota':                        { paisCodigo: 'CO', moneda: 'COP' },
    'America/Lima':                          { paisCodigo: 'PE', moneda: 'PEN' },
    'America/Asuncion':                      { paisCodigo: 'PY', moneda: 'PYG' },
    'America/La_Paz':                        { paisCodigo: 'BO', moneda: 'BOB' },
    // Fuera de LATAM — comentados hasta habilitar en el selector
    // 'America/Mexico_City':                { paisCodigo: 'MX', moneda: 'MXN' },
    // 'America/Monterrey':                  { paisCodigo: 'MX', moneda: 'MXN' },
    // 'America/New_York':                   { paisCodigo: 'US', moneda: 'USD' },
    // 'America/Chicago':                    { paisCodigo: 'US', moneda: 'USD' },
    // 'America/Denver':                     { paisCodigo: 'US', moneda: 'USD' },
    // 'America/Los_Angeles':                { paisCodigo: 'US', moneda: 'USD' },
    // 'Europe/Madrid':                      { paisCodigo: 'ES', moneda: 'EUR' },
    // 'Europe/London':                      { paisCodigo: 'GB', moneda: 'GBP' },
    // 'Europe/Paris':                       { paisCodigo: 'FR', moneda: 'EUR' },
  };

  onTimeZoneChange(tz: string) {
    const mapping = this.TZ_MAP[tz];
    if (mapping) {
      this.configForm.paisCodigo = mapping.paisCodigo;
      this.configForm.moneda = mapping.moneda;
      this._syncWaLocal();
    }
  }

  private get waPrefijo(): string {
    const map: Record<string, string> = { UY:'598', AR:'549', US:'1', CL:'56', CO:'57', MX:'52', PE:'51' };
    return map[this.configForm.paisCodigo || 'UY'] ?? '598';
  }

  private get paisTel() {
    return this.negocio.paisTelCfg(this.configForm.paisCodigo || 'UY');
  }

  waRecordatorio(t: Turno): string {
    const msg = textoRecordatorio({
      paciente: t.paciente, negocio: this.configForm.nombre || 'la barbería',
      fecha: t.fecha, hora: t.hora, barbero: this.nombreBarbero(t.barberoId)
    });
    return enlaceWhatsapp(t.telefono, msg, this.paisTel);
  }

  waCliente(telefono: string): string {
    return enlaceWhatsapp(telefono, '', this.paisTel);
  }

  onCambioSlotManual() {
    this.slotsReservaManual = [];
    this.reservaManualForm.hora = '';
    const { fecha, servicio, barberoId } = this.reservaManualForm;
    if (!fecha || !servicio) return;
    this.cargandoSlotsManual = true;
    const bid = barberoId ? +barberoId : undefined;
    this.negocio.getDisponibilidad(fecha, servicio, bid).subscribe({
      next: s => { this.slotsReservaManual = s; this.cargandoSlotsManual = false; this.cdr.detectChanges(); },
      error: () => { this.cargandoSlotsManual = false; }
    });
  }

  confirmarReservaManual() {
    const f = this.reservaManualForm;
    if (!f.paciente || !f.fecha || !f.hora || !f.servicio) {
      this.errorReservaManual = 'Nombre, servicio, fecha y hora son obligatorios.';
      return;
    }
    const rmDigits = this.rmTelLocal.replace(/\D/g, '');
    f.telefono = rmDigits ? this.rmCfg.prefijo + rmDigits : '';
    this.enviandoReservaManual = true;
    this.errorReservaManual = '';
    const turno: Turno = {
      paciente: f.paciente,
      telefono: f.telefono,
      servicio: f.servicio,
      fecha: f.fecha,
      hora: f.hora,
      barberoId: f.barberoId ? +f.barberoId : undefined
    };
    const slotElegido = this.slotsReservaManual.find(s => s.hora === f.hora && String(s.barberoId) === String(f.barberoId));
    this.negocio.crearTurno(turno).subscribe({
      next: (resp) => {
        this.revisionAgenda++;
        this.enviandoReservaManual = false;
        this.turnoConfirmado = {
          paciente: f.paciente,
          telefono: f.telefono || '',
          fecha: f.fecha,
          hora: f.hora,
          barberoNombre: slotElegido?.barberoNombre || this.nombreBarbero(f.barberoId ? +f.barberoId : undefined)
        };
        this.cargarTurnos();
        this.cdr.detectChanges();
      },
      error: err => {
        this.enviandoReservaManual = false;
        this.errorReservaManual = err.status === 409
          ? 'Ese horario ya fue tomado. Elegí otro.'
          : 'Error al crear la reserva. Intentá de nuevo.';
        if (err.status === 409) this.onCambioSlotManual();
        this.cdr.detectChanges();
      }
    });
  }

  // ── Helpers ──────────────────────────────────────────────
  private esc(v: string): string {
    return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
  }

  private servicioVacio(): Servicio {
    return { nombre: '', descripcion: '', precio: 0, duracionMinutos: 30, emoji: '✂️', categoria: '' };
  }
  private fotoSlotsVacios(): FotoSlot[] {
    return [
      { file: null, preview: '', url: '' },
      { file: null, preview: '', url: '' },
      { file: null, preview: '', url: '' },
    ];
  }
  private barberoVacio(): Barbero {
    return { nombre: '', especialidad: '', activo: true };
  }
  private bloqueoVacio(): BloqueoHorario {
    return { barberoId: 0, fecha: '', horaInicio: '09:00', horaFin: '10:00', motivo: '' };
  }
  private galeriaVacia(): Galeria {
    return { titulo: '', imagenUrl: '', categoria: '', activo: true };
  }
  private reservaManualVacia() {
    return { paciente: '', telefono: '', servicio: '', fecha: '', hora: '', barberoId: '' };
  }
}
