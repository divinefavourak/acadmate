import type { Metadata } from "next";
import { ExamScreen } from "@/app/components/ExamScreen";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ExamScreen art>{children}</ExamScreen>;
}
