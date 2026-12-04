/** Dados pessoais não vão inteiros para o log. */
export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 2)}***@${domain}`;
}

export function maskPhone(phone: string): string {
  return `***${phone.slice(-4)}`;
}

/** Remove e-mails e telefones de mensagens de erro de terceiros (SMTP, Twilio). */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (m) => maskEmail(m))
    .replace(/\+?\d{10,15}/g, (m) => maskPhone(m));
}
