import test from 'node:test';
import assert from 'node:assert/strict';
import {buildReport,sampleAnswers,SUBJECTS} from '../server/rules.mjs';
const index=c=>(c.score-1)/4*100;
function scenario(strong,weak={performance:1,interest:1,ease:1}){
 const a=sampleAnswers();a.school={status:'all'};a.targets=[];
 for(const s of SUBJECTS)a.subjects[s]={...(['物理','化学','地理'].includes(s)?strong:weak)};
 return a;
}
test('三个强项全满可以达到100，弱科替代明显拉开差距',()=>{
 const r=buildReport(scenario({performance:5,interest:5,ease:5}));
 assert.equal(index(r.candidates[0]),100);assert.ok(Math.abs(index(r.candidates[1])-46.6666666667)<1e-6);
});
test('现实非满分输入可以超过90分',()=>{
 const r=buildReport(scenario({performance:5,interest:5,ease:4}));
 assert.ok(Math.abs(index(r.candidates[0])-93.75)<1e-6);assert.ok(Math.abs(index(r.candidates[1])-43.75)<1e-6);
});
test('同样的三科平均，均衡组合高于有明显弱项的组合',()=>{
 const a=scenario({performance:4,interest:4,ease:4});
 a.subjects['历史']={performance:5,interest:5,ease:5};a.subjects['生物']={performance:5,interest:5,ease:5};a.subjects['思想政治']={performance:2,interest:2,ease:2};
 const r=buildReport(a),stable=r.all.find(c=>c.subjects.join('|')==='物理|化学|地理'),uneven=r.all.find(c=>c.subjects.includes('历史')&&c.subjects.includes('生物')&&c.subjects.includes('思想政治'));
 assert.equal(stable.baseScore,uneven.baseScore);assert.ok(index(stable)>index(uneven));assert.equal(Math.round(index(stable)),75);assert.equal(Math.round(index(uneven)),60);
});
test('相同回答保持并列，不能人为强行拉开差距',()=>{
 const r=buildReport(scenario({performance:4,interest:3,ease:3},{performance:4,interest:3,ease:3}));
 assert.ok(r.all.every(c=>Math.abs(index(c)-60)<1e-8));
});
test('三科最低评价对应0，得分不会超出百分制范围',()=>{
 const r=buildReport(scenario({performance:1,interest:1,ease:1}));assert.ok(r.all.every(c=>index(c)===0));
});
test('任意单一学科指标提高都不能降低包含它的组合分',()=>{
 for(const preference of ['A','B','C','D'])for(const subject of SUBJECTS.slice(0,6))for(const field of ['performance','interest','ease']){
 const a=scenario({performance:3,interest:3,ease:3},{performance:3,interest:3,ease:3});a.preference=preference;
 const before=buildReport(a);a.subjects[subject][field]=4;const after=buildReport(a);
 before.all.forEach((c,i)=>assert.ok(after.all[i].score>=c.score));
 }
});
