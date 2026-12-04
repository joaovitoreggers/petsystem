/**
 * CORS_ORIGIN: lista separada por vírgula. Sem ela, em produção nenhuma
 * outra origem é liberada (o nginx serve tela e API na mesma origem); em
 * desenvolvimento qualquer origem vale. `true` = liberar tudo.
 */
export function corsOptions(env: NodeJS.ProcessEnv): true | { origin: string[] } | null {
  const origin = env.CORS_ORIGIN?.split(',').map((o) => o.trim()).filter(Boolean);
  if (origin?.length) return { origin };
  return env.NODE_ENV === 'production' ? null : true;
}
