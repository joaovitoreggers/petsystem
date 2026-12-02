import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { LeadsService } from './leads.service';

jest.mock('nodemailer');

function make(env: Record<string, string>) {
  // Config isolada: o Nx carrega o .env real (com SMTP) no processo de teste, e o
  // ConfigService cairia nele.
  const config = { get: (key: string, def?: unknown) => env[key] ?? def } as unknown as ConfigService;
  return new LeadsService(config);
}

describe('LeadsService', () => {
  const sendMail = jest.fn();
  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue({});
    (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail });
  });

  it('sem SMTP, não envia e devolve not_configured', async () => {
    expect(await make({}).capture({ email: 'a@empresa.com.br' })).toBe('not_configured');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('envia para contato@pitantech.com com o texto base e reply-to do lead', async () => {
    const svc = make({ SMTP_HOST: 'smtp.x', SMTP_USER: 'u', SMTP_PASS: 'p' });
    expect(await svc.capture({ email: ' Ana@Empresa.com.br ', profile: 'gestor' })).toBe('sent');
    const mail = sendMail.mock.calls[0][0];
    expect(mail.to).toBe('contato@pitantech.com');
    expect(mail.replyTo).toBe('ana@empresa.com.br');
    expect(mail.subject).toContain('ana@empresa.com.br');
    expect(mail.text).toContain('Tipo de e-mail: comercial');
    expect(mail.text).toContain('Perfil testado: Gestor SESMT');
  });

  it('marca provedores gratuitos como pessoal', () => {
    const { text } = make({}).buildMessage('x@gmail.com', undefined, new Date());
    expect(text).toContain('pessoal (provedor gratuito)');
    expect(text).toContain('não informado');
  });

  it('ignora o mesmo e-mail repetido em sequência', async () => {
    const svc = make({ SMTP_HOST: 'smtp.x' });
    expect(await svc.capture({ email: 'a@b.com' })).toBe('sent');
    expect(await svc.capture({ email: 'A@B.com' })).toBe('duplicate');
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('falha no SMTP não propaga erro e permite nova tentativa', async () => {
    const svc = make({ SMTP_HOST: 'smtp.x' });
    sendMail.mockRejectedValueOnce(new Error('boom'));
    expect(await svc.capture({ email: 'a@b.com' })).toBe('failed');
    expect(await svc.capture({ email: 'a@b.com' })).toBe('sent');
  });
});
