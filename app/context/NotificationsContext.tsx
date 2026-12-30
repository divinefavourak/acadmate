"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { getUnreadCount } from "@/features/notifications/api";

const REFRESH_MS = 2 * 60_000;

interface NotificationsContextValue {
  unread: number;
  setUnread: (count: number) => void;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

/** One unread count for both bells (sidebar and phone header), so it's fetched once. */
export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const [unread, setUnread] = useState(0);
  const pathname = usePathname();
  // That page loads the list, marks it read and sets the count itself.
  const onListPage = pathname === "/dashboard/notifications";

  useEffect(() => {
    if (onListPage) return;
    let cancelled = false;
    const refresh = () => {
      if (document.hidden) return;
      getUnreadCount()
        .then((count) => {
          if (!cancelled) setUnread(count);
        })
        .catch(() => {
          // keep the last count; the next refresh tries again
        });
    };
    refresh();
    const interval = setInterval(refresh, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [pathname, onListPage]);

  const value = useMemo(() => ({ unread, setUnread }), [unread]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used inside NotificationsProvider");
  return ctx;
}
