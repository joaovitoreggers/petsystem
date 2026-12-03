import { Injectable } from '@nestjs/common';

export interface CachedSessionUser {
  id: string;
  email: string;
  role: string;
  companyGroupId?: string | null;
  branchId?: string | null;
  passwordChangedAt?: number | null;
}

const TTL_MS = 30_000;
const MAX_ENTRIES = 5_000;

/**
 * Cache curto (por processo) do usuário autenticado, usado pela JwtStrategy.
 * UsersService o invalida em update/delete, então nessa instância a mudança
 * de papel/grupo ou a exclusão vale na hora; só outras instâncias esperam o TTL.
 */
@Injectable()
export class UserSessionCache {
  private readonly entries = new Map<string, { expiresAt: number; user: CachedSessionUser }>();

  get(id: string): CachedSessionUser | undefined {
    const hit = this.entries.get(id);
    return hit && hit.expiresAt > Date.now() ? hit.user : undefined;
  }

  set(id: string, user: CachedSessionUser): void {
    if (this.entries.size >= MAX_ENTRIES) {
      this.entries.clear();
    }
    this.entries.set(id, { expiresAt: Date.now() + TTL_MS, user });
  }

  invalidate(id: string): void {
    this.entries.delete(id);
  }
}
