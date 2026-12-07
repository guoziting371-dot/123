import config from '../data/config.json' with {type:'json'};
import audit from '../data/import-audit.json' with {type:'json'};
import demoQuestions from '../data/demo-questions.json' with {type:'json'};
import {buildReport,validateAnswers,missingAnswers,sampleAnswers,combinations,pageIds} from './rules.mjs';
const enc=new TextEncoder();
const hex=a=>Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(24)));
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
const equal=async(a,b)=>{const x=await hash(a??''),y=await hash(b??'');let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);return diff===0;};
const mac=async(secret,data)=>{const k=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',k,enc.encode(data)));};
const cookie=(req,name)=>req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)??'';
const setCookie=(req,name,value,seconds)=>`${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.max(0,Math.floor(seconds))}${new URL(req.url).protocol==='https:'?'; Secure':''}`;
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const error=(message,status=400)=>Object.assign(new Error(message),{status});
let initPromise;
export async function init(env){
 if(!env.DB)throw error('数据库尚未配置',503);
 if(!initPromise)initPromise=env.DB.batch([
 `CREATE TABLE IF NOT EXISTS codes (id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, status TEXT NOT NULL DEFAULT 'unused', created INTEGER NOT NULL, deadline INTEGER, days INTEGER NOT NULL DEFAULT 30, redeemed INTEGER, expires INTEGER, token TEXT UNIQUE, recovery TEXT UNIQUE, idem TEXT, progress TEXT, report TEXT, revision INTEGER NOT NULL DEFAULT 0)`,
 `CREATE INDEX IF NOT EXISTS codes_expiry ON codes(status,expires)`,
 `CREATE TABLE IF NOT EXISTS admins (token TEXT PRIMARY KEY, expires INTEGER NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS attempts (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, action TEXT NOT NULL, code_id TEXT, note TEXT)`,
 `CREATE TABLE IF NOT EXISTS access_settings (id INTEGER PRIMARY KEY CHECK(id=1), password_hash TEXT NOT NULL, days INTEGER NOT NULL DEFAULT 30, updated INTEGER NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS majors (id INTEGER PRIMARY KEY, school TEXT NOT NULL, major TEXT NOT NULL, direction TEXT, body TEXT NOT NULL)`
 ].map(s=>env.DB.prepare(s))).catch(e=>{initPromise=null;throw e;});await initPromise;
}
export async function cleanup(env){await init(env);const n=Date.now();await env.DB.batch([
 env.DB.prepare("UPDATE codes SET status='retained_expired', token=NULL,recovery=NULL,idem=NULL,progress=NULL,report=NULL WHERE expires IS NOT NULL AND expires<=? AND status='used'").bind(n),
 env.DB.prepare('DELETE FROM admins WHERE expires<=?').bind(n),env.DB.prepare('DELETE FROM attempts WHERE until<=?').bind(n)
 ]);}
