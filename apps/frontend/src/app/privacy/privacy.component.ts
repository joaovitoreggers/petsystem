import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * Aviso de privacidade (`/privacidade`). Descreve o que o sistema faz hoje;
 * base legal, prazos de retenção e identificação completa do controlador
 * dependem de definição jurídica — ao defini-los, atualize este texto.
 */
@Component({
  selector: 'app-privacy',
  standalone: true,
  imports: [RouterLink],
  template: `
    <main>
      <a routerLink="/">← Voltar ao site</a>
      <h1>Privacidade no PET Digital</h1>
      <p>O PET Digital é um produto da Pitantech para emitir Permissões de Entrada e Trabalho (PET).</p>

      <h2>Visitantes do site e do sandbox</h2>
      <p>
        Para abrir o sandbox pedimos seu e-mail e o perfil escolhido. Ao sair, você pode informar, se quiser,
        nome, empresa, cargo, telefone, segmento, porte e o que quer resolver. Usamos esses dados para entrar
        em contato sobre o PET Digital. Eles chegam à nossa caixa de e-mail por um provedor de envio (SMTP).
        O e-mail e os dados de demonstração também ficam guardados no seu navegador.
      </p>

      <h2>Usuários e trabalhadores das empresas clientes</h2>
      <p>
        A empresa que usa o sistema decide o que cadastra. O sistema trata: nome, e-mail, telefone, papel e
        senha (guardada apenas como hash) das contas; nome, matrícula, função, empresa, equipe, unidade,
        telefone, PIN (apenas hash) e validade de documentos como ASO e treinamentos de NR dos trabalhadores;
        nome e telefone da brigada de emergência; dados das PETs, incluindo equipe, perigos e medidas de controle,
        alertas de documento vencido, medições e foto do local; e, nas assinaturas, nome, data e hora, método, endereço IP e
        navegador (em alguns métodos) e a localização do aparelho, quando permitida.
      </p>
      <p>
        Enquanto uma PET é preenchida, um rascunho fica guardado no próprio aparelho por até 12 horas:
        áreas de risco, serviço, local e matrículas da equipe. Ele é apagado ao emitir a PET, ao escolher apagar ou
        ao sair. O botão "Ouvir" usa apenas vozes instaladas no aparelho.
      </p>
      <p>
        No login por biometria, a digital ou o rosto não saem do seu aparelho: o sistema guarda só uma chave
        pública.
      </p>

      <h2>Com quem os dados são compartilhados</h2>
      <ul>
        <li>Twilio: telefone e mensagem, para enviar SMS ou WhatsApp (código de assinatura e evacuação).</li>
        <li>OpenAI: apenas totais estatísticos das PETs, sem nomes, na análise por IA.</li>
        <li>Provedor de e-mail: os dados de contato enviados pelo sandbox.</li>
      </ul>
      <p>
        Quem recebe o link de uma evacuação vê, sem login, local, unidade, áreas de risco, número de pessoas e
        o nome do responsável pela PET. O link deixa de funcionar um dia após o encerramento.
      </p>
      <p>
        Quem recebe o link (QR) do vigia vê, sem login, local, unidade, áreas de risco, perigos, medições do
        ar, o responsável e o nome e a função de cada integrante da equipe, sem matrícula nem foto. O link
        deixa de funcionar quando a PET é encerrada ou vence, ou quando um novo é gerado. Esse link também
        permite acionar o alarme daquela PET, o que envia mensagem à brigada cadastrada.
      </p>

      <h2>Seus direitos</h2>
      <p>
        A LGPD (Lei 13.709/2018) garante, entre outros, acesso, correção, eliminação e informação sobre o
        compartilhamento dos seus dados. Se você trabalha numa empresa cliente, procure-a primeiro. Para
        falar com a Pitantech: <a href="mailto:contato@pitantech.com">contato&#64;pitantech.com</a>.
      </p>
    </main>
  `,
  styles: `
    :host { display: block; min-height: 100dvh; background: #f4f1ea; color: #1b2733; }
    main { max-width: 720px; margin: 0 auto; padding: 40px 20px 72px; line-height: 1.6; }
    h1 { line-height: 1.15; }
    h2 { font-size: 20px; margin-top: 28px; }
    a { color: #4a6580; }
  `,
})
export class PrivacyComponent {}
