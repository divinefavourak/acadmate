"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useNotifications } from "@/app/context/NotificationsContext";

/** The bell. `compact` is the icon in the phone header; otherwise it's a sidebar row. */
export default function NotificationLink({
  compact = false,
  collapsed = false,
}: {
  compact?: boolean;
  collapsed?: boolean;
}) {
  const { unread } = useNotifications();
  const active = usePathname() === "/dashboard/notifications";
  const iconOnly = compact || collapsed;

  const layout = compact
    ? "p-2"
    : `w-full px-4 py-3 font-medium ${collapsed ? "justify-center" : "gap-3"}`;
  const colour = active
    ? "bg-brand-500/10 text-brand-600 dark:text-brand-400"
    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50";

  return (
    <Link
      href="/dashboard/notifications"
      aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
      title={iconOnly ? "Notifications" : undefined}
      className={`flex items-center rounded-xl transition-colors ${layout} ${colour}`}
    >
      <span className="relative">
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute -right-2 -top-2 min-w-[18px] rounded-full bg-red-500 px-1 py-0.5 text-center text-[10px] font-bold leading-none text-white"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </span>
      {!iconOnly && "Notifications"}
    </Link>
  );
}
