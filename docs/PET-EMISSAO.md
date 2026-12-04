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

Folha A4 com cabeçalho repetido, número de página e sempre as mesmas oito
seções: identificação, medição atmosférica, equipe, lista de verificação (texto
oficial), foto, ocorrências, encerramento e assinaturas. O que não se aplica ou
não foi registrado aparece por escrito. A impressão usa uma cópia do documento
solta no `<body>` (`pet/print-pet.ts`); imprimir dentro do aplicativo não
pagina.

## Antes de publicar

Quem não tiver ASO ou o treinamento da área no cadastro deixa de entrar em
qualquer PET. Confira os cadastros, em especial NR-20, NR-34 e NR-37, que não
existiam como tipo de documento.

## Modo guiado

Um modo à parte do assistente, ligado pelo botão "Modo guiado" no topo. A escolha fica no aparelho. É a mesma PET e as mesmas travas: dá para alternar no meio do preenchimento.

- Uma pergunta por tela: onde, perigo, serviço (com desenho), horário, um gás por vez, uma função da equipe por vez, uma pergunta do checklist por vez, foto, conferência e uma assinatura por vez.
- Nada vem respondido e não há "marcar todos". NÃO e ar fora do limite travam e dizem o que fazer.
- Na última tela de cada etapa vale a trava da etapa inteira (`advanceProblem`). O servidor confere tudo na emissão, como antes.
- "Ouvir" usa só vozes em português instaladas no aparelho (`localService`); sem elas o botão não aparece. Não há ditado.

## Rascunho

Vale para os dois modos. Fica no `localStorage`, por usuário (o sandbox usa prefixo próprio), por até 12 h.

- Guarda perigos, serviço, local, horários e matrículas da equipe.
- Não guarda medição do ar, ventilação, respostas do checklist, foto nem assinaturas.
- Ao continuar, volta no máximo até a medição do ar (ou o checklist) e confere a equipe com o cadastro atual.
- É apagado ao emitir, ao escolher "Apagar" e ao sair. Sessão expirada não apaga.

## Pendente

Frases e perguntas em linguagem simples precisam de aprovação do SESMT; a maioria dos itens do checklist ainda usa o texto da norma. Não houve teste com trabalhadores. A voz não foi ouvida em aparelho real.
