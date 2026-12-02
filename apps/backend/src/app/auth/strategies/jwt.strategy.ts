import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { UserSessionCache } from '../../users/user-session-cache';
import { UsersService } from '../../users/users.service';
import { AuthenticatedUser, JwtPayload } from '../jwt-payload.interface';

// O token vale 8h, mas papel/grupo/filial e a existência do usuário são
// conferidos no banco (cache curto, invalidado por UsersService).

/**
 * Strategy pattern (Passport): valida o JWT nas rotas protegidas.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    @Optional() private readonly usersService?: UsersService,
    @Optional() private readonly cache: UserSessionCache = new UserSessionCache(),
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('JWT_SECRET', 'dev-secret'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (!this.usersService) {
      return fromPayload(payload);
    }

    const cached = this.cache.get(payload.sub);
    if (cached) {
      return cached;
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user) {
      this.cache.invalidate(payload.sub);
      throw new UnauthorizedException('Sessão inválida');
    }

    const current: AuthenticatedUser = {
      id: user.id,
      email: user.email,
      role: user.role,
      companyGroupId: user.companyGroupId ?? null,
      branchId: user.branchId ?? null,
    };
    this.cache.set(payload.sub, current);
    return current;
  }
}

function fromPayload(payload: JwtPayload): AuthenticatedUser {
  return {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
    companyGroupId: payload.companyGroupId,
    branchId: payload.branchId,
  };
}
