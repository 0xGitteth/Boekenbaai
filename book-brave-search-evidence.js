'use strict';
// A search excerpt is a lead, not a verified source. It may prevent a
// disputed edition field being applied, but may never supply that field.
const {normalize,sameWorkTitle}=require('./book-brave-fetch');
const {isValidIsbn,toIsbn13}=require('./isbn-lookup-core-impl');
const {safeCoverUrl}=require('./lib/cover-assets');
const {narrativeDescription}=require('./book-brave-description');
const EDITION_FIELDS=['pageCount','publisher','publishedYear','language'];
function productCandidate(target,candidate){
  const title=normalize(candidate?.title);
  const full=normalize(target.title);
  if(!full||!title.includes(full))return false;
  try{
    const url=safeCoverUrl(candidate.url);
    return url.protocol==='https:'&&!/\/(?:l|b|categorie[eën]?|category|search|zoeken|auteur|author|tags|tag|rubriek|overzicht)(?:\/|$)/i.test(url.pathname);
  }catch{return false;}
}
function editionHints(target,candidate){
  if(!productCandidate(target,candidate)||!isValidIsbn(target.isbn))return [];
  const wanted=toIsbn13(target.isbn);
  const values=[];
  for(const hint of candidate.bookHints||[]){
    if(hint.isbn!==wanted||(hint.title&&!sameWorkTitle(target.title,hint.title,target.author)))continue;
    for(const field of EDITION_FIELDS)if(hint[field])values.push({field,value:hint[field]});
  }
  for(const snippet of candidate.snippets||[]){
    if(typeof snippet!=='string')continue;
    // Require a single unambiguous ISBN and page count in the same excerpt,
    // not unrelated ISBN and pagination in two different search snippets.
    const isbns=[...new Set((snippet.match(/(?<![0-9])(?:97[89][ -]?(?:[0-9][ -]?){9}[0-9]|(?:[0-9][ -]?){9}[0-9Xx])(?![0-9])/g)||[])
      .map(x=>x.replace(/[^0-9X]/gi,'')).filter(isValidIsbn).map(toIsbn13))];
    if(isbns.length!==1||isbns[0]!==wanted)continue;
    const counts=[...new Set([...snippet.matchAll(/\b(?:Aantal\s+pagina['’]?s|Omvang|Pagina['’]?s|Pages)\s*[:]?\s*(\d{1,5})\b|\b(\d{1,5})\s+pagina['’]?s\b/gi)]
      .map(m=>Number(m[1]||m[2])).filter(n=>n>0&&n<20000))];
    if(counts.length===1)values.push({field:'pageCount',value:counts[0]});
  }
  return values;
}
// One shared definition of verified edition disagreement for previews,
// durable checkpoints and the original metadata writer.
function verifiedEditionConflicts(isbn,pages){
  if(!isValidIsbn(isbn))return [];
  const wanted=toIsbn13(isbn);
  const exact=(pages||[]).filter(page=>page?.confidence==='isbn'&&isValidIsbn(page.isbn)&&toIsbn13(page.isbn)===wanted);
  return EDITION_FIELDS.filter(field=>new Set(exact.map(page=>page[field])
    .filter(value=>value!==null&&value!==undefined&&String(value).trim()!=='')
    .map(value=>String(value).trim().toLocaleLowerCase('nl-NL'))).size>1);
}
function searchConflicts(target,candidates,pages){
  const found=new Set();
  for(const page of pages||[]){
    if(page.confidence!=='isbn'||!isValidIsbn(page.isbn)||!isValidIsbn(target.isbn)||toIsbn13(page.isbn)!==toIsbn13(target.isbn))continue;
    for(const candidate of candidates||[]){
      for(const hint of editionHints(target,candidate)){
        if(page[hint.field]&&normalize(String(page[hint.field]))!==normalize(String(hint.value)))found.add(hint.field);
      }
    }
  }
  return [...found];
}
function descriptionLeads(target,candidate){
  if(!productCandidate(target,candidate))return [];
  // Show distinct narrative fragments for review only. Never concatenate
  // snippets, infer a summary, or pass them to the verified metadata writer.
  return [...new Set((candidate.snippets||[]).map(s=>narrativeDescription(s)).filter(Boolean))].slice(0,3);
}
module.exports={EDITION_FIELDS,editionHints,verifiedEditionConflicts,searchConflicts,descriptionLeads};
