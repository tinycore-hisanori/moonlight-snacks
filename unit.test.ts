import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cancel, cartLines, openShop, orders, place, ShopError, text } from './shop.ts';

test('trim text and enforce required fields and limits', () => {
  assert.equal(text(' Mei ', 5), 'Mei');
  assert.equal(text('', 1, false), '');
  for (const invalid of [' ', 'long', '\0', null, 2]) assert.throws(() => text(invalid, 3), ShopError);
});

test('reject duplicate products and malformed items', () => {
  const line = { productId: 1, quantity: 2 };
  assert.deepEqual(cartLines([{ ...line, price: 0 }]), [line]);
  for (const invalid of [null, [], [null], [line, line], [{ ...line, productId: -1 }]]) {
    assert.throws(() => cartLines(invalid), ShopError);
  }
  for (const quantity of [0, -1, 0.5, '1', 1e20]) {
    assert.throws(() => cartLines([{ ...line, quantity }]), ShopError);
  }
});

test('failed checkout rolls back all lines; cancellation restores stock once', t => {
  const db = openShop(':memory:');
  t.after(() => db.close());
  const inventory = () => db.prepare('SELECT stock FROM products ORDER BY id').all();
  const before = inventory();
  const first = { productId: 1, quantity: 14 };
  assert.throws(() => place(db, 'Jo', '', [first, { productId: 2, quantity: 10 }]), ShopError);
  assert.deepEqual(orders(db), []);
  assert.deepEqual(inventory(), before);
  const order = place(db, 'Jo', '', [first]);
  assert.equal(inventory()[0].stock, 0);
  assert.equal(orders(db)[0].items[0].quantity, 14);
  cancel(db, Number(order.id));
  assert.throws(() => cancel(db, Number(order.id)), ShopError);
  assert.deepEqual(inventory(), before);
});

test('retrying a lost checkout reply charges stock once but a new request can repeat the order', t => {
  const db = openShop(':memory:');
  t.after(() => db.close());
  const checkout = (key: string) => place(db, 'Night Owl', '', [{ productId: 1, quantity: 1 }], key);
  const first = checkout('first');
  assert.deepEqual(checkout('first'), first);
  assert.equal(orders(db).length, 1);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id=1').get()?.stock, 13);
  assert.notEqual(checkout('second').id, first.id);
});

test('reopening the cart before the checkout reply creates only one order', async t => {
  const db = openShop(':memory:');
  t.after(() => db.close());
  const location = { hash: '#cart' };
  let navigate: () => void;
  let form: { onsubmit(event: object): Promise<void> };
  const noop = () => {};
  const node = () => ({ append: noop, prepend: noop, replaceChildren: noop, setAttribute: noop });
  let release!: () => void;
  const delay = new Promise<void>(resolve => { release = resolve; });
  let posts = 0;
  const globals = {
    location,
    document: {
      querySelector: node, querySelectorAll: () => [],
      createElement(tag: string) {
        const element = { ...node(), value: tag === 'input' ? 'Night Owl' : '', onsubmit: async () => {} };
        if (tag === 'form') form = element;
        return element;
      }
    },
    window: { scrollTo: noop, setTimeout: noop, addEventListener(_: string, fn: () => void) { navigate = fn; } },
    localStorage: { getItem: () => '{"1":1}', setItem: noop },
    async fetch(_: string, options: RequestInit) {
      if (!options.body) return Response.json([{ id: 1, price: 100, stock: 14 }]);
      const { name, note, items, requestId } = JSON.parse(String(options.body));
      const result = place(db, name, note, items, requestId);
      if (++posts === 1) await delay;
      return Response.json(result);
    }
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  await import('./public/client.ts');
  const tick = () => new Promise<void>(resolve => setImmediate(resolve));
  await tick();
  const first = form!.onsubmit({ preventDefault: noop });
  for (const hash of ['#products', '#cart']) {
    location.hash = hash;
    navigate!();
    await tick();
  }
  const retry = form!.onsubmit({ preventDefault: noop });
  release();
  await Promise.all([first, retry]);
  assert.equal(orders(db).length, 1);
});

test('reopening preserves sales and repeated resets restore the same starting data', t => {
  const folder = mkdtempSync(join(tmpdir(), 'moonlight-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = join(folder, 'test.sqlite');
  const db = openShop(file);
  const original = db.prepare('SELECT * FROM products ORDER BY id').all();
  place(db, 'Sky', '', [{ productId: 2, quantity: 1 }]);
  db.exec("INSERT INTO messages(name,message) VALUES('Sky','Tea')");
  db.close();
  const reopened = openShop(file);
  assert.equal(orders(reopened).length, 1);
  reopened.close();
  for (let i = 0; i < 2; i++) {
    const restored = openShop(file, true);
    assert.deepEqual(restored.prepare('SELECT * FROM products ORDER BY id').all(), original);
    assert.deepEqual(orders(restored), []);
    assert.deepEqual(restored.prepare('SELECT * FROM messages').all(), []);
    restored.close();
  }
});
