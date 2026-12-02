/** Mensagem do servidor (409/400 trazem o motivo) ou um texto genérico por status. */
export function registryErrorMessage(err: unknown, acao: 'salvar' | 'excluir'): string {
  const e = err as { status?: number; error?: { message?: string | string[] } };
  const status = e?.status;
  if (status === 0 || status === undefined || status >= 502) {
    return `Servidor indisponível: nada foi ${acao === 'excluir' ? 'excluído' : 'salvo'}. Tente de novo quando a conexão voltar.`;
  }
  if (status === 401) return 'Sua sessão expirou. Entre de novo para continuar.';
  if (status === 403) return `Seu perfil não tem alçada para ${acao}. Procure o SESMT.`;
  if (status === 404) return 'Este cadastro não existe mais — atualize a lista.';
  const message = Array.isArray(e?.error?.message) ? e.error.message[0] : e?.error?.message;
  if ((status === 400 || status === 409) && message) return message;
  return `Não foi possível ${acao} agora. Tente novamente.`;
}
