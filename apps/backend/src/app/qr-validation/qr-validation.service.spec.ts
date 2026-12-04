import { ConflictException, NotFoundException } from '@nestjs/common';
import { EmployeesService } from '../employees/employees.service';
import { Employee } from '../employees/entities/employee.entity';
import { AccessResult } from './entities/access-event.entity';
import { IAccessEventRepository } from './repositories/access-event-repository.interface';
import { AttemptRequester, QrValidationService } from './qr-validation.service';
import { AccessAttemptStoreService } from './access-attempt-store.service';

// O QR do crachá é o próprio Employee.id (uuid) — os fixtures abaixo usam
// strings com o formato de um uuid para exercitar isso realisticamente.
const AUTHORIZED_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const AUTHORIZED_ID_2 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const DENIED_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const UNKNOWN_ID = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

const GROUP_ID = 'gggggggg-gggg-gggg-gggg-gggggggggggg';

const PORTEIRO: AttemptRequester = { userId: 'u-porteiro', role: 'porteiro', companyGroupId: GROUP_ID, branchId: null };
const PLATFORM: AttemptRequester = { userId: 'u-root', role: 'platform-admin', companyGroupId: null, branchId: null };

function employee(overrides: Partial<Employee>): Employee {
  return {
    id: AUTHORIZED_ID,
    name: 'Test',
    role: 'tecnico',
    canAccessRiskAreas: true,
    canPerformCorrectiveService: false,
    companyGroupId: GROUP_ID,
    branchId: null,
    createdAt: new Date(),
    ...overrides,
  };
}

