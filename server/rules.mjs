import config from '../data/config.json' with {type:'json'};
export const SUBJECTS=config.subjects;
export const WEIGHTS={A:[.4,.35,.25],B:[.6,.25,.15],C:[.25,.6,.15],D:[.25,.25,.5]};
export const key=c=>SUBJECTS.filter(s=>c.includes(s)).join('|');
export const validScore=v=>typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=5;
const average=a=>a.every(validScore)?a.reduce((s,v)=>s+v,0)/a.length:null;
export function policyFor(province,year){const p=config.policies.find(p=>p.province===province);return p&&Number.isInteger(+year)&&+year>=2027&&+year<=2100?p:null;}
export function combinations(province,year){
 const p=policyFor(province,year);if(!p)return [];
 const pool=SUBJECTS.slice(0,province==='浙江'?7:6),out=[];
 for(let i=0;i<pool.length;i++)for(let j=i+1;j<pool.length;j++)for(let k=j+1;k<pool.length;k++){
 const c=[pool[i],pool[j],pool[k]];if(p.mode!=='3+1+2'||c.filter(x=>['物理','历史'].includes(x)).length===1)out.push(c);
 }return out;
}
export function pageIds(p){return ['B1','B2',...Array.from({length:28},(_,i)=>'Q'+(i+1)).filter(id=>id!=='Q7'||p==='浙江')];}
export function requirementMatch(combo,rule){
 if(!rule||(!Array.isArray(rule.required_all)&&!Array.isArray(rule.required_any)))return {state:'unknown',missing:[]};
 const all=rule.required_all??[],any=rule.required_any??[];
 if([...all,...any].some(s=>!SUBJECTS.includes(s)))return {state:'unknown',missing:[]};
 const missing=all.filter(s=>!combo.includes(s));if(any.length&&!any.some(s=>combo.includes(s)))missing.push('任选其一：'+any.join('／'));
 return {state:missing.length?'false':'true',missing};
}
export function targetMatch(combo,t,profile){
 const reference=requirementMatch(combo,t.rule);
 const applicable=t.requirement_status==='verified_reference'&&t.province===profile.province&&+profile.year===2027&&t.valid_from<=+profile.year&&(!t.valid_to||t.valid_to>=+profile.year);
 return {...t,reference,state:applicable?reference.state:'unknown',missing:applicable?reference.missing:[],scope:t.province&&t.province!==profile.province?'跨省参考':+profile.year!==2027?'目标年份最新调整待核验':t.rule?'提前公布的选科要求，招生计划未核验':'具体目标要求待核验'};
}
export function validateAnswers(a,final=false){
 const errors=[];if(!a||typeof a!=='object'||Array.isArray(a))return ['作答格式无效'];
 const p=a.profile??{};
 if(final){if(![...config.policies.map(x=>x.province),'不确定'].includes(p.province))errors.push('请选择高考报名省份或不确定');if(!['2027','2028','2029','2030','2026','其他','不确定'].includes(String(p.year)))errors.push('请选择高考年份');if(!['高一未定','高一已有初步方案','高二考虑调整','高三或复读','其他'].includes(p.stage))errors.push('请选择当前阶段');if(!['尚无','已有','已确定想比较'].includes(p.planStatus))errors.push('请选择原方案状态');}
 const original=p.original??[];
 if(!Array.isArray(original)||new Set(original).size!==original.length||original.some(s=>!SUBJECTS.slice(0,p.province==='浙江'?7:6).includes(s))||(p.planStatus!=='尚无'&&p.planStatus&&final&&original.length!==3))errors.push('原方案需选择三门不重复的可用科目');
 for(const [s,v] of Object.entries(a.subjects??{}))if(!SUBJECTS.includes(s)||!v||typeof v!=='object'||Object.values(v).some(x=>x!==null&&!validScore(x)))errors.push('学科回答数值无效');
 for(const [q,v] of Object.entries(a.responses??{}))if(!/^Q(1[1-9]|2[0-8])$/.test(q)||(v!==null&&!validScore(v)))errors.push('探索题回答无效');
 if(a.preference&&!['A','B','C','D','E'].includes(a.preference))errors.push('比较偏好无效');
 if(!Array.isArray(a.directions??[])||(a.directions??[]).length>3||(a.directions??[]).some(id=>!config.directions.some(d=>d.id===id))||new Set(a.directions??[]).size!==(a.directions??[]).length)errors.push('最多选择三个专业方向');
 if(a.explore&&(a.directions??[]).length)errors.push('不确定与已选方向不能同时选择');
 if(!Array.isArray(a.targets??[])||(a.targets??[]).length>3||(a.targets??[]).some(t=>!t||typeof t!=='object'||(t.name&&String(t.name).length>120)))errors.push('最多填写三个具体目标，每条不超过120字');
 const school=a.school??{};if(school.status&&!['all','subset','unknown'].includes(school.status))errors.push('开班选择无效');
 if(school.status==='subset'){
 const allowed=combinations(p.province,p.year).map(key);if(!Array.isArray(school.combos)||!school.combos.length||school.combos.some(k=>!allowed.includes(k)))errors.push('请至少选择一个本省规则允许且学校开设的组合');
 }return [...new Set(errors)];
}
export function missingAnswers(a){
 const missing=[];const p=a.profile??{};
 SUBJECTS.slice(0,p.province==='浙江'?7:6).forEach((s,i)=>['interest','performance','ease'].forEach(f=>{if(!validScore(a.subjects?.[s]?.[f]))missing.push({id:'Q'+(i+1),text:s+' · '+({interest:'兴趣',performance:'相对表现',ease:'学习负担'}[f])});}));
 if(!a.explore&&!(a.directions??[]).length)missing.push({id:'Q8',text:'目标专业方向'});
 if(!a.school?.status||a.school.status==='unknown')missing.push({id:'Q9',text:'学校开班情况'});
 if(!a.preference)missing.push({id:'Q10',text:'比较偏好'});
 for(let q=11;q<=28;q++)if(!validScore(a.responses?.['Q'+q]))missing.push({id:'Q'+q,text:config.questions.find(x=>x.id==='Q'+q)?.text??'探索题'});
 return missing;
}
export function buildReport(a,targets=[],now='2026-12-05T00:00:00.000Z'){
 const p=a.profile,legal=combinations(p.province,p.year),pol=policyFor(p.province,p.year),priority=targets.filter(x=>x.priority);
 const metrics=c=>{
 const values={performance:average(c.map(s=>a.subjects?.[s]?.performance)),interest:average(c.map(s=>a.subjects?.[s]?.interest)),ease:average(c.map(s=>a.subjects?.[s]?.ease))};
 const complete=Object.values(values).every(v=>v!==null),w=WEIGHTS[a.preference];
 const subjectScores=complete&&w?c.map(subject=>({subject,score:w[0]*a.subjects[subject].performance+w[1]*a.subjects[subject].interest+w[2]*a.subjects[subject].ease})):[];
 const baseScore=subjectScores.length?subjectScores.reduce((total,s)=>total+s.score,0)/subjectScores.length:null;
 const weakestScore=subjectScores.length?Math.min(...subjectScores.map(s=>s.score)):null;
 // Deliberately transparent product rule: the weakest subject should not be
 // fully hidden by the other two. This is not a calibrated success probability.
 const score=baseScore===null?null:0.7*baseScore+0.3*weakestScore;
 const matches=targets.map(t=>targetMatch(c,t,p));
 const prior=matches.filter(t=>t.priority);const targetState=prior.length?(prior.some(t=>t.state==='false')?'false':prior.some(t=>t.state==='unknown')?'unknown':'true'):'none';
 const missing=c.flatMap(s=>['interest','performance','ease'].filter(f=>!validScore(a.subjects?.[s]?.[f])).map(f=>s+'的'+({interest:'兴趣',performance:'表现',ease:'负担'}[f])));
 const high=c.filter(s=>validScore(a.subjects?.[s]?.interest)&&a.subjects[s].interest>=4);
 const burden=c.filter(s=>validScore(a.subjects?.[s]?.ease)&&a.subjects[s].ease<=2);
 return {subjects:c,key:key(c),...values,score,baseScore,weakestScore,subjectScores,complete,targets:matches,targetState,missing,reason:high.length?'你在本次回答中较喜欢'+high.join('、')+'。':'按已提供的三项学科信息比较。',tradeoff:burden.length?burden.join('、')+'目前需要更多学习投入，请核对复习安排。':'仍需结合课程体验与连续几次考试检视，当前感受可能变化。',opening:a.school?.status==='unknown'||!a.school?.status?'开班待确认':'按学校开班回答筛选'};
 };
 const all=legal.filter(c=>a.school?.status!=='subset'||a.school.combos.includes(key(c))).map(metrics);
 const originalKey=key(p.original??[]),original=originalKey?metrics(p.original):null;
 const originalStatus=!original?'尚无原方案':!legal.some(c=>key(c)===originalKey)?(pol?'原方案不符合当前规则结构':'当前地区与年份规则未配置'):!all.some(c=>c.key===originalKey)?'学校明确不开设':'可比较';
 const verifiedPriority=priority.filter(t=>targetMatch([],t,p).state!=='unknown');
 const compatible=all.filter(c=>verifiedPriority.every(t=>c.targets.find(m=>m.id===t.id)?.state==='true'));
 const conflict=verifiedPriority.length>0&&compatible.length===0;
 const complete=all.filter(c=>c.score!==null).sort((a,b)=>b.score-a.score||legal.findIndex(c=>key(c)===a.key)-legal.findIndex(c=>key(c)===b.key));
 const selected=[];const add=c=>{if(c&&!selected.some(x=>x.key===c.key)&&selected.length<3)selected.push(c);};
 if(complete.length){
 add(verifiedPriority.length&&!conflict?complete.find(c=>compatible.includes(c))??compatible[0]:complete[0]);
 add(complete.find(c=>c.key!==selected[0]?.key&&targets.length&&c.targets.every(t=>t.state==='true'))??complete.find(c=>c.key!==selected[0]?.key));
 add(all.find(c=>c.key===originalKey));for(const c of complete)add(c);for(const c of all)add(c);
 }else{add(all.find(c=>c.key===originalKey));if(verifiedPriority.length)for(const c of compatible)add(c);for(const c of all)add(c);}
 selected.forEach(c=>{c.label=c.score===null?'待比较方案':'当前候选方案';c.isOriginal=c.key===originalKey;c.close=selected.some(o=>o!==c&&c.score!==null&&o.score!==null&&Math.abs(o.score-c.score)<=.1+1e-9);});
 const pairs={R:[11,17],I:[12,18],A:[13,19],S:[14,20],E:[15,21],C:[16,22]};
 const interests=Object.fromEntries(Object.entries(pairs).map(([k,qs])=>[k,{score:average(qs.map(q=>a.responses?.['Q'+q])),questions:qs.map(q=>'Q'+q)}]));
 const signals={curiosity:average([a.responses?.Q23,a.responses?.Q26]),planning:average([a.responses?.Q24,validScore(a.responses?.Q27)?6-a.responses.Q27:null]),worry:average([a.responses?.Q25,a.responses?.Q28])};
 const interestValues=Object.values(interests).map(x=>x.score).filter(x=>x!==null);const flat=interestValues.length===6&&new Set(interestValues).size===1;
 const top=interestValues.length?Math.max(...interestValues):null;
 const topTags=flat?[]:Object.keys(interests).filter(k=>interests[k].score===top&&top!==null);
 const directions=config.directions.map(d=>({...d,selected:(a.directions??[]).includes(d.id),interestMatch:d.tags.filter(t=>topTags.includes(t)).length})).sort((a,b)=>Number(b.selected)-Number(a.selected)||b.interestMatch-a.interestMatch||a.id.localeCompare(b.id));
 return {version:config.version,scoring:{method:'mean-and-weakest',meanWeight:0.7,weakestWeight:0.3},createdAt:now,profile:p,policy:pol,preference:a.preference??null,school:a.school??{status:'unknown'},candidates:selected,all,original,originalStatus,conflict,interests,signals,flat,topTags,directions,missing:missingAnswers(a),targets,legalCount:legal.length,availableCount:all.length,scope:p.province==='福建'?'福建提前公布参考要求；实际招生计划未核验':'福建参考表为跨省参考，不能证明本省报考资格',future:+p.year>2027?'按2027及以后要求参考，目标年份最新调整未核验':null,unranked:complete.length===0};
}
export function sampleAnswers(){
 const a={profile:{province:'江苏',year:'2027',stage:'高一未定',planStatus:'已有',original:['物理','化学','地理']},subjects:{},directions:['33','19'],targets:[],school:{status:'unknown'},preference:'A',responses:{}};
 SUBJECTS.forEach((s,i)=>a.subjects[s]={interest:[4,4,3,3,3,5,3][i],performance:[4,4,3,3,3,4,3][i],ease:[3,3,2,3,4,4,3][i]});
 for(let i=11;i<=28;i++)a.responses['Q'+i]=[3,5,4,4,3,3][(i-11)%6];return a;
}
