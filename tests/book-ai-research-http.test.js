'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {recordCheck}=require('../book-enrichment-trial');
const PORT=4492,origin='http://127.0.0.1:'+PORT;
const root=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'boekenbaai-ai-http-'));
const databasePath=path.join(temp,'db.json'),preload=path.join(temp,'mock-provider.js'),log=path.join(temp,'requests.jsonl');
const hash=pass=>crypto.createHash('sha256').update(pass).digest('hex');
const book={id:'research-book',title:'Testboek',author:'Testauteur',barcode:'PRIVATE-COPY',metadataIsbn:'9789048846757',status:'available'};
const db={books:[book],students:[],classes:[],folders:[],history:[],
  users:[{id:'admin',name:'Admin',username:'admin',passwordHash:hash('admin-pass'),role:'admin'},
    {id:'teacher',name:'Teacher',username:'teacher',passwordHash:hash('teacher-pass'),role:'teacher'}]};
recordCheck(db,book,{status:'found',metadata:{isbn:book.metadataIsbn,title:book.title,author:book.author,tags:['Horses']}},{source:'boekenbase'});
fs.writeFileSync(databasePath,JSON.stringify(db));
fs.writeFileSync(preload,`const fs=require('node:fs');
globalThis.fetch=async (url,options)=>{
  const endpoint=String(url);
  if(!['https://api.groq.com/openai/v1/chat/completions','https://api.tavily.com/search'].includes(endpoint))throw Error('Network disabled for HTTP integration test');
  const body=JSON.parse(options.body);
  if(options.body.includes('PRIVATE-COPY')||options.body.includes('passwordHash')||options.body.includes('admin-pass'))throw Error('private data sent');
  fs.appendFileSync(process.env.TEST_AI_LOG,JSON.stringify({endpoint,model:body.model||null})+'\\n');
  if(endpoint.includes('tavily'))return new Response(JSON.stringify({usage:{credits:1},results:[]}));
  return new Response(JSON.stringify({usage:{total_tokens:40},choices:[{message:{content:JSON.stringify({claims:[{type:'subject',label:'Paarden',relevance:'present',sourceId:'s1',quote:'Horses'}]})}}]}));
};`);
const limits={requestsPerMinute:20,requestsPerDay:40,requestsPerMonth:60,tokensPerMinute:100000,tokensPerDay:200000,tokensPerMonth:500000};
const config={analysisInputBytes:3800,
  ai:[{id:'groq',enabled:true,freeOnlyVerified:true,quotaAccount:'test-groq',models:['mock-model'],limits}],
  search:[{id:'tavily',enabled:true,freeOnlyVerified:true,quotaAccount:'test-search',maxUnitsPerCall:1,limits}]};
const server=spawn(process.execPath,['--require',preload,'server.js'],{cwd:root,env:{...process.env,PORT:String(PORT),
  BOEKENBAAI_DATA_PATH:databasePath,BOEKENBAAI_STATIC_DIR:path.join(root,'public'),BOEKENBAAI_PUBLIC_URL:origin,
  BOEKENBAAI_AI_RESEARCH_ENABLED:'true',BOEKENBAAI_AI_RESEARCH_CONFIG:JSON.stringify(config),
  BOEKENBAAI_GROQ_API_KEY:'mock-http-groq',BOEKENBAAI_TAVILY_API_KEY:'mock-http-tavily',
  BOEKENBAAI_AI_AUTO_KNOWLEDGE:'false',BOEKENBAAI_AI_AUTO_EDITION:'false',BOEKENBAAI_AI_AUTO_COVER:'false',BOEKENBAAI_AI_AUTO_COVER_UPGRADE:'false',
  BOEKENBAAI_BRAVE_API_KEY:'',TEST_AI_LOG:log},stdio:['ignore','pipe','pipe']});
