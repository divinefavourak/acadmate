"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Loader from "@/app/components/Loader";
import { useNotifications } from "@/app/context/NotificationsContext";
import { listNotifications, markAllRead, type UserNotification } from "@/features/notifications/api";
import { timeAgo } from "@/lib/timeAgo";

/** Opening the page marks everything read; new ones stay highlighted until you leave. */
export default function NotificationsPage() {
  const { setUnread } = useNotifications();
  const [notifications, setNotifications] = useState<UserNotification[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listNotifications()
      .then(async (data) => {
        if (cancelled) return;
        setNotifications(data.notifications);
        setUnread(data.unreadCount);
        if (data.unreadCount === 0) return;
        // If this fails they stay unread, which is harmless.
        await markAllRead().then(() => setUnread(0), () => undefined);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, setUnread]);

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Notifications</h1>

      {failed ? (
        <p role="alert" className="text-sm text-slate-600 dark:text-slate-400">
          Couldn’t load your notifications.{" "}
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
            className="font-medium text-brand-600 dark:text-brand-400 hover:underline"
          >
            Try again
          </button>
        </p>
      ) : !notifications ? (
        <Loader className="py-16" />
      ) : notifications.length === 0 ? (
        <div className="glass-panel rounded-2xl p-12 text-center">
          <p className="font-semibold">No notifications yet</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            When someone replies to your comment on the blog, you’ll see it here.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {notifications.map((n) => (
            <li key={n.id}>
              <Link
                href={n.url}
                className={`flex items-start justify-between gap-3 rounded-xl border p-4 transition-colors hover:border-brand-500/40 ${
                  n.readAt
                    ? "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/20"
                    : "border-brand-500/30 bg-brand-500/10"
                }`}
              >
                <span className="min-w-0">
                  <span className={`block break-words text-sm ${n.readAt ? "" : "font-semibold"}`}>{n.message}</span>
                  <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{timeAgo(n.createdAt)}</span>
                </span>
                {!n.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" title="New" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
