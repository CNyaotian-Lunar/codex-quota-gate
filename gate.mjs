import fs from 'node:fs'
import net from 'node:net'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

const DAY=86400000
const beijingDay=t=>Math.floor((t+8*3600000)/DAY)
const fmt=n=>Number(n.toFixed(2))
export function measure(old,w,now=Date.now()){
 const {usedPercent:u,resetsAt:r,windowDurationMins:m,account}=w
 const day=beijingDay(now)
 if(m!==10080||!Number.isFinite(u)||u<0||u>100||!Number.isInteger(r)||r*1000<=now||r*1000-now>7*DAY+1000)throw Error('invalid week')
 const fresh=!old||old.account!==account||old.day!==day||old.reset!==r||u<old.last
 const base=fresh?u:old.base
 const days=beijingDay(r*1000-1)-day+1
 const budget=(100-base)/days
 return {snapshot:{account,day,reset:r,base,last:u},spent:u-base,budget,days,remaining:100-u,minutes:Math.ceil((r*1000-now)/60000)}
}

// Windows named pipe used only as an OS lock. Process exit releases ownership.
export async function sample(file,read,clock=Date.now){
 const name='\\\\.\\pipe\\quota-'+createHash('sha256').update(resolve(file).toLowerCase()).digest('hex')
 const lock=net.createServer(socket=>socket.destroy())
 const end=Date.now()+9000
 for(;;){
  try{
   await new Promise((ok,fail)=>{
    const onError=e=>{lock.off('listening',ready);fail(e)}
    const ready=()=>{lock.off('error',onError);ok()}
    lock.once('error',onError).listen(name,ready)
   })
   break
  }catch(e){
   if(!['EADDRINUSE','EACCES'].includes(e.code)||Date.now()>end)throw e
   await delay(35)
  }
 }
 try{
  let old
  try{old=JSON.parse(fs.readFileSync(file,'utf8'))}
  catch(e){if(e.code!=='ENOENT')throw e}
  if(old&&!(old.cache?.shortReset&&old.base==null)&&(!Number.isFinite(old.base)||!Number.isFinite(old.last)||old.base<0||old.last>100||old.last<old.base))throw Error('invalid baseline')
  const now=clock(), cache=old?.cache
  if(cache&&now>=cache.at&&now-cache.at<45000&&beijingDay(cache.at)===beijingDay(now)){
   if(cache.shortReset*1000>now)return {shortOnly:true}
   if(!cache.shortReset&&old.reset*1000>now)
    return measure(old,{usedPercent:old.last,resetsAt:old.reset,account:old.account,windowDurationMins:10080},now)
  }
  const reading=await read(), at=clock()
  const result=reading.shortReset
   ? {shortOnly:true,snapshot:{...old}}
   : measure(old?.base==null?null:old,reading,at)
  result.snapshot.cache={at,shortReset:reading.shortReset}
  const data=JSON.stringify(result.snapshot)
  if(data!==JSON.stringify(old)){
   fs.writeFileSync(file+'.tmp',data,{flush:true})
   fs.renameSync(file+'.tmp',file)
  }
  return result
 }finally{lock.close()}
}
export function inject(additionalContext,hookEventName){
 return {hookSpecificOutput:{hookEventName,additionalContext}}
}
export function decide({spent,budget,remaining,minutes,shortOnly},event){
 if(shortOnly)return inject('[额度] 仅收到短周期读数，周预算暂停计量，正常继续，无需确认。',event)
 const time=Math.floor(minutes/1440)+'天'+Math.floor(minutes%1440/60)+'小时'+minutes%60+'分'
 const msg='周剩余 '+fmt(remaining)+'% · 今日已用 '+fmt(spent)+'% / 日预算 '+fmt(budget)+'% · 距重置 '+time
 const over=spent-budget
 if(over>=5-1e-10)return inject('[额度闸 · 暂停] '+msg+'。已超预算至少 5 个百分点。暂停后用户若已明确同意继续当前任务，照常执行，不重复询问。否则停止后续操作，不再调用工具，简短告知额度并询问是否继续，结束回复等待用户。',event)
 if(over>=-1e-10)return inject('[额度闸 · SOFT] '+msg+'。已达日预算，本任务简短提醒一次，继续工作，无需确认。',event)
 return inject('[额度] '+msg,event)
}
