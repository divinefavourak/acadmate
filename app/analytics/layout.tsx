import { AppShell, APP_METADATA } from "@/app/components/AppShell";

export const metadata = { ...APP_METADATA, title: "Analytics" };

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
