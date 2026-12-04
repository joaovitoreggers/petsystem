#!/usr/bin/env bash
# Roda os testes end-to-end (Playwright) contra a stack real do docker
# compose — front-end, back-end e Postgres de verdade, não mocks. Precisa
# de Node/npm no host (diferente de test.sh) porque o Playwright dirige um
# Chromium local contra a stack. Sobe a stack se ainda não estiver de pé,
# garante que o banco está semeado (os testes fazem login com as contas de
# `npm run backend:seed`) e roda a suíte.
set -euo pipefail
cd "$(dirname "$0")"

# A suíte faz mais logins por minuto do que o limite de produção permite; o
# limite volta ao normal na próxima subida pelo run.sh.
export THROTTLE_DISABLED=true OTP_DEV_CODE=true
if ! grep -qsE '^JWT_SECRET=.{32,}' .env; then
  export JWT_SECRET="$(openssl rand -hex 32)"
fi
docker compose up -d --build
docker compose exec -e ALLOW_DEMO_SEED=true backend npm run backend:seed

npx playwright install chromium --with-deps >/dev/null
npx playwright test "$@"
