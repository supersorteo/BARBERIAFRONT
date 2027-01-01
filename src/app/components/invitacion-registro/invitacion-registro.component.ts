import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-invitacion-registro',
  standalone: true,
  templateUrl: './invitacion-registro.component.html',
  styleUrl: './invitacion-registro.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InvitacionRegistroComponent {
  private readonly router = inject(Router);

  readonly aclaracion = input('Incluye 14 días de prueba gratis.');
  readonly confirmando = signal(false);

  irAlRegistro() {
    this.router.navigate(['/registro']);
  }
}
