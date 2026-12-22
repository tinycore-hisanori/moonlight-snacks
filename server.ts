import { createApp } from './app.ts';
import { openShop } from './shop.ts';

createApp(openShop()).listen(4100, '127.0.0.1', () => {
  console.log('Moonlight Snacks: http://localhost:4100');
});
