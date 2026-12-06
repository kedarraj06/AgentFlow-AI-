"use client";

import React, { useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark, oneLight } from "react-syntax-highlighter/dist/esm/styles/prism";
import { useTheme } from "@/components/providers";

export interface CodeBlockProps {
  code: string;
  language?: string;
  caption?: string | null;
}

export function CodeBlock({ code, language = "text", caption }: CodeBlockProps) {
  const { theme } = useTheme();
  const [copied, setCopied] = useState(false);

  const normalizedLang = (language || "text").toLowerCase().trim() || "text";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-md border border-border bg-elevated">
      <div className="flex items-center justify-between border-b border-border bg-surface px-3 py-1.5">
        <div className="flex items-center gap-2 text-xs text-secondary">
          <Terminal className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span className="font-mono uppercase tracking-wider">{normalizedLang}</span>
          {caption && <span className="text-secondary">· {caption}</span>}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copy code snippet"
          className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-xs font-medium text-secondary transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              <span className="text-success">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto text-xs">
        <SyntaxHighlighter
          language={normalizedLang}
          style={theme === "light" ? oneLight : oneDark}
          customStyle={{
            margin: 0,
            padding: "0.875rem 1rem",
            background: "transparent",
            fontSize: "0.78rem",
            lineHeight: 1.55,
            fontFamily: "var(--font-jetbrains-mono), ui-monospace, monospace",
          }}
          wrapLongLines={false}
        >
          {code}
        </SyntaxHighlighter>
      </div>
    </div>
  );
}
