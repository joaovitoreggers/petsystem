/**
 * Espelho de apps/backend/src/app/auth/permissions.ts. Serve só para a tela não
 * oferecer o que a API recusaria; quem decide é o back-end. Ver docs/RBAC.md.
 */
const MANAGEMENT = ['admin', 'gestor'];
const FIELD = ['admin', 'gestor', 'tecnico'];

const PERMISSIONS = {
  'pet.emitir': FIELD,
  'pet.assinar': FIELD,
  'pet.encerrar': FIELD,
  'pet.medir': FIELD,
  'evacuacao.encerrar': FIELD,
  'funcionario.dados': FIELD,
  'cadastro.alterar': MANAGEMENT,
  'ia.analisar': MANAGEMENT,
} as const satisfies Record<string, readonly string[]>;

export type Permission = keyof typeof PERMISSIONS;

export function roleCan(role: string | undefined, permission: Permission): boolean {
  return role === 'platform-admin' || (!!role && (PERMISSIONS[permission] as readonly string[]).includes(role));
}
