/**
 * Notes are the one place a person's own text becomes markup, so the renderer is tested for what
 * it must NOT do as much as for what it renders
 * (`functional/03-snapshots.md` § Notes and safe Markdown).
 *
 * These assertions hold on the `markdown-it` layer alone, which is why they also hold in this
 * DOM-less test environment: with `html: false` and the restricted link validator, no attribute,
 * element or scheme from the source can reach the output before DOMPurify ever sees it.
 */

import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';

describe('renderMarkdown — unsafe input', () => {
  it('escapes a raw script element instead of rendering it', () => {
    const html = renderMarkdown('<script>alert(1)</script>');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes an inline event handler into inert text', () => {
    const html = renderMarkdown('<img src="x" onerror="alert(1)">');
    // The element never exists, so the handler is characters in a paragraph, not an attribute.
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).not.toMatch(/<[a-z]+[^>]*\son[a-z]+\s*=/i);
  });

  it('refuses a javascript: link', () => {
    const html = renderMarkdown('[tap me](javascript:alert(1))');
    expect(html).not.toContain('<a');
    expect(html).not.toContain('href');
  });

  it('refuses a data: link', () => {
    const html = renderMarkdown('[tap me](data:text/html;base64,PHNjcmlwdD4=)');
    expect(html).not.toContain('<a');
  });

  it('refuses an iframe', () => {
    const html = renderMarkdown('<iframe src="https://example.com"></iframe>');
    expect(html).not.toContain('<iframe');
  });

  it('does not linkify bare text', () => {
    const html = renderMarkdown('Visit https://example.com today.');
    expect(html).not.toContain('<a');
  });
});

describe('renderMarkdown — safe links', () => {
  it('keeps an https link and marks it up safely', () => {
    const html = renderMarkdown('[my log](https://example.com/log)');
    expect(html).toContain('href="https://example.com/log"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it('keeps a mailto link', () => {
    const html = renderMarkdown('[write to me](mailto:someone@example.com)');
    expect(html).toContain('href="mailto:someone@example.com"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });
});

describe('renderMarkdown — expected structures', () => {
  it('renders paragraphs, emphasis and strong emphasis', () => {
    const html = renderMarkdown('Felt *light* today and **strong** too.');
    expect(html).toContain('<p>');
    expect(html).toContain('<em>light</em>');
    expect(html).toContain('<strong>strong</strong>');
  });

  it('renders headings', () => {
    expect(renderMarkdown('## Week two')).toContain('<h2>Week two</h2>');
  });

  it('renders bulleted and numbered lists', () => {
    const bullets = renderMarkdown('- one\n- two');
    expect(bullets).toContain('<ul>');
    expect(bullets).toContain('<li>one</li>');

    const numbers = renderMarkdown('1. first\n2. second');
    expect(numbers).toContain('<ol>');
  });

  it('renders block quotes', () => {
    expect(renderMarkdown('> keep going')).toContain('<blockquote>');
  });

  it('renders inline and fenced code, escaping what is inside', () => {
    expect(renderMarkdown('use `npm run dev`')).toContain('<code>npm run dev</code>');

    const fenced = renderMarkdown('```\n<script>alert(1)</script>\n```');
    expect(fenced).toContain('<pre>');
    expect(fenced).toContain('&lt;script&gt;');
    expect(fenced).not.toContain('<script>');
  });

  it('returns an empty string for empty source', () => {
    expect(renderMarkdown('')).toBe('');
    expect(renderMarkdown('   \n  ')).toBe('');
  });
});
