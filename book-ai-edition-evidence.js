'use strict';
// Exact-edition observations are independent of generative AI. Keep conflict
// history even when an older research job disappears from the recent-job list.
const {createHash}=require('node:crypto');
const {workKey,usableFor}=require('./book-free-metadata');
const {getCheck}=require('./book-enrichment-trial');
const {SOURCE_ORDER,SOURCE_NAMES}=require('./book-enrichment-sources');
const {equivalentAuthorName}=require('./book-import-autonomy');
const {normalizeLanguage}=require('./isbn-lookup-core-impl');
const {targetFor,sourceReference,pageMatchesTarget}=require('./book-research-knowledge');
const FIELDS=['pageCount','publisher','publishedYear','language'];
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const key=x=>typeof x==='string'?x.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('nl-NL'):String(x);
function validValue(field,value){
  if(field==='pageCount'||field==='publishedYear'){
    if(typeof value!=='number'&&typeof value!=='string')return null;
    if(typeof value==='string'&&!/^\d+$/.test(value.trim()))return null;
    const n=Number(value);
    if(!Number.isSafeInteger(n))return null;
    return field==='pageCount'?(n>0&&n<20000?n:null):(n>=1000&&n<=new Date().getUTCFullYear()+2?n:null);
  }
  if(typeof value!=='string'||!value.trim()||value.length>250||/[\u0000-\u001f\u007f]/.test(value))return null;
  if(field==='language')return normalizeLanguage(value)||null;
  return value.trim().replace(/\s+/g,' ');
}
function collectEditionObservations(book,pages){
  const target=targetFor(book),out=[];
  if(!target?.isbn)return out;
  for(const page of (Array.isArray(pages)?pages:[]).slice(0,12)){
    if(!pageMatchesTarget(target,page)||page.confidence!=='isbn'||page.sourceKind==='analysis')continue;
    const url=sourceReference(page.sourceUrl);
    if(!url)continue;
    for(const field of FIELDS){
      const value=validValue(field,page[field]);
      if(value!==null)out.push({field,value,url});
    }
  }
  return out;
}
function mergeEditionObservations(store,book,observations,now,blockedFields=[]){
  if(!Array.isArray(observations)||(!observations.length&&!blockedFields.length))return;
  const identity=workKey(book),id=digest(identity);
  const editions=store.editions??={};
  if(!editions||typeof editions!=='object'||Array.isArray(editions))throw Error('invalid_edition_store');
  const entry=editions[id]||{identity,fields:{}};
  if(entry.identity!==identity||!entry.fields||typeof entry.fields!=='object'||Array.isArray(entry.fields))throw Error('invalid_edition_store');
  for(const observation of observations){
    const {field}=observation;
    if(!FIELDS.includes(field))continue;
    const value=validValue(field,observation.value),url=sourceReference(observation.url);
    const provider=SOURCE_ORDER.includes(observation.provider)?observation.provider:null;
    if(value===null||(!url&&!provider))continue;
    const f=entry.fields[field]||{conflict:false,values:[]};
    if(!Array.isArray(f.values))throw Error('invalid_edition_store');
    let existing=f.values.find(x=>key(x.value)===key(value));
    if(!existing){
      if(f.values.length)f.conflict=true;
      // Preserve the fact of disagreement even when the evidence cap is hit.
      if(f.values.length>=12){entry.fields[field]=f;continue;}
      existing={value,sources:[]};f.values.push(existing);
    }
    const source=existing.sources.find(x=>x.url===url&&(x.provider||null)===provider);
    if(source)source.lastSeen=now;
    else if(existing.sources.length<12)existing.sources.push({url,...(provider?{provider}:{}),firstSeen:now,lastSeen:now});
    entry.fields[field]=f;
  }
  for(const field of blockedFields){
    if(!FIELDS.includes(field))continue;
    const f=entry.fields[field]||{conflict:false,values:[]};
    f.conflict=true;entry.fields[field]=f;
  }
  editions[id]=entry;
}
// Reuse existing verified ISBN records and previous Brave trial evidence.
// A provider record without a public URL has named provenance, never an
// invented link. Brave's earlier persistent conflict flags remain blocking.
function existingEditionEvidence(db,book){
  const target=targetFor(book),observations=[],blocked=new Set();
  if(!target?.isbn)return {observations,blockedFields:[]};
  for(const provider of SOURCE_ORDER){
    const check=getCheck(db,book,provider),m=check?.metadata;
    if(check?.status!=='found'||!m?.author||!usableFor(book,m)
      ||!equivalentAuthorName(m.author,target.author))continue;
    for(const field of FIELDS){
      const value=validValue(field,m[field]);
      if(value!==null)observations.push({field,value,url:sourceReference(m.sourceUrl),provider});
    }
  }
  for(const job of Array.isArray(db.braveEnrichmentJobs)?db.braveEnrichmentJobs:[]){
    if(job?.source!=='trial')continue;
    const steps=job.trialResults?.[workKey(book)];
    if(!steps||typeof steps!=='object')continue;
    for(const step of Object.values(steps)){
      for(const field of Array.isArray(step?.blockedFields)?step.blockedFields:[]){
        if(FIELDS.includes(field))blocked.add(field);
      }
      observations.push(...collectEditionObservations(book,step?.pages));
    }
  }
  return {observations,blockedFields:[...blocked]};
}
function importExistingEditionEvidence(db,store,book,now){
  const evidence=existingEditionEvidence(db,book);
  mergeEditionObservations(store,book,evidence.observations,now,evidence.blockedFields);
}
function editionView(store,book){
  if(!book)return [];
  const identity=workKey(book),entry=store?.editions?.[digest(identity)];
  if(entry?.identity!==identity)return [];
  return FIELDS.flatMap(field=>{
    const f=entry.fields?.[field];
    if(!f||(!f.conflict&&!f.values?.length))return [];
    const current=validValue(field,book[field]);
    const manual=book.importProvenance?.fieldSources?.[field]?.sourceType==='manual';
    const conflict=f.conflict||f.values.length>1;
    const differs=current!==null&&f.values.some(x=>key(x.value)!==key(current));
    return [{field,current,manual,status:conflict?'source_conflict':differs?'catalogue_conflict':manual?'protected':current!==null?'known':'candidate',
      values:structuredClone(f.values)}];
  });
}
// Only fill genuinely empty fields, from an exact, currently checked
// bibliographic record from an explicit primary metadata provider. Historical
// disagreements, manual values (including deliberate blanks), another
// physical copy's conflicting value, and non-primary web-only proposals block
// automatic writes. Do not infer independence from multiple retailer pages.
const AUTO_SOURCES=['boekenbase','bureau_isbn','easycb'];
function safeEditionChanges(db,store,book){
  if(!targetFor(book)?.isbn)return [];
  const identity=workKey(book),copies=(db.books||[]).filter(b=>b.personalLoanOnly!==true&&workKey(b)===identity);
  return editionView(store,book).flatMap(entry=>{
    if(entry.status!=='candidate'||entry.values.length!==1)return [];
    const {field}=entry,raw=book[field],value=entry.values[0].value;
    if(raw!==undefined&&raw!==null&&raw!==''&&raw!==0)return [];
    if(book.importProvenance?.fieldSources?.[field]?.sourceType==='manual')return [];
    if(copies.some(copy=>{
      const v=validValue(field,copy[field]);
      return (v!==null&&key(v)!==key(value))||
        (copy.importProvenance?.fieldSources?.[field]?.sourceType==='manual'&&v===null);
    }))return [];
    const providers=AUTO_SOURCES.filter(provider=>{
      const check=getCheck(db,book,provider),m=check?.metadata;
      return check?.status==='found'&&Boolean(m?.author)&&usableFor(book,m)
        &&equivalentAuthorName(m.author,book.author)&&validValue(field,m[field])!==null
        &&key(validValue(field,m[field]))===key(value);
    });
    if(!providers.length)return [];
    return [{field,before:raw??null,after:value,providers}];
  });
}
function applySafeEditionChanges(db,store,book,now){
  // Reimport the latest source evidence under the same database lock as
  // application so a newly observed disagreement cannot be skipped.
  importExistingEditionEvidence(db,store,book,now);
  const changes=safeEditionChanges(db,store,book);
  if(!changes.length)return [];
  const audit=store.autoEditionAudit??=[];
  if(!Array.isArray(audit)||audit.length>=10000)return [];
  if(audit.length+changes.length>10000)return [];
  for(const change of changes){
    const previous=book.importProvenance?.fieldSources?.[change.field]||null;
    book[change.field]=change.after;
    book.importProvenance??={};
    book.importProvenance.fieldSources??={};
    book.importProvenance.fieldSources[change.field]={sourceType:'metadata',sourceDetail:change.providers[0]};
    audit.push({bookId:book.id,identity:workKey(book),field:change.field,before:change.before,after:change.after,
      previousProvenance:previous,providers:change.providers,appliedAt:now});
  }
  return changes;
}
module.exports={safeEditionChanges,applySafeEditionChanges,FIELDS,collectEditionObservations,mergeEditionObservations,existingEditionEvidence,importExistingEditionEvidence,editionView};
