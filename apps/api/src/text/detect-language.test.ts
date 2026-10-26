import { describe, expect, it } from 'vitest';

import { detectLanguage, MIN_DETECTION_CHARS } from './detect-language';

/** A few sentences per language, about the length of a short recording. */
const SAMPLES = {
  en: 'At seven o’clock in the morning, Brian and Kawak get on the motorcycle. Kawak is not very happy, he does not know anything about motorcycles. The Indians watch them from the trees.',
  ru: 'В семь часов утра Брайан и Кавак садятся на мотоцикл. Кавак не очень доволен, он ничего не знает о мотоциклах. Индейцы смотрят на них из-за деревьев.',
  uk: 'О сьомій годині ранку Браян і Кавак сідають на мотоцикл. Кавак не дуже задоволений, він нічого не знає про мотоцикли. Індіанці дивляться на них з-за дерев.',
  es: 'A las siete de la mañana, Brian y Kawak se suben a la moto. Kawak no está muy contento, no sabe nada de motos. Los indios los miran desde los árboles.',
  de: 'Um sieben Uhr morgens steigen Brian und Kawak auf das Motorrad. Kawak ist nicht sehr glücklich, er weiß nichts über Motorräder. Die Indianer beobachten sie von den Bäumen aus.',
  fr: 'À sept heures du matin, Brian et Kawak montent sur la moto. Kawak n’est pas très content, il ne connaît rien aux motos. Les Indiens les regardent depuis les arbres.',
  pl: 'O siódmej rano Brian i Kawak wsiadają na motocykl. Kawak nie jest zbyt zadowolony, nie wie nic o motocyklach. Indianie obserwują ich zza drzew.',
} as const;

describe('detectLanguage', () => {
  it.each(Object.entries(SAMPLES))('detects %s', (code, text) => {
    expect(detectLanguage(text)).toBe(code);
  });

  it('tells Ukrainian from Russian', () => {
    expect(detectLanguage(SAMPLES.uk)).toBe('uk');
    expect(detectLanguage(SAMPLES.ru)).toBe('ru');
  });

  it('gives up on a text too short to tell', () => {
    const short = SAMPLES.en.slice(0, MIN_DETECTION_CHARS - 1);

    expect(detectLanguage(short)).toBeUndefined();
    expect(detectLanguage('   ')).toBeUndefined();
  });

  // Close relatives of our languages: the nearest of ours scores 0.79–0.94 of the best match.
  it.each([
    [
      'Italian',
      'Alle sette del mattino Brian e Kawak salgono sulla moto. Kawak non è molto contento, non sa niente di moto. Gli indiani li guardano dagli alberi.',
    ],
    [
      'Portuguese',
      'Às sete horas da manhã, Brian e Kawak sobem na moto. Kawak não está muito contente, não sabe nada de motos. Os índios olham para eles das árvores.',
    ],
    [
      'Bulgarian',
      'В седем часа сутринта Брайън и Кавак се качват на мотора. Кавак не е много доволен, той не знае нищо за мотори. Индианците ги гледат от дърветата.',
    ],
  ])('does not force %s onto one of our languages', (_name, text) => {
    expect(detectLanguage(text)).toBeUndefined();
  });
});
