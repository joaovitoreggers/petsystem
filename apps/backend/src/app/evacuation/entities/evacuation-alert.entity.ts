import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Um acionamento de evacuação. O `id` é interno: quem abre a página pública de
 * status usa um token próprio, que vai só no link (ver EvacuationService).
 */
@Entity('evacuation_alerts')
export class EvacuationAlert {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // Hash do token do link público; o token em si não é guardado. Nulo nos
  // alertas anteriores ao token, cujo link deixou de abrir.
  @Column({ name: 'public_token_hash', type: 'varchar', length: 64, nullable: true, unique: true })
  publicTokenHash!: string | null;

  // Nula quando a evacuação foi acionada sem uma PET específica em foco
  // (retirada geral das frentes ativas) — ver PetStateService.evacuationPet.
  // Tipo explícito ('varchar', igual ao WorkPermit.id que referencia): um
  // union com `null` não vira metadata de tipo utilizável por reflexão no
  // build via SWC — sem isso o TypeORM tenta gravar a coluna como "Object"
  // e o Postgres recusa (mesmo motivo do comentário em WorkPermit.status).
  @Column({ name: 'work_permit_id', type: 'varchar', nullable: true })
  workPermitId!: string | null;

  @Column({ name: 'company_group_id', type: 'uuid', nullable: true })
  companyGroupId!: string | null;

  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId!: string | null;

  // Se alguma mensagem chegou a sair para a brigada. `false` deixa o vigia
  // reenviar; nulo enquanto o envio está em andamento (e em alertas antigos).
  @Column({ name: 'brigade_notified', type: 'boolean', nullable: true })
  brigadeNotified!: boolean | null;

  @CreateDateColumn({ name: 'triggered_at' })
  triggeredAt!: Date;

  @Column({ name: 'resolved_at', type: 'timestamp', nullable: true })
  resolvedAt!: Date | null;
}
