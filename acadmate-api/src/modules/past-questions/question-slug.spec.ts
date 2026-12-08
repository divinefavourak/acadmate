import { snippet, toPlainText } from './question-slug';

describe('toPlainText', () => {
  it('keeps subscripts that the italic rule used to eat', () => {
    // The QA case: base-5 subtraction read "42435 - 13x45" in search results.
    expect(toPlainText('Subtract $4243_5$ from $13x4_5$')).toBe('Subtract 4243₅ from 13x4₅');
  });

  it('turns grouped and single scripts into Unicode', () => {
    expect(toPlainText('$\\log_{10} 100$')).toBe('log₁₀ 100');
    expect(toPlainText('$\\frac{1}{2}mv^2$')).toBe('1/2mv²');
    expect(toPlainText('$H_2O$ and $x^{n+1}$')).toBe('H₂O and xⁿ⁺¹');
  });

  it('keeps a script readable when Unicode has no form for it', () => {
    expect(toPlainText('$v_{rms}$')).toBe('v_(rms)');
    expect(toPlainText('$x^{ab}$')).toBe('x^(ab)');
  });

  it('still strips Markdown and HTML from prose', () => {
    expect(toPlainText('Which is **correct**, _really_? <br> `code`')).toBe('Which is correct, really? code');
  });

  it('does not join prose underscores across math', () => {
    expect(toPlainText('_Note_: $a_1 + a_2$ is _small_')).toBe('Note: a₁ + a₂ is small');
  });
});

describe('snippet', () => {
  it('cuts at a word boundary with an ellipsis', () => {
    expect(snippet('one two three four five six', 15)).toBe('one two three…');
  });
});
