import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { segment } from '../url-params';

export type DeliveryStatus = 'sent' | 'failed' | 'not_configured';

export interface ContactDelivery {
  contactId: string;
  sms: DeliveryStatus;
  whatsapp: DeliveryStatus;
}

export interface TriggerEvacuationResult {
  alertId: string;
  statusUrl: string;
  contactsNotified: number;
  deliveries: ContactDelivery[];
}

export interface PublicWorkPermitStatus {
  id: string;
  location: string;
  unit: string;
  areas: string[];
  status: string;
  teamSize: number;
  technician: string;
}

export interface PublicOpenPetsSummary {
  openPets: number;
  peopleInField: number;
  units: number;
}

export interface PublicEvacuationStatus {
  triggeredAt: string;
  resolvedAt: string | null;
  workPermit: PublicWorkPermitStatus | null;
  summary: PublicOpenPetsSummary | null;
}

export interface ActiveEvacuation {
  alertId: string;
  triggeredAt: string;
  workPermitId: string | null;
}

@Injectable({ providedIn: 'root' })
export class EvacuationApiService {
  private readonly baseUrl = `${environment.apiUrl}/evacuation`;

  constructor(private readonly http: HttpClient) {}

  trigger(workPermitId: string | null): Observable<TriggerEvacuationResult> {
    return this.http.post<TriggerEvacuationResult>(`${this.baseUrl}/trigger`, {
      workPermitId: workPermitId ?? undefined,
    });
  }

  active(): Observable<ActiveEvacuation[]> {
    return this.http.get<ActiveEvacuation[]>(`${this.baseUrl}/active`);
  }

  resolve(alertId: string): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${segment(alertId)}/resolve`, {});
  }

  // Sem o interceptor de auth atrapalhar: a rota é pública (ver
  // EvacuationController.publicStatus), então funciona igual com ou sem
  // sessão — quem abre o link do SMS pode nunca ter feito login.
  publicStatus(token: string): Observable<PublicEvacuationStatus> {
    return this.http.get<PublicEvacuationStatus>(`${this.baseUrl}/public/${segment(token)}`);
  }
}
