'use strict';
const assert=require('node:assert/strict');
const {createResearchService,readResearchConfig,approvedKnowledge,bookRevision,enqueue,claimJob,reserveForJob,reservePageAttempt,recordCheckpoint,finishJob}=require('../book-ai-research-service');
const limits={requestsPerMinute:20,requestsPerDay:40,requestsPerMonth:60,tokensPerMinute:100000,tokensPerDay:200000,tokensPerMonth:500000};
const ai={id:'groq',enabled:true,freeOnlyVerified:true,quotaAccount:'a',apiKey:'mock-ai',models:['mock'],limits};
const search={id:'tavily',enabled:true,freeOnlyVerified:true,quotaAccount:'s',apiKey:'mock-search',maxUnitsPerCall:1,limits};
const settings={enabled:true,ai:[ai],search:[search]};
const book={id:'book',title:'Testboek',author:'Testauteur',metadataIsbn:'9789048846757',barcode:'PRIVATE-COPY',manualThemes:['Vriendschap'],loans:['private-learner']};
const actor='admin';const now=Date.UTC(2026,11,3,12);
const body={bookId:book.id,revision:bookRevision(book),confirm:true,limits:{maxQueries:2,maxPages:3,maxAiRequests:1,maxSearchRequests:2}};
const database=()=>({books:[structuredClone(book)],users:[{id:actor,role:'admin',active:true},{id:'teacher',role:'teacher'}]});
async function main(){
  assert.equal(readResearchConfig({}).enabled,false);
  const env={BOEKENBAAI_AI_RESEARCH_ENABLED:'true',BOEKENBAAI_AI_RESEARCH_CONFIG:JSON.stringify({ai:[{...ai,apiKey:'ignored'}],search:[search]})};
  assert.equal(readResearchConfig(env).enabled,false);
  const configuredEnv={...env,BOEKENBAAI_GROQ_API_KEY:'secret',BOEKENBAAI_TAVILY_API_KEY:'secret'};
  assert.equal(readResearchConfig(configuredEnv).enabled,true);
  assert.equal(readResearchConfig(configuredEnv).analysisInputBytes,24000);
  const configJson=JSON.parse(env.BOEKENBAAI_AI_RESEARCH_CONFIG);
  assert.equal(readResearchConfig({...configuredEnv,BOEKENBAAI_AI_RESEARCH_CONFIG:JSON.stringify({...configJson,analysisInputBytes:3800})}).analysisInputBytes,3800);
  assert.equal(readResearchConfig({...configuredEnv,BOEKENBAAI_AI_RESEARCH_CONFIG:JSON.stringify({...configJson,analysisInputBytes:999999})}).enabled,false);
  let db=database();const calls=[];
  const service=createResearchService({settings,loadDb:()=>db,commit:async fn=>fn(db),now:()=>now,autoSchedule:false,
    fetchImpl:async(url,options)=>{
      const payload=JSON.parse(options.body);calls.push(url);
      assert.ok(!options.body.includes('PRIVATE-COPY')&&!options.body.includes('private-learner'));
      if(url.includes('tavily')){
        assert.equal(db.aiBookResearch.jobs[0].used.search,calls.filter(x=>x.includes('tavily')).length);
        return new Response(JSON.stringify({usage:{credits:1},results:[{title:book.title,url:'https://example.org/book'+calls.length,content:'unverified'}]}));
      }
      assert.equal(db.aiBookResearch.jobs[0].used.ai,1);
      assert.ok(!options.body.includes('unverified'));
      const claims={claims:[{type:'subject',label:'Paarden',relevance:'central',sourceId:'s1',quote:'paarden'}]};
      return new Response(JSON.stringify({usage:{total_tokens:40},choices:[{message:{content:JSON.stringify(claims)}}]}));
    },readPages:async(input,target)=>[{title:target.title,author:target.author,isbn:target.isbn,confidence:'isbn',
      sourceUrl:input.pages[0].url,description:'Het verhaal gaat over paarden en vriendschap.',tags:['Horses']}]});
  assert.equal((await service.start(body,'teacher')).status,'forbidden');
  assert.equal((await service.start({...body,revision:'wrong'},actor)).status,'stale_book');
  assert.equal((await service.start(body,actor)).ok,true);
  assert.equal((await service.start(body,actor)).status,'busy');
  assert.equal(calls.length,0);
  assert.equal((await service.runOnce()).state,'review');
  assert.equal(calls.filter(x=>x.includes('groq')).length,1);assert.equal(calls.filter(x=>x.includes('tavily')).length,2);
  const status=service.status(),job=status.jobs[0];
  assert.equal(job.state,'review');assert.equal(job.result.claims.length,1);
  assert.ok(!JSON.stringify(status).includes('mock-ai'));assert.ok(!JSON.stringify(status).includes('private-learner'));
  assert.ok(!JSON.stringify(db.aiBookResearch).includes('Het verhaal gaat over'));
  // Search-fragment proposals require explicit independent confirmation.
  const fragDb=structuredClone(db),fragJob=fragDb.aiBookResearch.jobs[0];
  fragJob.result.claims[0].sourceKind='search_fragment';
  const fragService=createResearchService({settings,loadDb:()=>fragDb,commit:async fn=>fn(fragDb),now:()=>now,autoSchedule:false});
  const fragView=fragService.status().jobs[0];
  const fragApproval={jobId:fragView.id,revision:fragView.reviewRevision,claimIds:[fragView.result.claims[0].id],confirm:true};
  assert.equal((await fragService.approveClaims(fragApproval,actor)).status,'fragment_confirmation_required');
  assert.equal(approvedKnowledge(fragDb,fragDb.books[0]).length,0);
  assert.equal((await fragService.approveClaims({...fragApproval,confirmFragments:true},actor)).ok,true);
  assert.equal(approvedKnowledge(fragDb,fragDb.books[0])[0].sourceKind,'search_fragment');
  for(const kind of ['primary','support']){
    const candidateDb=structuredClone(db),candidateJob=candidateDb.aiBookResearch.jobs[0],candidateClaim=candidateJob.result.claims[0];
    const candidateSource={sourceKind:'candidate_page',sourceUrl:'https://example.org/article',scope:'work',sourceAssessment:'substantive',sourceHash:'source',quoteHash:'quote'};
    if(kind==='primary')Object.assign(candidateClaim,candidateSource);
    else Object.assign(candidateClaim,{type:'summary',label:'Een meisje leert op de manege paardrijden en doet samen met haar vriendin mee aan een wedstrijd.',conceptId:null,support:[candidateSource]});
    const candidateService=createResearchService({settings,loadDb:()=>candidateDb,commit:async fn=>fn(candidateDb),now:()=>now,autoSchedule:false});
    const candidateView=candidateService.status().jobs[0],approval={jobId:candidateView.id,revision:candidateView.reviewRevision,claimIds:[candidateClaim.id],confirm:true};
    assert.equal((await candidateService.approveClaims(approval,actor)).status,'fragment_confirmation_required');
    assert.equal((await candidateService.approveClaims({...approval,confirmFragments:true},actor)).ok,true);
  }
  assert.equal((await service.approveClaims({jobId:job.id,revision:'bad',claimIds:[job.result.claims[0].id],confirm:true},actor)).status,'stale_review');
  assert.equal((await service.approveClaims({jobId:job.id,revision:job.reviewRevision,claimIds:[job.result.claims[0].id],confirm:true,confirmFragments:true},actor)).ok,true);
  assert.deepEqual(db.books[0].manualThemes,['Vriendschap']);
  db=JSON.parse(JSON.stringify(db));assert.equal(approvedKnowledge(db,db.books[0])[0].status,'approved');
  const {approvedAdvisorTraits,researchTopicProjection,researchTopicMatches}=require('../book-research-knowledge');
  const {groupBooks}=require('../student-choice-recommendations');
  const {traitsForBook,profilesForWorks}=require('../student-choice-dialogue');
  const traits=new Map(approvedAdvisorTraits(db,db.books[0]));
  assert.equal(traits.get('horses'),3);assert.equal(traits.get('animals'),3);
  assert.equal(traits.has('horseRiding'),false);
  assert.equal(traits.has('sport'),false,'a horse is not necessarily a sporting theme');
  const publicTopics=researchTopicProjection(db,db.books[0]);
  assert.deepEqual(publicTopics,[{id:'horses',label:'Paarden',type:'subject',relevance:'central'}]);
  assert.equal(researchTopicMatches(publicTopics,'Horses'),true);
  assert.equal(researchTopicMatches(publicTopics,'Dieren'),true);
  assert.equal(researchTopicMatches(publicTopics,'Paardrijden'),false);
  assert.deepEqual(researchTopicProjection(db,{...db.books[0],catalogHidden:true}),[]);
  assert.deepEqual(researchTopicProjection(db,{...db.books[0],personalLoanOnly:true}),[]);
  assert.deepEqual(researchTopicProjection(db,{...db.books[0],metadataIsbn:'9789048863228'}),[]);
  assert.ok(!JSON.stringify(publicTopics).includes('example.org'));
  const works=groupBooks(db),profile=profilesForWorks(works).get(works[0].key);
  assert.equal(profile.get('horses'),3);
  assert.deepEqual(db.books[0].manualThemes,['Vriendschap']);
  // Exercise the real service, provider request, local normalization,
  // durable result and independent approval, not just a mocked proposals call.
  let combinedDb=database();const combinedCalls=[];
  const combinedSettings={...settings,analysisInputBytes:3800,ai:[{...ai,models:['openai/gpt-oss-120b'],limits:{...limits,tokensPerMinute:8000}}]};
  const story='Testboek — Testauteur. Lina gaat met haar vriendin naar de manege en leert daar paardrijden. Ze oefenen samen voor de wedstrijd. Niet opslaan: BRONTEKST_MARKER.';
  const combinedService=createResearchService({settings:combinedSettings,loadDb:()=>combinedDb,commit:async fn=>fn(combinedDb),now:()=>now,autoSchedule:false,
    fetchImpl:async(url,options)=>{
      const payload=JSON.parse(options.body);combinedCalls.push(url);
      if(url.includes('tavily'))return new Response(JSON.stringify({usage:{credits:1},results:[{title:book.title,url:'https://example.org/combined',content:story}]}));
      assert.deepEqual(payload.response_format,{type:'json_object'});
      assert.equal(payload.reasoning_effort,'medium');
      assert.ok(payload.max_completion_tokens>=2800);
      const input=JSON.parse(payload.messages[1].content),source=input.sources.find(x=>x.text.includes('Lina gaat'));
      assert.ok(source);
      return new Response(JSON.stringify({usage:{total_tokens:1100,completion_tokens:400},choices:[{finish_reason:'stop',message:{content:JSON.stringify({
        bookCard:{summary:{text:'Lina leert met haar vriendin paardrijden en samen oefenen ze voor een wedstrijd.',sources:[source.id]},
          subject:[{text:'Paarden',sources:[source.id]},{text:'Onzeker onderwerp',sources:['s99']}]}
      })}}]}));
    },readPages:async()=>[]});
  const combinedBody={...body,debug:true,limits:{...body.limits,maxQueries:1,maxSearchRequests:1,maxPages:1}};
  assert.equal((await combinedService.start(combinedBody,actor)).ok,true);
  assert.equal((await combinedService.runOnce()).state,'review');
  assert.equal(combinedCalls.length,2);
  let combinedJob=combinedService.status().jobs[0];
  assert.equal(combinedJob.result.claims.length,3);
  assert.equal(combinedJob.result.claims[0].type,'summary');
  assert.equal(combinedJob.result.claims[0].sourceUrl,'https://example.org/combined');
  assert.equal(combinedJob.result.analysisMetrics[0].validationCounts.draftWithoutSources,1);
  assert.equal(combinedJob.result.analysisMetrics[0].validationCounts.synthesisProposed,3);
  assert.equal(combinedJob.result.claims[2].evidenceStatus,'unlinked');
  assert.ok(combinedJob.result.analysisMetrics[0].reservedTokens<=8000);
  assert.equal(approvedKnowledge(combinedDb,combinedDb.books[0]).length,0);
  assert.ok(!JSON.stringify(combinedDb.aiBookResearch).includes('BRONTEKST_MARKER'));
  assert.ok(!JSON.stringify(combinedService.status(actor)).includes('BRONTEKST_MARKER'));
  // Protocol 16: two independent model calls, the identical original corpus,
  // explicit correction and addition, and a safe fallback on a malformed review.
  const secondAI={...ai,id:'gemini',quotaAccount:'editor',apiKey:'mock-editor',models:['editor-model']};
  const dualSettings={...combinedSettings,ai:[...combinedSettings.ai,secondAI],reviewer:{provider:'gemini',model:'editor-model'}};
  // Debug with two calls is only admitted for a configured independent reviewer.
  const guardedDebug={...combinedBody,limits:{...combinedBody.limits,maxAiRequests:2}};
  for(const [guardSettings,guardLimits] of [[combinedSettings,{}],[dualSettings,{maxAiRequests:3}],[dualSettings,{maxCoverCandidates:1}],[dualSettings,{maxIsbnLookups:1}],[{...dualSettings,autoKnowledge:true},{}]]){
    const guardDb=database();
    const guardService=createResearchService({settings:guardSettings,loadDb:()=>guardDb,commit:async fn=>fn(guardDb),now:()=>now,autoSchedule:false});
    assert.equal((await guardService.start({...guardedDebug,limits:{...guardedDebug.limits,...guardLimits}},actor)).status,'debug_requires_single_manual_trial');
    guardService.stop();
  }
  for(const mode of ['correct','invalid','limited']){
    let dualDb=database();const dualCalls=[];let writerInput;
    const dualService=createResearchService({settings:dualSettings,loadDb:()=>dualDb,commit:async fn=>fn(dualDb),now:()=>now,autoSchedule:false,
      fetchImpl:async(url,options)=>{
        const payload=JSON.parse(options.body);dualCalls.push(url);
        assert.ok(!options.body.includes('PRIVATE-COPY')&&!options.body.includes('private-learner'));
        if(url.includes('tavily'))return new Response(JSON.stringify({usage:{credits:1},results:[{title:book.title,url:'https://example.org/dual',content:story}]}));
        const input=JSON.parse(payload.messages[1].content);
        const respond=content=>new Response(JSON.stringify({usage:{total_tokens:1100},choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}]}));
        if(url.includes('groq')){
          writerInput=input;
          const source=input.sources[0].id;
          assert.equal(payload.model,'openai/gpt-oss-120b');
          assert.equal(dualDb.aiBookResearch.jobs[0].used.ai,1);
          return respond({bookCard:{summary:{text:'Lina en haar vriendin zijn rivalen tijdens de paardrijwedstrijd.',sources:[source]},
            subject:{text:'Paarden',sources:[source]},reading_level:{text:'Leerjaar vier',sources:[source]}}});
        }
        assert.ok(url.includes('generativelanguage.googleapis.com'));
        assert.equal(payload.model,'editor-model');
        assert.equal(dualDb.aiBookResearch.jobs[0].used.ai,2);
        assert.deepEqual(input.sources,writerInput.sources);
        assert.equal(input.draft.length,3);
        assert.ok(input.draft[0].text.includes('rivalen'));
        const source=input.sources[0].id;
        const decisions=[{id:0,action:'replace',replacement:{type:'summary',text:'Lina en haar vriendin oefenen samen voor de paardrijwedstrijd.',sources:[source]}},
          {id:1,action:'keep'},{id:2,action:'uncertain'}];
        if(mode==='invalid')decisions.pop();
        return respond({decisions,additions:[{type:'activity',text:'Paardrijden',sources:[source]}]});
      },readPages:async()=>[]});
    const dualBody={...combinedBody,limits:{...combinedBody.limits,maxAiRequests:mode==='limited'?1:2}};
    assert.equal((await dualService.start(dualBody,actor)).ok,true);
    assert.equal((await dualService.runOnce()).state,'review');
    const dualJob=dualService.status(actor).jobs[0],result=dualJob.result;
    assert.equal(dualCalls.filter(x=>x.includes('tavily')).length,1);
    assert.equal(dualJob.used.ai,mode==='limited'?1:2);
    assert.equal(dualCalls.filter(x=>x.includes('generativelanguage')).length,mode==='limited'?0:1);
    assert.equal(approvedKnowledge(dualDb,dualDb.books[0]).length,0);
    assert.ok(!JSON.stringify(dualDb.aiBookResearch).includes('BRONTEKST_MARKER'));
    const dualTrace=dualService.readDebug({jobId:dualJob.id},actor).trace;
    assert.ok(dualTrace.events.some(e=>e.stage==='request'&&e.provider==='groq'));
    if(mode==='limited'){assert.equal(result.editorialReview,undefined);assert.ok(!dualTrace.events.some(e=>e.phase==='editorial_review'));dualService.stop();continue;}
    assert.ok(dualTrace.events.some(e=>e.phase==='editorial_review'&&e.stage==='request'&&e.provider==='gemini'));
    assert.ok(dualTrace.events.some(e=>e.phase==='editorial_review'&&e.stage==='response'));
    assert.ok(!JSON.stringify(dualTrace).includes('mock-editor'));
    assert.equal(dualService.readDebug({jobId:dualJob.id},'teacher').status,'forbidden');
    dualService.stop();
    assert.equal(result.editorialReview.original.length,3);
    assert.ok(result.editorialReview.original[0].label.includes('rivalen'));
    assert.equal(result.analysisMetrics[1].purpose,'review');
    assert.equal(result.editorialReview.status,mode==='correct'?'reviewed':'partial_review');
    if(mode==='correct'){
      assert.ok(result.claims[0].label.includes('oefenen samen'));
      assert.equal(result.claims[2].uncertain,true);
      assert.equal(result.claims.length,4);
      assert.equal(result.editorialReview.added,1);
    }else{
      assert.equal(result.status,'partial');
      assert.ok(result.claims[0].label.includes('oefenen samen'));
      assert.equal(result.claims[2].uncertain,true);
      assert.equal(result.claims.length,4);
    }
  }
  // Three-call workflow: one writer, a truly independent reviewer plan,
  // bounded targeted Tavily searches and a final review with new evidence.
  const independentDb=database(),independentCalls=[];let originalInput;
  const fullOriginal='Testboek — Testauteur. Lina gaat met haar vriendin naar de manege en leert daar paardrijden. '+('Zij beschrijft de ervaringen tijdens de training en de voorbereiding op de wedstrijd. '.repeat(29))+' De beslissende keuze is dat Lina haar vriendin helpt wanneer die twijfelt. BRONTEKST_MARKER.';
  const gemma={...secondAI,id:'cloudflare',quotaAccount:'cf-editor',accountId:'a'.repeat(32),workersFreeVerified:true,models:['@cf/google/gemma-4-26b-a4b-it'],
    limits:{requestsPerMinute:2,requestsPerDay:100,requestsPerMonth:3000,tokensPerMinute:2000,tokensPerDay:9000,tokensPerMonth:270000}};
  const independentSettings={...combinedSettings,ai:[...combinedSettings.ai,gemma],reviewer:{provider:'cloudflare',model:gemma.models[0]}};
  const independentService=createResearchService({settings:independentSettings,loadDb:()=>independentDb,commit:async fn=>fn(independentDb),now:()=>now,autoSchedule:false,
    fetchImpl:async(url,options)=>{
      const payload=JSON.parse(options.body);independentCalls.push({url,payload});
      assert.ok(!options.body.includes('PRIVATE-COPY')&&!options.body.includes('private-learner'));
      const respond=content=>new Response(JSON.stringify({usage:{total_tokens:900},choices:[{finish_reason:'stop',message:{content:'```json\n'+JSON.stringify(content)+'\n```'}}]}));
      if(url.includes('tavily')){
        const count=independentCalls.filter(c=>c.url.includes('tavily')).length;
        assert.equal(independentDb.aiBookResearch.jobs[0].used.search,count);
        const targeted=payload.query.includes('vertelperspectief')||payload.query.includes('relatie vriendin');
        if(count>2){assert.equal(targeted,true);assert.ok(payload.query.includes(book.title)&&payload.query.includes(book.author));}
        const passage=count<=2?story:count===3?'Testboek — Testauteur. Lina is zelf de ik-verteller; vanuit haar eigen perspectief vertelt ze over haar ervaringen en de training.':'Testboek — Testauteur. Lina en haar vriendin blijven bevriend en helpen elkaar bij de paardrijwedstrijd.';
        return new Response(JSON.stringify({usage:{credits:1},results:[{title:book.title,url:'https://example.org/independent-'+count,content:passage}]}));
      }
      const input=JSON.parse(payload.messages[1].content);
      if(url.includes('groq')){
        originalInput=input;
        return new Response(JSON.stringify({usage:{total_tokens:900},choices:[{finish_reason:'stop',message:{content:JSON.stringify({bookCard:{summary:{text:'Lina en haar vriendin zijn rivalen tijdens de paardrijwedstrijd.',sources:[input.sources[0].id]}}})}}]}));
      }
      assert.ok(url.includes('api.cloudflare.com'));
      assert.deepEqual(payload.chat_template_kwargs,{enable_thinking:false});
      if(independentCalls.filter(c=>c.url.includes('api.cloudflare.com')).length===1){
        assert.deepEqual(input.sources.slice(0,originalInput.sources.length),originalInput.sources);
        assert.ok(!originalInput.sources.some(s=>s.text.includes('De beslissende keuze')));
        const expanded=input.sources.find(s=>s.text.includes('De beslissende keuze'));
        assert.ok(expanded,'planner receives a longer version of the already-read source');
        assert.ok(expanded.sameSourceAs.includes(originalInput.sources[0].id));
        assert.equal(input.draft.length,1);
        return respond({queries:['vertelperspectief','relatie vriendin']});
      }
      assert.deepEqual(input.sources.slice(0,originalInput.sources.length),originalInput.sources);
      const expanded=input.sources.find(s=>s.text.includes('De beslissende keuze'));
      assert.ok(expanded&&expanded.sameSourceAs.includes(originalInput.sources[0].id));
      const perspective=input.sources.find(s=>s.text.includes('ik-verteller')),friendship=input.sources.find(s=>s.text.includes('blijven bevriend'));
      assert.ok(perspective&&friendship,'both new search directions must contribute actual source text');
      return respond({decisions:[{id:0,action:'replace',replacement:{type:'summary',text:'Lina en haar vriendin helpen elkaar bij het trainen voor de paardrijwedstrijd.',sources:[friendship.id]}}],additions:[{type:'perspective',text:'Lina vertelt het verhaal in de ik-vorm.',sources:[perspective.id]}]});
    },readPages:async(input,target,{onResearchCandidate})=>{
      const url=input.pages[0]?.url;
      if(url==='https://example.org/independent-1')onResearchCandidate({sourceUrl:url,confidence:'candidate',sourceKind:'candidate_page',researchText:fullOriginal});
      return [];
    }});
  const independentBody={...combinedBody,limits:{...combinedBody.limits,maxAiRequests:3,maxQueries:4,maxSearchRequests:4,maxPages:8}};
  assert.equal((await independentService.start(independentBody,actor)).ok,true);
  assert.equal((await independentService.runOnce()).state,'review');
  const independentJob=independentService.status(actor).jobs[0];
  assert.equal(independentJob.used.ai,3);
  assert.equal(independentJob.used.search,4);
  assert.equal(independentJob.result.editorialReview.status,'reviewed');
  assert.equal(independentJob.result.editorialReview.researchStatus,'searched');
  assert.equal(independentJob.result.editorialReview.queriesUsed,2);
  assert.equal(independentJob.result.editorialReview.additionalSources,2);
  assert.equal(independentJob.result.editorialReview.expandedOriginalSources,1);
  assert.ok(independentJob.result.claims.some(c=>c.type==='perspective'&&c.sourceUrl==='https://example.org/independent-3'));
  assert.ok(independentJob.result.claims[0].label.includes('helpen elkaar'));
  assert.equal(approvedKnowledge(independentDb,independentDb.books[0]).length,0);
  assert.ok(!JSON.stringify(independentDb.aiBookResearch).includes('BRONTEKST_MARKER'));
  assert.equal(independentDb.aiResearchQuota.cloudflare.day.requests,2);
  assert.ok(independentDb.aiResearchQuota.cloudflare.day.tokens<=9000);
  assert.ok(independentService.readDebug({jobId:independentJob.id},actor).trace.events.some(e=>e.stage==='request'&&e.body.max_tokens===512));
  independentService.stop();
  // A pause during the final targeted search must retain the writer and
  // completed reviewer plan even across a database serialization/restart.
  let followPaused=false,followDb=database(),followSearches=0,followWriters=0,followPlans=0,followReviews=0,followReads=0;
  const followUrl='https://example.org/followup-perspective';
  const followText='Testboek — Testauteur. Lina is zelf de ik-verteller. Zij beschrijft vanuit haar eigen perspectief hoe ze leert paardrijden.';
  const makeFollowService=()=>createResearchService({settings:independentSettings,loadDb:()=>followDb,commit:async fn=>fn(followDb),now:()=>now,autoSchedule:false,paused:()=>followPaused,
    fetchImpl:async(url,options)=>{
      const payload=JSON.parse(options.body);
      const response=content=>new Response(JSON.stringify({usage:{total_tokens:900},choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}]}));
      if(url.includes('tavily')){
        followSearches++;
        if(followSearches===3){followPaused=true;assert.ok(payload.query.includes('vertelperspectief'));}
        return new Response(JSON.stringify({usage:{credits:1},results:[{title:book.title,url:followSearches===3?followUrl:'https://example.org/followup-original',content:followSearches===3?followText:story}]}));
      }
      const input=JSON.parse(payload.messages[1].content);
      if(url.includes('groq')){
        followWriters++;
        return response({bookCard:{summary:{text:'Lina en haar vriendin trainen samen voor een paardrijwedstrijd.',sources:[input.sources[0].id]}}});
      }
      if(payload.max_tokens===512){followPlans++;return response({queries:['vertelperspectief']});}
      followReviews++;
      const newSource=input.sources.find(s=>s.text.includes('ik-verteller'));
      assert.ok(newSource);assert.equal(input.draft.length,1);
      assert.equal(input.draft[0].sources.length,0,'unrecoverable fragment must not acquire a new source ID');
      assert.equal(input.draft[0].uncertain,true);
      return response({decisions:[{id:0,action:'keep'}],additions:[{type:'perspective',text:'Lina vertelt in de ik-vorm.',sources:[newSource.id]}]});
    },readPages:async(input,target,{attemptBudget,onResearchCandidate})=>{
      if(!attemptBudget.revalidating)return [];
      const url=input.pages[0].url;assert.equal(url,followUrl);
      assert.equal(await attemptBudget.reserve(url,true),true);
      attemptBudget.remaining--;attemptBudget.visited.add(url);followReads++;
      assert.equal(onResearchCandidate({sourceUrl:url,confidence:'candidate',sourceKind:'candidate_page',researchText:followText}),true);
      return [];
    }});
  let followService=makeFollowService();
  const followBody={...combinedBody,limits:{...combinedBody.limits,maxAiRequests:3,maxQueries:3,maxSearchRequests:3,maxPages:4}};
  assert.equal((await followService.start(followBody,actor)).ok,true);
  assert.equal((await followService.runOnce()).state,'paused');
  let followJob=followService.status(actor).jobs[0];
  assert.equal(followJob.canResume,true);
  assert.deepEqual([followSearches,followWriters,followPlans,followReviews,followReads],[3,1,1,0,0]);
  assert.deepEqual(followJob.checkpoint.pendingUrls,[followUrl]);
  assert.ok(!JSON.stringify(followDb.aiBookResearch).includes('BRONTEKST_MARKER'));
  assert.ok(!JSON.stringify(followDb.aiBookResearch).includes(followText));
  assert.equal(followDb.aiBookResearch.jobs[0].reviewProgress.original.length,1);
  assert.equal(followJob.reviewProgress,undefined,'internal checkpoint is not a public field');
  followService.stop();followDb=JSON.parse(JSON.stringify(followDb));followPaused=false;followService=makeFollowService();
  followJob=followService.status(actor).jobs[0];
  assert.equal((await followService.resume({jobId:followJob.id,revision:followJob.resumeRevision,confirm:true},actor)).ok,true);
  assert.equal((await followService.runOnce()).state,'review');
  followJob=followService.status(actor).jobs[0];
  assert.deepEqual([followSearches,followWriters,followPlans,followReviews,followReads],[3,1,1,1,1]);
  assert.deepEqual([followJob.used.search,followJob.used.ai,followJob.used.pages],[3,3,1]);
  assert.equal(followJob.result.analysisMetrics.length,3);
  assert.equal(followJob.result.editorialReview.recoveredOriginalSources,0);
  assert.equal(followJob.result.claims[0].uncertain,true);
  assert.ok(followJob.result.claims.some(c=>c.type==='perspective'&&c.sourceUrl===followUrl));
  assert.equal(followJob.canResume,false);
  assert.equal(followDb.aiBookResearch.jobs[0].reviewProgress,undefined);
  assert.equal(approvedKnowledge(followDb,followDb.books[0]).length,0);
  followService.stop();
  const traceId=combinedJob.id;
  assert.equal(combinedService.status(actor).debug.available,true);
  assert.equal(combinedService.status('teacher').debug,null);
  assert.equal(combinedService.readDebug({jobId:traceId},'teacher').status,'forbidden');
  combinedDb.users.push({id:'other-admin',role:'admin',active:true});
  assert.equal(combinedService.readDebug({jobId:traceId},'other-admin').status,'debug_unavailable');
  const debugTrace=combinedService.readDebug({jobId:traceId},actor).trace;
  const requestEvent=debugTrace.events.find(x=>x.stage==='request'),responseEvent=debugTrace.events.find(x=>x.stage==='response'),validationEvent=debugTrace.events.find(x=>x.stage==='validation');
  assert.ok(requestEvent.body.messages[1].content.includes('BRONTEKST_MARKER'));
  assert.ok(responseEvent.content.includes('Lina leert'));
  assert.equal(validationEvent.trace.claims[0].reasons[0],'accepted');
  assert.equal(validationEvent.trace.claims[1].reasons[0],'accepted');
  assert.equal(validationEvent.trace.claims[2].reasons[0],'draftNeedsReview');
  assert.equal(validationEvent.trace.assessments[0].reason,'availableToModel');
  const {validateAnalysisOutput}=require('../book-research-knowledge');
  const replayCounts={},replayTrace={claims:[],assessments:[]};
  const replay=validateAnalysisOutput({...requestEvent.context,value:JSON.parse(responseEvent.content),diagnostics:replayCounts,trace:replayTrace});
  assert.deepEqual(replay,debugTrace.events.find(x=>x.stage==='result').accepted);
  assert.deepEqual(replayCounts,validationEvent.diagnostics);
  // The debug transport is JSON: undefined fields are intentionally omitted.
  assert.deepEqual(JSON.parse(JSON.stringify(replayTrace)),validationEvent.trace);
  assert.ok(!JSON.stringify(debugTrace).includes('mock-ai'));
  assert.ok(!JSON.stringify(combinedDb.aiBookResearch).includes('debugContext'));
  assert.equal(combinedService.clearDebug({jobId:traceId},actor).ok,true);
  assert.equal(combinedService.readDebug({jobId:traceId},actor).status,'debug_unavailable');
  combinedDb=JSON.parse(JSON.stringify(combinedDb));
  combinedJob=combinedService.status().jobs[0];
  assert.equal(combinedJob.result.claims[0].label,'Lina leert met haar vriendin paardrijden en samen oefenen ze voor een wedstrijd.');
  const combinedApproval={jobId:combinedJob.id,revision:combinedJob.reviewRevision,claimIds:[combinedJob.result.claims[0].id],confirm:true};
  assert.equal((await combinedService.approveClaims(combinedApproval,actor)).status,'fragment_confirmation_required');
  assert.equal((await combinedService.approveClaims({...combinedApproval,confirmFragments:true},actor)).ok,true);
  assert.equal(approvedKnowledge(combinedDb,combinedDb.books[0])[0].type,'summary');
  assert.equal(combinedCalls.length,2);
  const noApproval=structuredClone(db);delete noApproval.aiBookResearch.knowledge;
  const before=groupBooks(noApproval);assert.equal(profilesForWorks(before).get(before[0].key).has('horses'),false);
  assert.equal(profilesForWorks(works).get(works[0].key).get('horses'),3,'cache updates after approval');
  assert.deepEqual(approvedAdvisorTraits(db,{...db.books[0],themesCleared:true}),[]);
  assert.deepEqual(approvedAdvisorTraits(db,{...db.books[0],metadataIsbn:'9789048863228'}),[]);
  const unapproved=structuredClone(db);Object.values(unapproved.aiBookResearch.knowledge)[0].claims[0].status='proposed';
  assert.deepEqual(approvedAdvisorTraits(unapproved,unapproved.books[0]),[]);
  assert.equal(approvedKnowledge(db,{...db.books[0],themesCleared:true}).length,0);
  assert.equal(approvedKnowledge(db,{...db.books[0],metadataIsbn:'9789048863228'}).length,0);
  assert.equal(job.checkpoint.phase,'analysis_ready');
  assert.equal(job.checkpoint.completedSearches,2);
  assert.ok(!JSON.stringify(db.aiBookResearch).includes('unverified'));
  {
    // Historic invalid proposals remain auditable but cannot be approved.
    const legacyDb=structuredClone(db),legacyJob=legacyDb.aiBookResearch.jobs[0];
    const invalidSummary={...legacyJob.result.claims[0],id:'f'.repeat(64),type:'summary',label:'Samenvatting',conceptId:null};
    legacyJob.result.claims.push(invalidSummary);
    const legacyService=createResearchService({settings,loadDb:()=>legacyDb,commit:async fn=>fn(legacyDb),now:()=>now,autoSchedule:false});
    const legacyView=legacyService.status().jobs[0];
    assert.equal(legacyView.result.claims.find(x=>x.id===invalidSummary.id).invalidContent,true);
    assert.equal((await legacyService.approveClaims({jobId:legacyView.id,revision:legacyView.reviewRevision,claimIds:[invalidSummary.id],confirm:true},actor)).status,'invalid_claims');
    const writeDb=database();
    enqueue(writeDb,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:body.limits,now});
    const writeClaim=claimJob(writeDb,now);
    finishJob(writeDb,writeClaim.job,{ok:true,claims:[{...invalidSummary,identity:writeClaim.job.identity,status:'proposed'}]},now+1);
    assert.equal(writeDb.aiBookResearch.jobs[0].result.claims.length,0);
  }
  const editionDb=database();
  enqueue(editionDb,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:body.limits,now});
  const editionClaim=claimJob(editionDb,now);
  const exact={title:book.title,author:book.author,isbn:book.metadataIsbn,confidence:'isbn',
    sourceUrl:'https://example.org/catalog?record=123',pageCount:300,publisher:'Uitgever',description:'Raw source text must not persist'};
  const checkpoint={phase:'search_finished',intents:['isbn'],attempts:[{}],pageAttempts:1,pages:[exact]};
  assert.equal(recordCheckpoint(editionDb,editionClaim.job,checkpoint,now),true);
  const {editionView}=require('../book-ai-edition-evidence');
  assert.equal(editionView(editionDb.aiBookResearch,editionDb.books[0]).find(x=>x.field==='pageCount').status,'candidate');
  assert.equal(recordCheckpoint(editionDb,editionClaim.job,{...checkpoint,pages:[{...exact,pageCount:304}]},now+1),true);
  const editionRestart=JSON.parse(JSON.stringify(editionDb));
  const pageView=editionView(editionRestart.aiBookResearch,editionRestart.books[0]).find(x=>x.field==='pageCount');
  assert.equal(pageView.status,'source_conflict');
  assert.deepEqual(pageView.values.map(x=>x.value),[300,304]);
  assert.equal(pageView.values[0].sources[0].url,exact.sourceUrl);
  assert.equal(editionRestart.books[0].pageCount,undefined);
  assert.ok(!JSON.stringify(editionRestart.aiBookResearch).includes('Raw source text'));
  assert.equal(recordCheckpoint(editionRestart,editionClaim.job,{...checkpoint,pages:[{...exact,isbn:'9789048863228',pageCount:999}]},now+2),true);
  assert.equal(editionView(editionRestart.aiBookResearch,editionRestart.books[0]).find(x=>x.field==='pageCount').values.length,2);
  assert.equal(finishJob(editionRestart,editionClaim.job,{ok:true,claims:[]},now+3).ok,true);
  enqueue(editionRestart,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:body.limits,now:now+4});
  const second=claimJob(editionRestart,now+4);
  assert.equal(recordCheckpoint(editionRestart,second.job,checkpoint,now+5),true);
  assert.equal(editionView(editionRestart.aiBookResearch,editionRestart.books[0]).find(x=>x.field==='pageCount').status,'source_conflict');
  // Legacy ISBN research and Brave conflict flags must survive into the new
  // ledger without another network request or inventing a public source URL.
  const legacyDb=database(),legacyBook=legacyDb.books[0];
  const {recordCheck}=require('../book-enrichment-trial');
  const {workKey}=require('../book-free-metadata');
  recordCheck(legacyDb,legacyBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,pageCount:300,publisher:'Uitgever'}},{source:'boekenbase',now:new Date(now)});
  recordCheck(legacyDb,legacyBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,pageCount:304,sourceUrl:'https://example.org/catalog?record=456'}},{source:'google_books',now:new Date(now)});
  legacyDb.braveEnrichmentJobs=[{source:'trial',trialResults:{[workKey(legacyBook)]:{manual:{pages:[{...exact,pageCount:302}],blockedFields:['publishedYear']}}}}];
  assert.equal(enqueue(legacyDb,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:body.limits,now}).ok,true);
  const legacyView=editionView(legacyDb.aiBookResearch,legacyBook);
  const legacyPages=legacyView.find(x=>x.field==='pageCount');
  assert.equal(legacyPages.status,'source_conflict');
  assert.deepEqual(legacyPages.values.map(x=>x.value),[300,304,302]);
  assert.equal(legacyPages.values[0].sources[0].provider,'boekenbase');
  assert.equal(legacyPages.values[0].sources[0].url,null);
  assert.equal(legacyView.find(x=>x.field==='publishedYear').status,'source_conflict');
  assert.equal(legacyView.find(x=>x.field==='publishedYear').values.length,0);
  assert.equal(legacyBook.pageCount,undefined);
  const {trialView}=require('../book-enrichment-trial');
  const {comparison}=require('../book-enrichment-comparison');
  const {applyResult}=require('../book-free-metadata');
  assert.equal(trialView(legacyDb,legacyBook).changes.some(x=>x.field==='pageCount'),false);
  const comparisonView=comparison(legacyDb,legacyBook);
  assert.equal(comparisonView.conflicts.some(x=>x.field==='publishedYear'),true);
  assert.equal(comparisonView.conflicts.find(x=>x.field==='pageCount').values.some(x=>x.value===302),true);
  const oldWorker=structuredClone(legacyDb),oldBook=oldWorker.books[0];
  applyResult(oldWorker,{key:workKey(oldBook),isbn:book.metadataIsbn},{isbn:book.metadataIsbn,title:book.title,author:book.author,pageCount:300,publisher:'Uitgever',publishedYear:2020});
  assert.equal(oldBook.pageCount,undefined);assert.equal(oldBook.publishedYear,undefined);assert.equal(oldBook.publisher,'Uitgever');
  const {updateFromPages}=require('../book-brave-page-apply');
  updateFromPages(oldWorker,{key:workKey(oldBook),bookIds:[oldBook.id]},[{...exact,publishedYear:2020,pageCount:300}]);
  assert.equal(oldBook.pageCount,undefined);assert.equal(oldBook.publishedYear,undefined);
  const cachedDb=database(),cachedBook=cachedDb.books[0];
  recordCheck(cachedDb,cachedBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,description:'Een verhaal over paarden en vriendschap.',tags:['Horses'],privateNote:'NEVER SEND THIS'}},{source:'boekenbase',now:new Date(now)});
  const {cachedResearchSources,prepareEvidence}=require('../book-research-knowledge');
  assert.equal(cachedResearchSources(cachedDb,cachedBook).length,1);
  assert.ok(!JSON.stringify(cachedResearchSources(cachedDb,cachedBook)).includes('NEVER SEND THIS'));
  assert.equal(prepareEvidence(cachedBook,cachedResearchSources(cachedDb,cachedBook))[0].provider,'boekenbase');
  const cachedService=createResearchService({settings,loadDb:()=>cachedDb,commit:async fn=>fn(cachedDb),now:()=>now,autoSchedule:false,
    fetchImpl:async(url,options)=>{
      if(url.includes('tavily'))return new Response(JSON.stringify({usage:{credits:1},results:[]}));
      assert.ok(options.body.includes('paarden'));assert.ok(!options.body.includes('NEVER SEND THIS'));
      return new Response(JSON.stringify({usage:{total_tokens:50},choices:[{message:{content:JSON.stringify({claims:[{type:'subject',label:'Paarden',relevance:'central',sourceId:'s1',quote:'paarden'}]})}}]}));
    }});
  assert.equal((await cachedService.start(body,actor)).ok,true);
  assert.equal((await cachedService.runOnce()).state,'review');
  const cachedJob=cachedService.status().jobs[0];
  assert.equal(cachedJob.result.claims[0].sourceProvider,'boekenbase');
  assert.equal(cachedJob.result.claims[0].sourceUrl,null);
  assert.equal(cachedJob.used.pages,0);
  assert.ok(!JSON.stringify(cachedDb.aiBookResearch).includes('Een verhaal over paarden en vriendschap.'));
  const structuredDb=database(),structuredBook=structuredDb.books[0];
  recordCheck(structuredDb,structuredBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,tags:['Horses','Vriendschap','onbekend trefwoord'],categories:['Horror'],description:'Een spannend verhaal.'}},{source:'boekenbase',now:new Date(now)});
  const {verifiedStructuredConcepts}=require('../book-research-knowledge');
  assert.deepEqual(verifiedStructuredConcepts(structuredDb,structuredBook).map(x=>[x.label,x.relevance]),[['Paarden','present']]);
  assert.deepEqual(verifiedStructuredConcepts(structuredDb,{...structuredBook,themesCleared:true}),[]);
  assert.deepEqual(verifiedStructuredConcepts(structuredDb,{...structuredBook,importProvenance:{fieldSources:{enrichmentTags:{sourceType:'manual'}}}}),[]);
  assert.deepEqual(verifiedStructuredConcepts(structuredDb,{...structuredBook,metadataIsbn:'9789048863228'}),[]);
  enqueue(structuredDb,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:body.limits,now});
  const structuredClaim=claimJob(structuredDb,now);
  finishJob(structuredDb,structuredClaim.job,{ok:false,status:'analysis_unavailable'},now,{autoKnowledge:true});
  assert.equal(approvedKnowledge(structuredDb,structuredBook)[0].approvalMode,'structured_metadata');
  assert.equal(approvedKnowledge(structuredDb,structuredBook)[0].relevance,'present');
  assert.equal(new Map(approvedAdvisorTraits(structuredDb,structuredBook)).get('horses'),1);
  assert.deepEqual(structuredBook.manualThemes,['Vriendschap']);
  assert.equal(structuredDb.aiBookResearch.jobs[0].result.autoKnowledge.length,1);
  const {applyStructuredKnowledge}=require('../book-ai-research-service');
  assert.deepEqual(applyStructuredKnowledge(structuredDb,structuredDb.aiBookResearch,structuredBook,now+1),[]);
  // A later guarded enrichment can advance an older valid review, but must
  // not bless one already invalidated by a manual catalogue edit.
  const rebaseDb=database(),rebaseBook=rebaseDb.books[0];
  const {approve:approveRebase}=require('../book-ai-research-service');
  const rebaseProposal={identity:require('../book-free-metadata').workKey(rebaseBook),type:'subject',label:'Paarden',conceptId:'horses',relevance:'central',status:'proposed',sourceHash:'source',sourceUrl:'https://example.org/book'};
  function openRebaseReview(){
    assert.equal(enqueue(rebaseDb,{actorId:actor,bookId:book.id,revision:bookRevision(rebaseBook),confirm:true,limits:body.limits,now}).ok,true);
    const c=claimJob(rebaseDb,now);
    finishJob(rebaseDb,c.job,{ok:true,claims:[rebaseProposal]},now);
    return rebaseDb.aiBookResearch.jobs.at(-1);
  }
  const invalidReview=openRebaseReview(),invalidRevision=invalidReview.revision;
  rebaseBook.description='Handmatige wijziging';
  const validReview=openRebaseReview();
  recordCheck(rebaseDb,rebaseBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,pageCount:300}},{source:'boekenbase',now:new Date(now)});
  assert.equal(enqueue(rebaseDb,{actorId:actor,bookId:book.id,revision:bookRevision(rebaseBook),confirm:true,limits:body.limits,now}).ok,true);
  const rebaseClaim=claimJob(rebaseDb,now);
  finishJob(rebaseDb,rebaseClaim.job,{ok:true,claims:[]},now,{autoEdition:true});
  assert.equal(rebaseBook.pageCount,300);
  assert.equal(validReview.revision,bookRevision(rebaseBook));assert.equal(invalidReview.revision,invalidRevision);
  const rebaseService=createResearchService({settings,loadDb:()=>rebaseDb,commit:async fn=>fn(rebaseDb),now:()=>now,autoSchedule:false});
  for(const [review,expected] of [[validReview,true],[invalidReview,false]]){
    const view=rebaseService.status().jobs.find(j=>j.id===review.id);
    assert.equal(approveRebase(rebaseDb,{actorId:actor,jobId:view.id,revision:view.reviewRevision,claimIds:[view.result.claims[0].id],confirm:true,now}).ok,expected);
  }
  const autoDb=database(),autoBook=autoDb.books[0];
  const {safeEditionChanges,applySafeEditionChanges,importExistingEditionEvidence}=require('../book-ai-edition-evidence');
  recordCheck(autoDb,autoBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,pageCount:300,publisher:'Uitgever',publishedYear:2020}},{source:'boekenbase',now:new Date(now)});
  recordCheck(autoDb,autoBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,pageCount:304}},{source:'google_books',now:new Date(now)});
  autoBook.importProvenance={fieldSources:{publishedYear:{sourceType:'manual'}}};
  enqueue(autoDb,{actorId:actor,bookId:autoBook.id,revision:bookRevision(autoBook),confirm:true,limits:body.limits,now});
  const autoClaim=claimJob(autoDb,now);
  assert.deepEqual(safeEditionChanges(autoDb,autoDb.aiBookResearch,autoBook).map(x=>x.field),['publisher']);
  assert.equal(finishJob(autoDb,autoClaim.job,{ok:true,claims:[]},now+1,{autoEdition:true}).ok,true);
  assert.equal(autoBook.publisher,'Uitgever');
  assert.equal(autoBook.pageCount,undefined);
  assert.equal(autoBook.publishedYear,undefined);
  assert.equal(autoDb.aiBookResearch.jobs[0].revision,bookRevision(autoBook));
  assert.equal(autoDb.aiBookResearch.jobs[0].result.autoEdition.length,1);
  assert.equal(autoDb.aiBookResearch.autoEditionAudit[0].before,null);
  assert.equal(autoBook.importProvenance.fieldSources.publisher.sourceType,'metadata');
  assert.equal(applySafeEditionChanges(autoDb,autoDb.aiBookResearch,autoBook,now+2).length,0);
  const copyDb=database();
  copyDb.books.push({...copyDb.books[0],id:'copy',publisher:'Andere uitgever'});
  recordCheck(copyDb,copyDb.books[0],{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,publisher:'Uitgever'}},{source:'boekenbase',now:new Date(now)});
  enqueue(copyDb,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:body.limits,now});
  assert.equal(safeEditionChanges(copyDb,copyDb.aiBookResearch,copyDb.books[0]).length,0);
  const coverDb=database(),coverBook=coverDb.books[0];
  const {coverView,measureCover,protectedCover}=require('../book-ai-cover-selection');
  const coverOne='https://example.org/front-a.png',coverTwo='https://example.org/front-b.png';
  recordCheck(coverDb,coverBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,coverUrl:coverOne}},{source:'boekenbase',now:new Date(now)});
  recordCheck(coverDb,coverBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,coverUrl:coverTwo}},{source:'google_books',now:new Date(now)});
  // Use the canonical valid fixture from the existing cover validation tests.
  const fixtureText=require('node:fs').readFileSync(require('node:path').join(__dirname,'cover-assets.test.js'),'utf8');
  const fixture=Buffer.from(fixtureText.match(/const PNG = Buffer\.from\(\s*'([^']+)'/)[1],'base64');
  assert.equal(measureCover(fixture).status,'measured');
  assert.equal(measureCover(Buffer.from('not image')).status,'invalid');
  assert.equal(protectedCover({...book,coverCrop:{x:1}}),true);
  assert.equal(protectedCover({...book,importProvenance:{fieldSources:{coverUrl:{sourceType:'manual'}}}}),true);
  const {validateVision,assessVision}=require('../book-ai-cover-selection');
  const front={side:'front',title:book.title,author:book.author,visibleIsbn:'',flags:[],uncertain:false};
  assert.equal(validateVision(book,front).visualStatus,'consistent_front');
  assert.equal(validateVision(book,{...front,side:'back'}).visualStatus,'rejected');
  assert.equal(validateVision(book,{...front,title:'Ander boek'}).visualStatus,'rejected');
  assert.equal(validateVision(book,{...front,visibleIsbn:'9789048863228'}).visualStatus,'rejected');
  assert.equal(validateVision(book,{...front,title:''}).visualStatus,'uncertain');
  assert.equal(validateVision(book,{...front,flags:['invented'] }),null);
  const visionDb={},visionCalls=[];
  const {createCoordinator}=require('../book-ai-coordinator');
  const visionCoordinator=createCoordinator({providers:[{...ai,visionModels:['mock'],visionInputTokenCeiling:10000}],commit:async fn=>fn(visionDb),now:()=>now,fetchImpl:async(url,options)=>{
    const payload=JSON.parse(options.body);visionCalls.push(payload);
    assert.ok(payload.messages[1].content[1].image_url.url.startsWith('data:image/png;base64,'));
    assert.ok(!options.body.includes('PRIVATE-COPY')&&!options.body.includes('private-learner'));
    assert.ok(visionDb.aiResearchQuota.groq.day.tokens>=10000);
    return new Response(JSON.stringify({usage:{total_tokens:500},choices:[{message:{content:JSON.stringify(front)}}]}));
  }});
  const visual=await assessVision(book,fixture,visionCoordinator);assert.equal(visual.value.visualStatus,'consistent_front');
  assert.equal(visionCalls.length,1);
  const noVision=createCoordinator({providers:[ai],commit:async()=>{throw Error('must not reserve for text-only model');},fetchImpl:async()=>{throw Error('must not call');}});
  assert.equal((await assessVision(book,fixture,noVision)).ok,false);
  const coverDownloads=[];
  const coverService=createResearchService({settings,loadDb:()=>coverDb,commit:async fn=>fn(coverDb),now:()=>now,autoSchedule:false,
    fetchImpl:async(url)=>url.includes('tavily')?new Response(JSON.stringify({usage:{credits:1},results:[]})):
      new Response(JSON.stringify({usage:{total_tokens:20},choices:[{message:{content:'{"claims":[]}'}}]})),
    coverDownloader:async url=>{
      coverDownloads.push(url);
      assert.equal(coverDb.aiBookResearch.jobs[0].used.covers,coverDownloads.length);
      return fixture;
    }});
  assert.equal((await coverService.start({...body,limits:{...body.limits,maxCoverCandidates:2}},actor)).ok,true);
  await coverService.runOnce();
  assert.deepEqual(coverDownloads,[coverOne,coverTwo]);
  const covers=coverView(coverDb.aiBookResearch,coverBook);
  assert.equal(covers.candidates.length,2);
  assert.equal(covers.candidates.filter(x=>x.qualityRank).length,1);
  assert.equal(covers.candidates.filter(x=>x.duplicate).length,1);
  assert.equal(coverBook.coverUrl,undefined,'never auto-replace an unverified visual candidate');
  assert.equal(covers.candidates[0].visualStatus,'unverified');
  assert.ok(!JSON.stringify(coverDb.aiBookResearch).includes(fixture.toString('base64')));
  assert.equal(coverService.status().jobs[0].used.covers,2);
  const {recordVision}=require('../book-ai-cover-selection');
  const chosen=covers.candidates[0];
  assert.equal(recordVision(coverDb.aiBookResearch,coverBook,chosen.id,'bad',visual,now),false);
  assert.equal(recordVision(coverDb.aiBookResearch,coverBook,chosen.id,chosen.assessment.contentHash,visual,now),true);
  assert.equal(coverView(coverDb.aiBookResearch,coverBook).suggestedId,chosen.id);
  assert.equal(coverView(coverDb.aiBookResearch,{...coverBook,coverCrop:{x:1}}).suggestedId,null);
  const {pendingCandidate,recordAssessment}=require('../book-ai-cover-selection');
  assert.equal(recordAssessment(coverDb.aiBookResearch,coverBook,chosen.id,{status:'unavailable'},now),true);
  assert.equal(pendingCandidate(coverDb.aiBookResearch,coverBook,[chosen.id]),null);
  assert.equal(pendingCandidate(coverDb.aiBookResearch,coverBook,[]).id,chosen.id);
  const missingDb=database(),missingBook=missingDb.books[0];
  recordCheck(missingDb,missingBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,coverUrl:coverOne}},{source:'boekenbase',now:new Date(now)});
  const local='/api/covers/'+measureCover(fixture).contentHash+'.png';let savedBuffer=null,downloads=0,storageAttempts=0,visualCalls=0;
  const missingService=createResearchService({settings:{...settings,autoCover:true,ai:[{...ai,visionModels:['mock'],visionInputTokenCeiling:10000}]},
    loadDb:()=>missingDb,commit:async fn=>fn(missingDb),now:()=>now,autoSchedule:false,
    fetchImpl:async(url,options)=>{
      if(url.includes('tavily'))return new Response(JSON.stringify({usage:{credits:1},results:[]}));
      const payload=JSON.parse(options.body);if(Array.isArray(payload.messages[1].content))visualCalls++;return new Response(JSON.stringify({usage:{total_tokens:500},choices:[{message:{content:JSON.stringify(Array.isArray(payload.messages[1].content)?front:{intent:'description'})}}]}));
    },
    coverDownloader:async()=>{downloads++;return fixture;},saveCoverBuffer:async buffer=>{storageAttempts++;if(storageAttempts===1)throw Error('temporary_storage_failure');savedBuffer=buffer;return local;},
    hasCoverAsset:url=>url===local});
  assert.equal((await missingService.start({...body,limits:{...body.limits,maxCoverCandidates:1,maxAiRequests:3}},actor)).ok,true);
  await missingService.runOnce();
  assert.equal(downloads,1);assert.equal(storageAttempts,1);assert.equal(missingBook.coverUrl,undefined);
  assert.equal(visualCalls,1);
  assert.equal((await missingService.start({...body,limits:{...body.limits,maxCoverCandidates:1,maxAiRequests:3}},actor)).ok,true);
  await missingService.runOnce();
  assert.equal(downloads,2);assert.equal(storageAttempts,2);assert.equal(visualCalls,1);assert.deepEqual(savedBuffer,fixture);
  assert.equal(missingBook.coverUrl,coverOne);assert.equal(missingBook.localCoverUrl,local);
  assert.equal(missingDb.aiBookResearch.autoCoverAudit.length,1);
  assert.equal(missingDb.aiBookResearch.jobs.at(-1).revision,bookRevision(missingBook));
  const {safeMissingCoverChoice}=require('../book-ai-cover-selection');
  assert.equal(safeMissingCoverChoice(missingDb,missingDb.aiBookResearch,missingBook),null);
  // Pair comparison must reserve both images and reuse only exact hashed bytes.
  const {compareCoverPair,upgradeQualityProven,safeUpgradeChoice}=require('../book-ai-cover-selection');
  // Insert a harmless PNG text chunk so the two valid files have different hashes.
  const {crc32}=require('node:zlib');
  const data=Buffer.from('Comment\0original');
  const chunk=Buffer.alloc(data.length+12);chunk.writeUInt32BE(data.length,0);chunk.write('tEXt',4);data.copy(chunk,8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4,-4)),chunk.length-4);
  const currentFixture=Buffer.concat([fixture.subarray(0,-12),chunk,fixture.subarray(-12)]);
  const currentHash=measureCover(currentFixture).contentHash;
  assert.ok(currentHash&&currentHash!==measureCover(fixture).contentHash);
  const currentLocal='/api/covers/'+currentHash+'.png';
  const pairAnswer={design:'same',better:'candidate',uncertain:false,currentFlags:['blurred'],candidateFlags:[]};
  const pairDb={},pairCalls=[];
  const pairCoordinator=createCoordinator({providers:[{...ai,visionModels:['mock'],pairVisionModels:['mock'],visionInputTokenCeiling:10000}],commit:async fn=>fn(pairDb),now:()=>now,fetchImpl:async(url,options)=>{
    pairCalls.push(JSON.parse(options.body));
    assert.equal(pairCalls.at(-1).messages[1].content.length,3);
    assert.ok(pairDb.aiResearchQuota.groq.day.tokens>=20000);
    return new Response(JSON.stringify({usage:{total_tokens:500},choices:[{message:{content:JSON.stringify(pairAnswer)}}]}));
  }});
  const pair=await compareCoverPair(book,currentFixture,fixture,pairCoordinator);
  assert.equal(pair.ok,true);assert.equal(pairCalls.length,1);assert.equal(upgradeQualityProven(pair.comparison),true);
  assert.equal(upgradeQualityProven({...pair.comparison,design:'different'}),false);
  assert.equal(upgradeQualityProven({...pair.comparison,currentFlags:[]}),false);
  assert.equal(upgradeQualityProven({...pair.comparison,candidateFlags:['watermark']}),false);
  const upgradeDb=database(),upgradeBook=upgradeDb.books[0];
  Object.assign(upgradeBook,{coverUrl:'https://example.org/current.png',localCoverUrl:currentLocal,importProvenance:{fieldSources:{coverUrl:{sourceType:'metadata',sourceDetail:'easycb'}}}});
  recordCheck(upgradeDb,upgradeBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,coverUrl:coverOne}},{source:'boekenbase',now:new Date(now)});
  let upgrades=0,upgradePairCalls=0;
  const upgradeService=createResearchService({settings:{...settings,autoCoverUpgrade:true,ai:[{...ai,visionModels:['mock'],pairVisionModels:['mock'],visionInputTokenCeiling:10000}]},
    loadDb:()=>upgradeDb,commit:async fn=>fn(upgradeDb),now:()=>now,autoSchedule:false,
    fetchImpl:async(url,options)=>{
      if(url.includes('tavily'))return new Response(JSON.stringify({usage:{credits:1},results:[]}));
      const payload=JSON.parse(options.body),content=payload.messages[1].content;
      if(Array.isArray(content)&&content.length===3)upgradePairCalls++;
      const answer=Array.isArray(content)?(content.length===3?pairAnswer:front):{intent:'description'};
      return new Response(JSON.stringify({usage:{total_tokens:500},choices:[{message:{content:JSON.stringify(answer)}}]}));
    },coverDownloader:async()=>fixture,readCoverBuffer:url=>url===currentLocal?currentFixture:null,
    saveCoverBuffer:async buffer=>{assert.deepEqual(buffer,fixture);upgrades++;return local;},
    hasCoverAsset:url=>[local,currentLocal].includes(url)});
  assert.equal((await upgradeService.start({...body,revision:bookRevision(upgradeBook),limits:{...body.limits,maxCoverCandidates:1,maxAiRequests:4}},actor)).ok,true);
  await upgradeService.runOnce();
  assert.equal(upgrades,1);assert.equal(upgradePairCalls,1);
  assert.equal(upgradeBook.localCoverUrl,local);assert.equal(upgradeDb.aiBookResearch.jobs.at(-1).result.autoCover.improved,true);
  assert.equal(upgradeDb.aiBookResearch.autoCoverAudit[0].localBefore,currentLocal);
  assert.equal(safeUpgradeChoice(upgradeDb,upgradeDb.aiBookResearch,{...upgradeBook,coverUrl:'https://example.org/current.png',localCoverUrl:currentLocal,coverCrop:{x:1}},upgradeDb.aiBookResearch.jobs.at(-1).result.coverComparison),null);
  // Retain the original asset even after the upgraded book no longer
  // references it. A rollback is local, revision-bound and admin-only.
  const {retainedCoverUrls}=require('../book-ai-cover-selection');
  assert.deepEqual(retainedCoverUrls(upgradeDb),[currentLocal]);
  const undo=upgradeService.status().coverUndo[0];
  assert.equal(undo.canRestore,true);
  const undoInput={confirm:true,auditId:undo.auditId,revision:undo.revision};
  assert.equal((await upgradeService.rollbackCover(undoInput,'teacher')).status,'forbidden');
  assert.equal((await upgradeService.rollbackCover({...undoInput,revision:'bad'},actor)).status,'stale_cover');
  const disabledRollback=createResearchService({settings:{enabled:false},loadDb:()=>upgradeDb,commit:async fn=>fn(upgradeDb),now:()=>now,autoSchedule:false,hasCoverAsset:()=>false});
  assert.equal((await disabledRollback.rollbackCover(undoInput,actor)).status,'cover_asset_missing');
  const provenance=structuredClone(upgradeBook.importProvenance);
  upgradeBook.importProvenance.fieldSources.coverUrl={sourceType:'manual'};
  assert.equal((await upgradeService.rollbackCover(undoInput,actor)).status,'stale_cover');
  upgradeBook.importProvenance=provenance;
  const offlineRollback=createResearchService({settings:{enabled:false},loadDb:()=>upgradeDb,commit:async fn=>fn(upgradeDb),now:()=>now,autoSchedule:false,hasCoverAsset:url=>url===currentLocal});
  // A genuinely active lease blocks rollback; after expiry the same action
  // must recover locally even when all external providers are disabled.
  const crashedJob={...structuredClone(upgradeDb.aiBookResearch.jobs.at(-1)),id:'crashed-cover-job',state:'running',lease:'old-lease',leaseUntil:now+1};
  upgradeDb.aiBookResearch.jobs.push(crashedJob);
  assert.equal((await offlineRollback.rollbackCover(undoInput,actor)).status,'busy');
  crashedJob.leaseUntil=now;
  assert.equal(offlineRollback.status().jobs.find(x=>x.id===crashedJob.id).state,'interrupted');
  assert.equal((await offlineRollback.rollbackCover(undoInput,actor)).ok,true);
  assert.equal(crashedJob.state,'interrupted');
  assert.equal(crashedJob.lease,undefined);
  assert.equal(upgradeBook.localCoverUrl,currentLocal);
  assert.equal(upgradeBook.coverUrl,'https://example.org/current.png');
  assert.equal(protectedCover(upgradeBook),true);
  assert.deepEqual(retainedCoverUrls(upgradeDb),[]);
  assert.equal(upgradeDb.aiBookResearch.autoCoverAudit[0].rolledBackBy,actor);
  assert.equal((await offlineRollback.rollbackCover(undoInput,actor)).status,'stale_cover');
  assert.equal(offlineRollback.status().coverUndo.length,0);
  const fillUndo=missingService.status().coverUndo[0];
  assert.equal((await missingService.rollbackCover({confirm:true,auditId:fillUndo.auditId,revision:fillUndo.revision},actor)).ok,true);
  assert.equal(missingBook.coverUrl,'');assert.equal(missingBook.localCoverUrl,'');
  assert.equal(protectedCover(missingBook),true);
  const stale=database();enqueue(stale,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:body.limits,now});
  const claim=claimJob(stale,now);assert.ok(claim);
  stale.books[0].title='Ander boek';
  assert.equal(reserveForJob(stale,claim.job,'search','',now,()=>{throw Error('unexpected reserve');}).status,'stale_job');
  assert.equal(finishJob(stale,claim.job,{ok:true,claims:[]},now).status,'stale_book');
  const interrupted=database();enqueue(interrupted,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:body.limits,now});
  const old=claimJob(interrupted,now);assert.ok(old);
  const restored=JSON.parse(JSON.stringify(interrupted));
  assert.equal(claimJob(restored,now+11*60*1000),null);assert.equal(restored.aiBookResearch.jobs[0].state,'interrupted');
  const resumeDb=database();
  const resumeBody={...body,limits:{maxQueries:3,maxPages:3,maxAiRequests:2,maxSearchRequests:3}};
  enqueue(resumeDb,{actorId:actor,bookId:book.id,revision:body.revision,confirm:true,limits:resumeBody.limits,now});
  const firstClaim=claimJob(resumeDb,now);
  assert.equal(reservePageAttempt(resumeDb,firstClaim.job,exact.sourceUrl,false,now),true);
  assert.equal(reservePageAttempt(resumeDb,firstClaim.job,exact.sourceUrl,false,now),false);
  assert.equal(reservePageAttempt(resumeDb,firstClaim.job,'https://example.org/failed',false,now),true);
  assert.equal(reserveForJob(resumeDb,firstClaim.job,'search','',now,()=>({ok:true})).ok,true);
  recordCheckpoint(resumeDb,firstClaim.job,{...checkpoint,pageAttempts:2,pages:[exact]},now);
  const firstMetric={provider:'groq',model:'test-model',purpose:'analysis',status:'invalid_schema',reportedTokens:123,reservedTokens:456,elapsedMs:789};
  assert.equal(reserveForJob(resumeDb,firstClaim.job,'ai','analysis',now,()=>({ok:true})).ok,true);
  finishJob(resumeDb,firstClaim.job,{ok:false,status:'analysis_unavailable',analysisMetrics:[firstMetric]},now);
  // A resumed run with no new analysis must also retain the earlier metric.
  const noNewDb=structuredClone(resumeDb);
  const noNewView=createResearchService({settings,loadDb:()=>noNewDb,commit:async fn=>fn(noNewDb),now:()=>now,autoSchedule:false});
  const noNewJob=noNewView.status().jobs[0];
  assert.equal((await noNewView.resume({jobId:noNewJob.id,revision:noNewJob.resumeRevision,confirm:true},actor)).ok,true);
  const noNewClaim=claimJob(noNewDb,now);
  assert.equal(finishJob(noNewDb,noNewClaim.job,{ok:false,status:'paused'},now).ok,true);
  assert.deepEqual(noNewDb.aiBookResearch.jobs[0].result.analysisMetrics,[firstMetric]);
  const resumed=JSON.parse(JSON.stringify(resumeDb));
  let resumeSearches=0,resumeAnalyses=0,resumePageReads=0;
  const resumeService=createResearchService({settings,loadDb:()=>resumed,commit:async fn=>fn(resumed),now:()=>now,
    autoSchedule:false,fetchImpl:async(url)=>{
      if(url.includes('tavily')){resumeSearches++;throw Error('must not search after page limit');}
      resumeAnalyses++;
      return new Response(JSON.stringify({usage:{total_tokens:40},choices:[{message:{content:JSON.stringify({claims:[{type:'subject',label:'Paarden',relevance:'central',sourceId:'s1',quote:'paarden'}]})}}]}));
    },readPages:async(input,target,{attemptBudget})=>{
      const url=input.pages[0].url;
      assert.equal(url,exact.sourceUrl);
      assert.equal(await attemptBudget.reserve(url,attemptBudget.revalidating),true);
      attemptBudget.remaining--;attemptBudget.visited.add(url);resumePageReads++;
      return [{...exact,description:'Het boek gaat over paarden.'}];
    }});
  const pending=resumeService.status().jobs[0];
  assert.equal(pending.canResume,true);
  assert.equal((await resumeService.resume({jobId:pending.id,revision:'bad',confirm:true},actor)).status,'stale_job');
  assert.equal((await resumeService.resume({jobId:pending.id,revision:pending.resumeRevision,confirm:true},'teacher')).status,'forbidden');
  assert.equal((await resumeService.resume({jobId:pending.id,revision:pending.resumeRevision,confirm:true},actor)).ok,true);
  assert.equal((await resumeService.runOnce()).state,'review');
  assert.equal(resumeSearches,0);assert.equal(resumePageReads,1);assert.equal(resumeAnalyses,1);
  assert.equal(resumed.aiBookResearch.jobs[0].used.pages,3);
  assert.equal(resumed.aiBookResearch.jobs[0].used.search,1);
  assert.equal(resumeService.status().jobs[0].canResume,false);
  const resumedJob=resumeService.status().jobs[0];
  assert.equal(resumedJob.used.ai,2);
  assert.equal(resumedJob.result.analysisMetrics.length,2);
  assert.deepEqual(resumedJob.result.analysisMetrics[0],firstMetric);
  assert.equal(resumedJob.result.analysisMetrics[1].reportedTokens,40);
  assert.equal(resumedJob.result.analysisMetrics[1].status,'ok');
  // A global pause during the final network search must preserve an
  // unattempted URL, not mark the book complete or repeat the search.
  let importPaused=false,pauseSearches=0,pausePages=0,pauseAnalyses=0;
  let pauseDb=database();
  const pauseService=createResearchService({settings,loadDb:()=>pauseDb,commit:async fn=>fn(pauseDb),now:()=>now,autoSchedule:false,paused:()=>importPaused,
    fetchImpl:async(url)=>{
      if(url.includes('tavily')){
        pauseSearches++;importPaused=true;
        return new Response(JSON.stringify({usage:{credits:1},results:[{title:book.title,url:exact.sourceUrl,content:book.author+' '+book.metadataIsbn+' transient snippet'}]}));
      }
      pauseAnalyses++;
      return new Response(JSON.stringify({usage:{total_tokens:40},choices:[{message:{content:JSON.stringify({claims:[{type:'subject',label:'Paarden',relevance:'central',sourceId:'s1',quote:'paarden'}]})}}]}));
    },readPages:async(input,target,{attemptBudget})=>{
      const url=input.pages[0].url;
      assert.equal(url,exact.sourceUrl);
      assert.equal(await attemptBudget.reserve(url,attemptBudget.revalidating),true);
      pausePages++;attemptBudget.remaining--;attemptBudget.visited.add(url);
      return [{...exact,description:'Het boek gaat over paarden.'}];
    }});
  assert.equal((await pauseService.start({...body,limits:{maxQueries:1,maxPages:3,maxAiRequests:1,maxSearchRequests:1}},actor)).ok,true);
  assert.equal((await pauseService.runOnce()).state,'paused');
  assert.equal(pauseSearches,1);assert.equal(pausePages,0);assert.equal(pauseAnalyses,0);
  assert.equal(pauseDb.aiBookResearch.jobs[0].used.pages,0);
  assert.deepEqual(pauseDb.aiBookResearch.jobs[0].checkpoint.pendingUrls,[exact.sourceUrl]);
  assert.ok(!JSON.stringify(pauseDb.aiBookResearch).includes('transient snippet'));
  pauseDb=JSON.parse(JSON.stringify(pauseDb));importPaused=false;
  const pausedJob=pauseService.status().jobs[0];assert.equal(pausedJob.canResume,true);
  assert.equal((await pauseService.resume({jobId:pausedJob.id,revision:pausedJob.resumeRevision,confirm:true},actor)).ok,true);
  assert.equal((await pauseService.runOnce()).state,'review');
  assert.equal(pauseSearches,1);assert.equal(pausePages,1);assert.equal(pauseAnalyses,1);
  assert.equal(pauseDb.aiBookResearch.jobs[0].used.search,1);
  assert.deepEqual(pauseDb.aiBookResearch.jobs[0].checkpoint.pendingUrls,[]);
  // New ISBN probes share the existing source gate and the durable job cap.
  const isbnDb=database(),isbnBook=isbnDb.books[0],probes=[],gateClaims=[];
  const {createSourceGate}=require('../book-enrichment-source-gate');
  const realIsbnGate=createSourceGate({now:()=>now});
  recordCheck(isbnDb,isbnBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,tags:['Horses']}},{source:'boekenbase',now:new Date(now)});
  const isbnService=createResearchService({settings:{...settings,autoEdition:true},loadDb:()=>isbnDb,commit:async fn=>fn(isbnDb),now:()=>now,autoSchedule:false,
    isbnSources:{list:()=>['boekenbase','bureau_isbn','easycb','google_books','open_library'].map(id=>({id,enabled:true})),
      probe:async(source,b)=>{probes.push(source);assert.equal(isbnDb.aiBookResearch.jobs[0].used.isbn,probes.length);assert.equal(b.metadataIsbn,book.metadataIsbn);
        return {status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,pageCount:300,tags:['Horses']}};}},
    isbnGate:{claim:source=>{gateClaims.push(source);return realIsbnGate.claim(source);}},
    fetchImpl:async(url)=>url.includes('tavily')?new Response(JSON.stringify({usage:{credits:1},results:[]})):
      new Response(JSON.stringify({usage:{total_tokens:40},choices:[{message:{content:JSON.stringify({claims:[]})}}]}))});
  assert.equal((await isbnService.start({...body,limits:{...body.limits,maxIsbnLookups:2}},actor)).ok,true);
  assert.equal((await isbnService.runOnce()).state,'review');
  assert.deepEqual(probes,['bureau_isbn','easycb']);assert.equal(isbnBook.pageCount,300);
  assert.equal(isbnService.status().jobs[0].isbnAttempts.length,2);
  assert.equal(isbnService.status().jobs[0].used.isbn,2);
  assert.deepEqual(gateClaims,['bureau_isbn','easycb'],'exhausted durable allowance must not claim unused source gates');
  // Simulate six consecutive jobs sharing the production gate. The sixth
  // must be able to fall back when the first source reaches its minute cap.
  const sharedGate=createSourceGate({now:()=>now}),sharedProbes=[];
  for(let i=0;i<6;i++){
    const d=database();
    const svc=createResearchService({settings,loadDb:()=>d,commit:async fn=>fn(d),now:()=>now,autoSchedule:false,
      isbnSources:{list:()=>['boekenbase','bureau_isbn','easycb','open_library'].map(id=>({id,enabled:true})),
        probe:async(source,b)=>{sharedProbes.push(source);return {status:'found',metadata:{isbn:b.metadataIsbn,title:b.title,author:b.author,tags:['Horses']}};}},
      isbnGate:sharedGate,
      fetchImpl:async(url)=>url.includes('tavily')?new Response(JSON.stringify({usage:{credits:1},results:[]})):
        new Response(JSON.stringify({usage:{total_tokens:40},choices:[{message:{content:JSON.stringify({claims:[]})}}]}))});
    assert.equal((await svc.start({...body,limits:{...body.limits,maxIsbnLookups:1}},actor)).ok,true);
    await svc.runOnce();
    assert.equal(d.aiBookResearch.jobs[0].used.isbn,1);
  }
  assert.deepEqual(sharedProbes,['boekenbase','boekenbase','boekenbase','boekenbase','boekenbase','bureau_isbn']);
  const unused=sharedGate.claim('easycb');assert.equal(unused.ok,true);unused.finish('found');
  // A benchmark pins one exact model and one cached source corpus. No
  // search, ISBN, image request or automatic field/knowledge application.
  const benchDb=database(),benchBook=benchDb.books[0],benchCalls=[];
  recordCheck(benchDb,benchBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,tags:['Horses']}},{source:'boekenbase',now:new Date(now)});
  const benchSettings={...settings,autoKnowledge:true,autoEdition:true,autoCover:true,autoCoverUpgrade:true,
    ai:[{...ai,models:['first','second']}]};
  const benchService=createResearchService({settings:benchSettings,loadDb:()=>benchDb,commit:async fn=>fn(benchDb),now:()=>now,autoSchedule:false,
    fetchImpl:async(url,options)=>{
      const payload=JSON.parse(options.body);benchCalls.push(payload);
      assert.ok(url.includes('groq'));assert.equal(payload.model,'second');
      assert.ok(!options.body.includes('PRIVATE-COPY')&&!options.body.includes('private-learner'));
      return new Response(JSON.stringify({usage:{total_tokens:40},choices:[{message:{content:JSON.stringify({claims:[{type:'subject',label:'Paarden',relevance:'present',sourceId:'s1',quote:'Horses'}]})}}]}));
    }});
  const benchInput={confirm:true,bookId:book.id,revision:bookRevision(benchBook),benchmark:{provider:'groq',model:'second'}};
  assert.deepEqual(benchService.status().benchmarkModels,[{provider:'groq',model:'first'},{provider:'groq',model:'second'}]);
  assert.equal((await benchService.start({...benchInput,benchmark:{provider:'groq',model:'unconfigured'}},actor)).status,'invalid_benchmark_model');
  const beforeBenchBook=structuredClone(benchBook);
  assert.equal((await benchService.start(benchInput,actor)).ok,true);
  assert.equal((await benchService.runOnce()).state,'complete');
  const benchJob=benchService.status().jobs[0];
  assert.deepEqual(benchJob.used,{ai:1,search:0,pages:0,covers:0,isbn:0});
  assert.equal(benchJob.result.analysisModel,'second');assert.equal(benchJob.result.benchmarkMetrics[0].reportedTokens,40);
  assert.equal(benchJob.result.claims[0].conceptId,'horses');
  assert.deepEqual(benchDb.books[0],beforeBenchBook);assert.deepEqual(benchDb.aiBookResearch.knowledge,{});
  assert.equal(benchService.previewBatch({maxBooks:1,limits:body.limits},actor).books[0].bookId,book.id,'benchmark must not suppress normal collection research');
  assert.equal((await benchService.approveClaims({jobId:benchJob.id,revision:benchJob.reviewRevision,claimIds:[benchJob.result.claims[0].id],confirm:true},actor)).status,'stale_review');
  assert.equal((await benchService.start(benchInput,actor)).ok,true);
  recordCheck(benchDb,benchBook,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,tags:['Baking']}},{source:'easycb',now:new Date(now)});
  await benchService.runOnce();
  assert.equal(benchCalls.length,1);assert.equal(benchService.status().jobs[0].error,'benchmark_evidence_changed');
  assert.equal(benchService.status().jobs[0].used.ai,0);
  // Retention pressure must never turn a previously researched edition
  // back into a collection candidate just because benchmarks are run.
  const benchTemplate=structuredClone(benchDb.aiBookResearch.jobs[0]);
  const normalHistory={...structuredClone(benchTemplate),id:'regular-history',state:'complete'};
  delete normalHistory.benchmark;
  benchDb.aiBookResearch.jobs=[normalHistory,...Array.from({length:599},(_,i)=>({...structuredClone(benchTemplate),id:'old-bench-'+i,state:'complete'}))];
  assert.equal(benchService.previewBatch({maxBooks:1,limits:body.limits},actor).books.length,0);
  assert.equal((await benchService.start(benchInput,actor)).ok,true);
  assert.equal(benchDb.aiBookResearch.jobs.length,600);
  assert.equal(benchDb.aiBookResearch.jobs.some(j=>j.id==='regular-history'),true);
  assert.equal(benchDb.aiBookResearch.jobs.some(j=>j.id==='old-bench-0'),false);
  assert.equal(benchService.previewBatch({maxBooks:1,limits:body.limits},actor).books.length,0);
  // When the entire bounded history consists of regular research, a
  // benchmark is rejected rather than removing any of those results.
  benchDb.aiBookResearch.jobs=Array.from({length:600},(_,i)=>({...structuredClone(normalHistory),id:'regular-'+i}));
  assert.equal((await benchService.start(benchInput,actor)).status,'review_limit');
  assert.equal(benchDb.aiBookResearch.jobs.length,600);
  assert.ok(benchDb.aiBookResearch.jobs.every(j=>!j.benchmark));
  const batchDb=database();
  batchDb.books.push({...structuredClone(book),id:'book2',title:'Ander boek',metadataIsbn:'9789048863228'}, {...structuredClone(book),id:'hidden',title:'Verborgen',catalogHidden:true});
  const {collectionPlan,enqueueCollection,changeBatch,batchView}=require('../book-ai-research-service');
  const batchInput={maxBooks:3,limits:body.limits};
  const plan=collectionPlan(batchDb,batchInput);
  assert.equal(plan.books.length,2);assert.equal(plan.totals.maxAiRequests,2);assert.equal(batchDb.aiBookResearch,undefined);
  assert.equal(enqueueCollection(batchDb,{actorId:'teacher',input:{...batchInput,confirm:true,revision:plan.revision},now}).status,'forbidden');
  assert.equal(enqueueCollection(batchDb,{actorId:actor,input:{...batchInput,confirm:true,revision:'bad'},now}).status,'stale_plan');
  assert.equal(enqueueCollection(batchDb,{actorId:actor,input:{...batchInput,confirm:true,revision:plan.revision},now}).ok,true);
  assert.equal(batchDb.aiBookResearch.jobs.length,2);
  const firstBatch=claimJob(batchDb,now);assert.ok(firstBatch);assert.equal(claimJob(batchDb,now),null);
  finishJob(batchDb,firstBatch.job,{ok:false,status:'paused'},now+1);
  const batchRestored=JSON.parse(JSON.stringify(batchDb));
  assert.equal(batchView(batchRestored.aiBookResearch).state,'paused');assert.equal(claimJob(batchRestored,now+2),null);
  const batch=batchView(batchRestored.aiBookResearch);
  assert.equal(changeBatch(batchRestored,{actorId:actor,input:{confirm:true,batchId:batch.id,revision:batch.revision,action:'resume'},now:now+2}).ok,true);
  const secondBatch=claimJob(batchRestored,now+2);assert.ok(secondBatch);assert.notEqual(firstBatch.job.id,secondBatch.job.id);
  finishJob(batchRestored,secondBatch.job,{ok:true,claims:[]},now+3);
  const doneBatch=batchView(batchRestored.aiBookResearch);assert.equal(doneBatch.state,'complete');assert.equal(doneBatch.count,2);assert.equal(doneBatch.counts.paused,1);
  assert.equal(collectionPlan(batchRestored,batchInput).books.length,0);
  // Retain every original batch member and its request accounting after completion.
  assert.equal(batchRestored.aiBookResearch.jobs.every(j=>j.batchId===doneBatch.id),true);
  const queuedDb=database(),timers=[];let failClaim=false,networkCalls=0;
  const retryService=createResearchService({settings,loadDb:()=>queuedDb,now:()=>now,
    commit:async fn=>{if(failClaim){failClaim=false;throw Error('temporary database lock');}return fn(queuedDb);},
    fetchImpl:async()=>{networkCalls++;return new Response(JSON.stringify({usage:{credits:1},results:[]}));},
    setTimer:(callback,delay)=>{const entry={callback,delay};timers.push(entry);return entry;},clearTimer:()=>{}});
  assert.equal((await retryService.start(body,actor)).ok,true);
  failClaim=true;
  const retryResult=await timers.shift().callback();
  assert.equal(retryResult.status,'research_error');
  assert.equal(queuedDb.aiBookResearch.jobs[0].state,'queued');
  assert.equal(networkCalls,0);
  assert.equal(timers.length,1);
  assert.equal(timers[0].delay,1000);
  await timers.shift().callback();
  assert.notEqual(queuedDb.aiBookResearch.jobs[0].state,'queued');
  assert.ok(networkCalls>0);
  retryService.stop();
  console.log('book AI research service tests passed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
