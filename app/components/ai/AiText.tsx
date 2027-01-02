import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

/** An AI answer. It can't add pictures or links, which could lead anywhere. */
export default function AiText({ text }: { text: string }) {
  return (
    <div className="prose prose-sm dark:prose-invert max-w-none break-words prose-p:my-2 prose-headings:text-base prose-headings:mt-3 prose-headings:mb-1 [&_.katex-display]:overflow-x-auto">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} disallowedElements={["img", "a"]} unwrapDisallowed>
        {text}
      </ReactMarkdown>
    </div>
  );
}
