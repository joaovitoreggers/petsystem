# Matriz de acesso (RBAC)

A fonte é `apps/backend/src/app/auth/permissions.ts`. O front-end tem um espelho
em `apps/frontend/src/app/pet/permissions.ts` e o sandbox repete as regras.

`platform-admin` passa em tudo. Os demais ficam sempre limitados ao próprio
grupo de empresas e, se tiverem filial, à própria filial.

| Ação | admin | gestor | técnico | porteiro | operador |
|---|:-:|:-:|:-:|:-:|:-:|
| Ver PETs, fotos e trilha de assinaturas | sim | sim | sim | sim | sim |
| Emitir PET e coletar assinaturas | sim | sim | sim | | |
| Encerrar PET | sim | sim | sim | | |
| Registrar medição e foto | sim | sim | sim | | |
| Disparar evacuação | sim | sim | sim | sim | sim |
| Ver alertas abertos e encerrar evacuação | sim | sim | sim | | |
| Ver funcionários (nome, matrícula, apto / não apto) | sim | sim | sim | sim | sim |
| Ver telefone e validade de ASO/NR | sim | sim | sim | | |
| Cadastrar, editar e excluir funcionário | sim | sim | | | |
| Definir PIN com o código do funcionário | sim | sim | sim | | |
| Definir PIN sem o código, com motivo | sim | sim | | | |
| Listar fichas de acesso a área de risco | sim | sim | sim | | |
| Alterar fichas de acesso a área de risco | sim | sim | | | |
| Validar QR do crachá na entrada | sim | sim | sim | sim | sim |
| Ver locais, brigada, checklist, empresas e equipes | sim | sim | sim | sim | sim |
| Criar, editar e excluir esses cadastros | sim | sim | | | |
| Gerir usuários abaixo do próprio papel | sim | sim | | | |
| Gerir usuários do mesmo papel | sim | só a si | | | |
| Pedir análise por IA | sim | sim | | | |
| Criar, editar e excluir filiais | sim | | | | |
| Gerir grupos de empresas | só `platform-admin` | | | | |

## Limites conhecidos

- A PET é visível a todos os perfis, inclusive os alertas dela sobre documento
  vencido de um integrante.
- A lista de alertas abertos atualiza ao entrar e ao trocar de tela, não em
  tempo real.
