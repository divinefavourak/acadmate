"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Loader from "@/app/components/Loader";
import EmailComposer from "../components/EmailComposer";

/** ?post=<id> starts the email with that blog post attached (from Admin → Blog). */
function NewEmail() {
  const postId = useSearchParams().get("post");
  return <EmailComposer initialPostId={postId} />;
}

export default function AdminNewEmailPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">New email</h1>
        <p className="text-slate-400 mt-1">
          Write to students directly, or send them a blog post. It goes out in batches within your daily limit.
        </p>
      </div>
      <Suspense fallback={<Loader className="py-24" />}>
        <NewEmail />
      </Suspense>
    </div>
  );
}
