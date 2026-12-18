import {readFileSync} from 'node:fs';
import pg from 'pg';
if(process.env.V2_PROMOTION_DB_NAME!=='promotion_db'||!process.env.V2_PROMOTION_DB_HOST||
  !process.env.V2_PROMOTION_DB_PASSWORD)throw new Error('Only isolated V2 promotion_db allowed');
const pool=new pg.Pool({host:process.env.V2_PROMOTION_DB_HOST,
  port:Number(process.env.V2_PROMOTION_DB_PORT||5432),user:process.env.V2_PROMOTION_DB_USER||'v2_local',
  password:process.env.V2_PROMOTION_DB_PASSWORD,database:'promotion_db',connectionTimeoutMillis:3000});
try{
  await pool.query(readFileSync('apps/promotion-service/migrations/001_promotion.sql','utf8'));
  console.log('PASS Promotion migration');
}catch(e){console.error(e);process.exitCode=1}
finally{await pool.end()}
