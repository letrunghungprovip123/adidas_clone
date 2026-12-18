export class PromotionError extends Error {
 constructor(readonly code:string,message:string){super(message);this.name='PromotionError'}
}
/** Upper bound for any money amount (1e12 minor units); keeps JS numbers exact on the wire. */
export const MAX_MINOR=1_000_000_000_000;
export function id(v:unknown,key='id'){
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>2147483647)
  throw new PromotionError('VALIDATION_FAILED',key+' must be a positive integer');
 return v;
}
export function text(v:unknown,key:string,max=180){
 if(typeof v!=='string'||!v.trim()||v.length>max)
  throw new PromotionError('VALIDATION_FAILED',key+' invalid');
 return v.trim();
}
export function uuid(v:unknown,key:string){
 if(typeof v!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))
  throw new PromotionError('VALIDATION_FAILED',key+' must be a UUID');
 return v;
}
export function minor(v:unknown,key:string,min=0,max=MAX_MINOR){
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)
  throw new PromotionError('VALIDATION_FAILED',key+' must be an integer in minor units between '+min+' and '+max);
 return v;
}
export function intIn(v:unknown,key:string,min:number,max:number){
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)
  throw new PromotionError('VALIDATION_FAILED',key+' must be an integer between '+min+' and '+max);
 return v;
}
export function fields(v:unknown,names:string[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v))throw new PromotionError('VALIDATION_FAILED','Expected object');
 const data=v as Record<string,unknown>;
 if(Object.keys(data).some(k=>!names.includes(k)))
  throw new PromotionError('VALIDATION_FAILED','Forbidden or unknown field');
 return data;
}
export function page(v:unknown,defaultValue:number,max:number){
 if(v===undefined)return defaultValue;
 const n=typeof v==='string'&&/^\d+$/.test(v)?Number(v):v;
 if(typeof n!=='number'||!Number.isSafeInteger(n)||n<1||n>max)
  throw new PromotionError('VALIDATION_FAILED','Invalid page or limit');
 return n;
}
/** Coupon codes are case-insensitive for customers and stored upper-case. */
export function couponCode(v:unknown){
 if(typeof v!=='string')throw new PromotionError('VALIDATION_FAILED','code invalid');
 const code=v.trim().toUpperCase();
 if(!/^[A-Z0-9][A-Z0-9._-]{2,49}$/.test(code))throw new PromotionError('VALIDATION_FAILED','code invalid');
 return code;
}
/** ISO-8601 timestamp with an explicit offset, so a coupon window never depends on server time zone. */
export function isoTimestamp(v:unknown,key:string){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(v)||
  Number.isNaN(Date.parse(v)))
  throw new PromotionError('VALIDATION_FAILED',key+' must be an ISO-8601 timestamp with offset');
 return new Date(v).toISOString();
}
