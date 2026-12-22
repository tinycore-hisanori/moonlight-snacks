import express, { type ErrorRequestHandler } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { cancel, cartLines, orders, place, ShopError, text } from './shop.ts';

export function createApp(db: DatabaseSync) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    next();
  });
  app.use('/api', express.json({ limit: '16kb' }));
  app.get('/api/products', (_req, res) => res.json(db.prepare('SELECT * FROM products ORDER BY id').all()));
  app.get('/api/orders', (_req, res) => res.json(orders(db)));
  app.post('/api/orders', (req, res) => {
    const { name, note = '', items, requestId } = req.body ?? {};
    const key = requestId === undefined ? undefined : text(requestId, 80);
    res.status(201).json(place(db, text(name, 80), text(note, 500, false), cartLines(items), key));
  });
  app.delete('/api/orders/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id)) throw new ShopError('Invalid order number.');
    cancel(db, id);
    res.sendStatus(204);
  });
  app.get('/api/messages', (_req, res) => res.json(db.prepare('SELECT * FROM messages ORDER BY id DESC').all()));
  app.post('/api/messages', (req, res) => {
    const name = text(req.body?.name, 80);
    const message = text(req.body?.message, 500);
    const result = db.prepare('INSERT INTO messages(name,message) VALUES(?,?)').run(name, message);
    res.status(201).json({ id: result.lastInsertRowid, name, message });
  });
  if (process.env.NODE_ENV === 'test') {
    app.get('/api/debug/counts', (_req, res) => res.json(db.prepare(`SELECT
      (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM messages) AS messages,
      (SELECT SUM(stock) FROM products) AS totalStock`).get()));
  }
  app.use(express.static('dist/public'));
  app.use(express.static('public'));
  const errors: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ShopError) return res.status(err.status).json({ error: err.message });
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'Invalid request body.' });
    console.error(err);
    res.status(500).json({ error: 'Could not complete that request.' });
  };
  app.use(errors);
  return app;
}
