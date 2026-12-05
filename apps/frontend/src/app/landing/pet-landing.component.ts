import { AfterViewInit, Component, ElementRef, OnDestroy, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../shared/icon.component';

const WHATSAPP_NUMBER = '5545999894283';
const WHATSAPP_MESSAGE = 'Olá! Vim pelo site do PET Digital e gostaria de agendar uma demonstração.';

/**
 * Landing comercial do PET Digital — porta de entrada pública, antes do
 * login. "Entrar"/"Acessar o sistema" levam pra dentro do app de verdade
 * (rota /pet); "Agendar demonstração"/"Falar no WhatsApp" abrem uma
 * conversa real (wa.me), não uma âncora — é o único canal de contato que
 * a página oferece, de propósito, sem formulário fingindo capturar lead.
 */
@Component({
  selector: 'app-pet-landing',
  standalone: true,
  imports: [RouterLink, IconComponent],
  templateUrl: './pet-landing.component.html',
  styleUrl: './pet-landing.component.scss',
})
export class PetLandingComponent implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private revealObserver?: IntersectionObserver;
  readonly whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`;

  /** Entrada suave ao rolar: só esconde o que ainda está abaixo da dobra. */
  ngAfterViewInit(): void {
    if (typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const targets = this.host.nativeElement.querySelectorAll<HTMLElement>(
      '.section-head, .scene__questions li, .chapter, .midcta, .faq details, .compare, .step, .feature, .panel-mock, .sbx, .occurrence-card, .sec-statement, .compliance-card, .cta, .field-card, .doc',
    );
    this.revealObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('is-visible');
            this.revealObserver?.unobserve(e.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    );
    targets.forEach((el, i) => {
      if (el.getBoundingClientRect().top < window.innerHeight) return;
      el.classList.add('reveal');
      el.style.setProperty('--reveal-delay', `${(i % 3) * 80}ms`);
      this.revealObserver?.observe(el);
    });
  }

  ngOnDestroy(): void {
    this.revealObserver?.disconnect();
  }
}
