import { Component, Input, inject } from '@angular/core';
import { PetSitePhotoComponent } from './pet-site-photo.component';
import { PetStateService } from './pet-state.service';
import {
  ChecklistAnswer,
  GAS_LIMITS,
  GasKey,
  PET_TEAM_ROLE_LABEL,
  Pet,
  buildChecklistGroups,
  dateToBr,
  isGasWithinLimit,
  petStatusView,
  riskAreaNames,
  riskAreaNrs,
  requiresGasMonitoring,
} from './pet-mock-data';
import {
  SignatureLifecycleEvent,
  SignatureMethod,
  SignaturePetRole,
  WorkPermitSignature,
} from './services/work-permit-signatures-api.service';

interface FieldRow {
  label: string;
  value: string;
  /** Ocupa a linha inteira da grade. */
  wide?: boolean;
}

interface GasRow {
  label: string;
  value: string;
  limit: string;
  ok: boolean;
}

interface ChecklistRowGroup {
  title: string;
  items: { key: string; number: number; label: string; answer: ChecklistAnswer }[];
}

interface EventRow {
  time: string;
  type: string;
  text: string;
}

interface TeamRow {
  name: string;
  registration: string;
  role: string;
  roleLabel: string;
}

interface SignatureRow {
  signerName: string;
  role: string;
  event: string;
  method: string;
  signedAt: string;
  location: string;
}

const SIGNATURE_ROLE_LABEL: Record<SignaturePetRole, string> = {
  emitente: 'Emitente (libera)',
  executante: 'Executante responsável',
  vigia: 'Vigia',
  encerrante: 'Encerrante',
};

const SIGNATURE_METHOD_LABEL: Record<SignatureMethod, string> = {
  biometria: 'Biometria',
  cracha_pin: 'Crachá + PIN',
  sms_otp: 'Código SMS/WhatsApp',
};

const SIGNATURE_LIFECYCLE_LABEL: Record<SignatureLifecycleEvent, string> = {
  abertura: 'Abertura',
  encerramento: 'Encerramento',
};

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).replace(',', '');

// Os textos do histórico são gravados com ponto decimal; no papel, vírgula.
const decimalComma = (text: string) => text.replace(/(\d)\.(\d)/g, '$1,$2');

/**
 * Documento formal de uma PET, em folha A4. Segue sempre o mesmo padrão: as
 * nove seções aparecem em toda via, na mesma ordem e com a mesma numeração;
 * o que não se aplica ou não foi registrado é dito por escrito.
 *
 * Fica no DOM escondido (ver o SCSS); a impressão é feita por uma cópia solta
 * no body (ver printPetDocument).
 */
@Component({
  selector: 'app-pet-print-document',
  standalone: true,
  imports: [PetSitePhotoComponent],
  templateUrl: './pet-print-document.component.html',
  styleUrl: './pet-print-document.component.scss',
})
export class PetPrintDocumentComponent {
  protected readonly state = inject(PetStateService);

  @Input({ required: true }) pet!: Pet;
  @Input({ required: true }) signatures!: WorkPermitSignature[];

  get companyName(): string {
    return this.state.session()?.user?.companyGroupName ?? 'Empresa não informada';
  }

  get issuer(): string {
    return this.state.session()?.user?.name ?? '—';
  }

  get statusLabel(): string {
    return petStatusView(this.pet).label.toUpperCase();
  }

  get openedAt(): string {
    return `${dateToBr(this.pet.date)} ${this.pet.start}`;
  }

  get validUntilLabel(): string {
    return this.pet.validUntil ? dateTime(this.pet.validUntil) : 'Não registrada';
  }

  get fieldRows(): FieldRow[] {
    const p = this.pet;
    const text = (value: string | null | undefined) => value?.trim() || 'Não informado';
    return [
      { label: 'Unidade', value: text(p.unit) },
      { label: 'Local do serviço', value: text(p.location) },
      { label: 'Áreas de risco', value: riskAreaNames(p.areas), wide: true },
      { label: 'Normas aplicáveis', value: riskAreaNrs(p.areas) },
      { label: 'Tipo de intervenção', value: text(p.serviceType) },
      { label: 'Descrição do serviço', value: text(p.description), wide: true },
      { label: 'Empresa executante', value: text(p.executingCompany) },
      { label: 'Técnico emitente', value: text(p.technician) },
      { label: 'Abertura', value: this.openedAt },
      { label: 'Válida até', value: this.validUntilLabel },
      { label: 'Início previsto', value: text(p.plannedStart) },
      { label: 'Término previsto', value: text(p.plannedEnd) },
      { label: 'Coordenadas da abertura', value: p.coordinates?.trim() || 'Não registradas' },
      { label: 'Pessoas na equipe', value: String(p.teamSize) },
    ];
  }

