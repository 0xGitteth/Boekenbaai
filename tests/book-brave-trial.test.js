'use strict';
const assert=require('node:assert/strict');
const {addJob,getJobPlan,approveJob,claimNext,finishClaim,getBraveCheck}=require('../book-brave-core');
const {selectTrialBooks,storeTrialResult,storeTrialResearch,canVerifyTrialSource,addTrialSource,projectTrial,preview,applyPreview,pendingTrialReview,dismissTrial}=require('../book-brave-trial');
const {recordCheck}=require('../book-enrichment-trial');
const {workKey}=require('../book-free-metadata');
const {createBraveWorker}=require('../book-brave-worker');
const isbn='9789086960088',now=new Date('2026-11-26T10:00:00Z');
const book={id:'a',metadataIsbn:isbn,title:'Testtitel',author:'Test Auteur',tags:[],description:'',coverUrl:''};
const other={...book,id:'b',description:'Docenttekst',importProvenance:{fieldSources:{description:{sourceType:'manual'}}}};
const db={books:[book,other,{...book,id:'personal',personalLoanOnly:true}],students:[{id:'p'}],history:[{id:'loan'}]};
assert.equal(selectTrialBooks(db,['a'],{sources:['boekenbase']}).error,'free_research_pending');
recordCheck(db,book,{status:'not_found',metadata:null},{source:'boekenbase',now});
assert.deepEqual(selectTrialBooks(db,['a'],{sources:['boekenbase']}).bookIds,['a','b']);
assert.equal(selectTrialBooks(db,['personal']).ok,false);
assert.deepEqual(selectTrialBooks(db,['a','deleted'],{sources:['boekenbase'],expand:false}).bookIds,['a']);
const job=addJob(db,['a','b'],{source:'trial',id:'test-trial'});
const env={BOEKENBAAI_BRAVE_MONTHLY_CAP:'15'};
assert.equal(getJobPlan(db,job,{braveConfigured:true,easyCbEnabled:true,now,env}).possibleMaxRequests,3);
assert.equal(approveJob(db,job.id,{confirmed:false,expectedRequests:3,expectedMonth:'2026-11',braveConfigured:true,now,env}).ok,false);
assert.equal(approveJob(db,job.id,{confirmed:true,expectedRequests:3,expectedMonth:'2026-11',braveConfigured:true,now,env}).ok,true);
const claim=claimNext(db,{now,env});
assert.equal(claim.source,'trial');
const page={isbn,title:book.title,author:book.author,confidence:'isbn',
  description:'Een uitvoerige beschrijving van een verhaal over paarden, vriendschap en avontuur. '.repeat(5),
  tags:['Paarden','Vriendschap','Avontuur'],coverUrl:'https://example.org/cover.jpg',pageCount:128,
  sourceUrl:'https://example.org/book'};
