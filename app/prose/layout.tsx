import { AppShell, APP_METADATA } from "@/app/components/AppShell";

export const metadata = { ...APP_METADATA, title: "Set novels" };

export default function ProseLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
