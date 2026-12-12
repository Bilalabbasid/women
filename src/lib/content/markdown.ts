import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import rehypeSlug from 'rehype-slug';
import rehypeStringify from 'rehype-stringify';
import { visit, SKIP } from 'unist-util-visit';
import { toString as hastToString } from 'hast-util-to-string';
import type { Root as MdRoot, Text as MdText, PhrasingContent } from 'mdast';
import type { Root as HRoot, Element } from 'hast';
import { requireGrade } from '../grades/registry';
import { GRADE_LABELS } from '../grades/labels';

/**
 * Markdown → HTML on the server. No raw HTML is allowed in content
 * (remark-rehype drops it), so pages cannot smuggle in scripts or tracking.
 *
 * Content conventions:
 *  - Citations: `[@source-id]` marks which sentence a source backs, but
 *    renders nothing inline (owner decision, 2026-11-06) — it only adds that
 *    source to the References list at the end of the page, in first-use
 *    order. `[@id-1; @id-2]` in one bracket adds both.
 *  - Urgent sections: `:::urgent` … `:::` → <aside data-urgent>.
 *  - Doctor questions: `:::questions` … `:::` → a list with copy and print controls.
 *  - Tools: `::tool{id="symptoms-checklist"}` → an interactive island rendered in place.
 *  - Sources list: `::sources-list` → a live, read-only listing of every source
 *    in content/_sources/sources.yaml, read fresh at request time (never
 *    hand-copied into a page, so it can't drift from the real registry).
 *  - Internal links to pages that aren't in this build (drafts) render as
 *    plain text, so published pages never link to drafts.
 *  - Images: `![alt](/images/articles/<page>/<name>.webp "caption")` on its own line
 *    becomes a <figure> with a fixed 1600x900 size (no layout shift), lazy loading
 *    and an optional caption. Only local .webp files under /images/articles/ with alt
 *    text are kept; anything else is dropped (validate:source reports it).
 *  - External links get rel="noopener" and are followed. The site carries no
 *    affiliate, sponsored or tracked links (scripts/validate-free.ts).
 */

export interface RenderOptions {
  /** Site paths that exist in this build (with trailing slash). */
  knownPaths: Set<string>;
  /** Code-defined routes that are always valid link targets (for example /tools/). */
  staticPaths?: Set<string>;
  /** Extra rule for always-valid targets (for example anything under /app/). */
  isAlwaysValid?: (path: string) => boolean;
}

export interface LinkRecord {
  href: string;
  text: string;
  internal: boolean;
  inUrgent: boolean;
  /** Internal link dropped because the target isn't in this build. */
  dropped: boolean;
}

export interface RenderResult {
  html: string;
  headings: Array<{ depth: 2 | 3; id: string; text: string }>;
  /** Source IDs in order of first citation. */
  citations: string[];
  links: LinkRecord[];
  hasH1: boolean;
  urgentSections: number;
  questionLists: number;
  /** Plain text of the body, for search and phrase checks. */
  text: string;
  /** Article images kept in the page, in order. */
  images: ArticleImage[];
}

export interface ArticleImage {
  src: string;
  alt: string;
}

/** Article images are local WebP files under /images/articles/, drawn at 16:9. */
export const ARTICLE_IMAGE_RE = /^\/images\/articles\/[a-z0-9-]+\/[a-z0-9-]+\.webp$/;
export const ARTICLE_IMAGE_SIZE = { width: 1600, height: 900 } as const;

/**
 * Turns a paragraph holding only an image into <figure>, gives every kept image a
 * fixed size and lazy loading, and drops images that aren't local article WebPs
 * or have no alt text.
 */
