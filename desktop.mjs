import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import http from 'node:http'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
fs.mkdirSync('state',{recursive:true})
const dir=fs.mkdtempSync(path.join(process.cwd(),'state','quota-')).replaceAll('\\','/'),cwd=dir+'/work'
fs.mkdirSync(cwd+'/.git',{recursive:true})
const write=(f,v)=>fs.writeFileSync(dir+'/'+f,v)
for(const f of ['hook.mjs','gate.mjs'])fs.copyFileSync(f,dir+'/'+f)
write('quota.mjs', "import fs from 'node:fs'; export function readQuota(){return {usedPercent:+fs.readFileSync('sample','utf8'),windowDurationMins:10080,resetsAt:Math.floor((Date.now()+28800000)/86400000)*86400+6*86400+7200}}")
const command=process.execPath.replaceAll("\\","/")+" --no-warnings "+dir+"/hook.mjs"
write('hooks.json',JSON.stringify({hooks:{PostToolUse:[{hooks:[{type:"command",command,timeout:12}]}],UserPromptSubmit:[{hooks:[{type:'command',command,timeout:12}]}]}}))
let n=0, requests=[],toolNext=false
const server=http.createServer(async(req,res)=>{
 let body=''
 for await(const chunk of req)body+=chunk
 requests.push(body)
 n++
res.writeHead(200,{'Content-Type':'text/event-stream'})
const event=(type,x)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...x})+'\n\n')
const id='resp_'+n
event('response.created',{response:{id,status:'in_progress'}})
const answer={phase:'final_answer',text:'ok'}
const item=toolNext?(toolNext=false,{type:'function_call',name:'probe',arguments:'{}',call_id:'call_'+n,id:'fc_'+n}):{type:'message',role:'assistant',id:'msg_'+n,phase:answer.phase,content:[{type:'output_text',text:answer.text}]}
event('response.output_item.done',{item,output_index:0})
event('response.completed',{response:{id,status:'completed',output:[item],usage:{input_tokens:25,output_tokens:3,total_tokens:28}}});res.end()
})
server.listen(0,'127.0.0.1');await once(server,'listening')
const conf=`model_provider="lab"
model="gpt-5.4"
check_for_update_on_startup=false
[model_providers.lab]
name="lab"
base_url="http://127.0.0.1:${server.address().port}/v1"
wire_api="responses"
stream_max_retries=0
request_max_retries=0
[projects.'${cwd}']
trust_level="trusted"
[analytics]
enabled=false
[features]
plugins=false
`
write('config.toml',conf)
console.log(dir)
const env={CODEX_HOME:dir,LAB_ONLY:dir}
for(const k of ['PATH','SYSTEMROOT','WINDIR','TEMP','TMP','COMSPEC','PATHEXT','USERPROFILE','LOCALAPPDATA','APPDATA','PROGRAMFILES','SYSTEMDRIVE'])env[k]=process.env[k]
const pending=new Map();let seq=0,p
function boot(){
p=spawn(process.argv[2],['app-server'],{env,cwd,windowsHide:true})
p.stderr.on('data',d=>console.log('err',String(d).slice(-160)))
createInterface({input:p.stdout}).on('line',l=>{
let x=JSON.parse(l);if(l.includes('hook/completed'))console.log(l.slice(-500))
if(x.method==='item/tool/call'){
 expire();write('sample','23')
 p.stdin.write(JSON.stringify({id:x.id,result:{success:true,contentItems:[{type:'inputText',text:'TOOL_DONE'}]}})+'\n')
 return
}
if(x.method&&x.id!=null)throw Error(x.method)
if(x.id!=null){pending.get(x.id)?.(x.result??x.error);return}
if(['error','configWarning'].includes(x.method))console.log(x.method,JSON.stringify(x.params).slice(-220))
if(x.method==='turn/completed')done?.()
})
return call('initialize',{clientInfo:{name:'lab',version:'1'},capabilities:{experimentalApi:true}})
}
function call(method,params){return new Promise(r=>{pending.set(++seq,r);p.stdin.write(JSON.stringify({id:seq,method,params})+'\n')})}
let done
process.on('exit',()=>p?.kill())
setTimeout(()=>process.exit(1),45000).unref()
await boot()
const list=async()=> (await call('hooks/list',{cwds:[cwd]})).data[0]
const entry=await list();


p.stdin.end();await once(p,'exit')
if(entry.hooks.length!==2||entry.hooks.some(h=>h.command!==command))throw Error('unexpected hook')
write('config.toml',conf+entry.hooks.map(h=>"\n[hooks.state.'"+h.key+"']\ntrusted_hash='"+h.currentHash+"'\n").join(''))
await boot()
const checked=await list()
console.log(checked.hooks.map(h=>h.trustStatus),checked.errors)
if(checked.hooks.some(h=>h.trustStatus!=='trusted'))process.exit(3)
const create=()=> call('thread/start',{dynamicTools:[{type:'function',name:'probe',description:'synthetic',inputSchema:{type:'object',properties:{}}}],ephemeral:true,cwd,modelProvider:'lab',sandbox:'read-only',approvalPolicy:'on-request',baseInstructions:'Synthetic lab',developerInstructions:'Synthetic only'})
const start=await create()
if(!start.thread){console.log(start);process.exit(4)}
let threadId=start.thread.id
async function step(method,params={}){
 const wait=new Promise(r=>done=r)
 const r=await call(method,{threadId,...params})
 if(r.message)throw Error(r.message)
 await wait
}
const turn=text=>step('turn/start',{input:[{type:'text',text}]})
write('sample','3')
await turn('start')
assert(requests[0].includes('[额度]'))
function expire(){
 const file=dir+'/state/baseline.json'
 const data=JSON.parse(fs.readFileSync(file))
 data.cache.at-=45000
 fs.writeFileSync(file,JSON.stringify(data))
}
expire()
write('sample','18')
toolNext=true
await turn('soft')
assert.equal(n,3)
assert(requests[1].includes('SOFT')&&!requests[1].includes('等待用户'))
assert(requests[2].includes('TOOL_DONE')&&requests[2].includes('等待用户'))
await turn('同意接着做')
assert.equal(n,4)
assert(requests[3].includes('同意接着做')&&requests[3].split('等待用户').length>=3)
console.log('OK normal, soft, mid-turn pause, follow-up')
p.stdin.end()
server.close()
