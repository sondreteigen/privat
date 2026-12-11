import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const source = new URL('../src/', import.meta.url);
const client = new URL('../dist/client/', import.meta.url);
const server = new URL('../dist/server/', import.meta.url);

const CSS_TAG = /<link\s+rel="stylesheet"\s+href="([\w.-]+\.css)"\s*\/?>/g;
const SCRIPT_TAG = /<script\s+src="([\w.-]+\.js)"\s+defer\s*><\/script>/g;
const OFFLINE_DATA = '<script type="application/json" id="northline-data">{"placeholder":true}</script>';
const OFFLINE_FILE = 'northline-offline.html';
const WORKER_FILE = 'northline-sw.js';
const REGISTER_FILE = 'register-offline.js';
const HTML_TYPE = 'text/html; charset=UTF-8';
const JS_TYPE = 'text/javascript; charset=UTF-8';
const CSS_TYPE = 'text/css; charset=UTF-8';
const DIRECTORY_FILE = 'us-directory-snapshot.json';
const JSON_TYPE = 'application/json; charset=UTF-8';
const MEDIA_TYPES = {
  'media/market-network.webp': 'image/webp',
  'media/space-grotesk.woff2': 'font/woff2',
  'media/ibm-plex-mono.woff2': 'font/woff2',
  'media/ibm-plex-mono-semibold.woff2': 'font/woff2',
};
const FONT_LICENSES = ['media/space-grotesk-license.txt', 'media/ibm-plex-mono-license.txt'];

const [html, feedRouter, stockSnapshot] = await Promise.all([
  readFile(new URL('index.html', source), 'utf8'),
  readFile(new URL('feed-router.mjs', source), 'utf8'),
  readFile(new URL(DIRECTORY_FILE, source), 'utf8'),
]);

const assetNames = (pattern) => [...html.matchAll(pattern)].map((match) => match[1]);
const stylesheetNames = assetNames(CSS_TAG);
const scriptNames = assetNames(SCRIPT_TAG);
if (!stylesheetNames.length || !scriptNames.includes('app.js') || !html.includes('</body>') || !html.includes('</head>')) {
  throw new Error('The dashboard HTML does not contain the expected stylesheet and deferred script tags.');
}

const assets = Object.fromEntries(await Promise.all(
  [...stylesheetNames, ...scriptNames].map(async (name) => [
    name,
    {
      body: await readFile(new URL(name, source), 'utf8'),
      type: name.endsWith('.css') ? CSS_TYPE : JS_TYPE,
    },
  ]),
));

await Promise.all(Object.entries(MEDIA_TYPES).map(async ([name, type]) => {
  assets[name] = { body: (await readFile(new URL(name, source))).toString('base64'), type, base64: true };
}));

const licenseText = await Promise.all(FONT_LICENSES.map((name) => readFile(new URL(name, source), 'utf8')));
const licenseNotice = `<!--\nBundled font licenses\n\n${licenseText.join('\n\n')}\n-->`;

function inlineAsset(name, tag) {
  const ending = new RegExp(`</${tag}`, 'gi');
  let body = assets[name].body.replace(ending, (match) => `<\\/${match.slice(2)}`);
  if (tag === 'style') {
    body = body.replace(/url\(\s*(["']?)(media\/[\w.-]+)\1\s*\)/g, (_, quote, path) => {
      const media = assets[path];
      if (!media?.base64) throw new Error(`Offline media is missing: ${path}`);
      return `url('data:${media.type};base64,${media.body}')`;
    });
  }
  return `<${tag}>\n${body}\n</${tag}>`;
}

const portableScripts = scriptNames.map((name) => inlineAsset(name, 'script'));
const embeddedDirectory = `<script type="application/json" id="northline-directory-seed">${stockSnapshot.trim().replaceAll('<', '\\u003c')}</script>`;
const portableHtml = html
  .replaceAll(OFFLINE_DATA, '')
  .replace(CSS_TAG, (_, name) => inlineAsset(name, 'style'))
  .replace(SCRIPT_TAG, '')
  .replace('</body>', () => `${[licenseNotice, OFFLINE_DATA, embeddedDirectory, ...portableScripts].join('\n')}\n</body>`);

assets['index.html'] = {
  body: html.replace('</head>', `  <script src="${REGISTER_FILE}" defer></script>\n</head>`),
  type: HTML_TYPE,
};
assets[OFFLINE_FILE] = { body: portableHtml, type: HTML_TYPE };
assets[DIRECTORY_FILE] = { body: stockSnapshot, type: JSON_TYPE };
assets[REGISTER_FILE] = {
  body: `if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/${WORKER_FILE}').catch(() => {});
  });
}\n`,
  type: JS_TYPE,
};

const cachePrefix = 'northline-shell-';
const cacheKey = createHash('sha256').update(JSON.stringify(assets)).digest('hex').slice(0, 16);
const cachePaths = ['/', ...Object.keys(assets).map((name) => `/${name}`)];
assets[WORKER_FILE] = {
  body: `const CACHE_PREFIX = ${JSON.stringify(cachePrefix)};
const CACHE_NAME = CACHE_PREFIX + ${JSON.stringify(cacheKey)};
const PATHS = ${JSON.stringify(cachePaths)};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PATHS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !PATHS.includes(url.pathname)) return;

  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(url.pathname) ?? Response.error();
  }));
});\n`,
  type: JS_TYPE,
};

const router = feedRouter.replace(/^export async function routeFeed\(/m, 'async function routeFeed(');
if (router === feedRouter) throw new Error('The feed router entry point could not be bundled.');

const serverBundle = `${router}
const ASSETS = ${JSON.stringify(assets)};

export default {
  async fetch(request) {
    const feed = await routeFeed(request);
    if (feed) return feed;

    const { pathname } = new URL(request.url);
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!Object.hasOwn(ASSETS, name)) return new Response('Not found', { status: 404 });
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }

    const asset = ASSETS[name];
    const headers = {
      'Cache-Control': 'no-cache',
      'Content-Type': asset.type,
      'X-Content-Type-Options': 'nosniff',
    };
    if (name === ${JSON.stringify(OFFLINE_FILE)}) headers['Content-Disposition'] = 'attachment; filename="northline-offline.html"';
    if (name === ${JSON.stringify(WORKER_FILE)}) headers['Service-Worker-Allowed'] = '/';

    const body = request.method === 'HEAD' ? null : asset.base64
      ? Uint8Array.from(atob(asset.body), (character) => character.charCodeAt(0)) : asset.body;
    return new Response(body, { headers });
  },
};\n`;

await Promise.all([mkdir(new URL('media/', client), { recursive: true }), mkdir(server, { recursive: true })]);
await Promise.all([
  ...Object.entries(assets).map(([name, asset]) => writeFile(new URL(name, client), asset.base64 ? Buffer.from(asset.body, 'base64') : asset.body)),
  writeFile(new URL('index.js', server), serverBundle),
]);

console.log('Built the hosted dashboard and standalone HTML into dist/.');
