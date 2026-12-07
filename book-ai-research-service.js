'use strict';
const {createHash,randomUUID}=require('node:crypto');
const {createResearchDebug}=require('./book-ai-research-debug');
const {workKey}=require('./book-free-metadata');
const {validConfig,publicStatus,publicLimits,createCoordinator}=require('./book-ai-coordinator');
const {validSearchConfig,createSearchCoordinator,researchBook}=require('./book-research-search');
const {targetFor,sourceReference,pageMatchesTarget,approvedKnowledge,cachedResearchSources,verifiedStructuredConcepts,prepareAnalysisEvidence,validClaimContent,needsIndependentReview,analyzeBook}=require('./book-research-knowledge');
const {collectEditionObservations,mergeEditionObservations,importExistingEditionEvidence,editionView,applySafeEditionChanges}=require('./book-ai-edition-evidence');
const {importCoverCandidates,pageCoverCandidates,mergeCoverCandidates,measureCover,assessVision,pendingCandidate,recordAssessment,recordVision,coverView,safeMissingCoverChoice,applyMissingCover,upgradeBaseline,primaryUpgradeCandidates,compareCoverPair,safeUpgradeChoice,applyCoverUpgrade,latestCoverAudits,coverUndoMatches,restoreAutoCover}=require('./book-ai-cover-selection');
const {downloadCover}=require('./lib/cover-assets');
const {shouldProbe,recordCheck}=require('./book-enrichment-trial');
// These existing providers are public/free bibliographic lookups. Sources
// needing separately configured credentials are not newly probed here.
const DIRECT_FREE_SOURCES=['boekenbase','bureau_isbn','easycb','open_library'];
const MAX_JOBS=600,MAX_BATCH=20,LEASE_MS=10*60*1000;
const BENCHMARK_VERSION=13;
const BENCHMARK_INPUT_BYTES=3800;
const BENCHMARK_LIMITS=Object.freeze({maxQueries:0,maxPages:0,maxAiRequests:1,maxSearchRequests:0,maxIsbnLookups:0,maxCoverCandidates:0});
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const keys={groq:'BOEKENBAAI_GROQ_API_KEY',cloudflare:'BOEKENBAAI_CLOUDFLARE_API_KEY',
  openrouter:'BOEKENBAAI_OPENROUTER_API_KEY',gemini:'BOEKENBAAI_GEMINI_API_KEY',zai:'BOEKENBAAI_ZAI_API_KEY',
  exa:'BOEKENBAAI_EXA_API_KEY',tavily:'BOEKENBAAI_TAVILY_API_KEY'};
