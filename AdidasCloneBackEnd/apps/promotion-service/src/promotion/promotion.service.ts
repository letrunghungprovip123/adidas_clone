import {createHash,randomUUID} from 'node:crypto';
import {Injectable} from '@nestjs/common';
import type {PoolClient,QueryResult} from 'pg';
import {PromotionDatabase} from './database';
import {computeDiscount} from './discount';
import {PromotionError,id,text,uuid,minor,intIn,fields,page,couponCode,isoTimestamp} from './validation';

type CouponRow={id:number;code:string;description:string|null;discount_type:'PERCENT'|'FIXED';
 percent_bps:number|null;fixed_amount_minor:string|null;max_discount_minor:string|null;currency:string;
 min_order_minor:string;usage_limit:number|null;per_customer_limit:number;starts_at:Date|null;ends_at:Date|null;
 status:'ACTIVE'|'INACTIVE';reserved_count:number;redeemed_count:number;legacy_used_count:number|null;
 version:string;created_at:Date;updated_at:Date};
/** `started` / `not_ended` are evaluated with the database clock so every replica agrees on the window. */
type Coupon=CouponRow&{started:boolean;not_ended:boolean};
type HoldStatus='ACTIVE'|'COMMITTED'|'RELEASED'|'EXPIRED';
type Hold={id:string;coupon_id:number;customer_id:number;checkout_ref:string;subtotal_minor:string;
 discount_minor:string;status:HoldStatus;expires_at:Date};
type Spec={code:string;description:string|null;discount_type:'PERCENT'|'FIXED';percent_bps:number|null;
 fixed_amount_minor:number|null;max_discount_minor:number|null;min_order_minor:number;usage_limit:number|null;
 per_customer_limit:number;starts_at:string|null;ends_at:string|null;status:'ACTIVE'|'INACTIVE'};

const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const COUPON_SQL=`SELECT *,(starts_at IS NULL OR starts_at<=clock_timestamp()) AS started,
 (ends_at IS NULL OR ends_at>clock_timestamp()) AS not_ended FROM promotion_coupons`;
const USES_SQL=`SELECT count(*)::integer AS n FROM promotion_holds
 WHERE coupon_id=$1 AND customer_id=$2 AND status IN ('ACTIVE','COMMITTED')`;
const iso=(d:Date|null)=>d?new Date(d).toISOString():null;
const num=(v:string|null)=>v===null?null:Number(v);
const CREATE_FIELDS=['code','description','discount_type','percent_bps','fixed_amount_minor','max_discount_minor',
 'min_order_minor','usage_limit','per_customer_limit','starts_at','ends_at','status'];
const UPDATE_FIELDS=['description','percent_bps','fixed_amount_minor','max_discount_minor','min_order_minor',
 'usage_limit','per_customer_limit','starts_at','ends_at'];

