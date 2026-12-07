// Runs against a local preview only. Creates disposable test codes; no external deployment.
import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {readFileSync} from 'node:fs';import {randomBytes} from 'node:crypto';import {sampleAnswers} from '../server/rules.mjs';
const base=process.env.TEST_URL??'http://127.0.0.1:5173';if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))throw new Error('Local-only integration test');
const secret=readFileSync('.dev.vars','utf8').match(/^ADMIN_PASSWORD="([^"]+)"/m)?.[1];let counter=0,passed=0;
const check=(name,condition)=>{assert.ok(condition,name);console.log('PASS '+name);passed++;};
async function request(path,{method='GET',body,cookie='',ip}={}){const r=await fetch(base+path,{method,redirect:'manual',headers:{'Origin':base,'Content-Type':'application/json','Cookie':cookie,'CF-Connecting-IP':ip??'integration-'+process.pid+'-'+(++counter)},body:body?JSON.stringify(body):undefined});let data;try{data=await r.json();}catch{data=null;}return {status:r.status,data,cookie:r.headers.get('set-cookie')?.split(';')[0]??'',location:r.headers.get('location')};}
const nonce=()=>randomBytes(24).toString('hex');
for(const path of ['/api/config','/api/session','/api/report','/api/majors?q=临床','/api/admin/codes']){const r=await request(path);check('未授权接口拦截 '+path,r.status===401);}
for(const path of ['/assessment','/profile','/review','/report']){const r=await request(path);check('未授权页面拦截 '+path,r.status===302&&r.location.endsWith('/redeem'));}
let r=await request('/api/admin/login',{method:'POST',body:{password:secret}});check('管理员服务端认证',r.status===200&&r.cookie);const admin=r.cookie;
r=await request('/api/admin/codes',{method:'POST',cookie:admin,body:{count:7,days:30}});check('批量生成并仅创建时返回明文',r.status===200&&r.data.codes.length===7);const batch=r.data.codes;
r=await request('/api/admin/codes',{cookie:admin});check('列表不泄露明文码、会话、回答',r.data.codes.every(c=>!c.code&&!c.token&&!c.progress));
let payload={code:batch[0].code,idempotency:nonce(),consent:true};
const race=await Promise.all(Array.from({length:8},()=>request('/api/redeem',{method:'POST',body:{...payload,idempotency:nonce()},ip:'race-'+process.pid})));
check('同码并发仅一个会话成功',race.filter(r=>r.status===200).length===1);const first=race.find(r=>r.status===200);let cookieA=first.cookie;const recoverA=first.data.recovery;
const a=sampleAnswers();a.profile.province='福建';let revision=(await request('/api/session',{cookie:cookieA})).data.revision;
r=await request('/api/progress',{method:'PUT',cookie:cookieA,body:{answers:a,step:28,revision}});check('保存进度成功',r.status===200);revision=r.data.revision;
r=await request('/api/progress',{method:'PUT',cookie:cookieA,body:{answers:a,step:28,revision:revision-1}});check('旧版本写入不覆盖',r.status===409);
r=await request('/api/report',{method:'POST',cookie:cookieA,body:{answers:a,allowMissing:true,revision}});check('服务端生成报告',r.status===200&&r.data.report.candidates.length===3);const reportA=r.data.report;
r=await request('/api/majors?q='+encodeURIComponent('临床医学'),{cookie:cookieA});check('官方明细分页查询',r.status===200&&r.data.total>100&&r.data.rows.length===20);const actualRecord=r.data.rows[0];
const bpayload={code:batch[1].code,idempotency:nonce(),consent:true};r=await request('/api/redeem',{method:'POST',body:bpayload});let cookieB=r.cookie;check('第二匿名会话独立创建',r.status===200);
let repeated=await request('/api/redeem',{method:'POST',body:bpayload});check('网络重试幂等且恢复码稳定',repeated.status===200&&repeated.cookie===cookieB&&repeated.data.recovery===r.data.recovery);
r=await request('/api/report?id='+batch[0].id,{cookie:cookieB});check('B不能猜ID读取A报告',r.status===404);
r=await request('/api/recovery',{method:'POST',body:{recovery:recoverA}});check('独立恢复成功',r.status===200);const oldA=cookieA;cookieA=r.cookie;
check('恢复后旧会话失效',(await request('/api/session',{cookie:oldA})).status===401);
r=await request('/api/report',{cookie:cookieA});check('恢复保留原报告与版本',r.status===200&&r.data.report.createdAt===reportA.createdAt);
r=await request('/api/admin/action',{method:'POST',cookie:admin,body:{id:batch[2].id,action:'disable',note:'integration fixture'}});check('未使用码可停用',r.status===200);
r=await request('/api/redeem',{method:'POST',body:{code:batch[2].code,idempotency:nonce(),consent:true}});check('停用码拒绝兑换',r.status===400&&r.data.message.includes('停用'));
r=await request('/api/redeem',{method:'POST',body:{code:'invalid',idempotency:nonce(),consent:true}});check('无效码提示准确',r.status===400&&r.data.message.includes('没有找到'));
const throttles=[];for(let i=0;i<13;i++)throttles.push(await request('/api/redeem',{method:'POST',body:{code:'invalid',idempotency:nonce(),consent:true},ip:'rate-'+process.pid}));check('兑换重试限流',throttles.at(-1).status===429);
const cross=await fetch(base+'/api/redeem',{method:'POST',headers:{Origin:'https://other.invalid','Content-Type':'application/json'},body:JSON.stringify(payload)});check('跨站写入拒绝',cross.status===403);
r=await request('/api/report',{method:'POST',cookie:cookieA,body:{answers:{...a,subjects:{物理:{interest:999}}},revision,allowMissing:true}});check('服务器拒绝非法分值',r.status===400);
r=await request('/api/progress',{method:'PUT',cookie:cookieA,body:{answers:{...a,targets:[{recordId:actualRecord.id,priority:true,rule:{required_all:[]},requirement_status:'verified_reference'}]},revision,step:28}});revision=r.data.revision;
r=await request('/api/report',{method:'POST',cookie:cookieA,body:{answers:{...a,targets:[{recordId:actualRecord.id,priority:true,rule:{required_all:[]}}]},revision,allowMissing:true}});check('目标条件由服务器原记录加载',r.status===200&&r.data.report.targets[0].raw_requirement===actualRecord.raw_requirement);
check('演示会话不授予正式权限',(await request('/api/demo/config')).status===200&&(await request('/api/config')).status===401);
const recovery=nonce();r=await request('/api/admin/action',{method:'POST',cookie:admin,body:{id:batch[0].id,action:'reset',note:'identity checked: integration fixture',recovery}});check('管理员核验重置访问',r.status===200);
check('客服重置撤销旧访问',(await request('/api/session',{cookie:cookieA})).status===401);
r=await request('/api/recovery',{method:'POST',body:{recovery}});check('新恢复凭据可恢复本人报告',r.status===200);cookieA=r.cookie;
r=await request('/api/delete',{method:'POST',cookie:cookieA,body:{}});check('主动删除回答报告并撤销访问',r.status===200&&(await request('/api/report',{cookie:cookieA})).status===401);

