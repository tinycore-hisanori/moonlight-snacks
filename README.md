# Moonlight Snacks

A local, fictional night shop. Browse twelve snacks, adjust a cart, place or cancel orders, and leave suggestions. The counter runs from 8 PM to 4 AM; the site accepts advance orders during the day for the next night shift. There is no payment or delivery integration.

## Run

Use Node.js 24 and npm. From this directory:

```sh
npm install
npm start
```

Open http://localhost:4100. Express listens only on `127.0.0.1`. Startup compiles the TypeScript server and browser module into `dist/` and creates `moonlight.sqlite` if needed. All assets are local. Node may print an experimental SQLite warning.

- `npm run reset` rebuilds the shop tables with the original prices and stock, removing all orders and suggestions. Stop the server first. The browser cart is stored separately in local storage.
- `npm test` compiles the project and runs the Node test runner with isolated in-memory databases. It writes server coverage to `lcov.info` in the project root.
- `npm run build` type-checks and emits JavaScript without starting the server.

## Local data and API

There are no accounts. Everyone using this instance can see names, notes and messages and cancel any order. Use fictional details and keep the shop on loopback.

All prices and totals are integer US cents. Stock is reserved only at checkout. Checkout and cancellation each run in a SQLite transaction. Cancellation removes the order and returns its quantities to inventory.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/products` | Menu with current stock |
| GET | `/api/orders` | Active orders and line items |
| POST | `/api/orders` | JSON: `{"name":"Sky","note":"Side door","items":[{"productId":1,"quantity":2}]}` |
| DELETE | `/api/orders/:id` | Cancel an order |
| GET | `/api/messages` | Suggestions, newest first |
| POST | `/api/messages` | JSON: `{"name":"Sky","message":"More tea, please!"}` |
| GET | `/api/debug/counts` | Only with `NODE_ENV=test`: `orders`, `messages`, `totalStock` |

Names are required (80 characters maximum). Notes are optional; messages are required. Both allow up to 500 characters.

MIT licensed. See [LICENSE](LICENSE).
