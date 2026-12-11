import assert from 'node:assert/strict';
import test from 'node:test';
import { routeFeed } from '../src/feed-router.mjs';

const request = () => new Request('https://northline.test/api/stocks/alpaca/snapshots?symbols=SPY', {
  headers: { 'X-Alpaca-Key': 'TEST-KEY-ID', 'X-Alpaca-Secret': 'synthetic-test-secret' },
});

test('Alpaca requests use Worker-compatible fetch options and disable caching', async () => {
  let sent;
  const snapshots = { SPY: { latestTrade: { p: 500, t: '2026-12-07T20:59:00Z' } } };
  const response = await routeFeed(request(), async (url, options) => {
    sent = { url, options };
    return Response.json(snapshots);
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), snapshots);
  assert.equal(sent.url.origin, 'https://data.alpaca.markets');
  assert.equal(sent.url.pathname, '/v2/stocks/snapshots');
  assert.equal(sent.url.searchParams.get('feed'), 'iex');
  assert.equal(sent.options.redirect, 'manual');
  assert.equal(Object.hasOwn(sent.options, 'cache'), false);
  assert.deepEqual(sent.options.cf.cacheTtlByStatus, { '200-599': -1 });
  assert.equal(sent.options.headers['Cache-Control'], 'no-store');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('Alpaca rejects redirects and safely reports the upstream status', async () => {
  const origins = [];
  const response = await routeFeed(request(), async (url) => {
    origins.push(url.origin);
    return new Response('Upstream details stay private', {
      status: 302, headers: { Location: 'https://redirect-target.test/' },
    });
  });

  assert.deepEqual(origins, ['https://data.alpaca.markets']);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('X-Northline-Feed-Stage'), 'upstream-http');
  assert.equal(response.headers.get('X-Northline-Upstream-Status'), '302');
  assert.deepEqual(await response.json(), { error: 'Alpaca could not supply the feed.' });
});
