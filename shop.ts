import { DatabaseSync } from 'node:sqlite';

const menu = [
  ['Honey Moon Croissant', '🥐', 'Baked', 425, 14],
  ['Nebula Berry Soda', '🥤', 'Drinks', 350, 9],
  ['Starlight Dango', '🍡', 'Sweet', 375, 12],
  ['Midnight Onigiri', '🍙', 'Savory', 450, 5],
  ['Eclipse Donut', '🍩', 'Sweet', 325, 8],
  ['Comet Chili Ramen', '🍜', 'Savory', 695, 11],
  ['Lunar Milk Tea', '🧋', 'Drinks', 495, 17],
  ['Twilight Shortcake', '🍰', 'Baked', 550, 4],
  ['Orbit Butter Pretzel', '🥨', 'Baked', 375, 10],
  ['Aurora Swirl', '🍦', 'Sweet', 425, 13],
  ['Night Owl Cocoa', '☕', 'Drinks', 395, 16],
  ['Meteor Dumplings', '🥟', 'Savory', 575, 7]
] as const;

export type Product = { id: number; name: string; emoji: string; category: string; price: number; stock: number };
export type Item = { productId: number; quantity: number };
export type Order = { id: number; name: string; note: string; total: number; items: (Item & Pick<Product, 'name' | 'price' | 'emoji'>)[] };
export type Message = { id: number; name: string; message: string };

export class ShopError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function text(value: unknown, max: number, required = true) {
  if (typeof value !== 'string' || (required && !value.trim()) || value.length > max || value.includes('\0')) {
    throw new ShopError(`Enter ${required ? '1' : '0'}–${max} characters.`);
  }
  return value.trim();
}

export function cartLines(items: unknown): Item[] {
  if (!Array.isArray(items) || !items.length || items.length > menu.length) throw new ShopError('Invalid cart.');
  const seen = new Set<number>();
  return items.map(item => {
    const { productId, quantity } = item ?? {};
    if (!Number.isSafeInteger(productId) || productId < 1 || seen.has(productId) ||
        !Number.isSafeInteger(quantity) || quantity < 1) throw new ShopError('Invalid cart item.');
    seen.add(productId);
    return { productId, quantity };
  });
}

function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function openShop(file = 'moonlight.sqlite', reset = false) {
  const db = new DatabaseSync(file);
  transaction(db, () => {
    if (reset) db.exec('DROP TABLE IF EXISTS receipts; DROP TABLE IF EXISTS lines; DROP TABLE IF EXISTS orders; DROP TABLE IF EXISTS products; DROP TABLE IF EXISTS messages;');
    db.exec(`
      CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT, emoji TEXT, category TEXT, price INTEGER, stock INTEGER CHECK(stock >= 0));
      CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, note TEXT, total INTEGER);
      CREATE TABLE IF NOT EXISTS lines(orderId INTEGER REFERENCES orders ON DELETE CASCADE, productId INTEGER REFERENCES products, quantity INTEGER CHECK(quantity > 0), price INTEGER, PRIMARY KEY(orderId, productId));
      CREATE TABLE IF NOT EXISTS receipts(requestId TEXT PRIMARY KEY, payload TEXT, orderId INTEGER, total INTEGER);
      CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, name TEXT, message TEXT);
    `);
    const seed = db.prepare('INSERT OR IGNORE INTO products VALUES(?,?,?,?,?,?)');
    menu.forEach((row, i) => seed.run(i + 1, ...row));
  });
  return db;
}

export function place(db: DatabaseSync, name: string, note: string, items: Item[], requestId?: string) {
  return transaction(db, () => {
    const payload = JSON.stringify([name, note, items]);
    if (requestId) {
      const receipt = db.prepare('SELECT * FROM receipts WHERE requestId=?').get(requestId);
      if (receipt) {
        if (receipt.payload !== payload) throw new ShopError('Request ID already used for another order.', 409);
        return { id: Number(receipt.orderId), total: Number(receipt.total) };
      }
    }
    const id = db.prepare('INSERT INTO orders(name,note,total) VALUES(?,?,0)').run(name, note).lastInsertRowid;
    let total = 0;
    for (const { productId, quantity } of items) {
      const row = db.prepare('UPDATE products SET stock=stock-? WHERE id=? AND stock>=? RETURNING price').get(quantity, productId, quantity);
      if (!row) throw new ShopError('Item unavailable. Check the quantities in your cart.', 409);
      total += Number(row.price) * quantity;
      db.prepare('INSERT INTO lines VALUES(?,?,?,?)').run(id, productId, quantity, row.price);
    }
    db.prepare('UPDATE orders SET total=? WHERE id=?').run(total, id);
    if (requestId) db.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(requestId, payload, id, total);
    return { id, total };
  });
}

export function orders(db: DatabaseSync) {
  const lines = db.prepare(`SELECT productId, quantity, lines.price, name, emoji FROM lines
    JOIN products ON products.id=productId WHERE orderId=? ORDER BY productId`);
  return db.prepare('SELECT * FROM orders ORDER BY id DESC').all().map(order => ({ ...order, items: lines.all(order.id) }));
}

export function cancel(db: DatabaseSync, id: number) {
  transaction(db, () => {
    db.prepare(`UPDATE products SET stock=stock+lines.quantity FROM lines
      WHERE products.id=lines.productId AND lines.orderId=?`).run(id);
    if (!db.prepare('DELETE FROM orders WHERE id=?').run(id).changes) throw new ShopError('Order not found.', 404);
  });
}