storeTrialResult(job,claim,[page]);
const projected=projectTrial(db,job,[book,other]);
assert.equal(book.description,'');
assert.equal(book.coverUrl,'');
assert.equal(projected.books[0].coverUrl,page.coverUrl);
assert.equal(projected.books[1].description,'Docenttekst');
finishClaim(db,claim,{status:'found',added:1,evidenceByBook:projected.evidenceByBook});
assert.equal(getBraveCheck(db,'a',workKey(book),0).status,'found');
assert.equal(getBraveCheck(db,'a',workKey(book),0).trialPending,true);
assert.equal(pendingTrialReview(db),true);
assert.equal(applyPreview(db,job,book,preview(db,job,book).revision).error,'running');
// The manual short description still counts as missing in current Brave
// planning. Remaining requests are bounded by the approved maximum.
let next;
while((next=claimNext(db,{now,env})))finishClaim(db,next,{status:'no_result'});
assert.equal(job.state,'complete');
const reportView=require('../book-enrichment-report').details(db,'a');
assert.ok(reportView[0].braveProposals.some(c=>c.field==='description'),'Verified but unapplied Brave evidence appears separately in the report');
assert.ok(!reportView[0].changes.some(c=>c.field==='description'),'Brave evidence is not a free-source proposal');
const first=preview(db,job,book);
assert.ok(first.changes.some(c=>c.field==='description'));
assert.equal(applyPreview(db,job,book,'invalid').ok,false);
assert.equal(applyPreview(db,job,book,first.revision).ok,true);
assert.equal(book.description,page.description.trim());
assert.equal(other.description,'Docenttekst');
const second=preview(db,job,other);
assert.ok(!second.changes.some(c=>c.field==='description'));
assert.equal(applyPreview(db,job,other,second.revision).ok,true);
assert.equal(other.coverUrl,page.coverUrl);
assert.equal(db.books[2].coverUrl,'');
assert.deepEqual(db.students,[{id:'p'}]);
assert.deepEqual(db.history,[{id:'loan'}]);
assert.ok(job.trialReviewedAt);
assert.equal(getBraveCheck(db,'a',workKey(book),0).trialPending,false);
assert.equal(pendingTrialReview(db),false);
assert.equal(preview(db,job,book).changes.length,0);
// A legacy pilot has no reliable lifetime ledger. A verified remaining
// cap must be explicitly set once; subsequent approvals cannot reset it.
const legacyDb={books:[{...book,id:'old',description:'',coverUrl:'',tags:[],enrichmentTags:[]}]};
const legacy=addJob(legacyDb,['old'],{id:'legacy',source:'trial'});
delete legacy.trialBudget;legacy.requestsReserved=1;legacy.state='paused';
const approveLegacy=(count,limit)=>approveJob(legacyDb,legacy.id,{confirmed:true,expectedRequests:count,expectedMonth:'2026-11',braveConfigured:true,now,env,legacyRemainingLimit:limit});
assert.equal(approveLegacy(2).error,'trial_budget_required');
assert.equal(approveLegacy(2,2).ok,true);
const firstLegacy=claimNext(legacyDb,{now,env});
finishClaim(legacyDb,firstLegacy,{error:'timeout'});
assert.equal(legacy.trialBudget.used,1);
assert.equal(approveLegacy(2,15).ok,false,'Cannot exceed remaining lifetime cap');
assert.equal(approveLegacy(1,15).ok,true);
const secondLegacy=claimNext(legacyDb,{now,env});
finishClaim(legacyDb,secondLegacy,{error:'timeout'});
assert.equal(legacy.trialBudget.used,2);
assert.equal(getJobPlan(legacyDb,legacy,{now,env,braveConfigured:true}).canApprove,false);
assert.equal(approveLegacy(1,15).ok,false);
assert.equal(legacyDb.braveUsage.reserved,2);
assert.equal(JSON.parse(JSON.stringify(legacyDb)).braveEnrichmentJobs[0].trialBudget.used,2);
// Production regression: execute the actual admin click handler, not a
// reconstructed request. The server already accepts body.repeat; mirror
// that boundary and exercise the actual durable planner and claim logic.
async function repeatFromAdmin(){
  const script=require('node:fs').readFileSync(require('node:path').join(__dirname,'../public/admin-book-import-review.js'),'utf8');
  const start=script.indexOf("    trialBravePlan.addEventListener('click',async()=>{");
  const end=script.indexOf('    trialControls.append(',start);
  assert.ok(start>=0&&end>start);
  const item={id:'nijhuis',title:'Bas Nijhuis. Niet zeiken, voetballen!',author:'Eddy van der Ley',metadataIsbn:'9789048846757',description:'',coverUrl:'',tags:[]};
  const db={books:[item],braveUsage:{month:'2026-11',reserved:7}};
  const env={BOEKENBAAI_BRAVE_MONTHLY_CAP:'900'};
  const opts={now,env,braveConfigured:true,expectedMonth:'2026-11'};
  const old=addJob(db,[item.id],{source:'trial',id:'old-pilot'});
  assert.ok(approveJob(db,old.id,{...opts,confirmed:true,expectedRequests:3}).ok);
  for(const status of ['source_partial','no_result','no_result']){
    const claim=claimNext(db,{now,env});
    assert.ok(claim);
    finishClaim(db,claim,{status});
  }
  assert.equal(claimNext(db,{now,env}),null);
  assert.ok(dismissTrial(db,old).ok);
  const oldSnapshot=JSON.stringify(old);
  assert.equal(db.braveUsage.reserved,10);
  const createHandler=new Function('trialBravePlan','trialSelected','trialRepeat','trialNotice','window','request','renderTrialChoices','refreshBrave',
    'let trialBusy=false;\n'+script.slice(start,end));
  async function click(repeat,confirm=true){
    let handler,created,payload;
    const checkbox={checked:repeat},notice={textContent:''};
    createHandler({addEventListener:(event,fn)=>{assert.equal(event,'click');handler=fn;}},
      new Set([item.id]),checkbox,notice,{confirm:()=>confirm},async (url,body)=>{
        assert.equal(url,'/api/admin/book-enrichment/brave/trial');
        payload=body;
        created=addJob(db,body.bookIds,{source:'trial',repeatChecked:body.repeat===true});
        return {ok:true,id:created.id,plan:getJobPlan(db,created,opts)};
      },()=>{},()=>{});
    await handler();
    return {created,payload,checkbox,notice};
  }
  const cancelled=await click(true,false);
  assert.equal(cancelled.created,undefined);
  const regular=await click(false);
  assert.equal(regular.payload.repeat,false);
  assert.equal(getJobPlan(db,regular.created,opts).state,'complete');
  assert.match(regular.notice.textContent,/Geen nieuwe zoekstappen/);
  const repeated=await click(true);
  assert.equal(repeated.payload.repeat,true);
  assert.equal(repeated.checkbox.checked,false);
  assert.equal(repeated.created.repeatChecked,true);
  assert.equal(getJobPlan(db,repeated.created,opts).canApprove,true);
  assert.equal(db.braveUsage.reserved,10);
  assert.equal(claimNext(db,{now,env}),null,'Calculating a repeat must never issue a request');
  assert.equal(approveJob(db,repeated.created.id,{...opts,confirmed:false,expectedRequests:1}).ok,false);
  assert.equal(approveJob(db,repeated.created.id,{...opts,confirmed:true,expectedRequests:1}).ok,true);
  const retried=claimNext(db,{now,env});
  assert.equal(retried.step,0);
  assert.equal(retried.key,workKey(item));
  finishClaim(db,retried,{status:'no_result'});
  assert.equal(claimNext(db,{now,env}),null,'One approved request cannot silently become three');
  assert.equal(db.braveUsage.reserved,11);
  assert.equal(repeated.created.trialBudget.used,1);
  assert.equal(JSON.stringify(old),oldSnapshot,'Old trial and its authorization remain unchanged');
}
async function run(){
  await repeatFromAdmin();
  // Production-shaped case: verified shop count 300, blocked product page
  // with exact ISBN and 304, independently checked publisher description.
  const {searchConflicts,descriptionLeads}=require('../book-brave-search-evidence');
  const nijhuis={id:'conflict-book',title:'Bas Nijhuis. Niet zeiken, voetballen!',author:'Eddy van der Ley',metadataIsbn:'9789048846757',description:'',coverUrl:'',tags:[]};
  const target={...nijhuis,isbn:nijhuis.metadataIsbn};
  const shop={title:target.title,author:target.author,isbn:target.isbn,confidence:'isbn',pageCount:300,sourceUrl:'https://shop.example/book'};
  const blocked={title:target.title+' | Webwinkel',url:'https://other.example/p/book',snippets:[target.isbn+' · 304 pagina’s. '+page.description]};
  assert.deepEqual(searchConflicts(target,[blocked],[shop]),['pageCount']);
  assert.ok(descriptionLeads(target,blocked).length);
  assert.deepEqual(searchConflicts(target,[{...blocked,snippets:['9789048863228 · 304 pagina’s']}],[shop]),[]);
  assert.deepEqual(searchConflicts(target,[{...blocked,url:'https://other.example/b/author'}],[shop]),[]);
  const reviewDb={books:[nijhuis],braveUsage:{month:'2026-12',reserved:1}};
  const review=addJob(reviewDb,[nijhuis.id],{source:'trial'});
  review.state='paused';review.trialBudget.used=1;
  const key=workKey(nijhuis);
  storeTrialResult(review,{key,step:0},[shop],'',searchConflicts(target,[blocked],[shop]));
  assert.deepEqual(preview(reviewDb,review,nijhuis).blockedFields,['pageCount']);
  assert.equal(preview(reviewDb,review,nijhuis).changes.length,0);
  storeTrialResult(review,{key,step:'manual'},[{...shop,isbn:'9789048863228',confidence:'title_author',description:page.description,sourceUrl:'https://publisher.example/book'}]);
  const view=preview(reviewDb,review,nijhuis);
  assert.ok(view.changes.some(c=>c.field==='description'));
  assert.ok(!view.changes.some(c=>c.field==='pageCount'));
  assert.equal(applyPreview(reviewDb,review,nijhuis,view.revision,new Set(),['pageCount']).ok,false);
  assert.equal(applyPreview(reviewDb,review,nijhuis,view.revision,new Set(),['description']).ok,true);
  assert.equal(nijhuis.description,page.description.trim());
  assert.equal(nijhuis.pageCount,undefined);
  assert.equal(reviewDb.braveUsage.reserved,1);
  assert.equal(review.trialBudget.used,1);
  assert.ok(!JSON.stringify(reviewDb).includes('304 pagina'));
  const crossStep={...nijhuis,id:'cross-step',description:''};
  const crossDb={books:[crossStep]},crossJob=addJob(crossDb,[crossStep.id],{source:'trial'});
  const crossKey=workKey(crossStep);
  storeTrialResult(crossJob,{key:crossKey,step:0},[shop]);
  storeTrialResult(crossJob,{key:crossKey,step:2},[{...shop,pageCount:304,sourceUrl:'https://other.example/p/book'}]);
  assert.ok(!preview(crossDb,crossJob,crossStep).changes.some(c=>c.field==='pageCount'));
  // A fourth verified source must not resurrect a disputed field after
  // the first source falls out of the three-page storage window.
  const evictionBook={...nijhuis,id:'eviction',description:''};
  const evictionDb={books:[evictionBook]},eviction=addJob(evictionDb,[evictionBook.id],{source:'trial'});
  eviction.state='complete';
  const conflictingFields=['pageCount','publisher','publishedYear','language'];
  const firstSource={...shop,pageCount:304,publisher:'Uitgever A',publishedYear:2017,language:'en',sourceUrl:'https://first.example/book'};
  const laterSource={...shop,pageCount:300,publisher:'Uitgever B',publishedYear:2018,language:'nl'};
  for(let i=0;i<5;i++){
    const source=i===0?firstSource:{...laterSource,sourceUrl:'https://later'+i+'.example/book',description:page.description};
    const revision=preview(evictionDb,eviction,evictionBook).revision;
    assert.ok(addTrialSource(evictionDb,eviction,evictionBook,revision,[source]).ok);
    if(i>0){
      const current=preview(evictionDb,eviction,evictionBook);
      assert.deepEqual(new Set(current.blockedFields),new Set(conflictingFields));
      assert.ok(!current.changes.some(change=>conflictingFields.includes(change.field)));
      assert.ok(current.changes.some(change=>change.field==='description'));
    }
  }
  const retained=eviction.trialResults[workKey(evictionBook)].manual;
  assert.equal(retained.pages.length,3);
  assert.ok(retained.pages.every(source=>source.pageCount===300));
  const restored=JSON.parse(JSON.stringify(evictionDb));
  const restoredJob=restored.braveEnrichmentJobs[0],restoredBook=restored.books[0];
  const restoredView=preview(restored,restoredJob,restoredBook);
  assert.deepEqual(new Set(restoredView.blockedFields),new Set(conflictingFields));
  assert.equal(applyPreview(restored,restoredJob,restoredBook,restoredView.revision,new Set(),['pageCount']).ok,false);
  assert.ok(applyPreview(restored,restoredJob,restoredBook,restoredView.revision,new Set(),['description']).ok);
  assert.equal(restoredBook.pageCount,undefined);
  assert.equal(restoredBook.description,page.description.trim());
  // A refreshed source with the same URL is also deduplicated. Preserve
  // the conflict before replacing its previous snapshot.
  const sameDb={books:[{...evictionBook,id:'same-url'}]},sameBook=sameDb.books[0];
  const sameJob=addJob(sameDb,[sameBook.id],{source:'trial'});
  const sameKey=workKey(sameBook);
  storeTrialResult(sameJob,{key:sameKey,step:0},[firstSource]);
  storeTrialResult(sameJob,{key:sameKey,step:0},[{...laterSource,sourceUrl:firstSource.sourceUrl}]);
  assert.equal(sameJob.trialResults[sameKey][0].pages.length,1);
  assert.deepEqual(new Set(preview(sameDb,sameJob,sameBook).blockedFields),new Set(conflictingFields));
  // Other editions and work-level descriptions cannot create an edition
  // conflict. Identical verified values remain approvable.
  const cleanDb={books:[{...evictionBook,id:'clean-source'}]},cleanBook=cleanDb.books[0];
  const cleanJob=addJob(cleanDb,[cleanBook.id],{source:'trial'});
  const cleanKey=workKey(cleanBook);
  storeTrialResult(cleanJob,{key:cleanKey,step:0},[laterSource]);
  storeTrialResult(cleanJob,{key:cleanKey,step:2},[{...firstSource,isbn:'9789048863228'},{...firstSource,confidence:'title_author'}, {...laterSource,sourceUrl:'https://same.example/book'}]);
  assert.deepEqual(preview(cleanDb,cleanJob,cleanBook).blockedFields,[]);
  assert.ok(preview(cleanDb,cleanJob,cleanBook).changes.some(change=>change.field==='pageCount'&&change.after===300));
  // Earlier search hints must also protect a later verified source when
  // the first search found no accessible page. Keep them session-only.
  const {createSearchSession,searchSession}=require('../book-brave-search-session');
  let clock=1000;
  const session=createSearchSession({now:()=>clock,ttlMs:1000});
  const delayedBook={...nijhuis,id:'delayed',description:''};
  const delayedDb={books:[delayedBook]},delayed=addJob(delayedDb,[delayedBook.id],{source:'trial'});
  const delayedClaim={...target,id:delayed.id,key:workKey(delayedBook),source:'trial',step:0};
  session.remember(delayedClaim,[blocked]);
  storeTrialResearch(delayed,delayedClaim,[],'',[blocked],session);
  assert.deepEqual(preview(delayedDb,delayed,delayedBook).blockedFields,[]);
  storeTrialResearch(delayed,{...delayedClaim,step:1},[shop],'',[],session);
  assert.deepEqual(preview(delayedDb,delayed,delayedBook).blockedFields,['pageCount']);
  assert.ok(!JSON.stringify(delayedDb).includes('304 pagina'));
  clock=2001;
  assert.deepEqual(session.view(delayed.id,delayedClaim.key),[]);
  assert.deepEqual(preview(delayedDb,delayed,delayedBook).blockedFields,['pageCount']);
  // Complete a real planner cycle with no proposals. The automatic review
  // timestamp must not prevent a free source check or authorize paid work.
  const manualBook={...nijhuis,id:'manual-later',description:''};
  const manualDb={books:[manualBook]};
  const manual=addJob(manualDb,[manualBook.id],{source:'trial'});
  assert.equal(approveJob(manualDb,manual.id,{confirmed:true,expectedRequests:3,expectedMonth:'2026-11',braveConfigured:true,now,env}).ok,true);
  let emptyClaim;
  while((emptyClaim=claimNext(manualDb,{now,env}))){
    if(emptyClaim.step===0)searchSession.remember(emptyClaim,[blocked]);
    finishClaim(manualDb,emptyClaim,{status:'no_result'});
  }
  assert.equal(manual.state,'complete');
  assert.ok(manual.trialReviewedAt);
  assert.equal(canVerifyTrialSource(manual),true);
  assert.equal(pendingTrialReview(manualDb),false);
  const ledger=JSON.stringify(manualDb.braveUsage),budget=JSON.stringify(manual.trialBudget);
  const manualRevision=preview(manualDb,manual,manualBook).revision;
  assert.equal(addTrialSource(manualDb,manual,manualBook,'stale',[shop]).ok,false);
  assert.equal(addTrialSource(manualDb,manual,manualBook,manualRevision,[{...shop,description:page.description}]).ok,true);
  const manualView=preview(manualDb,manual,manualBook);
  assert.deepEqual(manualView.blockedFields,['pageCount']);
  assert.ok(manualView.changes.some(c=>c.field==='description'));
  assert.ok(!manualView.changes.some(c=>c.field==='pageCount'));
  assert.equal(pendingTrialReview(manualDb),true);
  assert.equal(manual.trialReviewedAt,undefined);
  assert.equal(manual.state,'complete');
  assert.equal(manual.approval,null);
  assert.equal(claimNext(manualDb,{now,env}),null);
  assert.equal(JSON.stringify(manualDb.braveUsage),ledger);
  assert.equal(JSON.stringify(manual.trialBudget),budget);
  assert.equal(manualBook.description,'');
  assert.equal(dismissTrial(manualDb,manual).ok,true);
  assert.equal(canVerifyTrialSource(manual),false);
  assert.equal(addTrialSource(manualDb,manual,manualBook,manualView.revision,[shop]).ok,false);
  searchSession.clear(manual.id);
  // Run the actual asynchronous worker across web and image steps.
  const laterBook={...nijhuis,id:'worker-later',description:''};
  const laterDb={books:[laterBook]},later=addJob(laterDb,[laterBook.id],{source:'trial'});
  const liveNow=new Date(),liveMonth=liveNow.toISOString().slice(0,7);
  assert.ok(approveJob(laterDb,later.id,{confirmed:true,expectedRequests:2,expectedMonth:liveMonth,braveConfigured:true,now:liveNow,env}).ok);
  const seenSteps=[];
  const laterWorker=createBraveWorker({apiKey:'mock',loadDb:()=>laterDb,commit:async fn=>fn(laterDb),delayMs:50,
    fetchSearch:async step=>{seenSteps.push(step);return step===0?{pages:[blocked]}:{images:[{title:target.title,pageUrl:shop.sourceUrl}]};},
    findPages:async result=>result.pages?.some(p=>p.url===shop.sourceUrl)?[{...shop,description:page.description}]:[],
  });
  laterWorker.schedule(50);
  await new Promise(resolve=>setTimeout(resolve,400));
  laterWorker.stop();
  assert.deepEqual(seenSteps,[0,1]);
  assert.deepEqual(preview(laterDb,later,laterBook).blockedFields,['pageCount']);
  assert.ok(!preview(laterDb,later,laterBook).changes.some(c=>c.field==='pageCount'));
  assert.ok(preview(laterDb,later,laterBook).changes.some(c=>c.field==='description'));
  assert.equal(laterDb.braveUsage.reserved,2);
  assert.equal(laterBook.description,'');
  searchSession.clear(later.id);
  const fresh={id:'worker',metadataIsbn:isbn,title:book.title,author:book.author,tags:[],description:'',coverUrl:''};
  const live={books:[fresh]};
  const pilot=addJob(live,['worker'],{source:'trial'});
  const current=new Date();
  const month=current.toISOString().slice(0,7);
  assert.equal(approveJob(live,pilot.id,{confirmed:true,expectedRequests:3,expectedMonth:month,braveConfigured:true,now:current,env}).ok,true);
  let calls=0;
  const fixtureHtml='<script type="application/ld+json">'+JSON.stringify({'@type':'Book',name:fresh.title,author:{name:fresh.author},isbn:page.isbn,description:page.description,keywords:page.tags,image:page.coverUrl,numberOfPages:page.pageCount,datePublished:'2020-01-01',inLanguage:'nl'})+'</script>';
  const worker=createBraveWorker({apiKey:'mock',loadDb:()=>live,commit:async fn=>fn(live),delayMs:50,
    fetchSearch:async()=>{calls++;return {pages:[{title:fresh.title,url:'https://offline.example/book',snippets:['TRANSIENT_SEARCH_ONLY '+fresh.metadataIsbn]},{title:fresh.title,url:page.sourceUrl,snippets:['Tijdelijke zoektekst over paarden']}]};},
    findPages:(result,claim,options)=>require('../book-brave-fetch').discoverPages(result,claim,{...options,fetchPage:async url=>url.endsWith('/robots.txt')?{body:'User-agent: *\\nAllow: /'}:url.includes('offline.example')?{error:'request_error',phase:'dns',errorCode:'ENOTFOUND'}:{body:fixtureHtml}})});
  worker.schedule(50);
  await new Promise(resolve=>setTimeout(resolve,350));
  worker.stop();
  assert.equal(calls,1,'A complete virtual result avoids further paid requests');
  assert.equal(pilot.state,'complete');
  assert.equal(fresh.coverUrl,'');
  assert.equal(fresh.description,'');
  assert.ok(preview(live,pilot,fresh).changes.length);
  assert.ok(preview(live,pilot,fresh).changes.some(change=>change.field==='description'));
  assert.ok(preview(live,pilot,fresh).changes.some(change=>change.field==='publishedYear'&&change.after===2020));
  assert.ok(preview(live,pilot,fresh).changes.some(change=>change.field==='language'&&change.after==='nl'));
  assert.equal(pilot.lastDiagnostic.verifiedPages,1);
  assert.equal(pilot.lastDiagnostic.apiOk,true);
  assert.equal(pilot.lastFailure.sourceFailures[0].phase,'dns');
  assert.ok(require('../book-brave-search-session').searchSession.view(pilot.id,workKey(fresh)).length);
  assert.ok(!JSON.stringify(live).includes('TRANSIENT_SEARCH_ONLY'),'Unverified search fragments must never enter persisted state');
  assert.ok(!JSON.stringify(preview(live,pilot,fresh)).includes('Tijdelijke zoektekst'),'Search snippets are never saveable proposals');
  require('../book-brave-search-session').searchSession.clear(pilot.id);
  assert.equal(pendingTrialReview(live),true);
  assert.equal(dismissTrial(live,pilot).ok,true);
  assert.equal(getBraveCheck(live,'worker',workKey(fresh),0).trialPending,false);
  assert.equal(pendingTrialReview(live),false);
  assert.equal(fresh.coverUrl,'');
  console.log('Brave trial selection, approved request limits, dry-run projection and separate review passed.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
