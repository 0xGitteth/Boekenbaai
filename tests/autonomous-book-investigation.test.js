'use strict';
const assert=require('node:assert/strict');
const {LIMITS,tavilyRequest,parseResults,parsePlan,runResearchExperiment,createRawSearchAdapter,createModelResearchAdapter}=require('../research/autonomous-book-investigation');
async function main(){
  const book={title:'Testboek',author:'Testauteur'};
  const req=tavilyRequest(book,'personages afloop');
  assert.equal(req.search_depth,'basic');
  assert.equal(req.include_raw_content,'text');
  assert.equal(req.auto_parameters,false);
  assert.equal(req.query,'Testboek Testauteur personages afloop');
  assert.equal(tavilyRequest(book,'https://evil.example/'),null);
  const url='https://example.org/book';
  const payload={usage:{credits:1},results:[{url,title:'Testboek — Testauteur',content:'De familie heeft ruzie.',raw_content:'Introductie '.repeat(400)+'BELANGRIJKE BESLISSING: de hoofdpersoon neemt de leiding over.'}]};
  const rows=parseResults(payload);
  assert.equal(rows.length,1);
  assert.equal(parseResults({...payload,usage:{credits:2}}),null);
  assert.equal(parseResults({...payload,usage:undefined}),null);
  assert.deepEqual(parsePlan({done:false,queries:['goede zoekvraag','https://evil.example/'],read:[{id:'https://evil.example',offset:0}]}),{done:false,queries:['goede zoekvraag'],read:[]});
  const config={id:'tavily',enabled:true,freeOnlyVerified:true,quotaAccount:'fixture-tavily',apiKey:'fixture-only',maxUnitsPerCall:1,
    limits:{requestsPerMinute:4,requestsPerDay:4,requestsPerMonth:4,tokensPerMinute:4,tokensPerDay:4,tokensPerMonth:4}};
  const db={};let fetched=0;
  const adapter=createRawSearchAdapter({config,commit:async fn=>fn(db),reserveGate:(_db,run)=>run(),now:()=>1700000000000,
    fetchImpl:async(url,options)=>{
      fetched++;assert.equal(url,'https://api.tavily.com/search');assert.equal(db.aiResearchQuota.tavily.day.tokens,fetched);
      const body=JSON.parse(options.body);assert.equal(body.search_depth,'basic');assert.equal(body.include_raw_content,'text');
      return new Response(JSON.stringify(fetched===1?payload:{...payload,usage:{credits:2}}));
    }});
  assert.equal((await adapter(book,'inhoud')).ok,true);
  assert.equal((await adapter(book,'gevolgen')).status,'usage_or_response_unverified');
  assert.equal(db.aiResearchQuota.tavily.blocked,true);
  assert.equal((await adapter(book,'afloop')).ok,false);assert.equal(fetched,2);
  assert.throws(()=>createRawSearchAdapter({config,commit:async fn=>fn(db)}),/durable_gate/);
  const modelCalls=[];
  const modelAdapter=createModelResearchAdapter({ask:async opts=>{
    modelCalls.push(opts);assert.equal(typeof opts.input,'string');
    return {ok:true,value:opts.validate(opts.purpose==='review_plan'?{queries:[],read:[],done:true}:{bookCard:[{type:'summary',text:'Voorlopig.',sources:['s1']}]})};
  }});
  assert.equal((await modelAdapter.plan({system:'test',input:{book}})).done,true);
  assert.equal((await modelAdapter.synthesize({system:'test',input:{book}})).bookCard.length,1);
  assert.deepEqual(modelCalls.map(x=>x.purpose),['review_plan','review']);
  let turn=0,searches=0,final=0;
  const result=await runResearchExperiment({book,
    plan:async({input})=>{
      turn++;
      if(turn===1){assert.equal(input.sources.length,0);return {done:false,queries:['inhoud verhaal'],read:[]};}
      if(turn===2){assert.equal(input.sources[0].id,'s1');assert.ok(input.sources[0].availableChars>3200);return {done:false,queries:['inhoud verhaal','afloop gevolgen'],read:[{id:'s1',offset:3200},{id:'s99',offset:0}]};}
      assert.equal(input.remaining.searches,0);
      assert.ok(input.sources[0].windows[0].text.includes('BELANGRIJKE BESLISSING'));
      assert.equal(input.sources.length,2);
      return {done:true,queries:['geen vierde ronde'],read:[{id:'s2',offset:0}]};
    },
    search:async(_book,terms)=>{
      searches++;
      return {ok:true,credits:1,rows:searches===1?rows:[...rows,{url:'https://example.org/other',title:'Bespreking',snippet:'Gevolgen voor school.',raw:'De leerling heeft minder tijd voor school.'}]};
    },
    synthesize:async({input})=>{
      final++;
      assert.equal(input.sources.length,2);
      assert.ok(input.sources[0].windows[0].text.includes('BELANGRIJKE BESLISSING'));
      assert.ok(input.sources[1].windows[0].text.includes('minder tijd voor school'));
      return {bookCard:[{type:'summary',text:'Voorlopig concept.',sources:['s1','s2']}],missing:[]};
    }
  });
  assert.equal(result.status,'candidate_card');
  assert.deepEqual(result.diagnostics,[]);
  assert.deepEqual(result.used,{plans:3,searches:2,reads:2,synthesis:1});
  assert.equal(searches,2);assert.equal(final,1);
  assert.ok(!JSON.stringify(result).includes('BELANGRIJKE BESLISSING'));
  const empty=await runResearchExperiment({book,plan:async()=>({done:true,queries:[],read:[]}),search:async()=>{throw Error('not called');},synthesize:async()=>{throw Error('not called');}});
  assert.equal(empty.status,'no_evidence');
  let failedCalls=0;
  const failed=await runResearchExperiment({book,plan:async()=>({done:false,queries:['zoekvraag een','zoekvraag twee'],read:[]}),search:async()=>{failedCalls++;return {ok:false,status:'usage_unverified'};},synthesize:async()=>{throw Error('not called');}});
  assert.equal(failed.status,'search_failed');assert.equal(failedCalls,1);
  const bounded=await runResearchExperiment({book,plan:async()=>({done:false,queries:['nieuwe zoekvraag '+(++turn),'andere zoekvraag '+turn],read:[]}),search:async()=>({ok:true,credits:1,rows:[]}),synthesize:async()=>{throw Error('not called');}});
  assert.equal(bounded.used.plans,LIMITS.plans);
  assert.equal(bounded.used.searches,LIMITS.searches);
  assert.equal(bounded.status,'no_evidence');
  console.log('Autonomous research: bounded model-selected searches, stable source IDs, deeper windows, fail-closed usage, no catalogue writes.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
