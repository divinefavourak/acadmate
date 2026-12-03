import { describe, expect, it } from '@jest/globals';
import { markdownToEmailHtml, renderCampaignEmail } from './campaign-email';
import { isWithinSendingHours } from './email-campaigns.service';

const UNSUB = 'https://api.example/api/email/unsubscribe?u=1&t=abc';

describe('markdownToEmailHtml', () => {
  it('styles every element inline, since email clients drop <style>', () => {
    const html = markdownToEmailHtml('## Heading\n\nSome **bold** text with a [link](https://acadmate.com.ng).\n\n- one\n- two');
    expect(html).toContain('<h2 style="');
    expect(html).toContain('<p style="');
    expect(html).toContain('<a href="https://acadmate.com.ng" style="color:#0874d4');
    expect(html).toContain('<ul style="');
    expect(html).toContain('<li style="');
    expect(html).toContain('<strong>bold</strong>');
  });

  it('puts tables in a sideways-scrolling box', () => {
    const html = markdownToEmailHtml('| A | B |\n|---|:-:|\n| 1 | 2 |');
    expect(html).toMatch(/^<div style="overflow-x:auto[^"]*"><table style="/);
    expect(html).toContain('</table></div>');
    expect(html).toContain('<thead>');
    // A centred column keeps its alignment instead of the default left.
    expect(html).toMatch(/<td align="center" style="(?![^"]*text-align:left)/);
  });

  it('shows raw HTML as text instead of passing it through', () => {
    const html = markdownToEmailHtml('Hello <script>alert(1)</script>\n\n<div onclick="x">block</div>');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<div onclick');
    expect(html).toContain('&lt;script&gt;');
  });

  it('turns a single line break into <br>, the way people write emails', () => {
    expect(markdownToEmailHtml('line one\nline two')).toContain('line one<br>line two');
  });
});

describe('renderCampaignEmail', () => {
  const content = {
    subject: 'Big news, {{first_name}}',
    preheader: 'For {{ first_name }}',
    body: 'Hi {{first_name}},\n\nRead this.',
  };

  it('fills in the first name everywhere it is asked for', () => {
    const { subject, html } = renderCampaignEmail(content, 'Ada Obi', UNSUB);
    expect(subject).toBe('Big news, Ada');
    expect(html).toContain('Hi Ada,');
    expect(html).toContain('For Ada');
    expect(html).not.toContain('first_name');
  });

  it('falls back to "there" and escapes names', () => {
    expect(renderCampaignEmail(content, null, UNSUB).html).toContain('Hi there,');
    expect(renderCampaignEmail(content, '<b>Eve</b>', UNSUB).html).toContain('Hi &lt;b&gt;Eve&lt;/b&gt;,');
  });

  it('carries the unsubscribe link in the footer', () => {
    expect(renderCampaignEmail(content, 'Ada', UNSUB).html).toContain('href="https://api.example/api/email/unsubscribe?u=1&amp;t=abc"');
  });

  it('adds a card for the blog post, and drops a non-http cover image', () => {
    const post = {
      slug: 'post-utme-guide',
      title: 'Post-UTME <guide>',
      excerpt: 'All of it.',
      coverImageUrl: 'javascript:alert(1)',
      category: 'SCHOOL_NEWS',
    };
    const { html } = renderCampaignEmail({ ...content, body: '', post }, 'Ada', UNSUB);
    expect(html).toContain('/blog/post-utme-guide');
    expect(html).toContain('Post-UTME &lt;guide&gt;');
    expect(html).toContain('School News');
    expect(html).toContain('Read the full post');
    expect(html).not.toContain('javascript:');
  });
});

describe('isWithinSendingHours', () => {
  it('sends from 07:00 to 21:00 Lagos time (UTC+1)', () => {
    expect(isWithinSendingHours(new Date('2026-12-03T05:59:00Z'))).toBe(false); // 06:59 Lagos
    expect(isWithinSendingHours(new Date('2026-12-03T06:00:00Z'))).toBe(true); // 07:00
    expect(isWithinSendingHours(new Date('2026-12-03T19:59:00Z'))).toBe(true); // 20:59
    expect(isWithinSendingHours(new Date('2026-12-03T20:00:00Z'))).toBe(false); // 21:00
    expect(isWithinSendingHours(new Date('2026-12-03T23:30:00Z'))).toBe(false); // 00:30
  });
});
