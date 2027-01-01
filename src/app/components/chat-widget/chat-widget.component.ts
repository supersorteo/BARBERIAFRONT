import { Component, ChangeDetectorRef, Input, Output, EventEmitter, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ChatService, ChatResponse } from '../../chat.service';
import { AuthService } from '../../auth.service';
import { TenantContextService } from '../../tenant-context.service';
import { InvitacionRegistroComponent } from '../invitacion-registro/invitacion-registro.component';

interface Mensaje { rol: 'user' | 'bot'; texto: string; hora: string; }

const MARKER = '[ABRIR_MODAL_RESERVA]';

@Component({
  selector: 'app-chat-widget',
  standalone: true,
  imports: [CommonModule, FormsModule, InvitacionRegistroComponent],
  templateUrl: './chat-widget.component.html',
  styleUrl: './chat-widget.component.css'
})
export class ChatWidgetComponent {
  @Input() nombreNegocio = '';
  @Input() elevarFab = false;

  readonly prueba = signal<{ restantes: number; limite: number } | null>(null);
  abierto = false;
  mensajes: Mensaje[] = [];
  inputTexto = '';
  escribiendo = false;
  sessionId = globalThis.crypto?.randomUUID?.() ?? `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  get tenantId(): string {
    return this.tenantCtx.resolve(this.authService.getUser()?.tenantId);
  }

  @Output() abrirReserva = new EventEmitter<void>();

  constructor(
    private chatService: ChatService,
    private cdr: ChangeDetectorRef,
    private authService: AuthService,
    private tenantCtx: TenantContextService,
    private sanitizer: DomSanitizer
  ) {}

  formatMensaje(texto: string): SafeHtml {
    const escaped = texto
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    const html = escaped
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/\n/g, '<br>');
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  toggle() {
    this.abierto = !this.abierto;
    if (this.abierto) this.chatService.prueba(this.tenantId).subscribe({ next: p => this.prueba.set(p), error: () => {} });
    if (this.abierto && this.mensajes.length === 0) {
      const nombre = this.nombreNegocio || 'la barbería';
      this.agregar('bot', `¡Hola! Soy el asistente de ${nombre} ✂️ ¿En qué te puedo ayudar?`);
    }
  }

  enviar() {
    const texto = this.inputTexto.trim();
    if (!texto || this.escribiendo || this.prueba()?.restantes === 0) return;
    this.agregar('user', texto);
    this.inputTexto = '';
    this.escribiendo = true;
    this.chatService.enviar({ tenantId: this.tenantId, sessionId: this.sessionId, mensaje: texto })
      .subscribe({
        next: (res) => {
          this.escribiendo = false;
          this.anotarPrueba(res);
          const tieneMarker = res.respuesta.includes(MARKER);
          const textoLimpio = res.respuesta.replace(MARKER, '').trim();
          this.agregar('bot', textoLimpio || '¡Te abro el formulario para reservar!');
          if (tieneMarker) this.abrirReserva.emit();
          this.cdr.detectChanges();
        },
        error: (e: HttpErrorResponse) => {
          this.escribiendo = false;
          this.anotarPrueba(e.error);
          this.agregar('bot', this.motivoDelRechazo(e));
          this.cdr.detectChanges();
        }
      });
  }

  puntos(limite: number): number[] {
    return Array.from({ length: limite }, (_, i) => i);
  }

  private anotarPrueba(res: Partial<ChatResponse> | null) {
    if (typeof res?.restantes === 'number' && typeof res.limite === 'number') {
      this.prueba.set({ restantes: res.restantes, limite: res.limite });
    }
  }

  private motivoDelRechazo(e: HttpErrorResponse): string {
    const motivo = e.status === 429 || e.status === 503 ? e.error?.respuesta ?? e.error?.error : null;
    return typeof motivo === 'string' && motivo ? motivo : 'No pudimos contactar al asistente. Intentá de nuevo más tarde.';
  }

  onKey(e: KeyboardEvent) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.enviar(); } }

  private agregar(rol: 'user' | 'bot', texto: string) {
    const hora = new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    this.mensajes.push({ rol, texto, hora });
  }
}
