import test from 'node:test';
import assert from 'node:assert/strict';
import {expireSearchPayment} from '../dist/core/index.mjs';
import {createExpiryApi} from '../dist/api/index.mjs';

const now=Date.parse('2026-10-28T22:00:00.000Z');
const cutoverAt='2026-10-28T21:00:00.000Z';
const initial={id:'order-1',userId:'passenger-1',status:'PENDING',createdAt:new Date(now-90_000).toISOString(),updatedAt:new Date(now-89_000).toISOString(),
  carId:null,scheduledFor:null,paymentProvider:'STRIPE',paymentIntentId:'pi_1',paymentStatus:'AUTHORIZED'};
const receipt={id:'pi_1',status:'requires_capture',amount_received:0,amount_capturable:3800,metadata:{orderId:'order-1'}};

function fixture(changes={},options={}){
  let order={...initial,...changes};let intent={...receipt,...options.intent};
  const calls=[];let failCancel=options.failCancel;let failConfirm=options.failConfirm;let raced=false;
  const graphql=async(query,variables)=>{
    if(query.includes('query SearchExpiryOrder'))return{getOrder:{...order}};
    if(query.includes('mutation ExpireUnassignedSearch')){
      calls.push('close');
      const conditions=variables.condition.and;
      assert.ok(conditions.some(x=>x.status?.eq===order.status));
      assert.ok(conditions.some(x=>x.updatedAt?.eq===order.updatedAt));
      assert.ok(conditions.some(x=>x.or?.some(c=>c.carId?.attributeExists===false)));
      if(options.race&&!raced){raced=true;order={...order,status:'ACCEPTED',carId:'driver-car'};throw Error('ConditionalCheckFailedException');}
      if(options.storageFailure)throw Error('storage unavailable');
      order={...order,...variables.input};return{updateOrder:{...order}};
    }
    assert.match(query,/mutation ConfirmSearchRelease/);calls.push('confirm');
    if(failConfirm){failConfirm=false;throw Error('storage unavailable after Stripe release');}
    order={...order,...variables.input};return{updateOrder:{...order}};
  };
  const readIntent=async(id)=>{calls.push('read-payment');assert.equal(id,intent.id);return{...intent};};
  const cancelIntent=async(id,orderId)=>{
    calls.push('cancel-payment');assert.equal(order.status,'CANCELLED');assert.equal(order.carId,null);
    assert.equal(id,'pi_1');assert.equal(orderId,'order-1');
    if(failCancel){failCancel=false;throw Error('Stripe unavailable');}
    intent={...intent,status:'canceled',amount_capturable:0};return{...intent};
  };
  return{calls,order:()=>order,intent:()=>intent,
    run:(extra={})=>expireSearchPayment({orderId:'order-1',passengerSub:'passenger-1',graphql,readIntent,cancelIntent,now,cutoverAt,...extra})};
}

