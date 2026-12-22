import fs from 'node:fs'
import net from 'node:net'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

const DAY=86400000
const beijingDay=t=>Math.floor((t+8*3600000)/DAY)
const fmt=n=>Number(n.toFixed(2))
const unknown=createHash('sha256').update('default').digest('hex')
function summary(s,now){
 const days=beijingDay(s.reset*1000-1)-s.day+1
 return {snapshot:s,spent:s.last-s.base,budget:(100-s.base)/days,days,
  remaining:100-(s.raw??s.last),minutes:Math.ceil((s.reset*1000-now)/60000)}
}
export function measure(old,w,now=Date.now()){
 const {usedPercent:u,resetsAt:r,windowDurationMins:m}=w
 const day=beijingDay(now)
 if(m!==10080||!Number.isFinite(u)||u<0||u>100||!Number.isInteger(r)||r*1000<=now||r*1000-now>7*DAY+1000)throw Error('invalid week')
 const missing=!w.account||w.account===unknown
 const account=missing?old?.account??unknown:w.account
 const notes=missing?['missing-id']:[]
 const accounts=new Map((old?.others??[]).filter(s=>s.day===day).map(s=>[s.account,s]))
 if(old?.base!=null){
  const {others,cache,auditDay,...current}=old
  if(current.day===day)accounts.set(current.account,current)
 }
 let prev=accounts.get(account)
 if(!prev&&old?.account===unknown&&old.day===day&&old.base!=null){
  prev=accounts.get(unknown)
  accounts.delete(unknown)
  notes.push('identity-resolved')
 }
 accounts.delete(account)
 if(old?.account&&old.account!==account)notes.push('switch')
 const fresh=!prev||prev.reset*1000<=now
 if(fresh)notes.push(prev?'week':old&&old.day!==day?'day':'initial')
 else{
  if(r!==prev.reset)notes.push('reset-shift')
  if(u<prev.last)notes.push('regression')
 }
 // A near-boundary sample may already belong to next week. Confirm after expiry.
 const prior=prev?.candidate
 const matches=prior&&Math.abs(prior.reset-r)<=60
 const confirmed=fresh&&matches&&u>=prior.base
 let candidate
 if(!fresh&&prev.reset*1000-now<=60000&&r-prev.reset>=604680&&u<prev.last){
  candidate=matches?prior:{reset:r,base:u,at:now}
  notes.push('pending-week')
 }
 if(confirmed)notes.push('confirmed-week')
 const s={account,day,candidate,reset:fresh?r:prev.reset,base:fresh?(confirmed?prior.base:u):prev.base,
  last:fresh?u:Math.max(prev.last,u),raw:u,reportedReset:r,since:fresh?(confirmed?prior.at:now):prev.since??null,auditDay:old?.auditDay,others:[...accounts.values()]}
 return {...summary(s,now),notes}
}
function level(x){
 if(x.spent==null)return 'unknown'
 const over=x.spent-x.budget
 return over>=5-1e-10?'pause':over>=-1e-10?'soft':'normal'
}
function audit(file,x,at,event){
 const s=x.source??x.snapshot,day=beijingDay(at)
 const row={at,event,day,account:s.account?.slice(0,12),base:s.base,since:s.since,
  raw:s.raw,peak:s.last,reset:s.reset,reportedReset:s.reportedReset,spent:x.spent,budget:x.budget,level:level(x),notes:x.notes,stale:x.stale}
 const path=file+'.audit.jsonl'
 let partial=false
 if(fs.existsSync(path)&&fs.statSync(path).size){
  const fd=fs.openSync(path,'r')
  try{
   const tail=Buffer.alloc(1)
   fs.readSync(fd,tail,0,1,fs.fstatSync(fd).size-1)
   partial=tail[0]!==10
  }finally{fs.closeSync(fd)}
 }
 if((partial||x.snapshot.auditDay!==day)&&fs.existsSync(path)){
  const lines=fs.readFileSync(path,'utf8').split('\n').filter(line=>{
   if(!line)return false
   try{
    const stamp=JSON.parse(line).day
    if(Number.isInteger(stamp))return stamp>=day-6&&stamp<=day
   }catch{}
   row.repaired=x.repaired=true
   return false
  })
  fs.writeFileSync(path+'.tmp',lines.length?lines.join('\n')+'\n':'')
  fs.renameSync(path+'.tmp',path)
 }
 fs.appendFileSync(path,JSON.stringify(row)+'\n')
 x.snapshot.auditDay=day
}
function fallback(old,now,stale,id){
 const known=id&&id!==unknown
 const choices=[old,...(old?.others??[])].filter(s=>s?.base!=null&&s.day===beijingDay(now)
  &&s.reset*1000>now&&(!known||s.account===id))
 const rank=s=>s.spent-s.budget
 const best=choices.map(s=>summary(s,now)).sort((a,b)=>rank(b)-rank(a))[0]
 return {...best,source:best?.snapshot,snapshot:{...old},stale,shortOnly:stale==='short',
  uncertain:!known&&choices.length>1}
}
// Windows named pipe used only as an OS lock. Process exit releases ownership.
export async function sample(file,read,clock=Date.now,event){
 const name='\\\\.\\pipe\\quota-'+createHash('sha256').update(resolve(file).toLowerCase()).digest('hex')
 const lock=net.createServer(socket=>socket.destroy())
 const end=Date.now()+2400
 for(;;){
  try{
   await new Promise((ok,fail)=>{
    const onError=e=>{lock.off('listening',ready);fail(e)}
    const ready=()=>{lock.off('error',onError);ok()}
    lock.once('error',onError).listen(name,ready)
   })
   break
  }catch(e){
   if(!['EADDRINUSE','EACCES'].includes(e.code))throw e
   if(Date.now()>end)return fallback(JSON.parse(fs.readFileSync(file,'utf8')),clock(),'busy')
   await delay(35)
  }
 }
 try{
  let old
  try{old=JSON.parse(fs.readFileSync(file,'utf8'))}
  catch(e){if(e.code!=='ENOENT')throw e}
  if(old&&!(old.cache?.shortReset&&old.base==null)&&(!Number.isFinite(old.base)||!Number.isFinite(old.last)||old.base<0||old.last>100||old.last<old.base))throw Error('invalid baseline')

  const now=clock(),cache=old?.cache
  if(!old?.others?.length&&old?.auditDay!=null&&cache&&now>=cache.at&&now-cache.at<45000&&beijingDay(cache.at)===beijingDay(now)){
   if(cache.shortReset*1000>now&&(!old.reset||old.reset*1000>now))return fallback(old,now,'short',cache.account)
   if(!cache.shortReset&&old.reset*1000>now)return summary(old,now)
  }
  let x,at
  try{
   const reading=await read()
   at=clock()
   if(old?.others?.length&&(!reading?.account||reading.account===unknown)){
    x=fallback(old,at,reading?.shortReset?'short':'unidentified')
    x.notes=['missing-id']
   }else x=reading?.shortReset?fallback(old,at,'short',reading.account):measure(old,reading,at)
   x.snapshot.cache={at,shortReset:reading.shortReset,account:reading.account}
   if(reading.shortReset&&reading.account&&reading.account!==unknown&&reading.account!==old?.account)x.snapshot.cache.at=0
  }catch{
   at=clock()
   x=fallback(old,at,'failed')
  }
  try{audit(file,x,at,event)}catch{x.logFailed=true}
  if(x.snapshot.base!=null||x.shortOnly){
   try{
    fs.writeFileSync(file+'.tmp',JSON.stringify(x.snapshot),{flush:true})
    fs.renameSync(file+'.tmp',file)
   }catch{x.writeFailed=true}
  }
  return x
 }finally{lock.close()}
}
export function inject(additionalContext,hookEventName){
 return {hookSpecificOutput:{hookEventName,additionalContext}}
}

