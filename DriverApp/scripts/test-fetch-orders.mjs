import { fetchNewOrders } from '../src/services/amplifyDataService.js';

async function test() {
  try {
    const orders = await fetchNewOrders('Go Select');
    console.log('Successfully fetched pending orders count:', orders.length);
    console.log('First order:', JSON.stringify(orders[0], null, 2));
  } catch (err) {
    console.error('Error fetching new orders:', err);
  }
}

test();