/** Validate a complete coupon definition; `base` is the existing coupon for partial updates. */
function buildSpec(raw:Record<string,unknown>,base:Spec|null):Spec{
 const has=(k:string)=>Object.prototype.hasOwnProperty.call(raw,k);
 const pick=<T>(k:string,fallback:T,parse:(v:unknown)=>T):T=>has(k)?parse(raw[k]):fallback;
 const nullable=<T>(parse:(v:unknown)=>T)=>(v:unknown):T|null=>v===null?null:parse(v);
 let type:'PERCENT'|'FIXED';
 if(base)type=base.discount_type;
 else if(raw.discount_type==='PERCENT'||raw.discount_type==='FIXED')type=raw.discount_type;
 else throw new PromotionError('VALIDATION_FAILED','discount_type must be PERCENT or FIXED');
 let status:'ACTIVE'|'INACTIVE'=base?base.status:'ACTIVE';
 if(!base&&has('status')){
  if(raw.status!=='ACTIVE'&&raw.status!=='INACTIVE')throw new PromotionError('VALIDATION_FAILED','status invalid');
  status=raw.status;
 }
 const spec:Spec={
  code:base?base.code:couponCode(raw.code),
  description:pick('description',base?base.description:null,nullable(x=>text(x,'description',500))),
  discount_type:type,
  percent_bps:pick('percent_bps',base?base.percent_bps:null,nullable(x=>intIn(x,'percent_bps',1,10000))),
  fixed_amount_minor:pick('fixed_amount_minor',base?base.fixed_amount_minor:null,nullable(x=>minor(x,'fixed_amount_minor',1))),
  max_discount_minor:pick('max_discount_minor',base?base.max_discount_minor:null,nullable(x=>minor(x,'max_discount_minor',1))),
  min_order_minor:pick('min_order_minor',base?base.min_order_minor:0,x=>minor(x,'min_order_minor')),
  usage_limit:pick('usage_limit',base?base.usage_limit:null,nullable(x=>intIn(x,'usage_limit',1,1000000000))),
  per_customer_limit:pick('per_customer_limit',base?base.per_customer_limit:1,x=>intIn(x,'per_customer_limit',1,100)),
  starts_at:pick('starts_at',base?base.starts_at:null,nullable(x=>isoTimestamp(x,'starts_at'))),
  ends_at:pick('ends_at',base?base.ends_at:null,nullable(x=>isoTimestamp(x,'ends_at'))),
  status
 };
 if(spec.discount_type==='PERCENT'){
  if(spec.percent_bps===null)throw new PromotionError('VALIDATION_FAILED','percent_bps is required for PERCENT');
  if(spec.fixed_amount_minor!==null)throw new PromotionError('VALIDATION_FAILED','fixed_amount_minor not allowed for PERCENT');
 }else{
  if(spec.fixed_amount_minor===null)throw new PromotionError('VALIDATION_FAILED','fixed_amount_minor is required for FIXED');
  if(spec.percent_bps!==null||spec.max_discount_minor!==null)
   throw new PromotionError('VALIDATION_FAILED','percent_bps and max_discount_minor not allowed for FIXED');
 }
 if(spec.starts_at&&spec.ends_at&&Date.parse(spec.starts_at)>=Date.parse(spec.ends_at))
  throw new PromotionError('VALIDATION_FAILED','starts_at must be before ends_at');
 return spec;
}
const toSpec=(c:CouponRow):Spec=>({code:c.code,description:c.description,discount_type:c.discount_type,
 percent_bps:c.percent_bps,fixed_amount_minor:num(c.fixed_amount_minor),max_discount_minor:num(c.max_discount_minor),
 min_order_minor:Number(c.min_order_minor),usage_limit:c.usage_limit,per_customer_limit:c.per_customer_limit,
 starts_at:iso(c.starts_at),ends_at:iso(c.ends_at),status:c.status});

