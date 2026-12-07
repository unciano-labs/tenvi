'use client';

import React from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownMessageProps {
  content: string;
  isUser?: boolean;
}

export function MarkdownMessage({ content, isUser = false }: MarkdownMessageProps) {
  if (isUser) {
    return (
      <div className="font-medium text-[15px] leading-relaxed whitespace-pre-wrap">
        {content}
      </div>
    );
  }

  return (
    <div className="text-[15px] leading-relaxed text-foreground space-y-2 markdown-chat-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          p: ({ children }) => (
            <p className="mb-2.5 last:mb-0 leading-relaxed font-normal text-[15px] text-foreground">
              {children}
            </p>
          ),
          strong: ({ children }) => (
            <strong className="font-bold text-foreground">{children}</strong>
          ),
          em: ({ children }) => <em className="italic text-foreground/90">{children}</em>,
          ul: ({ children }) => (
            <ul className="list-disc pl-5 my-2.5 space-y-1.5 text-[15px] marker:text-muted-foreground">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-5 my-2.5 space-y-1.5 text-[15px] font-medium marker:text-muted-foreground">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          h1: ({ children }) => (
            <h1 className="text-base font-bold text-foreground mt-3 mb-1.5">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-sm font-bold text-muted-foreground mt-2.5 mb-1">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-sm font-semibold text-foreground mt-2 mb-1">{children}</h3>
          ),
          blockquote: ({ children }) => (
            <blockquote className="px-4 py-2.5 my-2.5 bg-primary/10 text-foreground rounded-xl italic text-sm">
              {children}
            </blockquote>
          ),
          pre: ({ children }: any) => (
            <pre className="bg-muted text-foreground p-3.5 rounded-xl font-mono text-[13px] my-2.5 overflow-x-auto">
              {children}
            </pre>
          ),
          code: ({ className, children }: any) => {
            const isBlock = /language-/.test(className || '') || String(children).includes('\n');
            if (!isBlock) {
              return (
                <code className="bg-muted text-foreground px-1.5 py-0.5 rounded-md font-mono text-[13px] font-semibold">
                  {children}
                </code>
              );
            }
            return <code className={className}>{children}</code>;
          },
          table: ({ children }) => (
            <div className="overflow-x-auto my-2.5 rounded-xl bg-card shadow-card">
              <table className="min-w-full text-[13px] text-left">{children}</table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-muted/80 text-foreground font-bold">{children}</thead>
          ),
          tbody: ({ children }) => (
            <tbody>{children}</tbody>
          ),
          tr: ({ children }) => (
            <tr className="hover:bg-muted/50 transition-colors">{children}</tr>
          ),
          th: ({ children }) => (
            <th className="p-2.5 font-bold text-foreground text-[13px]">{children}</th>
          ),
          td: ({ children }) => <td className="p-2.5 text-foreground/85">{children}</td>,
          hr: () => <div className="my-3 h-1 bg-muted/60 rounded-full" />,
          a: ({ href, children }) => {
            const url = href || '#';
            if (url.startsWith('/')) {
              return (
                <Link
                  href={url}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-lightprimary hover:bg-primary/15 text-primary text-[13px] font-semibold transition-colors"
                >
                  {children}
                </Link>
              );
            }
            return (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline font-semibold transition-colors"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
