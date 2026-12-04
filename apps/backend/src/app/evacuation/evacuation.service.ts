import { createHash, randomBytes } from 'crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { assertOwnedByScope, filterOwnedByScope, TenantScope } from '../auth/tenant-scope';
import { EmergencyContactsService } from '../emergency-contacts/emergency-contacts.service';
import { WorkPermit } from '../work-permits/entities/work-permit.entity';
import { WorkPermitsService } from '../work-permits/work-permits.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EVACUATION_ALERT_REPOSITORY, type IEvacuationAlertRepository } from './repositories/evacuation-alert-repository.interface';
import {
  ActiveEvacuation,
  PublicEvacuationStatus,
  TriggerEvacuationResult,
} from './evacuation.types';

const NOT_FOUND_MESSAGE = 'Alerta de evacuação não encontrado';

// O link público mostra nome do responsável e local: vale enquanto a
// emergência é recente, não para sempre.
const LINK_TTL_AFTER_RESOLVED_MS = 24 * 60 * 60 * 1000;
const LINK_TTL_UNRESOLVED_MS = 7 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function isLinkExpired(alert: { triggeredAt: Date; resolvedAt: Date | null }, now = Date.now()): boolean {
  return alert.resolvedAt
    ? now - alert.resolvedAt.getTime() > LINK_TTL_AFTER_RESOLVED_MS
    : now - alert.triggeredAt.getTime() > LINK_TTL_UNRESOLVED_MS;
}

/**
 * Público boundary de EvacuationModule. Orquestra o que acontece quando uma
 * evacuação é acionada: registra o alerta, busca a brigada cadastrada
 * (EmergencyContactsModule) e dispara SMS/WhatsApp (NotificationsService)
 * com um link para a página pública de status — ver getPublicStatus.
 */
@Injectable()
export class EvacuationService {
  constructor(
    @Inject(EVACUATION_ALERT_REPOSITORY)
    private readonly evacuationAlertRepository: IEvacuationAlertRepository,
    private readonly workPermitsService: WorkPermitsService,
    private readonly emergencyContactsService: EmergencyContactsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async trigger(workPermitId: string | null, scope: TenantScope): Promise<TriggerEvacuationResult> {
    // Sem grupo (platform-admin) a brigada seria a de TODOS os tenants: o
    // alerta notificaria contatos de empresas que nada têm a ver com ele.
    if (!scope.companyGroupId) {
      throw new BadRequestException(
        'Acione a evacuação com um usuário vinculado a um grupo de empresas',
      );
    }
    const permit = workPermitId
      ? await this.workPermitsService.findById(workPermitId, scope)
      : null;

    // O link leva um segredo próprio, que não é o id do alerta: ver a lista de
    // alertas (ou o banco) não dá acesso à página pública.
    const token = randomBytes(32).toString('base64url');
    const alert = await this.evacuationAlertRepository.create({
      publicTokenHash: hashToken(token),
      workPermitId: permit?.id ?? null,
      companyGroupId: scope.companyGroupId,
      branchId: scope.branchId,
    });

    const contacts = await this.emergencyContactsService.findAll(scope);
    const statusUrl = this.notificationsService.buildStatusLink(token);
    const message = this.composeMessage(permit, statusUrl);
    const deliveries = await this.notificationsService.notifyContacts(contacts, message);

    return {
      alertId: alert.id,
      statusUrl,
      contactsNotified: contacts.length,
      deliveries,
    };
  }

  async resolve(id: string, scope: TenantScope): Promise<void> {
    const alert = await this.evacuationAlertRepository.findById(id);
    if (!alert) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(alert, scope, NOT_FOUND_MESSAGE);
    await this.evacuationAlertRepository.markResolved(id);
  }

  async listActive(scope: TenantScope): Promise<ActiveEvacuation[]> {
    const alerts = filterOwnedByScope(await this.evacuationAlertRepository.findUnresolved(scope), scope);
    return alerts.map((alert) => ({
      alertId: alert.id,
      triggeredAt: alert.triggeredAt.toISOString(),
      workPermitId: alert.workPermitId,
    }));
  }

  // Deliberadamente sem checagem de tenant — o token do link (aleatório, de
  // 256 bits) é a autorização: é assim que quem recebe o SMS/WhatsApp, sem
  // login nenhum, consegue ver a situação.
  async getPublicStatus(token: string): Promise<PublicEvacuationStatus | null> {
    const alert = await this.evacuationAlertRepository.findByPublicTokenHash(hashToken(token));
    if (!alert || !alert.companyGroupId || isLinkExpired(alert)) {
      return null;
    }

    // Papel sem privilégio de propósito: o recorte por grupo/filial do alerta
    // precisa valer aqui (platform-admin enxergaria todos os clientes).
    const scope: TenantScope = {
      role: 'public-status',
      companyGroupId: alert.companyGroupId,
      branchId: alert.branchId,
    };

    if (alert.workPermitId) {
      const permit = await this.workPermitsService.findById(alert.workPermitId, scope);
      return {
        triggeredAt: alert.triggeredAt.toISOString(),
        resolvedAt: alert.resolvedAt?.toISOString() ?? null,
        workPermit: permit ? this.toPublicWorkPermit(permit) : null,
        summary: null,
      };
    }

    const openPermits = (await this.workPermitsService.findAll(scope)).filter(
      (p) => p.status !== 'fechada',
    );

    return {
      triggeredAt: alert.triggeredAt.toISOString(),
      resolvedAt: alert.resolvedAt?.toISOString() ?? null,
      workPermit: null,
      summary: {
        openPets: openPermits.length,
        peopleInField: openPermits.reduce((sum, p) => sum + p.teamSize, 0),
        units: new Set(openPermits.map((p) => p.unit)).size,
      },
    };
  }

  private toPublicWorkPermit(permit: WorkPermit) {
    return {
      id: permit.id,
      location: permit.location,
      unit: permit.unit,
      areas: permit.areas,
      status: permit.status,
      teamSize: permit.teamSize,
      technician: permit.technician,
    };
  }

  // Sem acento de propósito: SMS em GSM-7 cabe 160 caracteres por segmento,
  // mas qualquer caractere fora da tabela (incluindo acento) troca a
  // codificação inteira pra UCS-2, que cabe só 70 — o mesmo texto viraria
  // 3 segmentos em vez de 1. WhatsApp não tem essa restrição, mas usar a
  // mesma mensagem nos dois canais é mais simples que manter duas versões.
  private composeMessage(permit: WorkPermit | null, statusUrl: string): string {
    const where = permit ? `${permit.location} - ${permit.unit}` : 'frentes de trabalho ativas';
    return `EVACUACAO ACIONADA - ${where}. Acompanhe a situacao em tempo real: ${statusUrl}`;
  }
}
