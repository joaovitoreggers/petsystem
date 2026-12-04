import { randomInt } from 'crypto';
import { BadRequestException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { assertOwnedByScope, TenantScope } from '../auth/tenant-scope';
import { EPHEMERAL_STORE, type EphemeralStore } from '../ephemeral-store/ephemeral-store';
import { devCodeAllowed, reserveCodeSend } from '../notifications/code-delivery';
import { DeliveryStatus, NotificationChannel, NotificationsService } from '../notifications/notifications.service';
import { TeamMember } from './entities/team-member.entity';
import { TeamMembersService } from './team-members.service';

const CODE_TTL_MS = 5 * 60 * 1000;
const CODE_MAX_ATTEMPTS = 5;
const MIN_REASON_LENGTH = 10;
// Quem pode, por exceção, definir um PIN sem o código do titular.
const EXCEPTION_ROLES = ['admin', 'gestor', 'platform-admin'];
const NOT_FOUND_MESSAGE = 'Funcionário não encontrado';

interface PendingPinCode {
  code: string;
  requestedByUserId: string;
  phone: string;
}

export interface PinActor {
  userId: string;
  scope: TenantScope;
}

/**
 * Definição do PIN de assinatura. O PIN assina em nome do funcionário, então
 * a regra é a presença dele: um código vai ao telefone cadastrado e precisa
 * ser informado junto com o PIN novo. Sem o código, só admin ou gestor, com
 * motivo registrado. Em qualquer caso o titular é avisado.
 */
@Injectable()
export class TeamMemberPinService {
  private readonly logger = new Logger(TeamMemberPinService.name);

  constructor(
    private readonly teamMembersService: TeamMembersService,
    private readonly notificationsService: NotificationsService,
    @Inject(EPHEMERAL_STORE)
    private readonly store: EphemeralStore,
  ) {}

  async sendCode(
    registration: string,
    channel: NotificationChannel,
    actor: PinActor,
  ): Promise<{ delivery: DeliveryStatus; devCode?: string }> {
    const member = await this.findMember(registration, actor.scope);
    if (!member.phone) {
      throw new BadRequestException(
        'Este funcionário não tem telefone cadastrado — um admin ou gestor precisa cadastrar o telefone ou definir o PIN com justificativa',
      );
    }
    await reserveCodeSend(this.store, member.phone);

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const key = codeKey(member.id);
    await this.store.set(key, { code, requestedByUserId: actor.userId, phone: member.phone } satisfies PendingPinCode, CODE_TTL_MS);
    await this.store.delete(`${key}:attempts`);

    const delivery = await this.notificationsService.sendPinCode(member.phone, code, channel);
    if (delivery === 'sent') {
      return { delivery };
    }
    if (delivery === 'not_configured' && devCodeAllowed()) {
      return { delivery, devCode: code };
    }
    await this.store.delete(key);
    throw new BadRequestException(
      'Não foi possível enviar o código — um admin ou gestor pode definir o PIN com justificativa',
    );
  }

  async setPin(
    registration: string,
    input: { pin: string; code?: string; reason?: string },
    actor: PinActor,
  ): Promise<void> {
    const member = await this.findMember(registration, actor.scope);
    const reason = input.reason?.trim();

    if (input.code) {
      await this.consumeCode(member, input.code, actor.userId);
    } else {
      if (!EXCEPTION_ROLES.includes(actor.scope.role)) {
        throw new ForbiddenException(
          'Informe o código enviado ao telefone do funcionário. Sem ele, só um admin ou gestor pode definir o PIN',
        );
      }
      if (!reason || reason.length < MIN_REASON_LENGTH) {
        throw new BadRequestException(
          `Para definir o PIN sem o código do funcionário, descreva o motivo (mínimo de ${MIN_REASON_LENGTH} caracteres)`,
        );
      }
    }

    const method = input.code ? 'codigo' : 'excecao';
    await this.teamMembersService.setPin(
      registration,
      input.pin,
      { userId: actor.userId, method, reason: input.code ? undefined : reason },
      actor.scope,
    );
    this.logger.log(`PIN definido: funcionário ${member.id}, por ${actor.userId} (${method})`);
    if (member.phone) {
      // O aviso não desfaz a troca se o envio falhar (o serviço não lança).
      await this.notificationsService.sendPinChangedNotice(member.phone);
    }
  }

  // Código errado é 400, não 401: a sessão de quem está logado continua válida.
  // Código preso ao funcionário, a quem pediu e ao telefone de então; uso
  // único e com limite de tentativas contado antes da comparação.
  private async consumeCode(member: TeamMember, code: string, userId: string): Promise<void> {
    const key = codeKey(member.id);
    const expired = () => new BadRequestException('Código expirado — peça um novo código');

    const pending = await this.store.get<PendingPinCode>(key);
    if (!pending || pending.requestedByUserId !== userId || pending.phone !== member.phone) {
      throw expired();
    }
    if ((await this.store.increment(`${key}:attempts`, CODE_TTL_MS)) > CODE_MAX_ATTEMPTS) {
      await this.store.delete(key);
      throw new BadRequestException('Muitas tentativas incorretas — peça um novo código');
    }
    if (pending.code !== code) {
      throw new BadRequestException('Código incorreto');
    }
    if (!(await this.store.take<PendingPinCode>(key))) {
      throw expired();
    }
  }

  private async findMember(registration: string, scope: TenantScope): Promise<TeamMember> {
    const member = await this.teamMembersService.findByRegistration(registration, scope);
    if (!member) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    assertOwnedByScope(member, scope, NOT_FOUND_MESSAGE);
    return member;
  }
}

function codeKey(memberId: string): string {
  return `pin:code:${memberId}`;
}
