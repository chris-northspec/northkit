// Builds docs/product/NorthKit-brochure.pdf from docs/product/brochure/brochure.html: A4, a
// tagged PDF (Chromium writes the structure tree from the page's headings, lists and figures,
// with each screenshot's alt text), then checks it is 8 pages, tagged, in en-GB and titled,
// and that the text carries none of the words the positioning guide forbids.
//
//   pnpm brochure:build
//   pnpm brochure:build -- --brandcentre "C:\Northspec\repos\BrandCentre\northkit"
//
// Uses the Chromium that @playwright/test already installs for the browser tests, so the
// brochure needs no dependency of its own. CHROMIUM_PATH points at another Chromium.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/* global document */
// Plain output, the way the other scripts do it (the lint rule keeps console out of the code).
const log = (...parts) => process.stdout.write(`${parts.join(' ')}\n`);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const source = path.join(root, 'docs/product/brochure/brochure.html');
const target = path.join(root, 'docs/product/NorthKit-brochure.pdf');
const PAGES = 8;
// positioning.md, section 2: never in marketing copy. Whole words, so "compliance pack" and
// the boundary line's "certifies" (ADR 0003, quoted on purpose) are not caught.
const FORBIDDEN = [
  /\bcertified\b/i,
  /\bcompliant\b/i,
  /\bapproved\b/i,
  /\bguarantees?\b/i,
  /\bperpetual\b/i,
  /\bbuy once\b/i,
];

const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
const page = await browser.newPage();
await page.goto(pathToFileURL(source).href, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const text = await page.evaluate(() => document.body.innerText);
await page.pdf({
  path: target,
  format: 'A4',
  preferCSSPageSize: true,
  printBackground: true,
  tagged: true,
  outline: true,
  displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate:
    '<div style="width:100%;margin:0 15mm;font-family:sans-serif;font-size:8pt;color:#5A6568;display:flex;justify-content:space-between"><span>NorthKit by NorthSpec · Know where it is. Know it\'s safe.</span><span class="pageNumber"></span></div>',
});
await browser.close();

// The PDF's metadata says only the title: no tool, producer, dates or names (standard 14; the
// website's brochure check). Chromium's entries are blanked in place with spaces of the same
// length, so every byte offset in the file still holds.
const blank = (bytes, re) => bytes.replace(re, (m) => ' '.repeat(m.length));
let written = fs.readFileSync(target).toString('latin1');
written = blank(
  written,
  /\/(Creator|Producer|CreationDate|ModDate|Author|Subject|Keywords)\s*\([^)]*\)/g,
);
written = blank(
  written,
  /<(xmp:CreatorTool|pdf:Producer|xmp:CreateDate|xmp:ModifyDate|xmp:MetadataDate|dc:creator|dc:description)\b[^>]*>[\s\S]*?<\/\1>/g,
);
fs.writeFileSync(target, Buffer.from(written, 'latin1'));

// The checks: what a reader or a checker needs to find, read from the PDF's own bytes.
const pdf = fs.readFileSync(target).toString('latin1');
const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length;
const forbidden = FORBIDDEN.filter((re) => re.test(text)).map((re) => re.source);
const checks = {
  [`${PAGES} pages`]: pages === PAGES,
  'tagged (a structure tree)': /\/StructTreeRoot/.test(pdf),
  'marked as tagged': /\/MarkInfo\s*<<[^>]*\/Marked\s+true/.test(pdf),
  'language en-GB': /\/Lang\s*\(en-GB\)/.test(pdf),
  'a title': /\/Title\s*\(/.test(pdf) || /\/Title\s*<FEFF/i.test(pdf),
  'metadata is the title only': !/\/(Creator|Producer|CreationDate|ModDate|Author)\s*\(/.test(pdf),
  [`no forbidden words${forbidden.length ? ` (found: ${forbidden.join(', ')})` : ''}`]:
    forbidden.length === 0,
};
const failed = Object.entries(checks)
  .filter(([, ok]) => !ok)
  .map(([name]) => name);
log(
  `${path.relative(root, target)}: ${pages} pages, ${(fs.statSync(target).size / 1024 / 1024).toFixed(1)} MB`,
);
for (const [name, ok] of Object.entries(checks)) log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`);
if (failed.length) {
  process.exitCode = 1;
}

const i = process.argv.indexOf('--brandcentre');
if (i !== -1 && !failed.length) {
  const dir = process.argv[i + 1];
  fs.copyFileSync(target, path.join(dir, 'NorthKit-brochure.pdf'));
  log(`  copied to ${path.join(dir, 'NorthKit-brochure.pdf')}`);
}
