import { Component, OnInit, OnDestroy, AfterViewInit, ChangeDetectorRef, HostListener, NgZone } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, ActivatedRoute, Router } from '@angular/router';
import { Meta, Title } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { Subscription, switchMap } from 'rxjs';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { NegocioService, Servicio, Turno, Barbero, Galeria, SlotDisponible, NegocioConfig, Categoria } from '../../negocio.service';
import { ChatWidgetComponent } from '../../components/chat-widget/chat-widget.component';
import { AlertService } from '../../shared/alert.service';
import { TenantContextService } from '../../tenant-context.service';
import { AuthService } from '../../auth.service';
import { PhoneValidatorService } from '../../services/phone-validator.service';
import * as L from 'leaflet';
import { EMAIL_VALIDO } from '../../pago.service';

gsap.registerPlugin(ScrollTrigger);

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ChatWidgetComponent],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.css'
})
export class LandingComponent implements OnInit, AfterViewInit, OnDestroy {
  servicios: Servicio[] = [];
  barberos: Barbero[] = [];
  galeria: Galeria[] = [];
  _categoriasApi: Categoria[] = [];
  categorias: { nombre: string; emoji: string; imagen: string; servicios: Servicio[] }[] = [];
  categoriaModal: { nombre: string; emoji: string; imagen: string; servicios: Servicio[] } | null = null;

  reservaForm = { paciente: '', email: '', servicio: '', fecha: '', hora: '', barberoId: '' };
  telefonoLocal = '';

  get paisCfg() { return this.negocio.paisTelCfg(this.config.paisCodigo || 'UY'); }

  get telefonoPrefijo(): string { return '+' + this.paisCfg.prefijo; }

  telTouched = false;
  get telMaxLength(): number { return this.phoneValidator.maxLength(this.config.paisCodigo || 'UY'); }
  get telefonoValidation() {
    return this.phoneValidator.validate(this.telefonoLocal, this.config.paisCodigo || 'UY', this.telTouched);
  }
  get telefonoValido(): boolean {
    if (!this.telefonoLocal) return true;
    return this.telefonoValidation.ok;
  }
  onTelInput(e: Event) {
    const input = e.target as HTMLInputElement;
    const val = input.value.replace(/\D/g, '');
    const max = this.telMaxLength;
    this.telefonoLocal = val.length > max ? val.slice(0, max) : val;
    input.value = this.telefonoLocal;
    if (!this.telefonoLocal) this.telTouched = false;
  }
  onTelBlur() { this.telTouched = true; }
  slotsDisponibles: SlotDisponible[] = [];
  cargandoSlots = false;
  enviando = false;
  mensajeReserva = '';
  exito = false;

  navScrolled = false;
  navOpen = false;
  readonly minDate = new Date().toISOString().split('T')[0];

  carouselIndex = 0;
  private carouselTimer: any;

  welcomeCarouselOpen = false;
  welcomeCarouselIndex = 0;
  private welcomeCarouselTimer: any;
  readonly welcomeSlides = [
    {
      image: '/icons/welcome-demo-web.webp',
      eyebrow: 'Tu próxima barbería online',
      title: 'Esta demo puede ser tu página',
      text: 'Lo que estás por explorar es el sitio que obtendrás al registrar tu barbería en Corteo: una experiencia profesional para que tus clientes te encuentren y reserven.'
    },
    {
      image: '/icons/welcome-demo-brand.webp',
      eyebrow: 'Tu marca, tu estilo',
      title: 'Personalizá cada detalle',
      text: 'Desde tu Panel de Administración podrás cargar tu logo, imágenes, colores, horarios y la información que hace única a tu barbería.'
    },
    {
      image: '/icons/welcome-demo-panel.webp',
      eyebrow: 'Control simple y completo',
      title: 'Administrá tu negocio desde un solo lugar',
      text: 'Organizá servicios detallados, barberos, agenda y disponibilidad desde un panel pensado para que trabajes con claridad.'
    },
    {
      image: '/icons/welcome-demo-reservas.webp',
      eyebrow: 'Más reservas, menos mensajes',
      title: 'Conectá tu barbería con tus clientes',
      text: 'Tomá reservas online y conectá tus redes sociales para que tu comunidad llegue a tu página y agende en cualquier momento.'
    }
  ];

  heroBgUrl = '';
  heroBgLoaded = false;
  reservaModalOpen = false;

  // Mapa modal
  modalMapaAbierto = false;
  mapaCargado = false;
  mapaError = false;
  private leafletMap: any = null;

