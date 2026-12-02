import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { TeamMember } from '../pet-mock-data';

export type CreateTeamMemberPayload = TeamMember;

export type UpdateTeamMemberPayload = Partial<
  Pick<TeamMember, 'name' | 'role' | 'company' | 'unit' | 'isThirdParty' | 'documents' | 'phone'>
> & { companyId?: string; teamId?: string | null };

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
    return this.http.patch<TeamMember>(`${this.baseUrl}/${registration}`, payload);
  }

  remove(registration: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${registration}`);
  }

  setPin(registration: string, pin: string): Observable<void> {
    return this.http.patch<void>(`${this.baseUrl}/${registration}/pin`, { pin });
  }
}
