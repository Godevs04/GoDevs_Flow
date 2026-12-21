/**
 * Swagger UI for the API at /api/docs, reading the generated openapi.json (see scripts/gen-openapi.ts).
 * Turned on by config.apiDocs: on outside production, and in production only with API_DOCS=true, so the
 * full route map isn't published by accident. The page uses no inline script, so the normal CSP applies.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';

/** openapi.json sits beside the API's package.json: apps/api in the repo, /app in the Docker image. */
function findSpec(): string | undefined {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    const p = join(dir, 'openapi.json');
    if (existsSync(p)) return p;
    dir = dirname(dir);
  }
  return undefined;
}

const UI_FILES = new Set(['swagger-ui.css', 'swagger-ui-bundle.js', 'swagger-ui-standalone-preset.js', 'favicon-32x32.png', 'favicon-16x16.png']);

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>GoDevsFlow API</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="./swagger-ui.css">
<link rel="icon" type="image/png" href="./favicon-32x32.png" sizes="32x32">
</head>
<body>
<div id="swagger-ui"></div>
<script src="./swagger-ui-bundle.js"></script>
<script src="./init.js"></script>
</body>
</html>
`;

const INIT = `window.ui = SwaggerUIBundle({
  url: './openapi.json',
  dom_id: '#swagger-ui',
  deepLinking: true,
  persistAuthorization: true,
  docExpansion: 'none',
  filter: true,
  tryItOutEnabled: false,
  presets: [SwaggerUIBundle.presets.apis],
});
`;

export function apiDocsRouter() {
  const r = Router();
  const specPath = findSpec();
  const uiDir = dirname(createRequire(import.meta.url).resolve('swagger-ui-dist/package.json'));
  const serveUi = express.static(uiDir, { index: false, maxAge: '1d' });
  let spec: string | undefined;

  // Non-strict routing matches /api/docs and /api/docs/ alike; the page needs the slash for its relative links.
  r.get('/api/docs', (req, res) => (req.originalUrl.split('?')[0]!.endsWith('/') ? res.type('html').send(PAGE) : res.redirect(301, '/api/docs/')));
  // The API itself lives under /api/v1, so that is where people look first.
  r.get(['/api/v1/docs', '/api/v1/docs/'], (_req, res) => res.redirect(301, '/api/docs/'));
  r.get('/api/docs/init.js', (_req, res) => res.type('js').send(INIT));
  r.get('/api/docs/openapi.json', (_req, res) => {
    if (!specPath) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'openapi.json is missing. Run: pnpm --filter @godevsflow/api docs:openapi' } });
    spec ??= readFileSync(specPath, 'utf8');
    return res.type('json').send(spec);
  });
  r.use('/api/docs', (req, res, next) => (UI_FILES.has(req.path.slice(1)) ? serveUi(req, res, next) : next()));
  return r;
}
