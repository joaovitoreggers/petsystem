import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { TenantScope } from '../auth/tenant-scope';
import { InMemoryEphemeralStore } from '../ephemeral-store/in-memory-ephemeral-store';
import { NotificationsService } from '../notifications/notifications.service';
import { TeamMember } from './entities/team-member.entity';
import { TeamMemberPinService } from './team-member-pin.service';
import { TeamMembersService } from './team-members.service';

const GROUP_ID = 'g1';
const actor = (role: string, userId = 'user-1') => ({
  userId,
  scope: { role, companyGroupId: GROUP_ID, branchId: null } as TenantScope,
});

describe('TeamMemberPinService', () => {
  let member: TeamMember;
  let teamMembers: jest.Mocked<TeamMembersService>;
  let notifications: jest.Mocked<NotificationsService>;
  let store: InMemoryEphemeralStore;
  let service: TeamMemberPinService;

  beforeEach(() => {
    member = { id: 'm1', registration: '04812', companyGroupId: GROUP_ID, branchId: null, phone: '+5545999990000' } as TeamMember;
    teamMembers = {
      findByRegistration: jest.fn(async () => member),
      setPin: jest.fn(),
    } as unknown as jest.Mocked<TeamMembersService>;
    notifications = {
      sendPinCode: jest.fn().mockResolvedValue('not_configured'),
      sendPinChangedNotice: jest.fn().mockResolvedValue('not_configured'),
    } as unknown as jest.Mocked<NotificationsService>;
    store = new InMemoryEphemeralStore();
    service = new TeamMemberPinService(teamMembers, notifications, store);
  });

  const requestCode = async (who = actor('tecnico')) =>
    (await service.sendCode('04812', 'sms', who)).devCode as string;
  const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

  it('lets a technician set the PIN only with the code sent to the member, once', async () => {
    const code = await requestCode();

    await service.setPin('04812', { pin: '1234', code }, actor('tecnico'));

    expect(teamMembers.setPin).toHaveBeenCalledWith(
      '04812', '1234', { userId: 'user-1', method: 'codigo', reason: undefined }, expect.anything(),
    );
    expect(notifications.sendPinChangedNotice).toHaveBeenCalledWith(member.phone);
    await expect(service.setPin('04812', { pin: '9999', code }, actor('tecnico'))).rejects.toThrow(BadRequestException);
  });

  it('refuses a technician without the code, even with a reason', async () => {
    await expect(
      service.setPin('04812', { pin: '1234', reason: 'celular descarregado' }, actor('tecnico')),
    ).rejects.toThrow(ForbiddenException);
    expect(teamMembers.setPin).not.toHaveBeenCalled();
  });

  it('allows a gestor exception only with a recorded reason', async () => {
    await expect(service.setPin('04812', { pin: '1234' }, actor('gestor'))).rejects.toThrow(BadRequestException);
    await expect(service.setPin('04812', { pin: '1234', reason: '   curto   ' }, actor('gestor'))).rejects.toThrow(BadRequestException);

    await service.setPin('04812', { pin: '1234', reason: 'Funcionário sem celular' }, actor('gestor'));

    expect(teamMembers.setPin).toHaveBeenCalledWith(
      '04812', '1234', { userId: 'user-1', method: 'excecao', reason: 'Funcionário sem celular' }, expect.anything(),
    );
  });

  it('binds the code to who asked and to the phone it was sent to', async () => {
    const code = await requestCode();
    await expect(service.setPin('04812', { pin: '1234', code }, actor('tecnico', 'user-2'))).rejects.toThrow(BadRequestException);

    member = { ...member, phone: '+5545999991111' };
    await expect(service.setPin('04812', { pin: '1234', code }, actor('tecnico'))).rejects.toThrow(BadRequestException);
    expect(teamMembers.setPin).not.toHaveBeenCalled();
  });

  it('discards the code after too many wrong guesses', async () => {
    const code = await requestCode();
    for (let i = 0; i < 6; i++) {
      await expect(service.setPin('04812', { pin: '1234', code: wrong(code) }, actor('tecnico'))).rejects.toThrow(BadRequestException);
    }
    await expect(service.setPin('04812', { pin: '1234', code }, actor('tecnico'))).rejects.toThrow(BadRequestException);
    expect(teamMembers.setPin).not.toHaveBeenCalled();
  });

  it('does not return the code in production without Twilio', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(service.sendCode('04812', 'sms', actor('tecnico'))).rejects.toThrow(BadRequestException);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  it('needs a phone to send the code and hides members of other tenants', async () => {
    member = { ...member, phone: null };
    await expect(service.sendCode('04812', 'sms', actor('tecnico'))).rejects.toThrow(BadRequestException);

    member = { ...member, companyGroupId: 'other' };
    await expect(service.setPin('04812', { pin: '1234', reason: 'motivo suficiente' }, actor('gestor'))).rejects.toThrow(NotFoundException);
  });
});
