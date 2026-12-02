import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

const payload = { sub: 'u1', email: 'a@a.com', role: 'admin', companyGroupId: 'g1', branchId: null };

function build(findById: jest.Mock) {
  return new JwtStrategy({ get: () => 'secret' } as never, { findById } as never);
}

describe('JwtStrategy', () => {
  it('uses the current role/group from the database, not the token', async () => {
    const strategy = build(
      jest.fn().mockResolvedValue({ id: 'u1', email: 'a@a.com', role: 'operador', companyGroupId: 'g2', branchId: 'b1' }),
    );
    await expect(strategy.validate(payload)).resolves.toEqual({
      id: 'u1',
      email: 'a@a.com',
      role: 'operador',
      companyGroupId: 'g2',
      branchId: 'b1',
    });
  });

  it('rejects a token whose user was deleted', async () => {
    const strategy = build(jest.fn().mockResolvedValue(null));
    await expect(strategy.validate(payload)).rejects.toThrow(UnauthorizedException);
  });

  it('caches the lookup for a short time', async () => {
    const findById = jest.fn().mockResolvedValue({ id: 'u1', email: 'a@a.com', role: 'admin', companyGroupId: 'g1', branchId: null });
    const strategy = build(findById);
    await strategy.validate(payload);
    await strategy.validate(payload);
    expect(findById).toHaveBeenCalledTimes(1);
  });
});
