import { WorkPermitSignature } from './entities/work-permit-signature.entity';

export type PublicSignature = Omit<WorkPermitSignature, 'ip' | 'userAgent' | 'webauthnCredentialId'>;

/**
 * IP, navegador e identificador da credencial ficam no banco como prova da
 * assinatura, mas nenhuma tela precisa deles: não saem na API.
 */
export function toPublicSignature(signature: WorkPermitSignature): PublicSignature {
  const { ip: _ip, userAgent: _userAgent, webauthnCredentialId: _credential, ...rest } = signature;
  return rest;
}
