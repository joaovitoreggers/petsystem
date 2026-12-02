import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { delay, from, map, of, switchMap, throwError } from 'rxjs';
import { blobToDataUrl, dataUrlToBlob } from '../pet/site-photo';
import { SandboxHttpError } from './sandbox-backend';
import { isSandboxActive } from './sandbox-flag';
import { SandboxService } from './sandbox.service';

const API_PREFIX = '/api/';
const PHOTO_ROUTE = /^\/work-permits\/[^/]+\/photo$/;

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
  const toError = (err: unknown) => {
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
  };

  // Foto do local: o corpo (PUT) e a resposta (GET) são binários, mas o
  // back-end simulado só fala JSON — converte nas bordas, via data URL.
  if (PHOTO_ROUTE.test(path) && (req.method === 'PUT' || req.method === 'GET')) {
    const call = (body: Record<string, unknown>) => {
      try {
        const result = service.getBackend().handle(req.method, path, body);
        const payload =
          req.method === 'GET'
            ? dataUrlToBlob((result.body as { dataUrl: string }).dataUrl)
            : result.body;
        return of(new HttpResponse({ status: result.status, body: payload, url: req.url })).pipe(delay(120));
      } catch (err) {
        return toError(err);
      }
    };
    if (req.method === 'PUT') {
      return from(blobToDataUrl(req.body as Blob)).pipe(
        map((dataUrl) => ({ dataUrl })),
        switchMap(call),
      );
    }
    return call({});
  }

  try {
    const result = service
      .getBackend()
      .handle(req.method, path, (req.body as Record<string, unknown> | null) ?? {});
    return of(new HttpResponse({ status: result.status, body: result.body, url: req.url })).pipe(delay(120));
  } catch (err) {
    return toError(err);
  }
};
