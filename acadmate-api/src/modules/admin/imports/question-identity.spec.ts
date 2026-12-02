import { describe, expect, it } from '@jest/globals';
import { hasDuplicateOptions, normaliseForIdentity, normaliseOption, questionContentHash } from './question-identity';

describe('normaliseOption', () => {
  it('keeps a trailing factorial', () => {
    expect(normaliseOption('n!')).toBe('n!');
    expect(normaliseOption('5!')).toBe('5!');
    expect(normaliseOption('(n-1)!')).toBe('(n-1)!');
    expect(normaliseOption('$n!$')).toBe('$n!$');
    expect(normaliseOption('n!!')).toBe('n!!');
    expect(normaliseOption(' N! ')).toBe('n!');
  });

  it('still drops a "!" that ends a word, and other trailing punctuation', () => {
    expect(normaliseOption('Help!')).toBe('help');
    expect(normaliseOption('Lagos.')).toBe('lagos');
    expect(normaliseOption('<b>Abuja</b>?')).toBe('abuja');
  });
});

describe('hasDuplicateOptions', () => {
  it('does not flag n! next to n', () => {
    expect(hasDuplicateOptions(['n!', 'n', '(n+1)!', 'n + 1'])).toBe(false);
    expect(hasDuplicateOptions(['5!', '5', '120', '24'])).toBe(false);
  });

  it('still flags options that only differ in case, spacing or a full stop', () => {
    expect(hasDuplicateOptions(['Lagos', 'lagos.', 'Abuja', 'Kano'])).toBe(true);
    expect(hasDuplicateOptions(['Help!', 'help', 'Run', 'Walk'])).toBe(true);
  });
});

describe('content hash is unchanged by this fix', () => {
  // Stored hashes were built with this normalisation; re-imports must keep matching them.
  it('normaliseForIdentity still strips a trailing "!"', () => {
    expect(normaliseForIdentity('n!')).toBe('n');
    expect(normaliseForIdentity('Evaluate 5!')).toBe('evaluate 5');
  });

  it('still hashes "5!" and "5" alike (a known, accepted collision)', () => {
    const q = { subjectId: 's1', text: 'Evaluate 5!', options: ['120', '24', '5!', '60'], examType: 'JAMB' };
    expect(questionContentHash(q)).toBe(questionContentHash({ ...q, text: 'evaluate 5', options: ['60', '5', '24', '120'] }));
  });
});
