/** @vitest-environment node */
import { describe, it, expect } from 'vitest';
import { renderMarkdown } from '@/lib/content/markdown';

const known = new Set(['/symptoms/hot-flashes/']);
const render = (md: string) => renderMarkdown(md, { knownPaths: known, staticPaths: new Set(['/tools/']) });

describe('markdown renderer', () => {
  it('collects citations in first-use order, with no inline marker in the body', () => {
    const r = render('One [@b-source]. Two [@a-source]. Again [@b-source].');
    expect(r.citations).toEqual(['b-source', 'a-source']);
    // No inline [1]/[2] marker or #ref- link breaks up the reading flow —
    // citations surface only in the end References list (owner decision,
    // see DECISIONS.md). The sentence reads cleanly, with no stray space
    // left where the bracket used to be.
    expect(r.html).not.toContain('#ref-');
    expect(r.html).not.toContain('@b-source');
    expect(r.html).toContain('<p>One. Two. Again.</p>');
  });

  it('collects every id from a multi-source bracket, with no inline marker', () => {
    const r = render('This is supported [@a-source; @b-source].');
    expect(r.citations).toEqual(['a-source', 'b-source']);
    expect(r.html).toContain('<p>This is supported.</p>');
    // Never leave the raw, un-parsed bracket text on the page.
    expect(r.html).not.toContain('@a-source');
    expect(r.html).not.toContain('@b-source');
    expect(r.html).not.toContain(';');
  });

  it('handles three or more sources in one bracket', () => {
    const r = render('Clear now [@a-source; @b-source; @c-source].');
    expect(r.citations).toEqual(['a-source', 'b-source', 'c-source']);
    expect(r.html).toContain('<p>Clear now.</p>');
  });

  it('drops links to pages that are not in this build, keeping the words', () => {
    const r = render('See [night sweats](/symptoms/night-sweats/) and [hot flashes](/symptoms/hot-flashes/).');
    expect(r.html).not.toContain('/symptoms/night-sweats/');
    expect(r.html).toContain('night sweats');
    expect(r.html).toContain('href="/symptoms/hot-flashes/"');
    expect(r.links.find((l) => l.href === '/symptoms/night-sweats/')?.dropped).toBe(true);
  });

  it('gives external links rel="noopener" and leaves them followed', () => {
    const r = render('[NHS](https://www.nhs.uk/).');
    expect(r.html).toMatch(/href="https:\/\/www\.nhs\.uk\/" rel="noopener"/);
    expect(r.html).not.toMatch(/nofollow|sponsored/);
  });

  it('marks urgent sections and records links inside them', () => {
    const r = render(':::urgent\nCall 911. [NHS](https://www.nhs.uk/)\n:::\n\nOutside [CDC](https://www.cdc.gov/).');
    expect(r.urgentSections).toBe(1);
    expect(r.html).toContain('data-urgent="true"');
    expect(r.links.find((l) => l.href === 'https://www.nhs.uk/')?.inUrgent).toBe(true);
    expect(r.links.find((l) => l.href === 'https://www.cdc.gov/')?.inUrgent).toBe(false);
  });

  it('collects h2/h3 headings with ids for the table of contents, and detects body h1s', () => {
    const r = render('# Not allowed\n\n## Why it happens\n\n### Hormones');
    expect(r.hasH1).toBe(true);
    expect(r.headings).toEqual([
      { depth: 2, id: 'why-it-happens', text: 'Why it happens' },
      { depth: 3, id: 'hormones', text: 'Hormones' },
    ]);
  });

  it('drops raw HTML so content cannot inject scripts', () => {
    const r = render('Hello <script>alert(1)</script> <img src=x onerror=alert(1)>');
    expect(r.html).not.toContain('<script');
    expect(r.html).not.toContain('onerror');
  });

  it('rejects unknown directives', () => {
    expect(() => render(':::buy-now\nx\n:::')).toThrow(/Unknown content directive/);
  });
});

describe('article images', () => {
  it('turns a local article WebP on its own line into a sized, lazy figure with a caption', () => {
    const r = render('Intro.\n\n![A woman stretching her shoulder](/images/articles/joint-pain/stretch.webp "Morning stretches")\n\nMore.');
    expect(r.html).toContain('<figure class="article-figure">');
    expect(r.html).toMatch(/<img src="\/images\/articles\/joint-pain\/stretch.webp" alt="A woman stretching her shoulder" width="1600" height="900" loading="lazy" decoding="async">/);
    expect(r.html).toContain('<figcaption>Morning stretches</figcaption>');
    expect(r.images).toEqual([{ src: '/images/articles/joint-pain/stretch.webp', alt: 'A woman stretching her shoulder' }]);
  });

  it('drops images from other sites, other formats, or with no alt text', () => {
    const r = render(
      '![Outside](https://example.com/a.webp)\n\n![Wrong type](/images/articles/x/a.png)\n\n![](/images/articles/x/a.webp)',
    );
    expect(r.html).not.toContain('<img');
    expect(r.images).toEqual([]);
  });
});
