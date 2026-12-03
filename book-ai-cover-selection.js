'use strict';
// Candidate provenance and local file metrics are separate from visual
// identity. A valid high-resolution image is not proof of the correct cover.
const {createHash}=require('node:crypto');
const {workKey,usableFor}=require('./book-free-metadata');
const {getCheck}=require('./book-enrichment-trial');
const {SOURCE_ORDER}=require('./book-enrichment-sources');
const {equivalentAuthorName}=require('./book-import-autonomy');
const {targetFor,pageMatchesTarget,sourceReference}=require('./book-research-knowledge');
const {safeCoverUrl,LOCAL_PATH}=require('./lib/cover-assets');
const {usableDimensions}=require('./lib/cover-dimensions');
const hash=x=>createHash('sha256').update(x).digest('hex');
const MAX_CANDIDATES=24;
function safeImageReference(value){
  const ref=sourceReference(value);
  if(!ref)return null;
  try{
    const url=safeCoverUrl(ref);
    if(url.protocol!=='https:'||/(?:logo|avatar|placeholder|social|banner|og-default|default-image)/i.test(url.pathname))return null;
    return url.href;
  }catch{return null;}
}
function protectedCover(book){
  return Boolean(book?.importProvenance?.fieldSources?.coverUrl?.sourceType==='manual'
    ||book?.coverCrop||LOCAL_PATH.test(String(book?.coverUrl||'')));
}
function pageCoverCandidates(book,pages){
  const target=targetFor(book),out=[];
  if(!target?.isbn)return out;
  for(const p of (Array.isArray(pages)?pages:[]).slice(0,12)){
    if(!pageMatchesTarget(target,p)||p.confidence!=='isbn'||p.sourceKind==='analysis')continue;
    const url=safeImageReference(p.coverUrl),sourceUrl=sourceReference(p.sourceUrl);
    if(url&&sourceUrl)out.push({url,sourceUrl,provider:null});
  }
  return out;
}
function existingCoverCandidates(db,book){
  const target=targetFor(book),out=[];
  if(!target?.isbn)return out;
  for(const provider of SOURCE_ORDER){
    const c=getCheck(db,book,provider),m=c?.metadata;
    if(c?.status!=='found'||!m?.author||!usableFor(book,m)||!equivalentAuthorName(m.author,target.author))continue;
    const url=safeImageReference(m.coverUrl);
    if(url)out.push({url,sourceUrl:sourceReference(m.sourceUrl),provider});
  }
  for(const j of Array.isArray(db.braveEnrichmentJobs)?db.braveEnrichmentJobs:[]){
    if(j?.source!=='trial')continue;
    const steps=j.trialResults?.[workKey(book)];
    for(const step of Object.values(steps||{}))out.push(...pageCoverCandidates(book,step?.pages));
  }
  return out;
}
function entryFor(store,book,create=false){
  if(!store||!targetFor(book)?.isbn)return null;
  const identity=workKey(book),key=hash(identity);
  if(create)store.coverEvidence??={};
  if(!store.coverEvidence)return null;
  if(typeof store.coverEvidence!=='object'||Array.isArray(store.coverEvidence))throw Error('invalid_cover_evidence');
  let entry=store.coverEvidence[key];
  if(!entry&&create)entry=store.coverEvidence[key]={identity,candidates:[]};
  if(entry&&(entry.identity!==identity||!Array.isArray(entry.candidates)))throw Error('invalid_cover_evidence');
  return entry||null;
}
function mergeCoverCandidates(store,book,observations,now){
  if(!Array.isArray(observations)||!observations.length)return;
  const entry=entryFor(store,book,true);if(!entry)return;
  for(const o of observations){
    const url=safeImageReference(o?.url),sourceUrl=sourceReference(o?.sourceUrl);
    const provider=SOURCE_ORDER.includes(o?.provider)?o.provider:null;
    if(!url||(!sourceUrl&&!provider))continue;
    let c=entry.candidates.find(x=>x.url===url);
    if(!c){
      if(entry.candidates.length>=MAX_CANDIDATES)continue;
      c={id:hash(url),url,sources:[],identityStatus:'exact_isbn_source',visualStatus:'unverified',assessment:null};
      entry.candidates.push(c);
    }
    const source=c.sources.find(x=>x.sourceUrl===sourceUrl&&x.provider===provider);
    if(source)source.lastSeen=now;
    else if(c.sources.length<8)c.sources.push({sourceUrl,provider,firstSeen:now,lastSeen:now});
  }
}
function importCoverCandidates(db,store,book,now){mergeCoverCandidates(store,book,existingCoverCandidates(db,book),now);}
function measureCover(buffer){
  if(!Buffer.isBuffer(buffer)||buffer.length===0||buffer.length>4*1024*1024)return {status:'invalid'};
  const d=usableDimensions(buffer);
  if(!d)return {status:'invalid'};
  return {status:'measured',format:d.format,width:d.width,height:d.height,pixels:d.width*d.height,
    aspectRatio:Math.round(d.width/d.height*1000)/1000,contentHash:hash(buffer)};
}
function pendingCandidate(store,book,attempted=[]){
  const entry=entryFor(store,book);
  return entry?.candidates.find(c=>!c.assessment&&!attempted.includes(c.id))||null;
}
function recordAssessment(store,book,id,assessment,now){
  const c=entryFor(store,book)?.candidates.find(x=>x.id===id);
  if(!c||!['invalid','unavailable','measured'].includes(assessment?.status))return false;
  if(assessment.status==='measured'&&(!Number.isSafeInteger(assessment.width)||!Number.isSafeInteger(assessment.height)
    ||assessment.width<60||assessment.height<80||assessment.pixels!==assessment.width*assessment.height
    ||assessment.pixels>25000000||!['jpg','png','gif','webp'].includes(assessment.format)
    ||!/^[a-f0-9]{64}$/.test(assessment.contentHash)))return false;
  c.assessment=assessment.status==='measured'?{status:'measured',width:assessment.width,height:assessment.height,
    pixels:assessment.pixels,format:assessment.format,aspectRatio:assessment.aspectRatio,contentHash:assessment.contentHash,checkedAt:now}
    :{status:assessment.status,checkedAt:now};
  return true;
}
function coverView(store,book){
  if(!book)return null;
  const entry=entryFor(store,book),current=safeImageReference(book.coverUrl);
  const candidates=(entry?.candidates||[]).map(c=>({...structuredClone(c),current:c.url===current}));
  // A rank is an indication of file quality only, never automatic identity
  // verification. Identical bytes are not additional independent candidates.
  const seen=new Set(),measured=candidates.filter(c=>c.assessment?.status==='measured')
    .sort((a,b)=>b.assessment.pixels-a.assessment.pixels||a.id.localeCompare(b.id));
  let rank=0;
  for(const c of measured){
    const key=c.assessment.contentHash;
    if(seen.has(key)){c.duplicate=true;continue;}
    seen.add(key);c.qualityRank=++rank;
  }
  return {protected:protectedCover(book),currentUrl:current,currentLocal:Boolean(book.localCoverUrl),
    candidates:candidates.sort((a,b)=>(a.qualityRank||Infinity)-(b.qualityRank||Infinity)||a.id.localeCompare(b.id))};
}
module.exports={safeImageReference,protectedCover,pageCoverCandidates,existingCoverCandidates,mergeCoverCandidates,importCoverCandidates,
  measureCover,pendingCandidate,recordAssessment,coverView};
