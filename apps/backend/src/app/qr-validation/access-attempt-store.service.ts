import { Injectable, NotFoundException } from '@nestjs/common';
import { ExpiredState } from './state/attempt.state';
import { AccessAttempt } from './access-attempt';
import { AttemptOwner } from './access-attempt.types';

const DEFAULT_TTL_MS = 2 * 60 * 1000;
const RETENTION_AFTER_EXPIRY_MS = 10 * 60 * 1000;

/**
 * Store em memória para instâncias de AccessAttempt em andamento. Um
 * deployment real moveria isso para o Redis; para esta prova de conceito,
 * um Map em processo único é suficiente, já que o AccessEvent (o log de
 * auditoria durável) é o que de fato persiste no banco.
 */
@Injectable()
export class AccessAttemptStoreService {
  private readonly attempts = new Map<string, AccessAttempt>();

  create(owner: AttemptOwner, ttlMs: number = DEFAULT_TTL_MS): AccessAttempt {
    this.discardOld();
    const attempt = new AccessAttempt(ttlMs, { userId: owner.userId, companyGroupId: owner.companyGroupId });
    this.attempts.set(attempt.id, attempt);
    return attempt;
  }

  // As tentativas guardam crachás lidos: não ficam na memória para sempre.
  private discardOld(now = Date.now()): void {
    for (const [id, attempt] of this.attempts) {
      if (now - attempt.expiresAt.getTime() > RETENTION_AFTER_EXPIRY_MS) {
        this.attempts.delete(id);
      }
    }
  }

  // Tentativa de outra pessoa ou empresa responde como inexistente.
  get(id: string, requester: AttemptOwner): AccessAttempt {
    const attempt = this.attempts.get(id);
    if (!attempt || !attempt.isOwnedBy(requester)) {
      throw new NotFoundException('Access attempt not found');
    }
    attempt.expireIfNeeded(new ExpiredState());
    return attempt;
  }
}
