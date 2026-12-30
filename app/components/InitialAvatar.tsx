/** A round badge with the first letter of a name. Used in the forum and blog comments. */
export function InitialAvatar({ name }: { name: string | null }) {
  return (
    <div className="flex-shrink-0 w-9 h-9 rounded-full bg-brand-100 dark:bg-brand-900/40 flex items-center justify-center text-brand-600 dark:text-brand-400 font-bold text-sm">
      {(name?.trim() || "?")[0].toUpperCase()}
    </div>
  );
}