  config: NegocioConfig = {
    nombre: 'El Corte',
    tagline: 'Negocio Premium · Montevideo',
    heroTitulo1: 'El arte del',
    heroTitulo2: 'corte perfecto',
    heroDesc: 'Reservá tu turno online en segundos. Sin llamadas, sin esperas. Tu barbero favorito, siempre disponible.',
    footerDesc: 'Barbería moderna en el corazón de Montevideo. Más de 10 años dando el mejor corte de la ciudad.',
    direccion: 'Av. General Rivera 2500, Montevideo, Uruguay',
    telefono: '2708-3456',
    email: '',
    whatsapp: '',
    instagramHandle: '',
    horario1: 'Martes — Sábado: 9:00 — 20:00',
    horario2: 'Domingo: 10:00 — 15:00',
    horario3: 'Lunes: Cerrado',
    t1Nombre: 'Federico M.', t1Iniciales: 'FM', t1Servicio: 'Corte + Barba',
    t1Texto: 'El mejor barbero de Montevideo sin dudas. Ya llevo 2 años viniendo cada mes y el resultado siempre supera las expectativas.',
    t2Nombre: 'Sebastián R.', t2Iniciales: 'SR', t2Servicio: 'Perfilado de barba',
    t2Texto: 'Ambiente premium, técnica profesional y atención de primer nivel. El único lugar donde confío mi barba.',
    t3Nombre: 'Martín K.', t3Iniciales: 'MK', t3Servicio: 'Corte clásico',
    t3Texto: 'Reservé online en 2 minutos, puntualidad total y el corte exactamente como lo pedí. 100% recomendado.',
  };

  get monedaSimbolo(): string {
    return this.config.moneda === 'PEN' ? 'S/.' : '$';
  }

  formatPrecio(precio: number): string {
    const num = Math.round(precio).toLocaleString('es-UY');
    const moneda = this.config.moneda || 'UYU';
    return `${this.monedaSimbolo}${num} ${moneda}`;
  }

  get whatsappUrl(): string {
    if (!this.config.whatsapp) return '#';
    return `https://wa.me/${this.config.whatsapp.replace(/\D/g, '')}`;
  }

  get instagramUrl(): string {
    if (!this.config.instagramHandle) return '#';
    return `https://instagram.com/${this.config.instagramHandle.replace('@', '')}`;
  }

  get testimoniosList() {
    return [
      { iniciales: this.config.t1Iniciales, nombre: this.config.t1Nombre, servicio: this.config.t1Servicio, texto: this.config.t1Texto },
      { iniciales: this.config.t2Iniciales, nombre: this.config.t2Nombre, servicio: this.config.t2Servicio, texto: this.config.t2Texto },
      { iniciales: this.config.t3Iniciales, nombre: this.config.t3Nombre, servicio: this.config.t3Servicio, texto: this.config.t3Texto },
    ].filter(t => !!t.texto);
  }

  readonly testimonios = [
    {
      iniciales: 'FM', nombre: 'Federico M.', servicio: 'Corte + Barba',
      texto: 'El mejor barbero de Montevideo sin dudas. Ya llevo 2 años viniendo cada mes y el resultado siempre supera las expectativas. Lugar y atención impecables.'
    },
    {
      iniciales: 'SR', nombre: 'Sebastián R.', servicio: 'Perfilado de barba',
      texto: 'Ambiente premium, técnica profesional y atención de primer nivel. El único lugar donde confío mi barba. Imposible encontrar algo igual en la ciudad.'
    },
    {
      iniciales: 'MK', nombre: 'Martín K.', servicio: 'Corte clásico',
      texto: 'Reservé online en 2 minutos, puntualidad total y el corte exactamente como lo pedí. El sistema de turnos es brillante. 100% recomendado.'
    },
  ];

  get panelAcceso(): { tipo: 'panel' | 'login'; label: string; ruta: string } {
    const u = this.auth.getUser();
    if (u && u.tenantId === this.slugActual) {
      if (u.rol === 'ADMIN')   return { tipo: 'panel', label: 'Panel de control', ruta: '/' + this.slugActual + '/admin' };
      if (u.rol === 'BARBERO') return { tipo: 'panel', label: 'Mi agenda',        ruta: '/' + this.slugActual + '/mi-agenda' };
    }
    return { tipo: 'login', label: 'Acceso staff', ruta: '/' + this.slugActual + '/login' };
  }

  // Botón flotante: con sesión lleva al panel; en la demo siempre se ve y lleva al login; en otros negocios queda el candado discreto
  get fabPanel(): { label: string; ruta: string } | null {
    if (this.welcomeCarouselOpen || this.categoriaModal || this.reservaModalOpen || this.navOpen) return null;
    const acceso = this.panelAcceso;
    if (acceso.tipo === 'panel') return acceso;
    if (this.slugActual === this.DEMO_SLUG) return { label: 'Probar el panel de admin', ruta: acceso.ruta };
    return null;
  }

  demoBannerDismissed = false;
  readonly DEMO_SLUG = 'barberia-demo';

  probarPanelAdmin(): void {
    if (this.cargandoAutoLogin) return;
    this.cargandoAutoLogin = true;
    this.cdr.detectChanges();
    this.auth.getDemoCredenciales().pipe(
      switchMap(creds => this.auth.login(creds.username, creds.password, 'barberia-demo'))
    ).subscribe({
      next: () => {
        this.cargandoAutoLogin = false;
        this.router.navigate(['/barberia-demo', 'admin']);
      },
      error: () => {
        this.cargandoAutoLogin = false;
        this.cdr.detectChanges();
        this.router.navigate(['/barberia-demo', 'login']);
      }
    });
  }

  turnoConfirmadoData: { paciente: string; telefono: string; fecha: string; hora: string; barberoNombre: string; servicio: string } | null = null;

