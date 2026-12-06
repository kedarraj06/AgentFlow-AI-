"use client";

import React from "react";
import dynamic from "next/dynamic";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { ExternalLink, ImageOff } from "lucide-react";
import { sanitizeSafeHttpUrl } from "@/lib/richResponse";
import { CodeBlock } from "@/components/responses/CodeBlock";
import { ResponseErrorBoundary } from "@/components/responses/ResponseErrorBoundary";
import { cn } from "@/lib/utils";

const WorkflowDiagram = dynamic(
  () => import("@/components/responses/WorkflowDiagram").then((m) => m.WorkflowDiagram),
  {
    ssr: false,
    loading: () => (
      <div className="my-3 h-36 animate-pulse rounded-md border border-border bg-elevated" />
    ),
  }
);

// Strict sanitization schema allowing KaTeX math markup while stripping scripts, iframes, and event handlers
const SAFE_SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "math",
    "semantics",
    "mrow",
    "mi",
    "mo",
    "mn",
    "msup",
    "msub",
    "mfrac",
    "msqrt",
    "mtext",
    "annotation",
  ],
  attributes: {
    ...defaultSchema.attributes,
    span: [...(defaultSchema.attributes?.span ?? []), "className", "style"],
    div: [...(defaultSchema.attributes?.div ?? []), "className", "style"],
    code: [...(defaultSchema.attributes?.code ?? []), "className"],
    input: ["type", "checked", "disabled"],
    annotation: ["encoding"],
  },
};

function SafeMarkdownImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const [failed, setFailed] = React.useState(false);
  const safeSrc = typeof src === "string" ? sanitizeSafeHttpUrl(src) : null;

  if (!safeSrc || failed) {
    return (
      <span className="my-2 inline-flex items-center gap-2 rounded-sm border border-border bg-elevated px-3 py-2 text-xs text-secondary">
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{alt ? `Image unavailable: ${alt}` : "Image blocked or unavailable"}</span>
      </span>
    );
  }

  return (
    <figure className="my-4 overflow-hidden rounded-md border border-border bg-elevated">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={safeSrc}
        alt={alt || "Report visual"}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="max-h-96 w-full object-contain bg-surface"
      />
      {alt && (
        <figcaption className="border-t border-border px-3 py-1.5 text-xs text-secondary">
          {alt}
        </figcaption>
      )}
    </figure>
  );
}

export interface MarkdownRendererProps {
  content: string;
  className?: string;
}

export function MarkdownRenderer({ content, className }: MarkdownRendererProps) {
  if (!content || !content.trim()) {
    return null;
  }

  return (
    <div className={cn("af-prose max-w-none break-words", className)}>
      <ResponseErrorBoundary fallbackTitle="Formatted markdown fallback" fallbackText={content}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[[rehypeSanitize, SAFE_SANITIZE_SCHEMA], rehypeKatex]}
          components={{
            h1: ({ children }) => (
              <h1 className="mt-6 mb-3 text-2xl font-semibold tracking-tight text-foreground border-b border-border pb-2">
                {children}
              </h1>
            ),
            h2: ({ children }) => (
              <h2 className="mt-6 mb-2.5 text-xl font-semibold tracking-tight text-foreground">
                {children}
              </h2>
            ),
            h3: ({ children }) => (
              <h3 className="mt-5 mb-2 text-base font-semibold text-foreground">{children}</h3>
            ),
            h4: ({ children }) => (
              <h4 className="mt-4 mb-1.5 text-sm font-semibold text-foreground">{children}</h4>
            ),
            p: ({ children }) => <p className="my-2.5 text-foreground/95 leading-7">{children}</p>,
            strong: ({ children }) => (
              <strong className="font-semibold text-foreground">{children}</strong>
            ),
            em: ({ children }) => <em className="italic text-foreground/90">{children}</em>,
            ul: ({ className: ulClass, children }) => (
              <ul
                className={cn(
                  "my-2.5 space-y-1.5 pl-5",
                  ulClass?.includes("contains-task-list") ? "list-none pl-1" : "list-disc",
                  ulClass
                )}
              >
                {children}
              </ul>
            ),
            ol: ({ children }) => (
              <ol className="my-2.5 list-decimal space-y-1.5 pl-5">{children}</ol>
            ),
            li: ({ className: liClass, children }) => (
              <li className={cn("leading-7 text-foreground/95", liClass)}>{children}</li>
            ),
            input: ({ type, checked }) => {
              if (type === "checkbox") {
                return (
                  <input
                    type="checkbox"
                    checked={Boolean(checked)}
                    readOnly
                    aria-label="Checklist item"
                    className="mr-2 h-3.5 w-3.5 rounded border-border accent-primary align-middle"
                  />
                );
              }
              return null;
            },
            blockquote: ({ children }) => (
              <blockquote className="my-3 rounded-r-md border-l-4 border-primary bg-primary/5 px-4 py-2.5 text-sm text-foreground/90">
                {children}
              </blockquote>
            ),
            hr: () => <hr className="my-5 border-border" />,
            a: ({ href, children }) => {
              const safe = sanitizeSafeHttpUrl(href);
              if (!safe) {
                return <span className="text-secondary underline decoration-dotted">{children}</span>;
              }
              return (
                <a
                  href={safe}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2 hover:text-primary-hover"
                >
                  <span>{children}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              );
            },
            img: ({ src, alt }) => <SafeMarkdownImage src={src} alt={alt} />,
            table: ({ children }) => (
              <div className="my-4 overflow-x-auto rounded-md border border-border bg-surface">
                <table className="w-full border-collapse text-left text-sm">{children}</table>
              </div>
            ),
            thead: ({ children }) => (
              <thead className="border-b border-border bg-elevated text-xs font-semibold uppercase tracking-wider text-secondary">
                {children}
              </thead>
            ),
            tbody: ({ children }) => <tbody className="divide-y divide-border">{children}</tbody>,
            tr: ({ children }) => <tr className="hover:bg-hover/40">{children}</tr>,
            th: ({ children }) => <th className="px-3.5 py-2.5 text-left font-semibold">{children}</th>,
            td: ({ children }) => <td className="px-3.5 py-2.5 align-top text-foreground/95">{children}</td>,
            code: ({ className: codeClass, children }) => {
              const match = /language-([\w-]+)/.exec(codeClass || "");
              const rawText = String(children).replace(/\n$/, "");
              const isBlock = Boolean(match) || rawText.includes("\n");
              if (!isBlock) {
                return (
                  <code className="rounded-sm border border-border bg-elevated px-1.5 py-0.5 font-mono text-[0.82em] text-foreground">
                    {children}
                  </code>
                );
              }
              const lang = match?.[1]?.toLowerCase() ?? "text";
              if (lang === "mermaid") {
                return (
                  <WorkflowDiagram
                    diagram={{
                      type: "diagram",
                      title: "Workflow / Process Diagram",
                      diagram_type: "flowchart",
                      mermaid_code: rawText,
                      nodes: [],
                      edges: [],
                    }}
                  />
                );
              }
              return <CodeBlock code={rawText} language={lang} />;
            },
            pre: ({ children }) => <>{children}</>,
          }}
        >
          {content}
        </ReactMarkdown>
      </ResponseErrorBoundary>
    </div>
  );
}
