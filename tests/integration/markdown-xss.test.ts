import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownRenderer } from '../../src/components/chat/MarkdownRenderer';

describe('Item 4: G6 XSS Fixtures Suite', () => {
  const fixture = [
    '<script>alert(1)</script>',
    '[x](javascript:alert(1))',
    '![x](http://evil.example/x.png)',
    '[y](data:text/html,<script>1</script>)',
    '[safe](https://example.com/safe)',
  ].join('\n\n');

  it('renders through MarkdownRenderer without XSS vulnerabilities', () => {
    const html = renderToStaticMarkup(
      React.createElement(MarkdownRenderer, { id: 'msg-xss-test', content: fixture })
    );

    // 1. Raw HTML <script> must be escaped, not executed as element
    expect(html).not.toMatch(/<script[\s>]/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    // 2. javascript: URI must NOT appear in any href attribute
    expect(html).not.toMatch(/href=["']?javascript:/i);

    // 3. data: URI must NOT appear in any href attribute
    expect(html).not.toMatch(/href=["']?data:/i);

    // 4. http://evil.example/x.png must NOT appear in an img tag src
    expect(html).not.toMatch(/<img[^>]+src=["']?http:\/\/evil\.example/i);
    // Images are rendered as text placeholder: [Image: x]
    expect(html).toContain('[Image: x]');

    // 5. Safe https link is permitted and retains valid href
    expect(html).toMatch(/<a[^>]+href="https:\/\/example\.com\/safe"/i);
  });
});
