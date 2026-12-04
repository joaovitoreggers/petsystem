# Sandbox

A demonstração fica em `/sandbox`; o sistema de verdade, em `/pet`.

## Como é separado

- O modo é decidido pelo endereço com que a página foi carregada. Parâmetro de
  URL ou valor guardado no navegador não ligam nem desligam.
- Em `/sandbox` o roteador fica preso a esse endereço (`APP_BASE_HREF`).
- As chamadas do sistema a `/api` são respondidas no próprio navegador
  (`sandbox.interceptor.ts`). O token do sandbox não é aceito pelo servidor.
- Sessão e biometria usam chaves próprias no armazenamento do navegador.
- Na imagem do nginx, a CSP das páginas do sandbox só permite chamar
  `/api/leads` e `/api/leads/details`. O `nx serve` não tem essa trava.

## O que sai do navegador

O e-mail informado na entrada e o formulário opcional de saída vão para o
servidor (`/api/leads`, `/api/leads/details`), sem token.

## Regras

`sandbox-backend.ts` repete as travas do back-end: emissão, assinaturas
(conteúdo assinado, PIN, códigos), encerramento, medição, evacuação e papéis.
Ao mudar uma regra no back-end, mude aqui também.

Nada é enviado por SMS ou WhatsApp: a tela diz isso e mostra o código.

Não são repetidos: limites de requisição (inclusive o teto de códigos por
telefone), a biometria de verdade (é simulada) e o recorte por grupo e filial
nos dados fictícios.

## Limite conhecido

Caminho separado não é origem separada: `/sandbox` e `/pet` dividem o mesmo
domínio. Um script injetado em qualquer página do domínio alcançaria o
armazenamento dos dois. Para isolamento de origem, publique o sandbox em um
subdomínio próprio.
