import {readFileSync,readdirSync,statSync} from 'node:fs';import assert from 'node:assert/strict';
function files(dir){return readdirSync(dir).flatMap(n=>{const p=dir+'/'+n;return statSync(p).isDirectory()?files(p):[p];});}
const secrets=readFileSync('.dev.vars','utf8').split('\n').map(l=>l.match(/="([^"]+)"/)?.[1]).filter(Boolean);
const all=files('dist');for(const f of all){const t=readFileSync(f);for(const secret of secrets)assert.ok(!t.includes(Buffer.from(secret)),'Secret leaked: '+f);}
const config=JSON.parse(readFileSync('data/config.json'));const client=files('dist/client').map(f=>readFileSync(f,'utf8')).join('\n');
assert.ok(config.questions.every(q=>!client.includes(q.text)),'Formal question text in public bundle');
const worker=readFileSync('dist/server/index.js','utf8');assert.ok(worker.includes('scheduled('));assert.ok(worker.includes('/api/redeem'));
console.log('PASS built artifact: no local secrets; original exploration questions excluded from client bundle; backend and scheduled cleanup included');
