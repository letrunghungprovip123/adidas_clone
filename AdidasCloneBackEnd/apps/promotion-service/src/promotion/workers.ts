import {Injectable,Logger,OnModuleInit,OnModuleDestroy} from '@nestjs/common';
import amqp from 'amqplib';
import type {ConfirmChannel,ChannelModel} from 'amqplib';
import {PromotionService} from './promotion.service';
import {PromotionDatabase} from './database';
@Injectable()
export class PromotionExpiryWorker implements OnModuleInit,OnModuleDestroy{
 private timer?:NodeJS.Timeout;private busy=false;
 private readonly log=new Logger(PromotionExpiryWorker.name);
 constructor(private readonly svc:PromotionService){}
 onModuleInit(){if(process.env.V2_PROMOTION_ENABLED!=='true')return;
  this.timer=setInterval(()=>{void this.tick()},5000);this.timer.unref();
 }
 private async tick(){if(this.busy)return;this.busy=true;
  try{await this.svc.expire(20)}catch{this.log.error('Promotion hold expiry retry scheduled')}
  finally{this.busy=false}
 }
 onModuleDestroy(){if(this.timer)clearInterval(this.timer)}
}
/** At-least-once publisher: rows stay locked until RabbitMQ confirms; consumers dedupe on message_id. */
export class PromotionOutbox{
 private timer?:NodeJS.Timeout;private busy=false;
 private readonly log=new Logger(PromotionOutbox.name);
 private constructor(private readonly db:PromotionDatabase,
  private readonly conn:ChannelModel,private readonly ch:ConfirmChannel){}
 static async start(db:PromotionDatabase,uri:string){
  const conn=await amqp.connect(uri);
  conn.on('error', err => { console.warn('[PromotionOutbox] conn error:', err?.message || err); });
  const ch=await conn.createConfirmChannel();
  ch.on('error', err => { console.warn('[PromotionOutbox] ch error:', err?.message || err); });
  await ch.assertExchange('commerce.events','topic',{durable:true});
  await ch.assertExchange('promotion.dlx','direct',{durable:true});
  await ch.assertQueue('promotion.commands.dlq',{durable:true});
  await ch.bindQueue('promotion.commands.dlq','promotion.dlx','promotion.failed');
  const w=new PromotionOutbox(db,conn,ch);
  w.timer=setInterval(()=>{void w.tick()},1000);w.timer.unref();
  return w;
 }
 private async tick(){
  if(this.busy)return;this.busy=true;
  try{await this.db.transaction(async c=>{
   const r=await c.query<{id:string;topic:string;envelope:unknown}>(`SELECT id,topic,envelope
    FROM promotion_outbox WHERE published_at IS NULL ORDER BY created_at,id LIMIT 100 FOR UPDATE SKIP LOCKED`);
   for(const row of r.rows)this.ch.publish('commerce.events',row.topic,
    Buffer.from(JSON.stringify(row.envelope)),{persistent:true,contentType:'application/json',messageId:row.id});
   if(r.rowCount)await this.ch.waitForConfirms();
   for(const row of r.rows)await c.query('UPDATE promotion_outbox SET published_at=clock_timestamp() WHERE id=$1',[row.id]);
  })}catch{this.log.warn('Promotion outbox publisher will retry')}
  finally{this.busy=false}
 }
 async close(){if(this.timer)clearInterval(this.timer);await this.ch.close();await this.conn.close()}
}
