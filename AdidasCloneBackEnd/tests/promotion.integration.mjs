import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
const require=createRequire(import.meta.url);
const {PromotionDatabase}=require('../dist/apps/promotion-service/src/promotion/database.js');
const {PromotionService}=require('../dist/apps/promotion-service/src/promotion/promotion.service.js');
const key=()=>randomUUID();
const code=x=>e=>e?.code===x;
const mkCode=()=>'T'+randomUUID().replaceAll('-','').slice(0,12).toUpperCase();
const iso=ms=>new Date(Date.now()+ms).toISOString();
const customer=()=>1400000000+Math.floor(Math.random()*500000000);
test('Promotion P7: seed reconciliation, coupon rules, atomic holds and expiry on real PostgreSQL',async t=>{
  const db=new PromotionDatabase(),svc=new PromotionService(db);
  t.after(()=>db.onModuleDestroy());
  const make=(extra={})=>svc.createCoupon({code:mkCode(),discount_type:'PERCENT',percent_bps:1000,...extra},key());
  const counters=async c=>(await db.query('SELECT reserved_count,redeemed_count FROM promotion_coupons WHERE code=$1',[c])).rows[0];
  const hold=(u,c,subtotal,ref=randomUUID(),k=key())=>svc.hold(u,c,subtotal,'VND',ref,k,900);

  await t.test('V1 seed is reconciled: legacy redemptions replace the inflated used_count',async()=>{
    const r=await db.query(`SELECT
      (SELECT count(*)::integer FROM promotion_coupons WHERE id IN (2,4,5,7)) seeded,
      (SELECT count(*)::integer FROM promotion_holds WHERE source='LEGACY_IMPORT') legacy_holds,
      (SELECT redeemed_count FROM promotion_coupons WHERE code='SAVE50K') save50k,
      (SELECT legacy_used_count FROM promotion_coupons WHERE code='SAVE50K') save50k_v1,
      (SELECT count(*)::integer FROM promotion_coupons WHERE id IN (2,4,5,7) AND status='ACTIVE') active`);
    assert.deepEqual(r.rows[0],{seeded:4,legacy_holds:2,save50k:2,save50k_v1:8,active:2});
    const fresh=await make();
    assert.ok(fresh.id>7,'identity sequence must continue after the imported legacy ids');
  });

  await t.test('Admin lifecycle: strict validation, duplicate code, idempotency and optimistic versions',async()=>{
    const codeA=mkCode();
    const k=key();
    const created=await svc.createCoupon({code:codeA.toLowerCase(),discount_type:'FIXED',fixed_amount_minor:50000,
      min_order_minor:500000,usage_limit:5},k);
    assert.equal(created.code,codeA);assert.equal(created.version,1);assert.equal(created.status,'ACTIVE');
    const replay=await svc.createCoupon({code:codeA.toLowerCase(),discount_type:'FIXED',fixed_amount_minor:50000,
      min_order_minor:500000,usage_limit:5},k);
    assert.equal(replay.id,created.id);
    await assert.rejects(svc.createCoupon({code:codeA,discount_type:'FIXED',fixed_amount_minor:1},k),code('IDEMPOTENCY_CONFLICT'));
    await assert.rejects(svc.createCoupon({code:codeA,discount_type:'FIXED',fixed_amount_minor:1000},key()),code('CONFLICT'));
    const bad=[
      {code:mkCode(),discount_type:'PERCENT'},                                           // missing percent_bps
      {code:mkCode(),discount_type:'PERCENT',percent_bps:0},
      {code:mkCode(),discount_type:'PERCENT',percent_bps:10001},
      {code:mkCode(),discount_type:'PERCENT',percent_bps:1000,fixed_amount_minor:5},      // both
      {code:mkCode(),discount_type:'FIXED',fixed_amount_minor:100.5},                     // float money
      {code:mkCode(),discount_type:'FIXED',fixed_amount_minor:100,max_discount_minor:50}, // cap is percent-only
      {code:mkCode(),discount_type:'FIXED',fixed_amount_minor:100,starts_at:iso(1000),ends_at:iso(-1000)},
      {code:mkCode(),discount_type:'FIXED',fixed_amount_minor:100,starts_at:'2026-01-01'}, // no offset
      {code:'x',discount_type:'FIXED',fixed_amount_minor:100},
      {code:mkCode(),discount_type:'FIXED',fixed_amount_minor:100,id:99},                 // overposting
      {code:mkCode(),discount_type:'FIXED',fixed_amount_minor:100,redeemed_count:5}
    ];
    for(const body of bad)await assert.rejects(svc.createCoupon(body,key()),code('VALIDATION_FAILED'),JSON.stringify(body));
    const updated=await svc.updateCoupon(created.id,{usage_limit:10,description:'Updated'},1,key());
    assert.equal(updated.version,2);assert.equal(updated.usage_limit,10);
    await assert.rejects(svc.updateCoupon(created.id,{usage_limit:3},1,key()),code('CONFLICT'));
    await assert.rejects(svc.updateCoupon(created.id,{code:'OTHER'},2,key()),code('VALIDATION_FAILED'));
    await assert.rejects(svc.updateCoupon(created.id,{percent_bps:1000},2,key()),code('VALIDATION_FAILED'));
    await assert.rejects(svc.updateCoupon(999999999,{usage_limit:3},1,key()),code('NOT_FOUND'));
    const off=await svc.setCouponStatus(created.id,'INACTIVE',key());
    const offAgain=await svc.setCouponStatus(created.id,'INACTIVE',key());
    assert.equal(off.status,'INACTIVE');assert.equal(offAgain.version,off.version);
    assert.equal((await svc.getCoupon(undefined,codeA.toLowerCase())).id,created.id);
    const list=await svc.listCoupons(1,5,'INACTIVE');
    assert.ok(list.data.length>=1&&list.data.every(c=>c.status==='INACTIVE')&&list.total>=1);
    await assert.rejects(svc.listCoupons(1,500,undefined),code('VALIDATION_FAILED'));
  });

  await t.test('Quote is read-only and server-owned money uses integer minor units',async()=>{
    const c=await make({percent_bps:1000,min_order_minor:500000,max_discount_minor:100000});
    const u=customer();
    for(let i=0;i<3;i++){
      const q=await svc.quote(u,c.code.toLowerCase(),1234567,'VND');
      assert.equal(q.discount_minor,100000);              // 123456 capped to 100000
      assert.equal(q.payable_minor,1234567-100000);
    }
    assert.deepEqual(await counters(c.code),{reserved_count:0,redeemed_count:0}); // V1 bug: preview consumed a slot
    assert.equal((await svc.quote(u,c.code,600000,'VND')).discount_minor,60000);
    await assert.rejects(svc.quote(u,c.code,499999,'VND'),code('COUPON_MIN_ORDER'));
    await assert.rejects(svc.quote(u,c.code,1000.5,'VND'),code('VALIDATION_FAILED'));
    await assert.rejects(svc.quote(u,c.code,0,'VND'),code('VALIDATION_FAILED'));
    await assert.rejects(svc.quote(u,c.code,1e13,'VND'),code('VALIDATION_FAILED'));
    await assert.rejects(svc.quote(u,c.code,600000,'USD'),code('VALIDATION_FAILED'));
    await assert.rejects(svc.quote(u,'NOPE'+mkCode(),600000,'VND'),code('NOT_FOUND'));
  });

  await t.test('Eligibility windows and status are enforced with the database clock',async()=>{
    const u=customer();
    const future=await make({starts_at:iso(3600e3),ends_at:iso(7200e3)});
    const past=await make({starts_at:iso(-7200e3),ends_at:iso(-3600e3)});
    const off=await make({status:'INACTIVE'});
    const tiny=await make({percent_bps:1});
    await assert.rejects(svc.quote(u,future.code,100000,'VND'),code('COUPON_NOT_STARTED'));
    await assert.rejects(svc.quote(u,past.code,100000,'VND'),code('COUPON_EXPIRED'));
    await assert.rejects(svc.quote(u,off.code,100000,'VND'),code('COUPON_INACTIVE'));
    await assert.rejects(svc.hold(u,off.code,100000,'VND',randomUUID(),key()),code('COUPON_INACTIVE'));
    await assert.rejects(svc.quote(u,tiny.code,9999,'VND'),code('COUPON_NO_DISCOUNT'));
  });

  await t.test('Hold lifecycle: idempotent replay, one coupon per checkout, per-customer limit, commit/release rules',async()=>{
    const c=await make({usage_limit:50});
    const u=customer(),ref='co:'+randomUUID(),k=key();
    const h=await svc.hold(u,c.code,2000000,'VND',ref,k,900);
    assert.equal(h.status,'ACTIVE');assert.equal(h.discount_minor,200000);assert.equal(h.payable_minor,1800000);
    const replay=await svc.hold(u,c.code,2000000,'VND',ref,k,900);
    assert.equal(replay.id,h.id);
    await assert.rejects(svc.hold(u,c.code,3000000,'VND',ref,k,900),code('IDEMPOTENCY_CONFLICT'));  // same key, other body
    await assert.rejects(svc.hold(u,c.code,2000000,'VND',ref,key(),900),code('IDEMPOTENCY_CONFLICT')); // same checkout twice
    await assert.rejects(svc.hold(u,c.code,2000000,'VND','co:'+randomUUID(),key(),900),code('COUPON_CUSTOMER_LIMIT'));
    await assert.rejects(svc.hold(u,c.code,2000000,'VND','x',key(),5),code('VALIDATION_FAILED'));
    assert.deepEqual(await counters(c.code),{reserved_count:1,redeemed_count:0});
    // Another customer is unaffected by the first customer's limit.
    const other=await hold(customer(),c.code,1000000);
    await svc.changeHold(other.id,'RELEASED');
    // Release frees the customer's own slot.
    const released=await svc.changeHold(h.id,'RELEASED');
    assert.equal(released.status,'RELEASED');
    assert.equal((await svc.changeHold(h.id,'RELEASED')).status,'RELEASED');
    await assert.rejects(svc.changeHold(h.id,'COMMITTED'),code('CONFLICT'));
    const again=await hold(u,c.code,2000000);
    const both=await Promise.all([svc.changeHold(again.id,'COMMITTED'),svc.changeHold(again.id,'COMMITTED')]);
    assert.equal(both[0].status,'COMMITTED');assert.equal(both[1].status,'COMMITTED');
    await assert.rejects(svc.changeHold(again.id,'RELEASED'),code('CONFLICT'));
    assert.deepEqual(await counters(c.code),{reserved_count:0,redeemed_count:1});
    // A committed redemption permanently counts against this customer.
    await assert.rejects(hold(u,c.code,2000000),code('COUPON_CUSTOMER_LIMIT'));
    const status=await svc.holdStatus(again.id);
    assert.equal(status.status,'COMMITTED');assert.equal(status.discount_minor,200000);
    await assert.rejects(svc.holdStatus(randomUUID()),code('NOT_FOUND'));
    await assert.rejects(svc.changeHold('not-a-uuid','RELEASED'),code('VALIDATION_FAILED'));
  });

  await t.test('Atomic last slot: 50 customers race for the final use, exactly one wins',async()=>{
    const c=await make({usage_limit:1});
    const attempts=await Promise.allSettled(Array.from({length:50},()=>hold(customer(),c.code,1000000)));
    const ok=attempts.filter(a=>a.status==='fulfilled'),bad=attempts.filter(a=>a.status==='rejected');
    assert.equal(ok.length,1);assert.equal(bad.length,49);
    assert.ok(bad.every(x=>x.reason?.code==='COUPON_USAGE_LIMIT'));
    assert.deepEqual(await counters(c.code),{reserved_count:1,redeemed_count:0});
    await svc.changeHold(ok[0].value.id,'RELEASED');
    assert.deepEqual(await counters(c.code),{reserved_count:0,redeemed_count:0});
  });

  await t.test('100 competing holds for a 10-use coupon yield exactly ten, then commit consumes them',async()=>{
    const c=await make({usage_limit:10});
    const attempts=await Promise.allSettled(Array.from({length:100},()=>hold(customer(),c.code,1000000)));
    const ok=attempts.filter(a=>a.status==='fulfilled');
    assert.equal(ok.length,10);
    assert.ok(attempts.filter(a=>a.status==='rejected').every(x=>x.reason?.code==='COUPON_USAGE_LIMIT'));
    for(const x of ok)await svc.changeHold(x.value.id,'COMMITTED');
    assert.deepEqual(await counters(c.code),{reserved_count:0,redeemed_count:10});
    await assert.rejects(hold(customer(),c.code,1000000),code('COUPON_USAGE_LIMIT'));
    await assert.rejects(svc.updateCoupon(c.id,{usage_limit:9},1,key()),code('CONFLICT'));
  });

  await t.test('The same customer cannot bypass the per-customer limit with parallel checkouts',async()=>{
    const c=await make({usage_limit:100,per_customer_limit:2});
    const u=customer();
    const attempts=await Promise.allSettled(Array.from({length:20},()=>hold(u,c.code,1000000)));
    assert.equal(attempts.filter(a=>a.status==='fulfilled').length,2);
    assert.ok(attempts.filter(a=>a.status==='rejected').every(x=>x.reason?.code==='COUPON_CUSTOMER_LIMIT'));
  });

  await t.test('Expiry frees the slot, refuses late commit, and races reconcile safely',async()=>{
    const c=await make({usage_limit:1});
    const u=customer();
    const h=await hold(u,c.code,1000000);
    await db.query("UPDATE promotion_holds SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[h.id]);
    const raced=await Promise.allSettled([svc.changeHold(h.id,'COMMITTED'),svc.expire(100)]);
    assert.equal(raced[0].status,'rejected');assert.equal(raced[0].reason.code,'CONFLICT');
    assert.equal(raced[1].status,'fulfilled');
    assert.equal((await svc.holdStatus(h.id)).status,'EXPIRED');
    assert.deepEqual(await counters(c.code),{reserved_count:0,redeemed_count:0});
    await assert.rejects(svc.changeHold(h.id,'RELEASED'),code('CONFLICT'));
    assert.equal((await hold(customer(),c.code,1000000)).status,'ACTIVE'); // slot is reusable
    assert.equal(await svc.expire(100)>=0,true);
  });

  await t.test('Domain events are written transactionally to the outbox',async()=>{
    const c=await make();
    const h=await hold(customer(),c.code,1000000);
    await svc.changeHold(h.id,'COMMITTED');
    const r=await db.query(`SELECT topic FROM promotion_outbox WHERE envelope->'payload'->>'hold_id'=$1 ORDER BY created_at`,[h.id]);
    assert.deepEqual(r.rows.map(x=>x.topic),['promotion.hold.created.v1','promotion.hold.committed.v1']);
  });

  await t.test('Counters always equal the hold ledger for every coupon',async()=>{
    const r=await db.query(`SELECT c.code,c.reserved_count,c.redeemed_count,
      (SELECT count(*)::integer FROM promotion_holds h WHERE h.coupon_id=c.id AND h.status='ACTIVE') active,
      (SELECT count(*)::integer FROM promotion_holds h WHERE h.coupon_id=c.id AND h.status='COMMITTED') committed
      FROM promotion_coupons c`);
    assert.ok(r.rows.length>=4);
    for(const x of r.rows){
      assert.equal(x.reserved_count,x.active,x.code+' reserved');
      assert.equal(x.redeemed_count,x.committed,x.code+' redeemed');
    }
  });
});
