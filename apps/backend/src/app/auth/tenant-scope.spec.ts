import { filterOwnedByScope, tenantWhere } from './tenant-scope';

const GROUP = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const BRANCH = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

describe('tenantWhere', () => {
  it('não filtra para platform-admin nem sem escopo', () => {
    expect(tenantWhere(undefined)).toBeUndefined();
    expect(tenantWhere({ role: 'platform-admin', companyGroupId: null, branchId: null })).toBeUndefined();
  });

  it('filtra só pelo grupo quando não há filial', () => {
    expect(tenantWhere({ role: 'gestor', companyGroupId: GROUP, branchId: null })).toEqual({
      companyGroupId: GROUP,
    });
  });

  it('filtra por grupo e filial quando há filial', () => {
    expect(tenantWhere({ role: 'tecnico', companyGroupId: GROUP, branchId: BRANCH })).toEqual({
      companyGroupId: GROUP,
      branchId: BRANCH,
    });
  });

  it('não casa com nada quando quem não é platform-admin não tem grupo', () => {
    const where = tenantWhere({ role: 'admin', companyGroupId: null, branchId: null });
    expect(where?.companyGroupId).toBeDefined();
    expect(where?.companyGroupId).not.toBe(GROUP);
  });
});

describe('filterOwnedByScope', () => {
  const records = [
    { companyGroupId: GROUP, branchId: BRANCH },
    { companyGroupId: 'outro', branchId: null },
  ];

  it('não devolve nada a quem não é platform-admin e não tem grupo', () => {
    expect(filterOwnedByScope(records, { role: 'admin', companyGroupId: null, branchId: null })).toEqual([]);
  });

  it('platform-admin enxerga tudo', () => {
    expect(
      filterOwnedByScope(records, { role: 'platform-admin', companyGroupId: null, branchId: null }),
    ).toHaveLength(2);
  });
});
