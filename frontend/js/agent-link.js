// Open Jig Studio — the link to an AI agent on this computer: mcp/server.py serves the page and opens it with #agent=<token>. On
// any other site, or without the token, nothing here runs.
import { runAgentTool } from './agent-tools.js';
import { t } from './i18n.js';
import { $ } from './state.js';

const AGENT_TOKEN='open-jig-studio-agent',AGENT_OFF='open-jig-studio-agent-off'; // sessionStorage: this tab only, over a reload
const AGENT_TRIES=4; // failed connections in a row before the link counts as lost
const agentLink={token:null,events:null,queue:Promise.resolve(),fails:0};
function agentStore(key,value){try{if(value===null)sessionStorage.removeItem(key);else sessionStorage.setItem(key,value);}catch(e){/* storage blocked: until the next reload */}}
function agentStored(key){try{return sessionStorage.getItem(key);}catch(e){return null;}}
const agentPost=(path,value)=>fetch('/agent/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Agent-Token':agentLink.token},body:JSON.stringify(value)});

function showAgent(on){
  const text=$('#agentText'),btn=$('#agentBtn');
  $('#agentBar').hidden=false;$('#agentBar').classList.toggle('on',on);
  // through data-i18n, so that they follow the language of the page
  [[text,on?'agent.on':'agent.off'],[btn,on?'agent.stop':'agent.again']].forEach(([el,key])=>{el.dataset.i18n=key;el.textContent=t(key);});
}
function closeAgent(){
  if(agentLink.events)agentLink.events.close();
  agentLink.events=null;showAgent(false);
}
async function answerAgent(events,{id,name,args}){
  if(agentLink.events!==events)return; // disconnected while it was waiting
  const answer=await runAgentTool(name,args);
  try{
    const r=await agentPost('result',{id,...answer});
    if(r.status===413)await agentPost('result',{id,error:{code:'too_large',message:'The result is too large.'}});
  }catch(err){console.warn('Open Jig Studio: the answer did not reach the agent',err);}
}
function openAgent(){
  agentStore(AGENT_OFF,null);agentLink.fails=0;
  const events=agentLink.events=new EventSource('/agent/events?token='+encodeURIComponent(agentLink.token));
  events.addEventListener('ready',()=>{agentLink.fails=0;showAgent(true);});
  events.addEventListener('call',e=>{const call=JSON.parse(e.data);agentLink.queue=agentLink.queue.then(()=>answerAgent(events,call));});
  events.addEventListener('end',()=>{if(agentLink.events===events){agentStore(AGENT_OFF,'1');closeAgent();}}); // another tab took over
  events.onerror=()=>{if(agentLink.events===events&&(events.readyState===EventSource.CLOSED||++agentLink.fails>=AGENT_TRIES))closeAgent();};
}

/* ---------- init: called once by app.js, after the page is ready ---------- */
export function initAgentLink(){
  if(!['127.0.0.1','localhost'].includes(location.hostname))return;
  const given=/^#agent=([\w-]{20,})$/.exec(location.hash);
  if(given){
    history.replaceState(history.state,'',location.pathname+location.search); // out of the address, where it could be copied along
    agentStore(AGENT_TOKEN,given[1]);agentStore(AGENT_OFF,null);
  }
  agentLink.token=given?given[1]:agentStored(AGENT_TOKEN);
  if(!agentLink.token)return;
  $('#agentBtn').onclick=()=>{
    if(!agentLink.events){openAgent();return;}
    agentStore(AGENT_OFF,'1');agentPost('stop',{}).catch(()=>{});closeAgent();
  };
  if(agentStored(AGENT_OFF))showAgent(false);else openAgent();
}
