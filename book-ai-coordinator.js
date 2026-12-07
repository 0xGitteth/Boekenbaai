'use strict';
const {randomUUID}=require('node:crypto');
const {usableDimensions}=require('./lib/cover-dimensions');

// A reservation is charged before the request, never refunded on timeout,
// error or restart. Limits apply to the entire provider account, including
// all configured models. This is intentionally conservative. The caller must
// also verify the account's free-only configuration before activation.
const PROVIDERS=Object.freeze({
  groq:{url:'https://api.groq.com/openai/v1/chat/completions',output:'max_completion_tokens'},
  cloudflare:{output:'max_tokens'},
  openrouter:{url:'https://openrouter.ai/api/v1/chat/completions',output:'max_tokens'},
  gemini:{url:'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',output:'max_tokens'},
  zai:{url:'https://api.z.ai/api/paas/v4/chat/completions',output:'max_tokens'}
});
// Cloudflare Workers AI text rates, neurons per million tokens, checked
// 2026-12-06 against https://developers.cloudflare.com/workers-ai/platform/pricing/.
// Only explicitly verified free-tier text models may be configured. Reserve
// at the higher of input/output rates; no credit for caching or unused tokens.
const CF_NEURON_RATES=Object.freeze({
  '@cf/google/gemma-4-26b-a4b-it':[9091,27273],
  '@cf/zai-org/glm-4.7-flash':[5500,36400],
  '@cf/qwen/qwen3-30b-a3b-fp8':[4625,30475],
  '@cf/qwen/qwen3.8-27b':[40909,290909],
  '@cf/openai/gpt-oss-120b':[31818,68182],
  '@cf/openai/gpt-oss-20b':[18182,27273]
});
const accountingUnit=c=>c.id==='cloudflare'?'neurons':'tokens';
function neuronReservation(model,tokens){
  const rates=Object.hasOwn(CF_NEURON_RATES,model)?CF_NEURON_RATES[model]:null;
  if(!rates||!Number.isSafeInteger(tokens)||tokens<1||tokens>200000)return null;
  return Math.max(1,Math.ceil(tokens*Math.max(...rates)/1000000));
}
const int=n=>Number.isSafeInteger(n)&&n>0;
const cap=(n,max)=>int(n)&&n<=max;
const keyValid=k=>typeof k==='string'&&/^[a-z0-9][a-z0-9_.-]{0,100}$/i.test(k);
const periods=ms=>{const iso=new Date(ms).toISOString();return {day:iso.slice(0,10),month:iso.slice(0,7)};};
function endpoint(config){
  if(!Object.hasOwn(PROVIDERS,config?.id))return null;
  if(config.id==='cloudflare'){
    if(typeof config.accountId!=='string'||!/^[a-f0-9]{32}$/i.test(config.accountId))return null;
    return 'https://api.cloudflare.com/client/v4/accounts/'+config.accountId+'/ai/v1/chat/completions';
  }
  return PROVIDERS[config.id].url;
}
function validConfig(c){
  // Verified means the operator has checked the actual account, not a model's
  // advertised price. Configuration is server-only and disabled by default.
  return Boolean(endpoint(c)&&c.enabled===true&&c.freeOnlyVerified===true
    &&typeof c.apiKey==='string'&&c.apiKey.trim()&&c.apiKey.length<=4096
    &&keyValid(c.quotaAccount)&&Array.isArray(c.models)&&c.models.length>0&&c.models.length<=20
    &&c.models.every(m=>typeof m==='string'&&/^[a-z0-9@][a-z0-9@._:/-]{0,150}$/i.test(m))
    &&new Set(c.models).size===c.models.length
    &&(c.visionModels===undefined||(Array.isArray(c.visionModels)&&c.visionModels.every(m=>c.models.includes(m))
      &&new Set(c.visionModels).size===c.visionModels.length&&cap(c.visionInputTokenCeiling,150000)))
    &&(c.pairVisionModels===undefined||(Array.isArray(c.pairVisionModels)&&c.pairVisionModels.every(m=>c.visionModels?.includes(m))
      &&new Set(c.pairVisionModels).size===c.pairVisionModels.length))
    &&(c.id!=='cloudflare'||(c.models.every(m=>Object.hasOwn(CF_NEURON_RATES,m))
      &&c.workersFreeVerified===true&&!(c.visionModels?.length)&&!(c.pairVisionModels?.length)
      &&c.limits?.tokensPerDay<=10000&&c.limits?.tokensPerMinute<=10000&&c.limits?.tokensPerMonth<=310000))
    &&(c.id!=='openrouter'||c.models.every(m=>m.endsWith(':free')&&m!=='openrouter/free'))
    &&['requestsPerMinute','requestsPerDay','requestsPerMonth','tokensPerMinute','tokensPerDay','tokensPerMonth']
      .every(k=>cap(c.limits?.[k],1000000000)));
}
function reserve(db,c,{tokens,model,now=Date.now()}){
  if(!validConfig(c))return {ok:false,status:'not_configured'};
  const unit=accountingUnit(c);
  const units=unit==='neurons'?(c.models.includes(model)?neuronReservation(model,tokens):null):tokens;
  if(!units)return {ok:false,status:'not_configured'};
  return reserveBudget(db,c,{tokens:units,now,unit});
}
// Shared durable accounting: search credits and token counts use different
// provider namespaces and are explicitly tagged with their unit.
function reserveBudget(db,c,{tokens,now=Date.now(),unit}){
  if(!keyValid(c?.id)||!keyValid(c?.quotaAccount)||!['tokens','microdollars','credits','neurons'].includes(unit)
    ||!['requestsPerMinute','requestsPerDay','requestsPerMonth','tokensPerMinute','tokensPerDay','tokensPerMonth'].every(k=>cap(c.limits?.[k],1000000000))
    ||!cap(tokens,200000)||!Number.isSafeInteger(now)||now<0||now>253402300799999)
    return {ok:false,status:'not_configured'};
  const {day,month}=periods(now), limits=c.limits;
  const root=db.aiResearchQuota;
  if(root!==undefined&&(!root||typeof root!=='object'||Array.isArray(root)))
    return {ok:false,status:'invalid_ledger'};
  // One stable key per provider: changing models or credentials must not
  // silently reset usage. Account changes require a separate migration.
  const hasPrev=Boolean(root&&Object.hasOwn(root,c.id));
  const prev=hasPrev?root[c.id]:null;
  if(hasPrev){
    if(!prev||typeof prev!=='object'||Array.isArray(prev)||!Number.isSafeInteger(prev.lastAt)
      ||prev.lastAt<0||now<prev.lastAt||prev.account!==c.quotaAccount||(prev.unit||'tokens')!==unit
      ||typeof prev.blocked!=='boolean'||!Array.isArray(prev.minute)||prev.minute.length>10000
      ||!prev.day||!prev.month||!['day','month'].every(k=>Number.isSafeInteger(prev[k].requests)
        &&prev[k].requests>=0&&Number.isSafeInteger(prev[k].tokens)&&prev[k].tokens>=0)
      ||prev.minute.some(x=>!x||!Number.isSafeInteger(x.at)||x.at<0||x.at>prev.lastAt||!cap(x.tokens,200000)))
      return {ok:false,status:'invalid_ledger'};
    const expected=periods(prev.lastAt);
    if(prev.day.key!==expected.day||prev.month.key!==expected.month
      ||prev.day.requests>prev.month.requests||prev.day.tokens>prev.month.tokens)
      return {ok:false,status:'invalid_ledger'};
  }
  if(prev?.blocked===true)return {ok:false,status:'blocked'};
  const minute=(prev?.minute||[]).filter(x=>x.at>now-60000);
  const daily=prev?.day?.key===day?{...prev.day}:{key:day,requests:0,tokens:0};
  const monthly=prev?.month?.key===month?{...prev.month}:{key:month,requests:0,tokens:0};
  if(minute.length>=10000||minute.length+1>limits.requestsPerMinute||minute.reduce((n,x)=>n+x.tokens,0)+tokens>limits.tokensPerMinute
    ||daily.requests+1>limits.requestsPerDay||daily.tokens+tokens>limits.tokensPerDay
    ||monthly.requests+1>limits.requestsPerMonth||monthly.tokens+tokens>limits.tokensPerMonth)
    return {ok:false,status:'quota'};
  const id=randomUUID();
  minute.push({at:now,tokens});
  for(const window of [daily,monthly]){window.requests++;window.tokens+=tokens;}
  (db.aiResearchQuota||={})[c.id]={account:c.quotaAccount,unit,lastAt:now,minute,day:daily,month:monthly,blocked:false};
  return {ok:true,id,tokens};
}
function block(db,c){
  const entry=db.aiResearchQuota?.[c.id];
  if(entry&&entry.account===c.quotaAccount)entry.blocked=true;
}
function publicLimits(c){
  const keys=['requestsPerMinute','requestsPerDay','requestsPerMonth','tokensPerMinute','tokensPerDay','tokensPerMonth'];
  return Object.fromEntries(keys.filter(k=>cap(c?.limits?.[k],1000000000)).map(k=>[k,c.limits[k]]));
}
function publicStatus(db,c){
  const x=db.aiResearchQuota?.[c.id];
  return {provider:c.id,unit:x?.unit||accountingUnit(c),limits:publicLimits(c),enabled:validConfig(c),blocked:x?.blocked===true,day:x?.day||null,month:x?.month||null};
}
async function boundedJson(response,max=1000000){
  if(!response.body||typeof response.body.getReader!=='function')throw Error('invalid_response');
  const reader=response.body.getReader(), chunks=[];
  let length=0;
  try{
    while(true){
      const {done,value}=await reader.read();if(done)break;
      length+=value.byteLength;if(length>max)throw Error('response_too_large');
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }finally{try{await reader.cancel();}catch{}}
}
function createCoordinator({providers=[],commit,fetchImpl=globalThis.fetch,now=Date.now,timeoutMs=20000,reserveGate=(_db,run)=>run(),onDebug=null}={}){
  if(typeof commit!=='function')throw Error('durable_commit_required');
  if(!Array.isArray(providers)||new Set(providers.map(p=>p?.id)).size!==providers.length)throw Error('duplicate_provider');
  // commit must atomically lock/read/write the database and return only
  // after persistence; use the existing database-write coordinator.
  async function ask({system,input,schema=null,structuredSystem=null,maxOutputTokens=1000,validate,purpose='analysis',image=null,images=null,debugContext=null,reasoningEffort='low'}={}){
    if(typeof system!=='string'||typeof input!=='string'||!cap(maxOutputTokens,4096)
      ||typeof validate!=='function'||!['low','medium','high'].includes(reasoningEffort))return {ok:false,status:'invalid_task'};
    // Conservative byte-based input reservation plus protocol overhead.
    // Unknown tokenization/usage is never refunded; a larger reported use
    // disables the account. Provider-side limits remain essential.
    const tokens=Buffer.byteLength(system,'utf8')+Buffer.byteLength(input,'utf8')+1024+maxOutputTokens;
    if(tokens>50000)return {ok:false,status:'input_too_large'};
    let imageData=null;
    if(image!==null||images!==null){
      const list=images===null?[image]:images;
      if(!Array.isArray(list)||!(purpose==='cover_vision'&&list.length===1&&images===null||
        purpose==='cover_compare'&&image===null&&list.length===2))return {ok:false,status:'invalid_image'};
      imageData=[];
      for(const bytes of list){
        if(!Buffer.isBuffer(bytes)||bytes.length>2*1024*1024)return {ok:false,status:'invalid_image'};
        const d=usableDimensions(bytes);
        if(!d||!['jpg','png','webp'].includes(d.format))return {ok:false,status:'invalid_image'};
        imageData.push({type:'image_url',image_url:{url:'data:image/'+(d.format==='jpg'?'jpeg':d.format)+';base64,'+bytes.toString('base64')}});
      }
    }
    const attempts=[],metrics=[];
    // Capture only an opted-in text analysis, not planning or vision.
    const capture=typeof onDebug==='function'&&['analysis','review','review_plan'].includes(purpose)&&!imageData
      ?event=>{try{onDebug(event);}catch{}}:null;
    for(const c of providers){
      if(!validConfig(c))continue;
      const models=[...c.models];
      // The first successful content benchmark used 120B. Prefer it over
      // 20B for analysis only, without enabling new models or changing
      // pinned single-model benchmarks, other providers or planning.
      if(c.id==='groq'&&purpose==='analysis'){
        const small=models.indexOf('openai/gpt-oss-20b'),large=models.indexOf('openai/gpt-oss-120b');
        if(small>=0&&large>small)[models[small],models[large]]=[models[large],models[small]];
      }
      for(const model of models){
        if(imageData&&!c.visionModels?.includes(model))continue;
        if(imageData?.length===2&&!c.pairVisionModels?.includes(model))continue;
        // Account-specific upper bound for image token accounting must be
        // verified before enabling vision. The shared provider ledger is used.
        const structured=c.id==='groq'&&['analysis','review'].includes(purpose)&&['openai/gpt-oss-20b','openai/gpt-oss-120b'].includes(model);
        const format=structured&&schema?{type:'json_schema',json_schema:{name:'book_claims',strict:true,schema}}:null;
        const instruction=format&&structuredSystem?structuredSystem:system;
        const requestTokens=tokens-Buffer.byteLength(system)+Buffer.byteLength(instruction)+(format?Buffer.byteLength(JSON.stringify(format),'utf8'):0)+(imageData?imageData.length*c.visionInputTokenCeiling:0);
        if(requestTokens>200000)continue;
        let permit;
        try{permit=await commit(db=>reserveGate(db,()=>reserve(db,c,{tokens:requestTokens,model,now:now()}),purpose));}
        catch{return {ok:false,status:'ledger_unavailable',attempts,metrics};}
        if(!permit?.ok){attempts.push({provider:c.id,status:permit?.status||'quota'});break;}
        // A full independent Cloudflare review may need longer than a short
        // Groq analysis. Keep a single bounded request; no retry or extra quota.
        const deadlineMs=c.id==='cloudflare'&&['review','review_plan'].includes(purpose)?60000:Math.min(60000,Math.max(1000,timeoutMs));
        const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),deadlineMs);
        let outcome='invalid_response',mustBlock=false,reportedTokens=null;
        const startedAt=now(),validationCounts={};
        let headersMs=null,httpStatus=null,completionTokens=null,reasoningTokens=null,finishReason=null,errorType=null,errorCode=null;
        const safeErrorValues=new Set(['invalid_request_error','authentication_error','permission_error','rate_limit_error','server_error','internal_server_error','json_validate_failed','model_not_found','model_decommissioned','model_permission_blocked_org','model_permission_blocked_project','rate_limit_exceeded','capacity_exceeded','context_length_exceeded']);
        const metric=status=>({provider:c.id,model,purpose,status,reservedTokens:requestTokens,reportedTokens,
          ...(c.id==='cloudflare'?{reservedUnits:permit.tokens,accountingUnit:'neurons'}:{}),
          elapsedMs:Math.max(0,now()-startedAt),timeoutMs:deadlineMs,...(headersMs!==null?{headersMs}:{}),maxOutputTokens,inputBytes:Buffer.byteLength(input,'utf8'),
          responseFormat:format?'json_schema':structured?'json_object':'prompt_json',
          ...(structured?{reasoningEffort}:{}),
          ...(httpStatus!==null?{httpStatus}:{}),...(completionTokens!==null?{completionTokens}:{}),
          ...(reasoningTokens!==null?{reasoningTokens}:{}),...(finishReason?{finishReason}:{}),
          ...(errorType?{errorType}:{}),...(errorCode?{errorCode}:{}),
          ...(Object.keys(validationCounts).length?{validationCounts}:{})});
        try{
          const body={model,messages:[{role:'system',content:instruction},{role:'user',content:imageData?[{type:'text',text:input},...imageData]:input}],
            [PROVIDERS[c.id].output]:maxOutputTokens,stream:false};
          if(c.id==='cloudflare'&&model==='@cf/google/gemma-4-26b-a4b-it'&&['review','review_plan'].includes(purpose)&&!imageData){
            body.chat_template_kwargs={enable_thinking:false};
          }
          if(structured){
            body.reasoning_effort=reasoningEffort;
            body.response_format=format||{type:'json_object'};
          }
          capture?.({stage:'request',provider:c.id,model,body,context:debugContext});
          const res=await fetchImpl(endpoint(c),{method:'POST',headers:{Authorization:'Bearer '+c.apiKey,'Content-Type':'application/json'},
            body:JSON.stringify(body),signal:controller.signal,redirect:'error'});
          headersMs=Math.max(0,now()-startedAt);
          if(Number.isInteger(res.status)&&res.status>=100&&res.status<=599)httpStatus=res.status;
          // Only fixed, allowlisted diagnostic codes leave this scope. The
          // error body/message may echo source text, model output or secrets.
          if(!res.ok){
            try{
              const error=(await boundedJson(res,capture?1000000:16384))?.error;
              if(safeErrorValues.has(error?.type))errorType=error.type;
              if(safeErrorValues.has(error?.code))errorCode=error.code;
              // Diagnose the syntax of a rejected generation, when supplied,
              // without retaining or accepting any of its content.
              if(errorCode==='json_validate_failed'&&typeof error.failed_generation==='string'){
                capture?.({stage:'rejected_generation',content:error.failed_generation});
                try{JSON.parse(error.failed_generation);validationCounts.failedGenerationJson=1;}
                catch{validationCounts.failedGenerationNotJson=1;}
              }
            }catch{}
          }
          if(res.status===402){outcome='billing_blocked';mustBlock=true;}
          else if(res.status===429)outcome='rate_limited';
          else if(res.status===401||res.status===403){outcome='unauthorized';mustBlock=true;}
          else if(!res.ok)outcome='provider_error';
          else{
            const payload=await boundedJson(res);
            const used=payload?.usage?.total_tokens;
            const raw=payload?.choices?.[0]?.message?.content;
            capture?.({stage:'response',content:typeof raw==='string'?raw:null});
            if(Number.isSafeInteger(used)&&used>=0)reportedTokens=used;
            if(!Number.isSafeInteger(used)||used<0||used>requestTokens){outcome='usage_unverified';mustBlock=true;}
            else{
              const completion=payload?.usage?.completion_tokens,reasoning=payload?.usage?.completion_tokens_details?.reasoning_tokens;
              if(Number.isSafeInteger(completion)&&completion>=0&&completion<=used)completionTokens=completion;
              if(completionTokens!==null&&Number.isSafeInteger(reasoning)&&reasoning>=0&&reasoning<=completionTokens)reasoningTokens=reasoning;
              const reason=payload?.choices?.[0]?.finish_reason;
              if(['stop','length','content_filter','tool_calls','function_call'].includes(reason))finishReason=reason;
              const content=payload?.choices?.[0]?.message?.content;
              if(reason==='length')outcome='output_limit';
              else if(typeof content==='string'&&content.length<=100000){
                try{
                  let parsed;
                  try{
                    // A complete JSON document in a Markdown fence is still useful.
                    // Do not recover partial/truncated generations or arbitrary prose.
                    const fenced=['review','review_plan'].includes(purpose)&&content.trim().match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
                    parsed=JSON.parse(fenced?fenced[1].trim():content);
                    if(fenced)validationCounts.jsonFenceRemoved=1;
                  }
                  catch{validationCounts.jsonSyntax=1;throw Error('json_syntax');}
                  outcome='invalid_schema';
                  const value=validate(parsed,validationCounts,capture);
                  if(value!==null&&value!==undefined&&value!==false){
                    capture?.({stage:'result',metric:metric('ok'),accepted:value});
                    metrics.push(metric('ok'));
                    return {ok:true,value,provider:c.id,model,attempts,metrics};
                  }
                }catch{}
              }
            }
          }
        }catch{outcome=controller.signal.aborted?'timeout':'provider_error';}
        finally{clearTimeout(timer);}
        capture?.({stage:'result',metric:metric(outcome),accepted:null});
        attempts.push({provider:c.id,status:outcome});metrics.push(metric(outcome));
        if(mustBlock){
          try{await commit(db=>block(db,c));}
          catch{return {ok:false,status:'ledger_unavailable',attempts,metrics};}
          break;
        }
        // A provider-wide quota or network issue should not be retried on
        // every model; only a malformed answer may benefit from another model.
        if(!['invalid_response','invalid_schema','output_limit'].includes(outcome))break;
      }
    }
    return {ok:false,status:'no_provider',attempts,metrics};
  }
  return {ask};
}
module.exports={neuronReservation,validConfig,reserve,reserveBudget,block,publicStatus,publicLimits,createCoordinator,boundedJson};
