import test,{afterEach}from'node:test';
import assert from'node:assert/strict';
import{sweepSearchExpiries,createSweepHandler}from'../dist/sweep/index.mjs';
const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch;});
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
function fixture({failCancel=false,failConfirm=false,outsideRecentList=false}={}){
  process.env.STRIPE_SECRET_KEY='sk_test_fixture_only';process.env.GRAPHQL_ENDPOINT='https://graphql.example.test';process.env.GRAPHQL_API_KEY='fixture-only';
  process.env.SEARCH_EXPIRY_CUTOVER_AT=new Date(Date.now()-180000).toISOString();
  let order={id:'order-recovery',userId:'passenger-1',status:'PENDING',createdAt:new Date(Date.now()-120000).toISOString(),updatedAt:new Date(Date.now()-119000).toISOString(),
    carId:null,scheduledFor:null,paymentProvider:'STRIPE',paymentIntentId:'pi_recovery',paymentStatus:'AUTHORIZED'};
  let receipt={id:'pi_recovery',status:'requires_capture',amount_received:0,amount_capturable:3800,metadata:{orderId:order.id}};
  const calls=[];
  globalThis.fetch=async(url,options={})=>{
    const path=String(url);calls.push({url:path,method:options.method??'GET'});
    if(path.startsWith('https://api.stripe.com/v1/payment_intents/search?')){
      assert.match(new URL(path).searchParams.get('query'),/status:'requires_capture' AND created>=/);
      return json({data:receipt.status==='requires_capture'?[receipt]:[],has_more:false});
    }
    if(path.startsWith('https://api.stripe.com/v1/payment_intents?'))return json({data:outsideRecentList?[]:[receipt],has_more:false});
    if(path==='https://api.stripe.com/v1/payment_intents/pi_recovery')return json(receipt);
    if(path.endsWith('/cancel')){
      assert.equal(order.status,'CANCELLED');assert.equal(order.paymentStatus,'AUTHORIZED');
      assert.equal(options.headers['Idempotency-Key'],'search-expiry:order-recovery:pi_recovery');
      assert.equal(new URLSearchParams(options.body).get('cancellation_reason'),'abandoned');
      if(failCancel){failCancel=false;return json({},503);}
      receipt={...receipt,status:'canceled',amount_capturable:0};return json(receipt);
    }
    assert.equal(path,process.env.GRAPHQL_ENDPOINT);
    const{query,variables}=JSON.parse(options.body);
    if(query.includes('query SearchExpiryOrder'))return json({data:{getOrder:order}});
    if(query.includes('mutation ConfirmSearchRelease')&&failConfirm){failConfirm=false;return json({errors:[{message:'storage unavailable'}]});}
    assert.match(query,/ExpireUnassignedSearch|ConfirmSearchRelease/);
    order={...order,...variables.input};return json({data:{updateOrder:order}});
  };
  return{calls,order:()=>order,receipt:()=>receipt};
}
test('server recovery releases a hold without any running passenger app',async()=>{
  const f=fixture();assert.equal((await sweepSearchExpiries()).released,1);
  assert.equal(f.order().paymentStatus,'CANCELED');assert.equal(f.receipt().amount_capturable,0);assert.equal(f.receipt().amount_received,0);
  assert.ok(!f.calls.some(x=>x.url.endsWith('/capture')||x.url.includes('/refund')));
});
test('an older hold is recovered even if recent completed payments pushed it outside the list',async()=>{
  const f=fixture({outsideRecentList:true});assert.equal((await sweepSearchExpiries()).released,1);
  assert.equal(f.receipt().status,'canceled');assert.equal(f.order().paymentStatus,'CANCELED');
});
test('server recovery retries a failed bank release on the next run',async()=>{
  const f=fixture({failCancel:true});assert.equal((await sweepSearchExpiries()).failed,1);
  assert.equal(f.order().status,'CANCELLED');assert.equal(f.receipt().status,'requires_capture');
  assert.equal((await sweepSearchExpiries()).released,1);assert.equal(f.receipt().status,'canceled');
});
test('a canceled Stripe receipt repairs a lost database confirmation without canceling twice',async()=>{
  const f=fixture({failConfirm:true});assert.equal((await sweepSearchExpiries()).failed,1);assert.equal(f.receipt().status,'canceled');
  assert.equal((await sweepSearchExpiries()).released,1);
  assert.equal(f.calls.filter(x=>x.url.endsWith('/cancel')).length,1);
});
test('the minute event does not invoke the completed-trip capture path',async()=>{
  let legacy=0;const handler=createSweepHandler(async()=>({released:1}),async()=>{legacy++;return{legacy:true};});
  assert.deepEqual(await handler({source:'godeluxe.search-expiry'}),{checked:true});assert.equal(legacy,0);
  assert.deepEqual(await handler({source:'aws.events'}),{legacy:true});assert.equal(legacy,1);
});
test('a recovery outage does not break the existing completed-trip job',async()=>{
  let legacy=0;const handler=createSweepHandler(async()=>{throw Error('unavailable');},async()=>{legacy++;return{legacy:true};});
  assert.deepEqual(await handler({source:'aws.events'}),{legacy:true});assert.equal(legacy,1);
});
