import {readQuota} from './quota.mjs'
import {decide,inject,sample} from './gate.mjs'
import {readFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
process.chdir(import.meta.dirname)
const event=JSON.parse(readFileSync(0,'utf8')).hook_event_name
if(['UserPromptSubmit','PostToolUse'].includes(event)){
 try{
  mkdirSync('state',{recursive:true})
  console.log(JSON.stringify(decide(await sample(join('state','baseline.json'),readQuota,Date.now,event),event)))
 }catch{
  console.log(JSON.stringify(inject('[额度闸] 未取得有效周额度或计量状态，本轮放行，请告知用户。',event)))
 }
}
