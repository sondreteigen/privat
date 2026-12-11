import * as http from 'node:http';
import { rename, writeFile } from 'node:fs/promises';
import { routeFeed } from '../src/feed-router.mjs';
import '../src/us-directory.js';

if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy) {
  http.setGlobalProxyFromEnv?.();
}

async function getDirectory(route) {
  const response = await routeFeed(new Request(`https://northline.invalid/api/discovery/${route}`));
  if (!response?.ok) throw new Error(`Nasdaq Trader source ${route} could not be loaded.`);
  return response.text();
}

const [nasdaq, other] = await Promise.all([getDirectory('nasdaq-listed'), getDirectory('nasdaq-other')]);
const directory = globalThis.NorthlineUSDirectory;
const catalog = directory.parse(nasdaq, other);
const snapshot = directory.compact(catalog);
const destination = new URL('../src/us-directory-snapshot.json', import.meta.url);
const temporary = new URL('../src/us-directory-snapshot.json.tmp', import.meta.url);
await writeFile(temporary, `${JSON.stringify(snapshot)}\n`);
await rename(temporary, destination);
console.log(`Saved ${catalog.securities.length} Nasdaq Trader records with an as-of time of ${catalog.updatedAt}.`);
