import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { maskEmail, redact } from '../privacy/mask';

export interface LeadInput {
  email: string;
  profile?: string;
}

export interface LeadDetailsInput {
  email: string;
  name?: string;
  company?: string;
  jobTitle?: string;
  phone?: string;
  segment?: string;
  size?: string;
  goal?: string;
}

export type LeadDelivery = 'sent' | 'failed' | 'not_configured' | 'duplicate';

const PERSONAL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'hotmail.com', 'outlook.com', 'live.com', 'yahoo.com',
  'yahoo.com.br', 'icloud.com', 'bol.com.br', 'uol.com.br', 'terra.com.br', 'msn.com',
]);

const SEGMENT_LABEL: Record<string, string> = {
  agroindustria: 'Agroindústria',
  cooperativa: 'Cooperativa',
  alimentos: 'Alimentos e bebidas',
  industria: 'Indústria / manufatura',
  construcao: 'Construção e manutenção industrial',
  'mineracao-energia': 'Mineração / energia',
  outro: 'Outro',
};

const SIZE_LABEL: Record<string, string> = {
  'ate-50': 'Até 50 funcionários',
  '51-200': '51 a 200 funcionários',
  '201-1000': '201 a 1.000 funcionários',
  'mais-1000': 'Mais de 1.000 funcionários',
};

/** Remove quebras de linha/controle: o texto vai para o assunto/cabeçalho do e-mail. */
const oneLine = (v?: string) => (v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

const PROFILE_LABEL: Record<string, string> = {
  admin: 'Administrador da empresa',
  tecnico: 'Técnico de campo',
  gestor: 'Gestor SESMT',
  'platform-admin': 'Administrador da plataforma',
};

/**
 * Captura de lead do sandbox: avisa a Pitantech por e-mail (SMTP) quando um
 * visitante abre o sandbox. Mesmo padrão do Twilio/OpenAI: sem SMTP
 * configurado, não tenta enviar (só registra no log, com o e-mail mascarado) e devolve
 * `not_configured` — o visitante nunca é barrado por falha no envio.
 */
@Injectable()
export class LeadsService {
  private readonly logger = new Logger(LeadsService.name);
  private readonly transport: Transporter | null;
  private readonly from: string;
  private readonly to: string;
  private readonly recent = new Map<string, number>();
  private readonly retryDelayMs = process.env.NODE_ENV === 'test' ? 0 : 1_500;
  private static readonly DEDUPE_MS = 10 * 60_000;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const port = Number(config.get<string>('SMTP_PORT', '587'));
    const user = config.get<string>('SMTP_USER');
    const pass = config.get<string>('SMTP_PASS');
    this.to = config.get<string>('LEADS_TO_EMAIL') || 'contato@pitantech.com';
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
      this.logger.warn(`SMTP não configurado; lead não enviado: ${maskEmail(email)}`);
      return 'not_configured';
    }
    try {
      await this.send({ replyTo: email, subject, text });
      return 'sent';
    } catch (err) {
      this.recent.delete(email);
      this.logger.error(`Falha ao enviar o lead ${maskEmail(email)}: ${redact((err as Error).message)}`);
      return 'failed';
    }
  }

  /** Uma nova tentativa: o SMTP às vezes fecha a conexão sem motivo ("Connection closed unexpectedly"). */
  private async send(mail: { replyTo: string; subject: string; text: string }): Promise<void> {
    const message = { from: this.from, to: this.to, ...mail };
    try {
      await this.transport!.sendMail(message);
    } catch (first) {
      this.logger.warn(`Envio falhou (${redact((first as Error).message)}); tentando de novo`);
      await new Promise((r) => setTimeout(r, this.retryDelayMs));
      await this.transport!.sendMail(message);
    }
  }

  /** Dados complementares enviados ao sair do sandbox (opcionais). */
  async captureDetails(input: LeadDetailsInput): Promise<LeadDelivery> {
    const email = input.email.trim().toLowerCase();
    const { subject, text } = this.buildDetailsMessage({ ...input, email }, new Date());
    if (!this.transport) {
      this.logger.warn(`SMTP não configurado; dados do lead não enviados: ${maskEmail(email)}`);
      return 'not_configured';
    }
    try {
      await this.send({ replyTo: email, subject, text });
      return 'sent';
    } catch (err) {
      this.logger.error(`Falha ao enviar os dados do lead ${maskEmail(email)}: ${redact((err as Error).message)}`);
      return 'failed';
    }
  }

  buildDetailsMessage(input: LeadDetailsInput, when: Date): { subject: string; text: string } {
    const company = oneLine(input.company);
    const val = (v?: string) => oneLine(v) || 'não informado';
    return {
      subject: `Lead qualificado — ${company || input.email} (sandbox PET Digital)`,
      text: [
        'Um visitante deixou os dados da empresa ao sair do sandbox do PET Digital.',
        '',
        `E-mail: ${input.email}`,
        `Nome: ${val(input.name)}`,
        `Empresa: ${val(input.company)}`,
        `Cargo: ${val(input.jobTitle)}`,
        `Telefone/WhatsApp: ${val(input.phone)}`,
        `Segmento: ${(input.segment && SEGMENT_LABEL[input.segment]) || 'não informado'}`,
        `Porte: ${(input.size && SIZE_LABEL[input.size]) || 'não informado'}`,
        `Data/hora: ${when.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (Brasília)`,
        '',
        'O que quer resolver:',
        (input.goal ?? '').trim() || 'não informado',
        '',
        'Este lead preencheu o formulário por vontade própria: priorize o contato (até 1 dia útil) e adapte a conversa ao segmento e ao porte informados.',
        '— Pitantech · PET Digital',
      ].join('\n'),
    };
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
