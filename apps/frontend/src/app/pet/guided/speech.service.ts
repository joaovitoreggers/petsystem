import { Injectable, signal } from '@angular/core';

/**
 * Leitura em voz alta com a voz instalada no aparelho. Vozes que dependem de um
 * serviço externo (`localService === false`) ficam de fora: o texto lido pode
 * trazer nomes e local, e não deve sair do aparelho. Sem voz em português, o
 * botão "Ouvir" não aparece.
 */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  private readonly synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  private voice: SpeechSynthesisVoice | null = null;

  readonly available = signal(false);

  constructor() {
    this.pickVoice();
    // Em vários navegadores a lista de vozes chega depois da página.
    this.synth?.addEventListener?.('voiceschanged', () => this.pickVoice());
  }

  speak(text: string): void {
    if (!this.synth || !this.voice) return;
    this.synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = this.voice;
    utterance.lang = this.voice.lang;
    utterance.rate = 0.95;
    this.synth.speak(utterance);
  }

  stop(): void {
    this.synth?.cancel();
  }

  private pickVoice(): void {
    const local = (this.synth?.getVoices() ?? []).filter(
      (v) => v.localService && v.lang.toLowerCase().startsWith('pt'),
    );
    this.voice = local.find((v) => v.lang.replace('_', '-').toLowerCase() === 'pt-br') ?? local[0] ?? null;
    this.available.set(this.voice !== null);
  }
}
