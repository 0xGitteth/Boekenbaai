'use strict';

// Brave discovery stays separate from reading the publisher's original page.
// Untrusted search results are never treated as verified bibliographic facts.
const https=require('node:https');
const dns=require('node:dns').promises;
const {safeCoverUrl,publicIPv4}=require('./lib/cover-assets');
const {normalizeIsbn,isValidIsbn,toIsbn13,normalizeLanguage}=require('./isbn-lookup-core-impl');
const {narrativeDescription}=require('./book-brave-description');
const {equivalentAuthorName}=require('./book-import-autonomy');

function cleaned(value,max=600) {
  return String(value??'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
}
function normalize(value) {
  return cleaned(value,500).normalize('NFKD').replace(/[\u0300-\u036f]/g,'')
    .toLocaleLowerCase('nl-NL').replace(/[^a-z0-9]+/g,' ').trim();
}
function sameWorkTitle(targetTitle,candidateTitle,author='') {
  const expected=normalize(targetTitle);
  if(!expected)return false;
  // Publisher or shop names following a vertical bar are not part of
  // bibliographic titles. Do not treat an unseparated longer title (e.g.
  // "Dune Messiah") as an edition of "Dune".
  const title=normalize(cleaned(candidateTitle,500).split(/\s+\|\s+/)[0]);
  const fullAuthor=normalize(author);
  const candidates=[title];
  if(fullAuthor){
    if(title.endsWith(' '+fullAuthor))
      candidates.push(title.slice(0,-fullAuthor.length-1));
    if(title.startsWith(fullAuthor+' '))
      candidates.push(title.slice(fullAuthor.length+1));
    for(const label of ['cover','omslag','kaft','boek']){
      if(title.endsWith(' '+fullAuthor+' '+label))
        candidates.push(title.slice(0,-fullAuthor.length-label.length-2));
    }
  }
  return candidates.some(value=>value===expected);
}
function matchTitleAuthor(target,candidate,context='') {
  const author=normalize(target.author);
  if(author.length<2||!sameWorkTitle(target.title,candidate.title,target.author))return false;
  const surname=author.split(' ').filter(x=>x.length>=3).slice(-1)[0]||author;
  const headline=normalize(candidate.title);
  return headline.includes(surname)||normalize(candidate.author).includes(surname)
    ||normalize(String(context).slice(0,18000)).includes(surname);
}
function parseMonthlyRemaining(response) {
  const policy=response?.headers?.get?.('x-ratelimit-policy');
  const remaining=response?.headers?.get?.('x-ratelimit-remaining');
  // Missing or empty header fields must NEVER become a confirmed zero.
  // Number('') is 0; accepting it could freeze every approved search.
  if(typeof policy!=='string'||!policy.trim()
    ||typeof remaining!=='string'||!remaining.trim())return null;
  const windows=policy.split(',').map(p=>p.trim());
  const amounts=remaining.split(',').map(p=>p.trim());
  if(windows.length!==amounts.length)return null;
  const monthly=windows.map((window,index)=>
    /(?:^|;)\s*w\s*=\s*(?:2592000|2628000|2678400|2[5-7]\d{5})(?:\s*;|$)/.test(window)
      ?index:-1).filter(index=>index!==-1);
  // The only admissible evidence is ONE explicitly labelled monthly bucket
  // with a complete non-negative decimal integer at the SAME position.
  if(monthly.length!==1||!/^\d+$/.test(amounts[monthly[0]]))return null;
  // Brave documents a monthly limit of 0 as unlimited, not exhausted.
  // Require a positive, explicitly bounded quota before interpreting its balance.
  const limitText=windows[monthly[0]].match(/^\s*(\d+)\s*;/)?.[1];
  const limit=Number(limitText);
  if(!Number.isSafeInteger(limit)||limit<=0)return null;
  const value=Number(amounts[monthly[0]]);
  return Number.isSafeInteger(value)&&value<=limit?value:null;
}
function queryFor(step,target) {
  const title=cleaned(target.title,150).replace(/["\r\n]/g,'');
  const author=cleaned(target.author,130).replace(/["\r\n]/g,'');
  const isbn=String(target.isbn||'').replace(/[^0-9X]/gi,'');
  // ISBN is already a precise edition identifier. Do not force every
  // catalogue spelling, publisher name and subtitle into the same query.
  if(step===0)return isValidIsbn(isbn)?isbn:title+' '+author+' boek';
  if(step===1)return (isValidIsbn(isbn)?isbn:title+' '+author)+' kaft';
  return title+' '+author+' beschrijving';
}
async function fetchBrave(step,target,{apiKey,fetchImpl=globalThis.fetch,timeoutMs=25000}={}) {
  if(!apiKey||typeof apiKey!=='string')return {error:'not_configured'};
  const image=step===1;
  const endpoint=image?'https://api.search.brave.com/res/v1/images/search'
    :'https://api.search.brave.com/res/v1/web/search';
  const url=new URL(endpoint);
  url.searchParams.set('q',queryFor(step,target));
  url.searchParams.set('country','NL');
  url.searchParams.set('search_lang','nl');
  url.searchParams.set('safesearch','strict');
  url.searchParams.set('count',image?'8':'8');
  if(!image){
    url.searchParams.set('result_filter','web');
    url.searchParams.set('extra_snippets','true');
    url.searchParams.set('text_decorations','false');
  }
  const ctl=new AbortController();
  const timer=setTimeout(()=>ctl.abort(),Math.max(1000,Math.min(timeoutMs,30000)));
  try{
    const response=await fetchImpl(url.toString(),{
      headers:{'X-Subscription-Token':apiKey,Accept:'application/json'},
      signal:ctl.signal,redirect:'error',
    });
    const providerRemaining=parseMonthlyRemaining(response);
    if(!response.ok) {
      const error=response.status===429?'rate_limited':response.status===402?'payment_required'
        :[401,403].includes(response.status)?'unauthorized'
        :response.status===408?'timeout':response.status>=500?'provider_temporary':'provider_error';
      return {error,providerRemaining,httpStatus:response.status};
    }
    if(Number(response.headers?.get?.('content-length')||0)>350000)
      return {error:'too_large',providerRemaining};
    const raw=await response.text();
    if(raw.length>350000)return {error:'too_large',providerRemaining};
    const data=JSON.parse(raw);
    if(image){
      return {providerRemaining,httpStatus:response.status,images:(Array.isArray(data.results)?data.results:[]).slice(0,8)
        .map(x=>({title:cleaned(x.title,240),pageUrl:String(x.url||'').slice(0,1500),
          imageUrl:String(x.properties?.url||'').slice(0,1500),
          width:Number(x.properties?.width||0),height:Number(x.properties?.height||0)}))};
    }
    return {providerRemaining,httpStatus:response.status,pages:(Array.isArray(data.web?.results)?data.web.results:[])
      .slice(0,8).map(x=>({title:cleaned(x.title,250),url:String(x.url||'').slice(0,1600),
        bookHints:searchBookHints(x),
        snippets:[...new Set([x.description,...(Array.isArray(x.extra_snippets)?x.extra_snippets.slice(0,5):[])]
          .filter(v=>typeof v==='string').map(v=>cleaned(decodeEntities(v),650)).filter(Boolean))]}))};
  }catch(err){
    return {error:ctl.signal.aborted||err?.name==='AbortError'?'timeout':'request_error',errorCode:err?.cause?.code||err?.code||''};
  }finally{clearTimeout(timer);}
}
function decodeEntities(raw){
  return String(raw||'').replace(/&(?:amp|quot|apos|lt|gt|nbsp|#(\d+)|#x([0-9a-f]+));/gi,
    (m,dec,hex)=>{
      if(dec||hex){const code=parseInt(dec||hex,hex?16:10);
        return code>0&&code<=0x10ffff?String.fromCodePoint(code):m;}
      return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}[m.slice(1,-1).toLowerCase()]||m;
    });
}
function attributes(tag){
  const a={};
  for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    a[m[1].toLowerCase()]=decodeEntities(m[2]??m[3]);
  return a;
}
function metaFields(html){
  const out={};
  for(const m of html.matchAll(/<meta\s+[^>]*>/gi)){
    const a=attributes(m[0]),key=String(a.name||a.property||'').toLowerCase();
    if(key&&a.content&&!out[key])out[key]=a.content;
  }
  return out;
}
function asOne(value){
  if(Array.isArray(value))return asOne(value[0]);
  if(value&&typeof value==='object')return value.name||value['@id']||value.url||'';
  return value||'';
}
function graphNodes(x,depth=0){
  if(depth>4||!x||typeof x!=='object')return [];
  if(Array.isArray(x))return x.slice(0,40).flatMap(n=>graphNodes(n,depth+1));
  return [x,...graphNodes(x['@graph'],depth+1)];
}
function searchBookHints(result){
  // Brave may supply structured schema.org data in addition to text.
  // Keep only bounded, relevant fields for the temporary search session.
  const nodes=[result?.book,...graphNodes(result?.schemas)].filter(n=>n&&typeof n==='object');
  return nodes.slice(0,20).flatMap(n=>{
    const kinds=Array.isArray(n['@type'])?n['@type']:[n['@type']];
    if(n!==result.book&&!kinds.some(k=>/(?:^|\/)Book$|(?:^|\/)Product$/i.test(k||'')))return [];
    const isbn=String(n.isbn||n.gtin13||n.gtin||'').replace(/[^0-9X]/gi,'');
    const title=cleaned(asOne(n.name||n.title),250);
    const author=cleaned(asOne(n.author),180);
    if(!title&&!isValidIsbn(isbn))return [];
    return [{title,author,isbn:isValidIsbn(isbn)?toIsbn13(isbn):'',pageCount:validPages(n.numberOfPages),
      publisher:cleaned(asOne(n.publisher),180),publishedYear:validYear(n.datePublished),language:normalizeLanguage(asOne(n.inLanguage))}];
  }).slice(0,8);
}
function validPages(value){
  if(!/^\d{1,5}$/.test(String(value??'').trim()))return null;
  const n=Number(value);return n>0&&n<20000?n:null;
}
function validYear(value){
  const m=String(value||'').match(/^(\d{4})(?:-\d{2}(?:-\d{2})?)?$/);
  return m&&Number(m[1])>=1000&&Number(m[1])<=new Date().getFullYear()+1?Number(m[1]):null;
}
function jsonldBook(html){
  for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
    const a=attributes(m[1]);
    if(!/application\/ld\+json/i.test(a.type||'')||m[2].length>140000)continue;
    try{
      const decoded=JSON.parse(m[2].trim());
      for(const n of graphNodes(decoded)){
        const kinds=Array.isArray(n['@type'])?n['@type']:[n['@type']];
        if(kinds.some(k=>/^(?:https?:\/\/schema\.org\/)?(?:Book|Product)$/i.test(k||'')))
          return n;
      }
    }catch{/* Some sites emit invalid JSON-LD. Other tags may still work. */}
  }
  return {};
}
function visibleText(value,max=2500){
  return cleaned(decodeEntities(String(value||'').replace(/<\/?(?:p|br|div|li|dt|dd)\b[^>]*>/gi,' ')),max);
}
function labelledDescriptions(html){
  const candidates=[];
  // Prefer a semantic description element rather than arbitrary page text.
  for(const m of html.matchAll(/<(p|div|section|article)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)){
    const a=attributes(m[2]),tokens=(a.class||'').split(/\s+/);
    if(a.itemprop==='description'||tokens.some(t=>/^(?:book-description|product-description|boekomschrijving|book-summary|product-summary)$/i.test(t))){
      candidates.push(visibleText(m[3]));
    }
  }
  // Publisher pages often have a standalone heading or tab label followed
  // by paragraphs. Stop at the next heading or author/edition/review block.
  const label=/<(h[2-6]|p|strong|b|span|div)\b[^>]*>\s*(?:Omschrijving|Beschrijving|Boekomschrijving|Over het boek|Samenvatting|Description|About the book)\s*<\/\1\s*>/gi;
  for(const m of html.matchAll(label)){
    const rest=html.slice(m.index+m[0].length,m.index+m[0].length+10000)
      .split(/<h[1-6]\b|<(?:p|strong|b|span|div)\b[^>]*>\s*(?:Fragment|Auteur|Over de auteur|Edities\b|Details|Specificaties|Meer boeken|Recensies|Reviews|Bestel)\b/i)[0];
    const paragraphs=[...rest.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p\s*>/gi)].map(p=>visibleText(p[1])).filter(Boolean);
    if(paragraphs.length)candidates.push(paragraphs.join(' '));
  }
  return candidates;
}
function explicitIsbns(value){
  const found=String(value||'').match(/\b(?:ISBN(?:[- ]?1[03])?|EAN)\s*[:#]?\s*((?:97[89][ -]?)?(?:[0-9][ -]?){9}[0-9Xx])(?![0-9])/gi)||[];
  return [...new Set(found.map(v=>v.replace(/^.*?\b(?:ISBN(?:[- ]?1[03])?|EAN)\s*[:#]?\s*/i,'').replace(/[^0-9X]/gi,''))
    .filter(isValidIsbn).map(toIsbn13))];
}
function parseBookPage(html,target,url) {
  if(typeof html!=='string'||html.length>700000)return null;
  let location;
  try{location=safeCoverUrl(url);if(location.protocol!=='https:')return null;}catch{return null;}
  const meta=metaFields(html),book=jsonldBook(html);
  const h1=html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i);
  const primaryTitle=cleaned(asOne(book.name||book.headline)||meta['og:title']
    ||(h1?decodeEntities(h1[1]):''),350);
  const subtitles=[book.subtitle,book.subTitle,book.alternateName,meta['book:subtitle'],meta['og:subtitle']]
    .flatMap(value=>Array.isArray(value)?value:[value]).filter(value=>typeof value==='string')
    .map(value=>cleaned(decodeEntities(value),180)).filter(Boolean);
  // Some publisher pages place the subtitle in a nearby heading rather
  // than the structured Book object. Only use it if the main heading agrees
  // with the primary title and the concatenation is the full target title.
  if(h1&&normalize(decodeEntities(h1[1]))===normalize(primaryTitle)){
    const nearby=html.slice(h1.index+h1[0].length,h1.index+h1[0].length+1500);
    for(const h of nearby.matchAll(/<(h[234]|p)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)){
      const value=visibleText(h[2],200);
      if(value.length<=180)subtitles.push(value);
    }
  }
  const title=[primaryTitle,...subtitles.map(subtitle=>primaryTitle+' '+subtitle)]
    .find(value=>sameWorkTitle(target.title,value,target.author))||primaryTitle;
  const author=cleaned(asOne(book.author)||meta.author||meta['book:author']||meta['og:author']||'',220);
  const allText=decodeEntities(html.replace(/<script\b[\s\S]*?<\/script\s*>/gi,' ')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi,' ').replace(/<[^>]*>/g,' ')).slice(0,45000);
  const mainIsbns=[book.isbn,book.gtin13,book.gtin,meta['book:isbn'],meta['og:isbn'],meta.isbn]
    .filter(v=>typeof v==='string'||typeof v==='number').map(v=>String(v).replace(/[^0-9X]/gi,'')).filter(isValidIsbn).map(toIsbn13);
  const labelled=explicitIsbns(allText);
  // A page with several edition identifiers is work-level evidence only,
  // unless the structured primary edition is unambiguous. Never transfer
  // a cover or page count from an adjacent edition's row.
  const primaryIsbns=[...new Set(mainIsbns)];
  const isbn=primaryIsbns.length===1?primaryIsbns[0]:!primaryIsbns.length&&labelled.length===1?labelled[0]:'';
  const wantedIsbn=String(target.isbn||'').replace(/[^0-9X]/gi,'');
  // Exact ISBN or title+author is mandatory; a similar title is insufficient.
  const exactIsbn=Boolean(isValidIsbn(isbn)&&isValidIsbn(wantedIsbn)&&toIsbn13(isbn)===toIsbn13(wantedIsbn));
  const sameTitle=sameWorkTitle(target.title,title,target.author);
  const sameWork=matchTitleAuthor(target,{title,author},allText.slice(0,15000));
  // A matching ISBN alone is insufficient when the structured title names
  // a different work. Exact title and work-level identity remain mandatory.
  if(!sameTitle||(!exactIsbn&&!sameWork))return null;
  const description=[asOne(book.description),...labelledDescriptions(html),meta.description,meta['og:description']]
    .map(value=>narrativeDescription(visibleText(value))).filter(Boolean)
    .sort((a,b)=>b.length-a.length)[0]||'';
  let coverUrl='';
  const rawImage=asOne(book.image)||meta['og:image']||meta['twitter:image']||'';
  if (typeof rawImage === 'string' && rawImage.trim()) {
    try {
      const resolved=new URL(rawImage.trim(),location).href;
      const u=safeCoverUrl(resolved);
      // new URL('', page) produces the HTML page itself; it is not a cover.
      if (u.href !== location.href
        && !/(?:logo|avatar|placeholder|social|banner|og-default|default-image)/i.test(u.pathname)
        && /^(?:https?):$/.test(u.protocol)) coverUrl=u.href;
    } catch {/* No valid image on this page. */}
  }
  const rawKeywords=book.keywords||meta.keywords||[];
  const genres=Array.isArray(book.genre)?book.genre:[book.genre];
  const tags=[...new Set([...(Array.isArray(rawKeywords)?rawKeywords:String(rawKeywords).split(/[,;|]/)),...genres]
    .map(x=>cleaned(asOne(x),70)).filter(x=>x.length>=3))].slice(0,16);
  // Only use plain-text edition fields when the page contains one ISBN.
  // Structured fields belong to the primary Book/Product object.
  const singleEdition=labelled.length<=1&&(!labelled.length||labelled[0]===isbn);
  const pageMatches=[...allText.matchAll(/\b(?:Aantal\s+pagina['’]?s|Omvang|Pagina['’]?s|Pages)\s*[:]?\s*(\d{1,5})\b|\b(\d{1,5})\s+pagina['’]?s\b/gi)]
    .map(m=>validPages(m[1]||m[2])).filter(Boolean);
  const pageCounts=[...new Set(pageMatches)];
  const pageCount=validPages(book.numberOfPages)||validPages(meta['book:pages'])||(singleEdition&&pageCounts.length===1?pageCounts[0]:null);
  const publishedYear=validYear(book.datePublished||meta['book:release_date']);
  const language=normalizeLanguage(asOne(book.inLanguage)||meta['book:language']||'');
  return {title,author,isbn,description,coverUrl,tags,
    publisher:cleaned(asOne(book.publisher),180),publishedYear,language,pageCount,
    confidence:exactIsbn?'isbn':'title_author',origin:location.hostname,sourceUrl:location.href};
}
// Separate work-level reading of book reviews/analyses. The legacy edition
// parser remains unchanged. Never use review article text to fill edition
// facts. Require an exact book heading and full author, not a title substring.
function parseResearchPage(html,target,url){
  if(typeof html!=='string'||html.length>700000)return null;
  let location;
  try{location=safeCoverUrl(url);if(location.protocol!=='https:')return null;}catch{return null;}
  let base=parseBookPage(html,target,location.href);
  const title=normalize(target.title),author=normalize(target.author);
  if(!title||!author)return null;
  const meta=metaFields(html),structured=jsonldBook(html);
  // Some single-edition product pages decorate the actual title with a
  // series name or age marker. Accept a bounded known series wrapper only
  // if the original page independently identifies the exact edition AND
  // full author. Never relax the legacy edition parser or match sequels.
  if(!base&&target.isbn){
    const heading=html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i);
    const headingText=heading?visibleText(heading[1],350):'';
    const advertised=cleaned(asOne(structured.name||structured.headline)||meta['og:title']||headingText,350);
    const series=[asOne(structured.isPartOf),asOne(structured.series),meta['book:series'],'Lezen is te gek']
      .map(normalize).filter(s=>s.length>=5&&s!==title);
    const strip=value=>{
      // Strip only explicit age markers, never a bare volume number.
      let normalized=normalize(String(value).replace(/\s+\d{1,2}\s*(?:\+|jaar)\s*$/i,''));
      const prefix=series.find(s=>normalized.startsWith(s+' '));
      if(prefix)normalized=normalized.slice(prefix.length+1);
      return normalized;
    };
    if(advertised&&strip(advertised)===title&&normalize(advertised)!==title){
      const candidate=parseBookPage(html,{...target,title:advertised},location.href);
      const nearby=heading?visibleText(html.slice(heading.index+heading[0].length,heading.index+heading[0].length+1200),450):'';
      const matchingAuthor=candidate?.author?equivalentAuthorName(candidate.author,target.author)
        :headingText&&strip(headingText)===title&&(' '+normalize(nearby)+' ').includes(' '+author+' ');
      if(candidate?.confidence==='isbn'&&matchingAuthor)base={...candidate,title:target.title,author:target.author};
    }
  }
  // An exact ISBN cannot override a conflicting explicitly supplied author.
  const sourceAuthorMatches=base?.author&&equivalentAuthorName(base.author,target.author);
  if(base&&base.author&&!sourceAuthorMatches)return null;
  if(base&&(base.confidence==='isbn'||(sameWorkTitle(target.title,base.title,target.author)&&sourceAuthorMatches))){
    const sourceTerms={};
    const values=x=>(Array.isArray(x)?x:[x]).map(asOne).filter(x=>typeof x==='string'&&x.trim()).slice(0,40);
    for(const [key,value] of Object.entries({
      subjects:structured.subjects||structured.subject||structured.about||meta.subject,
      topics:structured.topics||structured.topic||meta.topics,
      categories:structured.category||structured.categories||meta.category,
      keywords:structured.keywords||meta.keywords,genre:structured.genre
    })){
      const terms=values(value);
      if(terms.length)sourceTerms[key]=terms;
    }
    return {...base,title:target.title,author:target.author,sourceTerms};
  }
  const h1=html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i);
  if(!h1)return null;
  const heading=normalize(visibleText(h1[1],500));
  const lead=heading.match(/^(?:boekverslag|boekbespreking|recensie|samenvatting|boekanalyse)(?: nederlands| engels)?\s+(.+)$/);
  if(!lead)return null;
  const full=[title+' '+author,title+' door '+author,title+' van '+author,author+' '+title];
  const article=html.match(/<article\b[^>]*>([\s\S]*?)<\/article\s*>/i)
    ||html.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i);
  if(!article)return null;
  const body=article[1].replace(/<(script|style|noscript|nav|aside|footer|header|form|button)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
    .split(/<h[2-6]\b[^>]*>\s*(?:reacties|andere boekverslagen|gerelateerde boeken|aanbevolen)\b/i)[0];
  const researchText=visibleText(body,5000);
  const labelledAuthor=normalize(researchText.slice(0,500));
  if(!full.includes(lead[1])&&!(lead[1]===title&&
    (' '+labelledAuthor+' ').includes(' auteur '+author+' ')))return null;
  if(researchText.length<90)return null;
  // A review can describe a work, not its specific paperback/hardback.
  // Never emit its ISBN, page count, cover, year, etc. as edition evidence.
  return {title:target.title,author:target.author,isbn:'',confidence:'title_author',
    sourceUrl:location.href,origin:location.hostname,sourceKind:'analysis',
    description:'',tags:[],researchText};
}
// Race non-abortable DNS/policy promises against the same end-to-end deadline.
// Late resolutions/rejections are handled without opening another connection.
function beforeAbort(signal,operation){
  if(signal.aborted)return Promise.reject(new Error('source_timeout'));
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(new Error('source_timeout'));
    signal.addEventListener('abort',abort,{once:true});
    Promise.resolve().then(()=>{
      if(signal.aborted)throw new Error('source_timeout');
      return operation();
    }).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}
// Safeguarded remote HTML retrieval: DNS pinning, public IPv4 only,
// HTTPS only, bounded payload, redirects and end-to-end timeout.
async function fetchHtml(url,{maxBytes=520000,timeoutMs=6500,
  dnsLookup=dns.lookup,httpsGet=https.get,allowRedirect=null}={}) {
  const ctl=new AbortController();
  let timeout,phase='url';
  try {
    timeout=setTimeout(()=>ctl.abort(),Math.min(Math.max(timeoutMs,500),10000));
    let current=url;
    for(let redirect=0;redirect<=2;redirect++){
      phase='url';
      const parsed=safeCoverUrl(current);
      if(parsed.protocol!=='https:')return {error:'unsafe_url'};
      phase='dns';
      const addrs=await beforeAbort(ctl.signal,()=>dnsLookup(parsed.hostname,{family:4,all:true}));
      if(!addrs.length||addrs.some(x=>!publicIPv4(x.address)))return {error:'unsafe_dns',phase};
      phase='http';
      const result=await beforeAbort(ctl.signal,()=>new Promise((resolve,reject)=>{
        let finished=false;
        const req=httpsGet(parsed,{
          headers:{Accept:'text/html,text/plain;q=0.3','User-Agent':'Boekenbaai/1.0 (school-library-metadata)'},
          lookup:(_h,_opt,cb)=>cb(null,addrs[0].address,4),
          family:4,signal:ctl.signal,
        },res=>{
          // A stream error can occur even after redirect/404 early returns.
          // The request error handler does not observe IncomingMessage errors.
          res.on('error',reject);
          const status=res.statusCode;
          if([301,302,303,307,308].includes(status)){
            res.resume();resolve({redirect:res.headers.location});return;
          }
          if([404,410].includes(status)){res.resume();resolve({status,body:''});return;}
          if(status===408||status===429||status>=500){res.resume();resolve({error:'source_unavailable',status});return;}
          const type=String(res.headers['content-type']||'').toLowerCase();
          if(status!==200||!/(?:text\/html|text\/plain|application\/xhtml\+xml)/.test(type)){
            res.resume();resolve({error:'not_html',status});return;
          }
          if(Number(res.headers['content-length'])>maxBytes){
            res.destroy();resolve({error:'too_large'});return;
          }
          const chunks=[];let length=0;
          res.on('data',b=>{length+=b.length;if(length>maxBytes){res.destroy();resolve({error:'too_large'});}else chunks.push(b);});
          res.on('end',()=>{if(!finished){finished=true;resolve({status,body:Buffer.concat(chunks).toString('utf8')});}});
        });
        req.on('error',reject);
      }));
      if(result.redirect){
        phase='redirect_policy';
        const next=new URL(result.redirect,parsed).href;
        // The destination can be a different path or host. Require a fresh
        // robots.txt decision before opening the redirected HTML page.
        if(typeof allowRedirect==='function' && !(await beforeAbort(ctl.signal,()=>allowRedirect(next))))
          return {error:'robots_disallowed',phase};
        current=next;
        continue;
      }
      return {...result,phase,finalUrl:parsed.href};
    }
    return {error:'too_many_redirects'};
  }catch(err){return {error:ctl.signal.aborted?'timeout':'request_error',phase,errorCode:err?.code||''};}
  finally{clearTimeout(timeout);ctl.abort();}
}
function robotsAllowed(content,path){
  if(!content||typeof content!=='string')return true;
  // Consecutive User-agent directives form one group until a rule starts.
  // A subsequent User-agent directive after rules begins a new group.
  const groups=[];
  let current={agents:[],rules:[]};
  function finishGroup(){
    if(current.agents.length)groups.push(current);
    current={agents:[],rules:[]};
  }
  for(const rawLine of content.split(/\r?\n/)){
    const clean=rawLine.split('#')[0].trim();
    if(!clean){finishGroup();continue;}
    const entry=clean.match(/^(user-agent|disallow|allow)\s*:\s*(.*)$/i);
    if(!entry)continue;
    const type=entry[1].toLowerCase(),value=entry[2].trim();
    if(type==='user-agent'){
      if(current.rules.length)finishGroup();
      current.agents.push(value.toLowerCase());
    }else if(current.agents.length&&value){
      current.rules.push({type,value});
    }
  }
  finishGroup();
  let selected={length:-1,allow:true};
  for(const group of groups){
    if(!group.agents.some(agent=>agent==='*'||agent.includes('boekenbaai')))continue;
    for(const rule of group.rules){
      // Fail conservatively for wildcard Disallow; never let a wildcard
      // Allow match more URLs than it really does.
      if(rule.value.includes('*')&&rule.type==='allow')continue;
      const anchored=rule.value.endsWith('$');
      const withoutAnchor=anchored?rule.value.slice(0,-1):rule.value;
      const prefix=withoutAnchor.split('*')[0];
      if(!prefix||!path.startsWith(prefix))continue;
      if(anchored&&!rule.value.includes('*')&&path!==withoutAnchor)continue;
      const specificity=withoutAnchor.length;
      // A tied Disallow wins, avoiding accidental crawling when groups
      // disagree. A more specific Allow can still override it.
      if(specificity>selected.length
        ||(specificity===selected.length&&rule.type==='disallow')){
        selected={length:specificity,allow:rule.type==='allow'};
      }
    }
  }
  return selected.allow;
}
function snippetText(candidate){
  return (Array.isArray(candidate?.snippets)?candidate.snippets:[]).slice(0,6)
    .filter(v=>typeof v==='string').map(v=>v.slice(0,650)).join(' ');
}
function snippetIsbnMatch(target,candidate){
  const wanted=String(target.isbn||'').replace(/[^0-9X]/gi,'');
  if(!isValidIsbn(wanted))return false;
  if((candidate.bookHints||[]).some(h=>h.isbn===toIsbn13(wanted)))return true;
  const text=[candidate.title,candidate.url,snippetText(candidate)].join(' ');
  // Do not accept an ISBN embedded inside a longer number.
  const values=text.match(/(?<![0-9])(?:97[89][ -]?(?:[0-9][ -]?){9}[0-9]|(?:[0-9][ -]?){9}[0-9Xx])(?![0-9])/g)||[];
  return values.some(v=>{const digits=v.replace(/[^0-9X]/gi,'');return isValidIsbn(digits)&&toIsbn13(digits)===toIsbn13(wanted);});
}
function snippetWorkMatch(target,candidate){
  const full=normalize(target.title),surname=normalize(target.author).split(' ').filter(x=>x.length>=3).at(-1);
  const text=' '+(Array.isArray(candidate.snippets)?candidate.snippets:[]).slice(0,6)
    .filter(v=>typeof v==='string').map(v=>normalize(v)).join(' ')+' ';
  return full.length>=5&&surname&&text.includes(' '+full+' ')&&text.includes(' '+surname+' ');
}
function rankPublisherCandidates(candidates,target){
  // Prefer a plausible publisher hostname, not untrusted snippets as proof.
  // Exact ISBN and work identity checks still apply after opening the page.
  const publisher=normalize(target.publisher).split(' ').filter(x=>x.length>=3
    &&!['uitgeverij','uitgevers','media','boeken','publishing','groep','the','van','het','een','b v'].includes(x));
  const score=candidate=>{
    try{
      const host=new URL(candidate.url).hostname.toLowerCase().replace(/^www\./,'');
      const name=normalize(host.split('.').slice(0,-1).join(' ')).replace(/ /g,'');
      const publisherMatch=publisher.length&&publisher.every(token=>name.includes(token));
      // Snippets only help prioritize which original pages to inspect.
      // They never authenticate a book, edition, image or description.
      return (snippetIsbnMatch(target,candidate)?8:0)+(publisherMatch?4:0)
        +(snippetWorkMatch(target,candidate)?2:0)+(narrativeDescription(snippetText(candidate))?1:0);
    }catch{return 0;}
  };
  return [...candidates].sort((a,b)=>score(b)-score(a));
}
function candidateMayMatch(target,candidate){
  const title=normalize(candidate.title),full=normalize(target.title);
  if(full&&title.includes(full))return true;
  if(snippetIsbnMatch(target,candidate)||snippetWorkMatch(target,candidate))return true;
  // Permit lookup of a plausible split title, not acceptance of it.
  // The fetched page still has to prove the full title and identity.
  return String(target.title||'').split(/\s*[:.]\s+|\s+[–—-]\s+/)
    .map(normalize).filter(part=>part.length>=7&&part.split(' ').length>=2)
    .some(part=>(' '+title+' ').includes(' '+part+' '));
}
async function discoverPages(search,target,{fetchPage=fetchHtml,maxPages=3,onFailure=()=>{},onDiagnostic=()=>{},parsePage=parseBookPage,attemptBudget=null}={}) {
  const candidates=rankPublisherCandidates((Array.isArray(search?.pages)?search.pages:[]).slice(0,8),target);
  const outputs=[];
  const visited=attemptBudget?.visited||new Set(),robots=attemptBudget?.robots||new Map();
  async function takeAttempt(url){
    if(visited.has(url))return false;
    if(attemptBudget&&(!Number.isSafeInteger(attemptBudget.remaining)||attemptBudget.remaining<=0))return false;
    if(attemptBudget?.reserve&&await attemptBudget.reserve(url,attemptBudget.revalidating===true)!==true)return false;
    visited.add(url);
    if(attemptBudget)attemptBudget.remaining--;
    return true;
  }
  async function readPage(url,options){
    const started=Date.now();
    try{return {...(await fetchPage(url,options)||{error:'request_error'}),elapsedMs:Date.now()-started};}
    catch(err){return {error:'request_error',errorCode:err?.code||'',elapsedMs:Date.now()-started};}
  }
  const failureDetail=(url,stage,response)=>({url,stage,reason:response?.error||String(response?.status||'unknown'),
    phase:response?.phase||'',httpStatus:response?.status,errorCode:response?.errorCode||'',elapsedMs:response?.elapsedMs});
  async function allowedPage(url){
    let u;
    try{u=safeCoverUrl(url);if(u.protocol!=='https:')return false;}catch{return false;}
    const root=u.origin;
    if(!robots.has(root)){
      const response=await readPage(root+'/robots.txt',{maxBytes:64000,timeoutMs:3000});
      if(!response||response.error|| (response.status&&![200,404,410].includes(response.status)))onFailure('source_unavailable',failureDetail(root+'/robots.txt','robots',response));
      // A missing or unreachable robots.txt never authorizes extra crawling.
      robots.set(root,!response || response.error || (response.status && ![200,404,410].includes(response.status))
        ? null : (response?.body ?? ''));
    }
    return robots.get(root)!==null && robotsAllowed(robots.get(root),u.pathname+u.search);
  }
  for(const candidate of candidates){
    if(outputs.length>=maxPages||(attemptBudget&&attemptBudget.remaining<=0))break;
    // Search metadata is only used for coarse preselection.
    if(!candidateMayMatch(target,candidate))continue;
    let u;try{u=safeCoverUrl(candidate.url);if(u.protocol!=='https:')continue;}catch{continue;}
    u.hash='';
    if(!await takeAttempt(u.href))continue;
    if(!(await allowedPage(u.href))){
      onDiagnostic({url:u.href,stage:'robots',reason:robots.get(u.origin)===null?'robots_unavailable':'robots_disallowed'});
      continue;
    }
    // The AI research job shares one attempted-page budget across queries;
    // count failed candidates and redirect destinations, not just successes.
    const allowRedirect=attemptBudget?async url=>{
      let next;
      try{next=safeCoverUrl(url);if(next.protocol!=='https:')return false;next.hash='';}catch{return false;}
      if(!await takeAttempt(next.href)){
        onDiagnostic({url:u.href,stage:'redirect',reason:'redirect_budget_or_duplicate'});return false;
      }
      const allowed=await allowedPage(next.href);
      if(!allowed)onDiagnostic({url:next.href,stage:'robots',reason:robots.get(next.origin)===null?'robots_unavailable':'robots_disallowed'});
      else onDiagnostic({url:next.href,stage:'redirect',reason:'redirect_followed'});
      return allowed;
    }:allowedPage;
    const page=await readPage(u.href,{allowRedirect});
    if(!page||page.error)onFailure('source_unavailable',failureDetail(u.href,'page',page));
    if(page?.error||!page?.body){
      onDiagnostic(failureDetail(u.href,'page',page));
      continue;
    }
    const parsed=parsePage(page.body,target,page.finalUrl||u.href);
    onDiagnostic({url:page.finalUrl||u.href,stage:'parse',reason:parsed?'verified':'identity_or_content_mismatch',httpStatus:page.status,elapsedMs:page.elapsedMs});
    if(parsed)outputs.push(parsed);
  }
  return outputs;
}
function selectImageResult(images,target) {
  for(const result of images||[]){
    if(!matchTitleAuthor(target,{title:result.title},''))continue;
    if(result.width&&result.height&&(result.height<200
      ||result.width/result.height<0.45||result.width/result.height>0.92))continue;
    try{const url=safeCoverUrl(result.imageUrl);if(url.protocol==='https:')return url.href;}catch{/* skip */}
  }
  return '';
}
module.exports={normalize,sameWorkTitle,matchTitleAuthor,parseMonthlyRemaining,queryFor,fetchBrave,
  parseBookPage,parseResearchPage,fetchHtml,robotsAllowed,discoverPages,selectImageResult,rankPublisherCandidates,candidateMayMatch};
