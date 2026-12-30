"use client";

import dynamic from "next/dynamic";

// The avatar drawings are heavy, so they load only when someone has one.
const UserAvatar = dynamic(() => import("@/app/components/UserAvatar"), { ssr: false });

const COLOURS = [
  "bg-brand-600 text-white",
  "bg-mint-700 text-white",
  "bg-amber-400 text-navy-900",
  "bg-rose-600 text-white",
  "bg-violet-600 text-white",
];

/** The person's cartoon avatar, or their initial on a colour that stays theirs. */
export function CommentAvatar({
  id,
  name,
  avatarConfig,
}: {
  id: string;
  name: string | null;
  avatarConfig: Record<string, unknown> | null | undefined;
}) {
  const colour = COLOURS[[...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % COLOURS.length];
  return (
    <span
      aria-hidden
      className={`flex h-10 w-10 shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-display text-lg font-bold ${colour}`}
    >
      {avatarConfig ? <UserAvatar avatarConfig={avatarConfig} name={name} size={40} /> : (name?.trim() || "?")[0].toUpperCase()}
    </span>
  );
}
