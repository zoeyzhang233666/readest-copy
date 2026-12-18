/**
 * Content sanitization and copy statistics.
 *
 * Chapter content extracted from a book's XHTML may still contain inline
 * markup (ruby, images, links) that has no place in the text pasted into an
 * AI tool. `htmlToPlainText` reduces a DOM node or an HTML string to plain
 * text with paragraph breaks, dropping scripts, styles and other non-content
 * nodes. The extraction pipeline already works on the parsed DOM, so this is
 * a safety net for the raw-HTML fallback path and for unit tests.
 */

const SKIP_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'iframe',
  'object',
  'embed',
  'audio',
  'video',
  'canvas',
  'head',
  'title',
  'meta',
  'link',
]);

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'li',
  'blockquote',
  'dd',
  'dt',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'tr',
  'pre',
]);

export const isSkippedNode = (node: Node): boolean => {
  if (node.nodeType !== 1 /* ELEMENT_NODE */) return false;
  const element = node as Element;
  if (SKIP_TAGS.has(element.tagName.toLowerCase())) return true;
  const hidden = element.getAttribute('hidden');
  if (hidden !== null && hidden !== 'until-found') return true;
  const ariaHidden = element.getAttribute('aria-hidden');
  if (ariaHidden === 'true') return true;
  return false;
};

const isBlockNode = (node: Node): boolean =>
  node.nodeType === 1 /* ELEMENT_NODE */ && BLOCK_TAGS.has((node as Element).tagName.toLowerCase());

/**
 * Walk a DOM subtree in document order and serialize it to plain text with a
 * blank line between block-level elements. Inline elements contribute their
 * text directly (ruby annotations are skipped — they duplicate the base
 * text). Returns paragraphs separated by `\n\n`.
 */
export const domToPlainText = (root: Node, includeRoot = true): string => {
  const paragraphs: string[] = [];
  let current = '';

  const flush = () => {
    const text = current
      .replace(/[ \t ]+/gu, ' ')
      .replace(/ *\n */gu, '\n')
      .trim();
    if (text) paragraphs.push(text);
    current = '';
  };

  const walk = (node: Node): void => {
    if (isSkippedNode(node)) return;
    if (node.nodeType === 3 /* TEXT_NODE */) {
      current += node.textContent ?? '';
      return;
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) return;
    const element = node as Element;
    const tag = element.tagName.toLowerCase();
    if (tag === 'br') {
      current += '\n';
      return;
    }
    // Ruby base text lives in <rb>/<rt>; the fallback text is the element's
    // own text. Skipping <rt> avoids duplicating the annotated character.
    if (tag === 'rt' || tag === 'rp' || tag === 'annotation' || tag === 'annotation-xml') return;
    const isBlock = isBlockNode(element);
    if (isBlock) flush();
    for (let child = node.firstChild; child; child = child.nextSibling) {
      walk(child);
    }
    if (tag === 'td' || tag === 'th') current += ' | ';
    if (isBlock) flush();
  };

  if (includeRoot) {
    walk(root);
    flush();
  } else {
    for (let child = root.firstChild; child; child = child.nextSibling) {
      walk(child);
    }
    flush();
  }
  return paragraphs.join('\n\n');
};

/** Reduce an HTML string to plain text using the platform DOM parser. */
export const htmlToPlainText = (html: string): string => {
  if (!html) return '';
  // Node test environment (jsdom) and the browser both expose DOMParser.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return domToPlainText(doc.body);
};

