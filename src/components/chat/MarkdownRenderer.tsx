// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Copy, Check } from 'lucide-react';
import { copyTextToClipboard } from '../../lib/clipboard';

interface MarkdownRendererProps {
  id: string;
  content: string;
  className?: string;
  compact?: boolean;
  variant?: 'user' | 'assistant';
  serif?: boolean;
  isStreaming?: boolean;
}

export function splitCompletedMarkdownBlocks(text: string): { completed: string[]; tail: string } {
  if (!text) return { completed: [], tail: '' };
  const lines = text.split('\n');
  const completed: string[] = [];
  let current: string[] = [];
  let inFence = false;
  let fenceChar = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trimStart();
    if (!inFence) {
      if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        inFence = true;
        fenceChar = trimmed.slice(0, 3);
      }
    } else if (trimmed.startsWith(fenceChar)) {
      inFence = false;
      fenceChar = '';
    }

    if (!inFence && line.trim() === '' && current.length > 0 && i < lines.length - 1) {
      const nextLine = lines[i + 1];
      const nextTrim = nextLine.trimStart();
      if (!/^([-*+]|\d+\.)\s/.test(nextTrim) && !/^\s{2,}/.test(nextLine) && !nextTrim.startsWith('|') && !nextTrim.startsWith('>')) {
        completed.push(current.join('\n'));
        current = [];
        continue;
      }
    }
    current.push(line);
  }

  return { completed, tail: current.join('\n') };
}

function extractTextContent(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextContent).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextContent(node.props.children);
  }
  return '';
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = React.memo(
  ({ id, content, className, compact, variant, serif, isStreaming }) => {
    const resolvedVariant: 'user' | 'assistant' = variant || (compact ? 'user' : 'assistant');
    const isUserStyle = resolvedVariant === 'user';

    const [throttledContent, setThrottledContent] = useState(content);
    const lastUpdateRef = useRef<number>(0);

    useEffect(() => {
      if (!isStreaming) {
        lastUpdateRef.current = Date.now();
        setThrottledContent(content);
        return;
      }
      const now = Date.now();
      const elapsed = now - lastUpdateRef.current;
      if (elapsed >= 50) {
        lastUpdateRef.current = now;
        setThrottledContent(content);
        return;
      }
      const timer = setTimeout(() => {
        lastUpdateRef.current = Date.now();
        setThrottledContent(content);
      }, 50 - elapsed);
      return () => clearTimeout(timer);
    }, [content, isStreaming]);

    const { completed, tail } = isStreaming
      ? splitCompletedMarkdownBlocks(throttledContent)
      : { completed: [] as string[], tail: throttledContent };

    return (
      <div
        data-md-ready="true"
        className={`md-body ${compact ? 'md-body--compact' : ''} ${
          isUserStyle ? 'md-body--user' : ''
        } ${className || ''}`}
        style={!isUserStyle && serif ? { fontFamily: 'Georgia, "Source Serif 4", serif' } : undefined}
      >
        {completed.map((block, idx) => (
          <MarkdownBlock key={`${id}_blk_${idx}`} text={block} isUserStyle={isUserStyle} />
        ))}
        {tail ? <MarkdownBlock key={`${id}_tail`} text={tail} isUserStyle={isUserStyle} /> : null}
      </div>
    );
  },
  (prev, next) =>
    prev.id === next.id &&
    prev.content === next.content &&
    prev.compact === next.compact &&
    prev.className === next.className &&
    prev.variant === next.variant &&
    prev.serif === next.serif &&
    prev.isStreaming === next.isStreaming
);

