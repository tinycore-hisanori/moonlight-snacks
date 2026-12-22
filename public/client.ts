import type { Product, Order, Message } from '../shop.ts';

const view = document.querySelector<HTMLElement>('#view')!;
const status = document.querySelector<HTMLElement>('#status')!;
const count = document.querySelector<HTMLElement>('#count')!;
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
let products: Product[] = [];
let category = 'All';
let cart: Record<number, number> = {};
let timer: number;
let revision = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...children);
  return node;
}

function button(label: string, click: () => void, cls = '') {
  const node = el('button', cls, label);
  node.type = 'button';
  node.onclick = click;
  return node;
}

function notify(message: string) {
  status.textContent = message;
  clearTimeout(timer);
  timer = window.setTimeout(() => status.textContent = '', 3500);
}

async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Please try again.');
  return result;
}

function save() {
  count.textContent = String(Object.values(cart).reduce((sum, value) => sum + value, 0));
  try { localStorage.setItem('moonlight-cart', JSON.stringify(cart)); } catch { /* Session-only cart */ }
}

function heading(title: string, ...extras: HTMLElement[]) {
  return el('div', 'heading row', el('h2', '', title), ...extras);
}

function catalog() {
  const filters = el('div', 'filters');
  for (const label of ['All', 'Sweet', 'Savory', 'Baked', 'Drinks']) {
    const chip = button(label, () => { category = label; catalog(); });
    chip.setAttribute('aria-pressed', String(category === label));
    filters.append(chip);
  }
  const grid = el('div', 'grid');
  for (const p of products) {
    if (category !== 'All' && p.category !== category) continue;
    const add = button('Add to cart', () => {
      cart[p.id] = (cart[p.id] ?? 0) + 1;
      save();
      notify(`${p.name} added to cart`);
      update();
    });
    function update() {
      add.disabled = (cart[p.id] ?? 0) >= p.stock;
      add.textContent = !p.stock ? 'Sold out' : add.disabled ? 'All in cart' : 'Add to cart';
    }
    update();
    grid.append(el('article', 'product',
      el('div', `art ${p.category}`, el('span', '', p.emoji)),
      el('div', 'info', el('h3', '', p.name), el('div', 'row', el('span', 'price', money(p.price)),
        el('span', p.stock <= 5 ? 'stock low' : 'stock', `${p.stock} in stock`)), add)));
  }
  view.replaceChildren(heading('Tonight’s menu', filters), grid);
}

function entryForm(checkout: boolean, send: (name: string, body: string) => Promise<void>) {
  const name = el('input');
  name.required = true;
  name.maxLength = 80;
  name.autocomplete = 'name';
  const body = el('textarea');
  body.required = !checkout;
  body.maxLength = 500;
  const submit = el('button', '', checkout ? 'Place order' : 'Send');
  const form = el('form', '', el('label', '', checkout ? 'Customer name' : 'Name', name),
    el('label', '', checkout ? 'Delivery note (optional)' : 'Message', body), submit);
  form.onsubmit = async event => {
    event.preventDefault();
    if (!name.value.trim() || (!checkout && !body.value.trim())) return notify('Please fill in the required fields.');
    submit.disabled = true;
    try { await send(name.value, body.value); }
    catch (err) { notify((err as Error).message); }
    finally { submit.disabled = false; }
  };
  return form;
}

let pending: { payload: string; requestId: string } | undefined;

