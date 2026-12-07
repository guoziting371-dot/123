// Credentials are supplied through stdin, never as command-line arguments.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
if(process.stdin.isTTY)execFileSync('stty',['-echo'],{stdio:['inherit','inherit','inherit']});
console.log('Ready for import credentials on stdin (hidden).');
const input=await new Promise(resolve=>{const rl=createInterface({input:process.stdin,terminal:false});rl.once('line',line=>{rl.close();process.stdin.pause();resolve(line);});});
const {url,password}=JSON.parse(input),base=new URL(url).origin;
if(!base.startsWith('https://')&&!base.startsWith('http://127.0.0.1:'))throw Error('HTTPS required');
const headers={Origin:base,'Content-Type':'application/json'};
const login=await fetch(base+'/api/admin/login',{method:'POST',headers,body:JSON.stringify({password})});
if(!login.ok)throw Error('Admin authentication failed: '+login.status);
const cookie=login.headers.get('set-cookie')?.split(';')[0];
const rows=readFileSync('data/official.jsonl','utf8').trim().split('\n').map(JSON.parse);
let cursor=0,done=0;
async function worker(){while(cursor<rows.length){const start=cursor;cursor+=50;const batch=rows.slice(start,start+50);let ok=false;
 for(let attempt=0;attempt<4;attempt++){
 try{const r=await fetch(base+'/api/admin/import-majors',{method:'POST',headers:{...headers,Cookie:cookie},body:JSON.stringify({rows:batch})});if(!r.ok)throw Error('Import HTTP '+r.status);ok=true;break;}catch(e){if(attempt===3)throw e;await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));}}
 if(!ok)throw Error('Import incomplete');done+=batch.length;if(done%5000===0||done===rows.length)console.log('Imported '+done+'/'+rows.length);
}}
await Promise.all(Array.from({length:4},worker));
const r=await fetch(base+'/api/admin/import-majors',{headers:{...headers,Cookie:cookie}}),result=await r.json();
if(!r.ok||result.records!==rows.length)throw Error('Final row count mismatch');
console.log(JSON.stringify({verifiedRecords:result.records}));