  get whatsappConfirmacionCliente(): string {
    const d = this.turnoConfirmadoData;
    if (!d || !this.config.whatsapp) return '';
    const tel = this.config.whatsapp.replace(/\D/g, '');
    const barbero = d.barberoNombre ? ` con ${d.barberoNombre}` : '';
    const msg = `Hola! Reservé un turno en ${this.config.nombre} para el ${d.fecha} a las ${d.hora}${barbero}. Mi nombre es ${d.paciente} y mi número es ${d.telefono}.`;
    return `https://wa.me/${tel}?text=${encodeURIComponent(msg)}`;
  }

  get googleCalendarUrl(): string {
    const d = this.turnoConfirmadoData;
    if (!d) return '';
    const [y, m, day] = d.fecha.split('-');
    const [h, min] = d.hora.split(':');
    const endH = String(parseInt(h) + 1).padStart(2, '0');
    const start = `${y}${m}${day}T${h}${min}00`;
    const end   = `${y}${m}${day}T${endH}${min}00`;
    const barbero = d.barberoNombre ? ` con ${d.barberoNombre}` : '';
    const title   = encodeURIComponent(`Turno en ${this.config.nombre}${barbero}`);
    const details = encodeURIComponent(`Servicio: ${d.servicio}\nBarbería: ${this.config.nombre}`);
    return `https://calendar.google.com/calendar/r/eventedit?text=${title}&dates=${start}/${end}&details=${details}`;
  }

  cargandoAutoLogin = false;

  constructor(
    private negocio: NegocioService,
    private cdr: ChangeDetectorRef,
    private zone: NgZone,
    private alert: AlertService,
    private route: ActivatedRoute,
    private tenantCtx: TenantContextService,
    private auth: AuthService,
    private metaSvc: Meta,
    private phoneValidator: PhoneValidatorService,
    private titleSvc: Title,
    private router: Router
  ) {}

