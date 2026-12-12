/**
 * Lossless streaming HTML -> clean text converter built on `htmlparser2`.
 *
 * Handles:
 *  - Entity-encoded HTML payloads (common in Greenhouse's `content` field where
 *    tags arrive as `&lt;p&gt;...&lt;/p&gt;`)
 *  - Stripping `<script>`, `<style>`, `<noscript>`, `<template>`, and `<svg>`
 *  - Preserving paragraph, heading, bullet-list (`- `), and table-cell boundaries
 *  - Clean entity decoding (`&amp;`, `&nbsp;`, `&ndash;`, `&pound;`, `&euro;`, etc.)
 */

import { Parser } from 'htmlparser2';

const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'svg', 'head']);
const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tbody',
  'tfoot',
  'thead',
  'tr',
  'ul'
]);

const ENCODED_HTML_TAG_RE =
  /&lt;\/?(?:p|div|span|ul|ol|li|br|h[1-6]|strong|em|b|i|a|section|article|table|tr|td|th|blockquote)\b/i;
const RAW_HTML_TAG_RE =
  /<\/?(?:p|div|span|ul|ol|li|br|h[1-6]|strong|em|b|i|a|section|article|table|tr|td|th|blockquote)\b/i;

/**
 * Decode HTML entities in a string using `htmlparser2`'s streaming entity decoder
 * without invoking a DOM.
 *
 * @param {string} raw
 * @returns {string}
 */
export function decodeHtmlEntities(raw) {
  if (!raw || typeof raw !== 'string') return '';
  if (!raw.includes('&')) return raw;
  const parts = [];
  const parser = new Parser(
    {
      ontext(chunk) {
        parts.push(chunk);
      }
    },
    { decodeEntities: true, xmlMode: false }
  );
  // Escape literal `<` so raw tags aren't swallowed when we only want entity decoding.
  parser.write(raw.replace(/</g, '\u0000LT\u0000'));
  parser.end();
  return parts.join('').replace(/\u0000LT\u0000/g, '<');
}

/**
 * Convert HTML (including double-encoded Greenhouse HTML) into clean, readable plain text.
 *
 * @param {string | null | undefined} input
 * @param {{ maxLength?: number }} [options]
 * @returns {string | null}
 */
export function htmlToCleanText(input, { maxLength = 0 } = {}) {
  if (input === null || input === undefined) return null;
  let source = String(input);
  if (!source.trim()) return null;

  // Greenhouse frequently returns HTML-encoded HTML (`&lt;p&gt;...&lt;/p&gt;`).
  // Decode up to 2 layers if entity-encoded tags are detected without raw HTML tags.
  for (let pass = 0; pass < 2; pass += 1) {
    if (ENCODED_HTML_TAG_RE.test(source) && !RAW_HTML_TAG_RE.test(source)) {
      source = decodeHtmlEntities(source);
    } else {
      break;
    }
  }

  // Fast path: plain text with no HTML tags (still decode stray HTML entities).
  if (!source.includes('<') && !source.includes('>')) {
    const decoded = decodeHtmlEntities(source);
    return finalizeText(decoded, maxLength);
  }

  const out = [];
  let skipDepth = 0;
  let cellCountInRow = 0;

  const pushNewline = (double = false) => {
    const last = out.length > 0 ? out[out.length - 1] : '';
    if (!last) return;
    if (double) {
      if (!last.endsWith('\n\n')) {
        out.push(last.endsWith('\n') ? '\n' : '\n\n');
      }
    } else if (!last.endsWith('\n')) {
      out.push('\n');
    }
  };

  const parser = new Parser(
    {
      onopentag(name) {
        const tag = name.toLowerCase();
        if (SKIP_TAGS.has(tag)) {
          skipDepth += 1;
          return;
        }
        if (skipDepth > 0) return;

        if (tag === 'br') {
          out.push('\n');
        } else if (tag === 'li') {
          pushNewline(false);
          out.push('- ');
        } else if (tag === 'tr') {
          cellCountInRow = 0;
          pushNewline(false);
        } else if (tag === 'td' || tag === 'th') {
          if (cellCountInRow > 0) {
            out.push(' | ');
          }
          cellCountInRow += 1;
        } else if (tag === 'hr') {
          pushNewline(true);
        } else if (BLOCK_TAGS.has(tag)) {
          pushNewline(tag === 'p' || tag.startsWith('h'));
        }
      },
      ontext(text) {
        if (skipDepth > 0 || !text) return;
        out.push(text);
      },
      onclosetag(name) {
        const tag = name.toLowerCase();
        if (SKIP_TAGS.has(tag)) {
          skipDepth = Math.max(0, skipDepth - 1);
          return;
        }
        if (skipDepth > 0) return;

        if (tag === 'li' || tag === 'tr') {
          pushNewline(false);
        } else if (BLOCK_TAGS.has(tag)) {
          pushNewline(tag === 'p' || tag.startsWith('h') || tag === 'ul' || tag === 'ol');
        }
      }
    },
    { decodeEntities: true, lowerCaseTags: true }
  );

  parser.write(source);
  parser.end();

  return finalizeText(out.join(''), maxLength);
}

function finalizeText(raw, maxLength) {
  const cleaned = raw
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) return null;
  if (maxLength > 0 && cleaned.length > maxLength) {
    return `${cleaned.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`;
  }
  return cleaned;
}
