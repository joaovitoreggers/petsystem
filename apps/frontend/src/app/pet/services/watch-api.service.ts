import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { PetHazard, PetTeamRole, RiskAreaId } from '../pet-mock-data';
import { segment } from '../url-params';

export interface WatchView {
  id: string;
  location: string;
  unit: string;
  areas: RiskAreaId[];
  status: string;
  validUntil: string | null;
  technician: string;
  alarm: boolean;
  readings: { time: string; text: string }[];
  team: { name: string; petRole: PetTeamRole }[];
  hazards: PetHazard[];
}

/** Rota pública do link do vigia: o segredo do link é a autorização. */
@Injectable({ providedIn: 'root' })
export class WatchApiService {
  constructor(private readonly http: HttpClient) {}

  view(token: string): Observable<WatchView> {
    return this.http.get<WatchView>(`${environment.apiUrl}/watch/${segment(token)}`);
  }
}
