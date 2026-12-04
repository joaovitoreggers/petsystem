import { createHash, randomBytes } from 'crypto';
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { assertOwnedByScope, filterOwnedByScope, TenantScope } from '../auth/tenant-scope';
import { EmergencyContactsService } from '../emergency-contacts/emergency-contacts.service';
import { EPHEMERAL_STORE, type EphemeralStore } from '../ephemeral-store/ephemeral-store';
import { WorkPermit } from '../work-permits/entities/work-permit.entity';
import { WorkPermitsService } from '../work-permits/work-permits.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EVACUATION_ALERT_REPOSITORY, type IEvacuationAlertRepository } from './repositories/evacuation-alert-repository.interface';
import {
  ActiveEvacuation,
  PublicEvacuationStatus,
  TriggerEvacuationResult,
  WatchAlarmStatus,
} from './evacuation.types';

const NOT_FOUND_MESSAGE = 'Alerta de evacuação não encontrado';
const WATCH_LINK_INVALID = 'Este link não vale mais';
const WATCH_ALARM_LOCK_MS = 30_000;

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
  private readonly logger = new Logger(EvacuationService.name);

  constructor(
    @Inject(EVACUATION_ALERT_REPOSITORY)
    private readonly evacuationAlertRepository: IEvacuationAlertRepository,
    private readonly workPermitsService: WorkPermitsService,
    private readonly emergencyContactsService: EmergencyContactsService,
    private readonly notificationsService: NotificationsService,
    @Inject(EPHEMERAL_STORE) private readonly store: EphemeralStore,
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

    const { statusUrl, contacts, deliveries } = await this.notifyBrigade(alert.id, permit, token, scope, 'EVACUACAO ACIONADA');

    return {
      alertId: alert.id,
      statusUrl,
      contactsNotified: contacts,
      deliveries,
    };
  }

  /**
   * Alarme acionado pelo vigia na tela do QR, sem sessão: o segredo do link é a
   * autorização. Um alarme em aberto por PET — repetir o toque não reenvia
   * mensagens, a menos que nenhuma tenha saído. Encerrar continua restrito a
   * quem tem login.
   */
  async triggerFromWatch(watchToken: string): Promise<WatchAlarmStatus> {
    const permit = await this.requireWatchPermit(watchToken);
    const scope = this.permitScope(permit);
    const lockKey = `watch-alarm:${permit.id}`;
    // Com o armazenamento fora do ar, o alarme sai mesmo assim: duplicar é
    // melhor do que não avisar.
    const attempts = await this.store.increment(lockKey, WATCH_ALARM_LOCK_MS).catch(() => 1);
    if (attempts > 1) {
      throw new ConflictException('O alarme já está sendo enviado. Aguarde um instante.');
    }
    try {
      const current = await this.openAlertOf(permit);
      if (!current || current.brigadeNotified === false) {
        const token = randomBytes(32).toString('base64url');
        let alertId = current?.id;
        if (alertId) {
          await this.evacuationAlertRepository.setPublicTokenHash(alertId, hashToken(token));
        } else {
          alertId = (
            await this.evacuationAlertRepository.create({
              publicTokenHash: hashToken(token),
              workPermitId: permit.id,
              companyGroupId: scope.companyGroupId,
              branchId: scope.branchId,
            })
          ).id;
        }
        this.logger.warn(`Alarme acionado pela tela do vigia: ${permit.id}`);
        await this.notifyBrigade(alertId, permit, token, scope, 'EVACUACAO ACIONADA PELO VIGIA');
      }
      return this.alarmStatus(permit);
    } finally {
      await this.store.delete(lockKey).catch(() => undefined);
    }
  }

  async watchAlarmStatus(watchToken: string): Promise<WatchAlarmStatus> {
    return this.alarmStatus(await this.requireWatchPermit(watchToken));
  }

  private async requireWatchPermit(watchToken: string): Promise<WorkPermit> {
    const permit = await this.workPermitsService.findByWatchToken(watchToken);
    if (!permit?.companyGroupId) {
      throw new NotFoundException(WATCH_LINK_INVALID);
    }
    return permit;
  }

  // Papel sem privilégio, recortado no grupo/filial da PET (ver getPublicStatus).
  private permitScope(permit: WorkPermit): TenantScope {
    return { role: 'public-status', companyGroupId: permit.companyGroupId, branchId: permit.branchId };
  }

  private async openAlertOf(permit: WorkPermit) {
    const [alert] = await this.evacuationAlertRepository.findUnresolvedByWorkPermit(
      permit.id,
      permit.companyGroupId as string,
    );
    return alert;
  }

  // Retirada geral da empresa ou da filial da PET.
  private async openGeneralAlert(permit: WorkPermit) {
    const alerts = await this.evacuationAlertRepository.findUnresolved({
      ...this.permitScope(permit),
      branchId: null,
    });
    return alerts.find(
      (a) =>
        !a.workPermitId &&
        a.companyGroupId === permit.companyGroupId &&
        (!a.branchId || a.branchId === permit.branchId) &&
        !isLinkExpired(a),
    );
  }

  private async alarmStatus(permit: WorkPermit): Promise<WatchAlarmStatus> {
    const own = await this.openAlertOf(permit);
    const general = await this.openGeneralAlert(permit);
    return {
      active: !!own,
      triggeredAt: own?.triggeredAt.toISOString() ?? null,
      brigadeNotified: !!own && own.brigadeNotified !== false,
      generalSince: general?.triggeredAt.toISOString() ?? null,
    };
  }

  private async notifyBrigade(
    alertId: string,
    permit: WorkPermit | null,
    token: string,
    scope: TenantScope,
    headline: string,
  ) {
    let sent = false;
    try {
      const contacts = await this.emergencyContactsService.findAll(scope);
      const statusUrl = this.notificationsService.buildStatusLink(token);
      const message = this.composeMessage(headline, permit, statusUrl);
      const deliveries = await this.notificationsService.notifyContacts(contacts, message);
      sent = deliveries.some((d) => d.sms === 'sent' || d.whatsapp === 'sent');
      return { statusUrl, contacts: contacts.length, deliveries };
    } finally {
      await this.evacuationAlertRepository.setBrigadeNotified(alertId, sent);
    }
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
  private composeMessage(headline: string, permit: WorkPermit | null, statusUrl: string): string {
    const where = permit ? `${permit.location} - ${permit.unit}` : 'frentes de trabalho ativas';
    return `${headline} - ${where}. Acompanhe a situacao em tempo real: ${statusUrl}`;
  }
}
