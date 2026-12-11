// Build a standalone worked example using only the fixtures shipped with Northline.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import './build.mjs';

// The browser module exposes one factory on window.
globalThis.window = {};
await import('../src/demo.js');
const date = '2026-12-11';
const example = window.NorthlineDemo.create(new Date(date));
delete globalThis.window;

const prices = { MSFT: 420, NVDA: 133, AMZN: 205, 'BRK.B': 496, JNJ: 155, XOM: 112, SPY: 585, QQQ: 498 };
const quotes = Object.fromEntries(Object.entries(prices).map(([symbol, price]) => [
  symbol, [{ price, date, currency: 'USD', source: 'Scenario price', kind: 'Manual' }],
]));
const seed = {
  offlineId: 'northline-worked-example-v1',
  portfolio: {
    version: 1, demo: true, ...example, quotes,
    settings: { baseCurrency: 'USD', autoRefresh: false },
  },
};
const template = await readFile(new URL('../dist/client/northline-offline.html', import.meta.url), 'utf8');
const placeholder = '<script type="application/json" id="northline-data">{"placeholder":true}</script>';
if (!template.includes(placeholder)) throw new Error('Missing offline data placeholder.');
const payload = JSON.stringify(seed).replaceAll('<', '\\u003c');
const html = template.replace(placeholder, () => placeholder.replace('{"placeholder":true}', () => payload));
await mkdir(new URL('../demo/', import.meta.url), { recursive: true });
await writeFile(new URL('../demo/Northline.html', import.meta.url), html);
