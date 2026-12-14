import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PagoAdmin, SuperAdminService } from '../../superadmin.service';

@Component({
  selector: 'app-pagos-admin',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './pagos-admin.component.html',
  styleUrl: './pagos-admin.component.css'
})
export class PagosAdminComponent implements OnInit {
  pagos: PagoAdmin[] = [];
  email = '';
  cargando = false;
  error = '';

  constructor(private sa: SuperAdminService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.buscar();
  }

  buscar(): void {
    this.cargando = true;
    this.error = '';
    this.sa.getPagos(this.email.trim()).subscribe({
      next: pagos => { this.pagos = pagos; this.cargando = false; this.cdr.detectChanges(); },
      error: () => { this.error = 'No pudimos cargar los pagos.'; this.cargando = false; this.cdr.detectChanges(); }
    });
  }

  copiar(codigo: string): void {
    navigator.clipboard?.writeText(codigo).catch(() => {});
  }
}
