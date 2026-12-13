"use client";

import { memo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";

function CodeBlock({ children, ...props }: React.HTMLAttributes<HTMLPreElement>) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const child = Array.isArray(children) ? children[0] : children;
  const className = (child as { props?: { className?: string } })?.props?.className ?? "";
  const lang = /language-([\w-]+)/.exec(className)?.[1] ?? "text";
  return (
    <div className="not-prose my-3 overflow-hidden rounded-xl border border-border">
      <div className="flex items-center justify-between bg-[#152036] px-3 py-1.5 text-[11px] text-slate-300">
        <span className="font-mono">{lang}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-white/10"
          onClick={async () => {
            await navigator.clipboard.writeText(ref.current?.innerText ?? "");
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          aria-label="Copy code"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre ref={ref} {...props}>
        {children}
      </pre>
    </div>
  );
}

/** Expands citation markers like [2], [1, 3] or [2-4] into links the renderer turns into chips. */
export function linkCitations(content: string, max: number): string {
  if (!max) return content;
  return content.replace(/\[(\d{1,2}(?:\s*[-–,]\s*\d{1,2})*)\](?!\()/g, (whole, inner: string) => {
    const nums: number[] = [];
    for (const part of inner.split(",")) {
      const [a, b] = part.split(/[-–]/).map((s) => Number(s.trim()));
      if (b && b >= a && b - a < 20) for (let n = a; n <= b; n++) nums.push(n);
      else nums.push(a);
    }
    const valid = nums.filter((n) => n >= 1 && n <= max);
    if (!valid.length) return whole;
    return valid.map((n) => `[${n}](#cite-${n})`).join("");
  });
}

function MarkdownImpl({ content, sourceCount = 0, onCite }: { content: string; sourceCount?: number; onCite?: (n: number) => void }) {
  return (
    <div className="prose-chat">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={{
          pre: CodeBlock,
          a: ({ href, children }) => {
            const cite = href?.startsWith("#cite-") ? Number(href.slice(6)) : null;
            if (cite) {
              return (
                <button type="button" className="cite-chip" onClick={() => onCite?.(cite)} aria-label={`Show source ${cite}`} data-testid="citation">
                  {cite}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                {children}
              </a>
            );
          },
        }}
      >
        {linkCitations(content, sourceCount)}
      </ReactMarkdown>
    </div>
  );
}

/** react-markdown never renders raw HTML by default, so model output cannot inject markup or scripts. */
export const Markdown = memo(MarkdownImpl);
