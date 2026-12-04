import { inject } from '@angular/core';
import { CanActivateFn, Route, Router } from '@angular/router';
import { PetEvacuationStatusComponent } from '../pet/evacuation-status/pet-evacuation-status.component';
import { PetWatchComponent } from '../pet/watch/pet-watch.component';
import { SandboxEntryComponent } from './sandbox-entry.component';
import { SANDBOX_SESSION_KEY } from './sandbox-flag';

// Sem ter entrado pela porta do sandbox, não há tela de login: volta para ela.
const requireSandboxSession: CanActivateFn = () => {
  try {
    if (sessionStorage.getItem(SANDBOX_SESSION_KEY)) return true;
  } catch {
    // sem armazenamento: não há sessão
  }
  return inject(Router).parseUrl('/');
};

/** Rotas relativas a `/sandbox` (ver APP_BASE_HREF em app.config.ts). */
export const sandboxRoutes: Route[] = [
  { path: '', component: SandboxEntryComponent },
  { path: 'status/:token', component: PetEvacuationStatusComponent },
  { path: 'vigia/:token', component: PetWatchComponent },
  {
    path: 'privacidade',
    loadComponent: () => import('../privacy/privacy.component').then((m) => m.PrivacyComponent),
  },
  {
    path: 'pet',
    canActivate: [requireSandboxSession],
    loadChildren: () => import('../pet/pet.routes').then((m) => m.petRoutes),
  },
  { path: '**', redirectTo: '' },
];
