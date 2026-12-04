import { SpeechService } from './speech.service';

const voice = (lang: string, localService: boolean) => ({ lang, localService }) as SpeechSynthesisVoice;

function withVoices(voices: SpeechSynthesisVoice[]): SpeechService {
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: { getVoices: () => voices, addEventListener: jest.fn(), speak: jest.fn(), cancel: jest.fn() },
  });
  return new SpeechService();
}

describe('SpeechService', () => {
  it('só oferece "Ouvir" com voz em português instalada no aparelho', () => {
    expect(withVoices([]).available()).toBe(false);
    expect(withVoices([voice('en-US', true)]).available()).toBe(false);
    // Voz de serviço externo mandaria o texto para fora do aparelho.
    expect(withVoices([voice('pt-BR', false)]).available()).toBe(false);
    expect(withVoices([voice('pt-BR', true)]).available()).toBe(true);
  });
});
