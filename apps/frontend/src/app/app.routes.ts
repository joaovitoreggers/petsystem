import { Route } from '@angular/router';
import { PetLandingComponent } from './landing/pet-landing.component';
import { PetEvacuationStatusComponent } from './pet/evacuation-status/pet-evacuation-status.component';
import { PetWatchComponent } from './pet/watch/pet-watch.component';

// O sandbox (`/sandbox`) tem rotas próprias: ver sandbox/sandbox.routes.ts.
export const appRoutes: Route[] = [
  { path: '', component: PetLandingComponent },
  // Pública de propósito (sem o guard/shell de /pet) — é o link enviado
  // por SMS/WhatsApp na evacuação, aberto por quem pode nunca ter feito
  // login. Ver EvacuationController.publicStatus.
  { path: 'status/:token', component: PetEvacuationStatusComponent },
  // Tela do vigia, aberta pelo QR da PET: pública e só de leitura.
  { path: 'vigia/:token', component: PetWatchComponent },
  {
    path: 'privacidade',
    loadComponent: () => import('./privacy/privacy.component').then((m) => m.PrivacyComponent),
  },
  { path: 'pet', loadChildren: () => import('./pet/pet.routes').then((m) => m.petRoutes) },
  { path: '**', redirectTo: '' },
];
