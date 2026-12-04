import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Filial/unidade dentro de um grupo de empresas (ex.: Matelândia, dentro do
 * grupo Cooperativa Agroindustrial Exemplo). Substitui, a nível relacional, o
 * campo texto livre `unit` usado hoje em TeamMember/WorkPermit — o texto
 * continua existindo para não quebrar o front-end atual.
 */
@Entity('branches')
@Index('uq_branches_group_name', ['companyGroupId', 'name'], { unique: true })
export class Branch {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'company_group_id', type: 'uuid' })
  companyGroupId!: string;

  @Column()
  name!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