function editFixture(digest,sql){const result=spawnSync('python3',['-c',`import sqlite3,pathlib,json,sys
payload=json.load(sys.stdin)
files=[p for p in pathlib.Path('.wrangler/state/v3/d1').rglob('*.sqlite') if p.name!='metadata.sqlite']
with sqlite3.connect(str(files[0])) as db:
 db.execute(payload['sql'],(payload['digest'],));db.commit()
`],{input:JSON.stringify({digest,sql}),encoding:'utf8'});assert.equal(result.status,0,result.stderr);}
const {createHash}=await import('node:crypto');const digest=s=>createHash('sha256').update(s).digest('hex');
editFixture(digest(batch[3].code),'UPDATE codes SET deadline=1 WHERE digest=?');
r=await request('/api/redeem',{method:'POST',body:{code:batch[3].code,idempotency:nonce(),consent:true}});check('兑换截止由服务器执行',r.status===400&&r.data.message.includes('超过'));
r=await request('/api/code-info',{method:'POST',body:{code:batch[4].code}});check('兑换前显示真实保留期限',r.status===200&&r.data.days===30);
r=await request('/api/redeem',{method:'POST',body:{code:batch[4].code,idempotency:nonce(),consent:true}});const expireCookie=r.cookie;
editFixture(digest(batch[4].code),"UPDATE codes SET expires=1,progress='{\"test\":true}',report='{\"test\":true}' WHERE digest=?");
check('到期会话不可访问',(await request('/api/session',{cookie:expireCookie})).status===401);
const demoConfig=(await request('/api/demo/config')).data;const formalConfig=(await request('/api/config',{cookie:cookieB})).data;check('演示题与正式题库分离',demoConfig.questions[0].text!==formalConfig.questions[0].text);
console.log(`Integration checks passed: ${passed}`);