const MarkdownBlock: React.FC<{ text: string; isUserStyle: boolean }> = React.memo(
  ({ text, isUserStyle }) => (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p({ children }) {
          return <p>{children}</p>;
        },
        // C3: Code blocks with language label and Copy button
        pre({ children }) {
          return <>{children}</>;
        },
        code({ node, className, children, ...props }) {
          const rawText = extractTextContent(children);
          const isInline = !className && !rawText.includes('\n');
          const match = /language-([a-zA-Z0-9_+-]+)/.exec(className || '');
          const lang = match ? match[1] : '';

          if (isInline) {
            return (
              <code
                className="rounded-[6px] bg-elevated font-mono text-accent border border-divider"
                {...props}
              >
                {children}
              </code>
            );
          }

          return (
            <CodeBlock
              language={lang}
              value={rawText.replace(/\n$/, '')}
              nodes={children}
            />
          );
        },
        // C4: Links - allow http, https, mailto only. Click calls openExternalLink.
        a({ href, children }) {
          const safeHref = href || '';
          const isAllowed = /^https?:\/\//i.test(safeHref) || /^mailto:/i.test(safeHref);

          const handleClick = (e: React.MouseEvent) => {
            e.preventDefault();
            if (isAllowed && window.xlaude?.openExternalLink) {
              window.xlaude.openExternalLink(safeHref).catch(console.error);
            }
          };

          if (!isAllowed) {
            return <span className="text-muted underline">{children}</span>;
          }

          return (
            <a
              href={safeHref}
              onClick={handleClick}
              className="text-accent hover:underline cursor-pointer"
              rel="noreferrer noopener"
            >
              {children}
            </a>
          );
        },
        // C4: Images - show alt text only
        img({ alt }) {
          return (
            <span className="italic text-muted text-[11px] bg-elevated px-1.5 py-0.5 rounded-[4px] border border-divider">
              [Image: {alt || 'attachment'}]
            </span>
          );
        },
        // Style tables, lists, blockquotes, headings with scoped .md-body rules
        table({ children }) {
          return (
            <div className="md-table-wrap rounded-[8px] border border-divider bg-elevated/40">
              <table className="w-full text-left text-[13px] border-collapse">{children}</table>
            </div>
          );
        },
        th({ children }) {
          return (
            <th className="border-b border-divider bg-sidebar font-semibold text-primary">
              {children}
            </th>
          );
        },
        td({ children }) {
          return (
            <td className="border-b border-divider/50 text-primary/90">
              {children}
            </td>
          );
        },
        ul({ children }) {
          return <ul>{children}</ul>;
        },
        ol({ children }) {
          return <ol>{children}</ol>;
        },
        blockquote({ children }) {
          return <blockquote>{children}</blockquote>;
        },
        hr() {
          return <hr />;
        },
        h1({ children }) {
          return <h1>{children}</h1>;
        },
        h2({ children }) {
          return <h2>{children}</h2>;
        },
        h3({ children }) {
          return <h3>{children}</h3>;
        },
        h4({ children }) {
          return <h4>{children}</h4>;
        },
      }}
    >
      {text}
    </ReactMarkdown>
  ),
  (prev, next) => prev.text === next.text && prev.isUserStyle === next.isUserStyle
);

type HighlightLoaderModule = typeof import('../../lib/rehypeHighlightSubset');
let highlightModulePromise: Promise<HighlightLoaderModule> | null = null;
function loadHighlighter(): Promise<HighlightLoaderModule> {
  if (!highlightModulePromise) {
    highlightModulePromise = Promise.all([
      import('../../lib/rehypeHighlightSubset'),
      import('highlight.js/styles/github-dark.css'),
    ]).then(([mod]) => mod);
  }
  return highlightModulePromise;
}

function renderHastNodes(nodes: any[], keyPrefix: string): React.ReactNode[] {
  return nodes.map((node, i) => {
    if (!node) return null;
    if (node.type === 'text') return node.value;
    if (node.type === 'element') {
      const cls = Array.isArray(node.properties?.className)
        ? node.properties.className.join(' ')
        : typeof node.properties?.className === 'string'
          ? node.properties.className
          : undefined;
      return React.createElement(
        node.tagName || 'span',
        { key: `${keyPrefix}_${i}`, className: cls },
        Array.isArray(node.children) ? renderHastNodes(node.children, `${keyPrefix}_${i}`) : null
      );
    }
    return null;
  });
}

function CodeBlock({
  language,
  value,
  nodes,
}: {
  language: string;
  value: string;
  nodes?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const [highlighted, setHighlighted] = useState<React.ReactNode[] | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!language || !value) {
      setHighlighted(null);
      return;
    }
    let cancelled = false;
    void loadHighlighter()
      .then((mod) => {
        if (cancelled) return;
        const hast = mod.highlightToHast(language, value);
        setHighlighted(hast ? renderHastNodes(hast, 'hl') : null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [language, value]);

  const handleCopy = async () => {
    const success = await copyTextToClipboard(value);
    if (success) {
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="md-code-block rounded-[8px] border border-divider bg-[var(--bg-code)] overflow-hidden shadow-sm font-sans">
      <div className="flex items-center justify-between px-3 py-1.5 bg-sidebar border-b border-divider text-[11px]">
        <span className="font-mono text-muted lowercase">{language || 'text'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center space-x-1 text-muted hover:text-primary transition-colors cursor-pointer"
          title="Copy code"
          aria-label={`Copy ${language || 'code'} snippet`}
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-success" />
              <span className="text-success text-[11px]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span className="text-[11px]">Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto font-mono text-[13px] leading-relaxed text-primary">
        <code className={language ? `hljs language-${language}` : undefined}>
          {highlighted ?? nodes ?? value}
        </code>
      </pre>
    </div>
  );
}
