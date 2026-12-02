import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Funcionário cadastrado no registro de trabalhadores autorizados do SESMT
 * (tela "Funcionários" do PET Digital). A matrícula é única só dentro de um
 * grupo de empresas: duas empresas diferentes podem ter a matrícula "1001".
 * Por isso a chave primária é um uuid próprio e a unicidade é (grupo,
 * matrícula).
 */
@Index(['companyGroupId', 'branchId'])
@Index(['companyGroupId', 'registration'], { unique: true })
@Entity('team_members')
export class TeamMember {
  // O default no banco preenche as linhas que já existiam quando a chave
  // deixou de ser a matrícula (gen_random_uuid: PostgreSQL 13+).
  @PrimaryColumn({ type: 'uuid', default: () => 'gen_random_uuid()' })
  id!: string;

  @Column()
  registration!: string;

  @Column()
  name!: string;

  @Column()
  role!: string;

  // Nome da empresa (cópia de `Company.name` para exibição); o vínculo de
  // verdade é `companyId`/`teamId`, mantidos em sincronia pelo service.
  @Column()
  company!: string;

  @Column({ name: 'company_id', type: 'uuid', nullable: true })
  companyId!: string | null;

  @Column({ name: 'team_id', type: 'uuid', nullable: true })
  teamId!: string | null;

  @Column()
  unit!: string;

  // Dono de verdade do registro para isolamento entre tenants: toda
  // criação exige um grupo (ver TeamMembersService.create) — nulo só em
  // registros órfãos de antes da multi-tenancy que o seed ainda não
  // conseguiu casar com nenhum grupo. `branchId` é a filial relacional
  // correspondente a `unit`, resolvida por nome dentro desse grupo — o
  // texto livre `unit` continua sendo a fonte exibida no front-end nesta
  // fase, os dois campos abaixo são só para o back-end.
  @Column({ name: 'company_group_id', type: 'uuid', nullable: true })
  companyGroupId!: string | null;

  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId!: string | null;

  @Column({ name: 'is_third_party', default: false })
  isThirdParty!: boolean;

  @Column({ type: 'jsonb', default: {} })
  documents!: Record<string, string>;

  // Usado para enviar o código de confirmação por SMS/WhatsApp na
  // assinatura eletrônica de PET — opcional até ser cadastrado.
  @Column({ type: 'varchar', nullable: true })
  phone!: string | null;

  // Hash bcrypt do PIN de assinatura (crachá + PIN) — nunca a entidade
  // crua sai do controller com este campo preenchido (ver toPublic() em
  // TeamMembersController). Definido por um técnico/gestor, não pela
  // própria pessoa (sem login próprio para autoatendimento).
  @Column({ name: 'pin_hash', type: 'varchar', nullable: true })
  pinHash!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
