import { describe, expect, it } from '@jest/globals';
import {
  ALL_REMINDER_VARIANTS,
  pickNextLetter,
  reminderEmail,
  reminderVariantsFor,
} from './email-templates';

const NOV_2026 = new Date('2026-11-25T09:00:00Z');

describe('reminderVariantsFor', () => {
  it('never gives Premium users the upgrade letter', () => {
    expect(reminderVariantsFor('PREMIUM', NOV_2026)).not.toContain('fullMock');
    expect(reminderVariantsFor('FREE', NOV_2026)).toContain('fullMock');
  });

  it('drops letters once their news is stale', () => {
    expect(reminderVariantsFor('FREE', NOV_2026)).toContain('registration2027');
    // ePIN sales end on 15 January: nobody should get this letter too late to act on it.
    expect(reminderVariantsFor('FREE', new Date('2027-01-12T09:00:00Z'))).toContain('registration2027');
    expect(reminderVariantsFor('FREE', new Date('2027-01-13T09:00:00Z'))).not.toContain('registration2027');
    const later = new Date('2027-06-01T00:00:00Z');
    const options = reminderVariantsFor('FREE', later);
    expect(options).not.toContain('registration2027');
    expect(options).not.toContain('topScorer');
    expect(options.length).toBeGreaterThan(0);
  });
});

describe('pickNextLetter', () => {
  const JAN_2027 = new Date('2027-01-04T09:00:00Z');

  it('goes through every letter once, then has nothing left to send', () => {
    for (const plan of ['FREE', 'PREMIUM'] as const) {
      const received = new Set<string>();
      const available = reminderVariantsFor(plan, JAN_2027);
      for (let i = 0; i < available.length; i++) {
        const next = pickNextLetter('cm1abc', plan, received, JAN_2027);
        expect(next).not.toBeNull();
        expect(received.has(next!)).toBe(false);
        received.add(next!);
      }
      expect([...received].sort()).toEqual([...available].sort());
      expect(pickNextLetter('cm1abc', plan, received, JAN_2027)).toBeNull();
    }
  });

  it('sends the letter that expires soonest first', () => {
    expect(pickNextLetter('u', 'FREE', new Set(), JAN_2027)).toBe('registration2027');
    expect(pickNextLetter('u', 'FREE', new Set(['registration2027']), JAN_2027)).toBe('studyPlan');
  });

  it('gives different students different undated letters', () => {
    const dated = new Set(['registration2027', 'studyPlan', 'english', 'topScorer']);
    const picks = new Set(Array.from({ length: 50 }, (_, i) => pickNextLetter(`user-${i}`, 'FREE', dated, JAN_2027)));
    expect(picks.size).toBeGreaterThan(1);
  });

  it('sends the mock and exam letters only around their dates', () => {
    const on = (day: string) => reminderVariantsFor('FREE', new Date(`${day}T09:00:00Z`));
    expect(on('2027-01-24')).not.toContain('mockDay');
    expect(on('2027-02-19')).toContain('mockDay');
    expect(on('2027-02-20')).not.toContain('mockDay');
    expect(on('2027-02-28')).not.toContain('examWeek');
    expect(on('2027-03-13')).toContain('examWeek');
    expect(on('2027-03-14')).not.toContain('examWeek');
  });
});

describe('reminderEmail', () => {
  it('renders every letter with the name, the unsubscribe link and an inbox preview', () => {
    for (const variant of ALL_REMINDER_VARIANTS) {
      const { subject, html } = reminderEmail(variant, 'Ada Obi', 'https://x.test/unsub?t=1');
      expect(subject.length).toBeGreaterThan(10);
      expect(html).toContain('Hi Ada,');
      expect(html).toContain('https://x.test/unsub?t=1');
      expect(html).toContain('display:none');
      expect(html).toContain('/api/email/logo.png');
    }
  });

  it('adds the blog block only when there are posts, and escapes their text', () => {
    const without = reminderEmail('howToStudy', null, 'u');
    expect(without.html).not.toContain('From the Acadmate blog');

    const { html } = reminderEmail('howToStudy', null, 'u', [
      { slug: 'scholarships 2027', title: '<b>Scholarships</b>', excerpt: 'x'.repeat(300) },
    ]);
    expect(html).toContain('From the Acadmate blog');
    expect(html).toContain('/blog/scholarships%202027');
    expect(html).toContain('&lt;b&gt;Scholarships&lt;/b&gt;');
    expect(html).not.toContain('x'.repeat(200));
  });
});