@Injectable()
export class PromotionService{
 constructor(private readonly db:PromotionDatabase){}
 private async event(c:PoolClient,topic:string,payload:Record<string,unknown>){
  const messageId=randomUUID();
  await c.query('INSERT INTO promotion_outbox(topic,envelope) VALUES($1,$2)',[topic,JSON.stringify({
   contract_version:1,message_id:messageId,correlation_id:messageId,
   occurred_at:new Date().toISOString(),actor:{kind:'system'},payload
  })]);
 }
 private async op<T>(key:string,payload:unknown,cb:(c:PoolClient)=>Promise<T>):Promise<T>{
  text(key,'idempotency_key');
  const fingerprint=hash(payload);
  return this.db.transaction(async c=>{
   const lock=await c.query(`INSERT INTO promotion_operations(operation_key,request_hash,result)
     VALUES($1,$2,'{}'::jsonb) ON CONFLICT DO NOTHING RETURNING operation_key`,[key,fingerprint]);
   if(!lock.rowCount){
    const prev=await c.query<{request_hash:string;result:T}>(`SELECT request_hash,result FROM promotion_operations
      WHERE operation_key=$1 FOR UPDATE`,[key]);
    if(!prev.rowCount||prev.rows[0].request_hash!==fingerprint)
     throw new PromotionError('IDEMPOTENCY_CONFLICT','Idempotency key conflicts with another request');
    return prev.rows[0].result;
   }
   const result=await cb(c);
   await c.query('UPDATE promotion_operations SET result=$2 WHERE operation_key=$1',[key,JSON.stringify(result)]);
   return result;
  });
 }
 private present(c:CouponRow){
  return {id:c.id,code:c.code,description:c.description,discount_type:c.discount_type,
   percent_bps:c.percent_bps,fixed_amount_minor:num(c.fixed_amount_minor),max_discount_minor:num(c.max_discount_minor),
   currency:c.currency.trim(),min_order_minor:Number(c.min_order_minor),usage_limit:c.usage_limit,
   per_customer_limit:c.per_customer_limit,starts_at:iso(c.starts_at),ends_at:iso(c.ends_at),status:c.status,
   reserved_count:c.reserved_count,redeemed_count:c.redeemed_count,version:Number(c.version),
   created_at:iso(c.created_at),updated_at:iso(c.updated_at)};
 }
 private holdView(h:Hold){
  const subtotal=Number(h.subtotal_minor),discount=Number(h.discount_minor);
  return {id:h.id,coupon_id:h.coupon_id,customer_id:h.customer_id,checkout_ref:h.checkout_ref,status:h.status,
   subtotal_minor:subtotal,discount_minor:discount,payable_minor:subtotal-discount,
   expires_at:new Date(h.expires_at).toISOString()};
 }
 /** Business rules shared by quote and hold. Returns the server-owned discount; never trusts client money. */
 private evaluate(c:Coupon,uses:number,subtotal:number,currency:string):number{
  if(c.status!=='ACTIVE')throw new PromotionError('COUPON_INACTIVE','Coupon is not active');
  if(!c.started)throw new PromotionError('COUPON_NOT_STARTED','Coupon is not valid yet');
  if(!c.not_ended)throw new PromotionError('COUPON_EXPIRED','Coupon has expired');
  if(c.currency.trim()!==currency)throw new PromotionError('VALIDATION_FAILED','Currency does not match coupon');
  if(subtotal<Number(c.min_order_minor))throw new PromotionError('COUPON_MIN_ORDER','Order is below the coupon minimum');
  if(c.usage_limit!==null&&c.reserved_count+c.redeemed_count>=c.usage_limit)
   throw new PromotionError('COUPON_USAGE_LIMIT','Coupon usage limit reached');
  if(uses>=c.per_customer_limit)throw new PromotionError('COUPON_CUSTOMER_LIMIT','Customer already used this coupon');
  const discount=computeDiscount({discount_type:c.discount_type,percent_bps:c.percent_bps,
   fixed_amount_minor:num(c.fixed_amount_minor),max_discount_minor:num(c.max_discount_minor)},subtotal);
  if(discount<=0)throw new PromotionError('COUPON_NO_DISCOUNT','Coupon yields no discount for this order');
  return discount;
 }
 private checkRequest(customerId:unknown,code:unknown,subtotal:unknown,currency:unknown){
  const cid=id(customerId,'customer_id'),cc=couponCode(code),st=minor(subtotal,'subtotal_minor',1);
  if(typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency))
   throw new PromotionError('VALIDATION_FAILED','currency must be an ISO-4217 code');
  return {cid,cc,st,cur:currency};
 }

 /** Read-only preview. Unlike V1 it never consumes a usage slot. */
 async quote(customerId:unknown,code:unknown,subtotalMinor:unknown,currency:unknown){
  const {cid,cc,st,cur}=this.checkRequest(customerId,code,subtotalMinor,currency);
  const r=await this.db.query<Coupon>(COUPON_SQL+' WHERE code=$1',[cc]);
  if(!r.rowCount)throw new PromotionError('NOT_FOUND','Coupon not found');
  const uses=await this.db.query<{n:number}>(USES_SQL,[r.rows[0].id,cid]);
  const discount=this.evaluate(r.rows[0],uses.rows[0].n,st,cur);
  return {coupon_id:r.rows[0].id,code:r.rows[0].code,description:r.rows[0].description,
   discount_type:r.rows[0].discount_type,subtotal_minor:st,discount_minor:discount,payable_minor:st-discount,currency:cur};
 }

 async hold(customerId:unknown,code:unknown,subtotalMinor:unknown,currency:unknown,checkoutRef:unknown,
  idempotencyKey:unknown,ttl:unknown=900){
  const {cid,cc,st,cur}=this.checkRequest(customerId,code,subtotalMinor,currency);
  const ref=text(checkoutRef,'checkout_ref'),key=text(idempotencyKey,'idempotency_key');
  const seconds=intIn(ttl,'ttl_seconds',60,1800);
  const payload={cid,cc,st,cur,ref,seconds};
  return this.op('hold:'+key,payload,async c=>{
   // The coupon row lock serializes competing holds, so the "last slot" and per-customer checks are race-free.
   const r=await c.query<Coupon>(COUPON_SQL+' WHERE code=$1 FOR UPDATE',[cc]);
   if(!r.rowCount)throw new PromotionError('NOT_FOUND','Coupon not found');
   const coupon=r.rows[0];
   const prior=await c.query('SELECT id FROM promotion_holds WHERE checkout_ref=$1',[ref]);
   if(prior.rowCount)throw new PromotionError('IDEMPOTENCY_CONFLICT','Checkout already holds a coupon');
   const uses=await c.query<{n:number}>(USES_SQL,[coupon.id,cid]);
   const discount=this.evaluate(coupon,uses.rows[0].n,st,cur);
   await c.query('UPDATE promotion_coupons SET reserved_count=reserved_count+1 WHERE id=$1',[coupon.id]);
   let inserted:QueryResult<Hold>;
   try{
    inserted=await c.query<Hold>(`INSERT INTO promotion_holds
     (coupon_id,customer_id,checkout_ref,idempotency_key,request_hash,subtotal_minor,discount_minor,status,expires_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,'ACTIVE',clock_timestamp()+($8::integer*interval '1 second')) RETURNING *`,
     [coupon.id,cid,ref,key,hash(payload),st,discount,seconds]);
   }catch(e){
    // Same checkout_ref used concurrently against a different coupon (no shared coupon lock).
    if((e as {code?:string}).code==='23505')throw new PromotionError('IDEMPOTENCY_CONFLICT','Checkout already holds a coupon');
    throw e;
   }
   await this.event(c,'promotion.hold.created.v1',{hold_id:inserted.rows[0].id,coupon_id:coupon.id,
    customer_id:cid,checkout_ref:ref,discount_minor:discount});
   return {...this.holdView(inserted.rows[0]),code:coupon.code,currency:cur};
  });
 }
 /** Lock order is always coupon row -> hold row, matching hold creation, so no deadlock cycle is possible. */
 private async finalize(c:PoolClient,holdId:string,action:'COMMITTED'|'RELEASED'|'EXPIRED'){
  const first=await c.query<Hold>('SELECT * FROM promotion_holds WHERE id=$1',[holdId]);
  if(!first.rowCount)throw new PromotionError('NOT_FOUND','Hold missing');
  await c.query('SELECT id FROM promotion_coupons WHERE id=$1 FOR UPDATE',[first.rows[0].coupon_id]);
  const cur=await c.query<Hold>('SELECT * FROM promotion_holds WHERE id=$1 FOR UPDATE',[holdId]);
  const hold=cur.rows[0];
  if(hold.status!=='ACTIVE'){
   if(hold.status!==action)throw new PromotionError('CONFLICT','Hold already finalized: '+hold.status);
   return this.holdView(hold);
  }
  if(action==='COMMITTED'){
   const late=await c.query('SELECT 1 FROM promotion_holds WHERE id=$1 AND expires_at<=clock_timestamp()',[hold.id]);
   if(late.rowCount)throw new PromotionError('CONFLICT','Hold expired');
   const ok=await c.query(`UPDATE promotion_coupons SET reserved_count=reserved_count-1,redeemed_count=redeemed_count+1
     WHERE id=$1 AND reserved_count>0 RETURNING id`,[hold.coupon_id]);
   if(!ok.rowCount)throw new PromotionError('CONFLICT','Coupon counters are inconsistent');
  }else{
   const ok=await c.query(`UPDATE promotion_coupons SET reserved_count=reserved_count-1
     WHERE id=$1 AND reserved_count>0 RETURNING id`,[hold.coupon_id]);
   if(!ok.rowCount)throw new PromotionError('CONFLICT','Coupon counters are inconsistent');
  }
  const done=await c.query<Hold>(`UPDATE promotion_holds SET status=$2,finalized_at=clock_timestamp()
    WHERE id=$1 RETURNING *`,[hold.id,action]);
  await this.event(c,'promotion.hold.'+action.toLowerCase()+'.v1',{hold_id:hold.id,coupon_id:hold.coupon_id,
   customer_id:hold.customer_id,checkout_ref:hold.checkout_ref});
  return this.holdView(done.rows[0]);
 }
 async changeHold(holdId:unknown,action:'COMMITTED'|'RELEASED'){
  const hid=uuid(holdId,'hold_id');
  if(!['COMMITTED','RELEASED'].includes(action))throw new PromotionError('VALIDATION_FAILED','Invalid action');
  return this.db.transaction(c=>this.finalize(c,hid,action));
 }
 async holdStatus(holdId:unknown){
  const hid=uuid(holdId,'hold_id');
  const r=await this.db.query<Hold>('SELECT * FROM promotion_holds WHERE id=$1',[hid]);
  if(!r.rowCount)throw new PromotionError('NOT_FOUND','Hold missing');
  return this.holdView(r.rows[0]);
 }
 async expire(limit=20){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw new PromotionError('VALIDATION_FAILED','Invalid limit');
  let count=0;
  const r=await this.db.query<{id:string}>(`SELECT id FROM promotion_holds WHERE status='ACTIVE'
   AND expires_at<=clock_timestamp() ORDER BY expires_at,id LIMIT $1`,[limit]);
  for(const row of r.rows){
   try{
    const expired=await this.db.transaction(async c=>{
     const due=await c.query('SELECT 1 FROM promotion_holds WHERE id=$1 AND status=$2 AND expires_at<=clock_timestamp()',
      [row.id,'ACTIVE']);
     if(!due.rowCount)return false;
     await this.finalize(c,row.id,'EXPIRED');return true;
    });
    if(expired)count++;
   }catch(e){if(!(e instanceof PromotionError&&e.code==='CONFLICT'))throw e}
  }
  return count;
 }

 // ---- Admin coupon management (Gateway/Admin are the only callers; never customer-writable) ----
 async createCoupon(body:unknown,idempotencyKey:unknown){
  const key=text(idempotencyKey,'idempotency_key');
  const spec=buildSpec(fields(body,CREATE_FIELDS),null);
  return this.op('coupon:create:'+key,spec,async c=>{
   try{
    const r=await c.query<CouponRow>(`INSERT INTO promotion_coupons(code,description,discount_type,percent_bps,
     fixed_amount_minor,max_discount_minor,min_order_minor,usage_limit,per_customer_limit,starts_at,ends_at,status)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
     [spec.code,spec.description,spec.discount_type,spec.percent_bps,spec.fixed_amount_minor,spec.max_discount_minor,
      spec.min_order_minor,spec.usage_limit,spec.per_customer_limit,spec.starts_at,spec.ends_at,spec.status]);
    return this.present(r.rows[0]);
   }catch(e){
    if((e as {code?:string}).code==='23505')throw new PromotionError('CONFLICT','Coupon code already exists');
    throw e;
   }
  });
 }
 async updateCoupon(couponId:unknown,body:unknown,expectedVersion:unknown,idempotencyKey:unknown){
  const key=text(idempotencyKey,'idempotency_key');
  const cid=id(couponId,'coupon_id'),ver=id(expectedVersion,'expected_version');
  const patch=fields(body,UPDATE_FIELDS);
  if(!Object.keys(patch).length)throw new PromotionError('VALIDATION_FAILED','Empty patch');
  return this.op('coupon:update:'+key,{cid,ver,patch},async c=>{
   const r=await c.query<CouponRow>('SELECT * FROM promotion_coupons WHERE id=$1 FOR UPDATE',[cid]);
   if(!r.rowCount)throw new PromotionError('NOT_FOUND','Coupon not found');
   const row=r.rows[0];
   if(Number(row.version)!==ver)throw new PromotionError('CONFLICT','Stale coupon version');
   const spec=buildSpec(patch,toSpec(row));
   if(spec.usage_limit!==null&&spec.usage_limit<row.reserved_count+row.redeemed_count)
    throw new PromotionError('CONFLICT','usage_limit is below slots already reserved or redeemed');
   const u=await c.query<CouponRow>(`UPDATE promotion_coupons SET description=$2,percent_bps=$3,fixed_amount_minor=$4,
    max_discount_minor=$5,min_order_minor=$6,usage_limit=$7,per_customer_limit=$8,starts_at=$9,ends_at=$10,
    version=version+1,updated_at=clock_timestamp() WHERE id=$1 RETURNING *`,
    [cid,spec.description,spec.percent_bps,spec.fixed_amount_minor,spec.max_discount_minor,spec.min_order_minor,
     spec.usage_limit,spec.per_customer_limit,spec.starts_at,spec.ends_at]);
   return this.present(u.rows[0]);
  });
 }
 async setCouponStatus(couponId:unknown,status:unknown,idempotencyKey:unknown){
  const key=text(idempotencyKey,'idempotency_key');
  const cid=id(couponId,'coupon_id');
  if(status!=='ACTIVE'&&status!=='INACTIVE')throw new PromotionError('VALIDATION_FAILED','status invalid');
  return this.op('coupon:status:'+key,{cid,status},async c=>{
   const r=await c.query<CouponRow>(`UPDATE promotion_coupons SET status=$2,
    version=CASE WHEN status=$2 THEN version ELSE version+1 END,
    updated_at=CASE WHEN status=$2 THEN updated_at ELSE clock_timestamp() END
    WHERE id=$1 RETURNING *`,[cid,status]);
   if(!r.rowCount)throw new PromotionError('NOT_FOUND','Coupon not found');
   return this.present(r.rows[0]);
  });
 }
 async getCoupon(couponId:unknown,code:unknown){
  const r=couponId!==undefined
   ?await this.db.query<CouponRow>('SELECT * FROM promotion_coupons WHERE id=$1',[id(couponId,'coupon_id')])
   :await this.db.query<CouponRow>('SELECT * FROM promotion_coupons WHERE code=$1',[couponCode(code)]);
  if(!r.rowCount)throw new PromotionError('NOT_FOUND','Coupon not found');
  return this.present(r.rows[0]);
 }
 async listCoupons(pg:unknown,limit:unknown,status:unknown){
  const p=page(pg,1,100000),n=page(limit,20,100);
  if(status!==undefined&&status!=='ACTIVE'&&status!=='INACTIVE')throw new PromotionError('VALIDATION_FAILED','status invalid');
  const filter=status===undefined?null:status;
  const rows=await this.db.query<CouponRow>(`SELECT * FROM promotion_coupons WHERE ($1::text IS NULL OR status=$1)
   ORDER BY id DESC LIMIT $2 OFFSET $3`,[filter,n,(p-1)*n]);
  const total=await this.db.query<{n:number}>(`SELECT count(*)::integer AS n FROM promotion_coupons
   WHERE ($1::text IS NULL OR status=$1)`,[filter]);
  return {data:rows.rows.map(r=>this.present(r)),page:p,limit:n,total:total.rows[0].n};
 }
}