function rehypeArticleImages(images: ArticleImage[]) {
  return () => (tree: HRoot) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      if (node.tagName !== 'img' || !parent || index === undefined) return;
      const src = String(node.properties?.src ?? '');
      const alt = String(node.properties?.alt ?? '').trim();
      if (!ARTICLE_IMAGE_RE.test(src) || !alt) {
        (parent as Element).children.splice(index, 1);
        return [SKIP, index];
      }
      const caption = node.properties?.title ? String(node.properties.title).trim() : '';
      node.properties = {
        src,
        alt,
        width: ARTICLE_IMAGE_SIZE.width,
        height: ARTICLE_IMAGE_SIZE.height,
        loading: 'lazy',
        decoding: 'async',
      };
      images.push({ src, alt });
      const p = parent as Element;
      const alone =
        p.type === 'element' &&
        p.tagName === 'p' &&
        p.children.every((c) => c === node || (c.type === 'text' && !c.value.trim()));
      if (alone) {
        p.tagName = 'figure';
        p.properties = { className: ['article-figure'] };
        p.children = [node];
        if (caption) p.children.push({ type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: caption }] });
      }
      return SKIP;
    });
  };
}

/** Interactive tools that content pages may embed with ::tool{id="..."}. */
export const TOOL_ISLAND_IDS = [
  'symptoms-checklist',
  'stage-guide',
  'does-it-work-checker',
  'treatment-questions',
  '12-month-counter',
  'menopause-age-calculator',
  'hrt-prepayment-certificate-calculator',
];

export type ContentIslandPart =
  | { type: 'html'; html: string }
  | { type: 'tool'; tool: string }
  | { type: 'sources-list' };

/** Splits rendered HTML around tool and sources-list placeholders. */
export function splitContentIslands(html: string): ContentIslandPart[] {
  const parts: ContentIslandPart[] = [];
  let last = 0;
  const re = /<div data-(tool)="([a-z0-9-]+)"><\/div>|<div data-sources-list="true"><\/div>/g;
  for (const m of html.matchAll(re)) {
    if (m.index! > last) parts.push({ type: 'html', html: html.slice(last, m.index) });
    if (m[1] === 'tool') parts.push({ type: 'tool', tool: m[2] });
    else parts.push({ type: 'sources-list' });
    last = m.index! + m[0].length;
  }
  if (last < html.length) parts.push({ type: 'html', html: html.slice(last) });
  return parts;
}

/** Splits rendered HTML around tool placeholders so a page can render the islands in place. */
export function splitToolIslands(html: string): Array<{ html: string } | { tool: string }> {
  const parts: Array<{ html: string } | { tool: string }> = [];
  let last = 0;
  for (const m of html.matchAll(/<div data-tool="([a-z0-9-]+)"><\/div>/g)) {
    if (m.index! > last) parts.push({ html: html.slice(last, m.index) });
    parts.push({ tool: m[1] });
    last = m.index! + m[0].length;
  }
  if (last < html.length) parts.push({ html: html.slice(last) });
  return parts;
}

const CITE_ID = `[a-z0-9]+(?:-[a-z0-9]+)*`;
// One bracket may hold one or more @id refs, separated by `;` — e.g. `[@a]` or `[@a; @b; @c]`.
// Several sources may be separated by ";" (Pandoc style) or ",": both are common in drafts.
const CITE_RE = new RegExp(`\\[@${CITE_ID}(?:\\s*[;,]\\s*@${CITE_ID})*\\]`, 'g');
const CITE_ID_RE = new RegExp(`@(${CITE_ID})`, 'g');

/**
 * Citations are collected for the end References list only — no inline
 * [1]/[2] marker is rendered in the body (owner decision, 2026-11-06, see
 * DECISIONS.md). Reading a page shouldn't feel like reading a paper; the
 * `[@id]`/`[@id-1; @id-2]` markers still mark exactly which source backs
 * which sentence in the source file, but readers only see that at the
 * bottom, as a linked, numbered list — the same sources, same order of
 * first use, just not interrupting the prose.
 */
