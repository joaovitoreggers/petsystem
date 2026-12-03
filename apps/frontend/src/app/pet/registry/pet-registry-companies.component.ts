import { Component, computed, signal } from '@angular/core';
import { PetStateService } from '../pet-state.service';
import { Company } from '../pet-mock-data';
import { IconComponent } from '../../shared/icon.component';
import { IndustrialArtComponent } from '../../shared/industrial-art.component';
import { registryErrorMessage } from './registry-error';

/** Cadastro de empresas dos funcionários (ex.: Alfa, Beta). */
@Component({
  selector: 'app-pet-registry-companies',
  standalone: true,
  imports: [IconComponent, IndustrialArtComponent],
  templateUrl: './pet-registry-companies.component.html',
  styleUrl: './pet-registry.scss',
})
export class PetRegistryCompaniesComponent {
  readonly modalOpen = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly cadName = signal('');
  readonly cadThirdParty = signal(false);
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);

  readonly deleteTarget = signal<Company | null>(null);
  readonly deleting = signal(false);
  readonly deleteError = signal<string | null>(null);

  constructor(readonly state: PetStateService) {}

  readonly rows = computed(() =>
    [...this.state.companies()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((company) => ({
        company,
        teams: this.state.workTeams().filter((t) => t.companyId === company.id).length,
        members: this.state.teamMembers().filter((m) => m.companyId === company.id).length,
      })),
  );

  readonly canSave = computed(() => this.cadName().trim().length > 0 && !this.saving());

  openCreate(): void {
    this.editingId.set(null);
    this.cadName.set('');
    this.cadThirdParty.set(false);
    this.saveError.set(null);
    this.modalOpen.set(true);
  }

  openEdit(company: Company): void {
    this.editingId.set(company.id);
    this.cadName.set(company.name);
    this.cadThirdParty.set(company.isThirdParty);
    this.saveError.set(null);
    this.modalOpen.set(true);
  }

  closeModal(): void {
    this.modalOpen.set(false);
  }

  async save(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.saveError.set(null);
    const payload = { name: this.cadName().trim(), isThirdParty: this.cadThirdParty() };
    try {
      const id = this.editingId();
      if (id) await this.state.updateCompany(id, payload);
      else await this.state.createCompany(payload);
      this.modalOpen.set(false);
    } catch (err) {
      this.saveError.set(registryErrorMessage(err, 'salvar'));
    } finally {
      this.saving.set(false);
    }
  }

  openDelete(company: Company): void {
    this.deleteTarget.set(company);
    this.deleteError.set(null);
  }

  closeDelete(): void {
    this.deleteTarget.set(null);
  }

  async confirmDelete(): Promise<void> {
    const target = this.deleteTarget();
    if (!target) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await this.state.deleteCompany(target.id);
      this.deleteTarget.set(null);
    } catch (err) {
      this.deleteError.set(registryErrorMessage(err, 'excluir'));
    } finally {
      this.deleting.set(false);
    }
  }
}
