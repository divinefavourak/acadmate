export type EmailAudience = "ALL" | "FREE" | "PREMIUM";
export type EmailCampaignStatus = "DRAFT" | "SENDING" | "PAUSED" | "SENT" | "CANCELLED";

export interface RecipientCounts {
  PENDING: number;
  SENT: number;
  FAILED: number;
  SKIPPED: number;
}

export interface CampaignListItem {
  id: string;
  subject: string;
  audience: EmailAudience;
  status: EmailCampaignStatus;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  blogPost: { title: string } | null;
  counts: RecipientCounts;
}

export interface CampaignListResponse {
  campaigns: CampaignListItem[];
  dailyLimit: number;
  maxDailyLimit: number;
  sentLast24h: number;
  reminderDailyLimit: number;
  mailReady: boolean;
}

export interface CampaignDetail {
  id: string;
  subject: string;
  preheader: string | null;
  body: string;
  audience: EmailAudience;
  status: EmailCampaignStatus;
  blogPostId: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  blogPost: { id: string; slug: string; title: string } | null;
  counts: RecipientCounts;
}

/** What the composer edits and posts. */
export interface CampaignDraft {
  subject: string;
  preheader: string;
  body: string;
  audience: EmailAudience;
  blogPostId: string | null;
}

export const AUDIENCE_LABEL: Record<EmailAudience, string> = {
  ALL: "Every student",
  FREE: "Free students",
  PREMIUM: "Premium students",
};

export const STATUS_LABEL: Record<EmailCampaignStatus, string> = {
  DRAFT: "Draft",
  SENDING: "Sending",
  PAUSED: "Paused",
  SENT: "Sent",
  CANCELLED: "Stopped",
};

export const STATUS_CLASS: Record<EmailCampaignStatus, string> = {
  DRAFT: "bg-slate-500/15 text-slate-400",
  SENDING: "bg-brand-500/15 text-brand-400",
  PAUSED: "bg-amber-500/15 text-amber-400",
  SENT: "bg-emerald-500/15 text-emerald-400",
  CANCELLED: "bg-red-500/10 text-red-400",
};

export function totalRecipients(c: RecipientCounts) {
  return c.PENDING + c.SENT + c.FAILED + c.SKIPPED;
}

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
