import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { TenantScope } from '../auth/tenant-scope';
import { EmployeesService } from '../employees/employees.service';
import { AccessResult } from './entities/access-event.entity';
import { ACCESS_EVENT_REPOSITORY, type IAccessEventRepository } from './repositories/access-event-repository.interface';
import { AccessAttemptStoreService } from './access-attempt-store.service';
import { AccessAttempt } from './access-attempt';
import { AttemptOwner, RecordedRead } from './access-attempt.types';

// O conteúdo do QR é o Employee.id (uuid) — checar o formato aqui evita bater
// no Postgres com um literal inválido para a coluna uuid (o driver rejeitaria
// com um erro de sintaxe em vez de simplesmente não encontrar ninguém).
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sessão que está operando a leitura: identidade e recorte de tenant. */
export type AttemptRequester = AttemptOwner & TenantScope;

@Injectable()
export class QrValidationService {
  constructor(
    private readonly employeesService: EmployeesService,
    @Inject(ACCESS_EVENT_REPOSITORY)
    private readonly accessEventRepository: IAccessEventRepository,
    private readonly attemptStore: AccessAttemptStoreService,
  ) {}

  startAttempt(requester: AttemptRequester): AccessAttempt {
    return this.attemptStore.create(requester);
  }

  getAttempt(attemptId: string, requester: AttemptRequester): AccessAttempt {
    return this.attemptStore.get(attemptId, requester);
  }

  startDetection(attemptId: string, personCount: number, requester: AttemptRequester): AccessAttempt {
    const attempt = this.attemptStore.get(attemptId, requester);
    attempt.startDetection(personCount);
    return attempt;
  }

  /**
   * Valida uma leitura de QR (o funcionário precisa de `canAccessRiskAreas`)
   * + checagem de duplicidade, persiste o AccessEvent correspondente, e
   * avança a máquina de estados da tentativa quando a leitura é aceita como
   * uma nova pessoa distinta.
   */
  async recordRead(
    attemptId: string,
    qrCode: string,
    requester: AttemptRequester,
  ): Promise<{ attempt: AccessAttempt; read: RecordedRead }> {
    const attempt = this.attemptStore.get(attemptId, requester);

    if (attempt.hasRead(qrCode)) {
      await this.accessEventRepository.record({
        employeeId: null,
        result: AccessResult.DUPLICATE,
        qrCodeRead: qrCode,
        companyGroupId: attempt.owner.companyGroupId,
      });
      throw new ConflictException(
        'This QR code has already been used in this access attempt',
      );
    }

    // Busca sem scope de propósito — um crachá de outro tenant precisa
    // resultar em INVALID_QR, igual a um crachá que não existe, não num
    // erro diferente que denunciaria que aquele QR pertence a alguém, só
    // que "de outro lugar". `assertSameTenant` é quem decide isso, sem
    // lançar exceção.
    const found = UUID_SHAPE.test(qrCode) ? await this.employeesService.findById(qrCode) : null;
    const employee = found && isSameTenant(found, requester) ? found : null;
    const result = this.evaluateAuthorization(employee);

    await this.accessEventRepository.record({
      employeeId: employee?.id ?? null,
      result,
      qrCodeRead: qrCode,
      // O evento é da empresa de quem leu; numa leitura do platform-admin,
      // que não tem empresa, é da empresa do crachá reconhecido.
      companyGroupId: attempt.owner.companyGroupId ?? employee?.companyGroupId ?? null,
    });

    const read: RecordedRead = {
      qrCode,
      employeeId: employee?.id ?? null,
      result,
    };

    // Avança a máquina de estados; lança ConflictException se a tentativa
    // não estiver em AWAITING_READS (ex.: já COMPLETE ou EXPIRED).
    attempt.recordRead(read);

    return { attempt, read };
  }

  private evaluateAuthorization(
    employee: { canAccessRiskAreas: boolean } | null,
  ): AccessResult {
    if (!employee) {
      return AccessResult.INVALID_QR;
    }
    return employee.canAccessRiskAreas ? AccessResult.AUTHORIZED : AccessResult.DENIED;
  }
}

// platform-admin não restringe; caso contrário, o
// crachá só é reconhecido se pertencer ao mesmo grupo (e, se a sessão for
// restrita a uma filial, à mesma filial) de quem está validando.
function isSameTenant(
  employee: { companyGroupId: string | null; branchId: string | null },
  scope: TenantScope,
): boolean {
  if (scope.role === 'platform-admin') {
    return true;
  }
  if (employee.companyGroupId !== scope.companyGroupId) {
    return false;
  }
  if (scope.branchId && employee.branchId !== scope.branchId) {
    return false;
  }
  return true;
}
