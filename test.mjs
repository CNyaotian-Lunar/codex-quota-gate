import assert from 'node:assert/strict'
import {sample,measure,decide} from './gate.mjs'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
const now=Date.parse('2026-12-16T09:00:00+08:00')
const reset=Date.parse('2026-12-20T12:00:00+08:00')/1000
const w=(usedPercent,resetsAt=reset)=>({usedPercent,resetsAt,windowDurationMins:10080,account:'test'})
const initial=measure(null,w(28),now)
const read=(u,t=now,r=reset)=>measure(initial.snapshot,w(u,r),t)
assert.equal(initial.days,5)
assert.equal(initial.budget,14.4)
assert.equal(read(28,now,reset-43200).days,5)
assert.equal(read(38,now+86400000).budget,15.5)
assert.equal(read(38,now+86400000).spent,0)
assert.equal(read(0).spent,0)
assert.equal(measure(read(49).snapshot,w(35),now).spent,21)
assert.equal(read(34,now,reset+86400).spent,6)
assert.throws(()=>read(101))
for(const event of ['UserPromptSubmit','PostToolUse']){
 for(const [u,pattern] of [[42.39,/^\[额度\]/],[42.4,/SOFT/],[47.39,/SOFT/],[47.4,/等待用户/],[48,/等待用户/]]){
  const result=decide(read(u),event)
  assert.equal(result.decision,undefined)
  assert.equal(result.hookSpecificOutput.hookEventName,event)
  assert.match(result.hookSpecificOutput.additionalContext,pattern)
 }
}
const dir=fs.mkdtempSync(join(tmpdir(),'quota-')),file=join(dir,'baseline.json')
let calls=0,active=0,peak=0
const results=await Promise.all(Array.from({length:5},()=>sample(file,async()=>{
 calls++;peak=Math.max(peak,++active);await wait(30);active--;return w(28)
},()=>now)))
assert.equal(peak,1)
assert.equal(calls,1)
import {selectWindow} from './quota.mjs'
const short=selectWindow({rateLimits:{primary:{...w(80,Math.floor(Date.now()/1000)+2000),windowDurationMins:300}}})
assert(short.shortReset)
assert.equal(selectWindow({rateLimitsByLimitId:{codex:{secondary:w(20)}}}).usedPercent,20)
const check=(dt,value)=>sample(file,()=>{calls++;return value},()=>now+dt)
assert.equal((await check(44999,w(50))).spent,0)
assert.equal((await check(45000,w(50))).spent,22)
assert.equal(calls,2)
assert.equal((await check(90000,short)).shortOnly,true)
assert.match(decide(await check(90001,w(51)),'PostToolUse').hookSpecificOutput.additionalContext,/等待用户/)
assert.equal((await check(135000,w(51))).spent,23)
assert.equal(calls,4)
const midnight=15*3600000
await check(midnight-1,w(52))
assert.equal((await check(midnight,w(53))).spent,0)
assert.equal(calls,6)
const msg=x=>decide(x,'PostToolUse').hookSpecificOutput.additionalContext
const at=Date.parse('2026-12-20T18:00:00+08:00')
const later=Date.parse('2026-12-27T12:00:00+08:00')/1000
let s
for(const [u,expected,pattern] of [[10,0,/额度/],[20,10,/额度/],[19,10,/额度/],[22,12,/SOFT/],[27,17,/暂停/],[34,24,/暂停/]]){
 const x=measure(s,w(u,later),at)
 assert.equal(x.spent,expected)
 assert.match(msg(x),pattern)
 assert.equal(msg(x).includes('若追加确认的成本可能高于直接完成任务的成本，直接完成。执行中发现工作量超出预期，再暂停说明。'),expected>=17)
 s=x.snapshot
}
const a=measure(s,{...w(35,later+1),account:undefined},at)
assert.equal(a.spent,25)
assert.deepEqual(a.notes,['missing-id','reset-shift'])
const b=measure(a.snapshot,{...w(5,later),account:'B'},at)
assert.equal(b.spent,0)
assert.equal(measure(b.snapshot,w(36,later),at).spent,26)
const before=measure(null,w(95),reset*1000-1)
assert.equal(measure(before.snapshot,w(2,reset+604800),reset*1000).spent,0)
let high=53
for(let i=1;i<=400;i++){
 const u=53+i%40
 high=Math.max(high,u)
 const x=await check(midnight+i*45000,{...w(u,reset+i%7),account:i%5?'test':undefined})
 assert.equal(x.spent,high-53)
}
const fail=await sample(file,()=>{throw Error()},()=>now+midnight+401*45000)
assert.match(msg(fail),/读取失败.*等待用户/)
assert.match(msg(await check(midnight+402*45000,short)),/等待用户/)
for(let i=2;i<=10;i++)await check(i*86400000,w(20,reset+i*86400))
const alt=join(dir,'alt.json')
const get=(dt,v)=>sample(alt,()=>v,()=>now+dt,'PostToolUse')
await get(0,w(28))
await get(45000,w(55))
await get(90000,{...w(10),account:'B'})
assert.match(msg(await get(90001,w(55))),/暂停/)
assert.match(msg(await get(90002,{...short,account:'test'})),/暂停/)
assert.doesNotMatch(msg(await get(90003,{...short,account:'B'})),/暂停/)
assert.match(msg(await get(90004,null)),/暂停/)
assert.match(msg(await get(90005,{...w(4),account:undefined})),/暂停.*账号不确定/)
assert.equal(selectWindow({accountId:'A',rateLimits:{primary:w(1)}}).account,
 selectWindow({accountId:'A',rateLimits:{primary:{...w(1,Math.floor(Date.now()/1000)+2000),windowDurationMins:300}}}).account)
const journal=alt+'.audit.jsonl'
fs.appendFileSync(journal,'{"bad":')
const recovered=await get(86400000,w(40))
assert(!recovered.logFailed)
assert(recovered.repaired)
assert.equal(JSON.parse(fs.readFileSync(journal,'utf8').trim().split('\n').at(-1)).raw,40)
const prior=measure(null,w(80),reset*1000-90000)
const full=measure(prior.snapshot,w(100),reset*1000-60000)
const early=measure(full.snapshot,w(1,reset+604799),reset*1000-1000)
assert.match(msg(early),/SOFT/)
assert.equal(measure(early.snapshot,w(6,reset+604799),reset*1000+45000).spent,5)
assert.equal(selectWindow(undefined),undefined)
let trace
for(const [u,shift] of [[20,0],[26,0],[27,0],[28,0],[28,1],[29,0],[30,0]]){
 trace=measure(trace?.snapshot,w(u,reset+shift),now)
}
assert.equal(trace.spent,10)
fs.unlinkSync(journal);fs.unlinkSync(alt)

const audit=file+'.audit.jsonl'
const rows=fs.readFileSync(audit,'utf8').trim().split('\n').map(JSON.parse)
assert.equal(new Set(rows.map(r=>r.day)).size,7)
assert.equal(rows.length,7)
console.log('OK concurrency',peak,'400 samples, rollback, alarms, identity, reset, outage, retention',rows.length)
fs.unlinkSync(audit);fs.unlinkSync(file);fs.rmdirSync(dir)
