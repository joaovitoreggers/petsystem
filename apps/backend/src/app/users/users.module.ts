import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebAuthnCredential } from '../auth/entities/webauthn-credential.entity';
import { Branch } from '../tenancy/entities/branch.entity';
import { User } from './entities/user.entity';
import { USER_REPOSITORY } from './repositories/user-repository.interface';
import { UserRepository } from './repositories/user.repository';
import { UserSessionCache } from './user-session-cache';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, Branch, WebAuthnCredential])],
  controllers: [UsersController],
  providers: [
    { provide: USER_REPOSITORY, useClass: UserRepository },
    UsersService,
    UserSessionCache,
  ],
  exports: [UsersService, UserSessionCache],
})
export class UsersModule {}
