import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { delay, of, throwError } from 'rxjs';
import { SandboxHttpError } from './sandbox-backend';
import { isSandboxActive } from './sandbox-flag';
import { SandboxService } from './sandbox.service';

const API_PREFIX = '/api/';

/**
 * Com o sandbox ligado, responde toda chamada `/api` localmente e NUNCA
 * deixa a requisição sair do navegador — é isso que garante que o visitante
 * não afeta o banco de dados. Fora do sandbox, não faz nada.
 */
export const sandboxInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isSandboxActive()) return next(req);
  const index = req.url.indexOf(API_PREFIX);
  if (index < 0) return next(req);

  const path = req.url.slice(index + API_PREFIX.length - 1);
  const service = inject(SandboxService);
  try {
    const result = service
      .getBackend()
      .handle(req.method, path, (req.body as Record<string, unknown> | null) ?? {});
    return of(new HttpResponse({ status: result.status, body: result.body, url: req.url })).pipe(delay(120));
  } catch (err) {
    if (err instanceof SandboxHttpError) {
      return throwError(
        () =>
          new HttpErrorResponse({
            status: err.status,
            statusText: err.message,
            error: { statusCode: err.status, message: err.message },
            url: req.url,
          }),
      ).pipe(delay(120));
    }
    throw err;
  }
};