function showCart() {
  const lines = el('div', 'stack');
  const total = el('strong', 'price');
  const form = entryForm(true, async (name, note) => {
    const items = Object.entries(cart).map(([id, quantity]) => ({ productId: Number(id), quantity }));
    lines.inert = true;
    try {
      const payload = JSON.stringify([name, note, items]);
      if (pending?.payload !== payload) pending = { payload, requestId: crypto.randomUUID() };
      const attempt = pending;
      await api('orders', 'POST', { name, note, items, requestId: attempt.requestId });
      if (pending !== attempt) return;
      pending = undefined;
      cart = {};
      save();
      location.hash = 'orders';
      notify('Order placed for the night shift!');
    } catch (err) {
      products = await api<Product[]>('products');
      redraw();
      throw err;
    } finally { lines.inert = false; }
  });
  form.prepend(el('div', 'row', el('h3', '', 'Total'), total), el('small', '', 'Night deliveries only · 8 PM – 4 AM. Daytime orders are queued for tonight.'));
  view.replaceChildren(heading('Your cart'), el('div', 'columns', lines, form));
  function redraw() {
    lines.replaceChildren();
    let sum = 0;
    for (const p of products) {
      const qty = cart[p.id];
      if (!qty) continue;
      sum += qty * p.price;
      const change = (n: number) => {
        if (n) cart[p.id] = n;
        else delete cart[p.id];
        save();
        redraw();
      };
      const minus = button('−', () => change(qty - 1));
      minus.disabled = qty === 1;
      const plus = button('+', () => change(qty + 1));
      plus.disabled = qty >= p.stock;
      lines.append(el('article', 'panel', el('div', 'row', el('h3', '', `${p.emoji} ${p.name}`), money(qty * p.price)),
        el('div', 'row', el('div', 'step', minus, String(qty), plus), button('Remove', () => change(0), 'secondary')),
        qty > p.stock ? el('p', '', `Only ${p.stock} in stock. Reduce quantity or remove.`) : ''));
    }
    total.textContent = money(sum);
    if (!sum) {
      const link = el('a', 'action', 'Browse snacks');
      link.href = '#products';
      view.replaceChildren(heading('Your cart'), el('div', 'empty', el('p', '', 'Your cart is empty.'), el('br'), link));
    }
  }
  redraw();
}

function showOrders(orders: Order[]) {
  const list = el('div', 'stack');
  if (!orders.length) list.append(el('div', 'empty', 'No orders yet.'));
  for (const order of orders) {
    const cancel = button('Cancel order', async () => {
      cancel.disabled = true;
      try {
        await api(`orders/${order.id}`, 'DELETE');
        notify('Order cancelled. Stock restored.');
        await render();
      } catch (err) { notify((err as Error).message); cancel.disabled = false; }
    }, 'secondary');
    list.append(el('article', 'panel', el('div', 'row', el('h3', '', `#${order.id} · ${order.name}`), cancel),
      ...order.items.map(item => el('p', '', `${item.emoji} ${item.name} × ${item.quantity} · ${money(item.price * item.quantity)}`)),
      order.note ? el('p', '', `Delivery note: ${order.note}`) : '', el('strong', 'price', `Total ${money(order.total)}`)));
  }
  view.replaceChildren(heading('Orders'), list);
}

function suggestions(messages: Message[]) {
  const form = entryForm(false, async (name, message) => {
    await api('messages', 'POST', { name, message });
    notify('Thanks for your suggestion!');
    await render();
  });
  const list = el('div', 'stack');
  if (!messages.length) list.append(el('div', 'empty', 'Be the first to suggest a snack.'));
  for (const m of messages) list.append(el('article', 'panel', el('h3', '', m.name), el('p', '', m.message)));
  view.replaceChildren(heading('Suggestion box'), el('div', 'columns', form, list));
}

async function render() {
  const current = ++revision;
  const page = ['#orders', '#cart', '#suggestions'].includes(location.hash) ? location.hash : '#products';
  document.querySelector<HTMLElement>('#hero')!.hidden = page !== '#products';
  for (const a of document.querySelectorAll<HTMLAnchorElement>('nav a:not(.brand)')) {
    if (a.hash === page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  view.textContent = 'Loading…';
  try {
    if (page === '#orders') {
      const data = await api<Order[]>('orders');
      if (current === revision) showOrders(data);
    } else if (page === '#suggestions') {
      const data = await api<Message[]>('messages');
      if (current === revision) suggestions(data);
    } else {
      const data = await api<Product[]>('products');
      if (current !== revision) return;
      products = data;
      if (page === '#cart') showCart();
      else catalog();
    }
  } catch {
    if (current === revision) view.replaceChildren('Unable to load the shop. ', button('Retry', render));
  }
}

try {
  const stored = JSON.parse(localStorage.getItem('moonlight-cart') ?? '{}');
  for (const [id, qty] of Object.entries(stored)) {
    if (/^([1-9]|1[0-2])$/.test(id) && typeof qty === 'number' && Number.isSafeInteger(qty) && qty > 0) cart[Number(id)] = qty;
  }
} catch { /* Discard unreadable saved carts. */ }
save();
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); void render(); });
void render();
