import Link from "next/link";
import type { Trouble } from "./tutor";

export default function TroubleNote({ trouble }: { trouble: Trouble }) {
  return (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      {trouble.text}{" "}
      {trouble.upgrade && <Link href="/dashboard/upgrade" className="font-semibold underline">Go Premium</Link>}
    </p>
  );
}
