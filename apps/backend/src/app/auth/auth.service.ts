import { createHash, randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { BranchesService } from '../tenancy/branches.service';
import { CompanyGroupsService } from '../tenancy/company-groups.service';
import { UsersService } from '../users/users.service';
import { EPHEMERAL_STORE, type EphemeralStore } from '../ephemeral-store/ephemeral-store';
import { type IWebAuthnCredentialRepository, WEBAUTHN_CREDENTIAL_REPOSITORY } from './repositories/webauthn-credential-repository.interface';
import { AuthenticatedUser, JwtPayload } from './jwt-payload.interface';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
// Hash bcrypt válido de um valor aleatório que ninguém conhece.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomUUID(), 10);

export interface LoginResult {
  accessToken: string;
  // Nomes só existem aqui, na resposta de login — nunca no JWT nem em
  // AuthenticatedUser (o formato usado em toda requisição autenticada,
  // reconstruído do payload do token). Embutir no token faria o nome
  // exibido ficar desatualizado se o grupo/filial fosse renomeado depois
  // sem precisar logar de novo, e resolver de novo a cada requisição
  // custaria uma consulta a mais em toda rota protegida — só vale a pena
  // pagar esse custo uma vez, no login. `name` segue o mesmo raciocínio —
  // é o nome exibido como emitente na assinatura eletrônica de PET.
  user: AuthenticatedUser & { name: string; companyGroupName: string | null; branchName: string | null };
}

interface PendingChallenge {
  challenge: string;
}

@Injectable()
export class AuthService {
  // Desafios de WebAuthn: ficam no EphemeralStore (Redis em produção), com
  // prazo de 5 min e uso único (`take`). Cadastro é guardado por usuário (a
  // rota já exige sessão real); login por um id aleatório devolvido ao
  // cliente, já que nesse momento ainda não se sabe quem é o usuário — é
  // exatamente esse o ponto de uma credencial "discoverable". A cerimônia de
  // "assinar com biometria" usa prefixo próprio: o challenge ali é o hash do
  // conteúdo assinado e nunca deve poder ser confundido com um login.
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly companyGroupsService: CompanyGroupsService,
    private readonly branchesService: BranchesService,
    @Inject(WEBAUTHN_CREDENTIAL_REPOSITORY)
    private readonly webAuthnCredentialRepository: IWebAuthnCredentialRepository,
    @Inject(EPHEMERAL_STORE)
    private readonly store: EphemeralStore,
  ) {}

  async validateCredentials(
    email: string,
    password: string,
  ): Promise<AuthenticatedUser | null> {
    // O guard do Passport roda antes do ValidationPipe: o corpo ainda é cru.
    if (typeof email !== 'string' || typeof password !== 'string') {
      return null;
    }
    // Limite por conta, além do limite por IP: tentativas espalhadas por
    // vários endereços contra o mesmo e-mail também param.
    const failKey = `login:fail:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;
    if ((await this.store.getCount(failKey)) >= LOGIN_MAX_FAILURES) {
      throw new HttpException(
        'Muitas tentativas de login — tente de novo em alguns minutos',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const user = await this.usersService.findByEmail(email);
    // Compara sempre, exista ou não a conta: o tempo de resposta não revela
    // quais e-mails estão cadastrados.
    const passwordValid = await this.usersService.validatePassword(
      password,
      user?.password ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !passwordValid) {
      await this.store.increment(failKey, LOGIN_LOCKOUT_MS);
      return null;
    }
    await this.store.delete(failKey);
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      companyGroupId: user.companyGroupId,
      branchId: user.branchId,
    };
  }

  async login(user: AuthenticatedUser): Promise<LoginResult> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      companyGroupId: user.companyGroupId,
      branchId: user.branchId,
    };

    const [fullUser, companyGroup, branch] = await Promise.all([
      this.usersService.findById(user.id),
      user.companyGroupId ? this.companyGroupsService.findById(user.companyGroupId) : null,
      user.branchId ? this.branchesService.findById(user.branchId) : null,
    ]);

    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        ...user,
        name: fullUser?.name ?? '',
        companyGroupName: companyGroup?.name ?? null,
        branchName: branch?.name ?? null,
      },
    };
  }

  private get rpID(): string {
    return this.configService.get<string>('WEBAUTHN_RP_ID', 'localhost');
  }

  private get rpOrigin(): string {
    return this.configService.get<string>('WEBAUTHN_RP_ORIGIN', 'http://localhost:58080');
  }

  /**
   * Opções para o navegador chamar `navigator.credentials.create(...)` —
   * cadastra uma passkey vinculada à biometria nativa do aparelho (Face
   * ID/Touch ID/Windows Hello/impressão digital). Só chamado com uma
   * sessão real já em mãos (rota exige JwtAuthGuard).
   */
  async getRegistrationOptions(userId: string): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException('Usuário não encontrado');
    }
    const existing = await this.webAuthnCredentialRepository.findByUserId(userId);
    const options = await generateRegistrationOptions({
      rpName: 'PET Digital',
      rpID: this.rpID,
      userName: user.email,
      userID: new TextEncoder().encode(user.id),
      userDisplayName: user.name,
      attestationType: 'none',
      excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports })),
      // localDevice = pede especificamente o autenticador da plataforma
      // (biometria nativa), não uma chave de segurança externa (Yubikey
      // etc.) nem QR-code para outro aparelho — é exatamente "guardar o
      // acesso do jeito que o navegador faz" para este aparelho.
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'required',
        userVerification: 'required',
      },
    });
    await this.store.set(`webauthn:reg:${userId}`, { challenge: options.challenge }, CHALLENGE_TTL_MS);
    return options;
  }

  async verifyRegistration(userId: string, response: RegistrationResponseJSON): Promise<void> {
    const pending = await this.store.take<PendingChallenge>(`webauthn:reg:${userId}`);
    if (!pending) {
      throw new UnauthorizedException('Cadastro de biometria expirou — tente novamente');
    }
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: this.rpOrigin,
      expectedRPID: this.rpID,
      requireUserVerification: true,
    });
    if (!verification.verified || !verification.registrationInfo) {
      throw new UnauthorizedException('Não foi possível confirmar a biometria');
    }
    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    await this.webAuthnCredentialRepository.create({
      id: credential.id,
      userId,
      publicKey: Buffer.from(credential.publicKey),
      counter: credential.counter,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      transports: credential.transports,
    });
  }

  /**
   * Opções para `navigator.credentials.get(...)` — sem `allowCredentials`
   * de propósito: como o cadastro pede `residentKey: 'required'`, é o
   * próprio autenticador da plataforma que sabe, para esta origem, qual
   * credencial oferecer — não precisa (e não dá) para o servidor saber
   * quem é o usuário antes da biometria confirmar.
   */
  async getAuthenticationOptions(): Promise<{
    options: PublicKeyCredentialRequestOptionsJSON;
    challengeId: string;
  }> {
    const options = await generateAuthenticationOptions({
      rpID: this.rpID,
      userVerification: 'required',
    });
    const challengeId = randomUUID();
    await this.store.set(`webauthn:login:${challengeId}`, { challenge: options.challenge }, CHALLENGE_TTL_MS);
    return { options, challengeId };
  }

  async loginWithBiometric(
    challengeId: string,
    response: AuthenticationResponseJSON,
  ): Promise<LoginResult> {
    const pending = await this.store.take<PendingChallenge>(`webauthn:login:${challengeId}`);
    if (!pending) {
      throw new UnauthorizedException('Login por biometria expirou — tente novamente');
    }
    const credential = await this.webAuthnCredentialRepository.findById(response.id);
    if (!credential) {
      throw new UnauthorizedException('Biometria não reconhecida neste aparelho');
    }
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: this.rpOrigin,
      expectedRPID: this.rpID,
      credential: {
        id: credential.id,
        publicKey: new Uint8Array(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports,
      },
      requireUserVerification: true,
    });
    if (!verification.verified) {
      throw new UnauthorizedException('Biometria não reconhecida');
    }
    await this.webAuthnCredentialRepository.updateCounter(
      credential.id,
      verification.authenticationInfo.newCounter,
    );
    const user = await this.usersService.findById(credential.userId);
    if (!user) {
      throw new UnauthorizedException('Aparelho não reconhecido');
    }
    return this.login({
      id: user.id,
      email: user.email,
      role: user.role,
      companyGroupId: user.companyGroupId,
      branchId: user.branchId,
    });
  }

  /**
   * Cerimônia WebAuthn de "assinar com biometria" — não é login: não emite
   * sessão nova, e o challenge não é aleatório, é o hash do conteúdo que
   * está sendo assinado (calculado por quem chama, nunca a partir de dado
   * vindo do cliente), o que liga a assinatura criptograficamente àquele
   * conteúdo exato. `allowCredentials` restrito às credenciais do próprio
   * usuário — diferente do login, aqui já se sabe quem está assinando (a
   * sessão já é real).
   */
  async getSignatureAuthenticationOptions(
    userId: string,
    challenge: Uint8Array<ArrayBuffer>,
  ): Promise<{ options: PublicKeyCredentialRequestOptionsJSON; challengeId: string }> {
    const credentials = await this.webAuthnCredentialRepository.findByUserId(userId);
    if (credentials.length === 0) {
      throw new UnauthorizedException('Nenhuma biometria cadastrada para este usuário');
    }
    const options = await generateAuthenticationOptions({
      rpID: this.rpID,
      userVerification: 'required',
      challenge,
      allowCredentials: credentials.map((c) => ({ id: c.id, transports: c.transports })),
    });
    const challengeId = randomUUID();
    await this.store.set(`webauthn:sig:${challengeId}`, { challenge: options.challenge }, CHALLENGE_TTL_MS);
    return { options, challengeId };
  }

  async verifySignatureAssertion(
    userId: string,
    challengeId: string,
    response: AuthenticationResponseJSON,
  ): Promise<{ credentialId: string }> {
    const pending = await this.store.take<PendingChallenge>(`webauthn:sig:${challengeId}`);
    if (!pending) {
      throw new UnauthorizedException('Assinatura por biometria expirou — tente novamente');
    }
    const credential = await this.webAuthnCredentialRepository.findById(response.id);
    if (!credential || credential.userId !== userId) {
      throw new UnauthorizedException('Biometria não reconhecida para este usuário');
    }
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: this.rpOrigin,
      expectedRPID: this.rpID,
      credential: {
        id: credential.id,
        publicKey: new Uint8Array(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports,
      },
      requireUserVerification: true,
    });
    if (!verification.verified) {
      throw new UnauthorizedException('Biometria não reconhecida');
    }
    await this.webAuthnCredentialRepository.updateCounter(
      credential.id,
      verification.authenticationInfo.newCounter,
    );
    return { credentialId: credential.id };
  }

  async hasBiometricCredential(userId: string): Promise<boolean> {
    const credentials = await this.webAuthnCredentialRepository.findByUserId(userId);
    return credentials.length > 0;
  }

  // "Esquecer" a biometria deste aparelho — ao contrário do token de
  // aparelho antigo, uma passkey de verdade não é revogada no logout (é
  // assim que navegadores/gerenciadores de senha se comportam: sair do
  // site não apaga o Face ID salvo). Fica como ação explícita, separada.
  async forgetBiometricCredential(credentialId: string, userId: string): Promise<void> {
    const credential = await this.webAuthnCredentialRepository.findById(credentialId);
    if (credential && credential.userId === userId) {
      await this.webAuthnCredentialRepository.delete(credentialId);
    }
  }
}
