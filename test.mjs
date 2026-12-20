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
assert.equal(read(28,now,reset-43200).days,4)
assert.equal(read(38,now+86400000).budget,15.5)
assert.equal(read(38,now+86400000).spent,0)
assert.equal(read(0).spent,0)
assert.equal(measure(read(49).snapshot,w(35),now).spent,0)
assert.equal(read(34,now,reset+86400).spent,0)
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
const short=selectWindow({rateLimits:{primary:{...w(80,Math.max(reset,Math.floor(Date.now()/1000)+2000)),windowDurationMins:300}}})
assert(short.shortReset)
assert.equal(selectWindow({rateLimitsByLimitId:{codex:{secondary:w(20)}}}).usedPercent,20)
const check=(dt,value)=>sample(file,()=>{calls++;return value},()=>now+dt)
assert.equal((await check(44999,w(50))).spent,0)
assert.equal((await check(45000,w(50))).spent,22)
assert.equal(calls,2)
assert.equal((await check(90000,short)).shortOnly,true)
assert.match(decide(await check(90001,w(51)),'PostToolUse').hookSpecificOutput.additionalContext,/正常继续/)
assert.equal((await check(135000,w(51))).spent,23)
assert.equal(calls,4)
const midnight=15*3600000
await check(midnight-1,w(52))
assert.equal((await check(midnight,w(53))).spent,0)
assert.equal(calls,6)
for(let i=0;i<120;i++)await sample(file,()=>w(i%80),()=>now+i*45000)
assert.deepEqual(fs.readdirSync(dir),['baseline.json'])
console.log('OK, peak',peak,'files',fs.readdirSync(dir),'bytes',fs.statSync(file).size)
fs.unlinkSync(file);fs.rmdirSync(dir)