  @HostListener('window:scroll')
  onScroll() { this.navScrolled = window.scrollY > 60; }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.reservaModalOpen) this.cerrarReservaModal();
    else if (this.welcomeCarouselOpen) this.closeWelcomeCarousel();
  }

  slugActual = '';
  private barberosSub?: Subscription;
  private galeriaSub?: Subscription;
  tenantInactivo = false;
  tenantNoExiste = false;
  tenantVencido = false;
  tenantNombreVencido = '';

  // Modal de reactivación
  modalReactivacionAbierto = false;
  opcionPagoElegida = '';
  codigoReactivacion = '';
  errorReactivacion = '';
  activandoReactivacion = false;

  ngOnInit() {
    this.phoneValidator.loadCodes();
    const slug = this.route.snapshot.paramMap.get('slug');
    if (slug) { this.slugActual = slug; this.tenantCtx.setSlug(slug); }
    const desdePanelAdmin = sessionStorage.getItem('desde-panel') === '1';
    sessionStorage.removeItem('desde-panel');
    const navType = (performance?.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined)?.type;
    const esRecarga = navType === 'reload';
    if (this.slugActual === this.DEMO_SLUG && !desdePanelAdmin && !esRecarga) this.startWelcomeCarousel();

    this.negocio.getConfig().subscribe({
      next: c => {
        // Merge: servidor sobreescribe solo campos con valor real; nulls/vacíos conservan el default
        const noVacios = Object.fromEntries(
          Object.entries(c).filter(([, v]) => v !== null && v !== undefined && v !== '')
        );
        this.config = { ...this.config, ...noVacios };
        // Resolver URLs relativas de backend a absolutas
        if (this.config.logoUrl) this.config = { ...this.config, logoUrl: this.negocio.resolveImageUrl(this.config.logoUrl) };
        if (this.config.colorPrimario) this.negocio.applyBrandColor(this.config.colorPrimario);
        if (this.config.colorFondo)   this.negocio.applyBackgroundColor(this.config.colorFondo);
        if (this.config.colorTexto)   this.negocio.applyTextColor(this.config.colorTexto);
        if (this.config.nombre) this.updateSeo();
        if (this.config.heroBgUrl) {
          this.heroBgUrl = this.negocio.resolveImageUrl(this.config.heroBgUrl);
          setTimeout(() => { this.heroBgLoaded = true; this.cdr.detectChanges(); }, 80);
        }
        if (c.modoLectura) {
          this.tenantVencido = true;
          this.tenantNombreVencido = this.config.nombre || '';
        }
        this.cdr.detectChanges();
      },
      error: (err) => {
        if (err?.error?.code === 'SUBSCRIPTION_EXPIRED') {
          this.tenantVencido = true;
          this.tenantNombreVencido = err?.error?.nombre || '';
        } else if (err?.error?.code === 'TENANT_INACTIVE') {
          this.tenantInactivo = true;
        } else if (err?.status === 404) {
          this.tenantNoExiste = true;
        }
        this.cdr.detectChanges();
      }
    });
    this.negocio.getCategorias(this.slugActual || undefined).subscribe({
      next: cats => { this._categoriasApi = cats; this.reagrupar(); },
      error: () => { /* sin categorías API, agrupar igual */ this.reagrupar(); }
    });
    this.negocio.getServicios().subscribe({
      next: s => { this.servicios = s; this.reagrupar(); }
    });
    this.negocio.getBarberos().subscribe({
      next: b => { this.barberos = b; this.cdr.detectChanges(); this.refreshScrollTrigger(); }
    });
    this.barberosSub = this.negocio.barberosCambio$.subscribe(() => {
      this.negocio.getBarberos().subscribe({ next: b => { this.barberos = b; this.cdr.detectChanges(); } });
    });
    this.galeriaSub = this.negocio.galeriaCambio$.subscribe(() => {
      this.negocio.getGaleria().subscribe({ next: g => { this.galeria = g; this.cdr.detectChanges(); } });
    });
    // Imagen de fondo por defecto: rotación entre 10 imágenes basada en el slug
    const HERO_BG_DEFAULTS = [
      'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1521499892833-773a6179a0d4?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1605497788044-5a32c7078486?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1599351431202-1e0f0137899a?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1621605815971-fbc98d665033?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1587909209111-5097ee578ec3?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1622286342621-4bd786c2447c?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1578500494198-246f612d3b3d?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1567894340315-735d7c361db0?w=1920&q=80&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1634449571010-02389ed0f9b0?w=1920&q=80&auto=format&fit=crop',
    ];
    const slugHash = this.slugActual || 'default';
    const idx = [...slugHash].reduce((s, c) => s + c.charCodeAt(0), 0) % HERO_BG_DEFAULTS.length;
    this.heroBgUrl = HERO_BG_DEFAULTS[idx];
    setTimeout(() => { this.heroBgLoaded = true; }, 80);
    this.negocio.getGaleria().subscribe({
      next: g => {
        this.galeria = g;
        if (g.length > 0 && !this.config.heroBgUrl) {
          this.heroBgUrl = this.negocio.resolveImageUrl(g[0].imagenUrl);
          setTimeout(() => { this.heroBgLoaded = true; this.cdr.detectChanges(); }, 80);
        }
        this.cdr.detectChanges();
        this.refreshScrollTrigger();
        if (g.length > 1) this.startCarousel();
      }
    });
  }

  private updateSeo(): void {
    const nombre = this.config.nombre || 'Barbería';
    const titulo = `${nombre} — Reservas Online`;
    const desc = `Reservá tu turno en ${nombre} en segundos. Sin llamadas, sin esperas. ${this.config.tagline || ''}`.trim();
    const img = this.config.heroBgUrl
      ? this.negocio.resolveImageUrl(this.config.heroBgUrl)
      : this.heroBgUrl;
    const url = window.location.href;
    this.titleSvc.setTitle(titulo);
    this.metaSvc.updateTag({ name: 'description', content: desc });
    this.metaSvc.updateTag({ property: 'og:title', content: titulo });
    this.metaSvc.updateTag({ property: 'og:description', content: desc });
    this.metaSvc.updateTag({ property: 'og:image', content: img });
    this.metaSvc.updateTag({ property: 'og:url', content: url });
    this.metaSvc.updateTag({ name: 'twitter:title', content: titulo });
    this.metaSvc.updateTag({ name: 'twitter:description', content: desc });
    this.metaSvc.updateTag({ name: 'twitter:image', content: img });
  }

  ngAfterViewInit() {
    this.zone.runOutsideAngular(() => {
      this.animateHero();
      this.setupScrollAnimations();
      this.setupCardHovers();
    });
  }

  encodeDireccion(dir: string): string { return encodeURIComponent(dir); }

  // ── Modal reactivación suscripción ──────────────────────────────
  abrirModalReactivacion(): void { this.modalReactivacionAbierto = true; }

  irAPagoOnline(): void {
    this.cerrarModalReactivacion();
    this.router.navigate(['/pago/renovar'], {
      queryParams: { slug: this.slugActual, pais: this.config.paisCodigo ?? 'UY' }
    });
  }

  cerrarModalReactivacion(): void {
    this.modalReactivacionAbierto = false;
    this.opcionPagoElegida = '';
    this.codigoReactivacion = '';
    this.errorReactivacion = '';
    this.activandoReactivacion = false;
  }

  waReactivacionUrl(): string {
    const msg = encodeURIComponent(
      `Hola, necesito reactivar la suscripción de mi barbería${this.tenantNombreVencido ? ': ' + this.tenantNombreVencido : ''} (${this.slugActual})`
    );
    return `https://wa.me/59899123456?text=${msg}`;
  }

  activarReactivacion(): void {
    if (this.activandoReactivacion) return;
    this.activandoReactivacion = true;
    this.errorReactivacion = '';
    this.negocio.renovarSuscripcion(this.slugActual, this.codigoReactivacion).subscribe({
      next: () => window.location.reload(),
      error: (e: { error?: { mensaje?: string } }) => {
        this.errorReactivacion = e.error?.mensaje || 'Código inválido o vencido';
        this.activandoReactivacion = false;
        this.cdr.detectChanges();
      }
    });
  }

  // ── Mapa modal ───────────────────────────────────────────────────
  abrirModalMapa(): void {
    this.modalMapaAbierto = true;
    this.mapaCargado = false;
    this.mapaError = false;
    this.cdr.detectChanges();
    setTimeout(() => this.inicializarMapa(), 350);
  }

  cerrarModalMapa(): void {
    this.modalMapaAbierto = false;
    if (this.leafletMap) {
      this.leafletMap.remove();
      this.leafletMap = null;
    }
    this.mapaCargado = false;
    this.cdr.detectChanges();
  }

  private async inicializarMapa(): Promise<void> {
    const dir = this.config?.direccion;
    if (!dir) { this.mapaError = true; this.cdr.detectChanges(); return; }
    try {
      const dirLimpia = dir.trim()
        .replace(/\s*,\s*/g, ', ')
        .replace(/\(.*?\)/g, '')
        .replace(/\bC\/\s*/gi, '')
        .replace(/\bcalle\s+/gi, '')
        .replace(/#\s*/g, '')
        .replace(/N[°º]\s*/g, '')
        .replace(/\bNro?\.?\s*/gi, '')
        .replace(/,\s*(Apto?|Apt|Apartamento|Depto?|Dpto|Piso|Interior|Int|Local|Bloque|Torre|Edificio)\.?\s*\w*/gi, '')
        .replace(/\bCP:?\s*\d+/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      const partes = dirLimpia.split(',').map(p => p.trim()).filter(Boolean);
      let data: any[] = [];

      const buscar = async (q: string): Promise<any[]> => {
        const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1`;
        const r = await fetch(url, { headers: { 'Accept-Language': 'es' } });
        return r.json();
      };

      const intentos = [
        dirLimpia,
        partes.length >= 3 ? partes.slice(1).join(', ') : null,
        partes.length >= 2 ? partes.slice(-2).join(', ') : null,
        partes.length >= 1 ? partes[partes.length - 1] : null,
      ].filter((v): v is string => !!v);

      for (const intento of intentos) {
        data = await buscar(intento);
        if (data.length) break;
      }

      if (!data.length) { this.mapaError = true; this.cdr.detectChanges(); return; }
      const { lat, lon } = data[0];
      const container = document.getElementById('landing-mapa-leaflet');
      if (!container) { this.mapaError = true; this.cdr.detectChanges(); return; }
      this.leafletMap = L.map(container).setView([+lat, +lon], 15);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(this.leafletMap);
      const icon = L.divIcon({
        className: '',
        html: `<div class="mapa-pin-custom">📍</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 32]
      });
      const popup = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = this.config.nombre ?? '';
      popup.appendChild(strong);
      popup.appendChild(document.createElement('br'));
      popup.appendChild(document.createTextNode(dir));
      L.marker([+lat, +lon], { icon })
        .addTo(this.leafletMap)
        .bindPopup(popup)
        .openPopup();
      this.mapaCargado = true;
      this.cdr.detectChanges();
      setTimeout(() => this.leafletMap?.invalidateSize(), 50);
    } catch {
      this.mapaError = true;
      this.cdr.detectChanges();
    }
  }

  ngOnDestroy() {
    ScrollTrigger.getAll().forEach(t => t.kill());
    clearInterval(this.carouselTimer);
    clearInterval(this.welcomeCarouselTimer);
    document.body.style.overflow = '';
    this.barberosSub?.unsubscribe();
    this.galeriaSub?.unsubscribe();
    if (this.leafletMap) { this.leafletMap.remove(); this.leafletMap = null; }
  }

  // ── Demo welcome carousel ────────────────────────────────────────
  startWelcomeCarousel() {
    clearInterval(this.welcomeCarouselTimer);
    this.welcomeCarouselOpen = true;
    document.body.style.overflow = 'hidden';
    this.welcomeCarouselTimer = setInterval(() => {
      this.zone.run(() => {
        this.welcomeCarouselIndex = (this.welcomeCarouselIndex + 1) % this.welcomeSlides.length;
      });
    }, 7500);
  }

  nextWelcomeSlide() {
    this.welcomeCarouselIndex = (this.welcomeCarouselIndex + 1) % this.welcomeSlides.length;
    this.restartWelcomeCarouselTimer();
  }

  prevWelcomeSlide() {
    this.welcomeCarouselIndex = (this.welcomeCarouselIndex - 1 + this.welcomeSlides.length) % this.welcomeSlides.length;
    this.restartWelcomeCarouselTimer();
  }

  goToWelcomeSlide(index: number) {
    this.welcomeCarouselIndex = index;
    this.restartWelcomeCarouselTimer();
  }

  closeWelcomeCarousel() {
    this.welcomeCarouselOpen = false;
    clearInterval(this.welcomeCarouselTimer);
    document.body.style.overflow = '';
  }

  private restartWelcomeCarouselTimer() {
    clearInterval(this.welcomeCarouselTimer);
    this.welcomeCarouselTimer = setInterval(() => {
      this.zone.run(() => {
        this.welcomeCarouselIndex = (this.welcomeCarouselIndex + 1) % this.welcomeSlides.length;
      });
    }, 7500);
  }

  private animateHero() {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    tl.from('.hero-badge',      { scale: 0.8, y: 20, opacity: 0, duration: 0.6, ease: 'back.out(2.5)' }, 0.15)
      .from('.hero-title-line', { y: 80, opacity: 0, rotateX: 18, transformPerspective: 700, duration: 0.85, stagger: 0.16, clearProps: 'transform,rotateX,transformPerspective' }, 0.3)
      .from('.hero-subtitle',   { y: 25, opacity: 0, duration: 0.6 }, 0.68)
      .from('.hero-cta > *',    { y: 24, opacity: 0, scale: 0.88, duration: 0.55, stagger: 0.14, ease: 'back.out(1.8)' }, 0.85)
      .from('.hero-stat',       { y: 28, opacity: 0, scale: 0.82, duration: 0.55, stagger: 0.12, ease: 'back.out(2)' }, 1.05)
      .from('.float-card',      { scale: 0.45, opacity: 0, rotation: 14, duration: 0.85, stagger: 0.18, ease: 'back.out(2.5)' }, 0.42)
      .from('.float-rating',    { scale: 0, opacity: 0, duration: 0.75, ease: 'elastic.out(1, 0.45)' }, 1.25);
  }

  private setupScrollAnimations() {
    // Section headers: eyebrow clip reveal → title slide → underline draw
    document.querySelectorAll('[data-scroll="section"]').forEach(el => {
      const eyebrow   = el.querySelector('.eyebrow');
      const title     = el.querySelector('.section-title');
      const desc      = el.querySelector('.section-desc');
      const underline = el.querySelector('.section-underline');
      const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
      if (eyebrow)   tl.from(eyebrow,   { clipPath: 'inset(0 100% 0 0)', opacity: 0, duration: 0.55, ease: 'power3.inOut' });
      if (title)     tl.from(title,     { y: 55, opacity: 0, duration: 0.75, ease: 'power3.out' }, '-=0.2');
      if (desc)      tl.from(desc,      { y: 20, opacity: 0, duration: 0.5,  ease: 'power2.out' }, '-=0.35');
      if (underline) tl.from(underline, { scaleX: 0, duration: 0.65, ease: 'power3.inOut', transformOrigin: 'left center' }, '-=0.25');
    });

    // Card grids: scale pop with staggered back.out
    document.querySelectorAll('[data-scroll="grid"]').forEach(container => {
      const items = container.querySelectorAll('[data-scroll-item]');
      gsap.from(items, {
        y: 65, scale: 0.88, opacity: 0, duration: 0.75,
        stagger: { amount: 0.45, ease: 'power1.in' },
        ease: 'back.out(1.8)',
        scrollTrigger: { trigger: container, start: 'top 82%', once: true }
      });
    });

    // Counters
    document.querySelectorAll('[data-count]').forEach(el => {
      const target = +(el.getAttribute('data-count') || 0);
      const suffix = el.getAttribute('data-suffix') || '';
      const obj = { v: 0 };
      gsap.to(obj, {
        v: target, duration: 1.8, ease: 'power2.out',
        scrollTrigger: { trigger: el, start: 'top 88%', once: true },
        onUpdate: () => { el.textContent = Math.round(obj.v) + suffix; }
      });
    });

    // Feature cards: scale pop stagger (replaces slide-left)
    const featureGrid = document.querySelector('.features-grid');
    if (featureGrid) {
      const cards = featureGrid.querySelectorAll('.feature-card');
      gsap.from(cards, {
        y: 40, opacity: 0, duration: 0.6,
        stagger: { amount: 0.32, ease: 'power1.in' },
        ease: 'power3.out',
        scrollTrigger: { trigger: featureGrid, start: 'top 85%', once: true }
      });
    }

    // Booking panel: subtle 3D flip entrance
    const bookingPanel = document.querySelector('.booking-panel');
    if (bookingPanel) {
      gsap.from(bookingPanel, {
        rotateX: 8, y: 60, opacity: 0, transformPerspective: 1200, duration: 0.9,
        ease: 'power3.out',
        scrollTrigger: { trigger: bookingPanel, start: 'top 85%', once: true }
      });
    }

    // Gallery carousel: slide up + scale
    const galleryWrap = document.querySelector('.gallery-carousel-wrap');
    if (galleryWrap) {
      gsap.from(galleryWrap, {
        y: 80, opacity: 0, scale: 0.96, duration: 0.9, ease: 'power3.out',
        scrollTrigger: { trigger: galleryWrap, start: 'top 85%', once: true }
      });
    }

    // CTA gold button: shimmer sweep on hover
    document.querySelectorAll('.btn-gold').forEach(btn => {
      const el = btn as HTMLElement;
      if (el.dataset['shimmerInit']) return;
      el.dataset['shimmerInit'] = '1';
      const shimmer = document.createElement('div');
      shimmer.style.cssText = 'position:absolute;top:0;left:-100%;width:50%;height:100%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.18),transparent);pointer-events:none;z-index:1;';
      el.style.position = 'relative';
      el.style.overflow = 'hidden';
      el.appendChild(shimmer);
      el.addEventListener('mouseenter', () => {
        gsap.fromTo(shimmer, { x: '-100%' }, { x: '250%', duration: 0.55, ease: 'power2.inOut' });
      });
    });
  }

  private refreshScrollTrigger() {
    setTimeout(() => {
      ScrollTrigger.refresh();
      this.zone.runOutsideAngular(() => this.setupCardHovers());
    }, 80);
  }

  private setupCardHovers() {
    const selectors = '.cat-card, .barber-card, .feature-card, .testimonial-card';
    document.querySelectorAll(selectors).forEach(card => {
      const el = card as HTMLElement;
      if (el.dataset['hoverInit']) return;
      el.dataset['hoverInit'] = '1';

      el.addEventListener('mousemove', (e: MouseEvent) => {
        const r = el.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width  - 0.5) * 2;
        const y = ((e.clientY - r.top)  / r.height - 0.5) * 2;
        gsap.to(el, {
          rotateY: x * 8, rotateX: -y * 8,
          duration: 0.35, ease: 'power2.out',
          transformPerspective: 900,
        });
      });

      el.addEventListener('mouseleave', () => {
        gsap.to(el, {
          rotateX: 0, rotateY: 0,
          duration: 0.6, ease: 'elastic.out(1, 0.5)',
        });
      });

      el.addEventListener('mouseenter', () => {
        gsap.to(el.querySelector('.feature-icon, .barber-avatar-wrap, .cat-img-wrap img'), {
          scale: 1.12, duration: 0.4, ease: 'back.out(2)',
        });
      });

      el.addEventListener('mouseleave', () => {
        gsap.to(el.querySelector('.feature-icon, .barber-avatar-wrap, .cat-img-wrap img'), {
          scale: 1, duration: 0.4, ease: 'power2.out',
        });
      });
    });
  }

  // ── Reserva modal ─────────────────────────────────────────────────
  abrirReservaModal() {
    this.mensajeReserva = '';
    this.reservaModalOpen = true;
    document.body.style.overflow = 'hidden';
    this.cdr.detectChanges();
  }

  onChatReserva() {
    this.abrirReservaModal();
  }

  cerrarReservaModal() {
    this.reservaModalOpen = false;
    this.turnoConfirmadoData = null;
    this.telefonoLocal = '';
    this.telTouched = false;
    document.body.style.overflow = '';
    this.cdr.detectChanges();
  }

  // ── Carousel ──────────────────────────────────────────────────────
  startCarousel() {
    this.carouselTimer = setInterval(() => {
      this.zone.run(() => {
        this.carouselIndex = (this.carouselIndex + 1) % this.galeria.length;
      });
    }, 5000);
  }

  nextSlide() {
    clearInterval(this.carouselTimer);
    this.carouselIndex = (this.carouselIndex + 1) % this.galeria.length;
    this.startCarousel();
  }

  prevSlide() {
    clearInterval(this.carouselTimer);
    this.carouselIndex = (this.carouselIndex - 1 + this.galeria.length) % this.galeria.length;
    this.startCarousel();
  }

  goToSlide(i: number) {
    clearInterval(this.carouselTimer);
    this.carouselIndex = i;
    this.startCarousel();
  }

  // ── Services ──────────────────────────────────────────────────────
  private readonly CAT_IMGS: Record<string, string> = {
    'Corte':      '/categorias/corte.webp',
    'Barba':      '/categorias/barba.webp',
    'Combo':      '/categorias/combo.webp',
    'Coloración': '/categorias/coloracion.webp',
  };

  private reagrupar() {
    this.categorias = this.agruparCategorias(this.servicios);
    this.cdr.detectChanges();
    this.refreshScrollTrigger();
  }

  private agruparCategorias(servicios: Servicio[]) {
    const map = new Map<string, Servicio[]>();
    for (const s of servicios) {
      const cat = s.categoria?.trim() || 'Otros';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(s);
    }
    if (this._categoriasApi.length > 0) {
      const result: { nombre: string; emoji: string; imagen: string; servicios: Servicio[] }[] = [];
      for (const c of this._categoriasApi) {
        if (map.has(c.nombre)) {
          const img = c.imagenUrl ? this.negocio.resolveImageUrl(c.imagenUrl) : (this.CAT_IMGS[c.nombre] ?? '');
          result.push({ nombre: c.nombre, emoji: c.emoji || '✂️', imagen: img, servicios: map.get(c.nombre)! });
        }
      }
      for (const [cat, items] of map.entries()) {
        if (!this._categoriasApi.some(c => c.nombre === cat)) {
          result.push({ nombre: cat, emoji: '✂️', imagen: this.CAT_IMGS[cat] ?? '', servicios: items });
        }
      }
      return result;
    }
    // Fallback: sin categorías de API, usar las del campo categoria del servicio
    return Array.from(map.entries())
      .map(([nombre, svcs]) => ({ nombre, emoji: '✂️', imagen: this.CAT_IMGS[nombre] ?? '', servicios: svcs }));
  }

  minPrecio(servicios: Servicio[]): number {
    if (!servicios.length) return 0;
    return Math.min(...servicios.map(s => s.precio));
  }

  img(url: string | undefined): string {
    return this.negocio.resolveImageUrl(url);
  }

  modalServCarruselMap = new Map<number, number>();
  servicioModalImgs(s: Servicio): string[] {
    return [s.imagenUrl, s.imagenUrl2, s.imagenUrl3].filter(Boolean) as string[];
  }
  modalCarruselIdx(id: number) { return this.modalServCarruselMap.get(id) ?? 0; }
  modalCarruselNext(id: number, max: number, e: Event) {
    e.stopPropagation();
    this.modalServCarruselMap.set(id, (this.modalCarruselIdx(id) + 1) % max);
  }
  modalCarruselPrev(id: number, max: number, e: Event) {
    e.stopPropagation();
    this.modalServCarruselMap.set(id, (this.modalCarruselIdx(id) - 1 + max) % max);
  }

  abrirCategoria(cat: typeof this.categorias[0]) {
    this.modalServCarruselMap.clear();
    this.categoriaModal = cat;
  }
  cerrarModal() { this.categoriaModal = null; }

  seleccionarServicio(s: Servicio) {
    this.reservaForm.servicio = s.nombre;
    this.slotsDisponibles = [];
    this.categoriaModal = null;
    this.abrirReservaModal();
  }

  scrollTo(id: string) {
    this.navOpen = false;
    const el = document.getElementById(id);
    if (!el) return;
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' });
  }

  onFechaOServicioCambia() {
    this.slotsDisponibles = [];
    this.reservaForm.hora = '';
    if (!this.reservaForm.fecha || !this.reservaForm.servicio) return;
    this.cargandoSlots = true;
    const barberoId = this.reservaForm.barberoId ? +this.reservaForm.barberoId : undefined;
    this.negocio.getDisponibilidad(this.reservaForm.fecha, this.reservaForm.servicio, barberoId).subscribe({
      next: slots => { this.slotsDisponibles = slots; this.cargandoSlots = false; this.cdr.detectChanges(); },
      error: () => { this.cargandoSlots = false; this.cdr.detectChanges(); }
    });
  }

  seleccionarSlot(slot: SlotDisponible) {
    this.reservaForm.hora = slot.hora;
    if (!this.reservaForm.barberoId) this.reservaForm.barberoId = String(slot.barberoId);
  }

  enviarReserva() {
    if (!this.reservaForm.paciente || !this.reservaForm.fecha || !this.reservaForm.hora || !this.reservaForm.servicio) return;
    const digits = this.telefonoLocal.replace(/\D/g, '');
    if (!digits) {
      this.alert.error('WhatsApp requerido', 'Ingresá tu número para poder contactarte');
      return;
    }
    if (digits.length !== this.paisCfg.digitos) {
      this.alert.error('Número inválido', `Ingresá ${this.paisCfg.digitos} dígitos sin el 0 inicial`);
      return;
    }
    const email = this.reservaForm.email.trim();
    if (email && !EMAIL_VALIDO.test(email)) {
      this.alert.error('Email inválido', 'Revisalo o dejá el campo vacío');
      return;
    }
    this.enviando = true;
    this.cdr.detectChanges();
    const turno: Turno = {
      paciente: this.reservaForm.paciente,
      telefono: digits ? '+' + this.paisCfg.prefijo + digits : '',
      email: email || undefined,
      servicio: this.reservaForm.servicio,
      fecha: this.reservaForm.fecha,
      hora: this.reservaForm.hora,
      barberoId: this.reservaForm.barberoId ? +this.reservaForm.barberoId : undefined
    };
    this.negocio.crearTurno(turno).subscribe({
      next: t => {
        const b = this.barberos.find(x => x.id === t.barberoId);
        this.turnoConfirmadoData = {
          paciente:      t.paciente      || this.reservaForm.paciente,
          telefono:      t.telefono      || '',
          fecha:         t.fecha         || this.reservaForm.fecha,
          hora:          t.hora          || this.reservaForm.hora,
          barberoNombre: b?.nombre       || '',
          servicio:      t.servicio      || this.reservaForm.servicio
        };
        this.reservaForm = { paciente: '', email: '', servicio: '', fecha: '', hora: '', barberoId: '' };
        this.telefonoLocal = '';
        this.slotsDisponibles = [];
        this.enviando = false;
        this.cdr.detectChanges();
      },
      error: (err: HttpErrorResponse) => {
        this.enviando = false;
        if (err.status === 409) {
          this.alert.error('Ese horario ya fue tomado', 'Por favor elegí otro horario disponible.');
          this.onFechaOServicioCambia();
        } else {
          this.alert.error('Error al reservar', 'Intentá de nuevo o contactanos directamente.');
        }
        this.cdr.detectChanges();
      }
    });
  }

  onCatImgError(e: Event) {
    const img = e.target as HTMLElement;
    img.style.display = 'none';
    const fallback = img.nextElementSibling as HTMLElement;
    if (fallback) fallback.style.display = 'flex';
  }

  onModalImgError(e: Event) {
    (e.target as HTMLElement).style.display = 'none';
  }

  onGaleriaImgError(e: Event) {
    (e.target as HTMLImageElement).src = 'https://placehold.co/1400x700/0a0a10/1a1a28?text=Galería';
  }

  private esc(v: string) {
    return v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }
}
