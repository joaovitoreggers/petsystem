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