async function rate(req,env,kind,max=12){
 const ip=req.headers.get('CF-Connecting-IP')??'local';const bucket=await hash(kind+':'+ip);const now=Date.now(),until=now+600000;
 const row=await env.DB.prepare('INSERT INTO attempts(bucket,count,until) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=CASE WHEN until<=? THEN 1 ELSE count+1 END,until=CASE WHEN until<=? THEN ? ELSE until END RETURNING count').bind(bucket,until,now,now,until).first();
 if(row.count>max)throw error('尝试过于频繁，请十分钟后再试。',429);
}
async function user(req,env){const token=cookie(req,'xk_session');if(!token)throw error('请先输入访问密码或恢复本人会话。',401);const row=await env.DB.prepare("SELECT * FROM codes WHERE token=? AND status='used' AND expires>?").bind(await hash(token),Date.now()).first();if(!row)throw error('会话已到期或失效，请使用恢复凭据或联系店铺。',401);return row;}
async function admin(req,env){const t=cookie(req,'xk_admin');if(!t||!await env.DB.prepare('SELECT token FROM admins WHERE token=? AND expires>?').bind(await hash(t),Date.now()).first())throw error('请先完成管理员认证。',401);}
async function accessSettings(env){
 const saved=await env.DB.prepare('SELECT password_hash,days,updated FROM access_settings WHERE id=1').first();
 return saved??{password_hash:env.ACCESS_PASSWORD?await hash(env.ACCESS_PASSWORD):null,days:30,updated:null};
}
async function body(req){const text=await req.text();if(text.length>60000)throw error('提交内容过大',413);try{return JSON.parse(text);}catch{throw error('请求内容格式不正确');}}
function secret(env){if(!env.SESSION_SECRET||env.SESSION_SECRET.length<32)throw error('服务端会话密钥尚未配置',503);return env.SESSION_SECRET;}
async function targetsFor(a,env){
 const out=[];for(const t of a.targets??[]){
 const r=t.recordId?await env.DB.prepare('SELECT body FROM majors WHERE id=?').bind(+t.recordId).first():null;
 const value=r?JSON.parse(r.body):{id:'manual-'+out.length,major_name:String(t.name??'待核实目标').slice(0,120),requirement_status:'unknown',rule:null,plan_status:'unknown'};
 out.push({...value,priority:t.priority===true});}return out;
}
export async function handleApi(req,env){
 const url=new URL(req.url),p=url.pathname;const publicPaths=['/api/public','/api/demo/config','/api/demo/report'];
 try{
 if(req.method!=='GET'&&req.method!=='HEAD'){
 if(req.headers.get('origin')!==url.origin)throw error('请求来源不匹配，请从本站页面操作。',403);
 }
 if(p==='/api/public')return json({directions:config.directions,policies:config.policies,sources:config.sources,version:config.version,audit});
 if(p==='/api/demo/config')return json({...config,questions:demoQuestions,demo:true,sample:sampleAnswers()});
 if(p==='/api/demo/report'&&req.method==='POST'){
 const b=await body(req),errors=validateAnswers(b.answers,true);if(errors.length)throw error(errors.join('；'));
 // Demo has no access to real records or sessions; all optional manual targets stay unknown.
 const targets=(b.answers.targets??[]).map((t,i)=>({id:'demo-'+i,major_name:t.name??'演示目标',priority:!!t.priority,rule:null,requirement_status:'unknown'}));
 const report=buildReport(b.answers,targets,new Date().toISOString());report.version={...report.version,questionnaire:'demo-1.0.0'};report.missing=report.missing.map(m=>({...m,text:demoQuestions.find(q=>q.id===m.id)?.text??m.text}));return json({report});
 }
 await init(env);await cleanup(env);
 if(p==='/api/access-info'){
 const settings=await accessSettings(env);return json({enabled:!!settings.password_hash,days:settings.days});
 }
 if(p==='/api/access'&&req.method==='POST'){
 await rate(req,env,'access',30);const b=await body(req),settings=await accessSettings(env);
 if(!settings.password_hash)throw error('访问密码尚未设置，请联系店铺。',503);
 if(typeof b.password!=='string'||!await equal(await hash(b.password.trim()),settings.password_hash))throw error('访问密码不正确，请检查大小写或联系店铺获取最新密码。',401);
 if(b.consent!==true)throw error('请先阅读并同意保存与保留说明。');
 if(!/^[a-f0-9]{48,64}$/.test(b.idempotency??''))throw error('访问请求已失效，请刷新重试');
 if(b.newSession!==true){let current;try{current=await user(req,env);}catch{}if(current)return json({continued:true,expires:current.expires,days:current.days,reference:current.id});}
 const n=Date.now(),digest=await hash('shared:'+b.idempotency),idem=await hash(b.idempotency);
 const token=await mac(secret(env),'session:'+digest+':'+b.idempotency),recovery=await mac(secret(env),'recovery:'+digest+':'+b.idempotency);
 await env.DB.prepare("INSERT INTO codes(id,digest,status,created,days,redeemed,expires,token,recovery,idem) VALUES(?,?,'used',?,?,?,?,?,?,?) ON CONFLICT(digest) DO NOTHING").bind(crypto.randomUUID(),digest,n,settings.days,n,n+settings.days*86400000,await hash(token),await hash(recovery),idem).run();
 const current=await env.DB.prepare('SELECT * FROM codes WHERE digest=?').bind(digest).first();
 if(current.status!=='used'||current.expires<=n)throw error('本次访问请求已结束，请刷新后重新输入访问密码。',409);
 if(current.token!==await hash(token))throw error('此会话已恢复到另一浏览器，请使用个人恢复凭据。',409);
 return json({expires:current.expires,days:current.days,recovery,reference:current.id},200,{'Set-Cookie':setCookie(req,'xk_session',token,(current.expires-n)/1000)});
 }
 if(p==='/api/code-info'&&req.method==='POST'){
 await rate(req,env,'redeem');const b=await body(req),digest=await hash(String(b.code??'').trim().replaceAll('-','').toLowerCase());
 const row=await env.DB.prepare('SELECT status,days,deadline FROM codes WHERE digest=?').bind(digest).first();
 if(!row)throw error('没有找到有效兑换码，请检查是否复制完整。');
 if(row.status==='disabled')throw error('此兑换码已停用，请联系店铺客服。');
 if(row.status!=='unused')throw error('此兑换码已兑换或结束保留，请使用原浏览器或恢复凭据。');
 if(row.deadline&&row.deadline<=Date.now())throw error('此兑换码已超过可兑换期限，请联系店铺客服。');
 return json({days:row.days,deadline:row.deadline});
 }
 if(p==='/api/redeem'&&req.method==='POST'){
 await rate(req,env,'redeem');const b=await body(req);if(!/^[a-f0-9]{48,64}$/.test(b.idempotency??''))throw error('兑换请求已失效，请刷新重试');
 const digest=await hash(String(b.code??'').trim().replaceAll('-','').toLowerCase());const row=await env.DB.prepare('SELECT * FROM codes WHERE digest=?').bind(digest).first();
 if(!row)throw error('没有找到有效兑换码，请检查是否复制完整。');
 const idem=await hash(b.idempotency);const n=Date.now();
 if(row.status==='disabled')throw error('此兑换码已停用，请联系店铺客服。');
 if(row.status==='retained_expired')throw error('此兑换码的报告保留期已结束。');
 if(row.status==='used'&&row.idem!==idem)throw error('此兑换码已兑换，请使用原浏览器继续，或使用独立恢复凭据找回。');
 if(row.status==='unused'&&row.deadline&&row.deadline<=n)throw error('此兑换码已超过可兑换期限，请联系店铺客服。');
 if(b.consent!==true)throw error('请先阅读并同意保存与保留说明。');
 const token=await mac(secret(env),'session:'+digest+':'+b.idempotency),recovery=await mac(secret(env),'recovery:'+digest+':'+b.idempotency);
 let current=row;
 if(row.status==='unused'){
 current=await env.DB.prepare("UPDATE codes SET status='used',redeemed=?,expires=?,token=?,recovery=?,idem=? WHERE id=? AND status='unused' AND (deadline IS NULL OR deadline>?) RETURNING *").bind(n,n+row.days*86400000,await hash(token),await hash(recovery),idem,row.id,n).first();
 if(!current){const retry=await env.DB.prepare('SELECT * FROM codes WHERE id=? AND idem=?').bind(row.id,idem).first();if(!retry)throw error('此兑换码已被兑换，请使用原浏览器或恢复凭据。',409);current=retry;}
 await env.DB.prepare('INSERT INTO audit_log(at,action,code_id) VALUES(?,?,?)').bind(n,'redeem',row.id).run();
 }
 // An idempotent replay may not revive a token rotated by recovery.
 if(current.token!==await hash(token))throw error('会话已恢复到另一浏览器，请使用恢复凭据。',409);
 return json({expires:current.expires,days:current.days,recovery,reference:row.id},200,{'Set-Cookie':setCookie(req,'xk_session',token,(current.expires-n)/1000)});
 }
 if(p==='/api/recovery'&&req.method==='POST'){
 await rate(req,env,'recovery');const b=await body(req),n=Date.now(),token=random();
 const row=await env.DB.prepare("UPDATE codes SET token=? WHERE recovery=? AND status='used' AND expires>? RETURNING expires,id").bind(await hash(token),await hash(String(b.recovery??'').trim()),n).first();
 if(!row)throw error('恢复凭据无效或已超过保留期。');
 await env.DB.prepare('INSERT INTO audit_log(at,action,code_id) VALUES(?,?,?)').bind(n,'recover',row.id).run();
 return json({ok:true},200,{'Set-Cookie':setCookie(req,'xk_session',token,(row.expires-n)/1000)});
 }
 if(p==='/api/admin/login'&&req.method==='POST'){
 await rate(req,env,'admin',8);const b=await body(req);if(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<16)throw error('管理员密码尚未配置（至少16字符）',503);
 if(!await equal(b.password,env.ADMIN_PASSWORD))throw error('管理员凭据不正确。',401);
 const t=random();await env.DB.prepare('INSERT INTO admins VALUES(?,?)').bind(await hash(t),Date.now()+3600000).run();return json({ok:true},200,{'Set-Cookie':setCookie(req,'xk_admin',t,3600)});
 }
 if(p.startsWith('/api/admin/')){
 await admin(req,env);
 if(p==='/api/admin/access'&&req.method==='GET'){const s=await accessSettings(env);return json({enabled:!!s.password_hash,days:s.days,updated:s.updated});}
 if(p==='/api/admin/access'&&req.method==='POST'){
 const b=await body(req),password=String(b.password??'').trim();
 if(password.length<10||password.length>80)throw error('访问密码请设置为10—80个字符。');
 if(!Number.isInteger(b.days)||b.days<1||b.days>365)throw error('保留期应为1—365天');
 await env.DB.batch([env.DB.prepare('INSERT INTO access_settings(id,password_hash,days,updated) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET password_hash=excluded.password_hash,days=excluded.days,updated=excluded.updated').bind(await hash(password),b.days,Date.now()),env.DB.prepare('INSERT INTO audit_log(at,action,note) VALUES(?,?,?)').bind(Date.now(),'change_access_password','新会话保留天数='+b.days)]);
 return json({ok:true,days:b.days});
 }
 if(p==='/api/admin/import-majors'&&req.method==='POST'){
 const b=await body(req);if(!Array.isArray(b.rows)||!b.rows.length||b.rows.length>50)throw error('每批导入1—50条官方记录');
 for(const r of b.rows)if(!Number.isInteger(r.id)||typeof r.school_name!=='string'||typeof r.major_name!=='string'||r.source_url!=='https://jyt.fujian.gov.cn/ztzl/fjsgkzhgg/zctz/202502/t20250214_6715078.htm')throw error('官方记录格式不正确');
 await env.DB.batch(b.rows.map(r=>env.DB.prepare('INSERT INTO majors(id,school,major,direction,body) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET school=excluded.school,major=excluded.major,direction=excluded.direction,body=excluded.body').bind(r.id,r.school_name,r.major_name,r.direction_id??null,JSON.stringify(r))));return json({imported:b.rows.length});
 }
 if(p==='/api/admin/import-majors'&&req.method==='GET'){const r=await env.DB.prepare('SELECT COUNT(*) n FROM majors').first();return json({records:r.n});}
 if(p==='/api/admin/logout'&&req.method==='POST'){await env.DB.prepare('DELETE FROM admins WHERE token=?').bind(await hash(cookie(req,'xk_admin'))).run();return json({ok:true},200,{'Set-Cookie':setCookie(req,'xk_admin','',0)});}
 if(p==='/api/admin/codes'&&req.method==='GET'){
 const q=url.searchParams.get('q')??'';const rows=await env.DB.prepare('SELECT id,digest,status,created,deadline,days,redeemed,expires FROM codes WHERE id LIKE ? OR digest LIKE ? ORDER BY created DESC LIMIT 100').bind(q+'%',q+'%').all();const logs=await env.DB.prepare('SELECT at,action,code_id,note FROM audit_log ORDER BY at DESC LIMIT 25').all();return json({codes:rows.results,audit:logs.results,now:Date.now()});
 }
 if(p==='/api/admin/codes'&&req.method==='POST'){
 const b=await body(req);if(!Number.isInteger(b.count)||b.count<1||b.count>100)throw error('每批生成1—100个码');if(!Number.isInteger(b.days)||b.days<1||b.days>365)throw error('保留期应为1—365天');const deadline=b.deadline?Date.parse(b.deadline):null;if(deadline&&deadline<=Date.now()||Number.isNaN(deadline))throw error('兑换截止必须为未来日期');
 const codes=[],statements=[];for(let i=0;i<b.count;i++){const raw=random(),id=crypto.randomUUID();codes.push({id,code:raw,days:b.days,deadline});statements.push(env.DB.prepare('INSERT INTO codes(id,digest,created,deadline,days) VALUES(?,?,?,?,?)').bind(id,await hash(raw),Date.now(),deadline,b.days));}
 statements.push(env.DB.prepare('INSERT INTO audit_log(at,action,note) VALUES(?,?,?)').bind(Date.now(),'generate','count='+b.count));await env.DB.batch(statements);return json({codes});
 }
 if(p==='/api/admin/action'&&req.method==='POST'){
 const b=await body(req),note=String(b.note??'').trim().slice(0,300);if(!note)throw error('请填写客服核验或操作原因');
 if(b.action==='disable'){
 const r=await env.DB.prepare("UPDATE codes SET status='disabled' WHERE id=? AND status='unused' RETURNING id").bind(b.id).first();if(!r)throw error('只可停用未使用码');
 }else if(b.action==='reset'){
 if(!/^[a-f0-9]{48,64}$/.test(b.recovery??''))throw error('恢复凭据格式不正确');
 const r=await env.DB.prepare("UPDATE codes SET token=NULL,recovery=?,idem=NULL WHERE id=? AND status='used' AND expires>? RETURNING id").bind(await hash(b.recovery??''),b.id,Date.now()).first();
 if(!/^[a-f0-9]{48,64}$/.test(b.recovery??''))throw error('恢复凭据格式不正确');if(!r)throw error('仅能重置保留期内的已兑换会话');
 }else throw error('不支持的管理动作');
 await env.DB.prepare('INSERT INTO audit_log(at,action,code_id,note) VALUES(?,?,?,?)').bind(Date.now(),b.action,b.id,note).run();return json({ok:true});
 }
 throw error('管理接口不存在',404);
 }
 const u=await user(req,env);
 if(p==='/api/config')return json({...config,demo:false});
 if(p==='/api/session')return json({expires:u.expires,reference:u.id,revision:u.revision,progress:u.progress?JSON.parse(u.progress):null,report:u.report?JSON.parse(u.report):null});
 if(p==='/api/logout'&&req.method==='POST'){return json({ok:true},200,{'Set-Cookie':setCookie(req,'xk_session','',0)});}
 if(p==='/api/delete'&&req.method==='POST'){await env.DB.prepare("UPDATE codes SET status='retained_expired',token=NULL,recovery=NULL,idem=NULL,progress=NULL,report=NULL WHERE id=?").bind(u.id).run();return json({ok:true},200,{'Set-Cookie':setCookie(req,'xk_session','',0)});}
 if(p==='/api/progress'&&req.method==='PUT'){
 const b=await body(req);const errors=validateAnswers(b.answers);if(errors.length)throw error(errors.join('；'));const progress={answers:b.answers,step:Number.isInteger(b.step)?Math.max(0,Math.min(b.step,29)):0};
 const r=await env.DB.prepare('UPDATE codes SET progress=?,revision=revision+1 WHERE id=? AND revision=? RETURNING revision').bind(JSON.stringify(progress),u.id,b.revision).first();if(!r)throw error('另一页面已更新进度，请刷新后继续，避免覆盖。',409);return json({revision:r.revision,savedAt:Date.now()});
 }
 if(p==='/api/report'&&req.method==='POST'){
 const b=await body(req),errors=validateAnswers(b.answers,true);if(errors.length)throw error(errors.join('；'));if(missingAnswers(b.answers).length&&!b.allowMissing)throw error('请确认以信息不足生成报告。');
 const report=buildReport(b.answers,await targetsFor(b.answers,env),new Date().toISOString());
 const r=await env.DB.prepare('UPDATE codes SET report=? WHERE id=? AND revision=? RETURNING id').bind(JSON.stringify(report),u.id,b.revision).first();if(!r)throw error('进度已发生变化，请先保存最新作答。',409);return json({report});
 }
 if(p==='/api/report'&&req.method==='GET')return u.report?json({report:JSON.parse(u.report)}):json({message:'尚未生成报告'},404);
 if(p==='/api/majors'){
 const q=(url.searchParams.get('q')??'').trim().slice(0,60),offset=Math.max(0,Math.min(50000,parseInt(url.searchParams.get('offset')??'0')||0));if(q.length<2)return json({rows:[],total:0,message:'请输入至少两个字搜索高校或专业'});
 const search='%'+q.replaceAll('%','\\%').replaceAll('_','\\_')+'%';const where="WHERE school LIKE ? ESCAPE '\\' OR major LIKE ? ESCAPE '\\'";
 const rows=await env.DB.prepare('SELECT body FROM majors '+where+' ORDER BY id LIMIT 20 OFFSET ?').bind(search,search,offset).all();const count=await env.DB.prepare('SELECT COUNT(*) n FROM majors '+where).bind(search,search).first();return json({rows:rows.results.map(x=>JSON.parse(x.body)),total:count.n,offset,scope:'福建2027参考要求；实际招生计划未核验'});
 }
 if(p==='/api/combinations')return json({combos:combinations(url.searchParams.get('province'),url.searchParams.get('year'))});
 throw error('接口不存在',404);
 }catch(e){return json({message:e.status?e.message:'暂时无法连接服务，填写内容未提交，请稍后重试。'},e.status??500);}
}
export async function authorizePage(req,env){try{await init(env);await user(req,env);return true;}catch{return false;}}
