import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Company, WorkTeam } from '../pet-mock-data';
import { segment } from '../url-params';

export interface CompanyPayload {
  name?: string;
  isThirdParty?: boolean;
}

@Injectable({ providedIn: 'root' })
export class CompaniesApiService {
  private readonly baseUrl = `${environment.apiUrl}/companies`;

  constructor(private readonly http: HttpClient) {}

  findAll(): Observable<Company[]> {
    return this.http.get<Company[]>(this.baseUrl);
  }

  create(payload: CompanyPayload & { name: string }): Observable<Company> {
    return this.http.post<Company>(this.baseUrl, payload);
  }

  update(id: string, payload: CompanyPayload): Observable<Company> {
    return this.http.patch<Company>(`${this.baseUrl}/${segment(id)}`, payload);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${segment(id)}`);
  }
}

@Injectable({ providedIn: 'root' })
export class WorkTeamsApiService {
  private readonly baseUrl = `${environment.apiUrl}/work-teams`;

  constructor(private readonly http: HttpClient) {}

  findAll(): Observable<WorkTeam[]> {
    return this.http.get<WorkTeam[]>(this.baseUrl);
  }

  create(payload: { companyId: string; name: string }): Observable<WorkTeam> {
    return this.http.post<WorkTeam>(this.baseUrl, payload);
  }

  update(id: string, payload: { name: string }): Observable<WorkTeam> {
    return this.http.patch<WorkTeam>(`${this.baseUrl}/${segment(id)}`, payload);
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${segment(id)}`);
  }
}
