import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { Strategy } from 'passport-local';
import { AuthenticatedUser } from '../jwt-payload.interface';
import { AuthService } from '../auth.service';

/**
 * Strategy pattern (Passport): valida as credenciais de email/senha no login.
 */
@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly authService: AuthService) {
    super({ usernameField: 'email', passwordField: 'password', passReqToCallback: true });
  }

  // `req.ip` já considera os proxies confiáveis (ver main.ts).
  async validate(req: Request, email: string, password: string): Promise<AuthenticatedUser> {
    const user = await this.authService.validateCredentials(email, password, req.ip ?? '');
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return user;
  }
}