describe('QrValidationService', () => {
  let service: QrValidationService;
  let employeesService: jest.Mocked<Pick<EmployeesService, 'findById'>>;
  let accessEventRepository: jest.Mocked<IAccessEventRepository>;

  beforeEach(() => {
    employeesService = { findById: jest.fn() };
    accessEventRepository = { record: jest.fn().mockResolvedValue(undefined) };

    service = new QrValidationService(
      employeesService as unknown as EmployeesService,
      accessEventRepository,
      new AccessAttemptStoreService(),
    );
  });

  it('authorizes an employee with canAccessRiskAreas', async () => {
    employeesService.findById.mockResolvedValue(
      employee({ id: AUTHORIZED_ID, canAccessRiskAreas: true }),
    );
    const attempt = service.startAttempt(PORTEIRO);
    attempt.startDetection(1);

    const { read } = await service.recordRead(attempt.id, AUTHORIZED_ID, PORTEIRO);

    expect(read.result).toBe(AccessResult.AUTHORIZED);
    expect(attempt.finalResult).toBe(AccessResult.AUTHORIZED);
    expect(accessEventRepository.record).toHaveBeenCalledWith({
      employeeId: AUTHORIZED_ID,
      result: AccessResult.AUTHORIZED,
      qrCodeRead: AUTHORIZED_ID,
      companyGroupId: GROUP_ID,
    });
  });

  it('denies an employee without canAccessRiskAreas', async () => {
    employeesService.findById.mockResolvedValue(
      employee({ id: DENIED_ID, canAccessRiskAreas: false }),
    );
    const attempt = service.startAttempt(PORTEIRO);
    attempt.startDetection(1);

    const { read } = await service.recordRead(attempt.id, DENIED_ID, PORTEIRO);

    expect(read.result).toBe(AccessResult.DENIED);
    expect(attempt.finalResult).toBe(AccessResult.DENIED);
  });

  it('marks the read as an invalid QR when the code matches no employee', async () => {
    employeesService.findById.mockResolvedValue(null);
    const attempt = service.startAttempt(PORTEIRO);
    attempt.startDetection(1);

    const { read } = await service.recordRead(attempt.id, UNKNOWN_ID, PORTEIRO);

    expect(read.result).toBe(AccessResult.INVALID_QR);
    expect(read.employeeId).toBeNull();
  });

  it('marks the read as invalid without querying the database when the scanned text is not uuid-shaped', async () => {
    const attempt = service.startAttempt(PORTEIRO);
    attempt.startDetection(1);

    const { read } = await service.recordRead(attempt.id, 'not-a-uuid', PORTEIRO);

    expect(read.result).toBe(AccessResult.INVALID_QR);
    expect(employeesService.findById).not.toHaveBeenCalled();
  });

  it('rejects a second read of the same QR in the same attempt as a duplicate', async () => {
    employeesService.findById.mockResolvedValue(
      employee({ id: AUTHORIZED_ID, canAccessRiskAreas: true }),
    );
    const attempt = service.startAttempt(PORTEIRO);
    attempt.startDetection(2);

    await service.recordRead(attempt.id, AUTHORIZED_ID, PORTEIRO);

    await expect(
      service.recordRead(attempt.id, AUTHORIZED_ID, PORTEIRO),
    ).rejects.toThrow(ConflictException);

    expect(accessEventRepository.record).toHaveBeenCalledWith({
      employeeId: null,
      result: AccessResult.DUPLICATE,
      qrCodeRead: AUTHORIZED_ID,
      companyGroupId: GROUP_ID,
    });
    // the duplicate read must not count as a distinct read
    expect(attempt.reads).toHaveLength(1);
  });

  it('requires one distinct read per detected person before completing the attempt', async () => {
    employeesService.findById
      .mockResolvedValueOnce(employee({ id: AUTHORIZED_ID, canAccessRiskAreas: true }))
      .mockResolvedValueOnce(employee({ id: AUTHORIZED_ID_2, canAccessRiskAreas: true }));

    const attempt = service.startAttempt(PORTEIRO);
    attempt.startDetection(2);

    await service.recordRead(attempt.id, AUTHORIZED_ID, PORTEIRO);
    expect(attempt.status).toBe('AWAITING_READS');
    expect(attempt.finalResult).toBeNull();

    await service.recordRead(attempt.id, AUTHORIZED_ID_2, PORTEIRO);
    expect(attempt.status).toBe('COMPLETE');
    expect(attempt.finalResult).toBe(AccessResult.AUTHORIZED);
  });

  it('completes the attempt as DENIED if any of the distinct reads is denied', async () => {
    employeesService.findById
      .mockResolvedValueOnce(employee({ id: AUTHORIZED_ID, canAccessRiskAreas: true }))
      .mockResolvedValueOnce(employee({ id: DENIED_ID, canAccessRiskAreas: false }));

    const attempt = service.startAttempt(PORTEIRO);
    attempt.startDetection(2);

    await service.recordRead(attempt.id, AUTHORIZED_ID, PORTEIRO);
    await service.recordRead(attempt.id, DENIED_ID, PORTEIRO);

    expect(attempt.finalResult).toBe(AccessResult.DENIED);
  });

  describe('tenant isolation', () => {
    it('treats a badge from a different tenant as an invalid QR, never as authorized/denied', async () => {
      employeesService.findById.mockResolvedValue(
        employee({ id: AUTHORIZED_ID, canAccessRiskAreas: true, companyGroupId: 'other-group' }),
      );
      const attempt = service.startAttempt(PORTEIRO);
      attempt.startDetection(1);

      const { read } = await service.recordRead(attempt.id, AUTHORIZED_ID, PORTEIRO);

      // Não vaza que o crachá existe em outro tenant — mesmo resultado de
      // um crachá que não existe em lugar nenhum.
      expect(read.result).toBe(AccessResult.INVALID_QR);
      expect(read.employeeId).toBeNull();
    });

    it('accepts a badge from the same tenant normally', async () => {
      employeesService.findById.mockResolvedValue(
        employee({ id: AUTHORIZED_ID, canAccessRiskAreas: true, companyGroupId: GROUP_ID }),
      );
      const attempt = service.startAttempt(PORTEIRO);
      attempt.startDetection(1);

      const { read } = await service.recordRead(attempt.id, AUTHORIZED_ID, PORTEIRO);

      expect(read.result).toBe(AccessResult.AUTHORIZED);
    });

    it('rejects a badge from a sibling branch when the reader session is branch-restricted', async () => {
      employeesService.findById.mockResolvedValue(
        employee({ id: AUTHORIZED_ID, canAccessRiskAreas: true, companyGroupId: GROUP_ID, branchId: 'b2' }),
      );
      const requester = { ...PORTEIRO, branchId: 'b1' };
      const attempt = service.startAttempt(requester);
      attempt.startDetection(1);

      const { read } = await service.recordRead(attempt.id, AUTHORIZED_ID, requester);

      expect(read.result).toBe(AccessResult.INVALID_QR);
    });

    it('lets a platform-admin session validate a badge from any tenant', async () => {
      employeesService.findById.mockResolvedValue(
        employee({ id: AUTHORIZED_ID, canAccessRiskAreas: true, companyGroupId: 'other-group' }),
      );
      const attempt = service.startAttempt(PLATFORM);
      attempt.startDetection(1);

      const { read } = await service.recordRead(attempt.id, AUTHORIZED_ID, PLATFORM);

      expect(read.result).toBe(AccessResult.AUTHORIZED);
      // Sem empresa própria, o evento fica com a empresa do crachá.
      expect(accessEventRepository.record).toHaveBeenCalledWith(
        expect.objectContaining({ companyGroupId: 'other-group' }),
      );
    });
  });

  describe('dono da tentativa', () => {
    const others: [string, AttemptRequester][] = [
      ['outra pessoa da mesma empresa', { ...PORTEIRO, userId: 'u-outro' }],
      ['alguém de outra empresa', { ...PORTEIRO, userId: 'u-outro', companyGroupId: 'other-group' }],
      ['o mesmo usuário já em outra empresa', { ...PORTEIRO, companyGroupId: 'other-group' }],
      ['o platform-admin', PLATFORM],
    ];

    it.each(others)('responde como inexistente para %s', async (_who, intruder) => {
      const attempt = service.startAttempt(PORTEIRO);

      expect(() => service.getAttempt(attempt.id, intruder)).toThrow(NotFoundException);
      expect(() => service.startDetection(attempt.id, 1, intruder)).toThrow(NotFoundException);
      await expect(service.recordRead(attempt.id, AUTHORIZED_ID, intruder)).rejects.toThrow(NotFoundException);
      expect(accessEventRepository.record).not.toHaveBeenCalled();
      expect(attempt.status).toBe('AWAITING_DETECTION');
    });

    it('devolve a tentativa a quem a abriu', () => {
      const attempt = service.startAttempt(PORTEIRO);

      expect(service.getAttempt(attempt.id, PORTEIRO)).toBe(attempt);
    });
  });
});
