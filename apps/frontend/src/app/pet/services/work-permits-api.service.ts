import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ChecklistAnswer,
  CriticalAlert,
  FireWatchRound,
  GasReading,
  Pet,
  PetHazard,
  PetTeamMember,
  RiskAreaId,
} from '../pet-mock-data';
import { WorkPermitSignature } from './work-permit-signatures-api.service';
import { segment } from '../url-params';

export interface CreateWorkPermitPayload {
  areas: RiskAreaId[];
  location: string;
  unit: string;
  teamSize: number;
  date: string;
  start: string;
  // Amarra a criação às assinaturas eletrônicas já coletadas no assistente
  // (ver PetStateService.draftId/finishPet) — o back-end deriva
  // `technician` da assinatura do emitente quando presente, em vez de
  // confiar no campo abaixo.
  draftId: string;
  technician?: string;
  coordinates?: string;
  gas?: GasReading;
  alarm?: boolean;
  criticalAlerts?: CriticalAlert[];
  team?: PetTeamMember[];
  companyPhone?: string;
  description?: string;
  serviceType?: string;
  executingCompany?: string;
  plannedStart?: string;
  plannedEnd?: string;
  checklist?: Record<string, ChecklistAnswer>;
  fireWatchRounds?: FireWatchRound[];
  hazards?: PetHazard[];
  o2Cause?: string | null;
}

export interface EmitterStatus {
  supervisor: boolean;
  validUntil: string | null;
  problem: string | null;
}

export interface CloseWorkPermitPayload {
  end: string;
  durationMinutes: number;
  reason?: string;
  // Assinatura(s) de encerramento já coletadas (ver
  // PetStateService.encerrarPet) — o back-end deriva `closedBy` do
  // signerName da assinatura, nunca de um campo de texto livre.
  signatureIds: string[];
  // O aviso de alarme em aberto foi mostrado e confirmado.
  alarmAcknowledged?: boolean;
}

export interface OpenAlarm {
  since: string | null;
  generalSince: string | null;
}

@Injectable({ providedIn: 'root' })
export class WorkPermitsApiService {
  private readonly baseUrl = `${environment.apiUrl}/work-permits`;

  constructor(private readonly http: HttpClient) {}

  findAll(): Observable<Pet[]> {
    return this.http.get<Pet[]>(this.baseUrl);
  }

  create(payload: CreateWorkPermitPayload): Observable<Pet> {
    return this.http.post<Pet>(this.baseUrl, payload);
  }

  close(id: string, payload: CloseWorkPermitPayload): Observable<Pet> {
    return this.http.patch<Pet>(`${this.baseUrl}/${segment(id)}/close`, payload);
  }

  openAlarm(id: string): Observable<OpenAlarm> {
    return this.http.get<OpenAlarm>(`${this.baseUrl}/${segment(id)}/open-alarm`);
  }

  addReading(id: string, gas: GasReading, o2Cause?: string): Observable<Pet> {
    return this.http.patch<Pet>(`${this.baseUrl}/${segment(id)}/reading`, { gas, o2Cause });
  }

  // Se quem está logado pode liberar espaço confinado (NR-33 33.3.3).
  emitterStatus(): Observable<EmitterStatus> {
    return this.http.get<EmitterStatus>(`${this.baseUrl}/emitter-status`);
  }

  // Gera o link do vigia; o anterior deixa de valer.
  createWatchLink(id: string): Observable<{ token: string; validUntil: string | null }> {
    return this.http.post<{ token: string; validUntil: string | null }>(`${this.baseUrl}/${segment(id)}/watch-link`, {});
  }

  // Foto do ponto de entrada: corpo binário, não JSON. O tipo vem do próprio
  // Blob (o back-end confere pelo conteúdo de qualquer forma).
  uploadPhoto(id: string, photo: Blob): Observable<Pet> {
    return this.http.put<Pet>(`${this.baseUrl}/${segment(id)}/photo`, photo, {
      headers: { 'Content-Type': photo.type || 'image/jpeg' },
    });
  }

  // Precisa passar pelo HttpClient (e não por <img src>) para levar o token.
  fetchPhoto(id: string): Observable<Blob> {
    return this.http.get(`${this.baseUrl}/${segment(id)}/photo`, { responseType: 'blob' });
  }

  // Trilha de auditoria — quem assinou, quando, por qual método. Usada na
  // tela de detalhe.
  findSignatures(id: string): Observable<WorkPermitSignature[]> {
    return this.http.get<WorkPermitSignature[]>(`${this.baseUrl}/${segment(id)}/signatures`);
  }
}
