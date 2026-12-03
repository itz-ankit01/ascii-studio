# ASCII Studio

Browser app that converts images, animations, short video and a webcam feed to ASCII art on the
user's device. `README.md` has the features, limits and file layout.

## Commands (run from this folder)

- `npm run dev`: dev server at http://localhost:5173
- `npm test`: engine unit tests (Vitest)
- `npm run typecheck`: both packages
- `PW_CHANNEL=chrome npm run test:e2e`: browser tests against the production build, in the installed Chrome
- `python3 cli/ascii_studio.py <image>`: command-line version (needs Pillow)
- `npm run deploy`: build and publish to https://ascii-studio.ascii-studio-web.workers.dev.
  The site is public: deploy only when the owner asks.

## Boundaries

- `packages/core` is pure TypeScript and touches no DOM at runtime. Anything that needs a canvas,
  a font or a file belongs in `packages/web`.
- Conversion runs in `packages/web/src/workers/ascii.worker.ts`. Converted frames are held by
  `packages/web/src/lib/engine.ts`, never in the React store.
- Nothing the user loads is uploaded. A feature that would send their media to a server needs an
  explicit decision from the owner first.

## Search and AI answer engines

- Page text lives in each page's HTML, not in React, so crawlers that do not run JavaScript
  can read it. Keep it that way: interactive parts mount into the page; they do not render it.
- Pages are listed in `packages/web/seo.ts`; `e2e/seo.spec.ts` checks every listed page.
- Statements on the pages are public claims about the tool. Change them when behaviour changes.

## Rules for changes

- A bug fix comes with a test that fails without it.
- Judge output quality by looking at it: run the app on a real photo and view the result. Tests
  passing says nothing about whether the picture is good.
- Product decisions (what to build next, pricing, naming) follow the evidence in
  `../reports/Indie MRR and vibe coding playbook.md`. Its section "ASCII Studio: rename it, ship it
  free, and lead with shape matching" is this app's improvement plan, in priority order.
