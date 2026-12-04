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

## Antes de publicar

Quem não tiver ASO ou o treinamento da área no cadastro deixa de entrar em
qualquer PET. Confira os cadastros, em especial NR-20, NR-34 e NR-37, que não
existiam como tipo de documento.
