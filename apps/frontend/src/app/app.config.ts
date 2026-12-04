import { APP_BASE_HREF } from '@angular/common';
import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { appRoutes } from './app.routes';
import { SANDBOX_BASE, isSandboxActive } from './sandbox/sandbox-flag';
import { sandboxInterceptor } from './sandbox/sandbox.interceptor';
import { sandboxRoutes } from './sandbox/sandbox.routes';
import { authInterceptor } from './pet/interceptors/auth.interceptor';

const sandbox = isSandboxActive();

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Em /sandbox o roteador fica preso a esse endereço: as mesmas telas, sem
    // caminho de volta para o sistema de verdade que não seja recarregar.
    ...(sandbox ? [{ provide: APP_BASE_HREF, useValue: SANDBOX_BASE }] : []),
    provideRouter(sandbox ? sandboxRoutes : appRoutes),
    provideHttpClient(withInterceptors([sandboxInterceptor, authInterceptor])),
  ],
};