function readResearchConfig(env=process.env){
  let raw;
  try{raw=JSON.parse(env.BOEKENBAAI_AI_RESEARCH_CONFIG||'{}');}catch{return {enabled:false,ai:[],search:[],error:'invalid_config'};}
  const analysisInputBytes=raw?.analysisInputBytes??24000;
  if(!Number.isSafeInteger(analysisInputBytes)||analysisInputBytes<2000||analysisInputBytes>24000)
    return {enabled:false,ai:[],search:[],error:'invalid_config'};
  const pick=(list,validate)=>{
    if(!Array.isArray(list)||list.length>20)return [];
    const result=[],seen=new Set();
    for(const c of list){
      if(!c||!Object.hasOwn(keys,c.id)||seen.has(c.id))continue;
      seen.add(c.id);
      // Keys never come from the JSON config or a request body.
      const candidate={...c,apiKey:env[keys[c.id]]||''};
      if(validate(candidate))result.push(candidate);
    }
    return result;
  };
  const ai=pick(raw?.ai,validConfig),search=pick(raw?.search,validSearchConfig);
  const reviewer=raw?.reviewer??null;
  if(reviewer&&(!ai.some(c=>c.id===reviewer.provider&&c.models.includes(reviewer.model))||!ai.some(c=>c.id!==reviewer.provider||c.models.some(m=>m!==reviewer.model))))
    return {enabled:false,ai:[],search:[],error:'invalid_reviewer'};
  return {reviewer:reviewer?{provider:reviewer.provider,model:reviewer.model}:null,enabled:env.BOEKENBAAI_AI_RESEARCH_ENABLED==='true'&&ai.length>0&&search.length>0,ai,search,analysisInputBytes,
    autoKnowledge:env.BOEKENBAAI_AI_AUTO_KNOWLEDGE==='true',autoEdition:env.BOEKENBAAI_AI_AUTO_EDITION==='true',autoCover:env.BOEKENBAAI_AI_AUTO_COVER==='true',autoCoverUpgrade:env.BOEKENBAAI_AI_AUTO_COVER_UPGRADE==='true',error:null};
}
function benchmarkModels(settings){
  return (settings.ai||[]).filter(validConfig).flatMap(c=>c.models.map(model=>({provider:c.id,model})));
}
function benchmarkEvidence(db,book){
  const pages=cachedResearchSources(db,book),evidence=prepareAnalysisEvidence(book,pages,BENCHMARK_INPUT_BYTES);
  if(!evidence.length)return null;
  return {pages,sourceCount:evidence.length,hash:digest([BENCHMARK_VERSION,targetFor(book),evidence.map(e=>[e.id,e.url,e.provider,e.hash,e.scope,e.sourceKind])])};
}
function pinnedBenchmarkProviders(settings,benchmark){
  const c=(settings.ai||[]).find(x=>x.id===benchmark.provider&&validConfig(x)&&x.models.includes(benchmark.model));
  if(!c)return [];
  // A text-only benchmark uses exactly one explicitly selected model. No
  // fallback, no image processing and no provider configuration changes.
  const {visionModels,pairVisionModels,visionInputTokenCeiling,...textOnly}=c;
  return [{...textOnly,models:[benchmark.model]}];
}
function activeAdmin(db,id){
  return typeof id==='string'&&Boolean((db.users||[]).find(u=>u.id===id&&u.role==='admin'
    &&u.active!==false&&u.isActive!==false&&u.disabled!==true&&u.status!=='inactive'));
}
function bookRevision(book){
  return digest([book.id,workKey(book),book.themesCleared===true,book.catalogHidden===true,book.personalLoanOnly===true,book.description,book.manualThemes,
    book.tags,book.publisher,book.pageCount,book.language,book.publishedYear,book.coverUrl,book.localCoverUrl,book.coverCrop,book.importProvenance?.fieldSources]);
}
function eligible(book){return Boolean(targetFor(book)&&book.themesCleared!==true&&book.catalogHidden!==true);}
function store(db,create=false){
  if(db.aiBookResearch===undefined&&create)db.aiBookResearch={version:1,jobs:[],knowledge:{}};
  const s=db.aiBookResearch;
  if(s===undefined)return null;
  if(!s||s.version!==1||!Array.isArray(s.jobs)||!s.knowledge||typeof s.knowledge!=='object'||Array.isArray(s.knowledge))
    throw Error('invalid_research_store');
  return s;
}
function expire(s,now){
  for(const j of s.jobs)if(j.state==='running'&&(!Number.isSafeInteger(j.leaseUntil)||j.leaseUntil<=now)){
    j.state='interrupted';j.error='interrupted';j.finishedAt=Number.isSafeInteger(j.leaseUntil)?j.leaseUntil:now;delete j.lease;delete j.leaseUntil;
    if(s.batch&&j.batchId&&s.batch.id===j.batchId&&s.batch.state==='running'){s.batch.state='paused';s.batch.reason='interrupted';}
    settleBatch(s,j,now);
  }
}
function limitsFor(input){
  const out={};
  for(const [key,max] of Object.entries({maxQueries:8,maxPages:12,maxAiRequests:16,maxSearchRequests:16})){
    if(!Number.isSafeInteger(input?.[key])||input[key]<1||input[key]>max)return null;
    out[key]=input[key];
  }
  if(input?.maxIsbnLookups!==undefined){
    if(!Number.isSafeInteger(input.maxIsbnLookups)||input.maxIsbnLookups<0||input.maxIsbnLookups>DIRECT_FREE_SOURCES.length)return null;
    out.maxIsbnLookups=input.maxIsbnLookups;
  }
  if(input?.maxCoverCandidates!==undefined){
    if(!Number.isSafeInteger(input.maxCoverCandidates)||input.maxCoverCandidates<0||input.maxCoverCandidates>8)return null;
    out.maxCoverCandidates=input.maxCoverCandidates;
  }
  return out;
}
function resumeRevision(job){
  return digest([job.id,job.revision,job.state,job.used,job.checkpoint,job.reviewProgress||null,job.finishedAt,job.resumeCount||0]);
}
function remainingPageAttempts(job){
  // Old draft jobs without the pre-request counter cannot safely reclaim
  // page allowance after a crash. New jobs reserve every attempt first.
  return Number.isSafeInteger(job.used?.pages)&&job.used.pages>=0&&job.used.pages<=job.limits.maxPages
    ?job.limits.maxPages-job.used.pages:0;
}
function canResume(job){
  if(!['paused','interrupted'].includes(job.state))return false;
  // A checkpointed writer draft can always be finalized for manual review,
  // even when an interrupted final request already consumed the allowance.
  if(Array.isArray(job.reviewProgress?.original))return true;
  return remainingPageAttempts(job)>0&&job.used.ai<job.limits.maxAiRequests
    &&(Boolean(job.checkpoint?.sourceUrls?.length||job.checkpoint?.candidateUrls?.length||job.checkpoint?.pendingUrls?.length)
      ||((job.checkpoint?.intents?.length||0)<job.limits.maxQueries&&job.used.search<job.limits.maxSearchRequests));
}
function resumeJob(db,{actorId,jobId,revision,confirm,now}){
  if(!activeAdmin(db,actorId))return {ok:false,status:'forbidden'};
  if(confirm!==true||typeof jobId!=='string'||typeof revision!=='string')return {ok:false,status:'invalid_request'};
  const s=store(db);if(!s)return {ok:false,status:'stale_job'};
  expire(s,now);
  const job=s.jobs.find(j=>j.id===jobId);
  if(!job||resumeRevision(job)!==revision||!getLiveBook(db,job))return {ok:false,status:'stale_job'};
  if(s.jobs.some(j=>['queued','running'].includes(j.state)))return {ok:false,status:'busy'};
  if(!canResume(job))return {ok:false,status:'job_limit'};
  if(job.batchId){const batch=s.batch;if(batch?.id===job.batchId&&['running','paused'].includes(batch.state))return {ok:false,status:'busy'};job.independentResume=true;}
  job.state='queued';job.resumeCount=(job.resumeCount||0)+1;
  delete job.error;delete job.finishedAt;
  // No allowance is reset or extended.
  return {ok:true,job:publicJob(job,now)};
}
function publicJob(job,now,edition=[],covers=null){
  const expired=job.state==='running'&&job.leaseUntil<=now;
  const result=job.result?{...job.result,claims:(job.result.claims||[]).map(c=>validClaimContent(c)?c:{...c,invalidContent:true})}:null;
  const view=expired?{...job,state:'interrupted',finishedAt:job.leaseUntil}:job;
  return {id:job.id,bookId:job.bookId,title:job.title,author:job.author,isbn:job.isbn,
    batchId:job.batchId||null,state:expired?'interrupted':job.state,error:expired?'interrupted':job.error||null,
    limits:job.limits,used:job.used,createdAt:job.createdAt,finishedAt:job.finishedAt||null,
    result,benchmark:job.benchmark||null,isbnAttempts:job.isbnAttempts||[],checkpoint:job.checkpoint||null,edition,covers,canResume:canResume(view),resumeRevision:canResume(view)?resumeRevision(view):null,reviewRevision:result?reviewRevision(job):null,approvedIds:job.approvedIds||[]};
}
function reviewRevision(job){return digest([job.id,job.revision,job.result,job.approvedIds||[]]);}
function makeRoom(s,count,benchmarkOnly=false){
  if(s.jobs.length+count<=MAX_JOBS)return true;
  const protectedIds=new Set(s.batch?.jobIds||[]);
  const removable=s.jobs.filter(j=>!protectedIds.has(j.id)&&(
    ['complete','error','stale','cancelled'].includes(j.state)||
    (j.benchmark&&j.state==='interrupted')||
    j.state==='review'&&(j.result?.claims||[]).every(c=>(j.approvedIds||[]).includes(c.id))
  ));
  // Benchmarks may never evict regular research or its collection history.
  // Normal research preferentially replaces disposable benchmark results.
  const candidates=[...removable.filter(j=>j.benchmark),...(!benchmarkOnly?removable.filter(j=>!j.benchmark):[])];
  const need=s.jobs.length+count-MAX_JOBS;
  if(candidates.length<need)return false;
  const remove=new Set(candidates.slice(0,need).map(j=>j.id));
  s.jobs=s.jobs.filter(j=>!remove.has(j.id));return true;
}
function appendJob(db,s,{actorId,book,revision,limits,now,batchId=null,benchmark=null}){
  const target=targetFor(book);
  const job={id:randomUUID(),actorId,bookId:book.id,identity:workKey(book),revision,title:target.title,author:target.author,
    isbn:target.isbn,state:'queued',limits:{...limits},used:{ai:0,search:0,pages:0,covers:0,isbn:0},pageAttemptKeys:[],coverAttemptIds:[],isbnAttempts:[],createdAt:now,approvedIds:[],
    ...(batchId?{batchId}:{}),...(benchmark?{benchmark}:{})};
  if(!benchmark){
    importExistingEditionEvidence(db,s,book,now);
    importCoverCandidates(db,s,book,now);
  }
  s.jobs.push(job);
  return job;
}
function collectionPlan(db,input){
  const maxBooks=input?.maxBooks,limits=limitsFor(input?.limits);
  if(!Number.isSafeInteger(maxBooks)||maxBooks<1||maxBooks>MAX_BATCH||!limits)return {ok:false,status:'invalid_request'};
  const s=store(db),seen=new Set(),books=[];
  const attempted=new Set((s?.jobs||[]).filter(j=>!j.benchmark&&['review','complete','paused','interrupted','error','queued','running'].includes(j.state))
    .map(j=>j.identity+'\0'+j.revision));
  for(const book of db.books||[]){
    if(!eligible(book)||typeof book.id!=='string')continue;
    const identity=workKey(book),revision=bookRevision(book);
    if(seen.has(identity))continue;
    seen.add(identity);
    if(attempted.has(identity+'\0'+revision)||s?.collectionHistory?.[digest(identity)]===revision)continue;
    const missing=['description','publisher','publishedYear','pageCount','language','coverUrl'].filter(k=>!book[k]).length;
    books.push({bookId:book.id,...targetFor(book),revision,missing});
  }
  books.sort((a,b)=>b.missing-a.missing||a.title.localeCompare(b.title,'nl')||a.bookId.localeCompare(b.bookId));
  const selected=books.slice(0,maxBooks);
  const totals=Object.fromEntries(Object.entries(limits).map(([k,v])=>[k,v*selected.length]));
  return {ok:true,maxBooks,limits,books:selected,remaining:books.length-selected.length,totals,
    revision:digest([maxBooks,limits,selected])};
}
function batchView(s){
  const b=s?.batch;if(!b)return null;
  const jobs=s.jobs.filter(j=>j.batchId===b.id),counts={},used={ai:0,search:0,pages:0,covers:0,isbn:0};
  for(const j of jobs){
    counts[j.state]=(counts[j.state]||0)+1;
    for(const k of Object.keys(used))used[k]+=j.used?.[k]||0;
  }
  return {id:b.id,state:b.state,reason:b.reason||null,createdAt:b.createdAt,finishedAt:b.finishedAt||null,
    count:b.jobIds.length,totals:b.totals,counts,used,revision:digest([b.id,b.state,b.reason,jobs.map(j=>[j.id,j.state,j.used])])};
}
function enqueueCollection(db,{actorId,input,now}){
  if(!activeAdmin(db,actorId))return {ok:false,status:'forbidden'};
  if(input?.confirm!==true||typeof input.revision!=='string')return {ok:false,status:'invalid_request'};
  const plan=collectionPlan(db,input);
  if(!plan.ok)return plan;
  if(plan.revision!==input.revision)return {ok:false,status:'stale_plan'};
  if(!plan.books.length)return {ok:false,status:'no_books'};
  const s=store(db,true);expire(s,now);
  if(s.jobs.some(j=>['queued','running'].includes(j.state)))return {ok:false,status:'busy'};
  if(!makeRoom(s,plan.books.length))return {ok:false,status:'review_limit'};
  const batch={id:randomUUID(),actorId,state:'running',createdAt:now,totals:plan.totals,jobIds:[]};
  for(const target of plan.books){
    const book=db.books.find(b=>b.id===target.bookId);
    const job=appendJob(db,s,{actorId,book,revision:target.revision,limits:plan.limits,now,batchId:batch.id});
    batch.jobIds.push(job.id);
  }
  s.batch=batch;
  return {ok:true,batch:batchView(s)};
}
function settleBatch(s,job,now){
  const b=s.batch;
  if(!b||b.id!==job.batchId)return;
  if(['review','complete'].includes(job.state)){
    s.collectionHistory??={};s.collectionHistory[digest(job.identity)]=job.revision;
  }
  if(['error','paused','interrupted'].includes(job.state)&&b.state==='running'){
    b.state='paused';b.reason=job.error||job.state;
  }
  if(b.state!=='cancelled'&&!s.jobs.some(j=>j.batchId===b.id&&['queued','running'].includes(j.state))){
    b.state='complete';b.finishedAt=now;
  }
}
function changeBatch(db,{actorId,input,now}){
  if(!activeAdmin(db,actorId))return {ok:false,status:'forbidden'};
  const s=store(db);if(!s?.batch)return {ok:false,status:'stale_plan'};
  expire(s,now);
  const b=s.batch,view=batchView(s);
  if(input?.confirm!==true||input.batchId!==b.id||input.revision!==view.revision)return {ok:false,status:'stale_plan'};
  if(input.action==='pause'&&b.state==='running'){
    b.state='paused';b.reason='manual';
  }else if(input.action==='resume'&&b.state==='paused'&&b.actorId===actorId
    &&!s.jobs.some(j=>j.state==='running')&&s.jobs.some(j=>j.batchId===b.id&&j.state==='queued')){
    b.state='running';delete b.reason;
  }else if(input.action==='cancel'&&['running','paused'].includes(b.state)){
    // Finish an in-flight job under its original caps; never start another.
    b.state='cancelled';b.finishedAt=now;
    for(const j of s.jobs)if(j.batchId===b.id&&j.state==='queued'){j.state='cancelled';j.finishedAt=now;}
  }else return {ok:false,status:'invalid_request'};
  return {ok:true,batch:batchView(s)};
}
function enqueue(db,{actorId,bookId,revision,confirm,limits,now,benchmark=null}){
  if(!activeAdmin(db,actorId))return {ok:false,status:'forbidden'};
  if(confirm!==true||typeof bookId!=='string'||bookId.length>200||typeof revision!=='string'||!limits)
    return {ok:false,status:'invalid_request'};
  const book=(db.books||[]).find(b=>b.id===bookId);
  if(!eligible(book)||bookRevision(book)!==revision)return {ok:false,status:'stale_book'};
  let benchmarkRun=null;
  if(benchmark){
    const evidence=benchmarkEvidence(db,book);
    if(!evidence)return {ok:false,status:'no_benchmark_evidence'};
    benchmarkRun={provider:benchmark.provider,model:benchmark.model,version:BENCHMARK_VERSION,evidenceHash:evidence.hash,sourceCount:evidence.sourceCount};
    limits={...BENCHMARK_LIMITS};
  }
  const s=store(db,true);expire(s,now);
  if(s.jobs.some(j=>['queued','running'].includes(j.state)))return {ok:false,status:'busy'};
  // Never evict unreviewed content or a resumable job.
  if(!makeRoom(s,1,Boolean(benchmarkRun)))return {ok:false,status:'review_limit'};
  const job=appendJob(db,s,{actorId,book,revision,limits,now,benchmark:benchmarkRun});
  return {ok:true,job:publicJob(job,now,editionView(s,book),coverView(s,book))};
}
function getLiveBook(db,job){
  const book=(db.books||[]).find(b=>b.id===job.bookId);
  return activeAdmin(db,job.actorId)&&eligible(book)&&workKey(book)===job.identity
    &&bookRevision(book)===job.revision?book:null;
}
function claimJob(db,now){
  const s=store(db);if(!s)return null;
  expire(s,now);
  if(s.jobs.some(j=>j.state==='running'))return null;
  const job=s.jobs.find(j=>j.state==='queued'&&(!j.batchId||j.independentResume===true||s.batch?.id===j.batchId&&s.batch.state==='running'));
  if(!job)return null;
  const book=getLiveBook(db,job);
  if(!book){job.state='stale';job.error='stale_book';job.finishedAt=now;settleBatch(s,job,now);return null;}
  job.state='running';job.lease=randomUUID();job.leaseUntil=now+LEASE_MS;
  return {job:structuredClone(job),book:structuredClone(book)};
}
function independentReviewSlots(limits,reviewEnabled){
  return reviewEnabled&&limits.maxAiRequests>=3?Math.max(0,Math.min(2,limits.maxQueries-2,limits.maxSearchRequests-2)):0;
}
function reserveForJob(db,claim,kind,purpose,now,run,reviewEnabled=false){
  const job=store(db)?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now||!getLiveBook(db,job))
    return {ok:false,status:'stale_job'};
  const max=kind==='ai'?job.limits.maxAiRequests:job.limits.maxSearchRequests;
  // Do not let planning consume the final analysis allowance.
  const extra=independentReviewSlots(job.limits,reviewEnabled);
  const ceiling=kind==='ai'&&purpose==='plan'?max-(reviewEnabled?(extra?3:2):1)
    :kind==='ai'&&purpose==='analysis'&&reviewEnabled?max-(extra?2:1)
    :kind==='ai'&&purpose==='review_plan'?max-1
    :kind==='search'&&purpose==='initial_search'&&extra?max-extra:max;
  if(job.used[kind]>=ceiling)return {ok:false,status:'job_limit'};
  const permit=run();
  if(permit?.ok){job.used[kind]++;job.leaseUntil=now+LEASE_MS;}
  return permit;
}
function reservePageAttempt(db,claim,url,revalidating,now){
  const job=store(db)?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now||!getLiveBook(db,job)
    ||remainingPageAttempts(job)<=0||!Array.isArray(job.pageAttemptKeys))return false;
  const ref=sourceReference(url);
  if(!ref)return false;
  const key=digest(ref);
  const repeated=job.pageAttemptKeys.includes(key);
  // Only an explicit resume may reread an already verified source. A fresh
  // search cannot retry an already attempted URL in another search direction.
  if(repeated&&!(job.resumeCount>0&&revalidating===true&&(job.checkpoint?.sourceUrls?.includes(ref)||job.checkpoint?.candidateUrls?.includes(ref))))return false;
  if(!repeated)job.pageAttemptKeys.push(key);
  job.used.pages++;
  job.leaseUntil=now+LEASE_MS;
  return true;
}
function recordCheckpoint(db,claim,checkpoint,now){
  const s=store(db),job=s?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now)return false;
  const book=getLiveBook(db,job);
  if(!book||!['search_started','sources_pending','search_finished','analysis_ready','review_ready'].includes(checkpoint?.phase))return false;
  const progress=checkpoint.reviewProgress;
  if(progress){
    // This is an internal server checkpoint, never a request body. Save
    // only normalized draft proposals and safe, bounded planning data.
    if(!Array.isArray(progress.original)||progress.original.length>40||progress.original.some(c=>c.identity!==job.identity||c.status!=='proposed'||!validClaimContent(c))
      ||!Array.isArray(progress.sourceRefs)||progress.sourceRefs.length>12||!Array.isArray(progress.metrics)||progress.metrics.length>job.limits.maxAiRequests
      ||(progress.queries!==null&&(!Array.isArray(progress.queries)||progress.queries.length>2))||Buffer.byteLength(JSON.stringify(progress),'utf8')>2000000)return false;
  }
  const target=targetFor(book);
  const urls=[...new Set([...(job.checkpoint?.sourceUrls||[]),...(Array.isArray(checkpoint.pages)?checkpoint.pages:[]).slice(0,12)
    .filter(p=>pageMatchesTarget(target,p)).map(p=>sourceReference(p.sourceUrl)).filter(Boolean)])].slice(0,12);
  const intents=(Array.isArray(checkpoint.intents)?checkpoint.intents:[]).filter(x=>typeof x==='string'&&/^[a-z]{1,30}$/.test(x)).slice(0,8);
  const pageAttempts=checkpoint.pageAttempts;
  if(!Number.isSafeInteger(pageAttempts)||pageAttempts<0||pageAttempts>job.limits.maxPages
    ||pageAttempts<(job.used.pages||0))return false;
  if(progress)job.reviewProgress=structuredClone(progress);
  job.used.pages=pageAttempts;
  // Never persist raw snippets, research text or prompts. Retain the verified
  // URLs, completed/started intent progress and exact edition observations.
  importExistingEditionEvidence(db,s,book,now);
  mergeEditionObservations(s,book,collectEditionObservations(book,checkpoint.pages),now);
  importCoverCandidates(db,s,book,now);
  mergeCoverCandidates(s,book,pageCoverCandidates(book,checkpoint.pages),now);
  const pendingUrls=[...new Set((Array.isArray(checkpoint.pendingUrls)?checkpoint.pendingUrls:[]).slice(0,8).map(sourceReference).filter(Boolean))]
    .filter(url=>!urls.includes(url)&&!job.pageAttemptKeys?.includes(digest(url)));
  const candidateUrls=[...new Set([...(job.checkpoint?.candidateUrls||[]),...(Array.isArray(checkpoint.candidateUrls)?checkpoint.candidateUrls:[])].map(sourceReference).filter(Boolean))].filter(url=>job.pageAttemptKeys?.includes(digest(url))).slice(0,12);
  job.checkpoint={phase:checkpoint.phase,intents,sourceUrls:urls,candidateUrls,pendingUrls,pageAttempts,
    completedSearches:Number.isSafeInteger(checkpoint.completedSearches)?checkpoint.completedSearches:(Array.isArray(checkpoint.attempts)?checkpoint.attempts:[]).length,
    sourceDiagnostics:(checkpoint.sourceDiagnostics||[]).slice(0,48),updatedAt:now};
  job.leaseUntil=now+LEASE_MS;
  return true;
}
function isbnJobWithAllowance(db,claim,now){
  const job=store(db)?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now
    ||!Number.isSafeInteger(job.limits.maxIsbnLookups)||!Number.isSafeInteger(job.used?.isbn)||job.used.isbn<0
    ||job.used.isbn>=job.limits.maxIsbnLookups||!Array.isArray(job.isbnAttempts))return null;
  return job;
}
function reserveIsbnLookup(db,claim,source,now){
  const job=isbnJobWithAllowance(db,claim,now);
  if(!job||!DIRECT_FREE_SOURCES.includes(source)||job.isbnAttempts.some(x=>x.source===source))return false;
  const book=getLiveBook(db,job);
  if(!book||!shouldProbe(db,book,false,source))return false;
  job.used.isbn++;job.isbnAttempts.push({source,status:'started',at:now});job.leaseUntil=now+LEASE_MS;
  return true;
}
function finishIsbnLookup(db,claim,source,result,now){
  const s=store(db),job=s?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now)return false;
  const attempt=job.isbnAttempts?.find(x=>x.source===source&&x.status==='started'),book=getLiveBook(db,job);
  if(!attempt||!book)return false;
  const checked=recordCheck(db,book,result,{source,now:new Date(now)});
  attempt.status=String(checked.status||'error').slice(0,40);attempt.finishedAt=now;
  importExistingEditionEvidence(db,s,book,now);importCoverCandidates(db,s,book,now);
  job.leaseUntil=now+LEASE_MS;return true;
}
function reserveCoverAssessment(db,claim,now,allowVision=false,allowStorageRetry=false,allowPair=false){
  const s=store(db),job=s?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now
    ||!Number.isSafeInteger(job.limits.maxCoverCandidates)||!Number.isSafeInteger(job.used.covers)
    ||job.used.covers>=job.limits.maxCoverCandidates||!Array.isArray(job.coverAttemptIds))return null;
  const book=getLiveBook(db,job);if(!book)return null;
  // A new explicit allowance may recover bytes for a previously assessed
  // cover after storage failure or later activation of automatic application.
  const retry=allowStorageRetry?safeMissingCoverChoice(db,s,book):null;
  const c=retry&&!job.coverAttemptIds.includes(retry.id)?retry:pendingCandidate(s,book,job.coverAttemptIds,allowVision)
    ||(allowPair?primaryUpgradeCandidates(db,s,book).find(x=>!job.coverAttemptIds.includes(x.id)):null);
  if(!c)return null;
  job.coverAttemptIds.push(c.id);job.used.covers++;job.leaseUntil=now+LEASE_MS;
  return {id:c.id,url:c.url,previousHash:c.assessment?.contentHash||c.contentHash||null};
}
function finishCoverAssessment(db,claim,id,result,now){
  const s=store(db),job=s?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now||!job.coverAttemptIds?.includes(id))return false;
  const book=getLiveBook(db,job);if(!book)return false;
  return recordAssessment(s,book,id,result,now);
}
function finishCoverVision(db,claim,id,contentHash,result,now){
  const s=store(db),job=s?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now||!job.coverAttemptIds?.includes(id))return false;
  const book=getLiveBook(db,job);
  return Boolean(book&&recordVision(s,book,id,contentHash,result,now));
}
function applyStructuredKnowledge(db,s,book,now){
  const key=digest(workKey(book)),existing=s.knowledge[key]||{identity:workKey(book),claims:[]};
  if(existing.identity!==workKey(book)||!Array.isArray(existing.claims))return [];
  const merged=new Map(existing.claims.map(c=>[c.id,c])),added=[];
  const existingConcepts=new Set(existing.claims.filter(c=>c.status==='approved'&&c.conceptId).map(c=>c.conceptId));
  for(const claim of verifiedStructuredConcepts(db,book)){
    if(existingConcepts.has(claim.conceptId)||merged.size>=200)continue;
    const id=digest(['structured_metadata',claim.conceptId,claim.sourceProvider,claim.sourceHash]);
    const entry={...claim,id,approvedAt:now};
    merged.set(id,entry);existingConcepts.add(claim.conceptId);
    added.push({id,label:claim.label,type:claim.type,sourceProvider:claim.sourceProvider,relevance:claim.relevance});
  }
  if(added.length)s.knowledge[key]={identity:workKey(book),claims:[...merged.values()]};
  return added;
}
function finishJob(db,claim,result,now,{autoEdition=false,autoKnowledge=false,preparedCover=null,coverComparison=null}={}){
  const job=store(db)?.jobs.find(j=>j.id===claim.id);
  if(!job||job.state!=='running'||job.lease!==claim.lease||job.leaseUntil<=now)return {ok:false,status:'stale_job'};
  delete job.lease;delete job.leaseUntil;job.finishedAt=now;
  if(!getLiveBook(db,job)){job.state='stale';job.error='stale_book';settleBatch(store(db),job,now);return {ok:false,status:'stale_book'};}
  if(!result||typeof result!=='object'){job.state='error';job.error='research_error';settleBatch(store(db),job,now);return {ok:false,status:'research_error'};}
  const claims=(result.ok&&Array.isArray(result.claims)?result.claims:[]).filter(c=>c.identity===job.identity&&c.status==='proposed'&&validClaimContent(c))
    .slice(0,40).map(c=>({...c,id:digest([c.type,c.label,c.sourceUrl,c.sourceProvider||null,c.sourceHash,...(Array.isArray(c.support)?c.support.map(x=>[x.sourceUrl,x.sourceHash,x.quoteHash]):[]),...(c.description?[['description',c.description]]:[])])}));
  // Durable outputs contain only controlled proposals/diagnostics; no raw
  // search payload, prompt, source body, provider key or learner data.
  const previousAnalysis=Array.isArray(job.result?.analysisMetrics)?job.result.analysisMetrics:[];
  job.result={status:result.status||'research_error',coverage:result.coverage||{},attempts:result.attempts||[],
    sourceCount:result.sourceCount||0,analysisProvider:result.analysisProvider||null,claims,
    sourceDiagnostics:(result.sourceDiagnostics||job.checkpoint?.sourceDiagnostics||[]).slice(0,48),
    fragmentSourceCount:Number.isSafeInteger(result.fragmentSourceCount)?result.fragmentSourceCount:0,
    candidatePageCount:Number.isSafeInteger(result.candidatePageCount)?result.candidatePageCount:0};
  if(job.benchmark){
    job.result.analysisModel=result.analysisModel||null;
    job.result.benchmarkMetrics=Array.isArray(result.benchmarkMetrics)?result.benchmarkMetrics.slice(0,1):[];
    // Benchmarks are comparable results, never an approval or apply path.
    job.state='complete';if(!result.ok)job.error=result.status||'benchmark_unavailable';
    return {ok:true,state:job.state};
  }
  const newAnalysis=Array.isArray(result.analysisMetrics)?result.analysisMetrics:[];
  if(previousAnalysis.length||newAnalysis.length){
    // A resumed editorial phase already includes its checkpointed metrics.
    // Avoid counting the same call twice in the visible job result.
    let overlap=0;
    if(job.reviewProgress)for(let n=Math.min(previousAnalysis.length,newAnalysis.length);n>0;n--){
      if(JSON.stringify(previousAnalysis.slice(-n))===JSON.stringify(newAnalysis.slice(0,n))){overlap=n;break;}
    }
    job.result.analysisMetrics=[...previousAnalysis,...newAnalysis.slice(overlap)].slice(0,job.limits.maxAiRequests);
  }
  if(result.editorialReview)job.result.editorialReview=result.editorialReview;
  if(result.analysisModel)job.result.analysisModel=result.analysisModel;
  const beforeRevision=job.revision;
  // The opt-in is server-side only. Preserve the reviewed revision after our
  // own safe metadata writes so unrelated content proposals remain usable.
  if(autoEdition&&result.ok){
    const book=getLiveBook(db,job);
    job.result.autoEdition=applySafeEditionChanges(db,store(db),book,now);
    job.revision=bookRevision(book);
  }
  if(autoKnowledge){
    const book=getLiveBook(db,job);
    if(book)job.result.autoKnowledge=applyStructuredKnowledge(db,store(db),book,now);
  }
  if(coverComparison)job.result.coverComparison=coverComparison;
  if(preparedCover){
    const book=getLiveBook(db,job);
    if(book){const change=preparedCover.comparison?applyCoverUpgrade(db,store(db),book,preparedCover,now):applyMissingCover(db,store(db),book,preparedCover,now);
      if(change){job.result.autoCover=change;job.revision=bookRevision(book);}}
  }
  // Rebase only reviews that were valid immediately before our own guarded
  // metadata/cover writes to this exact physical book. A stale manual edit
  // cannot be legitimized by a later trial. Old review tokens also expire.
  if(job.revision!==beforeRevision){
    const root=store(db);
    for(const older of root.jobs){
      if(older.id!==job.id&&older.state==='review'&&older.bookId===job.bookId
        &&older.identity===job.identity&&older.revision===beforeRevision)older.revision=job.revision;
    }
  }
  job.state=result.ok?'review':result.status==='paused'||result.status==='analysis_unavailable'?'paused':'complete';
  if(job.state!=='paused')delete job.reviewProgress;
  if(!result.ok)job.error=result.status||'research_error';
  // Partial search success may still mean quota exhaustion. Stop the series.
  if(job.batchId&&result.status==='partial'&&store(db).batch?.state==='running'){
    store(db).batch.state='paused';store(db).batch.reason='partial_research';
  }
  settleBatch(store(db),job,now);
  return {ok:true,state:job.state};
}
function approve(db,{actorId,jobId,revision,claimIds,confirm,confirmFragments=false,now}){
  if(!activeAdmin(db,actorId))return {ok:false,status:'forbidden'};
  if(confirm!==true||!Array.isArray(claimIds)||!claimIds.length||claimIds.length>40
    ||new Set(claimIds).size!==claimIds.length||claimIds.some(x=>typeof x!=='string'||! /^[a-f0-9]{64}$/.test(x)))
    return {ok:false,status:'invalid_request'};
  const s=store(db),job=s?.jobs.find(j=>j.id===jobId);
  if(!job||job.state!=='review'||reviewRevision(job)!==revision||!getLiveBook(db,job))
    return {ok:false,status:'stale_review'};
  const prior=new Set(job.approvedIds||[]),byId=new Map(job.result.claims.map(c=>[c.id,c]));
  if(claimIds.some(id=>prior.has(id)||!byId.has(id)||!validClaimContent(byId.get(id))))return {ok:false,status:'invalid_claims'};
  if(claimIds.some(id=>needsIndependentReview(byId.get(id)))&&confirmFragments!==true)
    return {ok:false,status:'fragment_confirmation_required'};
  const key=digest(job.identity),existing=s.knowledge[key]||{identity:job.identity,claims:[]};
  if(existing.identity!==job.identity||!Array.isArray(existing.claims))return {ok:false,status:'invalid_store'};
  const merged=new Map(existing.claims.map(c=>[c.id,c]));
  for(const id of claimIds)merged.set(id,{...byId.get(id),status:'approved',approvedAt:now});
  if(merged.size>200)return {ok:false,status:'knowledge_limit'};
  s.knowledge[key]={identity:job.identity,claims:[...merged.values()]};
  job.approvedIds=[...prior,...claimIds];
  // Do not overwrite any existing catalogue field or teacher correction.
  return {ok:true,approved:claimIds.length,revision:reviewRevision(job)};
}
function coverUndoView(db,s,hasCoverAsset){
  const books=new Map((db.books||[]).map(b=>[b.id,b])),out=[];
  for(const entry of latestCoverAudits(s)){
    const book=books.get(entry.bookId);
    if(!coverUndoMatches(book,entry))continue;
    out.push({auditId:entry.id,bookId:book.id,title:book.title,author:book.author,isbn:targetFor(book).isbn,
      revision:bookRevision(book),appliedAt:entry.appliedAt,improved:Boolean(entry.localBefore),
      canRestore:!entry.localBefore||hasCoverAsset(entry.localBefore)});
  }
  return out;
}
function undoCover(db,{actorId,input,now,hasCoverAsset}){
  if(!activeAdmin(db,actorId))return {ok:false,status:'forbidden'};
  if(input?.confirm!==true||typeof input.auditId!=='string'||typeof input.revision!=='string')return {ok:false,status:'invalid_request'};
  const s=store(db);
  if(s)expire(s,now);
  if(s?.jobs.some(j=>['queued','running'].includes(j.state)))return {ok:false,status:'busy'};
  const entry=latestCoverAudits(s).find(x=>x.id===input.auditId);
  const book=entry&&(db.books||[]).find(b=>b.id===entry.bookId);
  if(!coverUndoMatches(book,entry)||bookRevision(book)!==input.revision)return {ok:false,status:'stale_cover'};
  if(entry.localBefore&&!hasCoverAsset(entry.localBefore))return {ok:false,status:'cover_asset_missing'};
  const beforeRevision=bookRevision(book);
  if(!restoreAutoCover(book,entry,actorId,now))return {ok:false,status:'stale_cover'};
  const revision=bookRevision(book);
  for(const j of s.jobs)if(j.state==='review'&&j.bookId===book.id&&j.identity===entry.identity&&j.revision===beforeRevision)j.revision=revision;
  return {ok:true,revision};
}
function createResearchService({settings=readResearchConfig(),loadDb,commit,paused=()=>false,
  fetchImpl=globalThis.fetch,readPages,coverDownloader=downloadCover,saveCoverBuffer=null,hasCoverAsset=()=>false,readCoverBuffer=()=>null,isbnSources=null,isbnGate=null,now=Date.now,autoSchedule=true,setTimer=setTimeout,clearTimer=clearTimeout}={}){
  if(typeof loadDb!=='function'||typeof commit!=='function')throw Error('durable_store_required');
  let running=false,stopped=false,timer=null,claimRetryMs=1000;
  const enabled=settings.enabled===true&&settings.ai?.length>0&&settings.search?.length>0;
  const debug=createResearchDebug({now,secrets:[...(settings.ai||[]),...(settings.search||[])].map(c=>c.apiKey)});
  function status(actorId){
    const db=loadDb(),s=store(db),books=[],seen=new Set();
    for(const b of db.books||[]){
      if(!eligible(b)||seen.has(workKey(b)))continue;
      seen.add(workKey(b));books.push({id:b.id,...targetFor(b),revision:bookRevision(b)});
    }
    return {enabled,researchProtocol:18,reviewer:enabled?settings.reviewer||null:null,debug:activeAdmin(db,actorId)?debug.status(actorId):null,buildCommit:/^[a-f0-9]{40}$/i.test(process.env.SLIPLANE_COMMIT_HASH||'')?process.env.SLIPLANE_COMMIT_HASH:null,auto:{knowledge:enabled&&settings.autoKnowledge===true,edition:enabled&&settings.autoEdition===true,cover:enabled&&settings.autoCover===true,coverUpgrade:enabled&&settings.autoCoverUpgrade===true},
      analysisInputBytes:settings.analysisInputBytes??24000,batch:batchView(s),maxBatch:MAX_BATCH,benchmarkModels:enabled?benchmarkModels(settings):[],configError:settings.error||null,providers:(settings.ai||[]).map(c=>publicStatus(db,c)),
      searchProviders:(settings.search||[]).map(c=>{const x=db.aiResearchQuota?.[c.id];return {provider:c.id,
        unit:c.id==='exa'?'microdollars':'credits',limits:publicLimits(c),blocked:x?.blocked===true,day:x?.day||null,month:x?.month||null};}),
      books,coverUndo:coverUndoView(db,s,hasCoverAsset),jobs:(s?.jobs||[]).slice().reverse().map(j=>{
        const live=(db.books||[]).find(b=>b.id===j.bookId&&workKey(b)===j.identity);
        return publicJob(j,now(),editionView(s,live),coverView(s,live));
      })};
  }
  async function start(input,actorId){
    if(!enabled)return {ok:false,status:'not_configured'};
    if(stopped||paused())return {ok:false,status:'paused'};
    let benchmark=null;
    if(input?.benchmark!==undefined){
      benchmark=benchmarkModels(settings).find(x=>x.provider===input.benchmark?.provider&&x.model===input.benchmark?.model);
      if(!benchmark)return {ok:false,status:'invalid_benchmark_model'};
    }
    const chosen=benchmark?BENCHMARK_LIMITS:limitsFor(input?.limits);
    const capture=input?.debug===true;
    if(capture&&(benchmark||!chosen||(chosen.maxAiRequests!==1&&!(chosen.maxAiRequests===2&&settings.reviewer)&&!(chosen.maxAiRequests===3&&independentReviewSlots(chosen,Boolean(settings.reviewer))))||chosen.maxCoverCandidates>0||chosen.maxIsbnLookups>0
      ||settings.autoKnowledge===true||settings.autoEdition===true||settings.autoCover===true||settings.autoCoverUpgrade===true))
      return {ok:false,status:'debug_requires_single_manual_trial'};
    const result=await commit(db=>paused()?{ok:false,status:'paused'}:enqueue(db,{actorId,bookId:input?.bookId,
      revision:input?.revision,confirm:input?.confirm,limits:chosen,benchmark,now:now()}));
    if(result.ok){if(capture)debug.arm(result.job.id,actorId);schedule();}
    return result;
  }
  function readDebug(input,actorId){
    if(!activeAdmin(loadDb(),actorId))return {ok:false,status:'forbidden'};
    const trace=debug.read(input?.jobId,actorId);
    return trace?{ok:true,trace}:{ok:false,status:'debug_unavailable'};
  }
  function clearDebug(input,actorId){
    if(!activeAdmin(loadDb(),actorId))return {ok:false,status:'forbidden'};
    return debug.remove(input?.jobId,actorId)?{ok:true}:{ok:false,status:'debug_unavailable'};
  }
  function previewBatch(input,actorId){
    const db=loadDb();
    if(!activeAdmin(db,actorId))return {ok:false,status:'forbidden'};
    if(!enabled)return {ok:false,status:'not_configured'};
    return collectionPlan(db,input);
  }
  async function startBatch(input,actorId){
    if(!enabled)return {ok:false,status:'not_configured'};
    if(stopped||paused())return {ok:false,status:'paused'};
    const result=await commit(db=>paused()?{ok:false,status:'paused'}:enqueueCollection(db,{actorId,input,now:now()}));
    if(result.ok)schedule();
    return result;
  }
  async function controlBatch(input,actorId){
    if(!enabled)return {ok:false,status:'not_configured'};
    if(stopped||(paused()&&input?.action==='resume'))return {ok:false,status:'paused'};
    const result=await commit(db=>changeBatch(db,{actorId,input,now:now()}));
    if(result.ok&&input?.action==='resume')schedule();
    return result;
  }
  async function resume(input,actorId){
    if(!enabled)return {ok:false,status:'not_configured'};
    if(stopped||paused())return {ok:false,status:'paused'};
    const result=await commit(db=>paused()?{ok:false,status:'paused'}:resumeJob(db,{actorId,jobId:input?.jobId,
      revision:input?.revision,confirm:input?.confirm,now:now()}));
    if(result.ok)schedule();
    return result;
  }
  function schedule(delay=100){
    if(!enabled||!autoSchedule||stopped||running||timer)return;
    timer=setTimer(()=>{timer=null;return runOnce();},delay);timer?.unref?.();
  }
  async function runOnce(){
    if(!enabled||stopped||running)return {ok:false,status:'inactive'};
    if(paused()){schedule(4000);return {ok:false,status:'paused'};}
    running=true;let claim,retryDelay=null;
    try{
      claim=await commit(db=>paused()?null:claimJob(db,now()));
      claimRetryMs=1000;
      if(!claim){if(paused())retryDelay=4000;return {ok:false,status:'no_job'};}
      const benchmark=claim.job.benchmark;
      const reviewConfig=!benchmark&&claim.job.limits.maxAiRequests>=2?settings.reviewer:null;
      const reviewProviders=reviewConfig?settings.ai.filter(c=>c.id===reviewConfig.provider&&c.models.includes(reviewConfig.model)).map(c=>({...c,models:[reviewConfig.model],visionModels:undefined,pairVisionModels:undefined})):[];
      const reviewEnabled=reviewProviders.length===1;
      const writers=reviewEnabled?settings.ai.map(c=>c.id===reviewConfig.provider?{...c,models:c.models.filter(m=>m!==reviewConfig.model),visionModels:c.visionModels?.filter(m=>m!==reviewConfig.model),pairVisionModels:c.pairVisionModels?.filter(m=>m!==reviewConfig.model)}:c).filter(c=>c.models.length):settings.ai;
      const gate=kind=>(db,run,purpose)=>stopped||paused()?{ok:false,status:'paused'}
        :reserveForJob(db,claim.job,kind,purpose,now(),run,reviewEnabled);
      const debugEnabled=debug.status(claim.job.actorId)?.jobId===claim.job.id;
      const coordinator=createCoordinator({providers:benchmark?pinnedBenchmarkProviders(settings,benchmark):writers,commit,fetchImpl,now,reserveGate:gate('ai'),
        onDebug:debugEnabled?event=>debug.capture(claim.job.id,claim.job.actorId,event):null});
      if(benchmark){
        const evidence=benchmarkEvidence(loadDb(),claim.book);
        if(benchmark.version!==BENCHMARK_VERSION||evidence?.hash!==benchmark.evidenceHash)
          return await commit(db=>finishJob(db,claim.job,{ok:false,status:'benchmark_evidence_changed'},now()));
        const analysis=await analyzeBook({book:claim.book,pages:evidence.pages,coordinator,maxInputBytes:BENCHMARK_INPUT_BYTES});
        const result={ok:analysis.ok===true,status:analysis.ok?'benchmark_complete':'benchmark_unavailable',
          claims:analysis.ok?analysis.value:[],sourceCount:evidence.sourceCount,analysisProvider:analysis.provider,analysisModel:analysis.model,
          attempts:analysis.attempts||[],benchmarkMetrics:analysis.metrics||[]};
        return await commit(db=>finishJob(db,claim.job,result,now()));
      }
      const reviewer=reviewEnabled?createCoordinator({providers:reviewProviders,commit,fetchImpl,now,reserveGate:gate('ai'),onDebug:debugEnabled?event=>debug.capture(claim.job.id,claim.job.actorId,{...event,phase:'editorial_review'}):null}):null;
      const visionCoordinator=reviewEnabled?createCoordinator({providers:settings.ai,commit,fetchImpl,now,reserveGate:gate('ai')}):coordinator;
      const searcher=createSearchCoordinator({providers:settings.search,commit,fetchImpl,now,reserveGate:gate('search')});
      // Look up only missing checks, through the same gate as the existing
      // enrichment worker. Count each ISBN lookup before making it; retries
      // never silently increase the original allowance.
      if(isbnSources&&isbnGate&&claim.job.limits.maxIsbnLookups>0&&claim.job.isbn){
        const available=new Set(isbnSources.list().filter(x=>x.enabled).map(x=>x.id));
        for(const source of DIRECT_FREE_SOURCES){
          if(stopped||paused())break;
          // Read the durable counter before claiming the shared source gate:
          // finish() cannot refund a gate claim that never made an ISBN request.
          const db=loadDb(),live=isbnJobWithAllowance(db,claim.job,now());
          if(!live||!getLiveBook(db,live))break;
          if(!available.has(source)||live.isbnAttempts.some(x=>x.source===source)||!shouldProbe(db,claim.book,false,source))continue;
          const permit=isbnGate.claim(source);if(!permit.ok)continue;
          let result={status:'error',metadata:null};
          try{
            const allowed=await commit(db=>!stopped&&!paused()&&reserveIsbnLookup(db,claim.job,source,now()));
            if(!allowed)continue;
            if(stopped||paused())break;
            try{result=await isbnSources.probe(source,claim.book);}catch{}
            if(!stopped&&!paused())await commit(db=>!paused()&&finishIsbnLookup(db,claim.job,source,result,now()));
          }finally{permit.finish(result.status);}
        }
      }
      const result=await researchBook({book:claim.book,coordinator,searcher,readPages,
        cachedSources:cachedResearchSources(loadDb(),claim.book),
        maxInputBytes:settings.analysisInputBytes,reviewer,reviewSlots:independentReviewSlots(claim.job.limits,reviewEnabled),
        maxQueries:claim.job.limits.maxQueries,maxPages:claim.job.limits.maxPages,
        resumeFrom:claim.job.resumeCount>0?{...(claim.job.checkpoint||{}),pageAttempts:claim.job.used.pages,reviewProgress:claim.job.reviewProgress||null}:null,
        isPaused:()=>stopped||paused(),
        reservePage:(url,revalidating)=>commit(db=>stopped||paused()?'paused':reservePageAttempt(db,claim.job,url,revalidating,now())),
        onCheckpoint:checkpoint=>commit(db=>recordCheckpoint(db,claim.job,checkpoint,now()))});
      // Image downloads have a separate explicit cap and share the same job
      // lease. They are direct guarded downloads, not paid vision requests.
      const visionEnabled=settings.ai.some(c=>c.visionModels?.length),pairEnabled=settings.ai.some(c=>c.pairVisionModels?.length),verifiedBuffers=new Map();
      for(let i=0;i<(claim.job.limits.maxCoverCandidates||0);i++){
        const candidate=await commit(db=>stopped||paused()?null:reserveCoverAssessment(db,claim.job,now(),visionEnabled,settings.autoCover===true,pairEnabled));
        if(!candidate)break;
        let assessment,buffer;
        try{buffer=await coverDownloader(candidate.url);assessment=measureCover(buffer);}
        catch{assessment={status:'unavailable'};}
        const saved=await commit(db=>finishCoverAssessment(db,claim.job,candidate.id,assessment,now()));
        if(!saved)break;
        if(assessment.status==='measured'&&!stopped&&!paused()){
          // Reuse evidence only if the freshly downloaded bytes match its hash.
          const currentDb=loadDb(),currentJob=store(currentDb)?.jobs.find(j=>j.id===claim.job.id);
          const currentBook=currentJob?.lease===claim.job.lease&&getLiveBook(currentDb,currentJob);
          const prior=currentBook?coverView(store(currentDb),currentBook)?.candidates.find(c=>c.id===candidate.id):null;
          if(prior?.vision?.contentHash===assessment.contentHash){
            if((settings.autoCover===true||pairEnabled)&&prior.visualStatus==='consistent_front'&&!prior.vision.flags.length)
              verifiedBuffers.set(candidate.id,{buffer,hash:assessment.contentHash});
            continue;
          }
          if(!visionEnabled)continue;
          const vision=await assessVision(claim.book,buffer,visionCoordinator);
          if(vision.ok){
            if(!await commit(db=>finishCoverVision(db,claim.job,candidate.id,assessment.contentHash,vision,now())))break;
            if((settings.autoCover===true||pairEnabled)&&vision.value.visualStatus==='consistent_front'&&!vision.value.flags.length)
              verifiedBuffers.set(candidate.id,{buffer,hash:assessment.contentHash});
          }
        }
      }
      let preparedCover=null;
      if(settings.autoCover===true&&typeof saveCoverBuffer==='function'&&!stopped&&!paused()&&verifiedBuffers.size){
        const db=loadDb(),live=store(db)?.jobs.find(j=>j.id===claim.job.id);
        const book=live?.lease===claim.job.lease&&getLiveBook(db,live);
        const choice=book?safeMissingCoverChoice(db,store(db),book):null;
        const verified=choice&&verifiedBuffers.get(choice.id);
        if(verified&&verified.hash===choice.contentHash){
          try{
            const localUrl=await saveCoverBuffer(verified.buffer);
            if(hasCoverAsset(localUrl))preparedCover={...choice,localUrl};
          }catch{/* Leave the cover unmodified if local storage fails. */}
        }
      }
      let coverComparison=null;
      if(pairEnabled&&verifiedBuffers.size&&!stopped&&!paused()){
        const db=loadDb(),live=store(db)?.jobs.find(j=>j.id===claim.job.id);
        const book=live?.lease===claim.job.lease&&getLiveBook(db,live),baseline=upgradeBaseline(book);
        const choice=baseline&&primaryUpgradeCandidates(db,store(db),book).find(x=>verifiedBuffers.get(x.id)?.hash===x.contentHash);
        if(choice){
          let current=null;
          try{current=readCoverBuffer(baseline.localUrl);}catch{}
          if(current&&measureCover(current).contentHash===baseline.hash){
            const result=await compareCoverPair(book,current,verifiedBuffers.get(choice.id).buffer,visionCoordinator);
            if(result.ok){
              coverComparison={...result.comparison,candidateId:choice.id};
              const upgrade=safeUpgradeChoice(db,store(db),book,coverComparison);
              if(settings.autoCoverUpgrade===true&&upgrade&&typeof saveCoverBuffer==='function'&&!paused()&&!stopped){
                try{
                  const localUrl=await saveCoverBuffer(verifiedBuffers.get(choice.id).buffer);
                  if(hasCoverAsset(localUrl))preparedCover={...upgrade,localUrl,comparison:coverComparison};
                }catch{}
              }
            }
          }
        }
      }
      return await commit(db=>finishJob(db,claim.job,result,now(),{
        coverComparison,
        autoKnowledge:settings.autoKnowledge===true&&!stopped&&!paused(),
        autoEdition:settings.autoEdition===true&&!stopped&&!paused(),
        preparedCover:!stopped&&!paused()&&preparedCover&&hasCoverAsset(preparedCover.localUrl)
          &&(!preparedCover.comparison||hasCoverAsset(preparedCover.baseline.localUrl))?preparedCover:null
      }));
    }catch{
      if(claim){try{await commit(db=>finishJob(db,claim.job,null,now()));}catch{}}
      else{
        // A temporary claim/lock error must not strand a durable queued job.
        // Reclaiming only queued jobs never automatically retries provider calls.
        retryDelay=claimRetryMs;
        claimRetryMs=Math.min(60000,claimRetryMs*2);
      }
      return {ok:false,status:'research_error'};
    }finally{
      running=false;
      if(retryDelay!==null)schedule(retryDelay);
      else if(!stopped){
        try{const s=store(loadDb());if(s?.batch?.state==='running'&&s.jobs.some(j=>j.batchId===s.batch.id&&j.state==='queued'))schedule(1500);}catch{}
      }
    }
  }
  async function approveClaims(input,actorId){
    if(stopped||paused())return {ok:false,status:'paused'};
    return commit(db=>paused()?{ok:false,status:'paused'}:approve(db,{actorId,jobId:input?.jobId,
      revision:input?.revision,claimIds:input?.claimIds,confirm:input?.confirm,confirmFragments:input?.confirmFragments,now:now()}));
  }
  async function rollbackCover(input,actorId){
    if(stopped||paused())return {ok:false,status:'paused'};
    // Restoring an existing local file needs no enabled external provider.
    return commit(db=>paused()?{ok:false,status:'paused'}:undoCover(db,{actorId,input,now:now(),hasCoverAsset}));
  }
  return {status,start,resume,previewBatch,startBatch,controlBatch,approveClaims,rollbackCover,readDebug,clearDebug,runOnce,schedule,stop(){stopped=true;debug.clear();if(timer)clearTimer(timer);timer=null;}};
}
module.exports={readResearchConfig,activeAdmin,bookRevision,limitsFor,collectionPlan,enqueueCollection,changeBatch,batchView,enqueue,claimJob,reserveForJob,reservePageAttempt,recordCheckpoint,reserveIsbnLookup,finishIsbnLookup,reserveCoverAssessment,finishCoverAssessment,finishCoverVision,finishJob,resumeJob,
  approve,approvedKnowledge,applyStructuredKnowledge,createResearchService};