test('at 90 seconds closes the canonical search before releasing the hold',async()=>{
  const f=fixture();assert.equal((await f.run()).outcome,'released');
  assert.deepEqual(f.calls,['read-payment','close','cancel-payment','confirm']);
  assert.equal(f.order().paymentStatus,'CANCELED');assert.equal(f.intent().amount_received,0);assert.equal(f.intent().amount_capturable,0);
});
test('before the deadline nothing is canceled',async()=>{
  const f=fixture({createdAt:new Date(now-89_000).toISOString()});
  assert.deepEqual(await f.run(),{outcome:'not_due',orderId:'order-1',retryAfterMs:1000});assert.deepEqual(f.calls,[]);
});
test('a competing driver claim wins without releasing its payment',async()=>{
  const f=fixture({}, {race:true});assert.equal((await f.run()).outcome,'assigned');
  assert.equal(f.order().status,'ACCEPTED');assert.ok(!f.calls.includes('cancel-payment'));
});
test('already assigned and completed trips are untouched',async()=>{
  for(const status of ['ACCEPTED','ARRIVED','IN_PROGRESS','COMPLETED']){
    const f=fixture({status,carId:'car-1'});assert.equal((await f.run()).outcome,'assigned');assert.deepEqual(f.calls,[]);
  }
});
test('storage failure before closing never releases a hold',async()=>{
  const f=fixture({}, {storageFailure:true});await assert.rejects(f.run());assert.ok(!f.calls.includes('cancel-payment'));assert.equal(f.order().status,'PENDING');
});
test('Stripe failure preserves the canceled Order and payment link for the next server run',async()=>{
  const f=fixture({}, {failCancel:true});await assert.rejects(f.run());
  assert.equal(f.order().status,'CANCELLED');assert.equal(f.order().paymentIntentId,'pi_1');assert.equal(f.order().paymentStatus,'AUTHORIZED');
  assert.equal((await f.run({passengerSub:undefined})).outcome,'released');assert.equal(f.order().paymentStatus,'CANCELED');
});
test('a lost confirmation after release retries without another Stripe cancellation',async()=>{
  const f=fixture({}, {failConfirm:true});await assert.rejects(f.run());assert.equal(f.intent().status,'canceled');
  assert.equal((await f.run()).outcome,'released');assert.equal(f.calls.filter(x=>x==='cancel-payment').length,1);
});
test('duplicate expiry requests reuse the already released payment',async()=>{
  const f=fixture();await f.run();await f.run();assert.equal(f.calls.filter(x=>x==='cancel-payment').length,1);
});
test('an unrelated passenger cannot inspect or cancel the Order',async()=>{
  const f=fixture();await assert.rejects(f.run({passengerSub:'other'}),error=>error.code==='ORDER_NOT_FOUND');assert.deepEqual(f.calls,[]);
});
test('a different payment or metadata never reaches cancellation',async()=>{
  for(const options of [{intent:{metadata:{orderId:'another-order'}}},{intent:{status:'succeeded',amount_received:3800}}]){
    const f=fixture({},options);await assert.rejects(f.run());assert.ok(!f.calls.includes('close'));assert.ok(!f.calls.includes('cancel-payment'));
  }
  const f=fixture();await assert.rejects(f.run({paymentIntentId:'pi_other'}));assert.deepEqual(f.calls,[]);
});
test('cash searches close without touching Stripe',async()=>{
  const f=fixture({paymentProvider:'CASH',paymentIntentId:null});assert.equal((await f.run()).outcome,'no_payment');assert.deepEqual(f.calls,['close']);
});
test('a PaymentIntent created before its Order link was saved can be recovered safely',async()=>{
  const f=fixture({paymentProvider:null,paymentIntentId:null});assert.equal((await f.run({paymentIntentId:'pi_1'})).outcome,'released');
  assert.equal(f.order().paymentIntentId,'pi_1');assert.equal(f.order().paymentProvider,'STRIPE');
});

test('a canceled unassigned Order with a late payment can be durably linked and released',async()=>{
  const f=fixture({status:'CANCELLED',paymentProvider:null,paymentIntentId:null});
  assert.equal((await f.run({paymentIntentId:'pi_1'})).outcome,'released');
  assert.equal(f.order().paymentIntentId,'pi_1');assert.equal(f.order().paymentStatus,'CANCELED');
});
test('scheduled trips and pre-activation Orders remain excluded',async()=>{
  for(const changes of [{scheduledFor:'2026-11-01T00:00:00Z'},{createdAt:'2026-10-28T20:59:59Z'}]){
    const f=fixture(changes);assert.equal((await f.run()).outcome,'not_eligible');assert.deepEqual(f.calls,[]);
  }
  const f=fixture();await assert.rejects(f.run({cutoverAt:''}));assert.deepEqual(f.calls,[]);
});

const event=body=>({body:JSON.stringify(body),headers:{authorization:'Bearer fixture-token'},requestContext:{http:{method:'POST'}}});
test('expiry endpoint requires verified identity and forwards only that passenger identity',async()=>{
  const calls=[];const handler=createExpiryApi({verify:async()=>({sub:'passenger-1'}),expirePayment:async args=>{calls.push(args);return{outcome:'released',orderId:args.orderId};},delegate:async()=>({legacy:true})});
  const response=await handler(event({action:'expireSearch',orderId:'order-1',paymentIntentId:'pi_1',passengerSub:'attacker'}));
  assert.equal(response.statusCode,200);assert.equal(calls[0].passengerSub,'passenger-1');
  assert.deepEqual(await handler(event({action:'capture'})),{legacy:true});
  const denied=createExpiryApi({verify:async()=>{throw Error();},expirePayment:async()=>{throw Error('must not run');},delegate:async()=>{}});
  assert.equal((await denied(event({action:'expireSearch',orderId:'order-1'}))).statusCode,401);
});
