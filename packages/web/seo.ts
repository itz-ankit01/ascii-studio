import type { Plugin } from 'vite';

/** Every page of the site. The build, the sitemap and the social previews all come from this list. */
export interface Page {
  /** URL path, with a trailing slash. */
  path: string;
  /** HTML source file, relative to this folder. */
  file: string;
  /** Image shown when the page is shared, from `public/`. */
  image: string;
  /** Text describing that image, for people who cannot see it. */
  imageAlt: string;
}

export const PAGES: Page[] = [
  {
    path: '/',
    file: 'index.html',
    image: '/og/home.png',
    imageAlt: 'A planet over a lake drawn in coloured ASCII characters',
  },
  {
    path: '/image-to-ascii/',
    file: 'image-to-ascii/index.html',
    image: '/og/image-to-ascii.png',
    imageAlt: 'A picture converted to ASCII art with the brightness ramp',
  },
  {
    path: '/gif-to-ascii/',
    file: 'gif-to-ascii/index.html',
    image: '/og/gif-to-ascii.png',
    imageAlt: 'A frame of an animated GIF converted to ASCII art',
  },
  {
    path: '/braille-art/',
    file: 'braille-art/index.html',
    image: '/og/braille-art.png',
    imageAlt: 'A picture drawn with Unicode braille dots',
  },
  {
    path: '/ascii-art-for-discord/',
    file: 'ascii-art-for-discord/index.html',
    image: '/og/ascii-art-for-discord.png',
    imageAlt: 'ASCII art fitted into a Discord code block',
  },
  {
    path: '/how-it-works/',
    file: 'how-it-works/index.html',
    image: '/og/how-it-works.png',
    imageAlt: 'The same picture drawn four ways: ramp, edges, shape matching and braille',
  },
];

const SITE_NAME = 'ASCII Studio';

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function pageFor(htmlPath: string): Page | undefined {
  const file = htmlPath.replace(/^\//, '');
  return PAGES.find((page) => page.file === file);
}

/**
 * Adds what search engines and link previews read to every page: the canonical address,
 * Open Graph and Twitter card tags built from the page's own title and description,
 * plus robots.txt and sitemap.xml in the build. `siteUrl` has no trailing slash.
 */
export function seo(siteUrl: string): Plugin {
  return {
    name: 'ascii-studio-seo',
    transformIndexHtml(html, context) {
      const page = pageFor(context.path);
      if (!page) return html;
      const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? SITE_NAME;
      const description = html.match(/<meta\s+name="description"\s+content="([^"]*)"/)?.[1] ?? '';
      if (!description) throw new Error(`${page.file} has no <meta name="description">.`);
      const url = `${siteUrl}${page.path}`;
      const image = `${siteUrl}${page.image}`;
      const tags = [
        `<link rel="canonical" href="${url}" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:site_name" content="${SITE_NAME}" />`,
        `<meta property="og:url" content="${url}" />`,
        `<meta property="og:title" content="${title}" />`,
        `<meta property="og:description" content="${description}" />`,
        `<meta property="og:image" content="${image}" />`,
        `<meta property="og:image:width" content="1200" />`,
        `<meta property="og:image:height" content="630" />`,
        `<meta property="og:image:alt" content="${escape(page.imageAlt)}" />`,
        `<meta name="twitter:card" content="summary_large_image" />`,
        `<meta name="twitter:title" content="${title}" />`,
        `<meta name="twitter:description" content="${description}" />`,
        `<meta name="twitter:image" content="${image}" />`,
      ];
      return html.replace('</head>', `    ${tags.join('\n    ')}\n  </head>`);
    },
    generateBundle() {
      const today = new Date().toISOString().slice(0, 10);
      const urls = PAGES.map((page) => `  <url><loc>${siteUrl}${page.path}</loc><lastmod>${today}</lastmod></url>`);
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`,
      });
      // Every crawler is welcome, AI answer engines included: being quoted by them is the point.
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
      });
    },
  };
}
