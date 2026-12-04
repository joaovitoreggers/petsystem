import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Grupo de empresas: o tenant de topo do sistema. Uma empresa/cooperativa
 * (ex.: Cooperativa Agroindustrial Exemplo) pode reunir várias filiais (Branch)
 * sob o mesmo grupo — todo usuário, funcionário e PET pertence a um grupo.
 */
@Entity('company_groups')
@Index('uq_company_groups_name', ['name'], { unique: true })
export class CompanyGroup {
  @PrimaryColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
