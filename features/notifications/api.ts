import { apiClient } from "@/lib/api/client";
import { ensureToken } from "@/lib/api/auth";

export interface UserNotification {
  id: string;
  type: string;
  message: string;
  /** Same-site path. */
  url: string;
  readAt: string | null;
  createdAt: string;
}

export async function listNotifications() {
  await ensureToken();
  return apiClient<{ notifications: UserNotification[]; unreadCount: number }>("/api/notifications");
}

/** Runs in the background, so an expired session throws instead of redirecting. */
export async function getUnreadCount(): Promise<number> {
  await ensureToken();
  const { unreadCount } = await apiClient<{ unreadCount: number }>("/api/notifications/unread-count", {
    on401: "throw",
  });
  return unreadCount;
}

export function markAllRead() {
  return apiClient("/api/notifications/read-all", { method: "PATCH" });
}
