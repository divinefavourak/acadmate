import { AppShell, APP_METADATA } from "@/app/components/AppShell";

export const metadata = { ...APP_METADATA, title: "Study" };

export default function StudyLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
