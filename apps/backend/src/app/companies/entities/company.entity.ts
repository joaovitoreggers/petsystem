import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Empresa a que os funcionários pertencem (ex.: "Alfa", "Beta"), cadastrada por
 * grupo de empresas (tenant) — não confundir com `CompanyGroup`, que é o
 * próprio cliente da plataforma. `isThirdParty` marca as empresas terceiras:
 * todo funcionário vinculado a elas é tratado como terceirizado.
 */
@Index(['companyGroupId', 'name'], { unique: true })
@Entity('companies')
export class Company {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'company_group_id', type: 'uuid' })
  companyGroupId!: string;

  @Column()
  name!: string;

  @Column({ name: 'is_third_party', default: false })
  isThirdParty!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
