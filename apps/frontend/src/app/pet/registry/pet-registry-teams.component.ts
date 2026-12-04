import { Component, computed, signal } from '@angular/core';
import { PetStateService } from '../pet-state.service';
import { WorkTeam } from '../pet-mock-data';
import { IconComponent } from '../../shared/icon.component';
import { IndustrialArtComponent } from '../../shared/industrial-art.component';
import { registryErrorMessage } from './registry-error';

/** Cadastro de equipes de cada empresa (ex.: Alfa → Manutenção). */
@Component({
  selector: 'app-pet-registry-teams',
  standalone: true,
  imports: [IconComponent, IndustrialArtComponent],
  templateUrl: './pet-registry-teams.component.html',
  styleUrl: './pet-registry.scss',
})
export class PetRegistryTeamsComponent {
  readonly modalOpen = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly cadCompanyId = signal('');
  readonly cadName = signal('');
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);

  readonly deleteTarget = signal<WorkTeam | null>(null);
  readonly deleting = signal(false);
  readonly deleteError = signal<string | null>(null);

  constructor(readonly state: PetStateService) {}

  readonly companyOptions = computed(() =>
    [...this.state.companies()].sort((a, b) => a.name.localeCompare(b.name)),
  );

  readonly rows = computed(() => {
    const names = new Map(this.state.companies().map((c) => [c.id, c.name]));
    return [...this.state.workTeams()]
      .map((team) => ({
        team,
        company: names.get(team.companyId) ?? '—',
        members: this.state.teamMembers().filter((m) => m.teamId === team.id).length,
      }))
      .sort((a, b) => a.company.localeCompare(b.company) || a.team.name.localeCompare(b.team.name));
  });

  readonly canSave = computed(
    () => this.cadName().trim().length > 0 && this.cadCompanyId() !== '' && !this.saving(),
  );

  openCreate(): void {
    this.editingId.set(null);
    this.cadCompanyId.set(this.companyOptions()[0]?.id ?? '');
    this.cadName.set('');
    this.saveError.set(null);
    this.modalOpen.set(true);
  }

  openEdit(team: WorkTeam): void {
    this.editingId.set(team.id);
    this.cadCompanyId.set(team.companyId);
    this.cadName.set(team.name);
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
    try {
      const id = this.editingId();
      if (id) await this.state.updateWorkTeam(id, this.cadName().trim());
      else await this.state.createWorkTeam({ companyId: this.cadCompanyId(), name: this.cadName().trim() });
      this.modalOpen.set(false);
    } catch (err) {
      this.saveError.set(registryErrorMessage(err, 'salvar'));
    } finally {
      this.saving.set(false);
    }
  }

  openDelete(team: WorkTeam): void {
    this.deleteTarget.set(team);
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
      await this.state.deleteWorkTeam(target.id);
      this.deleteTarget.set(null);
    } catch (err) {
      this.deleteError.set(registryErrorMessage(err, 'excluir'));
    } finally {
      this.deleting.set(false);
    }
  }
}
