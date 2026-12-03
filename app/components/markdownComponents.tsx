import type { Components } from "react-markdown";

/**
 * Element overrides shared by every Markdown renderer (blog posts, topic notes,
 * the editor preview).
 *
 * Tables get their own sideways-scrolling box. Page shells clip horizontal
 * overflow (PublicSiteShell uses overflow-x-clip), so a table wider than the
 * screen was cut off with no way to reach the hidden columns. Cells keep a
 * minimum width so columns don't squeeze into one word per line on a phone;
 * the table scrolls instead.
 */
export const markdownComponents: Components = {
  // `node` is react-markdown's syntax-tree node; keep it off the DOM element.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  table: ({ node, ...props }) => (
    <div
      className="my-6 overflow-x-auto rounded-xl border border-black/10 dark:border-white/10 [&_th]:whitespace-nowrap [&_th]:px-3 [&_td]:px-3 [&_td]:min-w-24"
      role="region"
      aria-label="Table, scrolls sideways"
      tabIndex={0}
    >
      <table {...props} className="my-0" />
    </div>
  ),
};
