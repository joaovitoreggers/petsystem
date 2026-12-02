import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';

export interface LeadInput {
  email: string;
  profile?: string;
}

export type LeadDelivery = 'sent' | 'failed' | 'not_configured' | 'duplicate';

const PERSONAL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'hotmail.com', 'outlook.com', 'live.com', 'yahoo.com',
  'yahoo.com.br', 'icloud.com', 'bol.com.br', 'uol.com.br', 'terra.com.br', 'msn.com',
]);

const PROFILE_LABEL: Record<string, string> = {
  admin: 'Administrador da empresa',
  tecnico: 'Técnico de campo',
  gestor: 'Gestor SESMT',
  'platform-admin': 'Administrador da plataforma',
};

/**
 * Captura de lead do sandbox: avisa a Pitantech por e-mail (SMTP) quando um
 * visitante abre o sandbox. Mesmo padrão do Twilio/OpenAI: sem SMTP
 * configurado, não tenta enviar (só registra no log) e devolve
 * `not_configured` — o visitante nunca é barrado por falha no envio.
 */
@Injectable()
export class LeadsService {
  private readonly logger = new Logger(LeadsService.name);
  private readonly transport: Transporter | null;
  private readonly from: string;
  private readonly to: string;
  private readonly recent = new Map<string, number>();
  private static readonly DEDUPE_MS = 10 * 60_000;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const port = Number(config.get<string>('SMTP_PORT', '587'));
    const user = config.get<string>('SMTP_USER');
    const pass = config.get<string>('SMTP_PASS');
    this.to = config.get<string>('LEADS_TO_EMAIL') || 'contato@pitantech.com.br';
    this.from = config.get<string>('SMTP_FROM') || user || this.to;
    const secureFlag = config.get<string>('SMTP_SECURE');
    this.transport = host
      ? createTransport({
          host,
          port,
          secure: secureFlag ? secureFlag === 'true' : port === 465,
          ...(user && pass ? { auth: { user, pass } } : {}),
        })
      : null;
  }

  async capture(lead: LeadInput): Promise<LeadDelivery> {
    const email = lead.email.trim().toLowerCase();
    const now = Date.now();
    for (const [key, at] of this.recent) if (now - at > LeadsService.DEDUPE_MS) this.recent.delete(key);
    if (this.recent.has(email)) return 'duplicate';
    this.recent.set(email, now);

    const { subject, text } = this.buildMessage(email, lead.profile, new Date(now));
    if (!this.transport) {
      this.logger.warn(`SMTP não configurado; lead registrado só no log: ${email}`);
      return 'not_configured';
    }
    try {
      await this.transport.sendMail({ from: this.from, to: this.to, replyTo: email, subject, text });
      return 'sent';
    } catch (err) {
      this.recent.delete(email);
      this.logger.error(`Falha ao enviar o lead ${email}: ${(err as Error).message}`);
      return 'failed';
    }
  }

  /** Texto base do e-mail de captura (puro, para testar). */
  buildMessage(email: string, profile: string | undefined, when: Date): { subject: string; text: string } {
    const domain = email.split('@')[1] ?? '';
    const kind = PERSONAL_DOMAINS.has(domain) ? 'pessoal (provedor gratuito)' : 'comercial';
    const when_ = when.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    return {
      subject: `Novo lead — sandbox PET Digital (${email})`,
      text: [
        'Novo lead captado pelo sandbox do PET Digital.',
        '',
        `E-mail: ${email}`,
        `Tipo de e-mail: ${kind}`,
        `Perfil testado: ${(profile && PROFILE_LABEL[profile]) || 'não informado'}`,
        `Data/hora: ${when_} (Brasília)`,
        'Origem: landing page → sandbox',
        '',
        'Próximo passo sugerido: entrar em contato em até 1 dia útil, perguntando o segmento da empresa, o número de unidades e se há interesse em uma POC do PET Digital.',
        '',
        'O visitante foi avisado, ao informar o e-mail, de que a Pitantech poderia entrar em contato.',
        '— Pitantech · PET Digital',
      ].join('\n'),
    };
  }
}
