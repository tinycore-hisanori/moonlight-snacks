import { openShop } from './shop.ts';

openShop('moonlight.sqlite', true).close();
console.log('Restored the original menu and cleared orders and messages.');
