/**
 * Safe Markdown rendering for every note in the product
 * (`functional/03-snapshots.md` § Notes and safe Markdown).
 *
 * Two layers, both required:
 *
 * 1. One configured `markdown-it` with `html: false`, so raw HTML in the source is escaped rather
 *    than parsed, `linkify: false`, so nothing becomes a link the author did not write, and a
 *    link validator that accepts only `http`, `https` and `mailto`. Links get
 *    `rel="noopener noreferrer nofollow"`.
 * 2. DOMPurify over the result before any caller injects it, which is what catches anything the
 *    first layer might ever be talked into emitting.
 *
 * The stored Markdown source is what round-trips to the editor; this module only produces the
 * rendered view.
 *
 * DOMPurify needs a DOM. In the browser — the only place the app runs — layer 2 is always active.
 * In a DOM-less environment (unit tests, a bundler probe) `DOMPurify.isSupported` is false and the
 * module falls back to layer 1 alone, which is itself complete: with `html: false` no attribute,
 * element or scheme from the source can reach the output. It never falls back to unfiltered input.
 */

import createDOMPurify, { type Config as DOMPurifyConfig, type DOMPurify } from 'dompurify';
import MarkdownIt from 'markdown-it';

/** The only schemes a rendered link may point at. */
const SAFE_LINK = /^(?:https?:|mailto:)/i;

const SAFE_ATTRIBUTES = 'noopener noreferrer nofollow';

let renderer: MarkdownIt | null = null;

function createRenderer(): MarkdownIt {
  const md = new MarkdownIt({
    html: false,
    linkify: false,
    breaks: false,
    typographer: false,
  });

  // Replaces (never extends) the default validator: an unknown or unsafe scheme is not a link.
  md.validateLink = (url: string): boolean => SAFE_LINK.test(url.trim());

  const defaultLinkOpen =
    md.renderer.rules.link_open ??
    ((tokens, index, options, _env, self) => self.renderToken(tokens, index, options));

  md.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const token = tokens[index];
    if (token) token.attrSet('rel', SAFE_ATTRIBUTES);
    return defaultLinkOpen(tokens, index, options, env, self);
  };

  return md;
}

let sanitizer: DOMPurify | null | undefined;

function resolveSanitizer(): DOMPurify | null {
  if (sanitizer !== undefined) return sanitizer;

  // `isSupported` is false and `sanitize` is absent when the module found no `window`.
  if (createDOMPurify.isSupported && typeof createDOMPurify.sanitize === 'function') {
    sanitizer = createDOMPurify;
    return sanitizer;
  }

  // Without a browser `window`, the module's default export is the factory rather than a usable
  // instance; there is nothing to sanitize with.
  sanitizer = null;
  return sanitizer;
}

const SANITIZE_CONFIG: DOMPurifyConfig = {
  USE_PROFILES: { html: true },
  ALLOWED_URI_REGEXP: SAFE_LINK,
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed', 'svg', 'math'],
  FORBID_ATTR: ['style'],
  RETURN_TRUSTED_TYPE: false,
};

/**
 * Renders Markdown source to a sanitized HTML string.
 *
 * The result is the only value any caller may pass to `dangerouslySetInnerHTML`, and callers must
 * pass this function's output rather than their own concatenation of it.
 */
export function renderMarkdown(source: string): string {
  if (typeof source !== 'string' || source.trim() === '') return '';

  renderer ??= createRenderer();
  const html = renderer.render(source);

  const purify = resolveSanitizer();
  if (!purify) return html;
  return purify.sanitize(html, SANITIZE_CONFIG);
}
