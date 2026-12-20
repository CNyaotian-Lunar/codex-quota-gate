import {createHash} from 'node:crypto'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
export function readQuota(){
 return new Promise((resolve,reject)=>{
  const child=spawn(process.platform==='win32'?'codex.exe':'codex',['app-server'],{windowsHide:true,stdio:['pipe','pipe','ignore']})
  const timer=setTimeout(()=>finish(),8000)
  function finish(value){
   clearTimeout(timer)
   child.kill()
   if(value) resolve(value)
   else reject(Error('quota unavailable'))
  }
  child.on('error',()=>finish())
  child.on('exit',()=>finish())
  child.stdin.on('error',()=>finish())
  const send=obj=>child.stdin.write(JSON.stringify(obj)+'\n')
  createInterface({input:child.stdout}).on('line',line=>{
   let m
   try{m=JSON.parse(line)}catch{return}
   if(m.id===1 && m.result){
    send({method:'initialized'})
    send({method:'account/rateLimits/read',id:2,params:null})
   }
   if(m.id===2){
    finish(selectWindow(m.result))
   }
  })
  send({method:'initialize',id:1,params:{clientInfo:{name:'quota_gate',version:'1'}}})
 })
}


export function selectWindow(result){
 const r=result?.rateLimitsByLimitId?.codex??result?.rateLimits
 const windows=[r?.primary,r?.secondary]
 const week=windows.find(w=>w?.windowDurationMins===10080)
 const account=createHash('sha256').update(String(r?.accountId??result?.accountId??'default')).digest('hex')
 if(week)return {...week,account}
 const short=windows.find(w=>w?.windowDurationMins>0&&w.windowDurationMins<10080&&Number.isInteger(w.resetsAt)&&w.resetsAt>Date.now()/1000&&Number.isFinite(w.usedPercent))
 if(short)return {account,shortReset:short.resetsAt}
}