function remarkCitations(citations: string[]) {
  return () => (tree: MdRoot) => {
    visit(tree, 'text', (node: MdText, index, parent) => {
      if (!parent || index === undefined || !CITE_RE.test(node.value)) return;
      CITE_RE.lastIndex = 0;
      const out: PhrasingContent[] = [];
      let last = 0;
      for (const m of node.value.matchAll(CITE_RE)) {
        // Swallow one preceding space so "...fact [@id]." becomes "...fact.",
        // not "...fact .", once the bracket itself is removed.
        let start = m.index!;
        if (start > last && node.value[start - 1] === ' ') start -= 1;
        if (start > last) out.push({ type: 'text', value: node.value.slice(last, start) });
        for (const idMatch of m[0].matchAll(CITE_ID_RE)) {
          const id = idMatch[1];
          if (!citations.includes(id)) citations.push(id);
        }
        last = m.index! + m[0].length;
      }
      if (last < node.value.length) out.push({ type: 'text', value: node.value.slice(last) });
      parent.children.splice(index, 1, ...out);
      return [SKIP, index + out.length];
    });
  };
}

function remarkDirectivesToHtml() {
  return (tree: MdRoot) => {
    visit(tree, (node, index, parent) => {
      if (node.type === 'textDirective' && parent && index !== undefined) {
        const d = node as unknown as { name: string; attributes?: Record<string, string>; children?: Array<{ value?: string }> };
        // :grade{id="..."} renders the grade from the one grade registry (content/_grades/grades.json),
        // so a treatment can't be typed as "Strong" on one page and "Moderate" on another.
        if (d.name === 'grade') {
          const entry = requireGrade(d.attributes?.id ?? '');
          (parent.children as unknown[]).splice(index, 1, {
            type: 'emphasis',
            data: {
              hName: 'span',
              hProperties: { className: ['grade', `grade-${entry.grade}`], dataGradeId: entry.id },
            },
            children: [{ type: 'text', value: GRADE_LABELS[entry.grade] }],
          });
          return;
        }
        // Prose like "ratio 1:example" is parsed as a text directive; put the original text back.
        const inner = (d.children ?? []).map((c) => c.value ?? '').join('');
        (parent.children as unknown[]).splice(index, 1, { type: 'text', value: `:${d.name}${inner ? `[${inner}]` : ''}` });
        return;
      }
      if (node.type === 'leafDirective') {
        const d = node as unknown as { name: string; attributes?: Record<string, string>; data?: Record<string, unknown> };
        if (d.name === 'tool') {
          const id = d.attributes?.id ?? '';
          if (!TOOL_ISLAND_IDS.includes(id)) throw new Error(`Unknown tool "${id}" (allowed: ${TOOL_ISLAND_IDS.join(', ')})`);
          const data = (d.data ??= {});
          data.hName = 'div';
          data.hProperties = { 'data-tool': id };
          return;
        }
        if (d.name === 'sources-list') {
          const data = (d.data ??= {});
          data.hName = 'div';
          data.hProperties = { 'data-sources-list': 'true' };
          return;
        }
        throw new Error(`Unknown content directive "::${d.name}" (allowed: ::tool, ::sources-list)`);
      }
      if (node.type !== 'containerDirective') return;
      const d = node as unknown as { name: string; data?: Record<string, unknown> };
      const data = (d.data ??= {});
      if (d.name === 'urgent') {
        data.hName = 'aside';
        data.hProperties = { className: ['urgent'], 'data-urgent': 'true', role: 'note', 'aria-label': 'Urgent: when to get help now' };
      } else if (d.name === 'questions') {
        data.hName = 'div';
        data.hProperties = { className: ['doctor-questions'], 'data-questions': 'true' };
      } else if (d.name === 'note') {
        data.hName = 'aside';
        data.hProperties = { className: ['note'] };
      } else if (d.name === 'try') {
        // "Try tonight": a few safe, sourced self-care steps. Styled by .prose aside.try.
        data.hName = 'aside';
        data.hProperties = { className: ['try'], 'data-try': 'true', 'aria-label': 'Try tonight' };
      } else {
        throw new Error(`Unknown content directive ":::${d.name}" (allowed: urgent, questions, note, try)`);
      }
    });
  };
}

