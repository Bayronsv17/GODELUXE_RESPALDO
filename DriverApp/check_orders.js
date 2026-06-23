const { Amplify } = require('aws-amplify');
const awsconfig = require('./src/aws-exports').default;
Amplify.configure(awsconfig);
const { client } = require('./src/services/amplifyConfig');

async function checkOrders() {
  const query = `
    query ListOrders {
      listOrders(limit: 1000) {
        items {
          id createdAt paymentIntentId paymentStatus fareTotal status
        }
      }
    }
  `;
  try {
    const res = await client.graphql({ query });
    const items = res.data.listOrders.items;
    items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    console.log(JSON.stringify(items.slice(0, 10), null, 2));
  } catch (err) {
    console.error(err);
  }
}
checkOrders();
