import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Equipe de uma empresa (ex.: empresa "Alfa" → equipe "Manutenção"; empresa
 * "Alfa" → equipe "Terceirizados"). O nome só precisa ser único dentro da
 * empresa.
 */
@Index(['companyId', 'name'], { unique: true })
@Entity('work_teams')
export class WorkTeam {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'company_group_id', type: 'uuid' })
  companyGroupId!: string;

  @Column({ name: 'company_id', type: 'uuid' })
  companyId!: string;

  @Column()
  name!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
