// Os seeds de demonstração criam contas (inclusive de administrador da
// plataforma) com a senha publicada no repositório. Em produção só rodam com
// pedido explícito.
export function assertDemoSeedAllowed(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV === 'production' && env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error(
      'Seed de demonstração bloqueado em produção (cria usuários com senha pública). ' +
        'Num ambiente descartável, rode com ALLOW_DEMO_SEED=true. Para o primeiro administrador, use backend:bootstrap-admin.',
    );
  }
}
