import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from './app.ts';
import { openShop, type Product } from './shop.ts';

async function fixture(t: TestContext, environment = 'test') {
  const db = openShop(':memory:');
  const prior = process.env.NODE_ENV;
  process.env.NODE_ENV = environment;
  const app = createApp(db);
  if (prior === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = prior;
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); db.close(); });
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test port');
  return async (path: string, status = 200, method = 'GET', body?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/${path}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    assert.equal(response.status, status, `${method} ${path}`);
    if (status !== 204 && response.headers.get('content-type')?.includes('application/json')) return response.json();
  };
}

test('debug endpoint is absent outside test mode', async t => {
  const request = await fixture(t, 'production');
  await request('debug/counts', 404);
});

test('server prices orders, rejects overselling and restores stock exactly once', async t => {
  const request = await fixture(t);
  const products = await request('products') as Product[];
  assert.equal(products.length, 12);
  const totalStock = products.reduce((sum, p) => sum + p.stock, 0);
  const initial = { totalStock, orders: 0, messages: 0 };
  assert.deepEqual(await request('debug/counts'), initial);
  const items = [{ productId: 1, quantity: 2, price: 0 }, { productId: 2, quantity: 1 }];
  const order = await request('orders', 201, 'POST', { name: ' Sam ', note: 'Ring once', items, total: 0 }) as { id: number; total: number };
  assert.equal(order.total, products[0].price * 2 + products[1].price);
  assert.deepEqual(await request('debug/counts'), { ...initial, totalStock: totalStock - 3, orders: 1 });
  const list = await request('orders') as { name: string; note: string; items: unknown[] }[];
  assert.equal(list[0].name, 'Sam');
  assert.equal(list[0].note, 'Ring once');
  assert.equal(list[0].items.length, 2);
  await request('orders', 409, 'POST', { name: 'Sam', items: [{ productId: 1, quantity: products[0].stock }] });
  await request('orders', 400, 'POST', { name: 'Sam', items: [] });
  await request('orders', 400, 'POST', { name: ' ', items });
  await request('orders/bad', 400, 'DELETE');
  await request(`orders/${order.id}`, 204, 'DELETE');
  await request(`orders/${order.id}`, 404, 'DELETE');
  assert.deepEqual(await request('products'), products);
  assert.deepEqual(await request('orders'), []);
  assert.deepEqual(await request('debug/counts'), initial);
});

test('suggestions preserve punctuation and reject invalid text', async t => {
  const request = await fixture(t);
  const input = { name: "O'Neil", message: '<more tea & cookies>' };
  await request('messages', 201, 'POST', input);
  for (const message of [false, '', '  ', 'a'.repeat(501)]) {
    await request('messages', 400, 'POST', { ...input, message });
  }
  assert.deepEqual(await request('messages'), [{ id: 1, ...input }]);
  assert.equal((await request('debug/counts') as { messages: number }).messages, 1);
});
