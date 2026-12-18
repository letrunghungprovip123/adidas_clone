import {Controller,Get,Logger,ServiceUnavailableException} from '@nestjs/common';
import {Ctx,MessagePattern,Payload,RmqContext} from '@nestjs/microservices';
import {timingSafeEqual} from 'node:crypto';
import {COMMANDS} from '../../../../libs/contracts/src';
import {PromotionService} from './promotion.service';
import {PromotionDatabase} from './database';
import {PromotionError,id} from './validation';
type Actor={kind:'customer'|'admin'|'system'|'guest';subject_id?:string};
type Envelope={contract_version:number;actor:Actor;payload:Record<string,unknown>;
 internal_token?:string;correlation_id?:string};
/** customer: the customer themself or a trusted service; system: Order saga only; admin: admin console or trusted service. */
type Access='customer'|'system'|'admin';
@Controller('health')
export class PromotionHealthController{
 constructor(private readonly db:PromotionDatabase){}
 @Get('live')live(){return{status:'ok'}}
 @Get('ready')async ready(){
  try{await this.db.ready();return{status:'ok',info:{postgres:{status:'up'}}}}
  catch{throw new ServiceUnavailableException('Promotion PostgreSQL unavailable')}
 }
}
@Controller()
export class PromotionRmqController{
 private readonly logger=new Logger(PromotionRmqController.name);
 constructor(private readonly svc:PromotionService){}
 private authenticated(env:Envelope,access:Access,customerId?:number){
  const expected=process.env.V2_PROMOTION_INTERNAL_TOKEN||'';
  const actual=typeof env?.internal_token==='string'?env.internal_token:'';
  const e=Buffer.from(expected),a=Buffer.from(actual);
  if(e.length<32||a.length!==e.length||!timingSafeEqual(a,e))
   throw new PromotionError('UNAUTHORIZED','Trusted internal transport required');
  if(!env.actor||!['customer','admin','system'].includes(env.actor.kind))
   throw new PromotionError('FORBIDDEN','Actor unavailable');
  if(access==='system'){
   if(env.actor.kind!=='system')throw new PromotionError('FORBIDDEN','Internal saga service required');
  }else if(access==='admin'){
   if(env.actor.kind!=='admin'&&env.actor.kind!=='system')throw new PromotionError('FORBIDDEN','Admin or internal service required');
  }else if(env.actor.kind==='customer'){
   if(customerId===undefined||env.actor.subject_id!==String(customerId))
    throw new PromotionError('FORBIDDEN','Customer cannot access another account');
  }else if(env.actor.kind!=='system'){
   throw new PromotionError('FORBIDDEN','Customer or internal service required');
  }
 }
 private async handle(ctx:RmqContext,payload:unknown,access:Access,
  fn:(v:Record<string,unknown>)=>Promise<unknown>,checkCustomer=false){
  const ch=ctx.getChannelRef(),message=ctx.getMessage();
  try{
   const env=payload as Envelope;
   if(!env||env.contract_version!==1||!env.payload||typeof env.payload!=='object'||Array.isArray(env.payload))
    throw new PromotionError('VALIDATION_FAILED','Versioned envelope and object payload required');
   let customerId:number|undefined;
   if(checkCustomer)customerId=id(env.payload.customer_id,'customer_id');
   this.authenticated(env,access,customerId);
   const result=await fn(env.payload);
   ch.ack(message);
   return {ok:true,data:result,correlation_id:env.correlation_id??null};
  }catch(e){
   if(e instanceof PromotionError){
    ch.ack(message);return{ok:false,error:{code:e.code,message:e.message}};
   }
   this.logger.error('Unexpected Promotion processing failure; moved to DLQ');
   ch.nack(message,false,false);
   return {ok:false,error:{code:'DEPENDENCY_UNAVAILABLE',message:'Promotion service unavailable'}};
  }
 }
 @MessagePattern({cmd:COMMANDS.promotionCouponQuote})
 quote(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'customer',x=>this.svc.quote(x.customer_id,x.code,x.subtotal_minor,x.currency),true);
 }
 @MessagePattern({cmd:COMMANDS.promotionHoldCreate})
 hold(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'system',x=>this.svc.hold(x.customer_id,x.code,x.subtotal_minor,x.currency,
   x.checkout_ref,x.idempotency_key,x.ttl_seconds));
 }
 @MessagePattern({cmd:COMMANDS.promotionHoldCommit})
 commit(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'system',x=>this.svc.changeHold(x.hold_id,'COMMITTED'));
 }
 @MessagePattern({cmd:COMMANDS.promotionHoldRelease})
 release(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'system',x=>this.svc.changeHold(x.hold_id,'RELEASED'));
 }
 @MessagePattern({cmd:COMMANDS.promotionHoldStatusGet})
 status(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'system',x=>this.svc.holdStatus(x.hold_id));
 }
 @MessagePattern({cmd:COMMANDS.promotionCouponList})
 list(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'admin',x=>this.svc.listCoupons(x.page,x.limit,x.status));
 }
 @MessagePattern({cmd:COMMANDS.promotionCouponGet})
 get(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'admin',x=>this.svc.getCoupon(x.id,x.code));
 }
 @MessagePattern({cmd:COMMANDS.promotionCouponCreate})
 create(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'admin',x=>this.svc.createCoupon(x.data,x.idempotency_key));
 }
 @MessagePattern({cmd:COMMANDS.promotionCouponUpdate})
 update(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'admin',x=>this.svc.updateCoupon(x.id,x.data,x.expected_version,x.idempotency_key));
 }
 @MessagePattern({cmd:COMMANDS.promotionCouponStatus})
 setStatus(@Payload() p:unknown,@Ctx() c:RmqContext){
  return this.handle(c,p,'admin',x=>this.svc.setCouponStatus(x.id,x.status,x.idempotency_key));
 }
}
