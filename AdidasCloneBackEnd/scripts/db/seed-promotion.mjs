import {readFileSync, existsSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
// This reads the checked-in V1 seed and never connects to V1 runtime.
const __dir = dirname(fileURLToPath(import.meta.url));
const seedPath = [
  resolve(__dir, '../../../init-postgres/nike_shop.sql'),
  resolve('init-postgres/nike_shop.sql'),
  resolve('../init-postgres/nike_shop.sql')
].find(existsSync);
if (!seedPath) throw new Error('nike_shop.sql not found');
const src = readFileSync(seedPath, 'utf8');
function values(row){
  const raw=row.trim().replace(/[,;]$/,'');let a=[],s='',inside=false;
  if(raw[0]!=='('||raw.at(-1)!==')')throw new Error('Bad SQL tuple');
  for(let i=1;i<raw.length-1;i++){
   const ch=raw[i];
   if(ch==="'"){if(inside&&raw[i+1]==="'"){s+="'";i++}else inside=!inside}
   else if(ch===','&&!inside){a.push(s.trim());s=''}else s+=ch;
  }
  if(inside)throw new Error('Unclosed literal');a.push(s.trim());
  return a.map(x=>x==='NULL'?null:x);
}
function table(name){
  const expr=new RegExp('INSERT INTO "public"\\."'+name+'"[^\\n]*\\n([\\s\\S]*?);');
  const m=src.match(expr);if(!m)throw new Error('Missing source table '+name);
  return m[1].split('\n').map(x=>x.trim()).filter(x=>x.startsWith('(')).map(values);
}
// discount_codes: id,code,description,discount_type,value,min_order_amount,usage_limit,used_count,valid_from,valid_to,is_active
// orders: id,user_id,discount_code_id,total_amount,status,created_at,shipping_cost,points_used,guest_email,shipping_address_id
const coupons=table('discount_codes'),orders=table('orders');
const wholeMoney=(v,label)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw new Error('Non-integer VND '+label);return n};
const expected={coupons:4,legacyRedemptions:2};
if(coupons.length!==expected.coupons)throw new Error('Unexpected coupon seed row count');
const ids=new Set(),codes=new Set();
const model=coupons.map(r=>{
  if(r.length!==11)throw new Error('Unexpected coupon column count');
  const id=Number(r[0]),code=r[1].toUpperCase();
  if(!Number.isSafeInteger(id)||id<1||ids.has(id)||codes.has(code))throw new Error('Duplicate or invalid coupon identity');
  ids.add(id);codes.add(code);
  if(!/^[A-Z0-9][A-Z0-9._-]{2,49}$/.test(code))throw new Error('Coupon code outside V2 format');
  const type=r[3]==='percent'?'PERCENT':r[3]==='fixed'?'FIXED':null;
  if(!type)throw new Error('Unknown discount_type');
  const value=Number(r[4]);
  let percent_bps=null,fixed=null;
  if(type==='PERCENT'){
   const bps=Math.round(value*100);
   if(Math.abs(value*100-bps)>1e-9||bps<1||bps>10000)throw new Error('Percent outside basis-point precision');
   percent_bps=bps;
  }else fixed=wholeMoney(r[4],'fixed value');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(r[8]??'2000-01-01')||!/^\d{4}-\d{2}-\d{2}$/.test(r[9]??'2000-01-01'))
   throw new Error('Unexpected coupon date format');
  return {id,code,description:r[2],type,percent_bps,fixed,min_order:wholeMoney(r[5]??'0','min order'),
   usage_limit:r[6]===null?null:Number(r[6]),used_count:Number(r[7]??0),
   from:r[8],to:r[9],status:r[10]==='t'?'ACTIVE':'INACTIVE'};
});
// V1 rule: a customer may use a code once, counted by any order that references it.
const legacy=orders.filter(o=>o[2]!==null).map(o=>{
  if(o[1]===null)throw new Error('Coupon order without a registered customer');
  if(!ids.has(Number(o[2])))throw new Error('Order references unknown coupon');
  return {order:Number(o[0]),customer:Number(o[1]),coupon:Number(o[2]),at:o[5]};
});
if(legacy.length!==expected.legacyRedemptions)throw new Error('Unexpected legacy coupon redemption count');
const legacyUsed=model.reduce((n,c)=>n+c.used_count,0);
console.error('PASS checked Promotion legacy shape (no PII emitted)',JSON.stringify({
  coupons:model.length,legacy_redemptions:legacy.length,v1_used_count_total:legacyUsed}));
if(process.argv.includes('--check'))process.exit(0);
const lit=x=>x===null||x===undefined?'NULL':"'"+String(x).replaceAll("'","''")+"'";
const s=['BEGIN;'];
// Windows are in Vietnam time: valid_to is inclusive in V1, so V2 ends_at is the start of the NEXT day.
for(const c of model){
  s.push('INSERT INTO promotion_coupons(id,code,description,discount_type,percent_bps,fixed_amount_minor,'+
   'min_order_minor,usage_limit,starts_at,ends_at,status,legacy_used_count) OVERRIDING SYSTEM VALUE VALUES ('+[
    c.id,lit(c.code),lit(c.description),lit(c.type),c.percent_bps??'NULL',c.fixed??'NULL',c.min_order,
    c.usage_limit??'NULL',
    c.from?"('"+c.from+"'::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'":'NULL',
    c.to?"(('"+c.to+"'::date)+1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'":'NULL',
    lit(c.status),c.used_count].join(',')+') ON CONFLICT DO NOTHING;');
}
for(const l of legacy){
  const ref='legacy-order:'+l.order;
  s.push('INSERT INTO promotion_holds(coupon_id,customer_id,checkout_ref,idempotency_key,request_hash,subtotal_minor,'+
   'discount_minor,source,status,expires_at,created_at,finalized_at) VALUES ('+[
    l.coupon,l.customer,lit(ref),lit(ref),"repeat('0',64)",0,0,"'LEGACY_IMPORT'","'COMMITTED'",
    "("+lit(l.at)+"::timestamp AT TIME ZONE 'UTC')","("+lit(l.at)+"::timestamp AT TIME ZONE 'UTC')",
    "("+lit(l.at)+"::timestamp AT TIME ZONE 'UTC')"].join(',')+') ON CONFLICT DO NOTHING;');
}
// Counters always follow committed holds (any source), so re-running the import never double counts.
s.push(`UPDATE promotion_coupons c SET redeemed_count=(SELECT count(*) FROM promotion_holds h
  WHERE h.coupon_id=c.id AND h.status='COMMITTED') WHERE c.id IN (${model.map(c=>c.id).join(',')});`);
s.push("SELECT setval(pg_get_serial_sequence('promotion_coupons','id'),(SELECT max(id) FROM promotion_coupons),true);");
s.push('COMMIT;');
process.stdout.write(s.join('\n')+'\n');
