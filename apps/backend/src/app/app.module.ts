import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { SafeUrlMiddleware } from './common/url-params';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import type Redis from 'ioredis';
import { EphemeralStoreModule, REDIS_CLIENT } from './ephemeral-store/ephemeral-store.module';
import { FailOpenThrottlerStorage } from './ephemeral-store/fail-open-throttler-storage';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { WebAuthnCredential } from './auth/entities/webauthn-credential.entity';
import { Employee } from './employees/entities/employee.entity';
import { EmployeesModule } from './employees/employees.module';
import { User } from './users/entities/user.entity';
import { UsersModule } from './users/users.module';
import { AccessEvent } from './qr-validation/entities/access-event.entity';
import { QrValidationModule } from './qr-validation/qr-validation.module';
import { WorkPermit } from './work-permits/entities/work-permit.entity';
import { WorkPermitsModule } from './work-permits/work-permits.module';
import { TeamMember } from './team-members/entities/team-member.entity';
import { TeamMembersModule } from './team-members/team-members.module';
import { PetAnalysisModule } from './pet-analysis/pet-analysis.module';
import { CompanyGroup } from './tenancy/entities/company-group.entity';
import { Branch } from './tenancy/entities/branch.entity';
import { TenancyModule } from './tenancy/tenancy.module';
import { CompanyLocation } from './company-locations/entities/company-location.entity';
import { CompanyLocationsModule } from './company-locations/company-locations.module';
import { EmergencyContact } from './emergency-contacts/entities/emergency-contact.entity';
import { EmergencyContactsModule } from './emergency-contacts/emergency-contacts.module';
import { EvacuationAlert } from './evacuation/entities/evacuation-alert.entity';
import { EvacuationModule } from './evacuation/evacuation.module';
import { WorkPermitSignature } from './work-permit-signatures/entities/work-permit-signature.entity';
import { WorkPermitSignaturesModule } from './work-permit-signatures/work-permit-signatures.module';
import { ChecklistItem } from './checklist-items/entities/checklist-item.entity';
import { ChecklistItemsModule } from './checklist-items/checklist-items.module';
import { Company } from './companies/entities/company.entity';
import { WorkTeam } from './companies/entities/work-team.entity';
import { CompaniesModule } from './companies/companies.module';
import { LeadsModule } from './leads/leads.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    EphemeralStoreModule,
    // Limite geral por IP; rotas sensíveis (login, códigos por SMS, PIN)
    // têm limites próprios mais baixos via @Throttle. `THROTTLE_DISABLED=true`
    // desliga tudo (testes e2e). Com Redis, os contadores são compartilhados
    // entre as instâncias; sem ele, cada processo conta por conta própria.
    ThrottlerModule.forRootAsync({
      imports: [EphemeralStoreModule],
      inject: [REDIS_CLIENT],
      useFactory: (redis: Redis | null) => ({
        throttlers: [{ ttl: 60_000, limit: Number(process.env.THROTTLE_LIMIT ?? 300) }],
        skipIf: () => process.env.THROTTLE_DISABLED === 'true',
        ...(redis ? { storage: new FailOpenThrottlerStorage(new ThrottlerStorageRedisService(redis)) } : {}),
      }),
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres' as const,
        host: configService.get<string>('DB_HOST', 'localhost'),
        port: Number(configService.get<string>('DB_PORT', '5432')),
        username: configService.get<string>('DB_USERNAME', 'petsystem'),
        password: configService.get<string>('DB_PASSWORD', 'petsystem'),
        database: configService.get<string>('DB_NAME', 'petsystem'),
        entities: [
          User,
          Employee,
          AccessEvent,
          WorkPermit,
          TeamMember,
          CompanyGroup,
          Branch,
          WebAuthnCredential,
          CompanyLocation,
          EmergencyContact,
          EvacuationAlert,
          WorkPermitSignature,
          ChecklistItem,
          Company,
          WorkTeam,
        ],
        // Sem migrations neste projeto: o esquema é criado/ajustado a partir
        // das entidades. Em produção com dados reais, prefira
        // DB_SYNCHRONIZE=false e migrations controladas.
        synchronize: configService.get<string>('DB_SYNCHRONIZE', 'true') !== 'false',
        // Pool de conexões — o padrão do driver (10) é pouco para muitos
        // usuários simultâneos.
        extra: {
          max: Number(configService.get<string>('DB_POOL_MAX', '30')),
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 10_000,
        },
      }),
    }),
    UsersModule,
    EmployeesModule,
    AuthModule,
    QrValidationModule,
    WorkPermitsModule,
    TeamMembersModule,
    PetAnalysisModule,
    TenancyModule,
    CompanyLocationsModule,
    EmergencyContactsModule,
    EvacuationModule,
    WorkPermitSignaturesModule,
    ChecklistItemsModule,
    CompaniesModule,
    LeadsModule,
  ],
  controllers: [AppController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  // No módulo (e não no main.ts) para valer também nos testes de integração.
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(SafeUrlMiddleware).forRoutes('{*path}');
  }
}
