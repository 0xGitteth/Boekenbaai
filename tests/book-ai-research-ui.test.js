'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../public/admin-book-import-review.js'),'utf8');
const start=code.indexOf('  function mountAIResearchTrial(parent)'),end=code.indexOf('  function init() {',start);
assert.ok(start>=0&&end>start);
class Node{
  constructor(tag,cls='',text=''){this.tag=tag;this.className=cls;this.textContent=String(text);this.children=[];this.handlers={};this.value='';this.checked=false;this.disabled=false;this.open=false;this.isConnected=true;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;if(this.tag==='select')this.value='';}
  setAttribute(k,v){this[k]=v;}
  addEventListener(k,f){(this.handlers[k]||=[]).push(f);}
  async fire(k){for(const f of this.handlers[k]||[])await f();}
}
const all=(n)=>[n,...n.children.flatMap(all)];
async function main(){
  const calls=[],root=new Node('root');
  const book={id:'book',title:'Testboek',author:'Auteur',isbn:'9789048846757',revision:'rev'};
  const job={id:'job',title:book.title,author:book.author,state:'review',limits:{maxSearchRequests:4,maxAiRequests:4},used:{search:2,ai:1},
    reviewRevision:'review',approvedIds:[],result:{sourceCount:1,claims:[{id:'claim',type:'subject',label:'Paarden',scope:'work',sourceUrl:'https://example.org/book'}]}};
  let info={enabled:true,providers:[{provider:'groq'}],searchProviders:[{provider:'tavily'}],benchmarkModels:[{provider:'groq',model:'test'}],books:[book],jobs:[job]};
  const request=async(url,body)=>{calls.push({url,body});if(url.endsWith('/debug/read'))return {ok:true,trace:{events:[{stage:'response',content:'<script>untrusted text</script>'}]}};if(url.endsWith('/debug/clear')){delete info.debug;return {ok:true};}if(url.endsWith('/batch/preview'))return {ok:true,maxBooks:body.maxBooks,limits:body.limits,books:[{bookId:book.id,title:book.title,author:book.author}],totals:body.limits,remaining:0,revision:'batch-plan'};return body?{ok:true}:info;};
  const make=(tag,cls='',text='')=>new Node(tag,cls,text);
  const button=(label,cls)=>{const n=make('button',cls,label);n.type='button';return n;};
  const factory=new Function('make','button','request','document','window','setTimeout','clearTimeout',code.slice(start,end)+'\nreturn mountAIResearchTrial;');
  const mount=factory(make,button,request,{createTextNode:t=>new Node('#text','',t)},{confirm:()=>true},()=>0,()=>{});
  const ui=mount(root);
  assert.equal(calls.length,0);
  await ui.refresh();
  assert.equal(calls[0].url,'/api/admin/book-enrichment/ai');
  const select=all(root).find(n=>n.tag==='select');select.value=book.id;await select.fire('change');
  const go=all(root).find(n=>n.textContent==='AI-proef starten');assert.equal(go.disabled,false);
  await go.fire('click');
  const posted=calls.find(c=>c.url.endsWith('/start'));
  assert.deepEqual(posted.body,{confirm:true,bookId:'book',revision:'rev',limits:{maxQueries:2,maxSearchRequests:2,maxAiRequests:1,maxPages:4,maxCoverCandidates:0,maxIsbnLookups:0}});
  const debugButton=all(root).find(n=>n.textContent==='AI-proef starten met debug');
  assert.equal(debugButton.disabled,false);
  await debugButton.fire('click');
  assert.equal(calls.filter(c=>c.url.endsWith('/start')).at(-1).body.debug,true);
  const aiLimit=all(root).find(n=>n.tag==='label'&&n.children.some(c=>c.textContent==='Maximaal aantal AI-verzoeken (inclusief planning)')).children.find(n=>n.tag==='input');
  const beforeDual=calls.filter(c=>c.url.endsWith('/start')).length;
  aiLimit.value='2';await debugButton.fire('click');
  assert.equal(calls.filter(c=>c.url.endsWith('/start')).length,beforeDual,'two calls without a reviewer must be blocked');
  info.reviewer={provider:'gemini',model:'editor-model'};await ui.refresh();
  await debugButton.fire('click');
  assert.equal(calls.filter(c=>c.url.endsWith('/start')).length,beforeDual+1);
  assert.equal(calls.filter(c=>c.url.endsWith('/start')).at(-1).body.limits.maxAiRequests,2);
  assert.equal(calls.filter(c=>c.url.endsWith('/start')).at(-1).body.debug,true);
  aiLimit.value='3';await debugButton.fire('click');
  assert.equal(calls.filter(c=>c.url.endsWith('/start')).length,beforeDual+1,'three debug calls remain blocked');
  const queryLimit=all(root).find(n=>n.tag==='label'&&n.children.some(c=>c.textContent==='Maximaal aantal zoekrichtingen')).children.find(n=>n.tag==='input');
  const searchLimit=all(root).find(n=>n.tag==='label'&&n.children.some(c=>c.textContent.startsWith('Maximaal aantal zoekverzoeken'))).children.find(n=>n.tag==='input');
  queryLimit.value='4';searchLimit.value='4';await debugButton.fire('click');
  assert.equal(calls.filter(c=>c.url.endsWith('/start')).length,beforeDual+2);
  assert.equal(calls.filter(c=>c.url.endsWith('/start')).at(-1).body.limits.maxAiRequests,3);
  queryLimit.value='2';searchLimit.value='2';aiLimit.value='1';delete info.reviewer;
  info.debug={jobId:'job',available:true};await ui.refresh();
  await all(root).find(n=>n.textContent==='Debuggegevens bekijken').fire('click');
  const debugOutput=all(root).find(n=>n['aria-label']==='Tijdelijke AI-debuggegevens (JSON)');
  assert.equal(debugOutput.hidden,false);assert.equal(debugOutput.readOnly,true);
  assert.ok(debugOutput.value.includes('<script>untrusted text</script>'));
  await all(root).find(n=>n.textContent==='Debuggegevens wissen').fire('click');
  assert.equal(debugOutput.value,'');
  assert.equal(all(root).find(n=>n['aria-label']==='Tijdelijke AI-debuggegevens (JSON)'),undefined);
  const modelSelect=all(root).find(n=>n['aria-label']==='AI-model voor benchmark');
  modelSelect.value=JSON.stringify(['groq','test']);await modelSelect.fire('change');
  const benchStart=all(root).find(n=>n.textContent==='Modelbenchmark starten');assert.equal(benchStart.disabled,false);
  await benchStart.fire('click');
  assert.deepEqual(calls.find(c=>c.body?.benchmark).body,{confirm:true,bookId:'book',revision:'rev',benchmark:{provider:'groq',model:'test'}});
  const check=all(root).find(n=>n.tag==='input'&&n.type==='checkbox');
  const approve=all(root).find(n=>n.textContent==='Geselecteerde voorstellen opslaan');
  assert.equal(approve.disabled,true);check.checked=true;await check.fire('change');assert.equal(approve.disabled,false);
  await ui.refresh();
  const refreshedCheck=all(root).find(n=>n.tag==='input'&&n.type==='checkbox');
  const refreshedApprove=all(root).find(n=>n.textContent==='Geselecteerde voorstellen opslaan');
  assert.equal(refreshedCheck.checked,true);assert.equal(refreshedApprove.disabled,false);
  await refreshedApprove.fire('click');
  assert.deepEqual(calls.find(c=>c.url.endsWith('/approve')).body,{confirm:true,jobId:'job',revision:'review',claimIds:['claim']});
  assert.equal(all(root).find(n=>n.tag==='a').href,'https://example.org/book');
  info={...info,buildCommit:'a'.repeat(40),auto:{knowledge:false,edition:false,cover:false,coverUpgrade:false},
    providers:[{provider:'groq',limits:{requestsPerMinute:1,requestsPerDay:12,requestsPerMonth:48,tokensPerMinute:8000,tokensPerDay:96000,tokensPerMonth:384000}}],
    jobs:[{...job,result:{...job.result,fragmentSourceCount:1,sourceDiagnostics:[{url:'https://example.org/blocked',stage:'page',reason:'not_html',httpStatus:403}],claims:[{...job.result.claims[0],sourceKind:'search_fragment'}]}}]};
  info.jobs[0].result.analysisMetrics=[{model:'openai/gpt-oss-120b',status:'output_limit',reportedTokens:2200,reservedTokens:8000,httpStatus:200,maxOutputTokens:1800,completionTokens:1800,reasoningTokens:1100,finishReason:'length',validationCounts:{quoteMismatch:2,invalidFields:1,invalidClaimQuote:1,candidateAssessmentDuplicate:1}}];
  info.jobs.push({id:'benchmark',title:book.title,author:book.author,state:'complete',limits:{maxSearchRequests:0,maxAiRequests:1},used:{search:0,ai:1},benchmark:{provider:'groq',model:'test',sourceCount:2,version:8,evidenceHash:'b'.repeat(64)},result:{benchmarkMetrics:[{status:'provider_error',elapsedMs:1000,reportedTokens:null,reservedTokens:6500,httpStatus:400,errorCode:'json_validate_failed',maxOutputTokens:2800}],claims:[]}});
  await ui.refresh();
  assert.ok(all(root).some(n=>n.textContent.includes('HTTP 200')&&n.textContent.includes('Uitvoer: 1800 / 1800 tokens')&&n.textContent.includes('Redeneertokens: 1100')&&n.textContent.includes('Citaat niet gevonden: 2')));
  assert.ok(all(root).some(n=>n.textContent.includes('Ongeldig citaatveld: 1')&&n.textContent.includes('Dubbele bronbeoordeling: 1')));
  assert.ok(all(root).some(n=>n.textContent.includes('HTTP 400')&&n.textContent.includes('json_validate_failed')));
  assert.ok(all(root).some(n=>n.textContent.includes('Protocol 8')&&n.textContent.includes('b'.repeat(64))));
  assert.ok(all(root).some(n=>n.textContent.includes('Live commit: '+info.buildCommit)));
  assert.ok(all(root).some(n=>n.textContent.includes('kennis: uit')));
  assert.ok(all(root).some(n=>n.textContent.includes('Geen toegankelijke HTML-pagina')));
  assert.ok(all(root).some(n=>n.textContent.includes('Voorlopig zoekfragment')));
  info.jobs[0].result.claims.push({id:'invalid',type:'summary',label:'Samenvatting',invalidContent:true});
  await ui.refresh();
  assert.ok(all(root).some(n=>n.textContent.includes('Historisch voorstel afgewezen')));
  assert.ok(!all(root).some(n=>n.textContent.includes('Samenvatting: Samenvatting')));
  const fragmentCheck=all(root).find(n=>n.tag==='input'&&n.type==='checkbox');
  fragmentCheck.checked=true;await fragmentCheck.fire('change');
  await all(root).find(n=>n.textContent==='Geselecteerde voorstellen opslaan').fire('click');
  assert.equal(calls.filter(c=>c.url.endsWith('/approve')).at(-1).body.confirmFragments,true);
  info={...info,jobs:[{...job,result:{...job.result,sourceCount:2,candidatePageCount:1,
    claims:[{...job.result.claims[0],type:'summary',label:'Een meisje leert paardrijden en doet daarna samen met een vriendin mee aan de wedstrijd.',support:[{sourceKind:'candidate_page',sourceUrl:'https://example.org/second',scope:'work'}]}]}}]};
  await ui.refresh();
  assert.ok(all(root).some(n=>n.textContent.includes('1 voorlopige webpagina')));
  assert.ok(all(root).some(n=>n.textContent.includes('Aanvullende voorlopige bron')));
  assert.ok(all(root).some(n=>n.href==='https://example.org/second'));
  const supportingCheck=all(root).find(n=>n.tag==='input'&&n.type==='checkbox');supportingCheck.checked=true;await supportingCheck.fire('change');
  await all(root).find(n=>n.textContent==='Geselecteerde voorstellen opslaan').fire('click');
  assert.equal(calls.filter(c=>c.url.endsWith('/approve')).at(-1).body.confirmFragments,true);
  info={...info,jobs:[{...job,state:'paused',canResume:true,resumeRevision:'resume-revision'}]};
  await ui.refresh();
  const resume=all(root).find(n=>n.textContent==='Onderzoek hervatten binnen resterende limieten');
  assert.ok(resume);assert.equal(resume.disabled,false);
  await resume.fire('click');
  assert.deepEqual(calls.find(c=>c.url.endsWith('/resume')).body,{confirm:true,jobId:'job',revision:'resume-revision'});
  const batchPreview=all(root).find(n=>n.textContent==='Collectieproef berekenen');
  await batchPreview.fire('click');
  const batchGo=all(root).find(n=>n.textContent==='Collectieproef bevestigen');assert.ok(batchGo);
  await batchGo.fire('click');
  assert.deepEqual(calls.find(c=>c.url.endsWith('/batch/start')).body,{confirm:true,maxBooks:5,limits:posted.body.limits,revision:'batch-plan'});
  info={...info,batch:{id:'batch',state:'paused',revision:'batch-revision',counts:{queued:1},totals:posted.body.limits,used:{}}};
  await ui.refresh();
  const resumeBatch=all(root).find(n=>n.textContent==='Resterende titels hervatten');assert.ok(resumeBatch);
  await resumeBatch.fire('click');
  assert.deepEqual(calls.find(c=>c.url.endsWith('/batch/control')).body,{confirm:true,batchId:'batch',revision:'batch-revision',action:'resume'});
  info={...info,enabled:false,coverUndo:[{auditId:'audit',title:book.title,author:book.author,isbn:book.isbn,revision:'cover-rev',improved:true,canRestore:true}]};
  await ui.refresh();assert.equal(go.disabled,true);
  const restore=all(root).find(n=>n.textContent==='Vorige omslag herstellen');assert.ok(restore);assert.equal(restore.disabled,false);
  await restore.fire('click');
  assert.deepEqual(calls.find(c=>c.url.endsWith('/cover/rollback')).body,{confirm:true,auditId:'audit',revision:'cover-rev'});
  info={...info,researchProtocol:14,jobs:[{...job,result:{...job.result,claims:[{...job.result.claims[0],sourceKind:'metadata',reviewMode:'ai_synthesis',evidenceStatus:'unlinked',uncertain:true,sourceUrl:null,description:'De verzorging van de paarden staat centraal.'}]}}]};
  await ui.refresh();
  assert.ok(all(root).some(n=>n.textContent.includes('Inhoudelijk onderzoeksprotocol 14')));
  assert.ok(all(root).some(n=>n.textContent.includes('Geen gekoppelde bron')));
  assert.ok(all(root).some(n=>n.textContent.includes('Onzeker voorstel')));
  assert.ok(all(root).some(n=>n.textContent==='De verzorging van de paarden staat centraal.'));
  const synthCheck=all(root).find(n=>n.tag==='input'&&n.type==='checkbox');synthCheck.checked=true;await synthCheck.fire('change');
  await all(root).find(n=>n.textContent==='Geselecteerde voorstellen opslaan').fire('click');
  assert.equal(calls.filter(c=>c.url.endsWith('/approve')).at(-1).body.confirmFragments,true);
  console.log('book AI research UI tests passed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
