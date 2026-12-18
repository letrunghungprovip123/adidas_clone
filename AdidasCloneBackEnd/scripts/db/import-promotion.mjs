import {spawnSync} from 'node:child_process';
import pg from 'pg';
if(process.env.V2_PROMOTION_DB_NAME!=='promotion_db'||!process.env.V2_PROMOTION_DB_HOST||
  !process.env.V2_PROMOTION_DB_PASSWORD)throw new Error('Promotion importer only permits V2 promotion_db');
const parsed=spawnSync(process.execPath,['scripts/db/seed-promotion.mjs'],{encoding:'utf8',maxBuffer:1024*1024});
if(parsed.status!==0)throw new Error('Seed parser rejected source: '+parsed.stderr.replaceAll(/[^\n]+/g,'[redacted]'));
const pool=new pg.Pool({host:process.env.V2_PROMOTION_DB_HOST,
  port:Number(process.env.V2_PROMOTION_DB_PORT||5432),user:process.env.V2_PROMOTION_DB_USER||'v2_local',
  password:process.env.V2_PROMOTION_DB_PASSWORD,database:'promotion_db',connectionTimeoutMillis:3000});
try{
  await pool.query(parsed.stdout);
  const r=await pool.query(`SELECT
   (SELECT count(*)::integer FROM promotion_coupons) coupons,
   (SELECT count(*)::integer FROM promotion_holds WHERE source='LEGACY_IMPORT') legacy_holds,
   (SELECT coalesce(sum(redeemed_count),0)::integer FROM promotion_coupons) redeemed,
   (SELECT coalesce(sum(legacy_used_count),0)::integer FROM promotion_coupons) v1_used,
   (SELECT redeemed_count FROM promotion_coupons WHERE code='SAVE50K') save50k_redeemed,
   (SELECT count(*)::integer FROM promotion_coupons WHERE status='ACTIVE') active`);
  const x=r.rows[0];
  if(x.coupons!==4||x.legacy_holds!==2||x.redeemed!==2||x.v1_used!==8||x.save50k_redeemed!==2||x.active!==2)
   throw new Error('Seed reconciliation mismatch');
  console.log('PASS Promotion seed: 4 coupons (2 active), 2 legacy redemptions replace V1 used_count total of 8 that was inflated by preview calls');
}catch(e){console.error('Promotion import failed: '+(e?.code||e?.message||'validation failure'));process.exitCode=1}finally{await pool.end()}
