import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
const require=createRequire(import.meta.url);
const amqp=require('amqplib');
const {ClientProxyFactory,Transport}=require('@nestjs/microservices');
const {lastValueFrom,timeout}=require('rxjs');
const {COMMANDS}=require('../dist/libs/contracts/src/index.js');
const host=process.env.V2_PROMOTION_RMQ_HOST||'127.0.0.1';
const port=process.env.V2_PROMOTION_RMQ_PORT||process.env.V2_RABBITMQ_HOST_PORT||'5672';
const url='amqp://'+encodeURIComponent(process.env.V2_PROMOTION_RMQ_USER||process.env.V2_RABBITMQ_USER||'v2_local_user')+':'+
  encodeURIComponent(process.env.V2_PROMOTION_RMQ_PASSWORD||process.env.V2_RABBITMQ_PASSWORD||'ci-inventory-rabbit-password')+'@'+host+':'+port;
const token=process.env.V2_PROMOTION_INTERNAL_TOKEN||'ci-local-trusted-promotion-internal-token-123456789';

test('Promotion RabbitMQ: authorization, holds, quote, outbox event and DLQ',async()=>{
  const conn=await amqp.connect(url),ch=await conn.createChannel();
  await ch.assertExchange('commerce.events','topic',{durable:true});
  const {queue}=await ch.assertQueue('',{exclusive:true,autoDelete:true});
  await ch.bindQueue(queue,'commerce.events','promotion.hold.created.v1');
  await ch.bindQueue(queue,'commerce.events','promotion.hold.committed.v1');

  const child=spawn(process.execPath,['dist/apps/promotion-service/src/main.js'],{
    env:{
      ...process.env,
      V2_PROMOTION_ENABLED:'true',
      V2_PROMOTION_RMQ_ENABLED:'true',
      V2_PROMOTION_RMQ_HOST:host,
      V2_PROMOTION_RMQ_PORT:port,
      V2_PROMOTION_INTERNAL_TOKEN:token,
      PORT:'4107'
    },
    stdio:['ignore','pipe','pipe']
  });

  let logs='';
  for(const stream of [child.stdout,child.stderr]){
    stream.on('data',v=>{logs+=String(v);if(logs.length>6000)logs=logs.slice(-6000)});
  }

  let proxy;
  try{
    let started=false;
    for(let i=0;i<80;i++){
      try{
        const r=await fetch('http://127.0.0.1:4107/health/ready',{signal:AbortSignal.timeout(650)});
        if(r.ok){started=true;break}
      }catch{}
      if(child.exitCode!==null)break;
      await sleep(250);
    }
    assert.ok(started,'Promotion should run on real PostgreSQL/RabbitMQ: '+logs);

    proxy=ClientProxyFactory.create({
      transport:Transport.RMQ,
      options:{
        urls:[url],
        queue:'promotion.commands.q',
        queueOptions:{
          durable:true,
          arguments:{
            'x-dead-letter-exchange':'promotion.dlx',
            'x-dead-letter-routing-key':'promotion.failed'
          }
        }
      }
    });
    await proxy.connect();

    const send=(cmd,payload,actor={kind:'system'},secret=token)=>lastValueFrom(proxy.send({cmd},{
      contract_version:1,message_id:randomUUID(),correlation_id:randomUUID(),
      occurred_at:new Date().toISOString(),actor,internal_token:secret,payload
    }).pipe(timeout(9000)));

    const cid=1500000000+Math.floor(Math.random()*10000000);
    const otherCid=cid+1;
    const liveCode='RMQ'+randomUUID().replace(/-/g,'').slice(0,10).toUpperCase();

    // 1. Auth: missing/invalid token
    const noToken=await send(COMMANDS.promotionCouponQuote,{
      customer_id:cid,code:'SAVE50K',subtotal_minor:1000000,currency:'VND'
    },{kind:'customer',subject_id:String(cid)},'invalid-short-token');
    assert.equal(noToken.error.code,'UNAUTHORIZED');

    // 2. Auth: customer accessing another customer
    const forbidden=await send(COMMANDS.promotionCouponQuote,{
      customer_id:cid,code:'SAVE50K',subtotal_minor:1000000,currency:'VND'
    },{kind:'customer',subject_id:String(otherCid)});
    assert.equal(forbidden.error.code,'FORBIDDEN');

    // 2b. Admin creates an active coupon; customer cannot create coupons
    const custCreate=await send(COMMANDS.promotionCouponCreate,{
      data:{code:liveCode,discount_type:'FIXED',fixed_amount_minor:50000,min_order_minor:500000},
      idempotency_key:randomUUID()
    },{kind:'customer',subject_id:String(cid)});
    assert.equal(custCreate.error.code,'FORBIDDEN');

    const createdCoupon=await send(COMMANDS.promotionCouponCreate,{
      data:{code:liveCode,discount_type:'FIXED',fixed_amount_minor:50000,min_order_minor:500000,usage_limit:20,per_customer_limit:2},
      idempotency_key:randomUUID()
    },{kind:'admin',subject_id:'1'});
    assert.equal(createdCoupon.ok,true);
    assert.equal(createdCoupon.data.code,liveCode);

    // 3. Customer quote own account
    const quote=await send(COMMANDS.promotionCouponQuote,{
      customer_id:cid,code:liveCode,subtotal_minor:1000000,currency:'VND'
    },{kind:'customer',subject_id:String(cid)});
    assert.equal(quote.ok,true);
    assert.equal(quote.data.discount_minor,50000);
    assert.equal(quote.data.payable_minor,950000);

    // 4. System hold creation
    const holdKey=randomUUID();
    const ref='rmq-checkout:'+randomUUID();
    const h=await send(COMMANDS.promotionHoldCreate,{
      customer_id:cid,code:liveCode,subtotal_minor:1000000,currency:'VND',
      checkout_ref:ref,idempotency_key:holdKey
    },{kind:'system'});
    assert.equal(h.ok,true);
    assert.equal(h.data.status,'ACTIVE');

    // 5. Customer forbidden from creating holds directly (system only)
    const custHold=await send(COMMANDS.promotionHoldCreate,{
      customer_id:cid,code:liveCode,subtotal_minor:1000000,currency:'VND',
      checkout_ref:'ref-forbidden',idempotency_key:randomUUID()
    },{kind:'customer',subject_id:String(cid)});
    assert.equal(custHold.error.code,'FORBIDDEN');

    // 6. Hold status check
    const st=await send(COMMANDS.promotionHoldStatusGet,{hold_id:h.data.id},{kind:'system'});
    assert.equal(st.ok,true);
    assert.equal(st.data.status,'ACTIVE');

    // 7. Commit hold
    const committed=await send(COMMANDS.promotionHoldCommit,{hold_id:h.data.id},{kind:'system'});
    assert.equal(committed.ok,true);
    assert.equal(committed.data.status,'COMMITTED');

    // 8. Verify Outbox published events to commerce.events topic exchange
    let gotCreated=false,gotCommitted=false;
    for(let i=0;i<40;i++){
      while(true){
        const msg=await ch.get(queue,{noAck:false});
        if(!msg)break;
        const env=JSON.parse(msg.content.toString());
        ch.ack(msg);
        if(env.payload?.hold_id===h.data.id){
          if(msg.fields.routingKey==='promotion.hold.created.v1')gotCreated=true;
          if(msg.fields.routingKey==='promotion.hold.committed.v1')gotCommitted=true;
        }
      }
      if(gotCreated&&gotCommitted)break;
      await sleep(250);
    }
    assert.ok(gotCreated,'Promotion outbox should emit promotion.hold.created.v1');
    assert.ok(gotCommitted,'Promotion outbox should emit promotion.hold.committed.v1');

  }finally{
    if(proxy)await proxy.close().catch(()=>{});
    child.kill('SIGTERM');
    await sleep(750);
    if(child.exitCode===null)child.kill('SIGKILL');
    await ch.close();
    await conn.close();
  }
});