let stderr='';server.stderr.on('data',d=>{stderr=(stderr+String(d)).slice(-5000);});
const base='/api/admin/book-enrichment/ai';
const calls=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
async function call(url,method='GET',body,token,requestOrigin=origin){
  const res=await fetch(origin+url,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),
    ...(body?{'Content-Type':'application/json',Origin:requestOrigin}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:res.status,data:await res.json()};
}
async function terminal(token,id){
  for(let i=0;i<100;i++){
    const response=await call(base,'GET',undefined,token);
    assert.equal(response.status,200);
    const job=response.data.jobs.find(j=>j.id===id);
    if(job&&!['running','queued'].includes(job.state))return job;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('Research job did not finish in the test window');
}
async function run(){
  try{
    await new Promise((resolve,reject)=>{
      let done=false;
      const timeout=setTimeout(()=>finish(Error('Server launch timeout '+stderr)),15000);
      function finish(err){if(done)return;done=true;clearTimeout(timeout);if(err)reject(err);else resolve();}
      server.stdout.on('data',d=>{if(String(d).includes('http://localhost:'+PORT))finish();});
      server.once('exit',code=>finish(Error('Server exited '+code+' '+stderr)));
    });
    const admin=await call('/api/login','POST',{username:'admin',password:'admin-pass'});
    const teacher=await call('/api/login','POST',{username:'teacher',password:'teacher-pass'});
    assert.equal(admin.status,200,JSON.stringify(admin.data));assert.equal(teacher.status,200);
    const token=admin.data.token,teacherToken=teacher.data.token;
    assert.equal((await call(base)).status,403); // Existing admin-role guard denies anonymous access.
    assert.equal((await call(base,'GET',undefined,teacherToken)).status,403);
    const status=await call(base,'GET',undefined,token);
    assert.equal(status.status,200);assert.equal(status.data.enabled,true);
    assert.deepEqual(status.data.benchmarkModels,[{provider:'groq',model:'mock-model'}]);
    assert.ok(!JSON.stringify(status.data).includes('mock-http-groq'));
    const target=status.data.books.find(b=>b.id===book.id);assert.ok(target);
    const input={confirm:true,bookId:target.id,revision:target.revision,benchmark:{provider:'groq',model:'mock-model'}};
    assert.equal((await call(base+'/start','POST',input,teacherToken)).status,403);
    assert.equal((await call(base+'/start','POST',input,token,'https://unrelated.example')).status,403);
    assert.equal((await call(base+'/cover/rollback','POST',{confirm:true,auditId:'x',revision:'x'},teacherToken)).status,403);
    assert.equal((await call(base+'/start','POST',{...input,benchmark:{provider:'groq',model:'other'}},token)).status,409);
    assert.deepEqual(calls(),[]);
    const start=await call(base+'/start','POST',input,token);
    assert.equal(start.status,200,JSON.stringify(start.data));
    const benchmark=await terminal(token,start.data.job.id);
    assert.equal(benchmark.state,'complete');assert.equal(benchmark.result.analysisModel,'mock-model');
    assert.equal(benchmark.result.claims[0].conceptId,'horses');
    assert.deepEqual(benchmark.used,{ai:1,search:0,pages:0,covers:0,isbn:0});
    assert.equal(calls().length,1);assert.equal(calls()[0].model,'mock-model');
    assert.equal((await call(base+'/approve','POST',{confirm:true,jobId:benchmark.id,revision:benchmark.reviewRevision,claimIds:[benchmark.result.claims[0].id]},token)).status,409);
    const regular=await call(base+'/start','POST',{confirm:true,debug:true,bookId:target.id,revision:target.revision,
      limits:{maxQueries:1,maxPages:1,maxAiRequests:1,maxSearchRequests:1,maxCoverCandidates:0,maxIsbnLookups:0}},token);
    assert.equal(regular.status,200,JSON.stringify(regular.data));
    const result=await terminal(token,regular.data.job.id);
    assert.equal(result.state,'review',JSON.stringify(result));assert.equal(result.used.search,1);assert.equal(result.used.ai,1);
    assert.equal(calls().length,3);assert.ok(calls()[1].endpoint.includes('tavily'));
    assert.equal((await call(base+'/debug/read','POST',{jobId:result.id},teacherToken)).status,403);
    assert.equal((await call(base+'/debug/read','POST',{jobId:result.id},token,'https://unrelated.example')).status,403);
    const traceResponse=await fetch(origin+base+'/debug/read',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Origin:origin},body:JSON.stringify({jobId:result.id})});
    assert.equal(traceResponse.status,200);assert.match(traceResponse.headers.get('cache-control'),/no-store/);
    const trace=await traceResponse.json();
    assert.ok(trace.trace.events.some(x=>x.stage==='request'));
    assert.ok(trace.trace.events.some(x=>x.stage==='response'));
    assert.ok(!JSON.stringify(trace).includes('mock-http-groq'));
    assert.equal((await call(base+'/debug/clear','POST',{jobId:result.id},token)).status,200);
    assert.equal((await call(base+'/debug/read','POST',{jobId:result.id},token)).status,404);
    const approval={confirm:true,jobId:result.id,revision:result.reviewRevision,claimIds:[result.result.claims[0].id]};
    assert.equal((await call(base+'/approve','POST',approval,teacherToken)).status,403);
    assert.equal((await call(base+'/approve','POST',approval,token,'https://unrelated.example')).status,403);
    assert.equal((await call(base+'/approve','POST',approval,token)).status,409);
    assert.equal((await call(base+'/approve','POST',{...approval,confirmFragments:true},token)).status,200);
    assert.equal(calls().length,3,'Approval performs no network request');
    const stored=JSON.parse(fs.readFileSync(databasePath,'utf8'));
    assert.equal(Object.values(stored.aiBookResearch.knowledge)[0].claims[0].conceptId,'horses');
    assert.ok(!JSON.stringify(stored).includes('mock-http-groq'));
    console.log('AI research HTTP: role/origin guards, exact model benchmark, regular research and approval passed with mocked providers');
  }finally{
    server.kill('SIGINT');
    if(server.exitCode===null&&server.signalCode===null)await new Promise(resolve=>server.once('exit',resolve));
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
