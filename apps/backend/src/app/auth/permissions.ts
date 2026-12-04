import { applyDecorators, UseGuards } from '@nestjs/common';
import { Roles } from './decorators/roles.decorator';
import { RolesGuard } from './guards/roles.guard';

// Perfis. `platform-admin` passa em qualquer permissão (ver RolesGuard); o
// recorte por grupo e filial continua valendo por cima disto (TenantScope).
const ADMIN = ['admin'];
const MANAGEMENT = ['admin', 'gestor'];
const FIELD = ['admin', 'gestor', 'tecnico'];
const EVERYONE = ['admin', 'gestor', 'tecnico', 'porteiro', 'operador'];

/**
 * Matriz de acesso do sistema — o único lugar que diz quem faz o quê. O
 * front-end tem um espelho em pet/permissions.ts, só para não oferecer o que a
 * API recusaria. Ver docs/RBAC.md.
 */
export const PERMISSIONS = {
  'pet.emitir': FIELD,
  'pet.assinar': FIELD,
  'pet.encerrar': FIELD,
  'pet.medir': FIELD,
  'evacuacao.disparar': EVERYONE,
  'evacuacao.encerrar': FIELD,
  'funcionario.cadastrar': MANAGEMENT,
  'funcionario.alterar': MANAGEMENT,
  'funcionario.pin': FIELD,
  'funcionario.dados': FIELD,
  'risco.listar': FIELD,
  'risco.alterar': MANAGEMENT,
  'cadastro.alterar': MANAGEMENT,
  'usuario.gerir': MANAGEMENT,
  'ia.analisar': MANAGEMENT,
  'filial.alterar': ADMIN,
} as const satisfies Record<string, readonly string[]>;

export type Permission = keyof typeof PERMISSIONS;

export function roleCan(role: string, permission: Permission): boolean {
  return role === 'platform-admin' || (PERMISSIONS[permission] as readonly string[]).includes(role);
}

/**
 * Exige a permissão na rota ou no controller. Precisa do JwtAuthGuard rodando
 * antes: no mesmo método, declare `@Can` acima de `@UseGuards(JwtAuthGuard)`.
 */
export function Can(permission: Permission) {
  return applyDecorators(UseGuards(RolesGuard), Roles(...PERMISSIONS[permission]));
}
