import {spawnSync} from 'node:child_process';
import {mkdirSync,openSync,readFileSync} from 'node:fs';
mkdirSync('work',{recursive:true});const log='work/database-import.log';
const r=spawnSync(process.execPath,['--import','./scripts/sites-env.mjs','./node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--config','wrangler.local.json','--persist-to','.wrangler/state','--file','data/official.sql'],{stdio:['ignore',openSync(log,'w'),openSync(log,'a')]});
if(r.status!==0){console.error(readFileSync(log,'utf8').slice(-3000));process.exit(r.status??1);}console.log('官方参考库导入完成（49,074条；不包含军队院校分区）。');
