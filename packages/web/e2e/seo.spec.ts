import { expect, test } from '@playwright/test';
import { PAGES } from '../seo.ts';

const SITE = 'https://asciistudio.net';

/** Text a crawler that never runs JavaScript sees: the raw HTML with tags removed. */
function visibleText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
}

for (const page of PAGES) {
  test(`${page.path} is readable and described without JavaScript`, async ({ request }) => {
    const response = await request.get(page.path);
    expect(response.status()).toBe(200);
    const html = await response.text();

    // One h1, in the HTML itself, and a real amount of text around it.
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(visibleText(html).split(' ').length).toBeGreaterThan(300);

    expect(html).toContain(`<link rel="canonical" href="${SITE}${page.path}" />`);
    expect(html).toMatch(/<meta property="og:description" content="[^"]{60,}" \/>/);
    expect(html).toContain(`<meta property="og:image" content="${SITE}${page.image}" />`);
    const image = await request.get(page.image);
    expect(image.headers()['content-type']).toBe('image/png');

    // Structured data parses and carries the real address.
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    expect(blocks.length).toBeGreaterThan(0);
    for (const [, json] of blocks) {
      expect(json).not.toContain('%VITE');
      expect(() => JSON.parse(json)).not.toThrow();
    }

    // Every page links to every other, so a crawler that lands anywhere finds them all.
    for (const other of PAGES) expect(html).toContain(`href="${other.path}"`);
  });
}

test('robots.txt allows every crawler and points at a sitemap listing every page', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('User-agent: *\nAllow: /');
  expect(robots).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const page of PAGES) expect(sitemap).toContain(`<loc>${SITE}${page.path}</loc>`);
});

test('a landing page opens the tool on its own look', async ({ page }) => {
  await page.goto('/braille-art/');
  await expect(page.getByRole('button', { name: 'Braille', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('radio', { name: 'Braille' })).toBeChecked();
});