  get gasRequired(): boolean {
    return requiresGasMonitoring(this.pet.areas);
  }

  get gasRows(): GasRow[] {
    const gas = this.pet.gas;
    if (!gas) return [];
    const keys: GasKey[] = ['o2', 'co', 'h2s', 'lel'];
    return keys.map((key) => {
      const limit = GAS_LIMITS[key];
      return {
        label: limit.plain,
        value: `${gas[key].toFixed(limit.decimals).replace('.', ',')} ${limit.unit}`,
        limit: limit.limitText,
        ok: isGasWithinLimit(key, gas[key]),
      };
    });
  }

  get readingRows(): { time: string; text: string }[] {
    return (this.pet.readings ?? []).map((r) => ({ time: r.time, text: decimalComma(r.text) }));
  }

  get teamRows(): TeamRow[] {
    return (this.pet.team ?? []).map((m) => ({
      name: m.name,
      registration: m.registration,
      role: m.role,
      roleLabel: PET_TEAM_ROLE_LABEL[m.petRole],
    }));
  }

  // Todas as respostas salvas, com o texto oficial do item, inclusive os
  // itens adicionais da empresa; numeração corrida.
  get checklistGroups(): ChecklistRowGroup[] {
    const checklist = this.pet.checklist ?? {};
    const groups = buildChecklistGroups(this.pet.areas, this.state.customChecklistItems()).map((group) => ({
      title: group.title,
      items: group.items.filter((item) => checklist[item.key] !== undefined),
    }));
    const listed = new Set(groups.flatMap((g) => g.items.map((i) => i.key)));
    const orphans = Object.keys(checklist).filter((key) => !listed.has(key));
    if (orphans.length > 0) {
      groups.push({
        title: 'Itens adicionais que não estão mais no cadastro',
        items: orphans.map((key) => ({ key, label: 'Texto do item indisponível' })),
      });
    }
    let number = 0;
    return groups
      .filter((group) => group.items.length > 0)
      .map((group) => ({
        title: group.title,
        items: group.items.map((item) => ({ ...item, number: ++number, answer: checklist[item.key] })),
      }));
  }

  // Fatos excepcionais do histórico: atmosfera fora do limite, liberações com
  // ressalva de PETs antigas e rondas de vigia preenchidas.
  get eventRows(): EventRow[] {
    return [
      ...(this.pet.atmosphereAlerts ?? []).map((a) => ({ time: a.timestamp, type: 'Atmosfera fora do limite', text: decimalComma(a.message) })),
      ...(this.pet.criticalAlerts ?? []).map((a) => ({ time: a.timestamp, type: 'Liberação com ressalva', text: a.message })),
      ...(this.pet.fireWatchRounds ?? [])
        .filter((r) => r.hora && r.nome)
        .map((r) => ({ time: r.hora, type: 'Ronda de vigia', text: r.nome })),
    ];
  }

  get closingRows(): FieldRow[] {
    const p = this.pet;
    if (p.status !== 'fechada') return [];
    return [
      { label: 'Horário de encerramento', value: p.end || 'Não registrado' },
      { label: 'Responsável', value: p.closedBy || 'Não registrado' },
      { label: 'Motivo', value: p.closeReason || 'Não registrado', wide: true },
    ];
  }

  get signatureRows(): SignatureRow[] {
    return this.signatures.map((sig) => ({
      signerName: sig.signerName,
      role: SIGNATURE_ROLE_LABEL[sig.petRole],
      event: SIGNATURE_LIFECYCLE_LABEL[sig.lifecycleEvent],
      method: SIGNATURE_METHOD_LABEL[sig.method],
      signedAt: dateTime(sig.signedAt),
      location: sig.geolocation
        ? `${sig.geolocation.lat.toFixed(6)}, ${sig.geolocation.lng.toFixed(6)}`
        : 'não registrado',
    }));
  }
}
