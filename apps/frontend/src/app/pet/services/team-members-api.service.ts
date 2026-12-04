import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { TeamMember } from '../pet-mock-data';
import { segment } from '../url-params';

export type CreateTeamMemberPayload = TeamMember;

export type UpdateTeamMemberPayload = Partial<
  Pick<TeamMember, 'name' | 'role' | 'company' | 'unit' | 'isThirdParty' | 'documents' | 'phone'>
> & { companyId?: string; teamId?: string | null };

/** Prova para definir um PIN: o código do funcionário ou o motivo da exceção. */
export type PinProof = { code: string } | { reason: string };

export interface PinCodeDelivery {
  delivery: 'sent' | 'not_configured';
  devCode?: string;
}

@Injectable({ providedIn: 'root' })
export class TeamMembersApiService {
  private readonly baseUrl = `${environment.apiUrl}/team-members`;

  constructor(private readonly http: HttpClient) {}

  findAll(): Observable<TeamMember[]> {
    return this.http.get<TeamMember[]>(this.baseUrl);
  }

  create(payload: CreateTeamMemberPayload): Observable<TeamMember> {
    return this.http.post<TeamMember>(this.baseUrl, payload);
  }

  update(registration: string, payload: UpdateTeamMemberPayload): Observable<TeamMember> {
    return this.http.patch<TeamMember>(`${this.baseUrl}/${segment(registration)}`, payload);
  }

  remove(registration: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${segment(registration)}`);
  }

  sendPinCode(registration: string, channel: 'sms' | 'whatsapp'): Observable<PinCodeDelivery> {
    return this.http.post<PinCodeDelivery>(`${this.baseUrl}/${segment(registration)}/pin/code`, { channel });
  }

  setPin(registration: string, pin: string, proof: PinProof): Observable<void> {
    return this.http.patch<void>(`${this.baseUrl}/${segment(registration)}/pin`, { pin, ...proof });
  }
}
