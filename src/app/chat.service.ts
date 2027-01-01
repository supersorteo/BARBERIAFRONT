import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../environments/environment';

export interface ChatRequest {
  tenantId: string;
  sessionId: string;
  mensaje: string;
}

export interface ChatResponse {
  respuesta: string;
  restantes?: number;
  limite?: number;
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private apiUrl = environment.apiUrl;
  constructor(private http: HttpClient) {}
  prueba(tenantId: string): Observable<{ restantes: number; limite: number } | null> {
    return this.http.get<{ restantes: number; limite: number } | null>(`${this.apiUrl}/prueba`, { params: { tenantId } });
  }

  enviar(request: ChatRequest): Observable<ChatResponse> {
    return this.http.post<ChatResponse>(this.apiUrl, request);
  }
}
