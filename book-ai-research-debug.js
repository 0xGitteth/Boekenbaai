'use strict';
// A single explicitly authorised research trace. Never persist it in the
// database, log it, or include it in the ordinary status response.
const TTL=30*60*1000,MAX_BYTES=2*1024*1024;
function createResearchDebug({now=Date.now,secrets=[]}={}){
  let entry=null,timer=null;
  const clear=()=>{entry=null;if(timer)clearTimeout(timer);timer=null;};
  const live=()=>{if(entry&&entry.expiresAt<=now())clear();return entry;};
  const keys=[...new Set(secrets.filter(x=>typeof x==='string'&&x.length>0))];
  function arm(jobId,actorId){
    clear();entry={jobId,actorId,expiresAt:now()+TTL,events:[],bytes:0,truncated:false};
    timer=setTimeout(clear,TTL);timer.unref?.();
  }
  function capture(jobId,actorId,event){
    const e=live();if(!e||e.jobId!==jobId||e.actorId!==actorId)return;
    try{
      // Only selected request/response fields enter this interface. Redact
      // any accidental echo of a configured provider credential as well.
      let json=JSON.stringify(event);
      for(const key of keys){
        const encoded=JSON.stringify(key).slice(1,-1);
        json=json.split(encoded).join('[REDACTED_PROVIDER_KEY]');
      }
      const bytes=Buffer.byteLength(json,'utf8');
      if(e.events.length>=18||e.bytes+bytes>MAX_BYTES){e.truncated=true;return;}
      e.events.push(JSON.parse(json));e.bytes+=bytes;
    }catch{e.truncated=true;}
  }
  function status(actorId){
    const e=live();return e&&e.actorId===actorId?{jobId:e.jobId,expiresAt:e.expiresAt,available:e.events.length>0,truncated:e.truncated}:null;
  }
  function read(jobId,actorId){
    const e=live();if(!e||e.jobId!==jobId||e.actorId!==actorId)return null;
    return structuredClone({version:1,jobId:e.jobId,expiresAt:e.expiresAt,truncated:e.truncated,events:e.events});
  }
  function remove(jobId,actorId){
    const e=live();if(!e||e.jobId!==jobId||e.actorId!==actorId)return false;
    clear();return true;
  }
  return {arm,capture,status,read,remove,clear};
}
module.exports={createResearchDebug};
