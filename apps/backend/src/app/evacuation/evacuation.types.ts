import { ContactDelivery } from '../notifications/notifications.service';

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

// O que a tela do vigia sabe sobre alarmes: nada de ids, contatos ou links.
export interface WatchAlarmStatus {
  // Alarme em aberto desta PET.
  active: boolean;
  triggeredAt: string | null;
  // `false`: nenhuma mensagem saiu para a brigada (avisar por rádio/telefone).
  brigadeNotified: boolean;
  // Retirada geral em aberto na empresa, sem PET específica.
  generalSince: string | null;
}
