import {
  findBlockedTerm,
  isTextBlockedByList,
  normalizeModerationText,
} from './content-moderation.util';

describe('content-moderation.util', () => {
  it('normalizes accents and separators', () => {
    expect(normalizeModerationText('  HÍJO-de_Puta  ')).toBe('hijo de puta');
  });

  it('blocks offensive names', () => {
    expect(isTextBlockedByList('Press gilipollas')).toBe(true);
    expect(findBlockedTerm('Bench fucking press')).toBe('fucking');
  });

  it('allows normal exercise names', () => {
    expect(isTextBlockedByList('Press banca')).toBe(false);
    expect(isTextBlockedByList('Sentadilla búlgara')).toBe(false);
    expect(findBlockedTerm('Remo con mancuerna')).toBeNull();
  });

  it('blocks "Esto es una puta mierda"', () => {
    expect(isTextBlockedByList('Esto es una puta mierda')).toBe(true);
    expect(findBlockedTerm('Esto es una puta mierda')).toBe('puta');
  });
});
