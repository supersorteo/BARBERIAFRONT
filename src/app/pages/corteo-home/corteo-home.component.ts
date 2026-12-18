import { Component, HostListener, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { SeoService } from '../../shared/seo.service';

interface PlanPrecio {
  tipo: string;
  precioUsd: number;
  precioUyu: number;
  precioArs: number;
}

@Component({
  selector: 'app-corteo-home',
  standalone: true,
  imports: [RouterLink, DecimalPipe],
  templateUrl: './corteo-home.component.html',
  styleUrl: './corteo-home.component.css'
})
export class CorteoHomeComponent implements OnInit {
  scrolled = false;
  precios = signal<PlanPrecio[]>([]);
  faqAbierto: number | null = null;

  toggleFaq(i: number): void {
    this.faqAbierto = this.faqAbierto === i ? null : i;
  }

  constructor(private http: HttpClient, private router: Router, private seo: SeoService) {}

  scrollToPlanes(): void {
    const el = document.getElementById('planes');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    } else {
      this.router.navigate(['/'], { fragment: 'planes' });
    }
  }

  irARegistro(): void {
    this.router.navigate(['/registro']);
  }

  ngOnInit(): void {
    this.seo.pagina({
      titulo: 'Corteo — Agenda de turnos online para barberías y peluquerías',
      descripcion: 'Sistema de reservas online para barberías y peluquerías: agenda por barbero, recordatorios por correo y WhatsApp, pagos y página propia para tu negocio.',
      imagen: 'icons/corteo-512.png'
    });
    const base = environment.apiBase.replace('/api/v1', '');
    this.http.get<PlanPrecio[]>(`${base}/api/plan-precios`)
      .subscribe({ next: (p) => this.precios.set(p), error: () => {} });
  }

  @HostListener('window:scroll')
  onScroll(): void {
    this.scrolled = window.scrollY > 40;
  }
}
