'use strict';
const assert=require('node:assert/strict');
const {neuronReservation,validConfig,reserve,createCoordinator,publicStatus}=require('../book-ai-coordinator');
const {parseResearchPage,parseBookPage,discoverPages,rankResearchCandidates,readResearchCandidate}=require('../book-brave-fetch');
const {createSearchCoordinator,researchBook,queryFor,extendReviewEvidence,expandReviewSources,recoverOriginalEvidence}=require('../book-research-search');
const {conceptFor,listConcepts,normalizeSourceTerms,matchesConcept,targetFor,prepareEvidence,prepareAnalysisEvidence,validClaimContent,proposals,analyzeBook,pageMatchesTarget,needsIndependentReview}=require('../book-research-knowledge');
const config=(id='groq')=>({id,enabled:true,freeOnlyVerified:true,quotaAccount:'test-account',apiKey:'mock-only',models:id==='openrouter'?['test/model:free']:['test-model'],limits:{requestsPerMinute:2,requestsPerDay:4,requestsPerMonth:6,tokensPerMinute:50000,tokensPerDay:100000,tokensPerMonth:150000}});
const compactResponse=({assessments,claims})=>({
  a:assessments.map(a=>[a.sourceId,a.match,a.quality,a.identityQuote]),
  c:claims.map(c=>[c.type,c.relevance,c.label,[[c.sourceId,c.quote],...(c.support||[]).map(s=>[s.sourceId,s.quote])]])
});
async function main(){
  const time=Date.UTC(2026,11,3,12), db={};
  const {createHash}=require('node:crypto');
  const evidenceRow=(id,text,url)=>({id,text,url,provider:null,sourceKind:'candidate_page',hash:createHash('sha256').update(text).digest('hex')});
  const gapOne=evidenceRow('s1','Eerste bron','https://example.org/1'),gapThree=evidenceRow('s3','Derde bron','https://example.org/3'),newPassage=evidenceRow('s1','Nieuwe bron','https://example.org/new');
  const gapReview=extendReviewEvidence([gapOne,gapThree],[newPassage]);
  assert.deepEqual(gapReview.map(e=>e.id),['s1','s3','s2']);
  assert.equal(gapReview[1].hash,gapThree.hash);
  assert.deepEqual(extendReviewEvidence([gapOne],[newPassage],['s1','s2','s3']).map(e=>e.id),['s1','s4']);
  const descriptors=[{...gapThree,chars:Array.from(gapThree.text).length}];
  assert.deepEqual(recoverOriginalEvidence(descriptors,[{...gapThree,id:'s1',text:gapThree.text+' met extra tekst'}]),[gapThree]);
  assert.deepEqual(recoverOriginalEvidence(descriptors,[{...gapThree,text:'Andere bron'}]),[]);
  const expandedText=gapOne.text+' '+('Een langer waargenomen fragment uit dezelfde bron. '.repeat(12));
  const expanded=expandReviewSources([gapOne,gapThree],[gapOne,gapThree],[evidenceRow('s1',expandedText,gapOne.url)],['s1','s3']);
  assert.deepEqual(expanded.map(e=>e.id),['s1','s3','s2']);
  assert.equal(expanded[0].hash,gapOne.hash);assert.equal(expanded[2].text,expandedText);
  assert.equal(expanded[2].url,gapOne.url);
  const c=config();
  assert.equal(validConfig({...c,freeOnlyVerified:false}),false);
  assert.equal(validConfig({...config('openrouter'),models:['paid/model']}),false);
  assert.equal(validConfig({...config('openrouter'),models:['openrouter/free']}),false);
  assert.equal(reserve(db,{...c,enabled:false},{tokens:100,now:time}).ok,false);
  assert.equal(db.aiResearchQuota,undefined);
  assert.equal(reserve(db,c,{tokens:100,now:time}).ok,true);
  assert.equal(reserve(db,{...c,models:['another-model']},{tokens:100,now:time}).ok,true);
  assert.equal(reserve(db,c,{tokens:100,now:time+10}).status,'quota');
  const corrupted=JSON.parse(JSON.stringify(db));corrupted.aiResearchQuota.groq=null;
  assert.equal(reserve(corrupted,c,{tokens:100,now:time}).status,'invalid_ledger');
  const corruptedDate=JSON.parse(JSON.stringify(db));corruptedDate.aiResearchQuota.groq.day.key='invalid';
  assert.equal(reserve(corruptedDate,c,{tokens:100,now:time}).status,'invalid_ledger');
  const restored=JSON.parse(JSON.stringify(db));
  assert.equal(reserve(restored,c,{tokens:100,now:time+60000}).ok,true);
  assert.equal(reserve(restored,{...c,quotaAccount:'changed'},{tokens:100,now:time+60001}).status,'invalid_ledger');
  assert.equal(reserve(restored,c,{tokens:100,now:time-1}).status,'invalid_ledger');
  assert.equal(reserve(restored,c,{tokens:100,now:time+60001}).ok,true);
  assert.equal(reserve(restored,c,{tokens:100,now:time+120000}).status,'quota');
  assert.equal(reserve(restored,c,{tokens:100,now:time+86400000}).ok,true);
  assert.equal(reserve(restored,c,{tokens:100,now:time+86400001}).ok,true);
  assert.equal(reserve(restored,c,{tokens:100,now:time+172800000}).status,'quota');
  assert.equal(reserve(restored,c,{tokens:100,now:Date.UTC(2027,0,1)}).ok,true);

  const state={}, calls=[];
  const gemma='@cf/google/gemma-4-26b-a4b-it',glm='@cf/zai-org/glm-4.7-flash';
  const cf={...config('cloudflare'),accountId:'a'.repeat(32),workersFreeVerified:true,models:[gemma,glm],
    limits:{requestsPerMinute:2,requestsPerDay:4,requestsPerMonth:6,tokensPerMinute:500,tokensPerDay:500,tokensPerMonth:1000}};
  assert.equal(validConfig(cf),true);
  assert.equal(validConfig({...cf,workersFreeVerified:false}),false);
  assert.equal(validConfig({...cf,models:['@cf/zai-org/glm-5.3']}),false);
  assert.equal(validConfig({...cf,models:['@cf/test/model']}),false);
  assert.equal(validConfig({...cf,limits:{...cf.limits,tokensPerDay:10001}}),false);
  assert.equal(validConfig({...cf,visionModels:[gemma],visionInputTokenCeiling:1000}),false);
  assert.equal(neuronReservation(gemma,10000),273);
  assert.equal(neuronReservation(glm,10000),364);
  assert.equal(publicStatus({},cf).unit,'neurons');
  const shared={};
  assert.equal(reserve(shared,cf,{tokens:10000,model:gemma,now:time}).tokens,273);
  assert.equal(reserve(shared,cf,{tokens:10000,model:glm,now:time+60000}).status,'quota');
  assert.equal(shared.aiResearchQuota.cloudflare.day.tokens,273);
  assert.equal(shared.aiResearchQuota.cloudflare.unit,'neurons');
  assert.equal(reserve(shared,cf,{tokens:10000,model:glm,now:time+86400000}).tokens,364);
  const old=structuredClone(shared);old.aiResearchQuota.cloudflare.unit='tokens';
  assert.equal(reserve(old,cf,{tokens:1000,model:gemma,now:time+86400001}).status,'invalid_ledger');
  const coordinator=createCoordinator({providers:[c,cf],commit:async fn=>fn(state),now:()=>time,
    fetchImpl:async(url,options)=>{
      calls.push({url,body:JSON.parse(options.body)});
      assert.equal(state.aiResearchQuota[url.includes('groq')?'groq':'cloudflare'].day.requests,1);
      if(url.includes('groq'))return new Response('{}',{status:429});
      return new Response(JSON.stringify({usage:{total_tokens:30},choices:[{message:{content:'{"ok":true}'}}]}),{status:200});
    }});
  const result=await coordinator.ask({system:'test',input:'public metadata',validate:x=>x.ok?x:null});
  assert.equal(result.ok,true);assert.equal(result.provider,'cloudflare');assert.equal(calls.length,2);
  assert.deepEqual(result.metrics.map(x=>[x.provider,x.model,x.status,x.reportedTokens]),[['groq','test-model','rate_limited',null],['cloudflare',gemma,'ok',30]]);
  assert.ok(result.metrics.every(x=>x.reservedTokens>=30&&x.elapsedMs>=0));
  assert.equal(result.metrics[1].accountingUnit,'neurons');
  assert.equal(result.metrics[1].reservedUnits,neuronReservation(gemma,result.metrics[1].reservedTokens));
  assert.equal(state.aiResearchQuota.cloudflare.day.tokens,result.metrics[1].reservedUnits);
  assert.ok(!JSON.stringify(result.metrics).includes('mock-only'));
  assert.equal(calls[0].body.max_completion_tokens,1000);assert.equal(calls[1].body.max_tokens,1000);
  assert.ok(!JSON.stringify(state).includes('mock-only'));
  const failed=createCoordinator({providers:[c],commit:async()=>{throw Error('disk');},fetchImpl:async()=>{throw Error('unexpected network');}});
  assert.equal((await failed.ask({system:'x',input:'y',validate:x=>x})).status,'ledger_unavailable');
  const blocked={}, charges=[];
  const paid=createCoordinator({providers:[c],commit:async f=>f(blocked),now:()=>time,fetchImpl:async()=>{charges.push(1);return new Response('{}',{status:402});}});
  assert.equal((await paid.ask({system:'x',input:'y',validate:x=>x})).ok,false);
  assert.equal(blocked.aiResearchQuota.groq.blocked,true);
  await paid.ask({system:'x',input:'y',validate:x=>x});assert.equal(charges.length,1);

  // Prefer 120B only when both configured, not on single-model benchmarks
  // or other purposes; one success must not consume a second request.
  const preferred={...c,models:['openai/gpt-oss-20b','openai/gpt-oss-120b']};
  const preferredCalls=[],preferredDb={};
  const makePreferred=(provider=preferred)=>createCoordinator({providers:[provider],commit:async fn=>fn(preferredDb),now:()=>time,
    fetchImpl:async(_url,options)=>{
      preferredCalls.push(JSON.parse(options.body));
      return new Response(JSON.stringify({usage:{total_tokens:30,completion_tokens:20,completion_tokens_details:{reasoning_tokens:5}},choices:[{finish_reason:'stop',message:{content:'{"ok":true}'}}]}));
    }});
  const task={system:'test',input:'public metadata',validate:x=>x.ok?x:null};
  const preferredResult=await makePreferred().ask(task);
  assert.equal(preferredResult.model,'openai/gpt-oss-120b');
  assert.equal(preferredCalls.length,1);assert.equal(preferredDb.aiResearchQuota.groq.day.requests,1);
  assert.deepEqual([preferredResult.metrics[0].httpStatus,preferredResult.metrics[0].completionTokens,preferredResult.metrics[0].reasoningTokens,preferredResult.metrics[0].finishReason],[200,20,5,'stop']);
  assert.equal((await makePreferred().ask({...task,purpose:'plan'})).model,'openai/gpt-oss-20b');
  const pinDb={},pinCalls=[];
  const pinned=createCoordinator({providers:[{...preferred,models:['openai/gpt-oss-20b']}],commit:async fn=>fn(pinDb),now:()=>time,fetchImpl:async(_url,options)=>{
    pinCalls.push(JSON.parse(options.body).model);
    return new Response(JSON.stringify({usage:{total_tokens:20},choices:[{message:{content:'{"ok":true}'}}]}));
  }});
  assert.equal((await pinned.ask(task)).model,'openai/gpt-oss-20b');assert.deepEqual(pinCalls,['openai/gpt-oss-20b']);
  // Numeric/allowlisted diagnostics, no raw error messages or generation.
  const errorDb={};
  const diagnosticCoordinator=createCoordinator({providers:[c],commit:async fn=>fn(errorDb),now:()=>time,fetchImpl:async()=>new Response(JSON.stringify({error:{type:'invalid_request_error',code:'json_validate_failed',message:'PRIVATE_API_KEY',failed_generation:'PRIVATE_MODEL_TEXT'}}),{status:400})});
  const failedModel=await diagnosticCoordinator.ask(task);
  assert.equal(failedModel.ok,false);
  assert.equal(failedModel.metrics[0].httpStatus,400);
  assert.equal(failedModel.metrics[0].errorCode,'json_validate_failed');
  assert.equal(failedModel.metrics[0].errorType,'invalid_request_error');
  assert.equal(failedModel.metrics[0].validationCounts.failedGenerationNotJson,1);
  assert.ok(!JSON.stringify(failedModel).includes('PRIVATE_'));
  // A failed JSON generation is available only in the explicitly armed,
  // owner-scoped memory trace. Expiry, deletion and bounds are enforced.
  const {createResearchDebug}=require('../book-ai-research-debug');
  let debugNow=time;
  const debug=createResearchDebug({now:()=>debugNow,secrets:['SECRET_PROVIDER_TEST']});
  debug.arm('debug-job','owner');
  const debugDb={};
  const debugCoordinator=createCoordinator({providers:[c],commit:async fn=>fn(debugDb),now:()=>time,
    onDebug:event=>debug.capture('debug-job','owner',event),
    fetchImpl:async()=>new Response(JSON.stringify({error:{type:'invalid_request_error',code:'json_validate_failed',message:'PRIVATE_ERROR_BODY',failed_generation:'not json SECRET_PROVIDER_TEST'}}),{status:400})});
  const debugFailure=await debugCoordinator.ask(task);
  assert.equal(debugFailure.ok,false);
  const debugResult=debug.read('debug-job','owner');
  assert.equal(debugResult.events.find(x=>x.stage==='rejected_generation').content,'not json [REDACTED_PROVIDER_KEY]');
  assert.ok(!JSON.stringify(debugResult).includes('PRIVATE_ERROR_BODY'));
  assert.ok(!JSON.stringify(debugFailure).includes('not json'));
  assert.ok(!JSON.stringify(debugDb).includes('not json'));
  assert.equal(debug.read('debug-job','another-admin'),null);
  debug.capture('wrong-job','owner',{stage:'response',content:'WRONG_JOB'});
  assert.ok(!JSON.stringify(debug.read('debug-job','owner')).includes('WRONG_JOB'));
  debug.capture('debug-job','owner',{stage:'response',content:'x'.repeat(2*1024*1024)});
  assert.equal(debug.status('owner').truncated,true);
  debugNow+=30*60*1000;
  assert.equal(debug.read('debug-job','owner'),null);
  assert.equal(debug.status('owner'),null);
  const truncatedDb={};
  const truncated=await createCoordinator({providers:[c],commit:async fn=>fn(truncatedDb),now:()=>time,fetchImpl:async()=>new Response(JSON.stringify({usage:{total_tokens:250,completion_tokens:200,completion_tokens_details:{reasoning_tokens:170}},choices:[{finish_reason:'length',message:{content:'{"ok":true'}}]}))}).ask(task);
  assert.equal(truncated.ok,false);
  assert.deepEqual([truncated.metrics[0].status,truncated.metrics[0].finishReason,truncated.metrics[0].completionTokens,truncated.metrics[0].reasoningTokens],['output_limit','length',200,170]);
  assert.equal(truncatedDb.aiResearchQuota.groq.day.requests,1);

  const terms=normalizeSourceTerms({Subjects:['Horses','Animals'],onderwerpen:['Paarden','Baking','Urban exploring'],genre:'Thriller',ignored:'Koken'});
  assert.equal(terms.filter(t=>t.conceptId==='horses').length,1);
  assert.deepEqual(terms.find(t=>t.conceptId==='horses').sourceFields,['Subjects','onderwerpen']);
  assert.ok(terms.some(t=>t.label==='Urban exploring'&&t.conceptId===null));
  assert.equal(matchesConcept('horses','animals'),true);
  assert.equal(matchesConcept('animals','horses'),false);
  assert.equal(matchesConcept('baking','cooking'),false);
  const book={title:'Testboek',author:'Testauteur',metadataIsbn:'9789048846757',barcode:'secret',loans:['private'],personalNotes:'private'};
  const page={title:book.title,author:book.author,isbn:book.metadataIsbn,confidence:'isbn',sourceUrl:'https://example.org/book?tracking=x',description:'Dit boek gaat over paarden en vriendschap.',tags:['Horses']};
  assert.deepEqual(Object.keys(targetFor(book)),['title','author','isbn']);
  assert.equal(targetFor({...book,personalLoanOnly:true}),null);
  const evidence=prepareEvidence(book,[page,{...page,isbn:'9789048863228'},{...page,author:'wrong',sourceUrl:'https://other.example/book'}]);
  assert.equal(evidence.length,1);assert.equal(evidence[0].url,page.sourceUrl);
  const queryPages=prepareEvidence(book,[
    {...page,sourceUrl:'https://example.org/catalog?record=123'},
    {...page,sourceUrl:'https://example.org/catalog?record=456',description:'Een andere gecontroleerde beschrijving.'},
    {...page,sourceUrl:'https://example.org/catalog?session_token=private',description:'Onveilige verwijzing.'}
  ]);
  assert.deepEqual(queryPages.map(p=>p.url),['https://example.org/catalog?record=123','https://example.org/catalog?record=456']);
  const claims={claims:[{type:'theme',label:'Horses',relevance:'central',sourceId:'s1',quote:'paarden'}]};
  const p=proposals(book,evidence,claims);
  assert.equal(p[0].type,'subject');assert.equal(p[0].status,'proposed');assert.equal(p[0].conceptId,'horses');
  assert.equal(proposals(book,evidence,{claims:[{...claims.claims[0],quote:'niet aanwezig'}]}),null);
  assert.equal(proposals(book,evidence,{claims:[{...claims.claims[0],sourceId:'s99'}]}),null);
  assert.equal(proposals(book,evidence,{claims:[{...claims.claims[0],type:'bad'}]}),null);
  assert.deepEqual(proposals(book,evidence,{claims:[...claims.claims,{...claims.claims[0],quote:'niet aanwezig'}]}),p);
  // A bounded corpus is shared across long verified sources and uses the
  // actual JSON encoding, including escaped characters and non-ASCII text.
  const longPages=[{...page,description:'Paarden '+('é"\\😀 '.repeat(400)),researchText:'Eerste bron '.repeat(300)},
    {...page,sourceUrl:'https://example.org/other',description:'Vriendschap '+('ë"\\😀 '.repeat(400)),researchText:'Tweede bron '.repeat(300)}];
  const compact=prepareAnalysisEvidence(book,longPages,3800);
  assert.equal(compact.length,2);
  assert.ok(compact[0].text.includes('Paarden')&&compact[1].text.includes('Vriendschap'));
  assert.ok(compact.every(e=>e.hash===require('node:crypto').createHash('sha256').update(e.text).digest('hex')));
  assert.equal(validClaimContent({type:'summary',label:'Samenvatting'}),false);
  assert.equal(validClaimContent({type:'summary',label:'Geen samenvatting beschikbaar voor dit boek.'}),false);
  assert.equal(validClaimContent({type:'summary',label:'Het meisje oefent samen met haar vriendin voor de dansvoorstelling.'}),true);
  const contentDiagnostics={};
  const emptySummary={type:'summary',label:'Samenvatting',relevance:'central',sourceId:'s1',quote:'paarden'};
  assert.deepEqual(proposals(book,evidence,{claims:[emptySummary,...claims.claims]},contentDiagnostics),p);
  assert.deepEqual(contentDiagnostics,{invalidContent:1});
  assert.equal(proposals(book,evidence,{claims:[emptySummary]}),null);
  const validationCounts={};
  proposals(book,evidence,{claims:[{...claims.claims[0],sourceId:'missing'},{...claims.claims[0],quote:'niet aanwezig'}]},validationCounts);
  assert.deepEqual(validationCounts,{unknownSource:1,quoteMismatch:1});
  const smallDb={},smallCalls=[];
  const smallCfg={...c,models:['openai/gpt-oss-20b'],limits:{...c.limits,tokensPerMinute:8000}};
  const smallCoordinator=createCoordinator({providers:[smallCfg],commit:async fn=>fn(smallDb),now:()=>time,
    fetchImpl:async(_url,options)=>{
      const payload=JSON.parse(options.body);smallCalls.push(payload);
      assert.equal(payload.response_format.type,'json_schema');
      const spec=payload.response_format.json_schema;
      assert.equal(spec.strict,true);
      assert.deepEqual(spec.schema.properties.claims.items.properties.sourceId.enum,JSON.parse(payload.messages[1].content).sources.map(s=>s.id));
      assert.equal(payload.reasoning_effort,'low');
      assert.ok(Buffer.byteLength(payload.messages[1].content,'utf8')<=3800);
      assert.equal(JSON.parse(payload.messages[1].content).sources.length,2);
      return new Response(JSON.stringify({usage:{total_tokens:1000},choices:[{message:{content:JSON.stringify(claims)}}]}));
    }});
  assert.equal((await analyzeBook({book,pages:longPages,coordinator:smallCoordinator,maxInputBytes:3800})).ok,true);
  assert.equal(smallCalls.length,1);assert.ok(smallDb.aiResearchQuota.groq.day.tokens<=8000);
  const analysis=await analyzeBook({book,pages:[page],coordinator:{ask:async task=>{
    assert.ok(!task.input.includes('secret'));assert.ok(!task.input.includes('private'));
    return {ok:true,value:task.validate(claims)};
  }}});
  assert.equal(analysis.value[0].status,'proposed');
  // Synthetic narrative fixture: distinguish usable plot/person descriptions
  // from mere names. An accepted mock response is not a live quality test.
  const narrative={...page,description:'Lilly oefent voor een uitvoering. Carolien verstuikt vlak voor een voorstelling haar voet. De bundel bevat acht verhalen over ballet.',tags:['Ballet']};
  const detailedDb={},detailedCalls=[];
  const detailedCoordinator=createCoordinator({providers:[smallCfg],commit:async fn=>fn(detailedDb),now:()=>time,
    fetchImpl:async(_url,options)=>{
      const payload=JSON.parse(options.body);detailedCalls.push(payload);
      assert.match(payload.messages[0].content,/Schrijf Nederlands/);
      assert.match(payload.messages[0].content,/summary: concrete samenhangende tekst/);
      assert.match(payload.messages[0].content,/character: naam en concrete handeling/);
      assert.match(payload.messages[0].content,/Max 16 relevante claims/);
      assert.match(payload.messages[0].content,/Motief vereist herhaling/);
      assert.match(payload.messages[0].content,/Non-fictie: key_fact, anecdote, approach/);
      assert.ok(payload.max_completion_tokens>2800&&payload.max_completion_tokens<=4096);
      assert.equal(payload.response_format.json_schema.strict,true);
      return new Response(JSON.stringify({usage:{total_tokens:1000},choices:[{message:{content:JSON.stringify({claims:[
        {type:'summary',label:'Lilly bereidt een uitvoering voor. Carolien raakt vlak voor een voorstelling geblesseerd.',relevance:'central',sourceId:'s1',quote:'Lilly oefent voor een uitvoering. Carolien verstuikt vlak voor een voorstelling haar voet.'},
        {type:'character',label:'Lilly oefent voor een uitvoering.',relevance:'important',sourceId:'s1',quote:'Lilly oefent voor een uitvoering.'},
        {type:'character',label:'Carolien verstuikt haar voet vlak voor een voorstelling.',relevance:'important',sourceId:'s1',quote:'Carolien verstuikt vlak voor een voorstelling haar voet.'},
        {type:'subject',label:'Ballet',relevance:'central',sourceId:'s1',quote:'over ballet'},
        {type:'structure',label:'De bundel bevat acht verhalen.',relevance:'important',sourceId:'s1',quote:'De bundel bevat acht verhalen over ballet.'},
        {type:'character',label:'Verzonnen personage',relevance:'present',sourceId:'s1',quote:'Een verzonnen bronpassage'}
      ]})}}]}));
    }});
  const rich=await analyzeBook({book,pages:[narrative],coordinator:detailedCoordinator,maxInputBytes:3800});
  assert.equal(rich.ok,true);assert.equal(detailedCalls.length,1);
  assert.equal(rich.value.length,5);assert.equal(rich.value.find(x=>x.type==='subject').conceptId,'ballet');
  assert.equal(rich.value.filter(x=>x.type==='character').length,2);
  assert.ok(rich.value.find(x=>x.type==='summary').label.includes('geblesseerd'));
  assert.ok(rich.value.every(x=>x.status==='proposed'));
  assert.equal(rich.metrics[0].validationCounts.quoteMismatch,1);
  assert.ok(rich.metrics[0].reservedTokens<=8000);
  // Worst-case compact input with all 12 source IDs still fits the
  // original 8k TPM cap; the extra output allowance is never unbounded.
  const many=Array.from({length:12},(_,i)=>({...page,sourceUrl:'https://example.org/source-'+i,description:'Bron '+i+' '+('Een unieke passage met paarden. '.repeat(30))}));
  const fullDb={};
  const fullCoordinator=createCoordinator({providers:[smallCfg],commit:async fn=>fn(fullDb),now:()=>time,
    fetchImpl:async(_url,options)=>{
      const payload=JSON.parse(options.body);
      assert.equal(JSON.parse(payload.messages[1].content).sources.length,12);
      return new Response(JSON.stringify({usage:{total_tokens:1000},choices:[{message:{content:'{"claims":[]}'}}]}));
    }});
  const full=await analyzeBook({book,pages:many,coordinator:fullCoordinator,maxInputBytes:3800});
  assert.equal(full.ok,true);
  assert.ok(full.metrics[0].reservedTokens<=8000);
  assert.equal((await analyzeBook({book:{...book,themesCleared:true},pages:[page]})).status,'protected_themes');
  assert.equal(validConfig({...config('cloudflare'),accountId:'a'.repeat(32),models:['openai/paid']}),false);
  assert.equal(queryFor(targetFor(book),'isbn'),book.metadataIsbn);
  assert.equal(queryFor(targetFor(book),'evil'), '');
  const searchDb={},searchCalls=[];
  const searchCfg=(id,maxUnitsPerCall)=>({...config(),id,maxUnitsPerCall});
  const searcher=createSearchCoordinator({providers:[searchCfg('exa',2000),searchCfg('tavily',1)],commit:async f=>f(searchDb),now:()=>time,
    fetchImpl:async(url,options)=>{
      const body=JSON.parse(options.body);searchCalls.push({url,body});
      if(url.includes('exa'))return new Response('{}',{status:429});
      return new Response(JSON.stringify({usage:{credits:1},results:[{title:book.title,url:'https://example.org/book',content:'onbewezen tekst'}]}));
    }});
  const sr=await searcher.search(targetFor(book),'isbn');
  assert.equal(sr.provider,'tavily');assert.equal(searchCalls[0].body.type,'lite');
  assert.equal(searchCalls[1].body.auto_parameters,false);assert.equal(searchCalls[1].body.include_raw_content,false);
  assert.equal(searchDb.aiResearchQuota.exa.unit,'microdollars');assert.equal(searchDb.aiResearchQuota.tavily.unit,'credits');
  const emptyDb={},emptyCalls=[];
  const emptySearch=createSearchCoordinator({providers:[searchCfg('exa',2000),searchCfg('tavily',1)],commit:async f=>f(emptyDb),now:()=>time,fetchImpl:async url=>{
    emptyCalls.push(url);
    if(url.includes('exa'))return new Response(JSON.stringify({costDollars:{total:0.001},results:[]}));
    return new Response(JSON.stringify({usage:{credits:1},results:[{title:'Catalogus',url:'https://example.org/record?id=123',content:'ISBN '+book.metadataIsbn}]}));
  }});
  const fallback=await emptySearch.search(targetFor(book),'isbn');
  assert.equal(fallback.provider,'tavily');assert.equal(emptyCalls.length,2);
  assert.equal(fallback.pages[0].snippets[0],'ISBN '+book.metadataIsbn);
  const fallbackFetched=[];
  await discoverPages({pages:fallback.pages},targetFor(book),{fetchPage:async url=>{fallbackFetched.push(url);return url.endsWith('/robots.txt')?{status:404,body:''}:{status:404,body:''};},maxPages:1});
  assert.ok(fallbackFetched.includes(fallback.pages[0].url));
  const variantBook={...book,author:'Jeff Kinney'};
  const variantPage={...page,author:'Kinney, Jeff'};
  assert.equal(prepareEvidence(variantBook,[variantPage]).length,1);
  assert.equal(prepareEvidence(variantBook,[{...variantPage,isbn:'9789048863228'}]).length,0);
  assert.ok(listConcepts().length>150,'reuse existing catalogue and advisor vocabulary');
  const broadCrime=conceptFor('criminaliteit en misdaad');
  assert.ok(broadCrime);
  assert.notEqual(broadCrime.id,conceptFor('georganiseerde misdaad').id);
  assert.equal(matchesConcept(conceptFor('georganiseerde misdaad').id,broadCrime.id),true);
  assert.equal(matchesConcept(broadCrime.id,conceptFor('georganiseerde misdaad').id),false);
  assert.equal(matchesConcept(conceptFor('Paardensport').id,conceptFor('Sport').id),true);
  assert.ok(conceptFor('fotografie'),'retain existing advisor interests');
  const multilingual=normalizeSourceTerms({Subjects:['Horses','horse riding','Baking'],onderwerpen:['Paarden','Koken']});
  assert.equal(multilingual.filter(x=>x.conceptId==='horses').length,1);
  assert.notEqual(conceptFor('Bakken').id,conceptFor('Koken').id);
  assert.equal(matchesConcept(conceptFor('Dieren').id,conceptFor('Paarden').id),false);
  const reviewHtml='<html><h1>Boekverslag Nederlands Testboek door Testauteur</h1><article><p>De hoofdpersoon is een meisje dat dol is op paarden. Ze bezoekt een manege en leert daar paardrijden. Vriendschap speelt een grote rol.</p><h2>Reacties</h2><p>Onverwant commentaar</p></article></html>';
  const review=parseResearchPage(reviewHtml,targetFor(book),'https://example.org/review');
  assert.equal(review.sourceKind,'analysis');assert.equal(review.confidence,'title_author');assert.equal(review.isbn,'');
  assert.ok(review.researchText.includes('manege'));assert.ok(!review.researchText.includes('Onverwant commentaar'));
  assert.equal(parseResearchPage(reviewHtml.replace('door Testauteur','door Andere Auteur'),targetFor(book),'https://example.org/review'),null);
  const multiArticle='<main><article><h1>Boekverslag Testboek door Testauteur</h1><p>Een meisje gaat naar de manege en leert daar paardrijden. Zij oefent met haar vriendin en geniet van de lessen.</p></article><article><h2>Een ander boek</h2><p>FOREIGN_ARTICLE gaat over een jongen op een ruimteschip en mag niet aan het eerste boek worden gekoppeld.</p></article></main>';
  const scoped=parseResearchPage(multiArticle,targetFor(book),'https://example.org/multi-article');
  assert.ok(scoped?.researchText.includes('manege'));
  assert.ok(!scoped.researchText.includes('FOREIGN_ARTICLE'));
  const nestedArticle=multiArticle.replace('<p>Een meisje','<article><p>Een meisje').replace('de lessen.</p>','de lessen.</p></article>');
  // Generic research remains available when the strict article scope is
  // insufficient; it cannot be promoted to edition evidence.
  assert.equal(parseResearchPage(nestedArticle,targetFor(book),'https://example.org/nested'),null);
  assert.equal(readResearchCandidate(nestedArticle,'https://example.org/nested')?.confidence,'candidate');
  const counted=parseResearchPage(reviewHtml.replace('Reacties</h2>','<span>Reacties</span> (12)</h2>'),targetFor(book),'https://example.org/count');
  assert.ok(counted?.researchText.includes('manege'));assert.ok(!counted.researchText.includes('Onverwant commentaar'));
  const sidebar='<h1>Boekverslag Ander boek door Testauteur</h1><article><p>Dit andere boek heeft een lange inhoudelijke beschrijving. Deze tekst mag nooit aan het aangevraagde boek worden gekoppeld.</p></article><aside><h2>Recensie Testboek door Testauteur</h2></aside>';
  assert.equal(parseResearchPage(sidebar,targetFor(book),'https://example.org/related'),null);
  const unrelatedFirst='<article><h1>Boekverslag Ander boek door Testauteur</h1><p>Dit is de inhoud van een ander boek. Deze beschrijving mag niet aan een gerelateerde link worden gekoppeld.</p></article><h2>Recensie Testboek door Testauteur</h2>';
  assert.equal(parseResearchPage(unrelatedFirst,targetFor(book),'https://example.org/other-article'),null);
  const inside='<article><h1>Boekverslag Testboek door Testauteur</h1><p>Een meisje gaat naar de manege en leert daar paardrijden. Ze heeft plezier met haar vriendin en geniet van de lessen.</p><h2>Reacties (12)</h2><p>Onverwant commentaar</p></article>';
  assert.ok(parseResearchPage(inside,targetFor(book),'https://example.org/inside')?.researchText.includes('manege'));
  assert.ok(!parseResearchPage(inside,targetFor(book),'https://example.org/inside').researchText.includes('Onverwant commentaar'));
  assert.equal(parseResearchPage(reviewHtml.replace('Testboek door','Testboek 2 door'),targetFor(book),'https://example.org/review'),null);
  assert.equal(parseBookPage(reviewHtml,targetFor(book),'https://example.org/review'),null);
  const wrongAuthor='<script type="application/ld+json">'+JSON.stringify({"@type":"Book",name:book.title,author:{name:'Andere Auteur'},isbn:book.metadataIsbn,description:'Dit boek heeft een beschrijving.'})+'</script>';
  assert.ok(parseBookPage(wrongAuthor,targetFor(book),'https://example.org/wrong'));
  assert.equal(parseResearchPage(wrongAuthor,targetFor(book),'https://example.org/wrong'),null);
  assert.equal(prepareEvidence(book,[page,{...page,sourceUrl:'https://duplicate.example/book'}]).length,1);
  const reviewEvidence=prepareEvidence(book,[review]);
  const character=proposals(book,reviewEvidence,{claims:[{type:'character',label:'Een meisje dat van paarden houdt',relevance:'central',sourceId:'s1',quote:'een meisje dat dol is op paarden'}]});
  assert.equal(character[0].scope,'work');assert.equal(character[0].sourceKind,'analysis');
  assert.equal(character[0].conceptId,null);assert.ok(!JSON.stringify(character).includes('een meisje dat dol is op paarden'));
  const ballet={title:'Betoverende balletverhalen',author:'Katja Reider',isbn:'9789044727524'};
  const decoratedHtml='<h1>Lezen is te gek! Betoverende balletverhalen 7+</h1><p>Katja Reider</p><h2>Omschrijving</h2><p>Een bundel verhalen over ballet en dans, bedoeld voor beginnende lezers.</p><p>ISBN: 9789044727524</p>';
  const decorated=parseResearchPage(decoratedHtml,ballet,'https://example.org/ballet');
  assert.equal(decorated?.confidence,'isbn');assert.equal(decorated?.title,ballet.title);
  assert.equal(parseResearchPage(decoratedHtml.replace('Katja Reider','Andere Auteur'),ballet,'https://example.org/ballet'),null);
  assert.equal(parseResearchPage(decoratedHtml.replace(' 7+',' 2'),ballet,'https://example.org/ballet'),null);
  assert.equal(parseResearchPage(decoratedHtml.replace('9789044727524','9789048846757'),ballet,'https://example.org/ballet'),null);
  // Synthetic HTML reproduces the visible heading/author structures of
  // the failed production sources; no actual source text is archived here.
  const pizza={title:'Pizzamaffia',author:'Khalid Boudou',isbn:'9789048849468'};
  const pizzaPage='<h1>Boekverslag Nederlands Pizzamaffia door Khalid Boudou (1e klas vwo)</h1><article><p>Een jongen werkt met zijn neef in een pizzeria. Na een ruzie ontstaat een tweede restaurant en de familie raakt verdeeld.</p></article>';
  assert.equal(parseResearchPage(pizzaPage,pizza,'https://example.org/verslag/1')?.scope,undefined);
  assert.equal(parseResearchPage(pizzaPage,pizza,'https://example.org/verslag/1')?.sourceKind,'analysis');
  assert.equal(parseResearchPage(pizzaPage.replace('Khalid Boudou','Andere Auteur'),pizza,'https://example.org/verslag/1'),null);
  assert.equal(parseResearchPage(pizzaPage.replace('Pizzamaffia door','Pizzamaffia 2 door'),pizza,'https://example.org/verslag/1'),null);
  const matilda={title:'Matilda',author:'Roald Dahl',isbn:'9780141311364'};
  const wiki='<h1>Matilda (novel)</h1><table><tr><th>Author</th><td>Roald Dahl</td></tr><tr><th>Pages</th><td>240</td></tr></table><h2>Plot</h2><p>A clever child is misunderstood at home. At school she finds a supportive teacher and confronts a cruel headmistress.</p><h2>Adaptations</h2><p>Do not use the film details here.</p>';
  const novel=parseResearchPage(wiki,matilda,'https://en.wikipedia.org/wiki/Matilda_(novel)');
  assert.equal(novel?.sourceKind,'analysis');assert.equal(novel.isbn,'');assert.equal(novel.pageCount,undefined);
  assert.ok(novel.researchText.includes('supportive teacher')&&!novel.researchText.includes('film details'));
  assert.equal(parseResearchPage(wiki.replace('(novel)','(film)'),matilda,'https://example.org/film'),null);
  assert.equal(parseResearchPage(wiki.replace('Roald Dahl','Another Author'),matilda,'https://example.org/wrong'),null);
  const reasons=[];
  assert.equal(parseResearchPage(wiki.replace(/<p>A clever child[\s\S]*?<\/p>/,''),matilda,'https://example.org/empty',r=>reasons.push(r)),null);
  assert.ok(reasons.includes('no_research_content'));
  const nijhuis={title:'Bas Nijhuis. Niet zeiken, voetballen!',author:'Eddy Ley, van der',isbn:'9789048846757'};
  const official='<h1>Het Boek</h1><h3>Het Boek van Bas Nijhuis:</h3><h1>Niet zeiken, voetballen!</h1><h3>Geschreven door Eddy van der Ley</h3><p>Een scheidsrechter vertelt in anekdotes over zijn werk, omgang met spelers, internationale wedstrijden en humor in de sport.</p><h3>Bestellen</h3><p>Niet overnemen.</p>';
  const sports=parseResearchPage(official,nijhuis,'https://example.org/het-boek');
  assert.equal(sports?.sourceKind,'analysis');assert.ok(sports.researchText.includes('anekdotes'));
  assert.equal(parseResearchPage(official.replace('Eddy van der Ley','Andere Auteur'),nijhuis,'https://example.org/het-boek'),null);
  const otherEdition='<script type="application/ld+json">'+JSON.stringify({'@type':'Book',name:'Matilda',author:{name:'Roald Dahl'},isbn:'9789026135187',numberOfPages:999,description:'Een slim meisje voelt zich thuis onbegrepen. Op school ontdekt ze dat haar juf haar helpt om haar talenten te ontwikkelen.'})+'</script>';
  const work=parseResearchPage(otherEdition,matilda,'https://example.org/other-edition');
  assert.equal(work?.isbn,'');assert.equal(work?.pageCount,undefined);assert.equal(work?.confidence,'title_author');
  const ranked=rankResearchCandidates([{title:'Pizzamaffia',url:'https://www.marktplaats.nl/l/boeken',snippets:[pizza.isbn]},
    {title:'Boekverslag Nederlands Pizzamaffia door Khalid Boudou (1e klas vwo)',url:'https://www.scholieren.com/verslag/1',snippets:[]}],pizza);
  assert.equal(ranked[0].url,'https://www.scholieren.com/verslag/1');
  const fetched=[];
  const target=targetFor(book);
  const attemptBudget={remaining:1,visited:new Set(),robots:new Map()};
  const badCandidates=[1,2,3].map(n=>({title:book.title,url:'https://example.org/bad'+n,description:book.author+' '+book.metadataIsbn}));
  const badFetch=async url=>{
    fetched.push(url);
    return url.endsWith('/robots.txt')?{status:404,body:''}:{status:200,body:'<html>not a matching book</html>',finalUrl:url};
  };
  const diagnostics=[];
  await discoverPages({pages:badCandidates},target,{fetchPage:badFetch,maxPages:1,attemptBudget,onDiagnostic:x=>diagnostics.push(x)});
  assert.equal(diagnostics[0].reason,'identity_or_content_mismatch');
  await discoverPages({pages:badCandidates},target,{fetchPage:badFetch,maxPages:1,attemptBudget});
  assert.equal(fetched.filter(x=>!x.endsWith('/robots.txt')).length,1,'failed pages consume the shared attempt budget');
  assert.equal(attemptBudget.remaining,0);
  const acrossQueries={remaining:2,visited:new Set(),robots:new Map()},repeated=[];
  const failedPage=async url=>{repeated.push(url);return url.endsWith('/robots.txt')?{status:404,body:''}:{status:404,body:''};};
  await discoverPages({pages:badCandidates.slice(0,1)},target,{fetchPage:failedPage,maxPages:1,attemptBudget:acrossQueries});
  await discoverPages({pages:badCandidates.slice(0,2)},target,{fetchPage:failedPage,maxPages:1,attemptBudget:acrossQueries});
  assert.equal(repeated.filter(x=>x===badCandidates[0].url).length,1);
  assert.equal(repeated.filter(x=>x.endsWith('/robots.txt')).length,1);
  assert.equal(acrossQueries.remaining,0);
  const intents=[];
  const outcome=await researchBook({book,maxQueries:2,searcher:{search:async(target,intent)=>{
    intents.push(intent);return {ok:true,provider:'mock',pages:[{url:'https://example.org/'+intent,title:book.title,description:'verzonnen informatie'}]};
  }},readPages:async(input,target)=>[{...page,sourceUrl:input.pages[0].url}],
    coordinator:{ask:async task=>{
      assert.ok(!task.input.includes('verzonnen informatie'));
      if(task.input.includes('"available"'))return {ok:true,value:task.validate({intent:'characters'})};
      return {ok:true,value:task.validate(claims),provider:'mock'};
    }}});
  assert.deepEqual(intents,['description','characters']);assert.equal(outcome.ok,true);
  assert.equal(outcome.claims[0].conceptId,'horses');assert.equal(outcome.sourceCount,1);
  assert.ok(!JSON.stringify(outcome).includes('verzonnen informatie'));
  const metrics=[{provider:'groq',status:'invalid_schema',reportedTokens:200}];
  const rejected=await researchBook({book,maxQueries:1,initialPages:[page],
    searcher:{search:async()=>({ok:true,pages:[],attempts:[]})},
    coordinator:{ask:async()=>({ok:false,metrics})}});
  assert.equal(rejected.status,'analysis_unavailable');
  assert.equal(rejected.sourceCount,1);
  assert.deepEqual(rejected.analysisMetrics,metrics);
  const fragmentResult=await researchBook({book,maxQueries:1,maxPages:1,
    searcher:{search:async()=>({ok:true,provider:'tavily',pages:[
      {title:book.title,url:'https://example.org/fragment',snippets:['Testauteur schrijft in Testboek over paarden. De kinderen gaan naar een manege en leren daar samen rijden.']},
      {title:'Andere boeken',url:'https://example.org/other',snippets:['Testboek staat ergens in een lijst maar deze tekst vertelt een heel ander verhaal.','Testauteur schrijft over een ander boek.']}
    ]})},readPages:async()=>[],
    onCheckpoint:async x=>{assert.ok(!JSON.stringify(x).includes('manege'));return true;},
    coordinator:{ask:async task=>{
      const sources=JSON.parse(task.input).sources;
      assert.equal(sources.length,2);assert.ok(sources.every(s=>s.sourceKind==='search_fragment'));
      const relevant=sources.find(s=>s.text.includes('manege')),unrelated=sources.find(s=>s!==relevant);
      const assessments=[{sourceId:relevant.id,match:'same_work',quality:'substantive',identityQuote:'Testauteur schrijft in Testboek'},
        {sourceId:unrelated.id,match:'other_work',quality:'unusable',identityQuote:''}];
      return {ok:true,value:task.validate(compactResponse({assessments,claims:[
        {type:'subject',label:'Paarden',relevance:'present',sourceId:relevant.id,quote:'over paarden'},
        {type:'subject',label:'Ander verhaal',relevance:'present',sourceId:unrelated.id,quote:'heel ander verhaal'}]}))};
    }}});
  assert.equal(fragmentResult.fragmentSourceCount,2);assert.equal(fragmentResult.claims.length,1);
  assert.equal(fragmentResult.claims[0].scope,'work');
  assert.equal(fragmentResult.claims[0].sourceKind,'search_fragment');
  assert.equal(fragmentResult.claims[0].reviewMode,'ai_synthesis');
  assert.ok(!JSON.stringify(fragmentResult).includes('manege'));
  // The second search may contain useful new information for a URL
  // whose original page was already attempted unsuccessfully.
  const repeatedUrl='https://example.org/repeated',pageReads=[];
  let searchCount=0;
  const repeatedExcerpt=await researchBook({book,maxQueries:2,maxPages:4,
    searcher:{search:async()=>({ok:true,provider:'tavily',pages:[{
      title:book.title,url:repeatedUrl,snippets:[++searchCount===1?'Een onbruikbaar fragment.':'Testauteur schrijft in Testboek over paarden. De kinderen gaan naar een manege en leren daar samen rijden.']
    }]})},
    readPages:async(input,target,options)=>discoverPages(input,target,{...options,fetchPage:async url=>{
      if(url.endsWith('/robots.txt'))return {status:404,body:''};
      pageReads.push(url);return {status:404,body:''};
    }}),
    coordinator:{ask:async task=>{
      if(task.purpose==='plan')return {ok:false};
      const sources=JSON.parse(task.input).sources;
      assert.equal(sources.length,1);
      assert.equal(sources[0].sourceKind,'search_fragment');
      return {ok:true,value:task.validate(compactResponse({assessments:[{sourceId:sources[0].id,match:'same_work',quality:'substantive',identityQuote:'Testauteur schrijft in Testboek'}],claims:[{type:'subject',label:'Paarden',relevance:'present',sourceId:sources[0].id,quote:'over paarden'}]}))};
    }}});
  assert.equal(searchCount,2);assert.deepEqual(pageReads,[repeatedUrl]);
  assert.equal(repeatedExcerpt.ok,true);assert.equal(repeatedExcerpt.fragmentSourceCount,1);
  assert.equal(repeatedExcerpt.claims[0].conceptId,'horses');
  // A page whose real title and author are ordinary divs (not H1 or
  // schema.org) and whose search result has a generic heading must be
  // read and evaluated by AI. A second source can add actual story detail.
  const oddUrl='https://example.org/article/odd',snippetUrl='https://example.net/info',foreignUrl='https://example.org/other-work';
  const oddHtml='<html><title>Leestips deze week</title><body><main><div>Testboek — Testauteur</div><div>Een meisje bezoekt met haar vriendin de manege en leert daar paardrijden. Ze oefenen voor een wedstrijd en helpen elkaar.</div><h2>Reacties (12)</h2><p>PRIVE_COMMENTAAR andere gebeurtenissen.</p></main></body></html>';
  assert.equal(parseResearchPage(oddHtml,target,oddUrl),null);
  const mixedLayout='<html><head><title>Boekenblog</title></head><body><main><div><span>Matilda</span> — <span>Roald Dahl</span></div><p>Een slim meisje voelt zich thuis onbegrepen. Op school ontmoet zij een vriendelijke lerares die haar talenten ziet en haar helpt. Zij verzet zich tegen een strenge directrice en ontdekt dat zij bijzondere krachten bezit.</p><div class="comments"><p>FOREIGN_COMMENT</p></div></main></body></html>';
  const mixed=readResearchCandidate(mixedLayout,'https://example.org/mixed-layout');
  assert.equal(mixed?.confidence,'candidate');
  assert.ok(mixed.researchText.includes('Matilda'));
  assert.ok(mixed.researchText.includes('Roald Dahl'));
  assert.ok(mixed.researchText.includes('vriendelijke lerares'));
  assert.ok(!mixed.researchText.includes('FOREIGN_COMMENT'));
  // A real-world layout can contain thousands of characters of introductory
  // boilerplate before the labelled story and character sections.
  const ad='Het lijkt er op dat je browser advertenties blokkeert. Scholieren.com kan alleen bestaan door inkomsten van advertenties.';
  const longIntro=Array.from({length:24},(_,i)=>'<p>Website introductie '+i+' '+('Algemene uitleg over de website. '.repeat(12))+'</p>').join('');
  const storyHtml='<main><h1>Testboek door Testauteur</h1><p>'+ad+'</p>'+longIntro+'<h2>Samenvatting</h2><p>Noor neemt de leiding over nadat haar broer vertrekt. Daardoor moet ze kiezen tussen haar school en het familiebedrijf.</p><h2>Personages</h2><p>Haar vriendin Lina helpt Noor met de moeilijke keuze.</p><h2>Reacties</h2><p>PRIVATE_COMMENT</p></main>';
  const substantive=readResearchCandidate(storyHtml,'https://example.org/long-intro');
  assert.ok(substantive.researchText.includes('Noor neemt de leiding over'));
  assert.ok(substantive.researchText.includes('familiebedrijf'));
  assert.ok(substantive.researchText.includes('vriendin Lina'));
  assert.ok(!substantive.researchText.includes('advertenties blokkeert'));
  assert.ok(!substantive.researchText.includes('PRIVATE_COMMENT'));
  const inlineStory='Noor neemt de leiding over nadat haar broer vertrekt. Daardoor moet ze kiezen tussen haar school en het familiebedrijf.';
  for(const [i,markup] of [
    '<p>Samenvatting: '+inlineStory+'</p>',
    '<h2>Samenvatting</h2><p>Samenvatting: '+inlineStory+'</p>',
    '<p><strong>Samenvatting:</strong> '+inlineStory+'</p>',
    '<h2>Samenvatting – '+inlineStory+'</h2>',
    '<p>Samenvatting - '+inlineStory+'</p>'
  ].entries()){
    const parsed=readResearchCandidate('<main><h1>Testboek door Testauteur</h1>'+markup+'</main>','https://example.org/inline-'+i);
    assert.ok(parsed?.researchText.includes(inlineStory),'inline section prose must survive even without a following paragraph');
  }
  const budgeted=prepareAnalysisEvidence(book,[substantive,...Array.from({length:5},(_,i)=>({...substantive,sourceUrl:'https://example.org/intro-'+i,researchText:'Andere bron '+i+' '+('Een uitgebreide passage uit het werk met concrete gebeurtenissen. '.repeat(45))}))],3800,true);
  assert.ok(budgeted.some(e=>e.text.includes('Noor neemt de leiding over')));
  const generic=readResearchCandidate(oddHtml,oddUrl);
  assert.equal(generic?.confidence,'candidate');assert.equal(generic?.sourceKind,'candidate_page');
  assert.ok(generic.researchText.includes('manege')&&generic.researchText.includes('Testauteur'));
  assert.ok(!generic.researchText.includes('PRIVE_COMMENTAAR'));
  assert.equal(pageMatchesTarget(target,{...generic,title:book.title,author:book.author,isbn:book.metadataIsbn,confidence:'isbn'}),false);
  const foreignHtml='<main><h1>Een ander boek</h1><p>Een andere auteur schrijft een boek over voetbalwedstrijden en sporters. Dit is niet het aangevraagde werk en mag niet worden gebruikt.</p></main>';
  const safeReads=[],candidateChecks=[],oneAnalysisDb={},oneAnalysisCalls=[];
  const oneAnalysis=createCoordinator({providers:[{...smallCfg,models:['openai/gpt-oss-120b']}],commit:async fn=>fn(oneAnalysisDb),now:()=>time,
    fetchImpl:async(_url,options)=>{
      const payload=JSON.parse(options.body);oneAnalysisCalls.push(payload);
      const sources=JSON.parse(payload.messages[1].content).sources;
      assert.deepEqual(payload.response_format,{type:'json_object'});
      assert.ok(payload.max_completion_tokens>=2800);
      const actual=sources.find(x=>x.text.includes('manege')),fragment=sources.find(x=>x.text.includes('vriendin wint'));
      const foreign=sources.find(x=>x.text.includes('voetbalwedstrijden'));
      assert.ok(actual&&fragment&&foreign);
      assert.equal(actual.sourceKind,'candidate_page');assert.equal(fragment.sourceKind,'search_fragment');
      assert.ok(!JSON.stringify(sources).includes('PRIVE_COMMENTAAR'));
      return new Response(JSON.stringify({usage:{total_tokens:1300},choices:[{finish_reason:'stop',message:{content:JSON.stringify(compactResponse({
        assessments:[
          {sourceId:actual.id,match:'same_work',quality:'substantive',identityQuote:'Testboek — Testauteur'},
          {sourceId:fragment.id,match:'same_work',quality:'limited',identityQuote:'Testboek van Testauteur'},
          {sourceId:foreign.id,match:'other_work',quality:'unusable',identityQuote:''}],
        claims:[
          {type:'summary',label:'Een meisje leert paardrijden met haar vriendin en oefent voor een wedstrijd. Haar vriendin wint uiteindelijk de wedstrijd.',relevance:'central',sourceId:actual.id,quote:'Een meisje bezoekt met haar vriendin de manege en leert daar paardrijden. Ze oefenen voor een wedstrijd',support:[{sourceId:fragment.id,quote:'haar vriendin wint uiteindelijk de wedstrijd'}]},
          {type:'subject',label:'Voetbal',relevance:'central',sourceId:foreign.id,quote:'voetbalwedstrijden',support:[]},
          {type:'summary',label:'Dit is een verzonnen samenvatting met een ongeldig aanvullend broncitaat.',relevance:'central',sourceId:actual.id,quote:'manege',support:[{sourceId:fragment.id,quote:'NIET IN BRON'}]}
        ]
      }))}}]}));
    }});
  const broad=await researchBook({book,maxQueries:1,maxPages:2,maxInputBytes:3800,
    searcher:{search:async(_target,intent)=>{
      assert.equal(intent,'description');
      return {ok:true,provider:'tavily',pages:[
        {title:'Leestips deze week',url:oddUrl,snippets:[]},
        {title:'Een ander boek',url:foreignUrl,snippets:[]},
        {title:'Testboek van Testauteur',url:snippetUrl,snippets:['In Testboek van Testauteur komt de wedstrijd terug: haar vriendin wint uiteindelijk de wedstrijd. De meisjes vieren dit samen.']}
      ]};
    }},
    readPages:async(input,target,options)=>discoverPages({pages:input.pages.filter(p=>p.url!==snippetUrl)},target,{...options,fetchPage:async url=>{
      safeReads.push(url);
      if(url.endsWith('/robots.txt'))return {status:404,body:''};
      return {status:200,body:url===oddUrl?oddHtml:foreignHtml,finalUrl:url};
    }}),
    onCheckpoint:async x=>{candidateChecks.push(x);assert.ok(!JSON.stringify(x).includes('manege'));return true;},coordinator:oneAnalysis});
  assert.equal(broad.ok,true);assert.equal(broad.claims.length,2);assert.equal(broad.claims[0].type,'summary');
  assert.equal(broad.claims[0].support.length,1);assert.equal(broad.claims[0].scope,'work');
  assert.equal(needsIndependentReview(broad.claims[0]),true);
  assert.equal(broad.candidatePageCount,2);assert.equal(broad.fragmentSourceCount,1);
  assert.ok(broad.sourceDiagnostics.some(x=>x.reason==='candidate_for_ai'));
  assert.equal(broad.analysisMetrics[0].validationCounts.excludedSourcesOnly,1);
  assert.equal(broad.analysisMetrics[0].validationCounts.synthesisProposed,2);
  assert.equal(oneAnalysisCalls.length,1);assert.ok(broad.analysisMetrics[0].reservedTokens<=8000);
  assert.equal(safeReads.filter(x=>!x.endsWith('/robots.txt')).length,2);
  assert.ok(candidateChecks.at(-1).candidateUrls.includes(oddUrl));
  assert.ok(!JSON.stringify(broad).includes('Ze oefenen voor een wedstrijd'));
  // Reproduce the protocol-10 production shape: six distinct, long
  // sources and one request, including an unrelated sequel. The response
  // is mocked, but the actual request contract and durable reservation are not.
  const sixPages=Array.from({length:6},(_,i)=>({
    confidence:'candidate',sourceKind:i<2?'candidate_page':'search_fragment',
    ...(i<2?{}:{searchProvider:'tavily'}),
    sourceUrl:'https://example.org/research/'+i,
    researchText:(i===5?'Testboek 2 — Testauteur. Het vervolg gaat over voetbal.':
      'Testboek — Testauteur. Bron '+i+': '+['Lilly bezoekt de manege met haar vriendin.','De vriendinnen oefenen voor een wedstrijd.','De vriendin wint de wedstrijd.','Het verhaal speelt zich af op de manege.','De meisjes helpen elkaar tijdens de lessen.'][i])
      +' '+('Aanvullende informatie met accenten en "aanhalingstekens". '.repeat(60))
  }));
  const sixDb={},sixCalls=[];
  const sixResult=await analyzeBook({book,pages:sixPages,maxInputBytes:3800,
    coordinator:createCoordinator({providers:[{...smallCfg,models:['openai/gpt-oss-120b']}],commit:async fn=>fn(sixDb),now:()=>time,
      fetchImpl:async(_url,options)=>{
        const payload=JSON.parse(options.body),input=JSON.parse(payload.messages[1].content),sources=input.sources;
        sixCalls.push(payload);
        assert.equal(sources.length,6);
        assert.ok(sources.every(src=>src.text.includes('Testauteur')));
        assert.deepEqual(payload.response_format,{type:'json_object'});
        assert.ok(payload.max_completion_tokens>=2800&&payload.max_completion_tokens<=4096);
        assert.ok(Buffer.byteLength(payload.messages[1].content,'utf8')<=3800);
        const ids=sources.map(src=>src.id);
        const answer={a:ids.map((id,i)=>[id,i===5?'other_work':'same_work',i===5?'unusable':'substantive',i===5?'Testboek 2':'Testboek — Testauteur']),
          c:[
            ['summary','central','Lilly bezoekt met haar vriendin de manege. Ze oefenen voor een wedstrijd die haar vriendin wint.',[[ids[0],'Lilly bezoekt de manege met haar vriendin.'],[ids[1],'De vriendinnen oefenen voor een wedstrijd.'],[ids[2],'De vriendin wint de wedstrijd.']]],
            ['character','central','Lilly bezoekt de manege.',[[ids[0],'Lilly bezoekt de manege']]],
            ['subject','important','Paarden',[[ids[0],'manege']]],
            ['setting','present','De manege',[[ids[3],'Het verhaal speelt zich af op de manege.']]],
            ['theme','important','Vriendschap',[[ids[4],'De meisjes helpen elkaar tijdens de lessen.']]],
            ['subject','central','Voetbal',[[ids[5],'voetbal']]],
            ['summary','central','Samenvatting',[[ids[0],'manege']]],
            ['subject','present','Onbekend',[[ids[0],'VERZONNEN CITAAT']]],
            ['malformed']
          ]};
        return new Response(JSON.stringify({usage:{total_tokens:2400,completion_tokens:1000,completion_tokens_details:{reasoning_tokens:80}},choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}));
      }})
  });
  assert.equal(sixResult.ok,true);assert.equal(sixCalls.length,1);
  assert.equal(sixResult.value.length,5);
  assert.equal(sixResult.value.find(x=>x.type==='summary').support.length,2);
  assert.equal(needsIndependentReview(sixResult.value[0]),true);
  assert.equal(sixResult.metrics[0].validationCounts.candidateOtherWork,1);
  assert.equal(sixResult.metrics[0].validationCounts.candidateClaimRejected,1);
  assert.equal(sixResult.metrics[0].validationCounts.invalidContent,1);
  assert.equal(sixResult.metrics[0].validationCounts.quoteMismatch,1);
  assert.equal(sixResult.metrics[0].validationCounts.invalidFields,1);
  assert.ok(sixResult.metrics[0].reservedTokens<=8000);
  assert.equal(sixDb.aiResearchQuota.groq.day.requests,1);
  assert.equal(sixResult.metrics[0].responseFormat,'json_object');
  assert.ok(!JSON.stringify(sixResult).includes('Aanvullende informatie'));
  // An incomplete compact envelope is not a successful empty result.
  const malformed=await analyzeBook({book,pages:sixPages,maxInputBytes:3800,coordinator:{ask:async task=>{
    const diagnostics={};assert.equal(task.validate({a:[]},diagnostics),null);assert.equal(diagnostics.invalidEnvelope,1);
    return {ok:false,status:'invalid_schema'};
  }}});
  assert.equal(malformed.ok,false);
  // Named objects and legacy positional rows share the same validation.
  // Formatting equivalents do not bypass evidence checks or approval.
  const mixedResponse=await analyzeBook({book,pages:sixPages,maxInputBytes:3800,coordinator:{ask:async task=>{
    const sources=JSON.parse(task.input).sources;
    const ids=sources.map(src=>src.id),counts={};
    assert.match(task.system,/"assessments":\[\{"sourceId":"s1"/);
    const value=task.validate({assessments:[
      {sourceId:1,match:' SAME_WORK ',quality:'SUBSTANTIVE',identityQuote:'Testboek — Testauteur'},
      {sourceId:ids[1],match:'same_work',quality:'limited',identityQuote:'Testboek — Testauteur'},
      {sourceId:ids[1],match:'other_work',quality:'unusable',identityQuote:''},
      {sourceId:ids[2],match:'invalid',quality:'limited'},
      {sourceId:ids[3],match:'same_work',quality:'invalid',identityQuote:'Testboek'},
      {sourceId:ids[5],match:'other_work',quality:'unusable',identityQuote:''},
      {sourceId:'s99',match:'same_work',quality:'limited'},null],
      claims:[
        {type:' Summary ',relevance:'CENTRAL',label:'Lilly bezoekt samen met haar vriendin de manege om paard te rijden.',sourceId:'S1',quote:'Lilly bezoekt de manege met haar vriendin.',sourceUrl:'https://example.org/false',status:'approved'},
        {type:'invalid',relevance:'central',label:'Fout',sourceId:ids[0],quote:'manege'},
        {type:'subject',relevance:'unknown',label:'Paarden',sourceId:ids[0],quote:'manege'},
        {type:'subject',relevance:'present',label:'',sourceId:ids[0],quote:'manege'},
        {type:'subject',relevance:'present',label:'Paarden',sourceId:ids[0]},
        {type:'subject',relevance:'present',label:'Paarden',quote:'manege'},
        {type:'subject',relevance:'present',label:'Voetbal',sourceId:ids[5],quote:'voetbal'},
        {type:'subject',relevance:'present',label:'Paarden',sourceId:ids[1],quote:'wedstrijd'},
        ['wrong'],['subject','present','Paarden','wrong']
      ]},counts);
    assert.equal(value.length,1);assert.equal(value[0].type,'summary');
    assert.equal(value[0].sourceUrl,sixPages[0].sourceUrl);assert.equal(value[0].status,'proposed');
    for(const key of ['invalidClaimType','invalidClaimRelevance','invalidClaimLabel','invalidClaimQuote','invalidClaimSourceId','invalidCitationShape','invalidAssessmentRow','candidateAssessmentDuplicate','candidateAssessmentInvalidMatch','candidateAssessmentInvalidQuality','candidateAssessmentUnknownSource','candidateAssessmentMissing','candidateOtherWork'])assert.equal(counts[key],1,key);
    assert.equal(counts.invalidFields,7);assert.equal(counts.invalidClaimRow,2);
    assert.equal(counts.candidateClaimRejected,2);
    return {ok:true,value};
  }}});
  assert.equal(mixedResponse.ok,true);
  // Protocol-12 production trace reproduced three quoteMismatch decisions.
  // Synthetic passages reproduce that exact punctuation pattern without
  // committing the private trace or copying its source text into the repo.
  const typographyEvidence=prepareEvidence(book,[
    {confidence:'candidate',sourceKind:'candidate_page',sourceUrl:'https://example.org/typography-a',
      researchText:'Testboek - Testauteur. Lina ziet een conflict over familie-eer. De twee families voeren een pizza-oorlog. Lina helpt haar vriendin.'},
    {confidence:'candidate',sourceKind:'search_fragment',searchProvider:'tavily',sourceUrl:'https://example.org/typography-b',
      researchText:'Testboek ‑ Testauteur. De familie‑eer speelt een grote rol. De ruzie eindigt na een gesprek.'},
  ]);
  assert.equal(typographyEvidence.length,2);
  const a=typographyEvidence[0].id,b=typographyEvidence[1].id;
  const typographyOutput={assessments:[
    {sourceId:a,match:'same_work',quality:'substantive',identityQuote:'Testboek ‑ Testauteur'},
    {sourceId:b,match:'same_work',quality:'substantive',identityQuote:'Testboek - Testauteur'}
  ],claims:[
    {type:'summary',relevance:'central',label:'Samenvatting van het verhaal',sourceId:a,quote:'De twee families voeren een pizza‑oorlog.'},
    {type:'theme',relevance:'important',label:'Familie-eer',sourceId:a,quote:'familie‑eer'},
    {type:'character',relevance:'central',label:'Lina helpt haar vriendin tijdens het conflict.',sourceId:a,quote:'Lina ziet een conflict over familie‑eer en helpt haar vriendin.'},
    {type:'conflict',relevance:'central',label:'Pizza-oorlog tussen families',sourceId:a,quote:'De twee families voeren een pizza‑oorlog.'},
    {type:'setting',relevance:'present',label:'Twee families',sourceId:a,quote:'De twee families'}
  ]};
  const typoCounts={},typoTrace={claims:[],assessments:[]};
  const {validateAnalysisOutput}=require('../book-research-knowledge');
  const typoResult=validateAnalysisOutput({book,evidence:typographyEvidence,compact:true,value:typographyOutput,diagnostics:typoCounts,trace:typoTrace});
  assert.equal(typoResult.length,3);
  assert.deepEqual(typoTrace.claims.map(x=>x.reasons[0]),['invalidContent','accepted','quoteMismatch','accepted','accepted']);
  assert.equal(typoCounts.quoteMismatch,1);assert.equal(typoCounts.candidateMatched,2);
  assert.equal(typoCounts.summaryRejected,1);
  // Both source and quote can use either hyphen; supplementary evidence
  // must still match a single continuous passage. En/em dash is not a hyphen.
  const goodSummary={type:'summary',relevance:'central',label:'Twee families raken in conflict over hun familie-eer. Na een gesprek eindigt de ruzie.',sourceId:a,
    quote:'De twee families voeren een pizza‐oorlog.',support:[{sourceId:b,quote:'De familie-eer speelt een grote rol. De ruzie eindigt na een gesprek.'}]};
  const supported=validateAnalysisOutput({book,evidence:typographyEvidence,compact:true,value:{assessments:typographyOutput.assessments,claims:[goodSummary]}});
  assert.equal(supported.length,1);assert.equal(supported[0].support.length,1);
  for(const falseQuote of ['pizza–oorlog','pizza—oorlog','pizzaoorlog','pizza - oorlog']){
    assert.equal(validateAnalysisOutput({book,evidence:typographyEvidence,compact:true,value:{assessments:typographyOutput.assessments,claims:[{...goodSummary,quote:falseQuote}]}}),null);
  }
  assert.equal(validateAnalysisOutput({book,evidence:typographyEvidence,compact:true,value:{assessments:typographyOutput.assessments,claims:[{...goodSummary,support:[{sourceId:b,quote:'familie-eer eindigt na een gesprek'}]}]}}),null);
  const actualPrompt=await analyzeBook({book,pages:sixPages,maxInputBytes:3800,coordinator:{ask:async task=>{
    const example=task.system.match(/Fictief voorbeeld \(niet kopiëren\): (.*?)\. label is de eigenlijke informatie/);
    assert.ok(example);
    const parsed=JSON.parse(example[1]);
    assert.ok(validClaimContent(parsed.claims[0]));
    assert.notEqual(parsed.claims[0].label,parsed.claims[0].quote);
    assert.match(task.system,/other_work alleen bij bewijs van ander werk of vervolg/);
    assert.match(task.system,/aaneengesloten fragment/);
    assert.ok(task.maxOutputTokens>=2800);
    return {ok:false,status:'test_only'};
  }}});
  assert.equal(actualPrompt.ok,false);
  // Protocol 14: a full book card without literal citations, including
  // combined sources, text-only drafts, malformed references, field aliases
  // and a sequel explicitly excluded by the model.
  const cardDb={},cardCalls=[];
  const cardResult=await analyzeBook({book,pages:sixPages,maxInputBytes:3800,synthesis:true,
    coordinator:createCoordinator({providers:[{...smallCfg,models:['openai/gpt-oss-120b']}],commit:async fn=>fn(cardDb),now:()=>time,
      fetchImpl:async(_url,options)=>{
        const payload=JSON.parse(options.body),input=JSON.parse(payload.messages[1].content);
        cardCalls.push(payload);
        assert.deepEqual(payload.response_format,{type:'json_object'});
        assert.match(payload.messages[0].content,/geen letterlijke citaten nodig/);
        assert.equal(payload.reasoning_effort,'medium');
        assert.match(payload.messages[0].content,/samenvatting en personages overeenstemmen/);
        assert.match(payload.messages[0].content,/klas van een verslagmaker is geen leesniveau/);
        assert.match(payload.messages[0].content,/een motief vraagt herhaling/);
        assert.match(payload.messages[0].content,/Geen editiegegevens, ook niet als kernfeit/);
        assert.match(payload.messages[0].content,/Laat onbekende velden leeg/);
        assert.ok(payload.max_completion_tokens>=2800);
        const ids=input.sources.map(src=>src.id);
        return new Response(JSON.stringify({usage:{total_tokens:2000},choices:[{finish_reason:'stop',message:{content:JSON.stringify({
          bookCard:{
            summary:{text:'Lilly bezoekt met haar vriendin de manege. Ze oefenen samen voor een wedstrijd die haar vriendin wint.',sources:[ids[0],ids[1],ids[2]]},
            personages:[{text:'Lilly oefent met haar vriendin.',sources:[ids[0],ids[1]],sourceUrl:'https://evil.example/false'}],
            themes:[{text:'Vriendschap',sources:[ids[4]],relevance:'central'}],
            keywords:['Paarden',{text:'Wedstrijd',sources:[ids[1],'s99']}],
            setting:[{text:'De manege',sources:[ids[3]],uncertain:true}],
            excludedSources:[ids[5]],
            conflict:[{text:'Voetbal in een ander boek',sources:[ids[5]]}],
            extra:{text:'Een aanvullende inhoudelijke opmerking.',sources:[ids[0]]},
            pageCount:{text:'999',sources:[ids[0]]}
          },excludedSources:[]
        })}}]}));
      }})
  });
  assert.equal(cardResult.ok,true);assert.equal(cardCalls.length,1);
  assert.equal(cardResult.value.length,7);
  const cardSummary=cardResult.value.find(c=>c.type==='summary');
  assert.equal(cardSummary.support.length,2);assert.equal(cardSummary.quoteHash,null);
  assert.equal(cardSummary.reviewMode,'ai_synthesis');assert.equal(cardSummary.evidenceStatus,'linked');
  assert.ok(cardResult.value.every(c=>needsIndependentReview(c)&&c.status==='proposed'));
  assert.ok(cardResult.value.some(c=>c.label==='Paarden'&&c.evidenceStatus==='unlinked'&&c.uncertain));
  assert.ok(cardResult.value.some(c=>c.label==='Wedstrijd'&&c.evidenceStatus==='partial'));
  assert.ok(cardResult.value.some(c=>c.type==='character'&&c.support.length===1));
  assert.ok(cardResult.value.some(c=>c.fieldUnmapped&&c.type==='key_fact'));
  assert.ok(cardResult.value.some(c=>c.type==='setting'&&c.uncertain));
  assert.ok(!JSON.stringify(cardResult.value).includes('evil.example'));
  assert.ok(!cardResult.value.some(c=>c.label==='999'||c.label.includes('Voetbal')));
  assert.equal(cardResult.metrics[0].validationCounts.excludedSourcesOnly,1);
  assert.equal(cardResult.metrics[0].validationCounts.editionFieldIgnored,1);
  assert.equal(cardResult.metrics[0].validationCounts.draftWithoutSources,1);
  assert.equal(cardResult.metrics[0].validationCounts.draftPartialSources,1);
  assert.ok(cardResult.metrics[0].reservedTokens<=8000);
  assert.equal(cardResult.metrics[0].reasoningEffort,'medium');
  // Production PR472: four characters with name/role/description and
  // two description-only fields were lost before editorial review.
  // Synthetic content reproduces the shapes, not the private trace.
  const sourceIds=typographyEvidence.map(s=>s.id);
  const proseCard={bookCard:{
    summary:{text:'Lina en haar broer werken in de manege en ontmoeten daar twee nieuwe vrienden.',sources:sourceIds},
    character:[
      {name:'Lina',role:'hoofdpersoon',description:'Verzorgt de paarden.',sources:sourceIds},
      {name:'Sam',role:'broer',description:'Samen met zijn broer helpt hij bij de manege.',sources:[sourceIds[0]]},
      {name:'Noor',role:'vriendin',description:'Oefent voor een wedstrijd.',sources:[sourceIds[1]],uncertain:true},
      {name:'Jules',role:'tegenstander',description:'Wil de wedstrijd winnen.',sources:[sourceIds[1]]}
    ],
    setting:{description:'De manege aan de rand van het dorp.',sources:sourceIds,uncertain:true},
    conflict:{description:'De vrienden verschillen van mening over de wedstrijd.',sources:[sourceIds[0]]},
    theme:{text:'Vriendschap',description:'De vrienden helpen elkaar tijdens de wedstrijd.',sources:[sourceIds[1]]}
  }};
  const proseDiagnostics={},proseTrace={claims:[],assessments:[]};
  const prose=validateAnalysisOutput({book,evidence:typographyEvidence,synthesis:true,value:proseCard,diagnostics:proseDiagnostics,trace:proseTrace});
  assert.equal(prose.length,8);assert.equal(proseDiagnostics.invalidContent,undefined);
  assert.deepEqual(prose.filter(c=>c.type==='character').map(c=>c.label),[
    'Lina, hoofdpersoon: Verzorgt de paarden.',
    'Sam: Samen met zijn broer helpt hij bij de manege.',
    'Noor, vriendin: Oefent voor een wedstrijd.',
    'Jules, tegenstander: Wil de wedstrijd winnen.'
  ]);
  assert.equal(prose[1].support[0].sourceUrl,typographyEvidence[1].url);
  assert.equal(prose[3].uncertain,true);assert.equal(prose[5].uncertain,true);
  assert.equal(prose[5].label,proseCard.bookCard.setting.description);
  assert.equal(prose[6].label,proseCard.bookCard.conflict.description);
  const friendship=prose[7];
  assert.equal(friendship.label,'Vriendschap');
  assert.equal(friendship.conceptId,conceptFor('Vriendschap').id);
  assert.equal(friendship.description,proseCard.bookCard.theme.description);
  const {reviewBook,approvedAdvisorTraits,researchTopicProjection}=require('../book-research-knowledge');
  const approvedDb={aiBookResearch:{knowledge:{[require('node:crypto').createHash('sha256').update(JSON.stringify(friendship.identity)).digest('hex')]:{identity:friendship.identity,claims:[{...friendship,status:'approved'}]}}}};
  assert.ok(researchTopicProjection(approvedDb,book).some(c=>c.id===friendship.conceptId));
  assert.ok(new Map(approvedAdvisorTraits(approvedDb,book)).has('friendship'));
  const reviewResult=await reviewBook({book,evidence:typographyEvidence,analysis:{value:prose},
    coordinator:{ask:async task=>{
      const input=JSON.parse(task.input);
      assert.equal(input.draft.length,8);
      assert.equal(input.draft[1].text,prose[1].label);
      assert.deepEqual(input.draft[1].sources,sourceIds);
      assert.equal(input.draft[3].uncertain,true);
      assert.equal(input.draft[5].type,'setting');assert.equal(input.draft[6].type,'conflict');
      assert.equal(input.draft[2].text,prose[2].label);
      assert.equal(input.draft[7].text,'Vriendschap');
      assert.equal(input.draft[7].description,friendship.description);
      return {ok:true,value:task.validate({decisions:input.draft.map(c=>({id:c.id,action:'keep'})),additions:[]})};
    }}});
  assert.deepEqual(reviewResult.value.claims,prose);
  const updatedReview=await reviewBook({book,evidence:typographyEvidence,analysis:{value:prose},coordinator:{ask:async task=>({ok:true,value:task.validate({decisions:prose.map((c,id)=>id===7?{id,action:'replace',replacement:{type:c.type,text:c.label,description:'De vrienden steunen elkaar.',sources:[sourceIds[1]]}}:{id,action:'keep'}),additions:[]})})}});
  assert.equal(updatedReview.value.claims[7].conceptId,friendship.conceptId);
  assert.equal(updatedReview.value.claims[7].description,'De vrienden steunen elkaar.');
  const partialReview=await reviewBook({book,evidence:typographyEvidence,analysis:{value:prose},coordinator:{ask:async task=>({ok:true,value:task.validate({decisions:[{id:0,action:'keep'},{id:1,action:'replace',replacement:{type:'character',text:'Lina verzorgt paarden.',sources:[]}},{id:2,action:'remove',sources:[sourceIds[0]]}],additions:[{type:'fact',text:'De vrienden trainen voor een wedstrijd.',sources:[sourceIds[0]],relevance:'medium'},{type:'fact',text:'De uitgever van het boek is Moon.',sources:[sourceIds[0]]}]},{})})}});
  assert.equal(partialReview.value.partial,true);
  assert.equal(partialReview.value.claims.length,10);
  assert.ok(partialReview.value.claims.some(c=>c.label==='Lina verzorgt paarden.'&&c.uncertain&&c.evidenceStatus==='unlinked'));
  assert.equal(partialReview.value.claims[1].label,prose[1].label);
  assert.equal(partialReview.value.claims[1].uncertain,true);
  assert.equal(partialReview.value.claims[2].uncertain,true);
  assert.equal(partialReview.value.decisions.find(d=>d.id===2).requestedAction,'remove');
  assert.equal(partialReview.value.claims.at(-1).type,'key_fact');
  // A Cloudflare review gets more time without changing reservations or the
  // deadline for the writer. A mocked response needs no provider traffic.
  const timingDb={},timingBodies=[];
  const timingCoordinator=createCoordinator({providers:[cf],commit:async fn=>fn(timingDb),now:()=>time,fetchImpl:async(_url,options)=>{
    const payload=JSON.parse(options.body);timingBodies.push(payload);
    return new Response(JSON.stringify({usage:{total_tokens:30},choices:[{message:{content:payload.chat_template_kwargs?'```json\n{"ok":true}\n```':'{"ok":true}'}}]}));
  }});
  const timedReview=await timingCoordinator.ask({purpose:'review',system:'test',input:'public metadata',validate:x=>x.ok?x:null});
  const timedAnalysis=await timingCoordinator.ask({purpose:'analysis',system:'test',input:'public metadata',validate:x=>x.ok?x:null});
  assert.equal(timedReview.ok,true);assert.equal(timedAnalysis.ok,true);
  assert.deepEqual(timingBodies[0].chat_template_kwargs,{enable_thinking:false});
  assert.equal(timingBodies[1].chat_template_kwargs,undefined);
  assert.equal(timedReview.metrics[0].validationCounts.jsonFenceRemoved,1);
  assert.equal(timedReview.metrics[0].timeoutMs,60000);
  assert.equal(timedAnalysis.metrics[0].timeoutMs,20000);
  assert.equal(timedReview.metrics[0].headersMs,0);
  assert.equal(timedReview.metrics[0].reservedUnits,timedAnalysis.metrics[0].reservedUnits);
  assert.equal(timingDb.aiResearchQuota.cloudflare.day.requests,2);
  const provisional=prepareEvidence(book,[generic]);
  const unassessed={claims:[{type:'subject',label:'Paarden',relevance:'central',sourceId:'s1',quote:'manege'}]};
  assert.equal(proposals(book,provisional,unassessed),null);
  assert.equal(proposals(book,provisional,{...unassessed,assessments:[{sourceId:'s1',match:'same_work',quality:'substantive',identityQuote:'verzonnen identiteit'}]}),null);
  assert.equal(proposals(book,provisional,{...unassessed,assessments:[{sourceId:'s1',match:'uncertain',quality:'limited',identityQuote:'Testboek'}]}),null);
  const strictComment=wiki.replace('<h2>Plot</h2>','<p>A clever child makes a friend at school and learns to use her talents to help a teacher in need.</p><h2>Reacties (12)</h2><h3>Samenvatting</h3>').replace('A clever child is misunderstood at home. At school she finds a supportive teacher and confronts a cruel headmistress.','FOREIGN_COMMENT unrelated reader response that should never be part of the book.');
  assert.ok(!parseResearchPage(strictComment,matilda,'https://example.org/comment')?.researchText.includes('FOREIGN_COMMENT'));
  const visitedQueries=[],shares=[],attemptedPages=[];
  const allocation=await researchBook({book,maxQueries:2,maxPages:4,cachedSources:[page],
    searcher:{search:async(_target,intent)=>{visitedQueries.push(intent);return {ok:true,provider:'tavily',pages:[1,2,3,4].map(n=>({title:book.title,url:'https://example.org/'+intent+'/'+n,snippets:[]}))};}},
    readPages:async(input,target,options)=>{
      shares.push(options.attemptBudget.remaining);
      return discoverPages(input,target,{...options,fetchPage:async url=>{
        if(url.endsWith('/robots.txt'))return {status:404,body:''};
        attemptedPages.push(url);return {status:404,body:''};
      }});
    },coordinator:{ask:async task=>task.purpose==='plan'?{ok:false}:{ok:true,value:task.validate(claims)}}});
  assert.equal(visitedQueries.length,2);assert.deepEqual(shares,[2,2]);assert.equal(attemptedPages.length,4);
  assert.equal(allocation.sourceDiagnostics.filter(d=>d.stage==='page').length,4);
  assert.equal(allocation.sourceCount,1);
  console.log('book AI coordinator and knowledge tests passed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