export function decide(x,event){
 const {spent,budget,remaining,minutes}=x
 const status=(x.repaired?'已跳过损坏日志行。':'')+(x.uncertain?'账号不确定，沿用最高风险读数。':'')+(x.logFailed?'日志写入失败。':'')+(x.writeFailed?'快照保存失败。':'')
 if(spent==null)return inject('[额度闸] '+status+(x.shortOnly?'仅收到短周期读数':'周额度读取失败')+'，无当日有效周读数，本轮放行，请告知用户。',event)
 const hint=status+(x.stale?(x.shortOnly?'仅收到短周期读数':x.stale==='unidentified'?'未识别账号':'周额度读取失败')+'，沿用上次读数，请告知用户。':'')
 const time=Math.floor(minutes/1440)+'天'+Math.floor(minutes%1440/60)+'小时'+minutes%60+'分'
 const msg=hint+'周剩余 '+fmt(remaining)+'% · 今日已用 '+fmt(spent)+'% / 日预算 '+fmt(budget)+'% · 距重置 '+time
 if(level(x)==='pause')return inject('[额度闸 · 暂停] '+msg+'。已超预算至少 5 个百分点。暂停后用户若已明确同意继续当前任务，照常执行，不重复询问。对于明显可以低成本完成的请求，自行判断是否值得暂停询问。若追加确认的成本可能高于直接完成任务的成本，直接完成。执行中发现工作量超出预期，再暂停说明。其他情况停止后续操作，不再调用工具，简短告知额度并询问是否继续，结束回复等待用户。',event)
 if(level(x)==='soft')return inject('[额度闸 · SOFT] '+msg+'。已达日预算，本任务简短提醒一次，继续工作，无需确认。',event)
 return inject('[额度] '+msg,event)
}
