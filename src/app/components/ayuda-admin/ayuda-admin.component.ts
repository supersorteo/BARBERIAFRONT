import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';

interface Mensaje {
  pregunta: string;
  respuesta: string;
  fuentes: string[];
  error: boolean;
}

@Component({
  selector: 'app-ayuda-admin',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './ayuda-admin.component.html',
  styleUrls: ['./ayuda-admin.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AyudaAdminComponent {
  private readonly http = inject(HttpClient);

  readonly abierto = signal(false);
  readonly buscando = signal(false);
  readonly mensajes = signal<Mensaje[]>([]);
  readonly texto = signal('');

  preguntar() {
    const pregunta = this.texto().trim();
    if (!pregunta || this.buscando()) return;
    this.texto.set('');
    this.buscando.set(true);
    this.mensajes.update(m => [...m, { pregunta, respuesta: '', fuentes: [], error: false }]);

    this.http.post<{ respuesta: string; fuentes: string[] }>(`${environment.apiBase}/ayuda`, { texto: pregunta })
      .subscribe({
        next: r => this.completar({ respuesta: r.respuesta, fuentes: r.fuentes, error: false }),
        error: (e: HttpErrorResponse) => this.completar({
          respuesta: e.error?.error || 'No se pudo consultar la ayuda. Probá de nuevo.',
          fuentes: [],
          error: true
        })
      });
  }

  private completar(cambios: Partial<Mensaje>) {
    this.mensajes.update(m => m.map((x, i) => i === m.length - 1 ? { ...x, ...cambios } : x));
    this.buscando.set(false);
  }
}
