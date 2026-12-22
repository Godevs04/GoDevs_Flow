#!/usr/bin/env node
/**
 * Builds a single styled PDF from Markdown docs, rendering Mermaid diagrams in headless Chromium.
 *
 *   node scripts/docs-pdf.mjs engineering   → docs/pdf/GoDevsFlow-Engineering.pdf  (docs/NN-*.md in order)
 *   node scripts/docs-pdf.mjs user-guide    → docs/pdf/GoDevsFlow-User-Guide.pdf   (docs/user-guide/*.md)
 *   node scripts/docs-pdf.mjs all
 *
 * Images referenced relatively from a Markdown file are resolved against that file's folder.
 * Fails (exit 1) if any Mermaid diagram does not parse, so broken diagrams never ship silently.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Marked } from 'marked';
import { chromium } from '@playwright/test';

const LOGO = `data:image/png;base64,${readFileSync(new URL('../apps/web/public/brand/logo-horizontal-960.png', import.meta.url)).toString('base64')}`;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const outDir = join(docs, 'pdf');
const mermaidJs = join(root, 'node_modules/mermaid/dist/mermaid.min.js');

const BOOKS = {
  engineering: {
    title: 'GoDevsFlow',
    subtitle: 'Product & Engineering Documentation',
    out: 'GoDevsFlow-Engineering.pdf',
    files: () => readdirSync(docs).filter((f) => /^\d{2}-.+\.md$/.test(f)).sort().map((f) => join(docs, f)),
  },
  'user-guide': {
    title: 'GoDevsFlow',
    subtitle: 'User Guide',
    out: 'GoDevsFlow-User-Guide.pdf',
    files: () => {
      const dir = join(docs, 'user-guide');
      if (!existsSync(dir)) return [];
      return readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => join(dir, f));
    },
  },
};

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');

function renderBook(book) {
  const files = book.files();
  if (!files.length) return null;
  const toc = [];
  const used = new Set();
  const sections = files.map((file, fi) => {
    const md = readFileSync(file, 'utf8');
    const baseDir = dirname(file);
    const marked = new Marked({ gfm: true });
    marked.use({
      renderer: {
        code({ text, lang }) {
          if (lang === 'mermaid') return `<div class="diagram"><pre class="mermaid">${esc(text)}</pre></div>`;
          return `<pre class="code"><code>${esc(text)}</code></pre>`;
        },
        heading({ tokens, depth }) {
          const text = this.parser.parseInline(tokens);
          let id = `s${fi}-${slug(text)}`;
          while (used.has(id)) id += '-x';
          used.add(id);
          if (depth <= 2) toc.push({ depth, text: text.replace(/<[^>]+>/g, ''), id });
          return `<h${depth} id="${id}">${text}</h${depth}>`;
        },
        image({ href, title, text }) {
          const src = /^(https?:|data:|file:)/.test(href) ? href : pathToFileURL(resolve(baseDir, href)).href;
          return `<figure><img src="${src}" alt="${esc(text ?? '')}"${title ? ` title="${esc(title)}"` : ''}/>${text ? `<figcaption>${esc(text)}</figcaption>` : ''}</figure>`;
        },
      },
    });
    return `<section class="doc">${marked.parse(md)}</section>`;
  });
  const date = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(book.title)} — ${esc(book.subtitle)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font: 10.5pt/1.55 -apple-system, 'Segoe UI', Inter, 'Helvetica Neue', Arial, sans-serif; color: #12252a; margin: 0; }
  .cover { height: 255mm; display: flex; flex-direction: column; justify-content: space-between; padding: 30mm 8mm 10mm; page-break-after: always;
    background: radial-gradient(120mm 90mm at 0% 0%, rgba(129,120,255,.25), transparent 70%), radial-gradient(110mm 90mm at 100% 10%, rgba(14,165,160,.2), transparent 70%); border-radius: 6mm; }
  .cover .logo { width: 78mm; height: auto; display: block; margin-left: -2mm; }
  .cover h1 { font-size: 40pt; letter-spacing: -0.02em; margin: 12mm 0 2mm; border: 0; }
  .cover h2 { font-size: 18pt; font-weight: 500; color: #3d5257; margin: 0; border: 0; }
  .cover .meta { color: #62757a; font-size: 10pt; }
  nav.toc { page-break-after: always; }
  nav.toc h1 { border: 0; }
  nav.toc ol { list-style: none; padding: 0; margin: 0; }
  nav.toc li.d1 { margin-top: 5pt; font-weight: 600; }
  nav.toc li.d2 { padding-left: 14pt; color: #3d5257; font-size: 9.5pt; }
  nav.toc a { color: inherit; text-decoration: none; }
  section.doc { page-break-before: always; }
  h1 { font-size: 20pt; letter-spacing: -0.01em; color: #05663f; border-bottom: 2px solid #e2f6ec; padding-bottom: 4pt; margin: 0 0 10pt; }
  h2 { font-size: 14pt; margin: 18pt 0 6pt; color: #12252a; page-break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 14pt 0 4pt; page-break-after: avoid; }
  p, li { orphans: 3; widows: 3; }
  a { color: #007f4c; }
  code { font: 9pt 'JetBrains Mono', ui-monospace, Menlo, monospace; background: #f1f2fa; padding: 0 3px; border-radius: 3px; }
  pre.code { background: #082327; color: #e3f7ef; padding: 8pt 10pt; border-radius: 6px; overflow: hidden; white-space: pre-wrap; font-size: 8.5pt; page-break-inside: avoid; }
  pre.code code { background: none; color: inherit; padding: 0; }
  table { border-collapse: collapse; width: 100%; margin: 8pt 0; font-size: 9pt; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th { background: #f1f2fa; text-align: left; font-weight: 600; }
  th, td { border: 1px solid #dde0f0; padding: 4pt 6pt; vertical-align: top; }
  blockquote { margin: 8pt 0; padding: 4pt 10pt; border-left: 3px solid #00b86b; background: #f1faf5; color: #3d5257; }
  .diagram { margin: 10pt 0; text-align: center; page-break-inside: avoid; }
  .diagram svg { max-width: 100% !important; height: auto; max-height: 225mm; }
  figure { margin: 10pt 0; text-align: center; page-break-inside: avoid; }
  figure img { max-width: 100%; max-height: 200mm; border: 1px solid #dde0f0; border-radius: 6px; box-shadow: 0 2px 8px rgba(20,24,50,.08); }
  figcaption { font-size: 8.5pt; color: #62757a; margin-top: 3pt; }
</style></head><body>
<div class="cover"><div><img class="logo" src="${LOGO}" alt="GoDevsFlow — Run, Manage, Grow"/><h1>${esc(book.title)}</h1><h2>${esc(book.subtitle)}</h2></div>
<div class="meta">TeamGoDevs · teamgodevs.in<br/>Generated ${esc(date)} from the repository's docs/ folder</div></div>
<nav class="toc"><h1>Contents</h1><ol>${toc.map((t) => `<li class="d${t.depth}"><a href="#${t.id}">${t.text}</a></li>`).join('')}</ol></nav>
${sections.join('\n')}
<script src="${pathToFileURL(mermaidJs).href}"></script>
<script>
  window.__mermaidErrors = [];
  (async () => {
    mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict', flowchart: { htmlLabels: true, useMaxWidth: true }, sequence: { useMaxWidth: true }, fontFamily: 'Inter, Arial, sans-serif' });
    const nodes = [...document.querySelectorAll('pre.mermaid')];
    for (const [i, n] of nodes.entries()) {
      try { await mermaid.parse(n.textContent); } catch (e) { window.__mermaidErrors.push({ index: i, head: n.textContent.trim().split('\\n').slice(0, 2).join(' | '), message: String(e.message || e).slice(0, 400) }); }
    }
    try { await mermaid.run({ nodes, suppressErrors: true }); } catch (e) { window.__mermaidErrors.push({ index: -1, message: String(e) }); }
    window.__mermaidDone = nodes.length;
  })();
</script>
</body></html>`;
}

async function launch() {
  try {
    return await chromium.launch({ channel: 'chrome' });
  } catch {
    return chromium.launch();
  }
}

async function build(name) {
  const book = BOOKS[name];
  if (!book) throw new Error(`Unknown book "${name}". Use: ${Object.keys(BOOKS).join(', ')}, all`);
  const html = renderBook(book);
  if (!html) {
    console.log(`[docs-pdf] ${name}: no Markdown files found — skipped`);
    return { name, skipped: true };
  }
  mkdirSync(outDir, { recursive: true });
  const htmlPath = join(outDir, `.${name}.html`);
  writeFileSync(htmlPath, html);
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1240, height: 1754 } });
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__mermaidDone !== undefined, null, { timeout: 120_000 });
    const errors = await page.evaluate(() => window.__mermaidErrors);
    const diagrams = await page.evaluate(() => window.__mermaidDone);
    await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r))))));
    const missing = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')));
    const out = join(outDir, book.out);
    await page.pdf({
      path: out, format: 'A4', printBackground: true, displayHeaderFooter: true,
      margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' },
      headerTemplate: `<div style="font-size:7pt;color:#8a9a9e;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>${esc(book.title)} — ${esc(book.subtitle)}</span><span>TeamGoDevs</span></div>`,
      footerTemplate: '<div style="font-size:7.5pt;color:#8a9a9e;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
    const size = statSync(out).size;
    console.log(`[docs-pdf] ${name}: ${out} (${(size / 1024).toFixed(0)} KiB, ${diagrams} diagrams)`);
    if (missing.length) console.warn(`[docs-pdf] ${name}: ${missing.length} image(s) failed to load:\n  ${missing.join('\n  ')}`);
    if (errors.length) {
      console.error(`[docs-pdf] ${name}: ${errors.length} Mermaid diagram(s) failed to parse:`);
      for (const e of errors) console.error(`  #${e.index} ${e.head ?? ''}\n    ${e.message}`);
      process.exitCode = 1;
    }
    return { name, out, size, diagrams, errors, missing };
  } finally {
    await browser.close();
  }
}

const arg = process.argv[2] ?? 'engineering';
for (const name of arg === 'all' ? Object.keys(BOOKS) : [arg]) await build(name);
