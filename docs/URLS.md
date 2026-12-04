# O que entra pela URL

## Validação

Nenhum valor é "limpo": o que está fora do formato é recusado com 400.

1. Toda rota da API passa por `common/url-params.ts` (`SafeUrlMiddleware`):
   até 2048 caracteres; cada trecho do caminho só com letras, números, espaço,
   ponto, `_` e `-`; sem `.`/`..`; sem parâmetros de consulta (nenhuma rota lê).
2. Cada parâmetro tem o seu formato: uuid, número de PET, matrícula, rascunho,
   credencial ou token público.
3. As consultas ao banco são parametrizadas (TypeORM).

Rota nova com parâmetro: declare o formato no `@Param`. Rota que precisar de
consulta (`?a=b`): libere e valide em `SafeUrlMiddleware`.

## Link público de evacuação

`/status/<token>`: 32 bytes aleatórios, diferentes do id do alerta. O banco
guarda só o SHA-256. Vale 24 h depois de encerrado, ou 7 dias sem encerrar.
Alertas anteriores a esta mudança não têm token: o link antigo não abre.

## Endereços fixos

`/`, `/pet`, `/sandbox` e `/privacidade` não levam dado. O que protege o
sistema é o login e a matriz de acesso, não o nome do endereço.
