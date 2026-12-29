# Regras de emissão da PET

As regras valem na API (`apps/backend/src/app/work-permits/emission-rules.ts`);
a tela (`apps/frontend/src/app/pet/emission-rules.ts`) e o sandbox as repetem.

- **Documentos:** executantes, vigia e resgate precisam de ASO e do treinamento
  de cada área marcada (NR-33, 35, 10, 12, 20, 34, 37). Ausente ou vencido
  bloqueia. Não há liberação com ressalva.
- **Equipe:** ao menos um executante; espaço confinado exige vigia; o vigia não
  tem outra função na mesma PET; quem assina como executante está entre os
  executantes.
- **Checklist:** todos os itens respondidos, sem "NÃO". "NA" só nos itens
  "quando aplicável". A lista ainda precisa da validação do SESMT.
- **Medição:** obrigatória em espaço confinado, naval e plataforma.
- **Validade:** até o término previsto (máximo 12 horas) ou 8 horas. Sem
  prorrogação. Vencida, não aceita medição; encerra-se e emite-se outra. PETs
  anteriores à regra valem 12 horas a partir da criação.
- **Local:** pode ser digitado na própria PET, sem criar cadastro.
- **Assinaturas:** quem libera, quem responde pelo serviço e, em espaço
  confinado, o vigia (crachá + PIN ou SMS/WhatsApp; NR-33 33.5.6 h).
- **Supervisor:** espaço confinado só é liberado por conta ligada a um cadastro
  de funcionário com "NR-33 Supervisor" em dia (33.3.3), admin inclusive.
- **Perigos e cuidados:** cada área marcada exige ao menos um perigo com a
  medida de controle confirmada (33.5.6 c, d). O catálogo fica em
  `work-permits/hazards.ts` (espelho em `pet/hazards.ts`); dá para escrever
  outro.
- **Oxigênio:** a mais de 0,2 ponto de 20,9% (abaixo de 20,7 ou acima de 21,1),
  mesmo dentro de 19,5–23%, pede a causa conhecida e controlada (33.5.15.2), na
  emissão e nas novas medições. Fora da faixa continua bloqueado.

## Tela do vigia

Quem pode assinar gera, no detalhe da PET ou logo após emitir, um QR que abre
`/vigia/<token>` no celular do vigia (33.5.7.2): situação, validade, local,
equipe, perigos e últimas medições, atualizados a cada 30 s. Some quando a PET
encerra ou vence, e gerar outro invalida o anterior. Depende de internet: sem
conexão, mostra o último retrato com aviso.

O botão **ALARME** funciona em dois toques ("SIM, ACIONAR"; o "Não" fica no
lugar do primeiro botão). Registra a evacuação da PET e envia mensagem à
brigada. Há um alarme em aberto por PET: repetir não reenvia, a menos que
nenhuma mensagem tenha saído, e a tela então manda avisar por rádio ou
telefone. Quem encerra o alarme é quem tem login. Sem internet, ou com a PET
vencida, o botão não envia: o rádio ou telefone continua indispensável.

Encerrar a PET com o alarme dela (ou uma retirada geral) em aberto mostra um
aviso e exige marcar "Conferi: todos saíram". O servidor recusa sem essa
confirmação (`alarmAcknowledged`). Encerrar a PET não encerra o alarme.

## Clareza no preenchimento

- A tela usa nomes simples (perigos, gases, funções); registros e impressão
  mantêm os nomes oficiais. Itens do checklist com frase simples
  (`PLAIN_CHECKLIST`) mostram o texto da norma em "ver texto da norma".
- Cada etapa diz o que falta para avançar e leva até o item.
- `canSign` no cadastro indica se há PIN ou telefone. O assistente avisa ao
  montar a equipe e não avança se nenhum executante puder assinar.
- A leitura do ar é anotada ao concluir a etapa.

As frases simples ainda precisam da aprovação do SESMT.

## Documento impresso

Folha A4 com cabeçalho repetido, número de página e sempre as mesmas nove
seções: identificação, perigos e medidas de controle, medição atmosférica, equipe, lista de verificação (texto
oficial), foto, ocorrências, encerramento e assinaturas. O que não se aplica ou
não foi registrado aparece por escrito. A impressão usa uma cópia do documento
solta no `<body>` (`pet/print-pet.ts`); imprimir dentro do aplicativo não
pagina.

## Antes de publicar

Ligue ao menos uma conta de quem libera serviço a um cadastro com "NR-33
Supervisor"; sem isso ninguém emite PET de espaço confinado. O catálogo de
perigos precisa da aprovação do SESMT.

Quem não tiver ASO ou o treinamento da área no cadastro deixa de entrar em
qualquer PET. Confira os cadastros, em especial NR-20, NR-34 e NR-37, que não
existiam como tipo de documento.

## Modo guiado

Um modo à parte do assistente, ligado pelo botão "Modo guiado" no topo. A escolha fica no aparelho. É a mesma PET e as mesmas travas: dá para alternar no meio do preenchimento.

- Uma pergunta por tela: onde, perigo, serviço (com desenho), horário, os cuidados de cada área, um gás por vez, uma função da equipe por vez, uma pergunta do checklist por vez, foto, conferência e uma assinatura por vez.
- Nada vem respondido e não há "marcar todos". NÃO e ar fora do limite travam e dizem o que fazer.
- Na última tela de cada etapa vale a trava da etapa inteira (`advanceProblem`). O servidor confere tudo na emissão, como antes.
- "Ouvir" usa só vozes em português instaladas no aparelho (`localService`); sem elas o botão não aparece. Não há ditado.

## Rascunho

Vale para os dois modos. Fica no `localStorage`, por usuário (o sandbox usa prefixo próprio), por até 12 h.

- Guarda áreas de risco, serviço, local, horários e matrículas da equipe.
- Não guarda os perigos confirmados, medição do ar, ventilação, respostas do checklist, foto nem assinaturas.
- Ao continuar, volta no máximo até os perigos e cuidados e confere a equipe com o cadastro atual.
- É apagado ao emitir, ao escolher "Apagar" e ao sair. Sessão expirada não apaga.

## Pendente

Catálogo de perigos, frases e perguntas em linguagem simples precisam de aprovação do SESMT; a maioria dos itens do checklist ainda usa o texto da norma. Não houve teste com trabalhadores. A voz não foi ouvida em aparelho real.
