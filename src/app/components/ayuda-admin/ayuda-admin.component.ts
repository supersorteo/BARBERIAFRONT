import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';

const RAIZ = environment.apiBase.replace('/api/v1', '');

interface Mensaje { rol: 'user' | 'bot'; texto: string; hora: string; fuente?: string; }
interface Asistente { nombre: string; saludo: string; }

@Component({
  selector: 'app-ayuda-admin',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './ayuda-admin.component.html',
  // Mismos estilos que el chat de Pelusín; el segundo archivo solo ajusta lo propio
  styleUrls: ['../chat-widget/chat-widget.component.css', './ayuda-admin.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AyudaAdminComponent {
  private readonly http = inject(HttpClient);
  private readonly lista = viewChild<ElementRef<HTMLElement>>('lista');

  readonly embebido = input(false);
  readonly recarga = input(0);

  readonly abierto = signal(false);
  readonly buscando = signal(false);
  readonly mensajes = signal<Mensaje[]>([]);
  readonly texto = signal('');
  readonly asistente = signal<Asistente>({
    nombre: 'Don Fígaro',
    saludo: '¡Buenas! Soy Don Fígaro. Preguntame cómo usar tu panel.'
  });
  readonly visible = computed(() => this.embebido() || this.abierto());

  private readonly base = computed(() => this.embebido() ? `${RAIZ}/api/superadmin/ayuda` : `${environment.apiBase}/ayuda`);

  constructor() {
    effect(() => {
      this.recarga();
      this.http.get<Asistente>(`${this.base()}/asistente`).subscribe({
        next: a => this.asistente.set(a),
        error: () => {}
      });
    });
    effect(() => {
      this.mensajes();
      this.buscando();
      const caja = this.lista()?.nativeElement;
      if (caja) setTimeout(() => caja.scrollTop = caja.scrollHeight);
    });
  }

  preguntar() {
    const pregunta = this.texto().trim();
    if (!pregunta || this.buscando()) return;
    this.texto.set('');
    this.buscando.set(true);
    this.agregar({ rol: 'user', texto: pregunta });

    const url = this.embebido() ? `${this.base()}/preguntar` : this.base();
    this.http.post<{ respuesta: string; fuentes: string[] }>(url, { texto: pregunta }).subscribe({
      next: r => this.responder(r.respuesta, r.fuentes[0]),
      error: (e: HttpErrorResponse) => this.responder(e.error?.error || 'No se pudo consultar la ayuda. Probá de nuevo.')
    });
  }

  alTeclear(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.preguntar();
    }
  }

  // Angular sanea el innerHTML; se escapa antes para que el texto no se lea como etiquetas
  formato(texto: string): string {
    return texto
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');
  }

  private responder(texto: string, fuente?: string) {
    this.agregar({ rol: 'bot', texto, fuente });
    this.buscando.set(false);
  }

  private agregar(mensaje: Omit<Mensaje, 'hora'>) {
    const hora = new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    this.mensajes.update(m => [...m, { ...mensaje, hora }]);
  }
}
