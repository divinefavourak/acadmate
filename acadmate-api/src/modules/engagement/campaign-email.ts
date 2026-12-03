import { Marked } from 'marked';
import { button, escapeHtml, frontendUrl, layout } from '../auth/email-templates';

/**
 * HTML for the emails an admin writes in Admin → Emails. The admin writes
 * Markdown; this turns it into the same frame as the study letters, with inline
 * styles (email clients drop <style> blocks) and, optionally, a blog post card.
 */

/** Written anywhere in the subject or body, becomes the student's first name. */
export const FIRST_NAME_TAG = '{{first_name}}';
const FIRST_NAME_PATTERN = /\{\{\s*first_name\s*\}\}/gi;

export interface CampaignPost {
  slug: string;
  title: string;
  excerpt: string;
  coverImageUrl: string | null;
  category: string;
}

export interface CampaignContent {
  subject: string;
  preheader?: string | null;
  /** Markdown. */
  body: string;
  post?: CampaignPost | null;
}

// Inline styles per tag, matching the study letters.
const STYLES: Record<string, string> = {
  p: 'margin:0 0 16px',
  h1: 'margin:0 0 18px;font-size:24px;line-height:1.3;color:#0d1d2f',
  h2: 'margin:28px 0 10px;font-size:19px;line-height:1.35;color:#0d1d2f',
  h3: 'margin:22px 0 8px;font-size:17px;line-height:1.4;color:#0d1d2f',
  h4: 'margin:18px 0 8px;font-size:16px;color:#0d1d2f',
  h5: 'margin:18px 0 8px;font-size:15px;color:#0d1d2f',
  h6: 'margin:18px 0 8px;font-size:14px;color:#475569',
  ul: 'margin:0 0 18px;padding-left:22px',
  ol: 'margin:0 0 18px;padding-left:22px',
  li: 'margin-bottom:8px',
  blockquote: 'margin:0 0 18px;padding:4px 0 4px 16px;border-left:4px solid #16b985;color:#0d1d2f',
  a: 'color:#0874d4;font-weight:600',
  img: 'display:block;max-width:100%;height:auto;border:0;border-radius:8px;margin:0 0 16px',
  hr: 'border:none;border-top:1px solid #e2e8f0;margin:24px 0',
  table: 'border-collapse:collapse;width:100%;margin:0;font-size:14px;line-height:1.5',
  th: 'text-align:left;padding:8px 10px;border-bottom:2px solid #cbd5e1;background:#f8fafc;white-space:nowrap',
  td: 'text-align:left;padding:8px 10px;border-bottom:1px solid #e2e8f0;vertical-align:top',
  pre: 'margin:0 0 16px;padding:12px 14px;background:#f1f5f9;border-radius:8px;overflow-x:auto;font-size:13px',
  code: 'background:#f1f5f9;padding:1px 5px;border-radius:4px;font-size:14px',
};

// Opening tags marked emits. Alternation order matters only for prefixes, and
// each alternative must be followed by whitespace, "/" or ">", so <thead> is
// not taken for <th>, nor <pre> for <p>.
const STYLED_TAG = /<(p|h[1-6]|ul|ol|li|blockquote|a|img|hr|table|th|td|pre|code)(\s[^>]*?)?(\s*\/)?>/g;

// breaks: a single Enter starts a new line, the way people write emails.
const markdown = new Marked({ gfm: true, breaks: true, async: false });
// Raw HTML in the Markdown is shown as text, never passed through.
markdown.use({ renderer: { html: ({ text }) => escapeHtml(text) } });

/** Markdown to email-safe HTML: inline styles, and tables that scroll on phones. */
export function markdownToEmailHtml(source: string): string {
  const html = markdown.parse(source) as string;
  return html
    .replace(STYLED_TAG, (_m, tag: string, attrs = '', selfClose = '') => {
      let style = STYLES[tag];
      // A column alignment from the Markdown (|:--:|) wins over the default.
      if ((tag === 'th' || tag === 'td') && /\balign=/.test(attrs)) style = style.replace('text-align:left;', '');
      return `<${tag}${attrs} style="${style}"${selfClose}>`;
    })
    .replace(/<table /g, '<div style="overflow-x:auto;margin:0 0 18px"><table ')
    .replace(/<\/table>/g, '</table></div>');
}

/** "Ada Obi" → "Ada"; "there" when we have no name, so "Hi {{first_name}}," still reads. */
function plainFirstName(name: string | null | undefined): string {
  return name?.trim().split(/\s+/)[0] || 'there';
}

function categoryLabel(category: string): string {
  return category.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
}

/** Only http(s) images; anything else is dropped rather than put in an <img>. */
function safeImageUrl(url: string | null): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

function postCard(post: CampaignPost): string {
  const url = frontendUrl(`/blog/${encodeURIComponent(post.slug)}`);
  const cover = safeImageUrl(post.coverImageUrl);
  return `
    <div style="margin:28px 0 0;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
      ${
        cover
          ? `<a href="${url}"><img src="${escapeHtml(cover)}" alt="" width="552" style="display:block;width:100%;height:auto;border:0"></a>`
          : ''
      }
      <div style="padding:18px 20px">
        <p style="margin:0 0 6px;font-size:12px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#16b985">${escapeHtml(categoryLabel(post.category))}</p>
        <a href="${url}" style="color:#0d1d2f;font-size:19px;font-weight:800;line-height:1.35;text-decoration:none">${escapeHtml(post.title)}</a>
        <p style="margin:8px 0 18px;color:#475569;font-size:15px;line-height:1.55">${escapeHtml(post.excerpt)}</p>
        ${button(url, 'Read the full post')}
      </div>
    </div>`;
}

/** The finished email for one student. */
export function renderCampaignEmail(
  content: CampaignContent,
  name: string | null,
  unsubscribeLink: string,
): { subject: string; html: string } {
  const first = plainFirstName(name);
  const body = markdownToEmailHtml(content.body).replace(FIRST_NAME_PATTERN, escapeHtml(first));
  const card = content.post ? postCard(content.post) : '';
  const footer = `You’re getting this because you have an Acadmate account. <a href="${escapeHtml(unsubscribeLink)}" style="color:#64748b">Stop these emails</a>`;
  const preview = content.preheader?.replace(FIRST_NAME_PATTERN, first).trim();
  return {
    subject: content.subject.replace(FIRST_NAME_PATTERN, first).trim(),
    html: layout(body + card, footer, preview ? escapeHtml(preview) : ''),
  };
}