function rehypeLinksAndCollect(opts: RenderOptions, result: Omit<RenderResult, 'html' | 'text' | 'citations' | 'images'>) {
  return () => (tree: HRoot) => {
    visit(tree, 'element', (node: Element, index, parent) => {
      if (node.tagName === 'h1') result.hasH1 = true;
      if ((node.tagName === 'h2' || node.tagName === 'h3') && typeof node.properties?.id === 'string') {
        result.headings.push({ depth: node.tagName === 'h2' ? 2 : 3, id: node.properties.id, text: hastToString(node) });
      }
      if (isFlag(node, 'urgent')) result.urgentSections++;
      if (isFlag(node, 'questions')) result.questionLists++;

      if (node.tagName !== 'a' || typeof node.properties?.href !== 'string') return;
      const href = node.properties.href;
      if (href.startsWith('#')) return;

      const inUrgent = hasUrgentAncestor(tree, node);
      const text = hastToString(node);
      const internal = href.startsWith('/');

      if (internal) {
        const pathOnly = href.split('#')[0].split('?')[0];
        const exists = opts.knownPaths.has(pathOnly) || opts.staticPaths?.has(pathOnly) || opts.isAlwaysValid?.(pathOnly);
        result.links.push({ href, text, internal: true, inUrgent, dropped: !exists });
        if (!exists && parent && index !== undefined) {
          // Rule: never link a published page to a draft or missing page. Keep the words.
          parent.children.splice(index, 1, ...node.children);
          return [SKIP, index];
        }
        return;
      }
      node.properties.rel = ['noopener'];
      result.links.push({ href, text, internal: false, inUrgent, dropped: false });
    });
  };
}

const isElement = (n: unknown, tag?: string): n is Element =>
  !!n && (n as Element).type === 'element' && (!tag || (n as Element).tagName === tag);
const isBlankText = (n: unknown) => (n as { type?: string }).type === 'text' && !((n as { value: string }).value ?? '').trim();
const addClass = (el: Element, name: string) => {
  const current = el.properties.className;
  const list = Array.isArray(current) ? current.map(String) : current ? String(current).split(/\s+/) : [];
  if (!list.includes(name)) list.push(name);
  el.properties.className = list;
};

/** Placeholders the page splits the HTML at (splitContentIslands): a wrapper must never span one. */
function containsIsland(nodes: HRoot['children']): boolean {
  let found = false;
  for (const n of nodes) {
    if (!isElement(n)) continue;
    visit(n, 'element', (el: Element) => {
      const p = el.properties ?? {};
      if (p.dataTool !== undefined || p['data-tool'] !== undefined || p.dataSourcesList !== undefined || p['data-sources-list'] !== undefined) found = true;
    });
  }
  return found;
}

/**
 * Structure for styling the article body (src/app/article.css), without changing any words:
 *  - each H2 and what follows it, up to the next H2, is wrapped in <section class="prose-section">
 *    (unless it holds a tool or the references placeholder);
 *  - a bullet list whose every item starts with a bold label ("**Efficacy**: ...") gets
 *    ul.kv-list / li.kv, and the colon after the label is dropped (the label is set apart instead);
 *  - table body cells get data-label with their column heading, so tables can stack on phones.
 */
