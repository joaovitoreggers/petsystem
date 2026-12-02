import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthTokenService } from '../services/auth-token.service';

// Nestas rotas um 401 é uma resposta normal da regra de negócio (senha, PIN
// ou código incorreto), não sessão vencida — não pode derrubar a sessão.
const BUSINESS_401_PATHS = ['/auth/', '/work-permit-signatures/'];

/**
 * Anexa o JWT (quando existe uma sessão de e-mail/senha) em toda chamada à
 * API — sem isso, PATCH/DELETE de funcionários (que exigem login real)
 * sempre voltariam 401. Se a API recusar o token em qualquer outra rota
 * (expirou depois das 8h, por exemplo), avisa o app para voltar ao login em
 * vez de deixar as telas vazias, sem explicação.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthTokenService);
  const token = auth.getToken();
  if (!token) return next(req);
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })).pipe(
    catchError((err: unknown) => {
      if (
        err instanceof HttpErrorResponse &&
        err.status === 401 &&
        !BUSINESS_401_PATHS.some((p) => req.url.includes(p))
      ) {
        auth.notifyUnauthorized();
      }
      return throwError(() => err);
    }),
  );
};
