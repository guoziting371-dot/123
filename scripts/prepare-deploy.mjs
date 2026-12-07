// Prepare a Cloudflare configuration without deploying or contacting an account.
import {readFileSync,writeFileSync} from 'node:fs';
const [databaseId,name='xuanke-you-fangxiang']=process.argv.slice(2);
if(!/^[a-f0-9-]{36}$/.test(databaseId??'')||databaseId==='00000000-0000-4000-8000-000000000000')throw new Error('Provide the actual production D1 database ID.');
if(!/^[a-z0-9-]+$/.test(name))throw new Error('Use a lowercase Worker name.');
const c=JSON.parse(readFileSync('dist/server/wrangler.json','utf8'));
c.name=name;c.main='./dist/server/index.js';c.assets={directory:'./dist/client'};c.d1_databases=[{binding:'DB',database_name:'xuanke-production',database_id:databaseId}];c.triggers={crons:['0 * * * *']};c.observability={enabled:false};
writeFileSync('wrangler.production.json',JSON.stringify(c,null,2)+'\n');console.log('Prepared wrangler.production.json. Nothing has been published.');
