import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useEffect, useState } from 'react';

interface MarkdownPreviewProps {
  content: string;
}

export function MarkdownPreview({ content }: Readonly<MarkdownPreviewProps>) {
  const [html, setHtml] = useState('');

  useEffect(() => {
    let isCancelled = false;
    const renderMarkdown = async () => {
      const rendered = await marked(content || '*Start typing to see preview...*');
      if (!isCancelled) {
        setHtml(DOMPurify.sanitize(rendered));
      }
    };
    renderMarkdown();
    return () => {
      isCancelled = true;
    };
  }, [content]);

  return (
    <div 
      className="markdown-preview prose prose-sm max-w-none"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
