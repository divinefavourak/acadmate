import { AppShell, APP_METADATA } from "@/app/components/AppShell";

export const metadata = { ...APP_METADATA, title: "Flagged questions" };

export default function MyFlagsLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
