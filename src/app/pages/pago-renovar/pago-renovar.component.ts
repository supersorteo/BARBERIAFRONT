import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NegocioService } from '../../negocio.service';
import { EMAIL_VALIDO, PLANES, PagoService, PlanPrecioPublico, PlanTipo, Proveedor } from '../../pago.service';
import {
  NOMBRE_PROVEEDOR, OpcionPlan, PAISES, PaisConfig,
  formatoPrecio, opcionesDePlan, precioProveedor, proveedoresDisponibles
} from '../../pagos-opciones';

const SLUG_VALIDO = /^[a-z0-9][a-z0-9-]{0,59}$/;
const TIPOS_PLAN: PlanTipo[] = PLANES.map(p => p.tipo);

@Component({
  selector: 'app-pago-renovar',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './pago-renovar.component.html',
  styleUrl: './pago-renovar.component.css'
})
export class PagoRenovarComponent implements OnInit {
  readonly paises = PAISES;
  readonly nombreProveedor = NOMBRE_PROVEEDOR;
  readonly dominio = window.location.host;
  pais: PaisConfig = PAISES[0];
  slug = '';
  email = '';
  plan: PlanTipo = 'PLAN_EMPRENDEDOR';
  precios: PlanPrecioPublico[] = [];
  pagando = false;
  proveedorActivo: Proveedor | null = null;
  error = '';
  paisResuelto = false;
  resolviendoPais = false;

  constructor(private pagos: PagoService, private negocio: NegocioService, private route: ActivatedRoute, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.slug = (this.route.snapshot.queryParamMap.get('slug') ?? '').trim().toLowerCase().slice(0, 60);

    const paisParam = this.route.snapshot.queryParamMap.get('pais');
    const paisEncontrado = paisParam ? PAISES.find(p => p.id === paisParam.toUpperCase()) : null;
    if (paisEncontrado) this.pais = paisEncontrado;

    const planParam = this.route.snapshot.queryParamMap.get('plan') as PlanTipo;
    if (planParam && TIPOS_PLAN.includes(planParam)) this.plan = planParam;

    this.resolverPais();

    this.pagos.getPlanPrecios().subscribe({
      next: p => { this.precios = p; this.ajustarPlan(); this.cdr.detectChanges(); },
      error: () => {}
    });
  }

  resolverPais(): void {
    const slug = this.slug.trim().toLowerCase();
    if (this.route.snapshot.queryParamMap.get('pais')) return;
    this.paisResuelto = false;
    if (!this.esRenovacion || !SLUG_VALIDO.test(slug)) return;
    this.resolviendoPais = true;
    this.negocio.paisDeNegocio(slug).subscribe(codigo => {
      const encontrado = PAISES.find(p => p.id === codigo?.toUpperCase());
      if (encontrado) {
        this.pais = encontrado;
        this.paisResuelto = true;
        this.ajustarPlan();
      }
      this.resolviendoPais = false;
      this.cdr.detectChanges();
    });
  }

  get paisFijo(): boolean { return !!this.route.snapshot.queryParamMap.get('pais'); }
  get planFijo(): boolean { return !!this.route.snapshot.queryParamMap.get('plan'); }

  get opcionesPlan(): OpcionPlan[] {
    return opcionesDePlan(this.precios, TIPOS_PLAN, this.pais);
  }

  get planSeleccionado(): PlanPrecioPublico | undefined {
    return this.precios.find(p => p.tipo === this.plan);
  }

  get proveedores(): Proveedor[] {
    return proveedoresDisponibles(this.pais, this.planSeleccionado);
  }

  get mercadoPagoNoDisponible(): boolean {
    return !this.pais.proveedoresOnline.includes('MERCADOPAGO');
  }

  precioDe(proveedor: Proveedor): string | null {
    const precio = precioProveedor(this.planSeleccionado, proveedor);
    return precio ? formatoPrecio(precio) : null;
  }

  elegirPais(pais: PaisConfig): void {
    this.pais = pais;
    this.ajustarPlan();
  }

  get esRenovacion(): boolean {
    return !!this.route.snapshot.queryParamMap.get('slug');
  }

  pagar(proveedor: Proveedor): void {
    if (this.pagando) return;
    const slug = this.slug.trim().toLowerCase();
    if (slug && !SLUG_VALIDO.test(slug)) {
      this.error = 'El identificador no es válido.';
      return;
    }
    if (!slug && this.esRenovacion) {
      this.error = 'Ingresá el identificador de tu barbería.';
      return;
    }
    const email = this.email.trim();
    if (!slug && !EMAIL_VALIDO.test(email)) {
      this.error = 'Ingresá un email válido para poder entregarte el código.';
      return;
    }
    this.error = '';
    this.pagando = true;
    this.proveedorActivo = proveedor;
    // Para nuevo registro (sin slug) guardamos el país elegido; el registro lo leerá
    if (!slug) {
      try { sessionStorage.setItem('corteo.pagoPais', this.pais.id); } catch {}
    }
    this.pagos.iniciarPago(proveedor, this.plan, slug || undefined, slug ? undefined : email).subscribe({
      next: checkout => {
        try {
          this.pagos.irAlCheckout(checkout.checkoutUrl);
        } catch {
          this.fallar('No pudimos abrir el pago. Intentá de nuevo.');
        }
      },
      error: e => this.fallar(PagoService.mensajeError(e))
    });
  }

  private ajustarPlan(): void {
    const opciones = this.opcionesPlan;
    if (opciones.length > 0 && !opciones.some(o => o.tipo === this.plan)) this.plan = opciones[0].tipo;
  }

  private fallar(mensaje: string): void {
    this.error = mensaje;
    this.pagando = false;
    this.proveedorActivo = null;
    this.cdr.detectChanges();
  }
}