function rehypeArticleStructure() {
  return () => (tree: HRoot) => {
    visit(tree, 'element', (ul: Element) => {
      if (ul.tagName !== 'ul') return;
      const items = ul.children.filter((c): c is Element => isElement(c, 'li'));
      if (items.length === 0) return;
      const labelOf = (li: Element) => li.children.find((c) => !isBlankText(c));
      if (!items.every((li) => isElement(labelOf(li), 'strong'))) return;
      addClass(ul, 'kv-list');
      for (const li of items) {
        addClass(li, 'kv');
        const at = li.children.indexOf(labelOf(li) as Element);
        const next = li.children[at + 1] as { type?: string; value?: string } | undefined;
        if (next?.type === 'text' && typeof next.value === 'string') next.value = next.value.replace(/^\s*:\s*/, ' ');
      }
    });

    visit(tree, 'element', (table: Element) => {
      if (table.tagName !== 'table') return;
      const thead = table.children.find((c): c is Element => isElement(c, 'thead'));
      const headRow = thead?.children.find((c): c is Element => isElement(c, 'tr'));
      const labels = headRow ? headRow.children.filter((c): c is Element => isElement(c, 'th')).map((th) => hastToString(th).trim()) : [];
      const tbody = table.children.find((c): c is Element => isElement(c, 'tbody'));
      if (!tbody || labels.length === 0) return;
      for (const tr of tbody.children) {
        if (!isElement(tr, 'tr')) continue;
        tr.children.filter((c): c is Element => isElement(c, 'td')).forEach((td, i) => {
          if (labels[i]) td.properties.dataLabel = labels[i];
        });
      }
    });

    const out: HRoot['children'] = [];
    let group: HRoot['children'] | null = null;
    const flush = () => {
      if (!group) return;
      if (containsIsland(group)) out.push(...group);
      else out.push({ type: 'element', tagName: 'section', properties: { className: ['prose-section'] }, children: group as Element['children'] });
      group = null;
    };
    for (const node of tree.children) {
      if (isElement(node, 'h2')) {
        flush();
        group = [node];
      } else if (group) group.push(node);
      else out.push(node);
    }
    flush();
    tree.children = out;
  };
}

/** hast may keep data attributes as `data-x` or camelCase `dataX`, depending on the source. */
function isFlag(node: Element, name: 'urgent' | 'questions'): boolean {
  const props = node.properties ?? {};
  const camel = `data${name[0].toUpperCase()}${name.slice(1)}`;
  return props[`data-${name}`] === 'true' || props[camel] === 'true' || props[camel] === true;
}

function hasUrgentAncestor(tree: HRoot, target: Element): boolean {
  let found = false;
  visit(tree, 'element', (node: Element) => {
    if (found || !isFlag(node, 'urgent')) return;
    visit(node, 'element', (child: Element) => {
      if (child === target) found = true;
    });
  });
  return found;
}

export function renderMarkdown(markdown: string, opts: RenderOptions): RenderResult {
  const citations: string[] = [];
  const partial = { headings: [], links: [], hasH1: false, urgentSections: 0, questionLists: 0 } as Omit<
    RenderResult,
    'html' | 'text' | 'citations' | 'images'
  >;
  const images: ArticleImage[] = [];

  // Strip HTML comments.
  const preprocessed = markdown.replace(/<!--[\s\S]*?-->/g, '');

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkDirective)
    .use(remarkDirectivesToHtml)
    .use(remarkCitations(citations))
    .use(remarkRehype)
    .use(rehypeSlug)
    .use(rehypeLinksAndCollect(opts, partial))
    .use(rehypeArticleImages(images))
    .use(rehypeArticleStructure())
    .use(rehypeStringify);

  // Tables scroll sideways inside a focusable region, so they stay usable by keyboard on phones.
  // Each region gets its own number: landmarks on one page need distinct names.
  let tableNo = 0;
  const html = String(processor.processSync(preprocessed))
    .replace(
      /<table>/g,
      () => `<div class="table-wrap" role="region" aria-label="Table ${++tableNo}, scrolls sideways" tabindex="0"><table>`,
    )
    .replace(/<\/table>/g, '</table></div>');
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  return { ...partial, html, text, citations, images };
}
