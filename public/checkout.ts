let placingOrder = false;

export async function submitCheckout(send: () => Promise<void>) {
  if (placingOrder) return;
  placingOrder = true;
  try { await send(); }
  finally { placingOrder = false; }
}
