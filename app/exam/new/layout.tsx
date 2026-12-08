import { AppShell, APP_METADATA } from "@/app/components/AppShell";

export const metadata = { ...APP_METADATA, title: "Start an exam" };

export default function NewExamLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
