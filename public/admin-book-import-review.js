// Staged import UI: all displayed workbook text uses textContent, never HTML.
import {deferredAdministrativeRows,requiresBookReview,countUnresolvedBookWarnings,
  unresolvedGuidedGroups}
  from './admin-book-import-queue.mjs';
(() => {
  'use strict';
  const rootPath = '/api/admin/book-import-stages';
  const importErrorText=window.BOEKENBAAI_IMPORT_DIAGNOSTICS||{};
  const statusNames = {
    ready: 'Klaar', warning: 'Waarschuwing', conflict: 'Conflict',
    unresolved: 'Nog niet opgelost', skipped: 'Overgeslagen',
  };
  const reasonNames = {
    ...importErrorText,
    existing_edition_requires_review: 'Dit ISBN bestaat al in de collectie. Sla deze rij over of beoordeel dit later bij synchroniseren.',
    existing_physical_barcode_requires_correction: 'Deze fysieke barcode wordt al door een ander boek gebruikt. Corrigeer de barcode of sla deze rij over.',
    workbook_physical_barcode_conflict: 'Meerdere boeken in dit Excelbestand hebben dezelfde scanbarcode. Corrigeer deze rijen of sla ze over.',
    printed_barcode_requires_one_copy: 'Deze rij bevat meerdere exemplaren met één fysieke barcode. Gebruik voor elk exemplaar een afzonderlijke rij of verwijder de barcode om op ISBN te scannen.',
    source_conflict_or_missing_identity: 'Corrigeer de brongegevens of sla deze rij over.',
    warnings_need_confirmation: 'Controleer de waarschuwingen en geef toestemming voordat je importeert.',
    loan_context_requires_followup: 'Deze Excel-uitlening kan niet veilig automatisch worden overgenomen. Controleer de leerling/klas of sla de rij over.',
    conflicting_loan_context: 'Deze rij bevat tegenstrijdige leerling- en klasuitleningen. Corrigeer eerst de bron.',
    loan_requires_single_copy: 'Een bestaande uitlening moet aan precies één fysiek exemplaar zijn gekoppeld. Splits de Excelrij in afzonderlijke exemplaren.',
    loan_borrower_needs_review: 'Leerling of klas kan niet eenduidig aan een bestaand account worden gekoppeld. Corrigeer de naam of sla de rij over.',
    loan_borrower_changed: 'De leerling of klas is sinds de analyse gewijzigd. Controleer de import opnieuw.',
    loan_borrower_inactive: 'Deze leerling is niet actief of bestaat niet meer. Controleer de koppeling.',
    duplicate_student_loan_in_workbook: 'Dezelfde leerling heeft volgens Excel meerdere exemplaren van hetzelfde ISBN. Controleer de dubbele regels.',
    student_already_borrowed_edition: 'Deze leerling heeft al een exemplaar van deze editie in Boekenbaai. Een tweede import zou de uitleenlijst vervuilen.',
    loan_requires_physical_copy_match: 'Er zijn meerdere exemplaren en Excel koppelt de uitlening niet aan één specifiek fysiek boek. Vul een unieke fysieke barcode in of controleer het boek handmatig.',
    loan_copy_borrowed_by_other: 'Dit fysieke exemplaar staat al uitgeleend aan iemand anders of aan een andere klas. Het wordt nooit automatisch omgezet.',
    loan_book_student_records_disagree: 'De bestaande uitlening en de uitleenlijst van de leerling komen niet overeen. Laat dit eerst handmatig corrigeren.',
    location_context_requires_followup: 'Dit boek kan niet veilig aan één fysiek exemplaar of klas worden gekoppeld. Corrigeer de brongegevens of de fysieke barcode.',
    skipped: 'Wordt niet geïmporteerd.',
    missing_valid_isbn: 'Voorraad vergelijken kan alleen met een geldig ISBN. Corrigeer het ISBN of sla deze rij over.',
    missing_title_or_author: 'Titel en auteur zijn verplicht bij het toevoegen van boeken. Corrigeer deze gegevens of sla de rij over.',
    possible_existing_book_without_isbn: 'Er staat al een boek met dezelfde titel en auteur maar zonder herkenbaar ISBN. Voeg eerst het juiste ISBN toe aan het bestaande boek om duplicaten te voorkomen.',
    corrected_isbn_matches_original_copy: 'Het oorspronkelijke Excelnummer hoort al bij een bestaand exemplaar. De nieuwe ISBN-correctie kan hetzelfde fysieke boek betreffen. Controleer de bestaande registratie en de uitlening voordat je een extra exemplaar toevoegt. Deze import voegt dit boek niet automatisch toe.',
    ambiguous_unlabelled_copy_metadata: 'Er bestaan al exemplaren van dit ISBN, maar verschillende Excelrijen zonder fysieke barcode hebben afwijkende boekgegevens. Corrigeer de gegevens of geef exemplaren individuele barcodes om te voorkomen dat verkeerde metadata wordt gekoppeld.',
    unmatched_physical_copies: 'De extra exemplaren kunnen niet veilig aan de juiste Excelrijen worden gekoppeld. Controleer de aantallen en fysieke barcodes.',
    source_needs_review: 'Controleer de invoer en accepteer eventuele waarschuwingen.',
    edition_identity_mismatch: 'Het ISBN is hetzelfde, maar titel of auteur komt niet overeen. Corrigeer dit eerst.',
    ambiguous_existing_edition_isbn: 'Een bestaand boek heeft tegenstrijdige ISBN-gegevens. Corrigeer de bestaande editie eerst.',
    invalid_quantity: 'Voer een geldig aantal exemplaren in.',
    quantity_limit_exceeded: 'Er zijn te veel exemplaren voor één editie.',
    reduction_requires_manual_review: 'Er zijn meer exemplaren in Boekenbaai dan in Excel. Bestaande boeken worden nooit automatisch verwijderd. Controleer dit verschil eerst.',
    barcodes_exceed_new_copies: 'Excel bevat nieuwe fysieke barcodes terwijl er volgens de aantallen geen extra boeken bijkomen.',
    isbn_barcode_belongs_to_other_edition: 'De ISBN-scanbarcode hoort bij een andere editie.',
    barcode_belongs_to_other_edition: 'Deze fysieke barcode is al in gebruik bij een ander boek.',
    duplicate_printed_barcode: 'Dezelfde fysieke barcode staat twee keer in Excel.',
    workbook_physical_barcode_conflict: 'Nieuwe fysieke scanbarcodes komen met elkaar in conflict.',
    printed_barcode_requires_one_copy: 'Bij een fysieke barcode hoort maar één exemplaar.',
  };
  const syncActions = {
    add_copies: 'Ontbrekende exemplaren toevoegen',
    unchanged: 'Aantal klopt, blijft onveranderd',
    kept_existing: 'Bestaande voorraad blijft bewust behouden; dit Excel-verschil wordt genegeerd',
    combined: 'Meegeteld bij dezelfde ISBN-editie',
    blocked: 'Controle nodig',
    skipped: 'Overgeslagen',
  };
  const issueNames = {
    ...importErrorText,
    conflicting_edition_isbns: 'Tegenstrijdige ISBN-waarden',
    conflicting_source_columns: 'Tegenstrijdige bronkolommen',
    edition_identity_conflict: 'Boeken met hetzelfde ISBN hebben verschillende gegevens',
    invalid_physical_barcode: 'Ongeldige barcode',
    duplicate_physical_barcode: 'Barcode is dubbel',
    missing_title_after_metadata: 'Titel ontbreekt',
    missing_author_after_metadata: 'Auteur ontbreekt',
    invalid_or_unrecognized_isbn: 'ISBN niet herkend',
    isbn_repaired: 'ISBN automatisch verbeterd',
    isbn_repair_suggested: 'ISBN-correctie voorgesteld',
    unknown_column: 'Onbekende kolom',
    nonstandard_easy_reading_value: 'Afwijkende Makkelijk Lezen waarde',
    class_context_needs_review: 'Klas moet worden gecontroleerd',
    metadata_differs_from_excel: 'Metadata wijkt af van Excel',
    metadata_author_conflict: 'Twee onafhankelijke ISBN-bronnen bevestigen een andere auteur',
    student_loan_unmatched: 'De leerling uit Excel is niet gevonden in Boekenbaai',
    student_loan_ambiguous: 'De leerling uit Excel kan niet eenduidig worden gekoppeld',
    class_loan_unmatched: 'De klas uit Excel is niet gevonden in Boekenbaai',
    class_loan_ambiguous: 'De klas uit Excel kan niet eenduidig worden gekoppeld',
    fixed_location_needs_review: 'De vaste klaslocatie is nog niet bevestigd',
  };
  const fieldDefs = [
    ['title', 'Titel'], ['author', 'Auteur'], ['editionIsbn', 'ISBN'],
    ['barcode', 'Fysieke barcode'], ['quantity', 'Aantal exemplaren'],
    ['publisher', 'Uitgever'], ['publishedYear', 'Uitgavejaar'],
    ['pageCount', 'Pagina’s'], ['language', 'Taal'],
    ['tags', 'Tags'], ['themes', 'Thema’s'], ['coverUrl', 'Cover URL'],
    ['description', 'Beschrijving'], ['easyReading', 'Makkelijk lezen?'],
    ['examMaterial', 'Examenmateriaal'], ['classes', 'Klassen'],
    ['fixedClass', 'Vast in de klas van'],
    ['studentLoan', 'Uitgeleend aan leerling'], ['classLoan', 'Uitgeleend aan klas'],
    ['libraryPresence', 'Aanwezig in bibliotheek'],
  ];

  // A temporary skip must not erase edits the administrator already typed.
  // Skipped rows are still sent to the server as skip-only corrections.
  function toggleSkippedRow(corrections, skippedEdits, index, skipped) {
    if (skipped) {
      const existing = corrections.get(index);
      if (existing && !existing.skip && Object.keys(existing.fields || {}).length) {
        skippedEdits.set(index, existing);
      }
      corrections.set(index, { index, skip: true });
    } else {
      const previous = skippedEdits.get(index);
      if (previous) corrections.set(index, previous);
      else corrections.delete(index);
      skippedEdits.delete(index);
    }
  }

  const make = (tag, cls = '', content = '') => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (content !== '') element.textContent = String(content);
    return element;
  };
  const button = (label, cls = 'btn btn--secondary') => {
    const element = make('button', cls, label);
    element.type = 'button';
    return element;
  };

  function apiBase() {
    const base = window.BOEKENBAAI_API_BASE || document.querySelector('meta[name="boekenbaai-api-base"]')?.content || '';
    return String(base).replace(/\/$/, '');
  }
  async function request(url, body) {
    const token = localStorage.getItem('boekenbaai_token');
    const headers = { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(apiBase() + url, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const details = typeof payload.error === 'string'
        ? ' ('+(importErrorText[payload.error]||'Foutcode '+payload.error)+')' : '';
      throw new Error((payload.message || 'Actie mislukt.') + details);
    }
    return payload;
  }
  function encodeFile(file,onProgress) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const raw = String(reader.result || '');
        resolve(raw.slice(raw.indexOf(',') + 1));
      };
      reader.onprogress = event => {
        if(event.lengthComputable&&typeof onProgress==='function')
          onProgress(event.loaded,event.total);
      };
      reader.onerror = () => reject(Error('Bestand lezen is mislukt.'));
      reader.readAsDataURL(file);
    });
  }

  function downloadExcel(payload){
    if(!payload||typeof payload.file!=='string'||!payload.file)
      throw Error('Geen Excelbestand ontvangen.');
    const binary=atob(payload.file);
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    const objectUrl=URL.createObjectURL(new Blob([bytes],{
      type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }));
    const link=document.createElement('a');
    link.href=objectUrl;
    link.download=payload.filename||'boekenbaai-export.xlsx';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(objectUrl),2000);
  }
  function mountAIResearchTrial(parent){
    const base='/api/admin/book-enrichment/ai';
    const panel=make('details','bb-review__brave bb-review__enrichment-section');
    panel.id='bb-ai-research-trial';
    const notice=make('p','hint','Bekijk de instellingen en resultaten van de AI-onderzoeksproef.');
    notice.setAttribute('role','status');
    const feedback=make('p','hint');feedback.setAttribute('role','status');
    const refreshButton=button('Status vernieuwen');
    const providers=make('div','bb-review__brave-items');
    const form=make('div','bb-review__brave-items');
    const bookSearch=make('input');bookSearch.type='search';bookSearch.placeholder='Zoek titel, auteur of ISBN';
    bookSearch.setAttribute('aria-label','Zoek boek voor AI-onderzoek');
    const bookSelect=make('select');bookSelect.setAttribute('aria-label','Boek voor AI-onderzoek');
    const limits={};
    const formFields=make('div','bb-review__brave-items');
    for(const [key,label,value,max] of [
      ['maxQueries','Maximaal aantal zoekrichtingen',2,8],
      ['maxSearchRequests','Maximaal aantal zoekverzoeken (inclusief wisselen van dienst)',2,16],
      ['maxAiRequests','Maximaal aantal AI-verzoeken (inclusief planning)',1,16],
      ['maxPages','Maximaal aantal bronpogingen',4,12],
      ['maxCoverCandidates','Maximaal aantal omslagbestanden beoordelen (0 = uit)',0,8],
      ['maxIsbnLookups','Maximaal aantal aanvullende gratis ISBN-bronopvragen (0 = uit)',0,4]
    ]){
      const input=make('input');input.type='number';input.min=['maxCoverCandidates','maxIsbnLookups'].includes(key)?'0':'1';input.max=String(max);input.step='1';input.value=String(value);
      const group=make('label','hint');group.append(make('span','',label),input);
      formFields.append(group);limits[key]=input;
    }
    const start=button('AI-proef starten','btn btn--primary');start.disabled=true;
    const debugStart=button('AI-proef starten met debug');debugStart.disabled=true;
    const benchmarkSelect=make('select');benchmarkSelect.setAttribute('aria-label','AI-model voor benchmark');
    const benchmarkStart=button('Modelbenchmark starten');benchmarkStart.disabled=true;
    const benchmarkBox=make('div','bb-review__brave-items');
    benchmarkBox.append(make('h5','','AI-modellen vergelijken'),
      make('p','hint','Vergelijk modellen op dezelfde al opgeslagen openbare ISBN-bronnen. Maximaal één AI-verzoek, geen nieuwe zoekopdrachten of wijzigingen aan boekkaarten.'),
      benchmarkSelect,benchmarkStart);
    const jobs=make('div','bb-review__brave-items');
    const batchPanel=make('div','bb-review__brave-items');
    const batchCount=make('input');batchCount.type='number';batchCount.min='1';batchCount.max='20';batchCount.value='5';batchCount.step='1';
    batchCount.setAttribute('aria-label','Maximaal aantal titels in de reeks');
    const batchLabel=make('label','hint');batchLabel.append(make('span','','Maximaal aantal titels (limieten hierboven gelden per titel)'),batchCount);
    const batchPreviewButton=button('Collectieproef berekenen');
    const batchPreview=make('div','bb-review__brave-items'),batchProgress=make('div','bb-review__brave-items');
    const jobSearch=make('input');jobSearch.type='search';jobSearch.placeholder='Zoek onderzoeksresultaat op titel, auteur of ISBN';jobSearch.setAttribute('aria-label','Zoek onderzoeksresultaat');
    batchPanel.append(make('h5','','Onderzoek meerdere titels'),make('p','hint','Ontbrekende gegevens krijgen voorrang. Eerder onderzochte ongewijzigde edities worden overgeslagen.'),batchLabel,batchPreviewButton,batchPreview);
    batchPanel.hidden=true;
    form.hidden=true;
    form.append(bookSearch,bookSelect,formFields,make('p','hint','Alle verzoeken tellen mee voor de gekozen maxima. Alleen geverifieerde gratis configuraties worden gebruikt.'),start,debugStart,benchmarkBox);
    panel.append(make('summary','','AI-onderzoeksproef'),notice,feedback,refreshButton,providers,form,batchPanel,batchProgress,jobSearch,jobs);
    parent.append(panel);
    let data=null,busy=false,poll=null,selectedBook='',selectedBenchmark='',batchPlan=null,jobLimit=20;
    const selectedClaims=new Map();
    const statusNames={queued:'Wacht op onderzoek',running:'Onderzoek bezig',review:'Voorstellen beoordelen',
      paused:'Onderzoek gepauzeerd',complete:'Onderzoek afgerond',interrupted:'Onderbroken',stale:'Boekgegevens gewijzigd',error:'Onderzoek mislukt',cancelled:'Geannuleerd'};
    const typeNames={subject:'Onderwerp',theme:'Thema',genre:'Genre',motif:'Motief',activity:'Activiteit',story_element:'Verhaalelement',
      reading_trait:'Leeskenmerk',content_warning:'Inhoudswaarschuwing',summary:'Samenvatting',character:'Personage',
      character_development:'Karakterontwikkeling',setting:'Plaats',time:'Tijd',perspective:'Vertelperspectief',structure:'Opbouw',
      title_explanation:'Titelverklaring',conflict:'Conflict',reading_level:'Leesniveau',audience:'Doelgroep',discussion_question:'Bespreekvraag',key_fact:'Kerninformatie',anecdote:'Anekdote',approach:'Invalshoek'};
    function active(){return (data?.jobs||[]).some(j=>j.state==='queued'||j.state==='running');}
    function updateStart(){
      start.disabled=busy||!data?.enabled||active()||!bookSelect.value;
      debugStart.disabled=start.disabled||Object.values(data?.auto||{}).some(Boolean);
      batchPreviewButton.disabled=busy||!data?.enabled||active();
      benchmarkStart.disabled=busy||!data?.enabled||active()||!bookSelect.value||!benchmarkSelect.value;
    }
    function selectedLimits(){
      const chosen={};
      for(const [key,input] of Object.entries(limits)){
        const n=Number(input.value);
        if(!Number.isInteger(n)||n<Number(input.min)||n>Number(input.max)){feedback.textContent='Controleer de opgegeven maxima.';return null;}
        chosen[key]=n;
      }
      return chosen;
    }
    function invalidatePlan(){batchPlan=null;batchPreview.replaceChildren();}
    function renderBatch(){
      batchProgress.replaceChildren();
      const b=data?.batch;if(!b)return;
      const names={running:'Collectieonderzoek bezig',paused:'Collectieonderzoek gepauzeerd',complete:'Reeks afgehandeld',cancelled:'Reeks geannuleerd'};
      const c=b.counts||{},used=b.used||{},totals=b.totals||{};
      batchProgress.append(make('h5','',names[b.state]||b.state),
        make('p','hint',(c.review||0)+' te beoordelen · '+(c.complete||0)+' afgerond · '+(c.queued||0)+' wachtend · '+(c.running||0)+' bezig · '+((c.paused||0)+(c.interrupted||0)+(c.error||0)+(c.stale||0))+' onderbroken of afwijkend · '+(c.cancelled||0)+' geannuleerd'),
        make('p','hint','Gebruikt: '+(used.search||0)+' / '+(totals.maxSearchRequests||0)+' zoekverzoeken, '+(used.ai||0)+' / '+(totals.maxAiRequests||0)+' AI-verzoeken, '+(used.pages||0)+' / '+(totals.maxPages||0)+' bronpogingen, '+(used.covers||0)+' / '+(totals.maxCoverCandidates||0)+' omslagbestanden, '+(used.isbn||0)+' / '+(totals.maxIsbnLookups||0)+' ISBN-bronopvragen'));
      const control=(action,label,question)=>{
        const btn=button(label);btn.disabled=!data?.enabled;
        btn.addEventListener('click',async()=>{
          if(busy||!data?.enabled||!window.confirm(question))return;
          busy=true;btn.disabled=true;updateStart();
          try{await request(base+'/batch/control',{confirm:true,batchId:b.id,revision:b.revision,action});feedback.textContent='Collectiestatus aangepast.';}
          catch(error){feedback.textContent=error.message||'Collectieactie mislukt.';}
          finally{busy=false;await refresh();}
        });
        batchProgress.append(btn);
      };
      if(b.state==='running')control('pause','Pauzeren na huidige titel','Rond de huidige titel af en pauzeer daarna de reeks?');
      if(b.state==='paused'&&c.queued&&!c.running)control('resume','Resterende titels hervatten','Hervat uitsluitend de wachtende titels binnen de oorspronkelijke maxima? Eerder onderbroken opdrachten blijven afzonderlijk beschikbaar.');
      if(['running','paused'].includes(b.state))control('cancel','Resterende titels annuleren','Annuleer de wachtende opdrachten? Een lopende titel wordt nog binnen zijn oorspronkelijke maxima afgehandeld.');
    }
    function renderBatchPreview(){
      batchPreview.replaceChildren();const plan=batchPlan;if(!plan)return;
      if(!plan.books?.length){batchPreview.append(make('p','hint','Geen nieuwe geschikte titels.'));return;}
      const totals=plan.totals;
      batchPreview.append(make('p','hint',plan.books.length+' titels · maximaal '+totals.maxSearchRequests+' zoekverzoeken, '+totals.maxAiRequests+' AI-verzoeken, '+totals.maxPages+' bronpogingen en '+(totals.maxCoverCandidates||0)+' omslagbestanden en '+(totals.maxIsbnLookups||0)+' aanvullende ISBN-bronopvragen in totaal.'));
      const titles=make('ul');for(const b of plan.books)titles.append(make('li','',b.title+' — '+b.author));
      batchPreview.append(titles,make('p','hint',(plan.remaining||0)+' overige titels buiten deze reeks.'));
      const go=button('Collectieproef bevestigen','btn btn--primary');
      go.addEventListener('click',async()=>{
        if(busy||!data?.enabled||active()||batchPlan!==plan||!window.confirm('Start deze '+plan.books.length+' titels met de getoonde totaallimieten?'))return;
        busy=true;go.disabled=true;updateStart();
        try{await request(base+'/batch/start',{confirm:true,maxBooks:plan.maxBooks,limits:plan.limits,revision:plan.revision});invalidatePlan();feedback.textContent='Collectieproef opgeslagen.';}
        catch(error){feedback.textContent=error.message||'Collectieproef starten mislukt.';invalidatePlan();}
        finally{busy=false;await refresh();}
      });
      batchPreview.append(go);
    }
    function renderBenchmarkModels(){
      selectedBenchmark=benchmarkSelect.value||selectedBenchmark;
      const models=data?.benchmarkModels||[];
      const empty=make('option','','Kies een AI-model');empty.value='';
      benchmarkSelect.replaceChildren(empty);
      for(const entry of models){
        const option=make('option','',entry.provider+' · '+entry.model);
        option.value=JSON.stringify([entry.provider,entry.model]);benchmarkSelect.append(option);
      }
      benchmarkSelect.value=models.some(x=>JSON.stringify([x.provider,x.model])===selectedBenchmark)?selectedBenchmark:'';
      benchmarkBox.hidden=!models.length;
    }
    function renderBooks(){
      selectedBook=bookSelect.value||selectedBook;
      const q=bookSearch.value.trim().toLocaleLowerCase('nl-NL');
      const books=(data?.books||[]).filter(b=>[b.title,b.author,b.isbn].some(x=>String(x||'').toLocaleLowerCase('nl-NL').includes(q)));
      const items=books.slice(0,60);
      const selected=(data?.books||[]).find(b=>b.id===selectedBook);
      if(selected&&!items.some(b=>b.id===selected.id))items.unshift(selected);
      const empty=make('option','','Kies een boek');empty.value='';
      bookSelect.replaceChildren(empty);
      for(const b of items){const option=make('option','',b.title+' — '+b.author+(b.isbn?' ('+b.isbn+')':''));option.value=b.id;bookSelect.append(option);}
      bookSelect.value=selected?selected.id:'';
      updateStart();
    }
    function sourceLink(claim){
      try{
        const url=new URL(claim.sourceUrl);
        if(url.protocol!=='https:'||url.username||url.password)return null;
        const link=make('a','',url.hostname);link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';
        return link;
      }catch{return null;}
    }
    function renderJobs(){
      jobs.replaceChildren();
      // Prune only against the complete refreshed job list, never a search
      // or pagination subset. Preserve local selections across polling.
      const currentJobs=new Map((data?.jobs||[]).map(j=>[j.id,j]));
      for(const [id,selection] of selectedClaims){
        const j=currentJobs.get(id);
        if(j?.state!=='review'){selectedClaims.delete(id);continue;}
        const valid=new Set((j.result?.claims||[]).filter(c=>!(j.approvedIds||[]).includes(c.id)).map(c=>c.id));
        for(const claimId of selection)if(!valid.has(claimId))selection.delete(claimId);
        if(!selection.size)selectedClaims.delete(id);
      }
      const q=jobSearch.value.trim().toLocaleLowerCase('nl-NL');
      const filtered=(data?.jobs||[]).filter(j=>[j.title,j.author,j.isbn].some(x=>String(x||'').toLocaleLowerCase('nl-NL').includes(q)));
      const undo=(data?.coverUndo||[]).filter(j=>[j.title,j.author,j.isbn].some(x=>String(x||'').toLocaleLowerCase('nl-NL').includes(q)));
      if(undo.length){
        const history=make('section','bb-review__brave-job');
        history.append(make('h5','','Automatische omslagwijzigingen herstellen'));
        for(const entry of undo.slice(0,jobLimit)){
          const row=make('div','bb-review__brave-items');
          row.append(make('p','hint',entry.title+' — '+entry.author));
          if(!entry.canRestore)row.append(make('p','hint','Oorspronkelijk bestand ontbreekt; geen automatische herstelactie mogelijk.'));
          else{
            const restore=button(entry.improved?'Vorige omslag herstellen':'Automatisch toegevoegde omslag verwijderen');
            restore.disabled=active();
            restore.addEventListener('click',async()=>{
              if(busy||active()||!window.confirm('Herstel de vorige omslagkeuze voor dit boek? De keuze wordt beschermd tegen automatische wijziging.'))return;
              busy=true;restore.disabled=true;updateStart();
              try{await request(base+'/cover/rollback',{confirm:true,auditId:entry.auditId,revision:entry.revision});feedback.textContent='Vorige omslagkeuze hersteld en beschermd.';}
              catch(error){feedback.textContent=error.message||'Omslag herstellen mislukt.';}
              finally{busy=false;await refresh();}
            });
            row.append(restore);
          }
          history.append(row);
        }
        jobs.append(history);
      }
      const pending=filtered.filter(j=>j.state==='review'&&(j.result?.claims||[]).some(c=>!(j.approvedIds||[]).includes(c.id)));
      const priority=new Set(pending.map(j=>j.id));
      const modelDiagnostics=metric=>{
        const parts=[];
        if(Number.isInteger(metric.httpStatus))parts.push('HTTP '+metric.httpStatus);
        if(metric.errorType)parts.push(metric.errorType);
        if(metric.errorCode)parts.push(metric.errorCode);
        if(metric.finishReason)parts.push('Stopreden: '+metric.finishReason);
        if(Number.isInteger(metric.maxOutputTokens))parts.push('Uitvoer: '+(metric.completionTokens??'onbekend')+' / '+metric.maxOutputTokens+' tokens');
        if(Number.isInteger(metric.reasoningTokens))parts.push('Redeneertokens: '+metric.reasoningTokens);
        if(Number.isInteger(metric.inputBytes))parts.push('Invoer: '+metric.inputBytes+' bytes');
        if(metric.responseFormat)parts.push('Formaat: '+metric.responseFormat);
        const rejects=metric.validationCounts||{};
        for(const [key,label] of Object.entries({jsonSyntax:'Ongeldige JSON-syntaxis',failedGenerationJson:'Afgewezen uitvoer bevat geldige JSON',failedGenerationNotJson:'Afgewezen uitvoer bevat ongeldige JSON',invalidEnvelope:'Ongeldig antwoord',synthesisProposed:'Inhoudelijke AI-voorstellen',draftWithoutSources:'Voorstel zonder bronverwijzing',draftPartialSources:'Onvolledige bronverwijzing',unmappedField:'Onbekend veld (overige informatie)',draftShortened:'Ingekort concept',excludedSourcesOnly:'Alleen uitgesloten bronnen',editionFieldIgnored:'Editieveld niet overgenomen',invalidFields:'Ongeldige velden (voorstellen)',invalidClaimRow:'Ongeldige voorstelstructuur',invalidClaimType:'Ongeldig informatietype',invalidClaimRelevance:'Ongeldige relevantie',invalidClaimLabel:'Ongeldige inhoudstekst',invalidClaimQuote:'Ongeldig citaatveld',invalidClaimSourceId:'Ongeldige bron-ID',invalidCitationShape:'Ongeldige citaatstructuur',invalidAssessmentEnvelope:'Bronbeoordelingen ontbreken of zijn ongeldig',invalidAssessmentRow:'Ongeldige bronbeoordeling',candidateAssessmentUnknownSource:'Beoordeling voor onbekende bron',candidateAssessmentDuplicate:'Dubbele bronbeoordeling',candidateAssessmentInvalidMatch:'Ongeldig identiteitsoordeel',candidateAssessmentInvalidQuality:'Ongeldig kwaliteitsoordeel',unknownSource:'Onbekende bron',quoteMismatch:'Citaat niet gevonden',invalidContent:'Ongeldige inhoud',summaryRejected:'Samenvatting afgewezen',summaryMissing:'Geen samenvatting voorgesteld',candidateMatched:'Kandidaatbronnen passend volgens AI',candidateOtherWork:'Ander boek',candidateUncertain:'Werk onzeker',candidateUnusable:'Bron onvoldoende bruikbaar',candidateAssessmentMissing:'Bronbeoordeling ontbreekt',candidateIdentityMismatch:'Identiteitscitaat niet gevonden',candidateClaimRejected:'Voorstel uit niet-bevestigde kandidaatbron',invalidSupport:'Aanvullend broncitaat ongeldig'})){
          if(Number.isInteger(rejects[key])&&rejects[key]>0)parts.push(label+': '+rejects[key]);
        }
        return parts.length?' · '+parts.join(' · '):'';
      };
      for(const job of [...pending,...filtered.filter(j=>!priority.has(j.id))].slice(0,jobLimit)){
        const item=make('section','bb-review__brave-job');
        item.append(make('h5','',job.title+' — '+job.author),make('p','hint',job.error&&job.state==='complete'?'Afgerond zonder bruikbaar resultaat':statusNames[job.state]||job.state),
          make('p','hint','Zoekverzoeken: '+(job.used?.search||0)+' / '+job.limits.maxSearchRequests+
            ' · AI-verzoeken: '+(job.used?.ai||0)+' / '+job.limits.maxAiRequests));
        if(job.benchmark){
          item.append(make('p','hint','Modelbenchmark: '+job.benchmark.provider+' · '+job.benchmark.model),
            make('p','hint','Bronnen: '+job.benchmark.sourceCount+' · Protocol '+job.benchmark.version+' · Vergelijkcode: '+job.benchmark.evidenceHash+' · Geen automatische verwerking.'));
          const metric=job.result?.benchmarkMetrics?.[0];
          if(metric)item.append(make('p','hint','Resultaat: '+metric.status+' · '+(metric.elapsedMs/1000).toFixed(2)+' s · '+(metric.reportedTokens??'onbekend')+' gemelde tokens · '+metric.reservedTokens+' gereserveerde tokens'+(metric.accountingUnit==='neurons'?' · '+metric.reservedUnits+' gereserveerde neurons':'')+modelDiagnostics(metric)+'.'));
          if(job.error==='benchmark_evidence_changed')item.append(make('p','hint','De opgeslagen bronnen zijn gewijzigd. Er is geen AI-verzoek uitgevoerd.'));
          else if(job.error==='benchmark_unavailable')item.append(make('p','hint','Geen bruikbare modeluitvoer. Controleer de gratis quota en de modelconfiguratie; er is geen alternatief model gebruikt.'));
        }
        for(const metric of job.result?.analysisMetrics||[]){
          item.append(make('p','hint',(metric.purpose==='review'?'Onafhankelijke beoordeling: ':metric.purpose==='review_plan'?'Onafhankelijke onderzoeksplanning: ':'Analyse: ')+metric.model+' · '+metric.status+' · '+(metric.elapsedMs/1000).toFixed(2)+' s'+(Number.isFinite(metric.timeoutMs)?' / '+(metric.timeoutMs/1000)+' s time-outgrens':'')+' · '+(metric.reportedTokens??'onbekend')+' gemelde tokens · '+metric.reservedTokens+' gereserveerde tokens'+(metric.accountingUnit==='neurons'?' · '+metric.reservedUnits+' gereserveerde neurons':'')+modelDiagnostics(metric)+'.'));
        }
        const editorial=job.result?.editorialReview;
        if(editorial){
          item.append(make('p','hint',editorial.status==='reviewed'?'Onafhankelijke beoordeling voltooid: '+editorial.provider+' · '+editorial.model+' · '+(editorial.added||0)+' aanvullingen.':editorial.status==='partial_review'?'Onafhankelijke beoordeling deels bruikbaar. Correcties en onzeker gemarkeerde oorspronkelijke voorstellen zijn behouden.':'Onafhankelijke beoordeling niet voltooid ('+editorial.status+'). Alleen het oorspronkelijke, nog niet onafhankelijk beoordeelde schrijversconcept is beschikbaar.'));
          if(editorial.researchStatus&&editorial.researchStatus!=='not_requested')item.append(make('p','hint','Aanvullend onderzoek: '+editorial.researchStatus+' · '+(editorial.queriesUsed||0)+' zoekrichtingen · '+(editorial.additionalSources||0)+' aanvullende bronpassages · '+(editorial.expandedOriginalSources||0)+' uitgebreidere oorspronkelijke passages.'));
          const detail=make('details');detail.append(make('summary','','Oorspronkelijk AI-concept en beoordelingsbeslissingen'));
          const decisions=new Map((editorial.decisions||[]).map(d=>[d.id,d.requestedAction==='remove'?'flagged_remove':d.action]));
          const labels={keep:'Behouden',uncertain:'Onzeker gemarkeerd',replace:'Gecorrigeerd',remove:'Verwijderd',flagged_remove:'Voorgesteld voor verwijdering; behouden ter controle'};
          (editorial.original||[]).forEach((c,i)=>detail.append(make('p','hint',(labels[decisions.get(i)]||'Niet beoordeeld')+' · '+c.type+': '+c.label+(c.description?' · '+c.description:''))));
          item.append(detail);
        }
        if(data?.debug?.jobId===job.id){
          const debugPanel=make('div','bb-review__brave-items');
          debugPanel.append(make('p','hint','Tijdelijke debugopname: alleen voor de startende beheerder, maximaal 30 minuten. Verdwijnt bij een herstart. Geen leerlinggegevens of sleutels delen.'));
          const view=button('Debuggegevens bekijken'),remove=button('Debuggegevens wissen');
          const output=make('textarea');output.readOnly=true;output.rows=18;output.hidden=true;
          output.setAttribute('aria-label','Tijdelijke AI-debuggegevens (JSON)');
          view.disabled=!data.debug.available;
          view.addEventListener('click',async()=>{
            if(view.disabled)return;view.disabled=true;
            try{
              const response=await request(base+'/debug/read',{jobId:job.id});
              output.value=JSON.stringify(response.trace,null,2);output.hidden=false;
            }catch(error){output.value='';output.hidden=true;feedback.textContent=error.message||'Debuggegevens niet beschikbaar.';}
            finally{view.disabled=false;}
          });
          remove.addEventListener('click',async()=>{
            output.value='';output.hidden=true;
            try{await request(base+'/debug/clear',{jobId:job.id});await refresh();}
            catch(error){feedback.textContent=error.message||'Debuggegevens wissen mislukt.';}
          });
          debugPanel.append(view,remove,output);item.append(debugPanel);
        }
        if(job.limits.maxIsbnLookups!==undefined)item.append(make('p','hint','Aanvullende ISBN-bronopvragen: '+(job.used?.isbn||0)+' / '+job.limits.maxIsbnLookups));
        if(job.result)item.append(make('p','hint',Math.max(0,(job.result.sourceCount||0)-(job.result.fragmentSourceCount||0)-(job.result.candidatePageCount||0))+' gecontroleerde bronnen · '+(job.result.candidatePageCount||0)+' voorlopige webpagina’s · '+(job.result.fragmentSourceCount||0)+' voorlopige zoekfragmentbronnen.'));
        if(job.result?.autoKnowledge?.length)item.append(make('p','hint','Automatisch opgeslagen trefwoorden uit gecontroleerde ISBN-bronnen (aanwezig, niet automatisch hoofdthema): '+job.result.autoKnowledge.map(x=>x.label).join(', ')));
        for(const change of job.result?.autoEdition||[])item.append(make('p','hint','Automatisch aangevuld: '+({pageCount:'paginatal',publisher:'uitgever',publishedYear:'uitgavejaar',language:'taal'}[change.field]||change.field)+' = '+change.after));
        if(job.checkpoint)item.append(make('p','hint','Bronpogingen: '+(job.used?.pages??job.checkpoint.pageAttempts)+' / '+job.limits.maxPages+' · Zoekrichtingen gestart: '+job.checkpoint.intents.length));
        const diagnostics=job.result?.sourceDiagnostics||job.checkpoint?.sourceDiagnostics||[];
        if(diagnostics.length){
          const details=make('details','bb-review__brave-items');
          details.append(make('summary','','Bronpogingen en resultaten ('+diagnostics.length+')'));
          const reasons={verified:'Gecontroleerde bron',candidate_for_ai:'Originele pagina gelezen, identiteit te beoordelen door AI',identity_or_content_mismatch:'Identiteit of inhoud niet herkend',work_identity_mismatch:'Titel van het werk niet herkend',work_author_mismatch:'Auteur van het werk niet bevestigd',edition_identity_mismatch:'Afwijkende editie zonder bruikbare werktekst',no_research_content:'Geen bruikbare inhoud op de pagina',robots_unavailable:'Robotsbeleid niet bereikbaar',robots_disallowed:'Robotsbeleid staat ophalen niet toe',redirect_followed:'Doorverwijzing gevolgd',redirect_budget_or_duplicate:'Doorverwijzing niet binnen resterende limiet',timeout:'Time-out',not_html:'Geen toegankelijke HTML-pagina',too_large:'Bron te groot',request_error:'Verbindingsfout',source_unavailable:'Bron niet bereikbaar'};
          for(const d of diagnostics){
            const line=make('p','hint',(reasons[d.reason]||d.reason)+(d.httpStatus?' · HTTP '+d.httpStatus:'')+' · ');
            const link=sourceLink({sourceUrl:d.url});if(link)line.append(link);details.append(line);
          }
          item.append(details);
        }
        const editionLabels={pageCount:'Paginatal',publisher:'Uitgever',publishedYear:'Uitgavejaar',language:'Taal'};
        const editionStates={source_conflict:'Tegenstrijdige bronnen',catalogue_conflict:'Afwijking van bestaande gegevens',protected:'Handmatig beschermd',known:'Komt overeen',candidate:'Nieuwe gecontroleerde aanvulling'};
        for(const entry of job.edition||[]){
          const detail=make('div','bb-review__brave-items');
          detail.append(make('h6','',editionLabels[entry.field]||entry.field),make('p','hint',editionStates[entry.status]||entry.status));
          if(entry.current!==null)detail.append(make('p','hint','Huidige waarde: '+entry.current));
          for(const value of entry.values||[]){
            const line=make('p','hint',String(value.value)+' · ');
            for(const source of value.sources||[]){
              const link=sourceLink({sourceUrl:source.url});
              if(link)line.append(link,document.createTextNode(' '));
              else if(source.provider){
                const names={boekenbase:'BoekenBase',bureau_isbn:'Bureau ISBN',easycb:'EasyCB',google_books:'Google Books',open_library:'Open Library',isbnbarcode:'ISBNBarcode'};
                line.append(document.createTextNode((names[source.provider]||source.provider)+' '));
              }
            }
            detail.append(line);
          }
          item.append(detail);
        }
        if(job.result?.autoCover)item.append(make('p','hint',job.result.autoCover.improved?'Bestaande omslag automatisch verbeterd en lokaal opgeslagen.':'Ontbrekende omslag automatisch toegevoegd en lokaal opgeslagen.'));
        if(job.covers?.candidates?.length){
          const detail=make('div','bb-review__brave-items');
          detail.append(make('h6','','Omslagkandidaten'),
            make('p','hint',job.covers.protected?'Huidige handmatig gekozen of aangepaste omslag blijft beschermd.':'Beeldkwaliteit en visuele overeenstemming worden afzonderlijk beoordeeld. Vervanging is alleen mogelijk na gecontroleerde vergelijking van hetzelfde omslagontwerp.'),
            make('p','hint','Bestanden beoordeeld: '+(job.used?.covers||0)+' / '+(job.limits.maxCoverCandidates||0)));
          if(job.result?.coverComparison){
            const p=job.result.coverComparison;
            detail.append(make('p','hint','Vergelijking huidige omslag: '+({same:'zelfde ontwerp',different:'ander ontwerp',unknown:'onzeker ontwerp'})[p.design]+' · '+({candidate:'kandidaat beter',current:'huidige beter',equal:'gelijkwaardig',unknown:'kwaliteit onzeker'})[p.better]+(p.uncertain?' · onzeker':'')));
          }
          if(job.covers.visualConflict)detail.append(make('p','hint','Meerdere verschillende afbeeldingsbestanden komen in aanmerking. De exacte uitvoering is onzeker.'));
          for(const candidate of job.covers.candidates){
            const measured=candidate.assessment?.status==='measured',m=candidate.assessment;
            const label=candidate.current?'Huidige omslag':candidate.duplicate?'Dubbel bestand':candidate.qualityRank?'Resolutierang '+candidate.qualityRank:'Kandidaat';
            const row=make('p','hint',label+' · '+(measured?m.width+' × '+m.height+' pixels':m?.status==='invalid'?'Ongeldig of te klein':m?.status==='unavailable'?'Niet bereikbaar':'Nog niet gemeten')+' · '+({consistent_front:'Voorkant komt visueel overeen',rejected:'Visueel afgewezen',uncertain:'Visueel onzeker',unverified:'Visuele identiteit onbevestigd'})[candidate.visualStatus||'unverified']+' · ');
            if(candidate.id===job.covers.suggestedId)row.append(document.createTextNode('Voorkeursvoorstel · '));
            if(candidate.vision?.flags?.length){const flagNames={watermark:'watermerk',price_sticker:'prijssticker',cropped:'bijsnijding',skewed:'scheef',damaged:'beschadigd',blurred:'onscherp',border:'rand',placeholder:'placeholder'};row.append(document.createTextNode(candidate.vision.flags.map(f=>flagNames[f]||f).join(', ')+' · '));}
            const link=sourceLink({sourceUrl:candidate.url});if(link)row.append(link);
            detail.append(row);
          }
          item.append(detail);
        }
        if(job.canResume&&job.resumeRevision){
          const resume=button('Onderzoek hervatten binnen resterende limieten');
          resume.disabled=!data?.enabled||active();
          resume.addEventListener('click',async()=>{
            if(busy||!data?.enabled||active())return;
            if(!window.confirm('Hervat dit onderzoek binnen de oorspronkelijke maxima? Eerder gebruikte verzoeken blijven meetellen.'))return;
            busy=true;resume.disabled=true;updateStart();
            try{
              await request(base+'/resume',{confirm:true,jobId:job.id,revision:job.resumeRevision});
              feedback.textContent='Onderzoek hervat binnen de resterende toestemming.';
            }catch(error){feedback.textContent=error.message||'Hervatten mislukt.';}
            finally{busy=false;await refresh();}
          });
          item.append(resume);
        }
        const checks=[];
        for(const claim of job.result?.claims||[]){
          const row=make('div','bb-review__brave-items');
          if(claim.invalidContent===true){
            row.append(make('p','hint','Historisch voorstel afgewezen: samenvatting bevat geen bruikbare tekst.'));
            item.append(row);continue;
          }
          const checked=(job.approvedIds||[]).includes(claim.id);
          const input=make('input');input.type='checkbox';input.checked=checked||(job.state==='review'&&selectedClaims.get(job.id)?.has(claim.id)===true);input.disabled=checked||job.state!=='review';
          const label=make('label','');label.append(input,document.createTextNode(' '+(typeNames[claim.type]||claim.type)+': '+claim.label));
          row.append(label);
          if(claim.description)row.append(make('p','hint',claim.description));
          if(claim.reviewMode==='ai_synthesis'){
            row.append(make('p','hint','AI-boekinformatie: bronverwijzingen zijn aanwijzingen, geen onafhankelijke inhoudscontrole.'));
            if(claim.evidenceStatus==='unlinked')row.append(make('p','hint','Geen gekoppelde bron; controleer de informatie zelfstandig.'));
            else if(claim.evidenceStatus==='partial')row.append(make('p','hint','Niet alle bronverwijzingen konden worden gekoppeld.'));
            if(claim.uncertain)row.append(make('p','hint','Onzeker voorstel: controle nodig.'));
            if(claim.fieldUnmapped)row.append(make('p','hint','Niet-herkend veld: opgenomen als overige informatie.'));
            if(claim.shortened)row.append(make('p','hint','Inhoud ingekort vanwege de opslaglimiet.'));
          }
          const evidence=make('p','hint',claim.reviewMode==='ai_synthesis'?'Door AI aangewezen bron: ':claim.sourceKind==='search_fragment'?'Voorlopig zoekfragment (originele pagina niet geverifieerd): ':claim.sourceKind==='candidate_page'?'Voorlopige webpagina (werkidentiteit door AI beoordeeld): ':claim.scope==='edition'?'Editiebron: ':'Inhoudelijke bron: ');
          const link=sourceLink(claim);if(link)evidence.append(link);
          else if(claim.sourceProvider){const names={boekenbase:'BoekenBase',bureau_isbn:'Bureau ISBN',easycb:'EasyCB',google_books:'Google Books',open_library:'Open Library',isbnbarcode:'ISBNBarcode'};evidence.append(document.createTextNode(names[claim.sourceProvider]||'ISBN-bron'));}
          else evidence.append(document.createTextNode('Bron niet beschikbaar'));
          row.append(evidence);
          for(const extra of claim.support||[]){
            const supporting=make('p','hint','Aanvullende '+(['search_fragment','candidate_page'].includes(extra.sourceKind)?'voorlopige ':'')+'bron: ');
            const extraLink=sourceLink(extra);if(extraLink)supporting.append(extraLink);
            else if(extra.sourceProvider)supporting.append(document.createTextNode(extra.sourceProvider));
            row.append(supporting);
          }
          if(checked)row.append(make('p','hint','Opgeslagen in de kennisdatabase'));
          else if(job.state==='review')checks.push({input,id:claim.id,fragment:claim.reviewMode==='ai_synthesis'||['search_fragment','candidate_page'].includes(claim.sourceKind)||(claim.support||[]).some(x=>['search_fragment','candidate_page'].includes(x.sourceKind))});
          item.append(row);
        }
        if(job.state==='review'&&checks.length){
          const approve=button('Geselecteerde voorstellen opslaan');
          approve.disabled=!checks.some(x=>x.input.checked);
          for(const c of checks)c.input.addEventListener('change',()=>{
            const selection=selectedClaims.get(job.id)||new Set();
            if(c.input.checked)selection.add(c.id);else selection.delete(c.id);
            if(selection.size)selectedClaims.set(job.id,selection);else selectedClaims.delete(job.id);
            approve.disabled=busy||!checks.some(x=>x.input.checked);
          });
          approve.addEventListener('click',async()=>{
            const claimIds=checks.filter(c=>c.input.checked).map(c=>c.id);
            if(busy||!claimIds.length)return;
            const hasFragments=checks.some(c=>c.input.checked&&c.fragment);
            if(hasFragments&&!window.confirm('Je selectie bevat AI-boekinformatie of voorlopige bronnen. Heb je de werkidentiteit en alle geselecteerde informatie onafhankelijk gecontroleerd?'))return;
            busy=true;approve.disabled=true;updateStart();
            try{
              await request(base+'/approve',{confirm:true,jobId:job.id,revision:job.reviewRevision,claimIds,...(hasFragments?{confirmFragments:true}:{})});
              const selection=selectedClaims.get(job.id);
              if(selection){for(const id of claimIds)selection.delete(id);if(!selection.size)selectedClaims.delete(job.id);}
              feedback.textContent='Geselecteerde kennis opgeslagen. Bestaande boekgegevens zijn behouden.';
            }catch(error){feedback.textContent=error.message||'Opslaan mislukt.';}
            finally{busy=false;await refresh();}
          });
          item.append(approve);
        }
        jobs.append(item);
      }
      if(filtered.length>jobLimit||undo.length>jobLimit){const more=button('Meer onderzoeksresultaten tonen');more.addEventListener('click',()=>{jobLimit+=20;renderJobs();});jobs.append(more);}
    }
    async function refresh(){
      if(busy||!panel.isConnected)return;
      if(poll){clearTimeout(poll);poll=null;}
      busy=true;refreshButton.disabled=true;updateStart();
      try{
        data=await request(base);
        notice.textContent=data.enabled?'AI-onderzoek kan worden gestart binnen de ingestelde gratis limieten.'
          :'De gratis AI- en zoekdiensten zijn nog niet geverifieerd en ingesteld. Er worden geen verzoeken uitgevoerd.';
        const names=[...(data.providers||[]),...(data.searchProviders||[])].map(p=>p.provider+(p.blocked?' (geblokkeerd)':''));
        providers.replaceChildren(make('p','hint',names.length?'Ingestelde diensten: '+names.join(', '):'Nog geen diensten ingesteld.'));
        providers.append(make('p','hint',data.buildCommit?'Live commit: '+data.buildCommit:'Live commit niet beschikbaar.'));
        if(Number.isInteger(data.researchProtocol))providers.append(make('p','hint','Inhoudelijk onderzoeksprotocol '+data.researchProtocol));
        if(data.reviewer)providers.append(make('p','hint','Onafhankelijke beoordelaar: '+data.reviewer.provider+' · '+data.reviewer.model+'. Kies twee AI-verzoeken voor beoordeling, of drie AI-verzoeken en minimaal drie zoekrichtingen en zoekverzoeken voor gericht vervolgonderzoek.'));
        if(data.auto)providers.append(make('p','hint','Automatische toepassing: '+Object.entries(data.auto).map(([k,v])=>({knowledge:'kennis',edition:'editie',cover:'omslag',coverUpgrade:'omslagverbetering'}[k]||k)+': '+(v?'aan':'uit')).join(' · ')));
        for(const p of [...(data.providers||[]),...(data.searchProviders||[])]){
          if(!p.limits)continue;
          providers.append(make('p','hint',p.provider+' · Verzoeken per minuut/dag/maand: '+[p.limits.requestsPerMinute,p.limits.requestsPerDay,p.limits.requestsPerMonth].join(' / ')+' · '+(p.unit==='credits'?'Credits':p.unit==='microdollars'?'Microdollars':p.unit==='neurons'?'Neurons':'Tokens')+' per minuut/dag/maand: '+[p.limits.tokensPerMinute,p.limits.tokensPerDay,p.limits.tokensPerMonth].join(' / ')));
        }
        form.hidden=!data.enabled;batchPanel.hidden=!data.enabled;batchCount.max=String(data.maxBatch||20);
        renderBenchmarkModels();renderBooks();renderJobs();renderBatch();
      }catch(error){data=null;form.hidden=true;batchPanel.hidden=true;invalidatePlan();batchProgress.replaceChildren();providers.replaceChildren();jobs.replaceChildren();notice.textContent=error.message||'AI-onderzoeksstatus kon niet worden geladen.';}
      finally{
        busy=false;refreshButton.disabled=false;updateStart();
        if(panel.open&&active()&&(data?.batch?.state!=='paused'||data?.jobs?.some(j=>j.state==='running')))poll=setTimeout(()=>{poll=null;void refresh();},3000);
      }
    }
    jobSearch.addEventListener('input',()=>{jobLimit=20;renderJobs();});
    batchCount.addEventListener('input',invalidatePlan);
    for(const input of Object.values(limits))input.addEventListener('input',invalidatePlan);
    batchPreviewButton.addEventListener('click',async()=>{
      if(busy||!data?.enabled||active())return;
      const chosen=selectedLimits(),maxBooks=Number(batchCount.value);
      if(!chosen||!Number.isInteger(maxBooks)||maxBooks<1||maxBooks>Number(batchCount.max)){feedback.textContent='Controleer de collectielimieten.';return;}
      invalidatePlan();busy=true;updateStart();
      try{batchPlan=await request(base+'/batch/preview',{maxBooks,limits:chosen});renderBatchPreview();}
      catch(error){feedback.textContent=error.message||'Collectieproef berekenen mislukt.';}
      finally{busy=false;updateStart();}
    });
    bookSearch.addEventListener('input',renderBooks);
    bookSelect.addEventListener('change',()=>{selectedBook=bookSelect.value;updateStart();});
    benchmarkSelect.addEventListener('change',()=>{selectedBenchmark=benchmarkSelect.value;updateStart();});
    benchmarkStart.addEventListener('click',async()=>{
      if(busy||!data?.enabled||active())return;
      const book=(data.books||[]).find(b=>b.id===bookSelect.value);
      const model=(data.benchmarkModels||[]).find(x=>JSON.stringify([x.provider,x.model])===benchmarkSelect.value);
      if(!book||!model||!window.confirm('Start één AI-verzoek met '+model.model+' op de opgeslagen bronnen van '+book.title+'? Er worden geen zoekverzoeken uitgevoerd of boekgegevens gewijzigd.'))return;
      busy=true;updateStart();
      try{await request(base+'/start',{confirm:true,bookId:book.id,revision:book.revision,benchmark:model});feedback.textContent='Modelbenchmark opgeslagen.';}
      catch(error){feedback.textContent=error.message||'Modelbenchmark starten mislukt.';}
      finally{busy=false;await refresh();}
    });
    refreshButton.addEventListener('click',refresh);
    panel.addEventListener('toggle',()=>{if(panel.open)void refresh();else if(poll){clearTimeout(poll);poll=null;}});
    async function startResearch(debug=false){
      if(busy||!data?.enabled||active())return;
      const book=(data.books||[]).find(b=>b.id===bookSelect.value);
      if(!book)return;
      const chosen=selectedLimits();if(!chosen)return;
      if(debug&&((chosen.maxAiRequests!==1&&!(chosen.maxAiRequests===2&&data.reviewer)&&!(chosen.maxAiRequests===3&&data.reviewer&&chosen.maxQueries>=3&&chosen.maxSearchRequests>=3))||chosen.maxCoverCandidates!==0||chosen.maxIsbnLookups!==0||Object.values(data.auto||{}).some(Boolean))){
        feedback.textContent='Voor debug: één AI-verzoek, twee met beoordelaar, of drie met beoordelaar en minimaal drie zoekrichtingen en zoekverzoeken. Geen aanvullende ISBN- of omslagopvragen en automatische toepassing uit.';return;
      }
      if(debug&&!window.confirm('Tijdelijk de exacte openbare broninvoer en AI-uitvoer voor deze proef vastleggen? Alleen zichtbaar voor jou, maximaal 30 minuten in servergeheugen. Bewaar of deel geen persoonlijke of geheime gegevens.'))return;
      if(!window.confirm('Start onderzoek naar '+book.title+' met maximaal '+chosen.maxSearchRequests+
        ' zoekverzoeken, '+chosen.maxAiRequests+' AI-verzoeken en '+chosen.maxCoverCandidates+' omslagbestanden en '+chosen.maxIsbnLookups+' aanvullende ISBN-bronopvragen? Alleen gratis ingestelde diensten zijn toegestaan.'))return;
      busy=true;updateStart();
      try{await request(base+'/start',{confirm:true,bookId:book.id,revision:book.revision,limits:chosen,...(debug?{debug:true}:{})});feedback.textContent='Onderzoeksopdracht opgeslagen.';}
      catch(error){feedback.textContent=error.message||'Onderzoek starten mislukt.';}
      finally{busy=false;await refresh();}
    }
    start.addEventListener('click',()=>startResearch(false));
    debugStart.addEventListener('click',()=>startResearch(true));
    return {panel,refresh};
  }

  function init() {
    const imports = document.querySelector('.admin-card--imports .admin-card__content');
    if (!imports || document.getElementById('reviewed-import-panel')) return;
    const root = make('section', 'admin-card__section admin-card__section--import bb-review', '');
    root.id = 'reviewed-import-panel';
    const header = make('div', 'bb-review__header');
    header.append(make('h4', '', 'Boeken en administratie synchroniseren'));
    header.append(make('p', 'hint', 'Eén Excelbestand, één controle en één definitieve bevestiging. Kies precies wat je wilt bijwerken.'));
    const libraryExport=button('Bestaande collectie exporteren (.xlsx)',
      'btn btn--secondary');
    libraryExport.addEventListener('click',async()=>{
      libraryExport.disabled=true;
      try{
        downloadExcel(await request('/api/admin/books/export'));
      }catch(error){
        window.alert('De collectie kon niet worden geëxporteerd: '+error.message);
      }finally{libraryExport.disabled=false;}
    });
    header.append(libraryExport);
    // The same regular collection export is accessible from book management,
    // even when there is no Excel import in progress.
    const adminBooksHeader=document.querySelector(
      '.admin-card--books .admin-card__heading');
    if(adminBooksHeader&&!document.getElementById('admin-books-export')){
      const manageExport=button('Collectie exporteren (.xlsx)',
        'btn btn--secondary');
      manageExport.id='admin-books-export';
      manageExport.addEventListener('click',async()=>{
        manageExport.disabled=true;
        try{
          downloadExcel(await request('/api/admin/books/export'));
        }catch(error){
          window.alert('Collectie exporteren mislukt: '+error.message);
        }finally{manageExport.disabled=false;}
      });
      adminBooksHeader.append(manageExport);
    }
    root.append(header);
    const steps=make('nav','bb-import__steps');
    steps.setAttribute('aria-label','Importstappen');
    const stepNodes=[];
    for(const [index,label] of ['1. Instellen','2. Analyseren',
      '3. Controleren','4. Afronden'].entries()){
      const step=button(label,'bb-import__step');
      step.dataset.step=String(index);
      step.addEventListener('click',()=>{
        if(stage?.status!=='open'||stage.mode!=='unified_sync'
          ||index===0||index===3&&guidedStep===1)return;
        setGuidedStep(index);
      });
      steps.append(step);
      stepNodes.push(step);
    }
    root.append(steps);
    const enrichmentStatus = make('p', 'hint', 'Gratis aanvulling van boekgegevens: status wordt gecontroleerd.');
    enrichmentStatus.setAttribute('role', 'status');
    const enrichmentExtra=make('details','bb-import__extras');
    enrichmentExtra.append(make('summary','',
      'Boekverrijking en aanvullend zoeken (optioneel)'),enrichmentStatus);
    root.append(enrichmentExtra);
    async function refreshEnrichmentStatus() {
      try {
        const data = await request('/api/admin/book-enrichment/status');
        if (!root.isConnected) return;
        enrichmentStatus.textContent = data.enabled
          ? 'Extra gratis boekgegevens worden na de import aangevuld. Gecontroleerd: '
            + data.checkedWorks + ' titels. Nog te controleren: ' + data.pendingWorks + '.'
          : 'Automatische gratis aanvulling na import staat nog uit. Configureer het EasyCB-contactadres op de server.';
      } catch {
        // Logged-out visitors must not see a misleading enabled status.
        enrichmentStatus.textContent = 'Extra boekgegevens kunnen na import worden aangevuld als dit op de server is ingesteld.';
      }
    }
    void refreshEnrichmentStatus();
    // Proefonderzoek is explicit and independent of Brave or Excel import.
    // Reopening the selected edition retrieves stored research without a
    // second external call unless a repeat was explicitly requested.
    const trialPanel=make('section','bb-review__brave bb-review__enrichment-section');
    const trialRoot='/api/admin/book-enrichment/trial';
    const trialNotice=make('p','hint','Kies maximaal vijf ISBN-edities. Gegevens worden pas na goedkeuring aan de collectie toegevoegd.');
    trialNotice.setAttribute('role','status');
    const trialLoad=button('Boeken selecteren','btn btn--secondary');
    const trialControls=make('div','bb-review__brave-items');
    trialControls.hidden=true;
    const trialSearch=make('input');
    trialSearch.type='search';trialSearch.placeholder='Zoek titel, auteur of ISBN';
    trialSearch.setAttribute('aria-label','Zoek een boek voor proefverrijking');
    const trialChoices=make('div','bb-review__brave-items');
    const selectedNotice=make('p','hint');
    const trialRepeat=make('input');trialRepeat.type='checkbox';trialRepeat.autocomplete='off';trialRepeat.checked=false;
    const trialRepeatLabel=make('label','hint');
    trialRepeatLabel.append(trialRepeat,document.createTextNode(' Eerder uitgevoerd onderzoek bij de geselecteerde boeken herhalen (gratis bronnen of Brave, afhankelijk van de gekozen knop)'));
    const trialStart=button('Proefverrijking starten','btn btn--secondary');
    const trialBravePlan=button('Brave-proef berekenen (maximaal 15 verzoeken)','btn btn--secondary');
    const braveTrialResults=make('div','bb-review__brave-items');
    const trialResults=make('div','bb-review__brave-items');
    const trialSelected=new Set();
    let trialBooks=[],trialSources=[],trialBusy=false;
    const trialSourceSummary=make('p','hint');
    const trialSourceName=id=>id==='catalogue'?'Huidige collectie':trialSources.find(s=>s.id===id)?.name||id;
    const trialStatusNames={
      no_result:'Geen bruikbaar resultaat',checked:'Onderzocht',provider_temporary:'Tijdelijke Brave-storing',trial_budget_required:'Resterende toestemming nodig',interrupted:'Onderbroken',
      not_checked:'Niet onderzocht',found:'Gevonden',not_found:'Niet gevonden',source_partial:'Onderzocht met onbereikbare bronnen',source_unavailable:'Bronwebsite niet bereikbaar',title_author:'Titel en auteur',
      not_configured:'Niet ingesteld',cached:'Eerder opgeslagen',cooldown:'Tijdelijk begrensd',busy:'Brononderzoek bezig',error:'Opvraag mislukt',
      identity_mismatch:'ISBN, titel of auteur komt niet overeen',
      rate_limited:'Bron tijdelijk begrensd',network_error:'Verbinding mislukt',
      timeout:'Verbinding duurde te lang',provider_error:'Bron geeft een fout',
      unauthorized:'Toegang geweigerd',invalid_response:'Onbekend antwoordformaat',
      unsupported_protocol:'Niet ondersteund protocol',rpc_error:'MCP-fout',tool_error:'Bronopvraag mislukt',
    };
    const trialFields={description:'Beschrijving',publisher:'Uitgever',imprint:'Uitgeeflabel',publishedYear:'Jaar',
      pageCount:'Pagina’s',language:'Taal',nurCode:'NUR-code',nurCategory:'NUR-categorie',
      seriesTitle:'Serie',seriesNumber:'Deelnummer',coverUrl:'Omslag',enrichmentTags:'Inhoudelijke trefwoorden',
      enrichmentDescriptions:'Aanvullende beschrijvingen voor Help me kiezen'};
    const trialStatus=value=>trialStatusNames[value]||String(value||'Onbekend');
    const copyLabel=(copy,index)=>'Exemplaar '+(index+1)+(copy.barcode?' · Barcode '+copy.barcode:'')+(copy.bookId?' · ID '+copy.bookId.slice(0,8):'');
    const showValue=value=>Array.isArray(value)?value.map(entry=>entry&&typeof entry==='object'&&typeof entry.text==='string'
      ?trialSourceName(entry.source)+': '+entry.text:String(entry)).join('\n\n')||'Ontbreekt':String(value??'')||'Ontbreekt';
    function renderTrialChoices(){
      trialChoices.replaceChildren();
      const q=trialSearch.value.trim().toLocaleLowerCase('nl');
      const matches=trialBooks.filter(book=>[book.title,book.author,book.isbn].join(' ').toLocaleLowerCase('nl').includes(q));
      for(const book of matches.slice(0,20)){
        const label=make('label','hint');
        const check=make('input');check.type='checkbox';check.checked=trialSelected.has(book.id);
        check.disabled=trialBusy||(!check.checked&&trialSelected.size>=5);
        check.addEventListener('change',()=>{
          if(check.checked&&trialSelected.size<5)trialSelected.add(book.id);
          else trialSelected.delete(book.id);
          renderTrialChoices();
        });
        label.append(check,document.createTextNode(' '+book.title+' · '+book.author+' · '+book.isbn+
          ' · '+(book.statuses||[]).filter(s=>['found','not_found','identity_mismatch'].includes(s.status)).length+'/'+(book.statuses||[]).length+' bronnen onderzocht'+(book.copies>1?' · '+book.copies+' exemplaren':'')));
        trialChoices.append(label);
      }
      if(!matches.length)trialChoices.append(make('p','hint','Geen boeken gevonden.'));
      else if(matches.length>20)trialChoices.append(make('p','hint','Verfijn de zoekopdracht om meer boeken te vinden.'));
      selectedNotice.textContent=trialSelected.size+' van maximaal 5 edities geselecteerd.';
      trialStart.disabled=trialBusy||trialSelected.size===0;
      trialBravePlan.disabled=trialBusy||trialSelected.size===0;
      trialSearch.disabled=trialBusy;trialRepeat.disabled=trialBusy;
    }
    function renderTrialResult(book,response){
      const section=make('section','bb-review__brave');
      section.append(make('h4','',book.title+' · '+book.isbn));
      section.append(make('p','hint','Gecombineerd resultaat van de beschikbare gratis bronnen.'));
      for(const [index,copy] of (response.copies||[]).entries()){
        const item=make('div','bb-review__brave-items');
        item.append(make('p','hint',copyLabel(copy,index)));
        const sourceDetails=make('details');
        sourceDetails.append(make('summary','','Resultaten per bron'));
        for(const source of copy.statuses||[]){
          const fields=(source.availableFields||[]).map(field=>trialFields[field==='tags'?'enrichmentTags':field]||field);
          const configured=trialSources.find(s=>s.id===source.source)?.enabled;
          const status=source.status==='not_checked'&&configured===false?'not_configured':source.status;
          sourceDetails.append(make('p','hint',trialSourceName(source.source)+': '+trialStatus(status)
            +(fields.length?' · '+fields.join(', '):'')+(source.lastError?' · Laatste poging: '+trialStatus(source.lastError):'')
            +(source.checkedAt?' · '+new Date(source.checkedAt).toLocaleString('nl-NL'):'')));
        }
        item.append(sourceDetails);
        if(copy.conflicts?.length){
          const conflictList=make('details');
          conflictList.open=true;
          conflictList.append(make('summary','','Tegenstrijdige gegevens ('+copy.conflicts.length+')'));
          for(const conflict of copy.conflicts){
            conflictList.append(make('p','',trialFields[conflict.field]||conflict.field));
            for(const value of conflict.values)conflictList.append(make('p','hint',trialSourceName(value.source)+': '+showValue(value.value)));
          }
          conflictList.append(make('p','hint','Deze tegenstrijdige gegevens worden niet automatisch overschreven.'));
          item.append(conflictList);
        }
        for(const change of copy.changes||[]){
          const detail=make('details');
          detail.append(make('summary','',trialFields[change.field]||change.field),
            make('p','hint','Huidig: '+showValue(change.before)),
            make('p','','Voorstel: '+showValue(change.after)),
            make('p','hint','Bron: '+(change.sources||[change.source]).map(trialSourceName).join(', ')));
          item.append(detail);
        }
        if(copy.changes?.length){
          const apply=button('Wijzigingen opslaan voor dit exemplaar','btn btn--secondary');
          apply.addEventListener('click',async()=>{
            if(!window.confirm('De getoonde aanvullingen aan dit exemplaar toevoegen?'))return;
            apply.disabled=true;
            try{
              const result=await request(trialRoot+'/apply',{bookId:copy.bookId,revision:copy.revision,confirm:true});
              item.append(make('p','hint',result.updated+' aanvullingen opgeslagen.'));
              apply.remove();
            }catch(error){item.append(make('p','hint',error.message));apply.disabled=false;}
          });
          item.append(apply);
        }else item.append(make('p','hint','Geen veilige aanvullingen beschikbaar.'));
        section.append(item);
      }
      trialResults.append(section);
    }
    trialSearch.addEventListener('input',renderTrialChoices);
    trialLoad.addEventListener('click',async()=>{
      trialLoad.disabled=true;
      try{
        const response=await request(trialRoot);
        trialBooks=Array.isArray(response.books)?response.books:[];
        trialSources=Array.isArray(response.sources)?response.sources:[];
        trialSourceSummary.textContent='Beschikbaar: '+trialSources.filter(s=>s.enabled).map(s=>s.name).join(', ')
          +(trialSources.some(s=>!s.enabled)?'. Niet ingesteld: '+trialSources.filter(s=>!s.enabled).map(s=>s.name).join(', '):'');
        trialControls.hidden=false;renderTrialChoices();trialLoad.remove();
      }catch(error){trialNotice.textContent=error.message;trialLoad.disabled=false;}
    });
    trialStart.addEventListener('click',async()=>{
      if(trialBusy||!trialSelected.size)return;
      const repeat=trialRepeat.checked;
      if(!window.confirm('Proefonderzoek uitvoeren voor de '+trialSelected.size+' geselecteerde edities? Er worden geen Brave-verzoeken uitgevoerd.'))return;
      trialBusy=true;renderTrialChoices();trialResults.replaceChildren();
      let processed=0,interrupted=false;
      const pausedSources=new Set();
      const enabled=trialSources.filter(source=>source.enabled);
      try{
        for(const id of [...trialSelected]){
          const book=trialBooks.find(b=>b.id===id);
          if(!book)continue;
          for(const source of enabled){
            if(!root.isConnected)return;
            if(pausedSources.has(source.id))continue;
            trialNotice.textContent='Onderzoek '+(processed+1)+' van '+trialSelected.size+': '+book.title+' · '+source.name;
            try{
              const result=await request(trialRoot+'/probe',{bookId:id,source:source.id,repeat,confirm:true});
              if(['cooldown','rate_limited','busy'].includes(result.probeStatus)){
                pausedSources.add(source.id);interrupted=true;
                trialResults.append(make('p','hint',source.name+': '+trialStatus(result.probeStatus)+'. Overige bronnen gaan verder.'));
              }else if(!['cached','found','not_found','identity_mismatch'].includes(result.probeStatus)){
                interrupted=true;
              }
            }catch(error){
              interrupted=true;
              trialResults.append(make('p','hint',book.title+' · '+source.name+': '+error.message));
            }
          }
          try{
            const response=await request(trialRoot+'/preview',{bookId:id});
            renderTrialResult(book,response);
            book.statuses=(response.copies?.[0]?.statuses||[]).filter(s=>enabled.some(source=>source.id===s.source));
          }catch(error){interrupted=true;trialResults.append(make('p','hint',book.title+': '+error.message));}
          processed++;
        }
        trialNotice.textContent=interrupted?'Proefronde gedeeltelijk afgerond. Start later opnieuw om de nog niet afgeronde bronopvragen te hervatten. Eerdere resultaten blijven behouden.':'Proefronde afgerond. Controleer de resultaten per exemplaar.';
      }finally{trialBusy=false;trialRepeat.checked=false;renderTrialChoices();}
    });
    trialBravePlan.addEventListener('click',async()=>{
      if(trialBusy||!trialSelected.size)return;
      const repeat=trialRepeat.checked===true;
      if(!window.confirm('Brave-proef voorbereiden voor maximaal vijf edities? '+(repeat?'Eerder uitgevoerde Brave-zoekstappen van deze geselecteerde boeken mogen opnieuw worden ingepland. ':'Eerdere afgeronde zoekstappen worden niet herhaald. ')+'Eerst moeten alle gratis aanvullingen beoordeeld zijn. Er worden nog geen Brave-verzoeken gedaan.'))return;
      trialBusy=true;renderTrialChoices();
      try{
        const result=await request('/api/admin/book-enrichment/brave/trial',{confirm:true,bookIds:[...trialSelected],repeat});
        trialRepeat.checked=false;
        trialNotice.textContent=result.plan?.needsBrave===0
          ?(repeat?'Geen nieuwe zoekstappen nodig voor deze selectie. Er zijn geen Brave-verzoeken gedaan.':'Geen nieuwe zoekstappen nodig. Als je eerder onderzoek opnieuw wilt uitvoeren, vink Onderzoek herhalen aan en bereken een nieuwe proef. Er zijn geen Brave-verzoeken gedaan.')
          :'Brave-proef voorbereid. '+(repeat?'Eerdere zoekstappen worden opnieuw ingepland waar nog informatie nodig is. ':'')+'Geef hieronder afzonderlijk toestemming voor de berekende zoekopdrachten.';
        void refreshBrave();
      }catch(error){trialNotice.textContent=error.message;}
      finally{trialBusy=false;renderTrialChoices();}
    });
    trialControls.append(trialSourceSummary,trialSearch,selectedNotice,trialChoices,trialRepeatLabel,trialStart,trialResults,trialBravePlan);
    async function showBraveTrial(jobId){
      braveTrialResults.replaceChildren(make('p','hint','Brave-proefresultaten laden...'));
      const base='/api/admin/book-enrichment/brave/'+encodeURIComponent(jobId);
      try{
        const data=await request(base+'/trial-preview');
        braveTrialResults.replaceChildren(make('h4','','Brave-proefresultaten'));
        if(data.dismissedAt)braveTrialResults.append(make('p','hint','Deze proef is beëindigd zonder alle voorstellen toe te passen. Het onderzoek blijft bewaard.'));
        else if(data.state!=='running'){
          const dismiss=button('Resterende voorstellen niet toepassen','btn btn--ghost');
          dismiss.addEventListener('click',async()=>{
            if(!window.confirm('De proef beëindigen en de resterende voorstellen niet toepassen? De eerdere zoekopdrachten blijven geregistreerd.'))return;
            dismiss.disabled=true;
            try{await request(base+'/trial-dismiss',{confirm:true});void showBraveTrial(jobId);void refreshBrave();}
            catch(error){braveTrialResults.append(make('p','hint',error.message));dismiss.disabled=false;}
          });
          braveTrialResults.append(dismiss);
        }
        for(const copy of data.copies||[]){
          const item=make('section','bb-review__brave-items');
          item.append(make('strong','',copy.title+' · '+copy.author+(copy.barcode?' · Barcode '+copy.barcode:'')+(copy.bookId?' · ID '+copy.bookId.slice(0,8):'')));
          const fieldChoices=[];
          for(const field of copy.blockedFields||[])item.append(make('p','hint','Niet voorgesteld wegens tegenstrijdige broninformatie: '+(trialFields[field]||field)+'. Controleer dit veld afzonderlijk.'));
          for(const change of copy.changes||[]){
            const detail=make('details');
            const choice=make('input');choice.type='checkbox';choice.checked=false;
            const label=make('label','hint');label.append(choice,document.createTextNode(' Dit veld opslaan'));
            fieldChoices.push({field:change.field,choice});
            detail.append(make('summary','',trialFields[change.field]||change.field),label,
              make('p','hint','Huidig: '+showValue(change.before)),
              make('p','','Voorstel: '+showValue(change.after)));
            for(const source of change.sources||[])detail.append(make('p','hint',trialStatus(source.confidence)+' · '+source.url));
            item.append(detail);
          }
          for(const group of copy.searchEvidence||[]){
            const detail=make('details');
            detail.append(make('summary','','Tijdelijke Brave-zoekfragmenten · stap '+(group.step+1)+' ('+group.candidates.length+' bronnen)'),
              make('p','hint','Niet geverifieerd. Open de oorspronkelijke bron om de informatie te controleren. Deze fragmenten worden niet opgeslagen als boekgegevens en verdwijnen na maximaal tien minuten.'));
            for(const source of group.candidates){
              const article=make('section','bb-review__brave-items');
              const link=make('a','',source.title||source.url);
              link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';
              article.append(link);
              for(const hint of source.bookHints||[]){
                const fields=[hint.isbn?'ISBN '+hint.isbn:'',hint.publisher||'',hint.pageCount?hint.pageCount+' pagina’s':'',hint.publishedYear||'',hint.language||''].filter(Boolean);
                article.append(make('p','hint','Boekgegevens uit zoekresultaat (nog controleren): '+fields.join(' · ')));
              }
              for(const hint of source.editionHints||[])article.append(make('p','hint','Te controleren: '+(trialFields[hint.field]||hint.field)+' · '+hint.value));
              for(const lead of source.descriptionLeads||[])article.append(make('p','hint','Mogelijke beschrijving (nog controleren): '+lead));
              for(const snippet of source.snippets||[])article.append(make('p','',snippet));
              detail.append(article);
            }
            const remainingMs=group.expiresAt-Date.now();
            if(remainingMs>0){item.append(detail);setTimeout(()=>detail.remove(),Math.min(remainingMs,600000));}
          }
          if(!data.dismissedAt&&['paused','complete','awaiting_approval'].includes(data.state)){
            const verify=button('Oorspronkelijke bron controleren (geen Brave-verzoek)','btn btn--secondary');
            verify.addEventListener('click',async()=>{
              const url=window.prompt('Plak de link naar de oorspronkelijke boekpagina (bijvoorbeeld de uitgever).','');
              if(!url||!window.confirm('Deze bron controleren voor dit boek, zonder Brave-verzoek?'))return;
              verify.disabled=true;
              try{await request(base+'/trial-source',{confirm:true,bookId:copy.bookId,revision:copy.revision,url:url.trim()});void showBraveTrial(jobId);void refreshBrave();}
              catch(error){item.append(make('p','hint',error.message));verify.disabled=false;}
            });
            item.append(verify);
          }
          if(copy.changes?.length&&data.state!=='running'&&!data.dismissedAt){
            const save=button('Geselecteerde Brave-aanvullingen opslaan','btn btn--secondary');
            save.disabled=true;
            for(const {choice} of fieldChoices)choice.addEventListener('change',()=>{save.disabled=!fieldChoices.some(f=>f.choice.checked);});
            save.addEventListener('click',async()=>{
              const fields=fieldChoices.filter(f=>f.choice.checked).map(f=>f.field);
              if(!fields.length||!window.confirm('Alleen de '+fields.length+' geselecteerde aanvullingen opslaan?'))return;
              save.disabled=true;
              try{
                await request(base+'/trial-apply',{confirm:true,bookId:copy.bookId,revision:copy.revision,fields});
                void showBraveTrial(jobId);void refreshBrave();
              }catch(error){item.append(make('p','hint',error.message));save.disabled=false;}
            });
            item.append(save);
          }else if(!copy.changes?.length)item.append(make('p','hint',copy.searchEvidence?.length?'Geen geverifieerde aanvullingen. Bekijk de tijdelijke zoekfragmenten hierboven.':'Geen nieuwe veilige aanvullingen. Eventuele tijdelijke zoekfragmenten zijn niet meer beschikbaar.'));
          braveTrialResults.append(item);
        }
      }catch(error){braveTrialResults.textContent=error.message||'De Brave-proef kon niet worden geladen.';}
    }
    const trialJobs=make('div','bb-review__brave-items');
    trialPanel.append(make('h4','','Proefverrijking: gratis bronnen en Brave'),trialNotice,trialLoad,trialControls,trialJobs,braveTrialResults);
    enrichmentExtra.append(trialPanel);
    mountAIResearchTrial(enrichmentExtra);

    const collectionRoot='/api/admin/book-enrichment/collection';
    const collectionPanel=make('section','bb-review__brave bb-review__enrichment-section');
    const collectionNotice=make('p','hint','De collectiecontrole wordt geladen.');
    collectionNotice.setAttribute('role','status');
    const collectionFeedback=make('p','hint');
    const collectionActions=make('div','bb-review__brave-items');
    const collectionRepeat=make('input');collectionRepeat.type='checkbox';
    const collectionRepeatLabel=make('label','hint');
    collectionRepeatLabel.append(collectionRepeat,document.createTextNode(' Ook eerder afgerond gratis onderzoek herhalen'));
    collectionPanel.append(make('h4','','Gratis bronnen voor de hele collectie'),collectionNotice,collectionFeedback,collectionActions);
    enrichmentExtra.append(collectionPanel);
    let collectionBusy=false,collectionRefreshing=false,collectionState=null;
    async function collectionAction(action,payload){
      if(collectionBusy)return;
      collectionBusy=true;
      for(const btn of collectionActions.querySelectorAll('button'))btn.disabled=true;
      try{
        const response=await request(collectionRoot+'/'+action,{confirm:true,...payload});
        collectionFeedback.textContent=action==='apply'
          ?response.updated+' veilige aanvullingen opgeslagen voor '+response.books+' exemplaren. Conflicten blijven behouden.'
          :'Actie opgeslagen.';
        if(action==='start')collectionRepeat.checked=false;
      }catch(error){collectionFeedback.textContent=error.message||'De actie is mislukt.';}
      finally{collectionBusy=false;await refreshCollection();void refreshBrave();}
    }
    async function refreshCollection(){
      if(collectionBusy||collectionRefreshing||!root.isConnected)return;
      collectionRefreshing=true;
      try{
        const info=await request(collectionRoot);
        const run=info.run;
        collectionState=run?.state||null;
        const names=(info.sources||[]).filter(x=>x.enabled).map(x=>x.name).join(', ');
        collectionActions.replaceChildren();
        function action(label,name,payload,question){
          const btn=button(label,'btn btn--secondary');
          btn.addEventListener('click',()=>{if(!question||window.confirm(question))void collectionAction(name,payload());});
          collectionActions.append(btn);
          return btn;
        }
        if(!run||['applied','cancelled'].includes(run.state)){
          collectionNotice.textContent=run?.state==='applied'
            ?'Laatste controle toegepast: '+run.applied.updated+' aanvullingen voor '+run.applied.books+' exemplaren.'
            :'Gratis bronnen: '+names+'. Nog geen volledige collectiecontrole uitgevoerd.';
          collectionActions.append(collectionRepeatLabel);
          action('Gratis collectieonderzoek starten','start',()=>({repeat:collectionRepeat.checked}),
            'Alle geldige ISBN-edities onderzoeken met gratis bronnen? Er wordt niets gewijzigd en Brave wordt niet gebruikt.');
          return;
        }
        collectionNotice.textContent=run.completed+' van '+run.total+' broncontroles afgerond, '+run.failed+' mislukt, '+run.skipped+' vervallen. '
          +({running:'Onderzoek loopt.',paused:'Gepauzeerd.',partial:'Nog niet alle bronnen zijn succesvol afgerond.',ready:'Onderzoek gereed.'}[run.state]||run.state);
        action('Onderzoeksronde beëindigen','cancel',()=>({}),'Deze ronde beëindigen? Opgeslagen onderzoeksresultaten blijven behouden.');
        if(run.state==='running'){
          const pause=action('Pauzeren','pause',()=>({}),null);
          pause.disabled=run.pauseRequested===true;
        }else if(['paused','partial'].includes(run.state)){
          action('Onderzoek hervatten','resume',()=>({}),null);
        }else if(run.state==='ready'){
          collectionNotice.textContent+=' '+run.proposed+' veilige aanvullingen, '+run.conflicts+' tegenstrijdigheden.';
          action('Veilige aanvullingen toepassen','apply',()=>({runId:run.id,revision:run.reviewRevision}),
            'De '+run.proposed+' voorgestelde aanvullingen toepassen? Handmatige waarden en tegenstrijdigheden worden niet overschreven.');
        }
      }catch(error){collectionNotice.textContent=error.message||'De collectiecontrole kon niet worden geladen.';}
      finally{collectionRefreshing=false;}
    }
    void refreshCollection();

    const reportRoot='/api/admin/book-enrichment/report';
    const reportPanel=make('details','bb-review__brave bb-review__enrichment-section');
    reportPanel.append(make('summary','','Onderzoeksstatus en brongegevens per boek'));
    const reportNotice=make('p','hint','Open dit overzicht om de actuele dekking te bekijken.');
    reportNotice.setAttribute('role','status');
    const reportSearch=make('input');reportSearch.type='search';
    reportSearch.placeholder='Titel, auteur of ISBN';reportSearch.setAttribute('aria-label','Zoek in verrijkingsrapport');
    const reportFilter=make('select');reportFilter.setAttribute('aria-label','Filter onderzoeksstatus');
    const reportOptions={all:'Alle edities',unresearched:'Niet onderzocht',partial:'Gedeeltelijk onderzocht',
      complete:'Gegevens compleet volgens basiscontrole',conflicts:'Tegenstrijdige gegevens',pending:'Veilige aanvullingen uit gratis bronnen',no_isbn:'Zonder geldig ISBN'};
    for(const [key,label] of Object.entries(reportOptions)){const option=make('option','',label);option.value=key;reportFilter.append(option);}
    const reportSearchButton=button('Zoeken / vernieuwen','btn btn--secondary');
    const reportResults=make('div','bb-review__brave-items');
    const reportNav=make('div','bb-review__brave-items');
    let reportBusy=false,reportPage=1;
    const providerNames={boekenbase:'BoekenBase',bureau_isbn:'Bureau ISBN',easycb:'EasyCB',
      google_books:'Google Books',open_library:'Open Library',isbnbarcode:'ISBNBarcode',catalogue:'Huidige collectie'};
    const sourceName=id=>providerNames[id]||id;
    const fieldName=field=>trialFields[field==='tags'?'enrichmentTags':field]||field;
    async function loadReportDetail(row,container){
      try{
        const response=await request(reportRoot+'/detail?bookId='+encodeURIComponent(row.id));
        container.replaceChildren();
        for(const [index,copy] of (response.copies||[]).entries()){
          const detail=make('div','bb-review__brave-items');
          detail.append(make('strong','',copyLabel(copy,index)));
          for(const source of copy.statuses||[]){
            const history=make('details');
            history.append(make('summary','',sourceName(source.source)+': '+trialStatus(source.status)));
            if(source.previousStatus&&source.previousStatus!=='not_checked')history.append(make('p','hint','Eerdere status: '+trialStatus(source.previousStatus)));
            if(source.checkedAt)history.append(make('p','hint','Onderzocht: '+new Date(source.checkedAt).toLocaleString('nl-NL')));
            if(source.sourceUrl)history.append(make('p','hint','Bron: '+source.sourceUrl));
            if(source.lastError)history.append(make('p','hint','Laatste poging: '+trialStatus(source.lastError)));
            if(source.availableFields?.length)history.append(make('p','hint','Beschikbaar: '+source.availableFields.map(fieldName).join(', ')));
            for(const event of (source.history||[]).slice().reverse()){
              history.append(make('p','hint',new Date(event.checkedAt).toLocaleString('nl-NL')+' · '+trialStatus(event.status)
                +(event.fields?.length?' · '+event.fields.map(fieldName).join(', '):'')));
            }
            detail.append(history);
          }
          for(const conflict of copy.conflicts||[]){
            detail.append(make('strong','','Tegenstrijdig: '+fieldName(conflict.field)));
            for(const entry of conflict.values)detail.append(make('p','hint',sourceName(entry.source)+': '+showValue(entry.value)));
          }
          detail.append(make('strong','','Voorstellen uit gratis bronnen ('+(copy.changes||[]).length+')'));
          for(const change of copy.changes||[]){
            const proposal=make('details');
            proposal.append(make('summary','','Voorstel: '+fieldName(change.field)),
              make('p','hint','Huidig: '+showValue(change.before)),
              make('p','','Nieuw: '+showValue(change.after)),
              make('p','hint','Bron: '+(change.sources||[change.source]).map(sourceName).join(', ')));
            detail.append(proposal);
          }
          detail.append(make('strong','','Brave-proefvoorstellen, nog niet opgeslagen ('+(copy.braveProposals||[]).length+')'));
          for(const change of copy.braveProposals||[]){
            const proposal=make('details');
            proposal.append(make('summary','','Brave: '+fieldName(change.field)),
              make('p','hint','Huidig: '+showValue(change.before)),make('p','','Nieuw: '+showValue(change.after)));
            for(const source of change.sources||[])proposal.append(make('p','hint','Bron: '+source.url));
            detail.append(proposal);
          }
          for(const step of copy.brave||[]){
            const evidence=make('details');
            evidence.append(make('summary','','Brave, stap '+(step.step+1)+': '+trialStatus(step.status)));
            if(step.checkedAt)evidence.append(make('p','hint',new Date(step.checkedAt).toLocaleString('nl-NL')));
            if(step.error)evidence.append(make('p','hint',trialStatus(step.error)));
            if(step.diagnostic)evidence.append(make('p','hint',diagnosticText(step.diagnostic)));
            for(const failure of step.sourceFailures||[])evidence.append(make('p','hint','Bron overgeslagen: '+sourceFailureText(failure)));
            for(const item of step.evidence||[])evidence.append(make('p','hint',fieldName(item.field)+' · '+item.url));
            detail.append(evidence);
          }
          container.append(detail);
        }
      }catch(error){container.textContent=error.message||'Boekdetails konden niet worden geladen.';}
    }
    async function refreshReport(){
      if(reportBusy||!root.isConnected)return;
      reportBusy=true;reportSearchButton.disabled=true;
      try{
        const params=new URLSearchParams({q:reportSearch.value,filter:reportFilter.value,page:String(reportPage)});
        const data=await request(reportRoot+'?'+params.toString());
        reportPage=data.page;
        const c=data.counts||{};
        reportNotice.textContent=c.all+' edities · '+c.unresearched+' niet onderzocht · '+c.partial+' gedeeltelijk · '
          +c.complete+' basisgegevens compleet · '+c.conflicts+' met tegenstrijdigheden · '+c.pending+' met aanvullingen uit gratis bronnen.';
        reportResults.replaceChildren();
        for(const row of data.rows||[]){
          const item=make('details');
          item.append(make('summary','',row.title+' · '+(row.isbn||'Geen ISBN')+' · '+reportOptions[row.status]));
          item.append(make('p','hint',row.author+' · '+row.copies+' exemplaren · '+row.checked+'/'+row.sourceCount+' bronnen afgerond · '
            +row.localCovers+' lokaal opgeslagen omslagen.'));
          item.append(make('p','hint','Ontbreekt: '+(row.missing.map(fieldName).join(', ')||'Geen basisvelden')
            +' · '+row.pending+' gratis bronvoorstellen · '+row.conflicts+' tegenstrijdigheden.'));
          item.append(make('p','hint','Help me kiezen: '+row.content.strong+' sterke kenmerken, '+row.content.textual+' tekstuele aanwijzingen.'));
          const detail=make('div','bb-review__brave-items');
          item.append(detail);
          let loaded=false;
          item.addEventListener('toggle',()=>{if(item.open&&!loaded){loaded=true;void loadReportDetail(row,detail);}});
          reportResults.append(item);
        }
        if(!data.rows?.length)reportResults.append(make('p','hint','Geen edities gevonden.'));
        reportNav.replaceChildren();
        const prev=button('Vorige','btn btn--ghost'),next=button('Volgende','btn btn--ghost');
        prev.disabled=data.page<=1;next.disabled=data.page>=data.pages;
        prev.addEventListener('click',()=>{reportPage--;void refreshReport();});
        next.addEventListener('click',()=>{reportPage++;void refreshReport();});
        reportNav.append(prev,make('span','hint','Pagina '+data.page+' van '+data.pages),next);
      }catch(error){reportNotice.textContent=error.message||'Onderzoeksrapport kon niet worden geladen.';}
      finally{reportBusy=false;reportSearchButton.disabled=false;}
    }
    reportSearchButton.addEventListener('click',()=>{reportPage=1;void refreshReport();});
    reportSearch.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();reportPage=1;void refreshReport();}});
    reportFilter.addEventListener('change',()=>{reportPage=1;void refreshReport();});
    reportPanel.addEventListener('toggle',()=>{if(reportPanel.open)void refreshReport();});
    reportPanel.append(reportNotice,reportSearch,reportFilter,reportSearchButton,reportResults,reportNav);
    enrichmentExtra.append(reportPanel);





    // This panel is independent of the staged Excel upload. Approval can be
    // given after leaving the browser, after logging in again, or on another
    // day. The server owns all saved progress and budget checks.
    const bravePanel = make('section', 'bb-review__brave');
    // Brave approval and collection-scan feedback belongs with the controls.
    // Do not reuse the hidden Excel-import notice on the other subpage.
    const enrichmentActionNotice = make('p', 'hint bb-review__enrichment-action');
    enrichmentActionNotice.setAttribute('role', 'status');
    enrichmentActionNotice.setAttribute('aria-live', 'polite');
    enrichmentExtra.append(enrichmentActionNotice);
    const braveHeading = make('h4', '', 'Aanvullend zoeken op internet');
    const braveNotice = make('p', 'hint', 'De zoekvoortgang wordt geladen.');
    braveNotice.setAttribute('role', 'status');
    const braveItems = make('div', 'bb-review__brave-items');
    bravePanel.append(braveHeading, braveNotice, braveItems);
    enrichmentExtra.append(bravePanel);
    let braveRefreshing = false;
    let repeatBraveChecks = false;
    const duration=value=>Number.isFinite(value)?(value/1000).toFixed(2)+' s':'duur niet bewaard';
    const sourceFailureText=f=>[f.url||'URL niet bewaard',f.stage==='robots'?'robots.txt':'Bronpagina',f.phase||'',f.reason||'onbekende fout',f.errorCode||'',f.httpStatus?'HTTP '+f.httpStatus:'',duration(f.elapsedMs)].filter(Boolean).join(' · ');
    const diagnosticText=d=>[d.query?'Zoekopdracht: '+d.query+' ·':'',d.structuredResults!=null?d.structuredResults+' gestructureerde resultaten ·':'','Brave '+(d.apiOk?'antwoord ontvangen':'geen geldig antwoord'),d.candidates??'onbekend','zoekresultaten',d.verifiedPages??'onbekend','geverifieerde pagina’s','API: '+duration(d.apiElapsedMs),'totaal: '+duration(d.elapsedMs),d.httpStatus?'HTTP '+d.httpStatus:'',d.errorCode||''].filter(v=>v!==''&&v!==null).join(' ');
    function bravePauseReason(code) {
      const reasons = {
        budget_exhausted: 'Het ingestelde zoekbudget is bereikt.',
        payment_required: 'Brave heeft het verzoek geweigerd vanwege het betaaltegoed.',
        rate_limited: 'Brave heeft de zoekopdracht tijdelijk begrensd (429).',
        unauthorized: 'Brave accepteert de ingestelde API-sleutel niet (401/403).',
        provider_error: 'Brave heeft een foutmelding teruggestuurd.',
        provider_temporary: 'Brave is tijdelijk niet beschikbaar.',
        trial_budget_required: 'Leg eerst de resterende toestemming voor deze oude proef vast.',
        request_error: 'De verbinding met Brave is mislukt.',
        source_unavailable: 'Een bronwebsite kon niet worden gecontroleerd. Eventuele eerder gevonden gegevens zijn behouden.',
        timeout: 'Het Brave-verzoek duurde te lang.',
        interrupted: 'De eerdere zoekopdracht werd onderbroken. Eerder opgeslagen resultaten blijven behouden; opnieuw goedkeuren is nodig.',
        month_changed: 'De maand is gewisseld; nieuwe toestemming is nodig.',
        too_large: 'Het antwoord van Brave was te groot.',
      };
      return reasons[code] || 'Het onderzoek is onderbroken (' + (code || 'onbekend') + ').';
    }
    async function refreshBrave() {
      if (braveRefreshing || !root.isConnected) return;
      braveRefreshing = true;
      try {
        const info = await request('/api/admin/book-enrichment/brave');
        const usage = info.usage || {};
        const remaining = Number(usage.available || 0);
        const ownLimitReached = Number(usage.reserved || 0) >= Number(usage.cap || 900);
        const providerLimitReached = usage.providerRemaining === 0;
        braveNotice.textContent = info.configured
          ? 'Boekenbaai: ' + remaining + ' verzoeken beschikbaar, '
            + (usage.reserved || 0) + ' geregistreerd (maandgrens: '
            + (usage.cap || 900) + '). '
            + (ownLimitReached ? 'De maandgrens van Boekenbaai is bereikt. ' : '')
            + (providerLimitReached ? (usage.canReconcileLegacyZero ? 'Een oude opgeslagen nulstand blokkeert het zoeken. Controleer je Brave-dashboard en herstel de registratie alleen als daar nog tegoed beschikbaar is. ' : 'De geregistreerde maandlimiet bij Brave is bereikt. ') : '')
            + (usage.legacyReconciledAt && !providerLimitReached ? 'De oude nulstand is hersteld op '+new Date(usage.legacyReconciledAt).toLocaleString('nl-NL')+'; de eigen maandgrens blijft gelden. ' : '')
            + (usage.legacyProviderRemaining === 0
              ? 'Een eerdere versie heeft nul zoekbudget opgeslagen zonder betrouwbare maandbron; '
                + 'die waarde wordt niet meer als maandlimiet gebruikt. Een gepauzeerde taak '
                + 'hervat alleen na nieuwe toestemming. ' : '')
            + 'Dit is niet hetzelfde als het geldtegoed in je Brave-account.'
          : 'Brave staat nog uit. Stel BOEKENBAAI_BRAVE_API_KEY in op de server. '
            + 'Openstaande importopdrachten blijven bewaard.';
        braveItems.replaceChildren();
        trialJobs.replaceChildren();
        if(info.configured&&usage.canReconcileLegacyZero){
          const repair=button('Oude budgetstand herstellen','btn btn--secondary');
          repair.addEventListener('click',async()=>{
            if(!window.confirm('Heb je in het Brave-dashboard gecontroleerd dat er gratis tegoed beschikbaar is en dat alleen gratis credits zijn toegestaan? Hiermee verwijder je uitsluitend de oude nulstand. De geregistreerde verzoeken en maandgrens blijven behouden. Er worden geen zoekopdrachten uitgevoerd.'))return;
            repair.disabled=true;
            try{
              await request('/api/admin/book-enrichment/brave/reconcile-budget',{confirm:true,month:usage.month,reserved:usage.reserved});
              enrichmentActionNotice.textContent='Oude budgetstand hersteld. Geef afzonderlijk toestemming voor eventueel nieuw zoekonderzoek.';
            }catch(error){enrichmentActionNotice.textContent=error.message||'Budgetherstel is mislukt.';}
            finally{braveRefreshing=false;void refreshBrave();}
          });
          braveItems.append(repair);
        }
        const jobs = Array.isArray(info.jobs) ? info.jobs : [];
        if (!jobs.length) {
          braveItems.append(make('p', 'hint',
            'Na een boekimport verschijnt hier hoeveel titels nog extra onderzoek nodig hebben.'));
        }
        for (const job of jobs) { // Includes every pending approval, even older imports.
          const item = make('div', 'bb-review__brave-job');
          const name = job.source === 'trial' ? 'Brave-proefverrijking' : job.source === 'collection' ? 'Bestaande collectie'
            : (job.fileName || 'Boekimport');
          const title = make('strong', '', name);
          const details = make('p', 'hint');
          if (job.state === 'awaiting_free') {
            details.textContent = 'Gratis bronnen worden onderzocht voor ' + job.waitingFree
              + ' titels. Je hoeft deze pagina niet open te houden.';
          } else if (job.state === 'awaiting_approval') {
            details.textContent = job.needsBrave + ' titels hebben aanvullende informatie nodig. '
              + 'Maximaal ' + job.estimatedMaxRequests + ' zoekopdrachten voor alles. '
              + 'Nu mogelijk: ' + job.possibleWorks + ' titels met maximaal '
              + job.possibleMaxRequests + ' zoekopdrachten.';
          } else if (job.state === 'running') {
            details.textContent = 'Zoeken bezig: ' + job.processedApproved
              + ' van ' + job.approvedWorks + ' goedgekeurde titels. '
              + job.reservedRequests + ' van maximaal ' + job.approvedMaxRequests
              + ' verzoeken gereserveerd. Je kunt deze pagina sluiten.';
          } else if (job.state === 'paused') {
            details.textContent = 'Onderzoek gepauzeerd. ' + bravePauseReason(job.lastError)
              + ' ' + job.completedWorks + (job.completedWorks===1?' titel afgerond.':' titels afgerond.') + ' De voortgang is bewaard. '
              + 'Na het oplossen van de oorzaak is opnieuw toestemming nodig.';
          } else {
            details.textContent = 'Zoekronde afgerond: ' + job.completedWorks + ' titels onderzocht. '
              + (job.withoutCover || 0) + ' titels hebben nog geen werkende omslaglink en '
              + (job.limitedDescriptions || 0) + ' een beperkte beschrijving. '
              + 'Deze titels blijven zichtbaar als aandachtspunt.';
          }
          if(job.trialBudget?.remaining===0&&job.needsBrave>0&&job.state!=='running')details.textContent='Proefbudget volledig verbruikt. '+job.completedWorks+' van '+job.uniqueWorks+' titels verwerkt; '+job.needsBrave+' titels resterend. Er is geen toestemming voor verdere verzoeken.';
          item.append(title, details);
          if(job.lastDiagnostic)item.append(make('p','hint','Laatste zoekstap: '+job.lastDiagnostic.title+' · '+diagnosticText(job.lastDiagnostic)+' · '+job.lastDiagnostic.added+' nieuwe veldvoorstellen'));
          if(job.lastFailure){
            const step=['Zoeken naar boekgegevens','Zoeken naar omslag','Zoeken naar beschrijving en thema’s'][job.lastFailure.step]||'Onderzoek';
            item.append(make('p','hint','Laatste fout: '+new Date(job.lastFailure.at).toLocaleString('nl-NL')+' · '+(job.lastFailure.title||'Onbekende titel')+' · '+step+' · '+(job.lastFailure.stage==='brave'?'Brave API':'Bronwebsite')+' · '+bravePauseReason(job.lastFailure.code)));
            if(job.lastFailure.diagnostic)item.append(make('p','hint',diagnosticText(job.lastFailure.diagnostic)));
            for(const failure of job.lastFailure.sourceFailures||[])item.append(make('p','hint','Bron overgeslagen: '+sourceFailureText(failure)));
          }
          if(job.lastError&&!job.lastFailure&&job.updatedAt)item.append(make('p','hint','Taak laatst bijgewerkt: '+new Date(job.updatedAt).toLocaleString('nl-NL')+' (exacte foutdatum niet bewaard).'));
          if(job.trialBudget)item.append(make('p','hint',(job.trialBudget.legacy?'Vastgelegde cumulatieve grens: ':'Technische proefgrens: ')+job.trialBudget.used+' van '+job.trialBudget.limit+' verzoeken gebruikt; '+job.trialBudget.remaining+' technisch mogelijk. Dit is geen toestemming om verder te zoeken.'));
          if(job.source==='trial'&&job.state!=='running')item.append(make('p','hint','Geen actieve toestemming voor nieuwe verzoeken. Laatste ronde: '+job.reservedRequests+' verzoeken gebruikt'+(job.lastApprovedMaxRequests!=null?' van maximaal '+job.lastApprovedMaxRequests:'')+'.'));
          if(job.legacyBudgetRequired&&job.state!=='complete')item.append(make('p','hint','Deze oudere proef heeft geen betrouwbare cumulatieve teller. Controleer de eerder verleende toestemming en leg het resterende aantal vast voordat je hervat.'));
          if(job.trialBudget?.remaining===0&&job.needsBrave>0)item.append(make('p','hint','De harde proeflimiet is bereikt. Er worden geen extra verzoeken uitgevoerd. Beoordeel de resultaten of beëindig deze proef.'));
          if(job.source==='trial'&&job.state!=='running'){
            const review=button('Proefresultaten bekijken','btn btn--secondary');
            review.addEventListener('click',()=>void showBraveTrial(job.id));
            item.append(review);
          }
          if (job.incompleteIdentity) item.append(make('p', 'hint',
            job.incompleteIdentity + ' exemplaren hebben geen bruikbare titel en auteur; '
            + 'die kunnen nog niet veilig op internet worden onderzocht.'));
          if (job.canApprove && info.configured) {
            const accept = button((job.state==='paused'?'Hervat ':'Start ')+(job.source==='trial'?'Brave-proef':'internetonderzoek')+' voor '+job.possibleWorks+' '+(job.possibleWorks===1?'titel':'titels'), 'btn btn--secondary');
            accept.addEventListener('click', async () => {
              let maxRequests=job.possibleMaxRequests,legacyRemainingLimit;
              if(job.legacyBudgetRequired){
                const raw=window.prompt('Hoeveel verzoeken zijn nog toegestaan binnen de eerder verleende toestemming? Controleer de eerdere verbruikte verzoeken. Maximaal '+job.legacyMaxAdditional+'.','');
                if(raw===null)return;
                legacyRemainingLimit=Number(raw);
                if(!/^\d+$/.test(raw.trim())||!Number.isSafeInteger(legacyRemainingLimit)||legacyRemainingLimit<1||legacyRemainingLimit>job.legacyMaxAdditional){
                  enrichmentActionNotice.textContent='Vul een geldig resterend aantal in.';return;
                }
                maxRequests=Math.min(maxRequests,legacyRemainingLimit);
              }
              if(job.source==='trial'){
                const raw=window.prompt('Maximaal aantal verzoeken voor deze ronde (1–'+maxRequests+').',String(maxRequests));
                if(raw===null)return;
                const count=Number(raw);
                if(!/^\d+$/.test(raw.trim())||!Number.isSafeInteger(count)||count<1||count>maxRequests){
                  enrichmentActionNotice.textContent='Vul een geldig aantal in.';return;
                }
                maxRequests=count;
              }
              const message = (legacyRemainingLimit!==undefined?'Resterende totale toestemming voor deze bestaande proef: '+legacyRemainingLimit+' verzoeken. ':'')+'Brave mag maximaal ' + maxRequests
                + ' zoekopdrachten uitvoeren voor maximaal ' + job.possibleWorks + ' boeken. '
                + 'Boekenbaai reserveert deze verzoeken binnen de ingestelde maandgrens. '
                + 'Andere apps die dezelfde Brave-sleutel gebruiken tellen niet mee. '
                + 'Zorg dat betaalde aanvulling in het Brave-account is uitgeschakeld. '
                + (job.source==='trial'?' De gevonden boekgegevens worden pas na aparte bevestiging opgeslagen. ':'')
                + 'Je kunt de pagina na goedkeuring sluiten. Doorgaan?';
              if (!window.confirm(message)) return;
              accept.disabled = true;
              try {
                await request('/api/admin/book-enrichment/brave/' + encodeURIComponent(job.id) + '/approve', {
                  confirm: true, maxRequests, month: usage.month,legacyRemainingLimit,
                });
                enrichmentActionNotice.textContent =
                  'Brave-onderzoek goedgekeurd en opgeslagen. Je kunt dit scherm sluiten.';
              } catch (error) {
                enrichmentActionNotice.textContent =
                  error.message || 'Toestemming opslaan is mislukt.';
              } finally {
                void refreshEnrichmentStatus();
                // Clear the refresh guard before reloading after an approval.
                braveRefreshing = false;
                void refreshBrave();
              }
            });
            item.append(accept);
          }
          (job.source==='trial'?trialJobs:braveItems).append(item);
        }
        if ((info.configured || info.freeConfigured)&&collectionState==='applied') {
          const repeat = make('input');
          repeat.type = 'checkbox';
          repeat.checked = repeatBraveChecks;
          repeat.addEventListener('change', () => { repeatBraveChecks = repeat.checked; });
          const repeatLabel = make('label', 'hint');
          repeatLabel.append(repeat, document.createTextNode(' Eerder onderzochte Brave-bronnen opnieuw raadplegen bij ontbrekende gegevens'));
          const scan = button('Resterend Brave-onderzoek berekenen', 'btn btn--ghost');
          scan.addEventListener('click', async () => {
            if (!window.confirm('Resterend internetonderzoek berekenen? Brave wordt pas na aparte toestemming gebruikt.')) return;
            scan.disabled = true;
            try {
              await request('/api/admin/book-enrichment/brave/scan', {confirm:true,repeatChecked:repeatBraveChecks});
              enrichmentActionNotice.textContent =
                'Collectiecontrole opgeslagen. Je kunt later toestemming geven voor Brave.';
              repeatBraveChecks = false;
            } catch (error) {
              enrichmentActionNotice.textContent =
                error.message || 'Collectiecontrole kon niet worden gestart.';
            } finally {
              scan.disabled = false;
              void refreshBrave();
            }
          });
          braveItems.append(repeatLabel,scan);
        }
        braveItems.append(make('p', 'hint',
          'Geen toestemming geven mag altijd. De import blijft opgeslagen; je kunt later terugkomen. '
          + 'De maandgrens bewaakt alleen verzoeken vanuit Boekenbaai, niet het Brave-account zelf.'));
      } catch {
        braveNotice.textContent = 'De voortgang van Brave kon niet worden geladen.';
      } finally {
        braveRefreshing = false;
      }
    }
    void refreshBrave();
    enrichmentExtra.addEventListener('toggle', () => {
      if (enrichmentExtra.open) void refreshBrave();
    });
    const form = make('form', 'bb-review__upload');
    const fileLabel = make('label', '', 'Excelbestand (.xlsx of .xls)');
    const file = make('input');
    file.type = 'file';
    file.accept = '.xlsx,.xls';
    file.required = true;
    fileLabel.append(file);
    const metadataLabel = make('label', 'bb-review__check');
    const metadata = make('input');
    metadata.type = 'checkbox';
    // A huge workbook must not silently launch hundreds of blocking
    // third-party requests. Remember the administrator's previous opt-in so
    // future imports need no additional clicks once enabled.
    metadata.checked = false;
    try {
      metadata.checked=localStorage.getItem('boekenbaai_import_enrich_isbn')==='yes';
    }catch{}
    metadata.addEventListener('change',()=>{
      try {
        localStorage.setItem('boekenbaai_import_enrich_isbn',
          metadata.checked?'yes':'no');
      }catch{}
    });
    metadataLabel.append(metadata, document.createTextNode(
      ' ISBN-bronnen vergelijken en lege boekgegevens aanvullen (aanbevolen, kan langer duren).'));
    const importMode = make('select');
    for (const [value,label] of [
      ['unified','Samen synchroniseren (aanbevolen)'],
      ['ordinary','Alleen nieuwe boeken direct toevoegen (oude werkwijze)'],
      ['reconcile','Alleen administratie controleren (oude werkwijze)'],
    ]) {
      const option=make('option','',label);
      option.value=value;
      importMode.append(option);
    }
    importMode.value='unified';
    const advanced = make('details','bb-import__advanced');
    advanced.append(make('summary','','Andere importmethoden (geavanceerd)'));
    const importModeLabel=make('label','bb-review__field');
    importModeLabel.append(make('span','','Importmethode'),importMode);
    const syncLabel = make('label', 'bb-review__check');
    const syncMode = make('input');
    syncMode.type = 'checkbox';
    syncLabel.append(syncMode, document.createTextNode(
      ' Alleen ontbrekende exemplaren toevoegen (oude voorraadvergelijking)'
    ));
    const syncHint=make('p','hint',
      'De oude methoden verwerken de administratie en de voorraad apart.');
    advanced.append(importModeLabel,syncLabel,syncHint);

    const parts = make('section','bb-import__parts');
    const partsHeading = make('div','bb-import__parts-heading');
    partsHeading.append(make('strong','','Wat wil je bijwerken?'));
    const allButton=button('Alles selecteren','btn btn--ghost');
    allButton.type='button';
    const noneButton=button('Selectie wissen','btn btn--ghost');
    noneButton.type='button';
    partsHeading.append(allButton,noneButton);
    parts.append(partsHeading);
    const partChecks=new Map();
    const columns=[
      ['title','Titel'],['author','Auteur'],['description','Beschrijving'],
      ['publisher','Uitgever'],['publishedYear','Verschijningsjaar'],
      ['pageCount','Aantal pagina’s'],['language','Taal'],
      ['coverUrl','Boekomslag'],['easyReading','Makkelijk lezen'],
      ['suitableForExamList','Examenleeslijst'],['tags','Trefwoorden'],
      ['manualThemes','Thema’s'],
    ];
    const checkPart=(key,label,enabled=false)=>{
      const item=make('label','bb-import__option');
      const checkbox=make('input');
      checkbox.type='checkbox';
      checkbox.checked=enabled;
      item.append(checkbox,make('span','',label));
      partChecks.set(key,checkbox);
      return item;
    };
    const card=(heading,subtitle)=>{
      const section=make('section','bb-import__part-card');
      section.append(make('strong','',heading),make('p','hint',subtitle));
      return section;
    };
    const stockCard=card('Boekenvoorraad','Voeg ontbrekende ISBN-edities en exemplaren toe. Niets wordt verwijderd.');
    stockCard.append(checkPart('books','Nieuwe boeken en exemplaren toevoegen',true));
    const adminCard=card('Administratie','Pas alleen de aangevinkte registraties aan.');
    adminCard.append(checkPart('loans','Uitleningen bijwerken',true),
      checkPart('locations','Vaste locaties bijwerken',true));
    const loanHistoryLabel=make('label','bb-review__field');
    loanHistoryLabel.append(make('span','',
      'Wat wil je doen met leenhistorie bij Excelcorrecties?'));
    const loanHistoryMode=make('select');
    for(const [value,label] of [
      ['preserve','Leenhistorie behouden: afgesloten uitleningen bewaren'],
      ['correct','Alleen actuele uitleningen corrigeren: geen historische uitlening aanmaken'],
    ]){
      const option=make('option','',label);
      option.value=value;loanHistoryMode.append(option);
    }
    loanHistoryMode.value='correct';
    loanHistoryLabel.append(loanHistoryMode,
      make('span','hint',
        'Was een leerling eerder ingevuld en is het Excelveld nu leeg? '
        +'Boekenbaai vraagt expliciet wat moet gebeuren. '
        +'Leeg betekent nooit automatisch dat een boek is ingeleverd. '
        +'Bestaande historische registraties worden niet automatisch gewist.'));
    adminCard.append(loanHistoryLabel);
    const completeLoansLabel=make('label','bb-review__check');
    const completeLoans=make('input');
    completeLoans.type='checkbox';
    completeLoans.checked=false;
    completeLoansLabel.append(completeLoans,make('span','',
      'Dit Excelbestand bevat de volledige actuele uitleenlijst'));
    adminCard.append(completeLoansLabel,make('p','hint',
      'Alleen aanvinken als werkelijk alle huidige uitleningen in deze '
      +'Excel staan. Boekenbaai toont dan ook boeken die nog als geleend '
      +'staan maar helemaal niet meer in het bestand voorkomen. '
      +'Je beslist per verschil; er wordt niets automatisch ingeleverd.'));
    parts.append(stockCard,adminCard);
    const metadataDetails=make('details','bb-import__columns');
    metadataDetails.append(make('summary','',
      'Boekgegevens per Excelkolom bijwerken (optioneel)'));
    metadataDetails.append(make('p','hint',
      'Bestaande ingevulde gegevens wijzigen alleen bij aangevinkte Excelkolommen. '
      + 'Als ISBN-verrijking aanstaat, worden lege velden waar mogelijk '
      + 'automatisch uit passende online bronnen aangevuld.'));
    const columnGrid=make('div','bb-import__column-grid');
    for(const [key,label] of columns)columnGrid.append(checkPart(key,label));
    metadataDetails.append(columnGrid);
    parts.append(metadataDetails);
    const selectedText=make('p','bb-import__selection hint');
    const updateSelected=()=>{
      const n=[...partChecks.values()].filter(input=>input.checked).length;
      selectedText.textContent=n+' onderdelen geselecteerd · '
        +'Niet-geselecteerde Excelkolommen overschrijven niets. '
        +'Lege boekvelden kunnen via ISBN worden aangevuld.';
    };
    for(const checkbox of partChecks.values())checkbox.addEventListener('change',updateSelected);
    allButton.addEventListener('click',()=>{
      for(const check of partChecks.values())check.checked=true;
      metadataDetails.open=true;
      updateSelected();
    });
    noneButton.addEventListener('click',()=>{
      for(const check of partChecks.values())check.checked=false;
      updateSelected();
    });
    parts.append(selectedText);
    updateSelected();
    const selectedParts=()=>({
      books:partChecks.get('books').checked,
      loans:partChecks.get('loans').checked,
      locations:partChecks.get('locations').checked,
      fields:Object.fromEntries(columns.map(([key])=>[key,partChecks.get(key).checked])),
    });
    const analyze=button('Excelbestand controleren','btn');
    analyze.type='submit';
    const refreshImportMode=()=>{
      const unified=importMode.value==='unified';
      parts.hidden=!unified;
      syncLabel.hidden=unified||importMode.value==='reconcile';
      syncHint.hidden=unified||importMode.value==='reconcile';
      syncMode.disabled=unified||importMode.value==='reconcile';
      const hasBookData=partChecks.get('books').checked
        ||columns.some(([key])=>partChecks.get(key).checked);
      metadataLabel.hidden=importMode.value==='reconcile'
        ||(unified&&!hasBookData);
      metadata.disabled=metadataLabel.hidden;
      loanHistoryLabel.hidden=!unified||!partChecks.get('loans').checked;
      completeLoansLabel.hidden=!unified||!partChecks.get('loans').checked;
      if(completeLoansLabel.hidden)completeLoans.checked=false;
    };
    importMode.addEventListener('change',refreshImportMode);
    for(const check of partChecks.values())check.addEventListener('change',refreshImportMode);
    allButton.addEventListener('click',refreshImportMode);
    noneButton.addEventListener('click',refreshImportMode);
    form.append(fileLabel,parts,metadataLabel,advanced,analyze);
    refreshImportMode();
    root.append(form);
    const notice = make('p', 'bb-review__notice hint');
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    root.append(notice);
    // Do not invent progress for the server-side ISBN lookups. Report
    // exact bytes while reading and an indeterminate bar during analysis.
    const setupProgress=make('section','bb-import__setup-progress');
    setupProgress.hidden=true;
    setupProgress.setAttribute('aria-label','Voortgang Excelcontrole');
    const setupProgressLabel=make('p','bb-import__setup-progress-label');
    const setupProgressBar=make('progress','bb-import__setup-progress-meter');
    setupProgressBar.max=100;
    setupProgress.append(setupProgressLabel,setupProgressBar);
    root.append(setupProgress);
    const updateSetupProgress=(phase,loaded=0,total=0)=>{
      setupProgress.hidden=!phase;
      if(!phase)return;
      if(phase==='reading'&&total>0){
        const percent=Math.min(100,Math.round(loaded/total*100));
        setupProgressBar.value=percent;
        setupProgressLabel.textContent='Excelbestand lezen: '+percent
          +'% ('+loaded.toLocaleString('nl-NL')+' van '
          +total.toLocaleString('nl-NL')+' bytes)';
      }else if(phase==='analyzing'&&total>0){
        const percent=Math.min(100,Math.floor(loaded/total*100));
        setupProgressBar.value=percent;
        setupProgressLabel.textContent='Boekgegevens en ISBN-bronnen controleren: '
          +loaded+' van '+total+' Excelrijen verwerkt ('+percent+'%).';
      }else{
        setupProgressBar.removeAttribute('value');
        setupProgressLabel.textContent=phase==='finalizing'
          ?'Alle Excelrijen gecontroleerd. Het importvoorstel wordt samengesteld…'
          :'De analyse wordt gestart. De voortgang per boek verschijnt '
            +'zodra de server het Excelbestand heeft ingelezen.';
      }
    };
    // The server reports real per-row review progress to /active.
    // Display exactly that, without guessing at elapsed-time percentages.
    const reviewProgress=make('section','bb-import__setup-progress');
    reviewProgress.hidden=true;
    reviewProgress.setAttribute('aria-label','Voortgang hercontrole');
    const reviewProgressLabel=make('p','bb-import__setup-progress-label');
    reviewProgressLabel.setAttribute('role','status');
    const reviewProgressBar=make('progress','bb-import__setup-progress-meter');
    reviewProgressBar.max=100;
    reviewProgress.append(reviewProgressLabel,reviewProgressBar);
    root.append(reviewProgress);
    const showReviewProgress=(progress)=>{
      reviewProgress.hidden=false;
      if(progress?.phase==='finalizing'){
        reviewProgressBar.removeAttribute('value');
        reviewProgressLabel.textContent=
          'Alle Excelrijen zijn gecontroleerd. Het voorstel wordt opnieuw samengesteld…';
      }else if(progress?.phase==='analyzing'
        &&Number.isInteger(progress.completed)
        &&Number.isInteger(progress.total)&&progress.total>0){
        const percent=Math.floor(100*progress.completed/progress.total);
        reviewProgressBar.value=percent;
        reviewProgressLabel.textContent='Boekgegevens controleren: '
          +progress.completed+' van '+progress.total
          +' Excelrijen verwerkt ('+percent+'%).';
      }else{
        reviewProgressBar.removeAttribute('value');
        reviewProgressLabel.textContent=
          'De hercontrole wordt gestart. De voortgang verschijnt zodra '
          +'de server de eerste Excelrijen verwerkt.';
      }
    };
    const liveAlert = make('div', 'bb-review__live-alert');
    liveAlert.setAttribute('role', 'status');
    liveAlert.setAttribute('aria-live', 'polite');
    root.append(liveAlert);
    const results = make('div', 'bb-review__results');
    root.append(results);
    const deferredPanel=make('details','bb-guide__details bb-guide__deferred');
    const deferredSummary=make('summary','','Uitgestelde boekcontroles laden…');
    const deferredList=make('div','bb-guide__deferred-list');
    deferredPanel.append(deferredSummary,deferredList);
    root.append(deferredPanel);
    let deferredRefreshSerial=0;
    async function refreshDeferred(){
      const serial=++deferredRefreshSerial;
      try{
        const [deferredResult,reportResult]=await Promise.allSettled([
          request(rootPath+'/deferred'),request('/api/admin/book-import-reports'),
        ]);
        if(serial!==deferredRefreshSerial)return;
        if(deferredResult.status!=='fulfilled')throw deferredResult.reason;
        const data=deferredResult.value;
        const items=Array.isArray(data.items)?data.items:[];
        const resolvedItems=Array.isArray(data.resolvedItems)?data.resolvedItems:[];
        const openCount=data.count??items.length;
        const resolvedCount=data.resolvedCount??resolvedItems.length;
        deferredSummary.textContent='Eerder uitgestelde boeken · open: '
          +openCount+' · afgehandeld: '+resolvedCount;
        deferredList.replaceChildren();
        if(reportResult.status==='fulfilled'){
          const reports=Array.isArray(reportResult.value.reports)
            ?reportResult.value.reports:[];
          const heading=make('p','hint',reports.length
            ?'Laatst bewaarde importverslagen (dit bewijst niet dat elke Exceluitlening is overgenomen):'
            :'Geen bewaarde importverslagen beschikbaar.');
          deferredList.append(heading);
          for(const report of reports.slice(0,5)){
            const imported=report.importedAt
              ?new Date(report.importedAt).toLocaleString('nl-NL'):'';
            deferredList.append(make('p','hint',
              (report.fileName||'Bestandsnaam onbekend')
              +(imported?' · '+imported:'')));
          }
        }else deferredList.append(make('p','hint',
          'De importverslagen konden niet worden opgehaald. '
          +'De fysieke taken staan hieronder apart.'));
        if(!items.length&&!resolvedItems.length){
          deferredList.append(make('p','hint',
            'Er zijn geen bewaarde uitgestelde boekmeldingen.'));
          return;
        }
        if(items.length){
          deferredList.append(make('p','hint',
            'Nog open ('+openCount+'): dit zijn onopgeloste bronmeldingen, '
            +'niet automatisch ontbrekende fysieke boeken.'));
          for(const item of items.slice(0,40)){
            const line=make('div','bb-guide__deferred-entry');
            line.append(make('strong','',item.title||'Onbekend boek'),
              make('span','','Status: nog te beoordelen'),
              make('span','',item.author||'Auteur onbekend'),
              make('small','',
                'Excelrij '+item.worksheetRow+' · Code '
                +(item.excelIdentifier||'ontbreekt')
                +' · Bestand '+(item.fileName||'onbekend')));
            deferredList.append(line);
          }
          if(openCount>40)deferredList.append(make('p','hint',
            'Getoond: 40 van '+openCount+' openstaande bronmeldingen.'));
        }else deferredList.append(make('p','hint',
          'Er staan geen uitgestelde boekmeldingen meer open.'));
        if(resolvedItems.length){
          deferredList.append(make('h4','',
            'Historisch uitgesteld, later afgehandeld ('+resolvedCount+')'));
          deferredList.append(make('p','hint',
            'De oorspronkelijke Excelrij blijft als importgeschiedenis '
            +'bewaard. Een afgesloten melding betekent niet dat een '
            +'extra fysiek exemplaar is toegevoegd.'));
          for(const item of resolvedItems.slice(0,40)){
            const line=make('div','bb-guide__deferred-entry');
            const label=item.resolution==='administrative_done'
              ?'Administratief afgehandeld'
              :item.resolution==='manual_done'
                ?'Fysiek gecontroleerd'
                :item.resolution==='auto_newer_import_verified_copy'
                  ?'Automatisch afgehandeld na bewezen latere import'
                  :'Afgehandeld (type niet bekend)';
            line.append(make('strong','',item.title||'Onbekend boek'),
              make('span','',label),
              make('small','',
                'Excelrij '+item.worksheetRow+' · Code '
                +(item.excelIdentifier||'ontbreekt')
                +' · Bestand '+(item.fileName||'onbekend')));
            if(item.bookId)line.append(make('small','',
              'Gekoppeld bestaand exemplaar: '+item.bookId));
            if(item.evidenceNote)line.append(make('p','hint',
              'Onderbouwing: '+item.evidenceNote));
            if(item.completedAt)line.append(make('small','',
              'Afgehandeld: '+new Date(item.completedAt).toLocaleString('nl-NL')));
            deferredList.append(line);
          }
          if(resolvedCount>40)deferredList.append(make('p','hint',
            'Getoond: 40 van '+resolvedCount+' afgehandelde bronmeldingen.'));
        }
      }catch(error){
        if(serial!==deferredRefreshSerial)return;
        deferredSummary.textContent='Eerder uitgestelde boeken (laden mislukt)';
        deferredList.replaceChildren(make('p','hint',
          'Het overzicht kon niet worden geladen: '
          +(error?.message||'onbekende fout')+'.'));
        const retry=button('Opnieuw laden','btn btn--secondary');
        retry.addEventListener('click',()=>void refreshDeferred());
        deferredList.append(retry);
      }
    }
    // This module can mount before staff signs in. The initial 401 must
    // not remain stuck after login or reopening the import tab.
    deferredPanel.addEventListener('toggle',()=>{
      if(deferredPanel.open)void refreshDeferred();
    });
    window.addEventListener('boekenbaai:staff-refresh',()=>void refreshDeferred());
    // Closing a book task on the Tasks tab must update an already-open
    // history panel immediately, without uploading or reimporting Excel.
    window.addEventListener('boekenbaai:book-task-resolved',()=>{
      if(deferredPanel.open)void refreshDeferred();
    });
    window.addEventListener('focus',()=>{
      if(deferredPanel.open)void refreshDeferred();
    });
    imports.insertBefore(root, imports.firstChild);

    const oldSection = imports.querySelector('#book-import-form')?.closest('.admin-card__section');
    if (oldSection) {
      const details = make('details', 'bb-review__legacy');
      const summary = make('summary', '',
        'Technische directe import (zonder controles)');
      details.append(summary, oldSection);
      // Existing technical fallback remains available only at an explicit
      // diagnostic URL. The everyday teacher workflow has one import path.
      details.hidden=!new URLSearchParams(window.location.search)
        .has('legacyBookImport');
      imports.insertBefore(details, root.nextSibling);
    }
    let stage = null;
    let corrections = new Map();
    let inventoryResolutions = new Map();
    let assignmentResolutions = new Map();
    let metadataResolutions = new Map();
    const skippedEdits = new Map();
    let page = 0;
    let automaticPage = 0;
    let automaticExpanded = false;
    let automaticReceiptLimit=20;
    let automaticReceiptOpen=false;
    let unifiedLimits={assignments:15,metadata:15,stock:15};
    let visibleMatchCards=5;
    let guidedStep=1; // 0 upload, 1 analysis overview, 2 review, 3 final
    let guidedIndex=0;
    function selectGuidedSourceRow(group,selectedIndex){
      if(!group)return null;
      const groupRows=[...group.rows.values()]
        .sort((a,b)=>a.sourceRowNumber-b.sourceRowNumber);
      return groupRows.find(row=>row.index===selectedIndex)
        ||groupRows.find(row=>Array.isArray(row.matchSuggestions)
          &&row.matchSuggestions.length)
        ||groupRows[0]||null;
    }
    // Remember the physical worksheet row, not only a changing queue index.
    // A review may remove or reorder cards while the import is being checked.
    let guidedRecheckFocus=null;
    function resolveGuidedReviewIndex(queue,focus,index){
      if(!queue.length)return 0;
      if(focus){
        const byRow=queue.findIndex(group=>group.rows.has(focus.rowIndex));
        if(byRow>=0)return byRow;
        // The previous book was resolved: stay at its old position so
        // the next outstanding book appears, rather than jumping to book 1.
        return Math.max(0,Math.min(focus.index,queue.length-1));
      }
      return Math.max(0,Math.min(index,queue.length-1));
    }
    let guidedAlternativeRow=null;
    const candidateChangeHistory=new Map();
    const guidedSelectedRow=new Map();
    let guidedShowDetails=false;
    let guidedAuditEditor=null;
    let guidedMissingAcknowledged=false;
    const wizardPositionKey='boekenbaai.import.wizard.position.v1';
    function storeGuidedPosition(){
      if(!stage?.id)return;
      try{localStorage.setItem(wizardPositionKey,
        JSON.stringify({id:stage.id,step:guidedStep,index:guidedIndex}));}catch{}
    }
    function setGuidedStep(next,index=guidedIndex){
      guidedStep=Math.max(1,Math.min(3,next));
      guidedIndex=Math.max(0,index);
      storeGuidedPosition();
      render();
    }
    const unifiedOpenGroups=new Set();
    let busy = false;
    let openEditor = null;
    const expandedMatchAlternatives=new Set();
    let warningsAccepted = false;
    let mustRecheckWarnings = false;
    let currentApplyButton = null;
    let remotePending = null;
    let syncing = false;
    let draftSaveTimer = null;
    let draftSaveInFlight = false;
    const PAGE_SIZE = 15;
    const hasUnreviewedChanges = () => {
      if (!stage) return true;
      const byIndex = (left, right) => left.index - right.index;
      return warningsAccepted !== stage.acceptWarnings
        || JSON.stringify(Array.from(corrections.values()).sort(byIndex))
          !== JSON.stringify([...(stage.corrections || [])].sort(byIndex))
        || JSON.stringify([...inventoryResolutions.values()].sort((a, b) => a.isbn.localeCompare(b.isbn)))
          !== JSON.stringify([...(stage.inventoryResolutions || [])]
            .sort((a, b) => a.isbn.localeCompare(b.isbn)))
        || JSON.stringify([...assignmentResolutions.values()]
            .sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true})))
          !== JSON.stringify([...(stage.assignmentResolutions || [])]
            .sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true})))
        || JSON.stringify([...metadataResolutions.values()].sort((a,b)=>a.id.localeCompare(b.id)))
          !== JSON.stringify([...(stage.metadataResolutions||[])].sort((a,b)=>a.id.localeCompare(b.id)));
    };
    let draftSavePending=false;
    let draftChangeGeneration=0;
    let draftSaveIssue='';
    let draftSaveFailures=0;
    function updateGuidedSaveStatus(){
      if(typeof results==='undefined')return;
      const status=results.querySelector('.bb-guide__save-state');
      if(!status)return;
      const unsaved=draftSaveInFlight||draftSavePending||Boolean(draftSaveTimer);
      const message=draftSaveIssue
        ||(unsaved?'De laatste keuzes worden opgeslagen…'
          :stage?.draftPersisted
            ?'Keuzes opgeslagen als concept, nog niet geïmporteerd · maximaal 24 uur beschikbaar':'');
      status.textContent=message;
      status.hidden=!message;
      status.classList.toggle('bb-guide__attention',Boolean(draftSaveIssue));
    }
    function scheduleGuidedDraftSave(){
      if(stage?.mode!=='unified_sync'||stage.status!=='open'
        ||remotePending||busy)return;
      // Reverted choices must CLEAR an earlier server draft. A local "no
      // changes" check alone would leave /apply blocked by that hidden draft.
      if(!hasUnreviewedChanges()&&!stage.draft&&!draftSaveInFlight)return;
      draftChangeGeneration++;
      draftSaveFailures=0;
      if(draftSaveTimer)clearTimeout(draftSaveTimer);
      if(draftSaveInFlight){
        draftSavePending=true;
        draftSaveTimer=null;
        return;
      }
      draftSaveTimer=setTimeout(()=>{
        draftSaveTimer=null;
        void flushGuidedDraft();
      },950);
      updateGuidedSaveStatus();
    }
    async function flushGuidedDraft(){
      if(!stage||busy||remotePending||stage.status!=='open')return;
      if(draftSaveInFlight){draftSavePending=true;return;}
      const changes=hasUnreviewedChanges();
      if(!changes&&!stage.draft&&!draftSavePending)return;
      const currentStage=stage.id,revision=stage.revision;
      const generation=draftChangeGeneration;
      const snapshot={
        revision,acceptWarnings:warningsAccepted,
        corrections:[...corrections.values()],
        inventoryResolutions:[...inventoryResolutions.values()],
        assignmentResolutions:[...assignmentResolutions.values()],
        metadataResolutions:[...metadataResolutions.values()],
      };
      const data=changes?snapshot:{revision,clear:true};
      draftSavePending=false;
      draftSaveInFlight=true;
      updateGuidedSaveStatus();
      let cleared=false;
      let saveFailed=false;
      try{
        const result=await request(rootPath+'/'+encodeURIComponent(currentStage)
          +'/draft',data);
        if(stage?.id===currentStage&&stage.revision===revision){
          if(!result.persisted){
            saveFailed=true;
            draftSaveIssue='De laatste keuze kon niet veilig worden opgeslagen. '
              +'Gebruik ‘Keuzes nu controleren’ voordat je deze pagina verlaat.';
          }else{
            stage.draft=result.cleared?null:snapshot;
            stage.draftSavedAt=result.savedAt;
            stage.draftPersisted=true;
            cleared=result.cleared===true;
            draftSaveIssue='';
            draftSaveFailures=0;
            if(typeof notice!=='undefined'&&notice.textContent
              ?.startsWith('De laatste keuze kon niet veilig worden opgeslagen'))
              setNotice('De laatste keuzes zijn veilig opgeslagen.');
          }
        }
      }catch(error){
        if(stage?.id===currentStage&&stage.revision===revision){
          saveFailed=true;
          draftSaveIssue='De laatste keuze kon niet veilig worden opgeslagen. '
            +'Gebruik ‘Keuzes nu controleren’ voordat je deze pagina verlaat.';
        }
      }finally{
        draftSaveInFlight=false;
        updateGuidedSaveStatus();
        if(draftSavePending||draftChangeGeneration!==generation){
          draftSavePending=false;
          scheduleGuidedDraftSave();
        }else if(saveFailed){
          draftSaveFailures++;
          if(draftSaveFailures<=2){
            const retryStage=currentStage,retryRevision=revision;
            setTimeout(()=>{
              if(stage?.id===retryStage&&stage.revision===retryRevision
                &&stage.status==='open'&&!busy)
                void flushGuidedDraft();
            },1500*draftSaveFailures);
          }
          setNotice(draftSaveIssue);
          updateGuidedSaveStatus();
        }else if(cleared){
          // Rebuild the final action: confirmation is safe again once the
          // reverted draft has actually been removed on the server.
          render();
        }
      }
    }
    const setNotice = (text) => { notice.textContent = text; };
    const frozenControls = new Map();
    function setBusy(value) {
      busy = value;
      root.setAttribute('aria-busy', String(value));
      if (value) {
        // The in-flight review is for the exact corrections on submission.
        // Freeze ALL editor and warning inputs so a response cannot silently
        // replace newer keystrokes or a newer warning decision.
        frozenControls.clear();
        for (const el of root.querySelectorAll('input, button, textarea, select')) {
          frozenControls.set(el, el.disabled);
          el.disabled = true;
        }
      } else {
        for (const [el, wasDisabled] of frozenControls) {
          if (el.isConnected) el.disabled = wasDisabled;
        }
        frozenControls.clear();
      }
    }

    async function run(work, label) {
      if (busy) return;
      setBusy(true);
      setNotice(label);
      try { await work(); } catch (error) { setNotice(error.message); }
      finally { setBusy(false); render(); }
    }

    function rememberResponse(payload, preservePosition = false) {
      const sameStage = stage?.id === payload.id;
      const previousRevision=stage?.revision;
      stage = payload;
      draftSaveIssue='';
      draftSaveFailures=0;
      if(!sameStage||previousRevision!==stage.revision)
        guidedMissingAcknowledged=false;
      remotePending = null;
      liveAlert.replaceChildren();
      const savedDraft=stage.draft||{};
      warningsAccepted = savedDraft.acceptWarnings ?? (stage.acceptWarnings === true);
      mustRecheckWarnings = false;
      corrections = new Map((savedDraft.corrections||stage.corrections||[])
        .map(change=>[change.index,change]));
      inventoryResolutions = new Map((savedDraft.inventoryResolutions
        ||stage.inventoryResolutions||[]).map(item=>[item.isbn,item]));
      assignmentResolutions = new Map((savedDraft.assignmentResolutions
        ||stage.assignmentResolutions||[]).map(item=>[item.id,item]));
      metadataResolutions = new Map((savedDraft.metadataResolutions
        ||stage.metadataResolutions||[]).map(item=>[item.id,item]));
      skippedEdits.clear();
      // A fresh server reanalysis becomes the new correction baseline.
      candidateChangeHistory.clear();
      if (!preservePosition || !sameStage) {
        const previous=(()=>{try{return JSON.parse(
          localStorage.getItem(wizardPositionKey)||'null');}catch{return null;}})();
        guidedStep=previous?.id===payload.id
          ?Math.max(1,Math.min(3,Number(previous.step)||1)):1;
        guidedIndex=previous?.id===payload.id
          ?Math.max(0,Number(previous.index)||0):0;
        guidedAlternativeRow=null;
        guidedSelectedRow.clear();
        guidedShowDetails=false;
        guidedAuditEditor=null;
        page = 0;
        automaticPage = 0;
        automaticExpanded = false;
        visibleMatchCards = 5;
        openEditor = null;
      }
      render();
    }

    function showRemoteUpdate(payload) {
      remotePending = payload;
      liveAlert.replaceChildren();
      liveAlert.append(make('p', '', 'Een andere sessie heeft deze import bijgewerkt. Je niet-opgeslagen wijzigingen blijven hier staan, maar kunnen niet worden toegepast voordat je de nieuwste versie hebt geladen.'));
      const refresh = button('Nieuwste versie laden', 'btn btn--secondary');
      refresh.addEventListener('click', () => {
        if (hasUnreviewedChanges()
          && !window.confirm('Je hebt nog niet-opgeslagen wijzigingen. Deze verdwijnen bij het laden van de nieuwste versie. Doorgaan?')) return;
        rememberResponse(remotePending, true);
        setNotice('De meest recente importgegevens zijn geladen.');
      });
      liveAlert.append(refresh);
      for (const element of results.querySelectorAll('input, button, textarea, select')) element.disabled = true;
    }

    function acceptRemote(payload) {
      if (busy) return;
      if (stage && hasUnreviewedChanges()) {
        showRemoteUpdate(payload);
        return;
      }
      const wasNew = !stage || stage.id !== payload.id;
      rememberResponse(payload, true);
      if (payload.status === 'preparing') setNotice('Er wordt een boekimport voorbereid op een andere sessie…');
      else if (payload.status === 'completed') setNotice('De import is in een andere sessie afgerond.');
      else if (payload.status === 'cancelled') setNotice('De import is in een andere sessie geannuleerd.');
      else if (wasNew) setNotice('Er staat een boekimport open. Je ziet hier dezelfde gegevens als in de andere sessie.');
      else setNotice('De gedeelde import is bijgewerkt.');
    }

    async function syncStage() {
      if (busy || syncing || document.hidden || !localStorage.getItem('boekenbaai_token')) return;
      // Poll only while the import panel is on screen. Returning to it
      // automatically catches up on every change made elsewhere.
      if (!imports.getClientRects().length) return;
      syncing = true;
      try {
        const current = (await request(rootPath + '/active')).stage;
        if (busy) return;
        if (current) {
          // While unsaved changes are waiting for confirmation, compare the
          // remote revision with the cached full response, not the older local
          // stage. Otherwise a 1,500-row workbook is fetched every 1.5 sec.
          const known = remotePending?.id === current.id ? remotePending : stage;
          if (!known || known.id !== current.id || known.revision !== current.revision
            || known.status !== current.status) {
            const full = await request(rootPath + '/' + encodeURIComponent(current.id));
            if (!busy && (!remotePending || remotePending.id !== full.id
              || remotePending.revision !== full.revision || remotePending.status !== full.status)) {
              acceptRemote(full);
            }
          }
        } else if (stage && ['open', 'reviewing', 'applying', 'preparing'].includes(stage.status)) {
          try {
            const finalState = await request(rootPath + '/' + encodeURIComponent(stage.id));
            if (!busy && (finalState.status !== stage.status || finalState.revision !== stage.revision)) {
              acceptRemote(finalState);
            }
          } catch {
            if (!busy) {
              // The inactivity lease expired or the server restarted.
              // Draft data was never applied to the collection.
              stage = null;
              remotePending = null;
              corrections.clear();
              inventoryResolutions.clear();
              assignmentResolutions.clear();
              skippedEdits.clear();
              liveAlert.replaceChildren();
              render();
              setNotice('Deze import is verlopen of de server is herstart. Je kunt opnieuw uploaden.');
            }
          }
        }
      } catch {
        // Transient connection failure: keep all local edits intact.
      } finally {
        syncing = false;
      }
    }

    function fieldValue(row, field) {
      const book = row.book || {};
      if (field === 'quantity') return String(book.quantity?.value || 1);
      if (field === 'editionIsbn') return book.editionIsbn
        || row.identifierAnalysis?.explicit?.raw
        || row.identifierAnalysis?.legacy?.raw
        || row.identifierAnalysis?.ambiguous?.raw || '';
      if (['publishedYear','pageCount'].includes(field)
        &&row.provenance?.[field]?.source==='excel'
        &&row.provenance[field].raw!==undefined){
        // Invalid numeric Excel cells normalize to null; show the original
        // entry in the editor so the user knows what needs correcting.
        return String(row.provenance[field].raw??'');
      }
      if (field === 'tags') return (book.tags || []).join('; ');
      if (field === 'themes') return (
        Array.isArray(book.manualThemes) && book.manualThemes.length
          ? book.manualThemes : book.themes || []
      ).join('; ');
      if (field === 'easyReading') {
        const source = row.provenance?.easyReading;
        return source?.source === 'excel' ? String(source.raw ?? '') : (book.easyReading ? 'ja' : '');
      }
      if (field === 'examMaterial') {
        const source = row.provenance?.suitableForExamList;
        return source?.source === 'excel' ? String(source.raw ?? '') : (book.suitableForExamList ? 'Ja' : '');
      }
      if (field === 'studentLoan') return row.context?.studentLoan?.name || '';
      if (field === 'classLoan') return row.context?.studentClassHint?.label
        || row.context?.classLoan?.name || '';
      if (field === 'fixedClass') return row.context?.fixedLocation?.source === 'explicit_fixed_class'
        ? (row.context.fixedLocation.raw ?? row.context.fixedLocation.label ?? '') : '';
      if (field === 'classes') return (row.context?.classContext || []).join('; ');
      if (field === 'libraryPresence') return row.context?.libraryPresence?.value || '';
      return String(book[field] ?? '');
    }

    function updateCorrection(index, field, value) {
      if (field === 'editionIsbn' && ['inventory_sync','unified_sync'].includes(stage?.mode)) {
        // ISBN-based choices must not silently carry over after changing the
        // edition identity. The old choice would be stale and uneditable.
        const oldIsbn = stage.rows?.find((item) => item.index === index)?.book?.editionIsbn;
        if (oldIsbn) inventoryResolutions.delete(oldIsbn);
      }
      const existing = corrections.get(index);
      const next = existing && !existing.skip
        ? { ...existing, fields: { ...existing.fields } }
        : { index, fields: {} };
      next.fields[field] = value;
      corrections.set(index, next);
      // New or changed diagnostics require a NEW explicit acknowledgment.
      warningsAccepted = false;
      mustRecheckWarnings = true;
      const warningInput = results.querySelector('.bb-review__controls input[type="checkbox"]');
      if (warningInput) {
        warningInput.checked = false;
        warningInput.disabled = true;
        warningInput.title = 'Controleer eerst de aangepaste gegevens opnieuw.';
      }
      // Prevent applying the PREVIOUS server review while the editor contains
      // changes that have not yet been checked and saved.
      if (currentApplyButton) currentApplyButton.disabled = true;
      scheduleGuidedDraftSave();
    }

    function selectCandidateForRow(row,candidate){
      if(!row||!candidate?.editionIsbn)return false;
      if(candidate.identityWarning
        &&!window.confirm('De gevonden titel of auteur wijkt af van Excel. '
          +'Controleer op het fysieke boek of het echt deze editie is. '
          +'Wil je deze titel, auteur en ISBN overnemen?'))return false;
      const fields=corrections.get(row.index)?.fields||{};
      const previous=candidateChangeHistory.get(row.index);
      const original=previous?.original||{
        title:fields.title===undefined?row.book?.title:fields.title,
        author:fields.author===undefined?row.book?.author:fields.author,
      };
      const nextApplied={};
      updateCorrection(row.index,'editionIsbn',candidate.editionIsbn);
      for(const field of ['title','author']){
        const current=(corrections.get(row.index)?.fields||{})[field];
        const changedByUser=previous?.lastApplied?.[field]!==undefined
          &&current!==previous.lastApplied[field];
        if(candidate.unverifiedTitle){
          // Search-only ISBN hints contain no verified title/author. Keep
          // any manual edit untouched; undo earlier candidate metadata only
          // when it has not been edited since that earlier candidate.
          if(previous?.lastApplied?.[field]!==undefined&&!changedByUser)
            updateCorrection(row.index,field,original[field]||row.book?.[field]||'');
        }else if(!changedByUser){
          const value=candidate[field]||row.book?.[field]||'';
          updateCorrection(row.index,field,value);
          nextApplied[field]=value;
        }
      }
      candidateChangeHistory.set(row.index,{original,lastApplied:nextApplied});
      return true;
    }

    function updateInventoryResolution(isbn, keep) {
      if (keep) inventoryResolutions.set(isbn, { isbn, action: 'keep_existing' });
      else inventoryResolutions.delete(isbn);
      // Selecting a stock decision changes no Excel fields or diagnostics.
      // Preserve an already explicit warning acknowledgement; resetting it
      // makes a valid retain-existing decision impossible to submit.
      // The unapplied resolution itself still disables Apply via
      // hasUnreviewedChanges(), until a fresh server review is completed.
      if (currentApplyButton) currentApplyButton.disabled = true;
    }

    function editRow(row, host, options = {}) {
      const current = corrections.get(row.index);
      const editor = make('div', 'bb-review__editor');
      editor.append(make('p', 'hint', 'De correcties worden pas verwerkt wanneer je op “Correcties controleren” klikt.'));
      const grid = make('div', 'bb-review__fields');
      for (const [field, labelText] of fieldDefs) {
        if (options.onlyFields && !options.onlyFields.includes(field)) continue;
        const fieldWrap = make('label', 'bb-review__field');
        fieldWrap.append(make('span', '', labelText));
        const input = field === 'description' ? make('textarea') : make('input');
        if (field === 'description') input.rows = 2;
        else input.type = 'text';
        input.value = current?.fields?.[field] ?? fieldValue(row, field);
        const source = row.provenance?.[field];
        if (source?.source) {
          input.title = 'Bron: ' + source.source + (source.header ? ', kolom ' + source.header : '');
        }
        input.addEventListener('input', () => {
          if (options.metadataIssueId)metadataResolutions.delete(options.metadataIssueId);
          updateCorrection(row.index, field, input.value);
        });
        fieldWrap.append(input);
        if (field === 'easyReading') {
          fieldWrap.append(make('span', 'hint',
            'In deze Excelkolom betekent iedere ingevulde waarde Makkelijk lezen, ook “nee”. Maak de cel leeg voor nee.'));
        }
        grid.append(fieldWrap);
      }
      editor.append(grid);
      host.append(editor);
    }

    // Export the current *unconfirmed* analysis, not the entire school
    // database. No learner or staff IDs, names, PINs or loan history leave
    // the browser. This permits debugging without applying a risky import.
    function diagnosticSnapshot(){
      const plan=stage?.decisions||{};
      const stock=new Map((plan.inventory?.rows||[]).map(item=>[item.index,item]));
      const safeFields=new Set(['title','author','isbn','metadataIsbn',
        'editionIsbn','barcode','ambiguousIdentifier','quantity','pageCount',
        'publishedYear','publisher','language','coverUrl']);
      return {
        version:2,exportedAt:new Date().toISOString(),fileName:stage?.fileName||'',
        status:stage?.status,revision:stage?.revision,
        selectedParts:stage?.syncParts||null,summary:plan.summary||{},
        inventorySummary:plan.inventory?.summary||{},
        rows:(stage?.rows||[]).map(row=>{
          const decision=stock.get(row.index);
          return {
            worksheetRow:row.sourceRowNumber,
            title:row.book?.title||'',author:row.book?.author||'',
            editionIsbn:row.book?.editionIsbn||'',
            rawIsbn:row.identifierAnalysis?.explicit?.raw
              ||row.identifierAnalysis?.legacy?.raw
              ||row.identifierAnalysis?.ambiguous?.raw||'',
            status:row.status,
            issues:(row.issues||[]).map(issue=>({
              code:issue.code,severity:issue.severity,
              reviewLevel:issue.reviewLevel||null,field:issue.field||null,
              ...(safeFields.has(issue.field)?{
                raw:issue.raw??null,excelValue:issue.excelValue??null,
                metadataValue:issue.metadataValue??null,
              }:{}),
              suggestion:issue.suggestion?.canonical||null,
              repair:issue.repair?.canonical||null,
              confirmedTitle:issue.confirmedTitle||null,
              sources:issue.sources||[],
              editionIsbns:issue.editionIsbns||[],
            })),
            sourceEvidence:(row.sourceEvidence||[]).map(source=>({
              source:source.source,editionIsbn:source.editionIsbn,
              title:source.title,author:source.author,
            })),
            inventory:decision?{
              action:decision.action,reason:decision.reason||null,
              blockers:decision.blockers||[],
              existingCopies:decision.existingCopies,
              borrowedCopies:decision.borrowedCopies,
              targetCopies:decision.targetCopies,
              addCopies:decision.addCopies,
              existingIdentitySamples:decision.existingIdentitySamples||[],
              legacyIdentitySamples:decision.legacyIdentitySamples||[],
              correctedSourceIdentitySamples:decision.correctedSourceIdentitySamples||[],
              legacyCandidateCopies:decision.legacyCandidateCopies||0,
            }:null,
          };
        }),
        metadataIssues:(plan.metadata?.issues||[]).map(item=>({
          isbn:item.isbn,field:item.field,reason:item.reason,
          worksheetRows:item.worksheetRows||[],
        })),
      };
    }

    function downloadCurrentDiagnosis(){
      const snapshot=diagnosticSnapshot();
      const file=new Blob([JSON.stringify(snapshot,null,2)],
        {type:'application/json'});
      const url=URL.createObjectURL(file);
      const link=document.createElement('a');
      link.href=url;link.download='boekenbaai-import-diagnose.json';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
    }


    // Four-step guided import. All choices use the existing, validated
    // correction/assignment/metadata endpoints. One book appears only once,
    // irrespective of how many distinct diagnostics refer to it.
    function renderGuidedUnifiedSync(){
      const plan=stage.decisions||{};
      const summary=plan.summary||{};
      const inventory=plan.inventory||{};
      const metadata=plan.metadata||{};
      const assignments=plan.assignments||{};
      const rows=stage.rows||[];
      const rowByNumber=new Map(rows.map(row=>[row.sourceRowNumber,row]));
      const rowByIndex=new Map(rows.map(row=>[row.index,row]));
      const blocked=(inventory.rows||[]).filter(item=>
        item.action==='blocked'&&item.combinedWith===undefined);
      const manualAssignments=(assignments.differences||[]).filter(item=>
        !item.automatic&&!item.previouslyImported);
      const manualMetadata=metadata.issues||[];
      const actionable=plan.actionableSourceIssues||[];
      // Pending loan/class warnings with a server-confirmed safe deferral
      // are tracked in administration, not shown as unanswerable book cards.
      const deferredAssignmentRows=deferredAdministrativeRows(
        assignments.differences||[]);
      const books=new Map();
      const groupFor=(isbn,row)=>{
        const key=isbn||('row:'+row?.index);
        if(!books.has(key))books.set(key,{
          key,isbn:isbn||'',rows:new Map(),stock:[],
          assignments:[],missingAssignments:[],metadata:[],warnings:[],
        });
        const group=books.get(key);
        if(row)group.rows.set(row.index,row);
        return group;
      };
      for(const entry of blocked){
        const row=rowByIndex.get(entry.index);
        const group=groupFor(entry.editionIsbn||'',row);
        group.stock.push(entry);
      }
      // Stock planner reports the ISBN group once; rows combined into
      // that group still require individual candidate selection when they
      // disagree. Include every source row in the ONE combined book card.
      for(const row of rows){
        const isbn=row.book?.editionIsbn;
        const group=isbn?books.get(isbn):null;
        if(group?.stock?.length&&row.status!=='skipped')
          group.rows.set(row.index,row);
      }
      for(const diff of manualAssignments){
        const row=rowByNumber.get(diff.worksheetRow)
          ||(diff.missingFromSnapshot?{
            index:diff.rowIndex,sourceRowNumber:null,missingFromExcel:true,
            book:{title:diff.title,author:diff.author,
              editionIsbn:diff.editionIsbn,barcode:diff.barcode},
          }:null);
        groupFor(diff.editionIsbn||row?.book?.editionIsbn||'',row)
          .assignments.push(diff);
      }
      // An absent physical edition cannot receive an imported loan or
      // location. This is not a pending assignment decision, but the
      // omission must still be visible before a teacher confirms.
      // Missing-stock administration is reported in the final overview
      // (summary.missingStockGroups), not as an unanswerable review card.
      // An actual inventory/identity conflict still creates its own card.

      for(const issue of manualMetadata){
        const row=rowByNumber.get(issue.worksheetRows?.[0]);
        const group=groupFor(issue.isbn||'',row);
        group.metadata.push(issue);
        for(const number of issue.worksheetRows||[]){
          const source=rowByNumber.get(number);
          if(source)group.rows.set(source.index,source);
        }
      }
      for(const item of actionable){
        const row=rowByIndex.get(item.index);
        if(!row)continue;
        // Informative source messages do not create new review cards.
        const exceptions=(item.issues||[]).filter(issue=>
          requiresBookReview(issue,row.index,deferredAssignmentRows));
        if(!exceptions.length)continue;
        const group=groupFor(row.book?.editionIsbn||'',row);
        group.warnings.push(...exceptions);
      }
      const priority=group=>group.stock.length?0
        :group.missingAssignments.length?1
          :group.assignments.length?2:group.metadata.length?3:4;
      const queue=[...books.values()].sort((a,b)=>priority(a)-priority(b)
        ||Math.min(...[...a.rows.values()].map(row=>
          Number.isInteger(row.sourceRowNumber)?row.sourceRowNumber:999999))
          -Math.min(...[...b.rows.values()].map(row=>
            Number.isInteger(row.sourceRowNumber)?row.sourceRowNumber:999999)));
      if(guidedRecheckFocus){
        guidedIndex=resolveGuidedReviewIndex(queue,guidedRecheckFocus,guidedIndex);
        guidedRecheckFocus=null;
        storeGuidedPosition();
      }
      const safeText=value=>value===undefined||value===null||value===''
        ?'Niet ingevuld':String(value);
      const valueText=value=>value&&typeof value==='object'
        ?String(value.name||value.value||JSON.stringify(value)):safeText(value);
      const skippedRows=rows.filter(row=>corrections.get(row.index)?.skip);
      const countSkipped=skippedRows.length;
      const skippedLabels=new Map((stage.skippedRowLabels||[])
        .map(label=>[label.index,label]));
      const unresolvedGroups=unresolvedGuidedGroups(queue,
        assignmentResolutions,metadataResolutions,
        new Set(skippedRows.map(row=>row.index)));
      const hasChanges=hasUnreviewedChanges()||Boolean(stage.draft)
        ||draftSaveInFlight||draftSavePending||Boolean(draftSaveTimer);
      const panel=make('section','bb-guide');
      const top=make('header','bb-guide__top');
      top.append(make('h4','',guidedStep===1?'Analyse afgerond'
        :guidedStep===2?'Boeken controleren':'Import afronden'));
      panel.append(top);
      // One dedicated status element can be updated without re-rendering
      // editor controls or accidentally scheduling another autosave.
      panel.append(make('p','bb-guide__save-state hint'));
      if(guidedStep!==1){
        panel.append(make('p','bb-guide__intro',
          guidedStep===2
            ?'Controleer de voorgestelde gegevens op het fysieke boek en kies per verschil.'
            :'Controleer het overzicht. Er wordt pas iets opgeslagen na je bevestiging.'));
      }
      const stats=make('div','bb-guide__stats');
      for(const [number,label] of [
        [queue.length,'Boeken met aandacht'],
        [summary.newCopies||0,'Nieuwe exemplaren'],
        [summary.proposedLoans||0,'Uitleningen'],
        [summary.metadataFields||0,'Boekvelden'],
      ]){
        const stat=make('div','bb-guide__stat');
        stat.append(make('strong','',String(number)),
          make('span','',label));
        stats.append(stat);
      }
      if(guidedStep===1)panel.append(stats);
      const footer=make('nav','bb-guide__footer');
      footer.setAttribute('aria-label','Navigatie importassistent');
      const addAction=(host,label,handler,primary=false)=>{
        const action=button(label,primary?'btn':'btn btn--secondary');
        action.disabled=Boolean(remotePending||busy);
        action.addEventListener('click',handler);
        host.append(action);
        return action;
      };
      const makeDetail=(label,content)=>{
        const detail=make('details','bb-guide__details');
        detail.append(make('summary','',label),content);
        return detail;
      };
      const recheck=async()=>{
        let reviewSucceeded=false;
        if(draftSaveTimer){clearTimeout(draftSaveTimer);draftSaveTimer=null;}
        // Capture the card BEFORE the server rebuilds its queue. An ISBN
        // correction may change the group key, so the row index is stable.
        const reviewingBook=guidedStep===2?queue[guidedIndex]:null;
        const currentSource=selectGuidedSourceRow(reviewingBook,
          reviewingBook?guidedSelectedRow.get(reviewingBook.key):null);
        const focus=currentSource
          ?{rowIndex:currentSource.index,index:guidedIndex}:null;
        showReviewProgress(null);
        let reviewingPollBusy=false;
        const reviewingPoll=setInterval(async()=>{
          if(reviewingPollBusy||!reviewProgress.isConnected)return;
          reviewingPollBusy=true;
          try{
            const active=(await request(rootPath+'/active')).stage;
            if(active?.id===stage?.id&&active?.progress)
              showReviewProgress(active.progress);
          }catch{
            // A temporary polling error must never interrupt the review.
          }finally{reviewingPollBusy=false;}
        },900);
        try{
        await run(async()=>{
          const response=await request(rootPath+'/'+encodeURIComponent(stage.id)+'/review',{
            revision:stage.revision,acceptWarnings:warningsAccepted,
            corrections:[...corrections.values()],
            inventoryResolutions:[...inventoryResolutions.values()],
            assignmentResolutions:[...assignmentResolutions.values()],
            metadataResolutions:[...metadataResolutions.values()],
          });
          // Apply the focus only after a successful server review. Failed
          // requests leave the existing stage, draft, and place untouched.
          guidedRecheckFocus=focus;
          rememberResponse(response,true);
          reviewSucceeded=true;
          const current=response.decisions?.summary||{};
          if(current.readyToApply){
            guidedStep=3;
            guidedRecheckFocus=null;
          }else{
            guidedStep=2;
          }
          storeGuidedPosition();
          const reconciled=Number(response.reconciledAssignmentChoices)||0;
          const revoked=Number(response.invalidatedRememberedChoices)||0;
          setNotice(revoked
            ?revoked+' eerder onthouden boekkeuze(s) zijn niet opnieuw toegepast, '
              +'omdat de bibliotheek inmiddels is gewijzigd. Je recentere '
              +'boekgegevens zijn behouden. Controleer het nieuwe overzicht.'
            :reconciled
            ?'Je boekcorrecties zijn opgeslagen. '+reconciled
              +' verouderde keuze(s) voor uitlening of locatie zijn veilig '
              +'opnieuw beoordeeld. Controleer eventuele openstaande '
              +'administratieve punten in het eindoverzicht.'
            :current.readyToApply
              ?'Alle controles zijn afgerond. Bekijk de eindcontrole.'
              :'De keuzes zijn opgeslagen en opnieuw gecontroleerd. '
                +'Je kunt verdergaan bij het boek waar je gebleven was.');
        },'De keuzes worden opgeslagen en veilig opnieuw berekend…');
        }finally{
          clearInterval(reviewingPoll);
          reviewProgress.hidden=true;
        }
        return reviewSucceeded;
      };
      const explain=(host,code)=>{
        const text=reasonNames[code]||importErrorText[code]
          ||issueNames[code]||String(code||'Controle nodig');
        host.append(make('p','bb-guide__reason',text));
      };
      const makeLabeled=(label,value)=>{
        const part=make('div','bb-guide__value');
        part.append(make('span','bb-guide__eyebrow',label),
          make('strong','',valueText(value)));
        return part;
      };
      const finish=()=>{
        if(summary.missingStockGroups&&!guidedMissingAcknowledged){
          setNotice('Bekijk eerst welke boeken niet zijn meegenomen.');
          return;
        }
        if(!summary.readyToApply||hasUnreviewedChanges()){
          setNotice('Controleer eerst de openstaande keuzes opnieuw.');
          return;
        }
        const desc=(summary.newCopies||0)+' nieuwe exemplaren, '
          +(summary.proposedLoans||0)+' uitleningen, '
          +(summary.proposedLocations||0)+' vaste locaties en '
          +(summary.metadataFields||0)+' boekvelden.';
        if(!window.confirm('De definitieve import verwerkt '+desc
          +' Overgeslagen Excelrijen worden niet geïmporteerd. Doorgaan?'))return;
        run(async()=>{
          const response=await request(rootPath+'/'+encodeURIComponent(stage.id)+'/apply',{
            revision:stage.revision,confirm:true,
          });
          rememberResponse(response);
          void refreshEnrichmentStatus();void refreshBrave();
          void refreshDeferred();
        },'De definitieve wijzigingen worden opgeslagen…');
      };

      if(guidedStep===1){
        const auto=(metadata.automaticDecisions||[]).length
          +(assignments.differences||[]).filter(item=>item.automatic).length;
        const autoNote=make('p','bb-guide__auto-note',
          auto+' besluiten automatisch beoordeeld. '
          +'Bestaande exemplaren en uitleningen blijven beschermd.');
        panel.append(autoNote);
        if(summary.missingStockGroups){
          const omitted=make('div','bb-guide__attention');
          omitted.append(make('strong','',
            (summary.missingStockGroups||0)
            +' boeken ontbreken in de collectie voor uitleen- of locatiegegevens'));
          omitted.append(make('p','',
            'Deze registraties zijn niet opgenomen in de voorgestelde '
            +'wijzigingen. Je ziet ze bij het controleren en in het '
            +'eindoverzicht.'));
          panel.append(omitted);
        }
        if(queue.length){
          panel.append(make('p','bb-guide__compact-note',
            (summary.pending||0)+' open controlepunten, samengevoegd per boek. '
            +'Je krijgt alleen vragen die Boekenbaai niet veilig zelf kan afhandelen.'));
        }else panel.append(make('p','bb-guide__success',
          'Er zijn geen verplichte boekcontroles.'));
        addAction(footer,'Diagnoseverslag downloaden',downloadCurrentDiagnosis);
        addAction(footer,queue.length?'Begin met controleren':'Bekijk eindcontrole',
          ()=>setGuidedStep(queue.length?2:3,0),true);
      }else if(guidedStep===2){
        if(!queue.length){
          panel.append(make('p','bb-guide__success',
            'Er zijn geen openstaande controles.'));
          addAction(footer,'Naar eindcontrole',()=>setGuidedStep(3,0),true);
        }else{
          guidedIndex=resolveGuidedReviewIndex(queue,null,guidedIndex);
          const group=queue[guidedIndex];
          const groupRows=[...group.rows.values()]
            .sort((a,b)=>a.sourceRowNumber-b.sourceRowNumber);
          const source=selectGuidedSourceRow(group,
            guidedSelectedRow.get(group.key));
          const book=source?.book||{};
          const progressBar=make('div','bb-guide__meter');
          progressBar.setAttribute('role','progressbar');
          progressBar.setAttribute('aria-valuemin','0');
          progressBar.setAttribute('aria-valuemax',String(queue.length));
          progressBar.setAttribute('aria-valuenow',String(guidedIndex+1));
          const progressFill=make('div','bb-guide__meter-fill');
          progressFill.style.width=((guidedIndex+1)/queue.length*100)+'%';
          progressBar.append(progressFill);panel.append(progressBar);
          panel.append(make('p','bb-guide__counter',
            'Boek '+(guidedIndex+1)+' van '+queue.length
            +(source?.missingFromExcel
              ?' · Dit boek ontbreekt in de nieuwe Excel'
              :' · Excelrij '+safeText(source?.sourceRowNumber))));
          const card=make('article','bb-guide__book');
          card.dataset.reviewRowKey='wizard:'+group.key;
          const bookhead=make('div','bb-guide__bookhead');
          const cover=make('div','bb-guide__cover');
          const candidate=source?.matchSuggestions?.[0];
          const coverUrl=book.coverUrl||candidate?.coverUrl||'';
          if(typeof coverUrl==='string'
            &&/^https:\/\/[^\s"'<>]+$/i.test(coverUrl)){
            const img=make('img');img.src=coverUrl;
            img.alt='Omslag van '+safeText(book.title);
            img.referrerPolicy='no-referrer';img.loading='lazy';
            img.addEventListener('error',()=>{
              img.remove();
              cover.append(make('span','hint','Omslag niet beschikbaar'));
            },{once:true});
            cover.append(img);
          }else cover.append(make('span','','B'));
          const identity=make('div','bb-guide__bookinfo');
          identity.append(make('span','bb-guide__eyebrow','TE CONTROLEREN'),
            make('h5','',safeText(book.title)),
            make('p','',safeText(book.author)),
            make('span','bb-guide__isbn',
              book.editionIsbn?'ISBN '+book.editionIsbn:
                'ISBN ontbreekt of is ongeldig'));
          bookhead.append(cover,identity);card.append(bookhead);
          // Material ISBN disagreements are shown next to the book, not
          // buried in a long list of technical source warnings.
          const visibleIdentityChecks=new Set();
          for(const relatedRow of groupRows){
            for(const issue of relatedRow.issues||[]){
              if(!['metadata_author_conflict','metadata_title_conflict']
                .includes(issue.code))continue;
              const field=issue.code==='metadata_author_conflict'
                ?'auteur':'titel';
              const confirmed=issue.confirmedAuthor||issue.confirmedTitle||'';
              const key=field+':'+confirmed;
              if(visibleIdentityChecks.has(key))continue;
              visibleIdentityChecks.add(key);
              const alert=make('div','bb-guide__identity-conflict');
              alert.append(make('strong','',
                'Controleer de '+field+' bij dit ISBN'));
              alert.append(make('p','',
                'In Excel: '+safeText(field==='auteur'
                  ?relatedRow.book?.author:relatedRow.book?.title)));
              if(confirmed)
                alert.append(make('p','',
                  'Onafhankelijke ISBN-bronnen: '+confirmed));
              if(issue.sources?.length)
                alert.append(make('small','',
                  'Bronnen: '+issue.sources.join(', ')));
              alert.append(make('p','',
                'Controleer welke titel of auteur op het fysieke boek staat. '
                +'De keuze geldt voor de bijbehorende boekgegevens; '
                +'bestaande exemplaren en uitleningen worden niet gewijzigd.'));
              // A verified title conflict must offer the actual suggested
              // title. A generic stock approval is not a title correction.
              if(confirmed&&relatedRow.index!==undefined){
                const changedField=field==='titel'?'title':'author';
                const label=field==='titel'?'titel':'auteur';
                const actions=make('div','bb-guide__actions');
                addAction(actions,'Op mijn boek staat deze '+label+': '+confirmed,()=>{
                  updateCorrection(relatedRow.index,changedField,confirmed);
                  void recheck();
                },true);
                addAction(actions,'De '+label+' uit Excel klopt',()=>{
                  updateCorrection(relatedRow.index,changedField,
                    relatedRow.book?.[changedField]||'');
                  void recheck();
                });
                alert.append(actions);
              }
              card.append(alert);
            }
          }

          if(group.stock.length){
            const check=make('section','bb-guide__check');
            check.append(make('h5','','1. Boek en voorraad'));
            const first=group.stock[0];
            explain(check,first.reason);
            if(groupRows.length>1){
              const rowChoices=make('div','bb-guide__row-choices');
              rowChoices.append(make('span','bb-guide__eyebrow',
                'Excelrijen bij dit ISBN: kies welke je controleert'));
              const buttons=make('div','bb-guide__actions');
              for(const row of groupRows){
                const change=button('Rij '+row.sourceRowNumber
                  +' · '+safeText(row.book?.title).slice(0,55),
                  'btn btn--secondary');
                change.setAttribute('aria-pressed',String(source?.index===row.index));
                change.addEventListener('click',()=>{
                  guidedSelectedRow.set(group.key,row.index);
                  openEditor=null;render();
                });
                buttons.append(change);
              }
              rowChoices.append(buttons);check.append(rowChoices);
            }
            // A record without an ISBN may be a possible match, but it
            // is not a selectable edition. Do not display it as another
            // edition in the comparison.
            const allSuggestions=source?.matchSuggestions||[];
            const suggestedRepair=source?.issues?.find(issue=>
              issue.code==='isbn_repair_suggested'
              &&issue.suggestion?.canonical)?.suggestion?.canonical;
            if(suggestedRepair&&!source.book?.editionIsbn){
              const proposal=make('div','bb-guide__identity-conflict');
              proposal.append(make('strong','',
                'Dit ISBN uit Excel is ongeldig. Mogelijke correctie: '
                +suggestedRepair));
              proposal.append(make('p','',
                'Dit nummer is een voorstel op basis van het ingevoerde nummer, '
                +'geen bevestigde editie. Vergelijk het eerst met het ISBN '
                +'op het fysieke boek.'));
              const apply=addAction(proposal,'ISBN op mijn boek is '
                +suggestedRepair,()=>{
                  updateCorrection(source.index,'editionIsbn',suggestedRepair);
                  void recheck();
                });
              apply.classList.add('bb-guide__correct-isbn');
              check.append(proposal);
            }
            const suggestions=allSuggestions.filter(option=>
              typeof option.editionIsbn==='string'
              &&/^97[89][0-9]{10}$/.test(option.editionIsbn));
            if(!source?.book?.editionIsbn){
              const raw=source?.identifierAnalysis?.explicit?.raw
                ||source?.identifierAnalysis?.legacy?.raw
                ||source?.identifierAnalysis?.ambiguous?.raw||'';
              const identifierHint=make('p','bb-guide__count-note',
                raw?'In Excel staat '+raw+'. Dit is nog geen bevestigd ISBN '
                  +'van deze editie.'
                  :'In Excel ontbreekt een herkenbaar ISBN.');
              check.append(identifierHint);
            }
            if(first.reason==='possible_existing_book_without_isbn'){
              const legacy=make('div','bb-guide__identity-conflict');
              legacy.append(make('strong','',
                'Er bestaat mogelijk al een exemplaar zonder ISBN'));
              legacy.append(make('p','',
                'Dit kan hetzelfde fysieke boek zijn. Boekenbaai voegt '
                +'geen tweede exemplaar toe zolang dit niet zeker is. '
                +'De bestaande uitleningen blijven behouden.'));
              if(first.legacyCandidateCopies)
                legacy.append(make('p','hint',
                  'Mogelijke bestaande exemplaren: '
                  +first.legacyCandidateCopies+'.'));
              legacy.append(make('p','',
                'Heb je het ISBN van het fysieke boek al gecontroleerd? '
                +'Voeg dat ISBN dan eerst toe aan het bestaande boek '
                +'via Boeken beheren en controleer daarna deze import opnieuw. '
                +'Kun je dat nu niet vaststellen, kies dan '
                +'“Dit boek later controleren”.'));
              check.append(legacy);
            }
            if(suggestions.length){
              const compare=make('div','bb-guide__compare');
              const raw=source.identifierAnalysis?.explicit?.raw
                ||source.identifierAnalysis?.legacy?.raw
                ||source.identifierAnalysis?.ambiguous?.raw
                ||source.book?.editionIsbn||'';
              compare.append(makeLabeled('In Excel',
                (book.title||'')+' · '+(raw||'Geen geldig ISBN')));
              const proposed=suggestions[0];
              compare.append(makeLabeled(proposed.origin==='existing'
                ?'Gevonden in Boekenbaai':'Online gevonden',
                proposed.title+' · Auteur: '+safeText(proposed.author)
                  +' · ISBN '+(proposed.editionIsbn||'ontbreekt')));
              check.append(compare);
              if(proposed.sources?.length)
                check.append(make('p','bb-guide__candidate-sources',
                  'Gevonden via '+proposed.sources.join(' en ')));
              if(proposed.identityWarning)
                check.append(make('p','bb-guide__attention',
                  'Let op: deze kandidaat heeft een afwijkende titel of '
                  +'auteur. Controleer beide op het fysieke boek voordat '
                  +'je deze editie kiest.'));
              if(proposed.unverifiedTitle)
                check.append(make('p','bb-guide__reason',
                  'Bij deze online kandidaat is de titel nog niet '
                  +'onafhankelijk per ISBN bevestigd.'));
              const notice=make('p','hint',
                'Controleer of de voorgestelde editie daadwerkelijk overeenkomt '
                +'met het boek dat op school staat.');
              check.append(notice);
              const choose=(candidate)=>{
                if(!candidate.editionIsbn)return;
                if(selectCandidateForRow(source,candidate))void recheck();
              };
              const alternatives=suggestions.slice(1).filter(option=>
                option.editionIsbn!==proposed.editionIsbn);
              const editionCard=(option,selected=false)=>{
                const alt=make('article','bb-guide__alternative');
                const cover=make('div','bb-guide__edition-cover');
                if(option.coverUrl&&/^https:\/\/[^\s"'<>]+$/i.test(option.coverUrl)){
                  const img=make('img');
                  img.src=option.coverUrl;
                  img.alt='Omslag van ISBN '+option.editionIsbn;
                  img.loading='lazy';img.referrerPolicy='no-referrer';
                  img.addEventListener('error',()=>{
                    img.remove();
                    cover.append(make('span','hint',
                      'Geen betrouwbare omslag beschikbaar'));
                  },{once:true});
                  cover.append(img);
                }else cover.append(make('span','hint','Geen betrouwbare omslag'));
                alt.append(cover,make('strong','',safeText(option.title)));
                for(const [label,value] of [
                  ['Auteur',option.author],['ISBN',option.editionIsbn],
                  ['Uitgever',option.publisher],['Jaar',option.publishedYear],
                  ['Uitvoering',option.format],['Pagina’s',option.pageCount]]){
                  if(!value)continue;
                  const line=make('p','bb-guide__edition-fact');
                  line.append(make('strong','',label+': '),
                    make('span','',String(value)));alt.append(line);
                }
                if(option.sources?.length)
                  alt.append(make('small','hint',
                    'Bronnen: '+option.sources.join(', ')));
                if(option.unverifiedTitle)
                  alt.append(make('p','bb-guide__attention',
                    'De titel is niet onafhankelijk voor dit ISBN bevestigd.'));
                if(option.editionIsbn)
                  addAction(alt,selected?'Ja, dit is mijn boek'
                    :'Deze editie kiezen',()=>choose(option),selected);
                return alt;
              };
              if(alternatives.length){
                check.append(make('h5','','Vergelijk de edities'));
                {
                  const list=make('div','bb-guide__alternatives bb-guide__edition-grid');
                  list.append(editionCard(proposed,true));
                  for(const option of alternatives)list.append(editionCard(option));
                  check.append(list);
                }
              }else{
                addAction(check,'Dit is het juiste boek',()=>choose(proposed),true);
                const facts=[['Uitgever',proposed.publisher],
                  ['Jaar',proposed.publishedYear],
                  ['Uitvoering',proposed.format],
                  ['Pagina’s',proposed.pageCount]].filter(([,value])=>value);
                if(facts.length)check.append(make('p','hint',
                  facts.map(([name,value])=>name+': '+value).join(' · ')));
              }
            }else if(allSuggestions.length){
              check.append(make('p','bb-guide__attention',
                'Er is een mogelijke bestaande match zonder geldig ISBN. '
                +'Deze kan niet veilig als editie worden gekozen. '
                +'Controleer het ISBN op het fysieke boek of corrigeer '
                +'de bestaande registratie voordat je deze importeert.'));
            }
            for(const entry of group.stock){
              if(entry.existingCopies||entry.targetCopies)
                check.append(make('p','bb-guide__count-note',
                  'Bestaand: '+(entry.existingCopies||0)
                  +' · Volgens Excel: '+(entry.targetCopies||0)
                  +' · Uitgeleend: '+(entry.borrowedCopies||0)));
              for(const existing of (entry.existingIdentitySamples||[])
                .concat(entry.legacyIdentitySamples||[])
                .concat(entry.correctedSourceIdentitySamples||[]).slice(0,3))
                check.append(make('p','hint','Bestaand boek: '
                  +existing.title+' · '+existing.author));
            }
            const actions=make('div','bb-guide__actions');
            addAction(actions,openEditor===source?.index
              ?'Correctie sluiten':'Zelf corrigeren',()=>{
                openEditor=openEditor===source?.index?null:source?.index;
                render();
              });
            const skipped=group.rows.size>0&&[...group.rows.keys()].every(index=>
              corrections.get(index)?.skip);
            addAction(actions,skipped?'Overslaan ongedaan maken'
              :'Dit boek later controleren',()=>{
                const next=!skipped;
                if(next&&!window.confirm('Dit boek wordt voorlopig NIET '
                  +'geïmporteerd. Bestaande boeken en uitleningen blijven '
                  +'ongewijzigd. Het blijft wel in je Excel staan. Doorgaan?'))return;
                for(const index of group.rows.keys())
                  toggleSkippedRow(corrections,skippedEdits,index,next);
                warningsAccepted=false;
                if(currentApplyButton)currentApplyButton.disabled=true;
                // Save the skip as a draft and continue immediately.
                // The server recalculates the final queue only once when
                // the teacher explicitly asks to review all choices.
                scheduleGuidedDraftSave();
                if(guidedIndex<queue.length-1)guidedIndex++;
                storeGuidedPosition();
                render();
              });
            check.append(actions);
            if(openEditor===source?.index&&source)
              editRow(source,check,{onlyFields:[
                'title','author','editionIsbn','barcode','quantity',
              ]});
            if(skipped)check.append(make('p','bb-guide__selected',
              'Dit boek wordt bij deze import overgeslagen. '
              +'De oorspronkelijke Excelgegevens blijven beschikbaar.'));
            card.append(check);
          }

          if(group.missingAssignments.length){
            const missingSection=make('section','bb-guide__check');
            missingSection.append(make('h5','',
              'Niet overgenomen: uitlening of vaste locatie'));
            missingSection.append(make('p','bb-guide__attention',
              'Boekenbaai kan deze registratie niet uitvoeren omdat '
              +'het bijbehorende fysieke boek nog niet in de '
              +'geselecteerde collectie voorkomt. Er wordt niets '
              +'uitgeleend of verplaatst. Voeg het juiste boek eerst '
              +'toe en synchroniseer de administratie daarna opnieuw.'));
            for(const missing of group.missingAssignments)
              missingSection.append(make('p','bb-guide__count-note',
                safeText(missing.title)+' · ISBN '
                +safeText(missing.editionIsbn)
                +' · '+(missing.copies||0)+' exemplaar/exemplaren'
                +' · Excelrij(en) '+(missing.rows||[]).join(', ')));
            card.append(missingSection);
          }
          if(group.assignments.length){
            const section=make('section','bb-guide__check');
            section.append(make('h5','','2. Uitleningen en vaste locaties'));
            for(const diff of group.assignments){
              const entry=make('div','bb-guide__choice');
              entry.append(make('strong','',diff.kind==='loan'?'Uitlening'
                :diff.kind==='location'?'Vaste locatie'
                :diff.kind==='class_context'?'Klasvermelding'
                :'Administratieve koppeling'));
              if(diff.reason)explain(entry,diff.reason);
              if(diff.missingFromSnapshot)
                entry.append(make('p','bb-guide__attention',
                  'Dit boek staat nog als uitgeleend, maar komt niet '
                  +'meer voor in je volledige actuele Excel-uitleenlijst. '
                  +'Controleer of dit boek werkelijk is teruggebracht '
                  +'of dat de eerdere registratie onjuist was.'));
              const compare=make('div','bb-guide__compare');
              if(diff.kind==='issue'){
                const context=[];
                if(diff.excelFixedLocation)
                  context.push('Vaste locatie: '+diff.excelFixedLocation);
                if(diff.excelStudent)
                  context.push('Leerling: '+diff.excelStudent);
                if(diff.excelClass)
                  context.push('Klas: '+diff.excelClass);
                entry.append(make('p','bb-guide__reason',
                  'De uitlening of vaste locatie kan nog niet worden '
                  +'gekoppeld. De bestaande registratie blijft behouden.'));
                if(context.length)entry.append(make('p','bb-guide__count-note',
                  'In Excel: '+context.join(' · ')));
                if(diff.sourceIssues?.length)
                  entry.append(make('p','hint',
                    'Te controleren brongegevens: '
                      +diff.sourceIssues.map(code=>
                        reasonNames[code]||issueNames[code]||code).join('; ')));
              }else{
                const before=diff.kind==='loan'
                  ?diff.before?.name||'Niet uitgeleend'
                  :diff.before||'Geen vaste locatie';
                const after=diff.kind==='loan'
                  ?diff.after?.name||'Geen nieuwe uitlening'
                  :diff.kind==='class_context'?'Klas '+safeText(diff.className)
                    :diff.after||'Geen vaste locatie';
                compare.append(makeLabeled('Boekenbaai',before),
                  makeLabeled('Excel',after));
                entry.append(compare);
              }
              const options=make('div','bb-guide__actions');
              const selected=assignmentResolutions.get(diff.id)?.action
                ||diff.choice||'pending';
              const action=(label,value,primary=false)=>{
                const control=addAction(options,
                  selected===value?'✓ '+label:label,()=>{
                    if(value==='pending')assignmentResolutions.delete(diff.id);
                    else assignmentResolutions.set(diff.id,{
                      id:diff.id,action:value});
                    render();
                  },primary);
                control.setAttribute('aria-pressed',String(selected===value));
              };
              if(diff.kind==='class_context'){
                action('Vaste plek in klas','class_fixed');
                if(diff.classId&&!diff.hasExplicitLoan)
                  action('Uitgeleend aan klas','class_loan');
                action('Niet van toepassing','keep');
              }else if(diff.kind!=='issue'&&!diff.reason){
                action('Excel overnemen','apply',true);
                action('Bestaande behouden','keep');
              }else action('Bestaande behouden','keep');
              action('Later controleren','later');
              entry.append(options);section.append(entry);
            }
            card.append(section);
          }
          // The title/author identity choice above also resolves the
          // matching metadata issue. Never ask the same question twice.
          const pendingMetadata=group.metadata.filter(issue=>
            !(issue.reason==='source_row_requires_review'
              &&['title','author'].includes(issue.field)
              &&groupRows.some(row=>(row.issues||[]).some(identity=>
                identity.code===(issue.field==='title'
                  ?'metadata_title_conflict':'metadata_author_conflict')
                &&Boolean(identity.confirmedTitle||identity.confirmedAuthor)))));
          if(pendingMetadata.length){
            const section=make('section','bb-guide__check');
            section.append(make('h5','','3. Boekgegevens'));
            for(const issue of pendingMetadata){
              const label=fieldDefs.find(([name])=>name===issue.field)?.[1]
                ||issue.field;
              const entry=make('div','bb-guide__choice');
              entry.append(make('strong','',label));
              if(issue.reason==='source_row_requires_review')
                entry.append(make('p','bb-guide__reason',
                  'Dit boek heeft nog een niet-opgelost verschil in '+label
                  +'. Als je hierboven de juiste titel of auteur kiest, '
                  +'wordt dit punt opnieuw beoordeeld.'));
              else explain(entry,issue.reason);
              const compare=make('div','bb-guide__compare');
              compare.append(makeLabeled('Excel',source
                ?fieldValue(source,issue.field==='manualThemes'?'themes'
                  :issue.field==='suitableForExamList'?'examMaterial'
                    :issue.field):''),
                makeLabeled('Huidige gegevens',
                  'Bestaande waarde veilig behouden'));
              entry.append(compare);
              const options=make('div','bb-guide__actions');
              const keep=metadataResolutions.get(issue.id)?.action==='keep';
              const retain=addAction(options,keep?'✓ Huidige waarde behouden'
                :'Huidige waarde behouden',()=>{
                  metadataResolutions.set(issue.id,{
                    id:issue.id,action:'keep'});render();
                });
              retain.setAttribute('aria-pressed',String(keep));
              entry.append(options);
              const editField=issue.field==='manualThemes'?'themes'
                :issue.field==='suitableForExamList'?'examMaterial'
                :issue.field;
              const editors=make('div','bb-guide__row-choices');
              const affected=issue.worksheetRows||[];
              for(const worksheetRow of affected){
                const sourceRow=rowByNumber.get(worksheetRow);
                if(!sourceRow)continue;
                const edit=button('Excelrij '+worksheetRow
                  +(openEditor===sourceRow.index?' sluiten':' corrigeren'),
                  'btn btn--secondary');
                edit.disabled=Boolean(remotePending||busy);
                edit.addEventListener('click',()=>{
                  openEditor=openEditor===sourceRow.index?null:sourceRow.index;
                  render();
                });
                editors.append(edit);
                if(openEditor===sourceRow.index)
                  editRow(sourceRow,editors,{
                    onlyFields:[editField],metadataIssueId:issue.id,
                  });
              }
              entry.append(editors);
              section.append(entry);
            }
            card.append(section);
          }
          if(group.warnings.length){
            const detailContent=make('div','bb-guide__warnings');
            for(const issue of group.warnings)
              explain(detailContent,issue.code);
            card.append(makeDetail(group.warnings.length
              +' bronmelding(en) bij dit boek',detailContent));
            if(group.warnings.some(issue=>issue.severity==='warning')){
              const consent=make('label','bb-guide__accept');
              const checkbox=make('input');checkbox.type='checkbox';
              checkbox.checked=warningsAccepted;
              checkbox.addEventListener('change',()=>{
                warningsAccepted=checkbox.checked;render();
              });
              consent.append(checkbox,make('span','',
                'Ik heb de bronwaarschuwingen gelezen.'));
              card.append(consent);
            }
          }
          if([...group.rows.keys()].some(index=>
            corrections.has(index))
            ||group.assignments.some(diff=>
              assignmentResolutions.has(diff.id))
            ||group.metadata.some(issue=>
              metadataResolutions.has(issue.id)))
            card.append(make('p','bb-guide__selected',
              'Je keuze is klaar voor hercontrole. Er is nog niets '
              +'definitief gewijzigd.'));
          panel.append(card);
          const nav=make('div','bb-guide__navigation');
          const previous=addAction(nav,'Vorig boek',()=>{
            setGuidedStep(2,guidedIndex-1);
          });
          previous.disabled=guidedIndex===0||Boolean(remotePending||busy);
          if(guidedIndex+1<queue.length)
            addAction(nav,'Volgend boek',()=>{
              setGuidedStep(2,guidedIndex+1);
            },true);
          else addAction(nav,'Keuzes opslaan en opnieuw controleren',
            async()=>{
              if(await recheck())setGuidedStep(3);
            },true);
          panel.append(nav);
          addAction(footer,'Keuzes nu controleren',recheck);
          addAction(footer,'Naar eindoverzicht',()=>setGuidedStep(3));
        }
      }else{
        const pending=summary.pending||0;
        const note=make('div','bb-guide__summary-card');
        note.append(make('strong','',pending
          ?pending+' onopgeloste punten':'De gecontroleerde import staat klaar'));
        note.append(make('p','',pending
          ?'Je eerdere keuzes zijn in het concept bewaard. Hieronder staat '
            +'welke controles nog niet zijn opgelost. Open alleen die controles '
            +'of bereken je laatst gekozen besluiten opnieuw.'
          :'Deze aantallen zijn opnieuw door de server berekend. '
            +'Bij het bevestigen worden bestaande gegevens beschermd.'));
        panel.append(note);
        const details=make('div','bb-guide__overview');
        for(const [label,count] of [
          ['Nieuwe exemplaren',summary.newCopies||0],
          ['Uitleningen aanpassen',summary.proposedLoans||0],
          ['Vaste locaties',summary.proposedLocations||0],
          ['Boekvelden',summary.metadataFields||0],
          ['Overgeslagen Excelrijen',countSkipped],
          ['Openstaande controlepunten',pending],
          ['Niet overgenomen boeken',summary.missingStockGroups||0],
          ['Niet overgenomen exemplaren',summary.missingStockCopies||0],
        ]){
          const line=make('div','bb-guide__overview-line');
          line.append(make('span','',label),make('strong','',String(count)));
          details.append(line);
        }
        panel.append(details);
        if(pending){
          const nextSteps=make('section','bb-guide__next-steps');
          nextSteps.append(make('h5','','Welke controles staan nog open?'));
          const types=[
            [summary.blockedStock||0,'ISBN of voorraad'],
            [summary.pendingAssignments||0,'Uitlening of vaste locatie'],
            [summary.pendingMetadata||0,'Boekgegevens'],
          ].filter(([count])=>count>0);
          if(types.length)
            nextSteps.append(make('p','bb-guide__pending-explanation',
              types.map(([count,label])=>count+' × '+label).join(' · ')
              +'. Dit zijn openstaande beslissingen, niet de boeken die je al hebt bekeken.'));
          if(unresolvedGroups.length){
            const list=make('div','bb-guide__pending-list');
            for(const item of unresolvedGroups){
              const entry=make('div','bb-guide__pending-item');
              const summary=make('div','bb-guide__pending-item-info');
              summary.append(make('strong','',item.title));
              summary.append(make('span','',
                item.reasons.join(' · ')
                +(item.worksheetRows.length
                  ?' · Excelrij '+item.worksheetRows.join(', '):'')));
              entry.append(summary);
              addAction(entry,'Open deze controle',()=>{
                setGuidedStep(2,item.index);
                results.querySelector('.bb-guide__book')
                  ?.scrollIntoView({behavior:'smooth',block:'start'});
              });
              list.append(entry);
            }
            nextSteps.append(list);
          }else{
            nextSteps.append(make('p','bb-guide__pending-explanation',
              'De openstaande keuzes zijn mogelijk al als concept geselecteerd, '
              +'maar nog niet opnieuw door de server berekend. '
              +'Klik op “Keuzes opnieuw controleren”.'));
          }
          panel.append(nextSteps);
        }
        if(skippedRows.length){
          const skippedList=make('div','bb-guide__skipped-list');
          skippedList.append(make('p','hint',
            'Deze Excelrijen worden niet geïmporteerd. '
            +'Ze zijn niet hetzelfde als afgeronde boekcontroles. '
            +'Je kunt een rij opnieuw meenemen zonder opnieuw te uploaden.'));
          for(const row of skippedRows){
            const entry=make('div','bb-guide__pending-item');
            const info=make('div','bb-guide__pending-item-info');
            const original=skippedLabels.get(row.index);
            info.append(make('strong','',row.book?.title||original?.title
              ||'Titel ontbreekt in de importgegevens'));
            const worksheetRow=original?.sourceRowNumber||row.sourceRowNumber;
            info.append(make('span','',Number.isInteger(worksheetRow)
              ?'Excelrij '+worksheetRow:'Excelrij onbekend'));
            entry.append(info);
            addAction(entry,'Rij opnieuw meenemen',()=>{
              if(!window.confirm('Deze Excelrij wordt opnieuw ter controle '
                +'aangeboden. Er wordt nog niets definitief geïmporteerd. Doorgaan?'))return;
              toggleSkippedRow(corrections,skippedEdits,row.index,false);
              warningsAccepted=false;
              if(currentApplyButton)currentApplyButton.disabled=true;
              scheduleGuidedDraftSave();
              render();
            });
            skippedList.append(entry);
          }
          panel.append(makeDetail('Bekijk de '+skippedRows.length
            +' overgeslagen Excelrijen',skippedList));
        }
        if(summary.missingStockGroups){
          const omitted=make('div','bb-guide__attention');
          omitted.append(make('strong','',
            (summary.missingStockGroups||0)
              +' ontbrekende boeken worden niet bijgewerkt.'));
          omitted.append(make('p','',
            'De bijbehorende Exceluitleningen en vaste locaties zijn '
            +'overgeslagen omdat de fysieke exemplaren ontbreken. '
            +'Je kunt deze later opnieuw synchroniseren.'));
          const acknowledgement=make('label','bb-guide__accept');
          const control=make('input');control.type='checkbox';
          control.checked=guidedMissingAcknowledged;
          control.addEventListener('change',()=>{
            guidedMissingAcknowledged=control.checked;render();
          });
          acknowledgement.append(control,make('span','',
            'Ik heb gezien welke ontbrekende boeken niet worden meegenomen.'));
          omitted.append(acknowledgement);
          panel.append(omitted);
        }
        if(hasChanges)
          panel.append(make('p','bb-guide__attention',
            'Je laatste keuzes zijn als concept opgeslagen, maar nog niet '
            +'opnieuw berekend. Klik op “Keuzes opnieuw controleren”. '
            +'Dit voert de import nog niet definitief uit.'));
        // Only issues actually presented for book review require a
        // source-warning acknowledgement. Deferred administration is
        // separately explained in the final overview.
        const sourceWarnings=countUnresolvedBookWarnings(
          actionable,deferredAssignmentRows);
        if(sourceWarnings){
          const accept=make('label','bb-guide__accept');
          const checkbox=make('input');checkbox.type='checkbox';
          checkbox.checked=warningsAccepted;
          checkbox.addEventListener('change',()=>{
            warningsAccepted=checkbox.checked;
            render();
          });
          accept.append(checkbox,make('span','',
            'Ik heb de '+sourceWarnings
            +' relevante bronmeldingen gecontroleerd.'));
          panel.append(accept);
        }
        const auditing=make('div','bb-guide__audit');
        const auto=(metadata.automaticDecisions||[]);
        const auditList=make('div','bb-guide__audit-list');
        for(const item of auto.slice(0,guidedShowDetails?auto.length:12)){
          const line=make('div','bb-guide__audit-row');
          line.append(make('strong','',item.title||item.isbn),
            make('span','',item.field+' · '
              +(item.action==='keep'?'Bestaande behouden':'Wijziging voorgesteld')));
          const choices=make('div','bb-guide__audit-actions');
          const selected=metadataResolutions.get(item.id)?.action;
          const keep=addAction(choices,selected==='keep'
            ?'✓ Behouden':'Behouden',()=>{
              if(selected==='keep')metadataResolutions.delete(item.id);
              else metadataResolutions.set(item.id,{
                id:item.id,action:'keep'});
              render();
            });
          keep.setAttribute('aria-pressed',String(selected==='keep'));
          if(item.canUseExcel&&item.excel!==null)
            addAction(choices,'Excel gebruiken',()=>{
              metadataResolutions.set(item.id,{
                id:item.id,action:'excel'});render();
            });
          line.append(choices);
          // A safely preserved invalid Excel field (for example a text
          // instead of a page count) remains editable. The old review UI
          // permitted that even if the planner deliberately emitted no
          // actionable metadata issue for the field.
          const worksheetRows=Array.isArray(item.worksheetRows)
            ?item.worksheetRows:[];
          const editableField=item.field==='manualThemes'?'themes'
            :item.field==='suitableForExamList'?'examMaterial'
              :item.field;
          // Enrichment-only fields are not part of the selected Excel
          // synchronization. Converting their provenance to manual would
          // remove the enrichment while never applying the edit.
          if(worksheetRows.length&&!item.enrichmentOnly){
            const editHost=make('div','bb-guide__row-choices');
            for(const worksheetRow of worksheetRows){
              const sourceRow=rowByNumber.get(worksheetRow);
              if(!sourceRow)continue;
              const editorKey=item.id+':'+sourceRow.index;
              const open=guidedAuditEditor===editorKey;
              const edit=button('Excelrij '+worksheetRow
                +(open?' sluiten':' corrigeren'),'btn btn--secondary');
              edit.addEventListener('click',()=>{
                guidedAuditEditor=open?null:editorKey;render();
              });
              editHost.append(edit);
              if(open)editRow(sourceRow,editHost,{
                onlyFields:[editableField],
                // Manual corrections must supersede an earlier "Behouden"
                // decision for the same ISBN/field.
                metadataIssueId:item.id,
              });
            }
            line.append(editHost);
          }
          auditList.append(line);
        }
        auditing.append(auditList);
        if(auto.length>12){
          const show=button(guidedShowDetails?'Minder tonen':
            'Alle '+auto.length+' besluiten bekijken',
            'btn btn--secondary');
          show.addEventListener('click',()=>{
            guidedShowDetails=!guidedShowDetails;render();
          });
          auditing.append(show);
        }
        if(auto.length)panel.append(makeDetail('Automatische keuzes bekijken '
          +'en aanpassen ('+auto.length+')',auditing));
        const automaticAssignments=(assignments.differences||[])
          .filter(diff=>diff.automatic&&!diff.previouslyImported);
        const deferredSource=automaticAssignments.filter(diff=>diff.autoDeferred);
        if(deferredSource.length){
          const attention=make('section','bb-guide__attention');
          attention.append(make('strong','',
            deferredSource.length+' administratieve koppeling(en) '
            +'veilig uitgesteld'));
          attention.append(make('p','',
            'Deze Excelrijen hebben nog een bronconflict. De bijbehorende '
            +'uitleningen en vaste locaties worden niet gewijzigd. '
            +'Je boek- en ISBN-correcties kunnen wel worden opgeslagen. '
            +'De oorspronkelijke gegevens blijven beschikbaar in de '
            +'conceptexport.'));
          const details=make('div','bb-guide__audit-list');
          for(const diff of deferredSource){
            const values=[
              diff.excelFixedLocation
                ?'Vaste plek: '+diff.excelFixedLocation:'',
              diff.excelClass?'Klas: '+diff.excelClass:'',
              diff.excelStudent?'Leerling: '+diff.excelStudent:'',
            ].filter(Boolean);
            details.append(make('p','bb-guide__count-note',
              'Excelrij '+diff.worksheetRow+' · '+(diff.title||'Boek')
              +(values.length?' · '+values.join(' · '):'')));
          }
          attention.append(makeDetail('Bekijk uitgestelde koppelingen',
            details));
          panel.append(attention);
        }
        if(automaticAssignments.length){
          const list=make('div','bb-guide__audit-list');
          for(const diff of automaticAssignments){
            const line=make('div','bb-guide__audit-row');
            line.append(make('strong','',diff.title||diff.editionIsbn||'Boek'),
              make('span','',diff.kind==='loan'?'Uitlening'
                :diff.kind==='location'?'Vaste locatie'
                :'Klasvermelding'));
            const actions=make('div','bb-guide__audit-actions');
            const selected=assignmentResolutions.get(diff.id)?.action
              ||diff.choice||'keep';
            const choose=(label,action)=>{
              const control=addAction(actions,
                selected===action?'✓ '+label:label,()=>{
                  assignmentResolutions.set(diff.id,{id:diff.id,action});
                  render();
                });
              control.setAttribute('aria-pressed',String(selected===action));
            };
            if(diff.kind==='class_context'){
              choose('Behouden','keep');
              choose('Vaste plek','class_fixed');
              if(diff.classId&&!diff.hasExplicitLoan)
                choose('Uitlening aan klas','class_loan');
            }else if(diff.kind==='issue'){
              line.append(make('span','hint',
                'Niet automatisch aanpasbaar. De bestaande registratie '
                +'blijft behouden.'));
            }else{
              choose('Excel overnemen','apply');
              choose('Bestaande behouden','keep');
              choose('Later controleren','later');
            }
            line.append(actions);list.append(line);
          }
          panel.append(makeDetail('Automatische uitleningen en klaskeuzes '
            +'aanpassen ('+automaticAssignments.length+')',list));
        }
        addAction(footer,'Diagnoseverslag downloaden',downloadCurrentDiagnosis);
        addAction(footer,'Terug naar boeken',()=>setGuidedStep(2,guidedIndex));
        if(hasChanges||!summary.readyToApply){
          const check=addAction(footer,'Keuzes opnieuw controleren',recheck,true);
          check.disabled=Boolean(remotePending||busy);
        }else{
          const apply=addAction(footer,'Definitieve import bevestigen',finish,true);
          apply.disabled=Boolean(remotePending||busy
            ||!summary.readyToApply||hasChanges
            ||(summary.missingStockGroups&&!guidedMissingAcknowledged));
        }
      }
      if(stage?.status==='open'){
        const exportDraft=addAction(footer,'Concept en correcties exporteren (.xlsx)',
          async()=>{
            exportDraft.disabled=true;
            try{
              downloadExcel(await request(rootPath+'/'+encodeURIComponent(stage.id)
                +'/export',{
                  revision:stage.revision,
                  corrections:[...corrections.values()],
                  inventoryResolutions:[...inventoryResolutions.values()],
                  assignmentResolutions:[...assignmentResolutions.values()],
                  metadataResolutions:[...metadataResolutions.values()],
                }));
            }catch(error){
              setNotice('Concept exporteren mislukt: '+error.message);
            }finally{exportDraft.disabled=false;}
          });
        exportDraft.title='Download de Excel met alle boekvelden, correcties, '
          +'originele Excelrijen en administratieve keuzes. '
          +'Dit is geen definitieve import.';
      }
      const cancel=addAction(footer,'Import annuleren',()=>{
        if(!window.confirm('Deze import annuleren? Er wordt niets '
          +'aan de bibliotheek gewijzigd.'))return;
        run(async()=>{
          const response=await request(rootPath+'/'+encodeURIComponent(stage.id)
            +'/cancel',{revision:stage.revision});
          rememberResponse(response);
          try{localStorage.removeItem(wizardPositionKey);}catch{}
          setNotice('De import is geannuleerd. Je kunt een nieuw bestand kiezen.');
        },'De import wordt geannuleerd…');
      });
      cancel.classList.add('bb-guide__cancel');
      panel.append(footer);
      results.append(panel);
    }

    function renderUnifiedSync() {
      // The guided flow replaces the old multi-list review. The classic
      // renderer remains reachable for emergency administrative fallback.
      if(!new URLSearchParams(window.location.search).has('classicImportReview'))
        return renderGuidedUnifiedSync();
      const plan=stage.decisions||{};
      const summary=plan.summary||{};
      const stock=plan.inventory||{rows:[],summary:{}};
      const assignment=plan.assignments||{differences:[],summary:{}};
      const metadataPlan=plan.metadata||{updates:[],issues:[],summary:{}};
      const changes=assignment.differences||[];
      const exceptions=changes.filter(item=>!item.automatic&&!item.previouslyImported);
      const automatic=changes.filter(item=>item.automatic);
      const pendingAssignments=exceptions.filter(item=>
        (assignmentResolutions.get(item.id)?.action||item.choice)==='pending');
      const pendingMetadata=metadataPlan.issues.filter(item=>
        !metadataResolutions.has(item.id));
      const blocked=(stock.rows||[]).filter(item=>item.action==='blocked'
        &&item.combinedWith===undefined);
      const manualGroups=new Set();
      for(const diff of exceptions)
        manualGroups.add(diff.editionIsbn||('assignment:'+diff.worksheetRow));
      for(const issue of metadataPlan.issues)
        manualGroups.add(issue.isbn||('metadata:'+issue.id));
      for(const item of blocked)
        manualGroups.add(item.editionIsbn||('row:'+item.worksheetRow));
      const heading=make('div','bb-import__review-heading');
      heading.append(make('h4','','2. Bekijk de voorgestelde wijzigingen'));
      heading.append(make('p','hint',
        'De aangevinkte onderdelen worden samen verwerkt na jouw bevestiging. '
        +'Alleen uitzonderingen vragen een afzonderlijke keuze.'));
      results.append(heading);
      const diagnosticButton=button('Download diagnoseverslag (JSON)','btn btn--secondary');
      diagnosticButton.addEventListener('click',downloadCurrentDiagnosis);
      results.append(diagnosticButton);
      const numbers=make('div','bb-import__stat-grid');
      for(const [count,label] of [
        [summary.newCopies||0,'Nieuwe exemplaren'],
        [summary.proposedLoans||0,'Uitleningen bijwerken'],
        [summary.proposedLocations||0,'Vaste locaties'],
        [summary.metadataFields||0,'Boekgegevens wijzigen'],
      ]){
        const stat=make('div','bb-import__stat');
        stat.append(make('strong','',String(count)),make('span','',label));
        numbers.append(stat);
      }
      results.append(numbers);
      const confidence=make('div','bb-import__confidence');
      confidence.append(make('strong','',
        (summary.confidentMetadata||0)+' bronbevestigde keuzes'));
      confidence.append(make('span','',
        (summary.consideredMetadata||0)+' automatisch beoordeeld, '
        +(summary.preservedMetadata||0)+' waarden behouden'));
      confidence.append(make('span','hint',
        'Alle automatische keuzes kun je hieronder controleren. '
        +'Alleen echte conflicten vragen verplicht om een beslissing.'));
      results.append(confidence);
      const informative=(stage.rows||[]).reduce((sum,row)=>
        sum+(row.issues||[]).filter(issue=>
          issue.reviewLevel==='informational'
          ||['metadata_lookup_failed','isbn_repaired','metadata_not_usable']
            .includes(issue.code)).length,0);
      const safelyKept=(metadataPlan.automaticDecisions||[])
        .filter(item=>item.action==='keep').length
        +automatic.filter(item=>item.autoKept).length
        +(stock.summary?.acknowledgedEditions||0);
      const autoChanges=(metadataPlan.automaticDecisions||[])
        .filter(item=>item.action==='apply').length
        +automatic.filter(item=>item.choice==='apply').length;
      const autonomous=make('p','bb-import__autonomy-summary hint',
        'Zelfstandig voorgesteld: '+autoChanges+' wijzigingen of aanvullingen. '
        +'Veilig behouden: '+safelyKept+' keuzes. '
        +'Informatieve bronmeldingen: '+informative+'. '
        +'Unieke boeken of Excelrijen die aandacht vragen: '+manualGroups.size+'.');
      results.append(autonomous);
      const status=make('p','bb-import__review-status');
      const pending=(summary.pending||0);
      status.append(make('strong','',pending
        ?manualGroups.size+' boeken of Excelrijen hebben controlepunten'
        :'Geen openstaande uitzonderingen'));
      status.append(document.createTextNode(' · '
        +(summary.preservedOldCopies||0)+' bestaande exemplaren blijven behouden.'));
      if(summary.previouslyImportedLoans)status.append(make('span','',
        ' · '+summary.previouslyImportedLoans+
        ' eerder verwerkte uitleningen worden niet opnieuw geregistreerd.'));
      results.append(status);

      const selection=make('details','bb-import__selection-details');
      selection.append(make('summary','','Wat wordt bij deze import gesynchroniseerd?'));
      const chosen=plan.parts||stage.syncParts||{};
      const chosenLabels=[];
      if(chosen.books)chosenLabels.push('Nieuwe boeken en exemplaren');
      if(chosen.loans)chosenLabels.push('Uitleningen');
      if(chosen.locations)chosenLabels.push('Vaste locaties');
      const selectedFields=Object.entries(chosen.fields||{})
        .filter(([,value])=>value).map(([field])=>({
          title:'Titel',author:'Auteur',description:'Beschrijving',publisher:'Uitgever',
          publishedYear:'Verschijningsjaar',pageCount:'Aantal pagina’s',
          language:'Taal',coverUrl:'Omslag',easyReading:'Makkelijk lezen',
          suitableForExamList:'Examenleeslijst',tags:'Trefwoorden',
          manualThemes:'Thema’s',
        }[field]||field));
      chosenLabels.push(...selectedFields.map(label=>'Boekgegevens: '+label));
      const selectedList=make('p','bb-import__selection-list',
        chosenLabels.join(' · '));
      selection.append(selectedList,make('p','hint',
        'ISBN wordt alleen gebruikt om boeken te herkennen. '
        +'Niet-geselecteerde Excelkolommen overschrijven geen bestaande gegevens. '
        +'Lege velden kunnen via ISBN-bronnen worden aangevuld.'));
      results.append(selection);

      // Show the actual diagnostic messages before requesting the general
      // warning acknowledgement. A generic "source_needs_review" message
      // does not tell administrators what is wrong with the Excel data.
      const sourceWarnings=(stage.rows||[]).map(row=>({
        row,issues:(row.issues||[]).filter(issue=>
          issue.severity==='warning'||issue.severity==='conflict'),
      })).filter(entry=>entry.issues.length);
      // Book databases frequently spell author names and titles differently
      // from an explicit Excel value. That comparison is informative, not a
      // reason to stop every stock, loan and metadata change in that row.
      const advisoryCount=sourceWarnings.reduce((count,entry)=>
        count+entry.issues.filter(issue=>
          issue.code==='metadata_differs_from_excel'&&issue.severity==='warning'
          &&issue.sourceInvalid!==true).length,0);
      // The planner evaluates each source code against the components
      // actually selected. A corrected ISBN or failed optional lookup is
      // informative, not a checkbox the administrator must acknowledge.
      const activeIssueRows=Array.isArray(plan.actionableSourceIssues)
        ?new Map(plan.actionableSourceIssues.map(entry=>
          [entry.index,entry.issues||[]])):null;
      const actionableWarnings=sourceWarnings.map(entry=>({
        row:entry.row,issues:activeIssueRows
          ?(activeIssueRows.get(entry.row.index)||[])
          :entry.issues.filter(issue=>
            !(issue.code==='metadata_differs_from_excel'
              &&issue.severity==='warning'&&issue.sourceInvalid!==true)),
      })).filter(entry=>entry.issues.length);
      const warningCount=actionableWarnings.reduce((count,entry)=>
        count+entry.issues.length,0);
      const issueLabels={
        ...importErrorText,
        invalid_published_year:'Ongeldig uitgavejaar',
        invalid_page_count:'Ongeldig aantal pagina’s',
        isbn_repaired:'ISBN automatisch hersteld',
        isbn_repair_suggested:'ISBN moet worden gecontroleerd',
        missing_title:'Titel ontbreekt',
        missing_author:'Auteur ontbreekt',
        missing_title_after_metadata:'Titel ontbreekt na aanvullen',
        missing_author_after_metadata:'Auteur ontbreekt na aanvullen',
        invalid_quantity:'Ongeldig aantal exemplaren',
        language_hint_conflict:'Taal wijkt af van het examenmateriaal',
        nonstandard_easy_reading_value:'Afwijkende invoer voor Makkelijk lezen',
        invalid_or_unrecognized_isbn:'ISBN niet herkend',
        conflicting_source_columns:'Excelkolommen spreken elkaar tegen',
        duplicate_physical_barcode:'Fysieke barcode komt meerdere keren voor',
        metadata_title_conflict:'Twee onafhankelijke ISBN-bronnen bevestigen een andere titel',
        edition_identity_conflict:'Verschillende boeken hebben hetzelfde ISBN',
        metadata_isbn_differs:'ISBN komt niet overeen met de gevonden editie',
        own_book_context_conflict:'Eigen boek is ook als schoolboek vermeld',
      };
      if(warningCount){
        const notice=make('details','bb-import__source-warnings');
        notice.open=actionableWarnings.length<=5;
        notice.append(make('summary','',
          'Brongegevens die aandacht vragen ('+warningCount+')'));
        notice.append(make('p','hint',
          'Dit zijn bronwaarschuwingen. Bekijk vooral de echte conflicten '
          +'in de groepen onder Handmatig controleren.'));
        const warningList=make('div','bb-import__warnings-scroll');
        for(const entry of actionableWarnings){
          const row=entry.row;
          const group=make('div','bb-import__warning-row');
          group.append(make('strong','',
            'Excelrij '+row.sourceRowNumber+' · '+(row.book?.title||'Zonder titel')));
          const items=make('ul','bb-import__warning-items');
          for(const issue of entry.issues){
            const description=issueLabels[issue.code]||
              String(issue.code||'Onbekende melding').replaceAll('_',' ');
            const detailParts=[];
            if(issue.header)detailParts.push('Kolom: '+issue.header);
            else if(issue.field)detailParts.push('Veld: '+issue.field);
            if(issue.raw!==undefined&&issue.raw!==null)
              detailParts.push('In Excel: '+String(issue.raw).slice(0,160));
            if(issue.suggestion?.canonical)
              detailParts.push('Voorstel: '+issue.suggestion.canonical);
            if(issue.repair?.canonical)
              detailParts.push('Gecorrigeerd naar: '+issue.repair.canonical);
            if(issue.confirmedTitle)
              detailParts.push('Online bevestigde titel: '+String(issue.confirmedTitle).slice(0,160));
            if(issue.sources?.length)
              detailParts.push('Onafhankelijke bronnen: '+issue.sources.join(', '));
            const item=make('li','',description+
              (issue.severity==='conflict'?' (conflict)':' (waarschuwing)')+
              (detailParts.length?' · '+detailParts.join(' · '):''));
            items.append(item);
          }
          group.append(items);
          if(entry.issues.some(issue=>issue.code==='metadata_title_conflict'
            &&issue.confirmedTitle)&&row.book?.title){
            // Explicitly retain a verified Excel title without forcing the
            // administrator to type the exact same title into a text field.
            const confirmTitle=button('Titel uit Excel bevestigen','btn btn--secondary');
            confirmTitle.disabled=Boolean(remotePending||busy);
            confirmTitle.addEventListener('click',()=>{
              updateCorrection(row.index,'title',row.book.title);
              render();
            });
            group.append(confirmTitle);
          }
          warningList.append(group);
        }
        notice.append(warningList);results.append(notice);
      }
      if(advisoryCount){
        const info=make('details','bb-import__source-advisories');
        info.append(make('summary','',
          'Online boekinformatie wijkt af ('+advisoryCount+' informatieve vergelijkingen)'));
        const byField=new Map();
        for(const entry of sourceWarnings){
          for(const issue of entry.issues){
            if(issue.code!=='metadata_differs_from_excel'
              ||issue.severity!=='warning'||issue.sourceInvalid===true)continue;
            const key=issue.field||'overig';
            byField.set(key,(byField.get(key)||0)+1);
          }
        }
        const labels={title:'titels',author:'auteurs',description:'beschrijvingen',
          publishedYear:'verschijningsjaren',pageCount:'pagina-aantallen',
          coverUrl:'omslagen',publisher:'uitgevers',language:'talen',
          tags:'trefwoorden',manualThemes:'thema’s'};
        info.append(make('p','hint',
          'Deze meldingen komen van online boekdatabanken. Ze maken '
          +'de ingevulde Excelgegevens niet automatisch ongeldig en vragen '
          +'geen afzonderlijke bevestiging.'));
        info.append(make('p','bb-import__advisory-stats',
          [...byField].map(([field,count])=>
            count+' '+(labels[field]||field)).join(' · ')));
        results.append(info);
      }

      const controls=make('div','bb-review__controls bb-import__review-controls');
      const acceptLabel=make('label','bb-review__check');
      const accept=make('input');accept.type='checkbox';
      accept.checked=warningsAccepted;
      accept.addEventListener('change',()=>{warningsAccepted=accept.checked;render();});
      acceptLabel.append(accept,document.createTextNode(
        ' Ik heb de eventuele bronwaarschuwingen gecontroleerd.'));
      // No warning consent is needed for differences against external
      // metadata alone. Do not demand a checkbox that has nothing to approve.
      if(warningCount)controls.append(acceptLabel);
      const reviewButton=button('Controle opnieuw berekenen','btn btn--secondary');
      reviewButton.disabled=Boolean(remotePending||busy);
      const reviewChoices=async (assignmentValues,metadataValues)=>{
        const payload=await request(rootPath+'/'+encodeURIComponent(stage.id)+'/review',{
          revision:stage.revision,acceptWarnings:warningsAccepted,
          corrections:[...corrections.values()],
          inventoryResolutions:[...inventoryResolutions.values()],
          assignmentResolutions:assignmentValues,
          metadataResolutions:metadataValues,
        });
        rememberResponse(payload,true);
        setNotice('Alle geselecteerde onderdelen zijn opnieuw gecontroleerd.');
      };
      reviewButton.addEventListener('click',()=>run(async()=>{
        await reviewChoices([...assignmentResolutions.values()],
          [...metadataResolutions.values()]);
      },'De geselecteerde onderdelen worden opnieuw gecontroleerd…'));
      const applyButton=button('Alle geselecteerde wijzigingen bevestigen','btn');
      currentApplyButton=applyButton;
      applyButton.disabled=!summary.readyToApply||hasUnreviewedChanges()
        ||Boolean(remotePending||busy);
      applyButton.addEventListener('click',()=>{
        const description=(summary.newCopies||0)+' nieuwe exemplaren, '
          +(summary.proposedLoans||0)+' uitleningen, '
          +(summary.proposedLocations||0)+' vaste locaties en '
          +(summary.metadataFields||0)+' boekvelden.';
        if(!window.confirm('Je bevestigt in één keer: '+description
          +' Bestaande boeken en lege of niet-geselecteerde kolommen blijven behouden. '
          +'Doorgaan?'))return;
        run(async()=>{
          const payload=await request(rootPath+'/'+encodeURIComponent(stage.id)+'/apply',{
            revision:stage.revision,confirm:true,
          });
          rememberResponse(payload);
          void refreshEnrichmentStatus();
          void refreshBrave();
        },'Boeken en administratie worden samen opgeslagen…');
      });
      const cancel=button('Annuleren','btn btn--ghost');
      cancel.disabled=Boolean(remotePending||busy);
      cancel.addEventListener('click',()=>{
        if(!window.confirm('Deze import annuleren? Er is nog niets opgeslagen.'))return;
        run(async()=>{
          const response=await request(rootPath+'/'+encodeURIComponent(stage.id)+'/cancel',{
            revision:stage.revision,
          });
          rememberResponse(response);
          setNotice('De import is geannuleerd. De bibliotheek is niet aangepast.');
        },'De controle wordt geannuleerd…');
      });
      controls.append(reviewButton,applyButton,cancel);
      const unresolved=[...pendingAssignments,...pendingMetadata];
      if(unresolved.length){
        const bulk=button('Huidige gegevens behouden bij '+unresolved.length
          +' onzekere punten','btn btn--secondary');
        bulk.disabled=Boolean(remotePending||busy);
        bulk.addEventListener('click',()=>{
          if(!window.confirm('Bij '+unresolved.length+' onduidelijke punten blijft '
            +'de bestaande registratie behouden. Duidelijke Excelwijzigingen '
            +'blijven voorgesteld. Doorgaan?'))return;
          run(async()=>{
            const a=new Map(assignmentResolutions),m=new Map(metadataResolutions);
            for(const diff of pendingAssignments)a.set(diff.id,{id:diff.id,action:'keep'});
            for(const issue of pendingMetadata)m.set(issue.id,{id:issue.id,action:'keep'});
            await reviewChoices([...a.values()],[...m.values()]);
          },'De onzekere registraties worden behouden…');
        });
        controls.append(bulk);
      }
      if(!summary.readyToApply)controls.append(make('p','hint',
        pending?'Werk de onderstaande uitzonderingen af en bereken de controle opnieuw.'
          :'Er zijn nog geen wijzigingen om op te slaan, of er staan bronwaarschuwingen open.'));
      results.append(controls);

      const problems=make('section','bb-import__exceptions');
      problems.append(make('h4','','Handmatig controleren ('+
        manualGroups.size+' boeken of Excelrijen)'));
      if(manualGroups.size)
        problems.append(make('p','hint',
          'Eén boek kan bij meerdere onderdelen voorkomen. '
          +'De aantallen hieronder zijn per onderdeel.'));
      // The primary identity workflow is one book card per worksheet row,
      // not a dropdown per metadata field. Server-side options are only
      // suggestions: each click writes an ordinary editable correction, and
      // the full import is revalidated before any real database mutation.
      const reviewRows=new Set(blocked.map(item=>item.index));
      for(const issue of metadataPlan.issues||[]){
        for(const worksheetRow of issue.worksheetRows||[]){
          const match=(stage.rows||[]).find(row=>
            row.sourceRowNumber===worksheetRow);
          if(match)reviewRows.add(match.index);
        }
      }
      const recommended=(stage.rows||[]).filter(row=>
        reviewRows.has(row.index)&&Array.isArray(row.matchSuggestions)
        &&row.matchSuggestions.length);
      if(recommended.length){
        const matchSection=make('section','bb-match-review');
        const matchHeading=make('div','bb-match-review__heading');
        matchHeading.append(make('h4','',
          'Controleer de voorgestelde boeken ('+recommended.length+')'),
          make('p','hint',
            'Vergelijk bij een onzeker ISBN de gegevens met het fysieke boek. '
            +'Kies een voorgestelde editie of pas de gegevens zelf aan. '
            +'Pas na ‘Controle opnieuw berekenen’ worden je keuzes gecontroleerd.'));
        matchSection.append(matchHeading);

        const matchList=make('div','bb-match-review__list');
        const rawIsbn=row=>row.identifierAnalysis?.explicit?.raw
          ||row.identifierAnalysis?.legacy?.raw
          ||row.identifierAnalysis?.ambiguous?.raw
          ||row.book?.editionIsbn||'';
        const isSelected=(row,candidate)=>{
          const values=corrections.get(row.index)?.fields||{};
          return values.editionIsbn===candidate.editionIsbn
            &&(values.title===undefined||values.title===candidate.title)
            &&(values.author===undefined||values.author===candidate.author);
        };
        const candidateView=(row,candidate,secondary=false)=>{
          const info=make('div','bb-match-review__candidate'
            +(secondary?' bb-match-review__candidate--secondary':''));
          const cover=make('div','bb-match-review__cover');
          const imageUrl=typeof candidate.coverUrl==='string'
            &&/^https:\/\/[^\s"'<>]+$/i.test(candidate.coverUrl)
            ?candidate.coverUrl:'';
          if(imageUrl){
            const image=make('img');
            image.src=imageUrl;image.alt='Omslag van '+candidate.title;
            image.loading='lazy';
            image.referrerPolicy='no-referrer';
            cover.append(image);
          }else cover.append(make('span','bb-match-review__cover-mark','B'));
          const details=make('div','bb-match-review__candidate-body');
          details.append(make('span','bb-match-review__eyebrow',
            candidate.origin==='existing'?'Al in Boekenbaai'
              :'Online gevonden · controleer editie'));
          details.append(make('strong','bb-match-review__candidate-title',
            candidate.title||'Boek'));
          details.append(make('span','',candidate.author||'Auteur onbekend'));
          if(candidate.editionIsbn)
            details.append(make('code','bb-match-review__isbn',candidate.editionIsbn));
          else details.append(make('span','hint',
            'Nog geen ISBN in de bestaande registratie'));
          const hints=[];
          if(candidate.origin==='existing'&&candidate.copies)
            hints.push(candidate.copies+' bestaand'+(candidate.copies===1?' exemplaar':'e exemplaren'));
          if(candidate.publisher)hints.push(candidate.publisher);
          if(candidate.language)hints.push('Taal: '+candidate.language);
          if(candidate.sources?.length)hints.push('Bron: '+candidate.sources.join(', '));
          if(candidate.identityWarning)
            hints.push('Titel of auteur wijkt af: controleer op het fysieke boek');
          if(candidate.unverifiedTitle)hints.push('Titel nog niet per editie bevestigd');
          if(hints.length)
            details.append(make('small','bb-match-review__source',hints.join(' · ')));
          const actions=make('div','bb-match-review__candidate-actions');
          if(candidate.editionIsbn){
            const chosen=isSelected(row,candidate);
            const accept=button(chosen?'Geselecteerd':'Dit is het juiste boek',
              chosen?'btn btn--secondary':'btn');
            accept.disabled=Boolean(remotePending||busy||chosen);
            accept.addEventListener('click',()=>{
              // Never store a malformed Excel number as a scan barcode.
              // Keep untouched fields unless the catalogue actually names
              // the edition; unverified search hints carry only the ISBN.
              selectCandidateForRow(row,candidate);
              render();
            });
            actions.append(accept);
          }else{
            const noIsbn=make('span','hint',
              'Controleer het nummer op dit boek voordat je het koppelt.');
            actions.append(noIsbn);
          }
          info.append(cover,details,actions);
          return info;
        };
        for(const row of recommended.slice(0,visibleMatchCards)){
          const card=make('article','bb-match-review__card');
          card.dataset.reviewRowKey='match:'+row.index;
          const heading=make('div','bb-match-review__card-heading');
          heading.append(make('strong','',row.book?.title||'Boek'));
          heading.append(make('span','bb-match-review__state',
            'Excelrij '+row.sourceRowNumber+' · '+(row.book?.editionIsbn
              ?'Identiteit controleren':'ISBN onzeker')));
          card.append(heading);
          const compare=make('div','bb-match-review__compare');
          const excel=make('section','bb-match-review__excel');
          excel.append(make('span','bb-match-review__eyebrow','In Excel'),
            make('strong','',row.book?.title||'Titel onbekend'),
            make('span','',row.book?.author||'Auteur onbekend'),
            make('span','bb-match-review__isbn',
              'Code: '+(rawIsbn(row)||'niet ingevuld')));
          const proposed=make('section','bb-match-review__proposed');
          proposed.append(make('span','bb-match-review__eyebrow','Beste voorstel'));
          proposed.append(candidateView(row,row.matchSuggestions[0]));
          compare.append(excel,proposed);
          card.append(compare);
          const options=make('div','bb-match-review__options');
          const alternatives=row.matchSuggestions.slice(1);
          if(alternatives.length){
            const more=button('Andere editie bekijken ('+alternatives.length+')',
              'btn btn--secondary');
            more.setAttribute('aria-expanded',
              String(expandedMatchAlternatives.has(row.index)));
            more.addEventListener('click',()=>{
              if(expandedMatchAlternatives.has(row.index))
                expandedMatchAlternatives.delete(row.index);
              else expandedMatchAlternatives.add(row.index);
              render();
            });
            options.append(more);
          }
          const own=button(openEditor===row.index?'Correctie sluiten':'Zelf corrigeren',
            'btn btn--secondary');
          own.addEventListener('click',()=>{
            openEditor=openEditor===row.index?null:row.index;
            render();
          });
          options.append(own);
          card.append(options);
          if(expandedMatchAlternatives.has(row.index)){
            const alternativesList=make('div','bb-match-review__alternatives');
            for(const candidate of alternatives)
              alternativesList.append(candidateView(row,candidate,true));
            card.append(alternativesList);
          }
          if(openEditor===row.index)
            editRow(row,card,{onlyFields:['title','author','editionIsbn']});
          const selected=corrections.get(row.index)?.fields||{};
          if(selected.editionIsbn||selected.title||selected.author)
            card.append(make('p','bb-match-review__selection-note',
              'Je wijziging is gekozen maar nog niet verwerkt. '
              +'Gebruik ‘Controle opnieuw berekenen’ om alle controles te herhalen.'));
          matchList.append(card);
        }
        matchSection.append(matchList);
        if(recommended.length>visibleMatchCards){
          const showMore=button('Nog '+Math.min(5,recommended.length-visibleMatchCards)
            +' boekvoorstellen bekijken','btn btn--secondary');
          showMore.addEventListener('click',()=>{
            visibleMatchCards+=5;
            render();
          });
          matchSection.append(showMore);
        }
        const matchFooter=make('div','bb-match-review__footer');
        matchFooter.append(make('p','hint',
          'Je keuzes worden pas verwerkt na een nieuwe controle en de definitieve import.'));
        const recalculate=button('Gekozen boeken opnieuw controleren','btn');
        recalculate.disabled=Boolean(remotePending||busy);
        recalculate.addEventListener('click',()=>run(async()=>{
          await reviewChoices([...assignmentResolutions.values()],
            [...metadataResolutions.values()]);
        },'De boekvoorstellen worden opnieuw gecontroleerd…'));
        matchFooter.append(recalculate);
        matchSection.append(matchFooter);
        problems.append(matchSection);
      }
      const assignmentCards=make('div','bb-import__exceptions-list');
      const metadataCards=make('div','bb-import__exceptions-list');
      const stockCards=make('div','bb-import__exceptions-list');
      const reasonNames={
        ...importErrorText,
        ambiguous_physical_copy:'Geen veilig beschikbaar exemplaar vast te stellen.',
        conflicting_excel_borrowers:'Excel noemt zowel een leerling als een klas.',
        physical_barcode_not_found:'Unieke barcode staat niet in de bibliotheek.',
        no_unallocated_copy:'Meer Exceluitleningen dan beschikbare exemplaren.',
        student_loan_records_disagree:'Leerlingregistratie en boekstatus verschillen.',
        source_row_requires_review:'Controleer de gegevens in deze Excelrij.',
        borrower_not_uniquely_matched:'Leerling of klas is niet eenduidig herkend.',
        fixed_location_needs_manual_identification:'Vaste locatie is niet eenduidig.',
        ambiguous_existing_borrower:'Meer exemplaren met dezelfde bestaande lener.',
        student_already_borrowed_edition:'Deze leerling heeft dezelfde ISBN-editie al.',
        source_needs_review:'De Excelrij heeft een nog niet opgelost invoer- of ISBN-conflict. Bekijk de brongegevens hierboven.',
        edition_identity_mismatch:'Titel of auteur wijkt af van de bestaande bibliotheekregistratie bij dit ISBN. Controleer welke gegevens bij de fysieke editie horen.',
        missing_valid_isbn:'Geen geldig ISBN herkend. Controleer het ISBN van deze editie.',
        possible_existing_book_without_isbn:'Een vergelijkbaar boek staat al zonder ISBN in de bibliotheek. Controleer of dit hetzelfde exemplaar is.',
        invalid_quantity:'Het aantal exemplaren is ongeldig.',
        reduction_requires_manual_review:'Excel vermeldt minder exemplaren dan de bibliotheek. Bestaande boeken worden niet verwijderd.',
      };
      for(const diff of exceptions){
        const card=make('article','bb-import__exception');
        card.dataset.reviewIsbn=diff.editionIsbn||('unknown:'+diff.id);
        card.dataset.reviewRowKey='difference:'+diff.id;
        card.append(make('strong','',diff.title||'Boek onbekend'));
        const meta=['Excelrij '+diff.worksheetRow,diff.editionIsbn,
          diff.kind==='location'?'Vaste locatie':
            diff.kind==='loan'?'Uitlening':'Controlepunt'];
        card.append(make('p','hint',meta.filter(Boolean).join(' · ')));
        const before=diff.kind==='loan'
          ?diff.before?.name||'Niet uitgeleend':diff.before||'Geen vaste locatie';
        const after=diff.kind==='loan'
          ?diff.after?.name||'Geen nieuwe lener':diff.after||'Geen vaste locatie';
        card.append(make('p','bb-review__detail',
          diff.kind==='class_context'
            ?'Excel vermeldt klas '+diff.className+'. Kies of dit een vaste plek of een uitlening is.'
            :diff.kind==='issue'
              ?reasonNames[diff.reason]||diff.reason||'Onzekere koppeling'
              :'Huidig: '+before+' · Excel: '+after));
        const input=make('select');
        const actions=[['pending','Nog beoordelen'],['keep','Huidige gegevens behouden'],
          ['later','Later controleren']];
        if(diff.kind==='class_context'){
          actions.push(['class_fixed','Vast in klas '+diff.className],
            ...(diff.classId&&!diff.hasExplicitLoan
              ?[['class_loan','Uitgeleend aan klas '+diff.className]]:[]),
            ['class_unrelated','Klasvermelding is niet van toepassing']);
        }else if(diff.kind!=='issue'&&!diff.reason){
          actions.push(['apply','Excelgegevens overnemen']);
        }
        for(const [value,label] of actions){
          const option=make('option','',label);option.value=value;input.append(option);
        }
        input.value=assignmentResolutions.get(diff.id)?.action||diff.choice||'pending';
        input.addEventListener('change',()=>{
          if(input.value==='pending')assignmentResolutions.delete(diff.id);
          else assignmentResolutions.set(diff.id,{id:diff.id,action:input.value});
          render();
        });
        card.append(input);assignmentCards.append(card);
      }
      for(const issue of metadataPlan.issues){
        const card=make('article','bb-import__exception');
        card.dataset.reviewIsbn=issue.isbn;
        card.dataset.reviewRowKey='metadata:'+issue.id;
        card.append(make('strong','',issue.title||issue.isbn));
        card.append(make('p','hint',issue.isbn+' · Boekkolom '+issue.field
          +' · Excelrijen '+issue.worksheetRows.join(', ')));
        card.append(make('p','bb-review__reason',
          issue.reason==='conflicting_excel_values'
            ?'Meerdere verschillende waarden in Excel voor dezelfde ISBN-editie.'
            :'De Excelwaarde is nog niet veilig over te nemen.'));
        const choose=make('select');
        for(const [value,label] of [['pending','Nog beoordelen'],
          ['keep','Huidige boekgegevens behouden']]){
          const option=make('option','',label);option.value=value;choose.append(option);
        }
        choose.value=metadataResolutions.has(issue.id)?'keep':'pending';
        choose.addEventListener('change',()=>{
          if(choose.value==='keep')metadataResolutions.set(issue.id,
            {id:issue.id,action:'keep'});
          else metadataResolutions.delete(issue.id);
          render();
        });
        card.append(choose);
        // Metadata-only imports must be fully correctable without turning
        // stock synchronization on or rebuilding the Excel workbook.
        const editField=issue.field==='manualThemes'?'themes'
          :issue.field==='suitableForExamList'?'examMaterial':issue.field;
        const affected=(stage.rows||[]).filter(row=>
          (issue.worksheetRows||[]).includes(row.sourceRowNumber));
        for(const source of affected){
          const edit=button('Excelrij '+source.sourceRowNumber+' corrigeren',
            'btn btn--secondary');
          edit.disabled=Boolean(remotePending||busy);
          edit.addEventListener('click',()=>{
            openEditor=openEditor===source.index?null:source.index;
            render();
          });
          card.append(edit);
          if(openEditor===source.index){
            editRow(source,card,{
              onlyFields:[editField],metadataIssueId:issue.id,
            });
          }
        }
        if(!affected.length)card.append(make('p','hint',
          'De bronrij is niet beschikbaar voor correctie. Controleer de Excel.'));
        metadataCards.append(card);
      }
      for(const item of blocked){
        const source=(stage.rows||[]).find(row=>row.index===item.index);
        const card=make('article','bb-import__exception');
        card.dataset.reviewIsbn=item.editionIsbn||('row:'+item.index);
        card.dataset.reviewRowKey='stock:'+item.index;
        card.append(make('strong','',source?.book?.title||'Boek'));
        card.append(make('p','hint','Excelrij '+item.worksheetRow+' · '+(item.editionIsbn||'Geen ISBN')));
        card.append(make('p','bb-review__reason',
          'Voorraadcontrole: '+(reasonNames[item.reason]||item.reason)));
        const reasons=item.blockers?.length?item.blockers:[item.reason];
        for(const reason of reasons.filter(value=>value&&value!==item.reason)){
          card.append(make('p','hint',
            'Ook gevonden: '+(reasonNames[reason]||reason)));
        }
        if(reasons.includes('edition_identity_mismatch')){
          for(const existing of item.existingIdentitySamples||[]){
            card.append(make('p','hint',
              'Al geregistreerd: '+existing.title+' · '+existing.author));
          }
        }
        if(reasons.includes('possible_existing_book_without_isbn')){
          for(const existing of item.legacyIdentitySamples||[]){
            card.append(make('p','hint',
              'Bestaand zonder ISBN: '+existing.title+' · '+existing.author));
          }
        }
        if(reasons.includes('corrected_isbn_matches_original_copy')){
          for(const existing of item.correctedSourceIdentitySamples||[]){
            card.append(make('p','hint',
              'Oorspronkelijke Excelcode staat bij: '
              +existing.title+' · '+existing.author));
          }
        }
        if(reasons.includes('source_needs_review')&&source){
          const relevant=(source.issues||[]).filter(issue=>
            ['warning','conflict'].includes(issue.severity)
            &&issue.reviewLevel!=='informational');
          for(const issue of relevant){
            const field=issue.field?' ('+issue.field+')':'';
            card.append(make('p','hint',
              'Broncontrole'+field+': '
              +(importErrorText[issue.code]||issueNames[issue.code]||issue.code)));
          }
        }
        const edit=button('Gegevens corrigeren','btn btn--secondary');
        edit.addEventListener('click',()=>{
          openEditor=openEditor===item.index?null:item.index;
          render();
        });
        const skip=button('Deze Excelrij overslaan','btn btn--ghost');
        skip.addEventListener('click',()=>{
          if(!window.confirm('Deze volledige Excelrij overslaan bij deze import?'))return;
          toggleSkippedRow(corrections,skippedEdits,item.index,true);
          if(currentApplyButton)currentApplyButton.disabled=true;
          render();
        });
        card.append(edit,skip);
        if(openEditor===item.index&&source)editRow(source,card);
        stockCards.append(card);
      }
      const mergeSameBook=(cards)=>{
        const originals=Array.from(cards.children);
        cards.replaceChildren();
        const groups=new Map();
        for(const card of originals){
          const isbn=card.dataset.reviewIsbn||('other:'+groups.size);
          let parent=groups.get(isbn);
          if(!parent){
            parent=make('article','bb-import__book-check');
            parent.append(make('strong','bb-import__book-isbn',isbn));
            groups.set(isbn,parent);
            cards.append(parent);
          }
          parent.append(card);
        }
      };
      mergeSameBook(assignmentCards);
      mergeSameBook(metadataCards);
      mergeSameBook(stockCards);
      const groups=[
        ['assignments','Uitleningen en vaste locaties',assignmentCards],
        ['metadata','Boekgegevens',metadataCards],
        ['stock','Boekenvoorraad',stockCards],
      ];
      const totalCards=groups.reduce((count,[, ,cards])=>count+cards.children.length,0);
      if(!totalCards){
        problems.append(make('p','hint',
          'Geen handmatige controles nodig voor deze import.'));
      }
      for(const [kind,label,cards] of groups){
        const count=cards.children.length;
        if(!count)continue;
        const group=make('details','bb-import__exception-group');
        group.open=unifiedOpenGroups.has(kind)
          ||(count<=5&&!(kind==='stock'&&recommended.length));
        group.addEventListener('toggle',()=>{
          if(!group.isConnected)return;
          if(group.open)unifiedOpenGroups.add(kind);
          else unifiedOpenGroups.delete(kind);
        });
        group.append(make('summary','',label+' ('+count+')'));
        const limit=unifiedLimits[kind];
        while(cards.children.length>limit)cards.lastElementChild.remove();
        group.append(cards);
        if(count>limit){
          const more=button('Volgende '+Math.min(15,count-limit)
            +' controlepunten tonen','btn btn--secondary');
          more.addEventListener('click',()=>{
            unifiedLimits[kind]+=15;
            unifiedOpenGroups.add(kind);
            render();
          });
          group.append(more,make('p','hint',
            'Getoond: '+limit+' van '+count+'. Je keuzes blijven bewaard.'));
        }
        problems.append(group);
      }
      results.append(problems);

      const suggested=make('details','bb-import__proposals');
      suggested.open=automaticExpanded;
      suggested.addEventListener('toggle',()=>{
        if(suggested.isConnected)automaticExpanded=suggested.open;
      });
      suggested.append(make('summary','',
        'Automatische keuzes bekijken en aanpassen ('+
        (automatic.length+(metadataPlan.automaticDecisions||[]).length)+')'));
      suggested.append(make('p','hint',
        'Hoge zekerheid betekent bronbevestigd. Bij redelijke zekerheid '
        +'kiest Boekenbaai veilig zelf, vaak door bestaande gegevens te behouden. '
        +'Elke keuze blijft aanpasbaar en wordt vastgelegd in het importverslag.'));
      const tableWrap=make('div','bb-import__proposal-scroll');
      const table=make('table','bb-import__proposal-table');
      const head=make('thead');
      const hr=make('tr');
      for(const label of ['Boek / ISBN','Onderdeel','Voorgestelde wijziging','Keuze'])
        hr.append(make('th','',label));
      head.append(hr);table.append(head);
      const body=make('tbody');
      const addRow=(title,isbn,type,description,control)=>{
        const tr=make('tr');
        for(const value of [title+' · '+isbn,type,description]){
          tr.append(make('td','',value));
        }
        const td=make('td');td.append(control);tr.append(td);
        body.append(tr);
        return tr;
      };
      for(const diff of automatic){
        const control=make('select');
        const possible=diff.kind==='class_context'
          ?[['keep','Bestaande registratie behouden'],
            ['class_fixed','Vaste plek in deze klas'],
            ...(diff.classId&&!diff.hasExplicitLoan
              ?[['class_loan','Als uitlening aan klas']]:[]),
            ['later','Later controleren']]
          :[['apply','Excel overnemen'],
            ['keep','Bestaande behouden'],['later','Later controleren']];
        for(const [value,label] of possible){
          const option=make('option','',label);option.value=value;control.append(option);
        }
        control.value=assignmentResolutions.get(diff.id)?.action||diff.choice||'apply';
        control.addEventListener('change',()=>{
          assignmentResolutions.set(diff.id,{id:diff.id,action:control.value});
          render();
        });
        const description=diff.kind==='class_context'
          ?'Onduidelijke klasnotitie: '+(diff.className||'onbekend')
            +'. Huidige uitlening en vaste plek blijven behouden.'
          :diff.kind==='loan'
            ?'Naar '+(diff.after?.name||'onbekend')
            :'Naar '+String(diff.after||'');
        addRow(diff.title||'Boek',diff.editionIsbn||'',
          diff.kind==='class_context'?'Klasnotitie'
            :diff.kind==='loan'?'Uitlening':'Vaste plek',
          description,control);
      }
      const formatValue=value=>{
        if(value===null||value===undefined)return 'leeg';
        if(Array.isArray(value))return value.join(', ');
        if(typeof value==='object')return String(value.value||JSON.stringify(value));
        return String(value);
      };
      for(const item of metadataPlan.automaticDecisions||[]){
        const control=make('select');
        const possibilities=[
          ['default','Automatisch voorstel volgen'],
          ['keep','Huidige waarde behouden'],
        ];
        if(item.canUseExcel&&item.excel!==null)
          possibilities.push(['excel','Excelwaarde overnemen']);
        for(const [value,label] of possibilities){
          const option=make('option','',label);
          option.value=value;control.append(option);
        }
        control.value=metadataResolutions.get(item.id)?.action||'default';
        control.addEventListener('change',()=>{
          if(control.value==='default')metadataResolutions.delete(item.id);
          else metadataResolutions.set(item.id,{
            id:item.id,action:control.value,
          });
          render();
        });
        const marker=item.confidence==='high'?'Hoge zekerheid'
          :item.confidence==='manual'?'Door beheer gekozen':'Redelijke zekerheid';
        const description=(item.action==='keep'
            ?'Bestaande waarde behouden'
            :'Voorgesteld: '+formatValue(item.after))
          +' · '+marker+' · '+item.reason
          +(item.sources?.length
            ?' · Bronnen: '+item.sources.join(', '):' · Geen onafhankelijke bronconsensus');
        const wrapper=make('div','bb-import__decision-control');
        wrapper.append(control);
        if(!item.canUseExcel&&!item.enrichmentOnly &&item.worksheetRows?.length){
          // The same ISBN may appear in several worksheet rows. Every
          // affected row must remain directly editable, including when
          // stock synchronization is not selected.
          const affected=(stage.rows||[]).filter(row=>
            item.worksheetRows.includes(row.sourceRowNumber));
          for(const source of affected){
            const correction=button('Excelrij '+source.sourceRowNumber+' corrigeren',
              'btn btn--secondary');
            correction.disabled=Boolean(remotePending||busy);
            correction.addEventListener('click',()=>{
              openEditor=openEditor===source.index?null:source.index;
              render();
            });
            wrapper.append(correction);
            if(openEditor===source.index){
              editRow(source,wrapper,{onlyFields:[
                item.field==='manualThemes'?'themes':
                  item.field==='suitableForExamList'?'examMaterial':item.field,
              ],metadataIssueId:item.id});
            }
          }
        }
        addRow(item.title||'Boek',item.isbn,item.field,description,wrapper);
      }
      table.append(body);tableWrap.append(table);suggested.append(tableWrap);
      results.append(suggested);
      if(assignment.notInCollection?.length){
        const missing=make('details','bb-import__missing');
        missing.append(make('summary','',
          assignment.notInCollection.length+' ISBN-groepen niet gekoppeld'));
        missing.append(make('p','hint',
          plan.parts?.books?'Controleer of de voorraadvergelijking deze exemplaren toevoegt.'
            :'Je hebt nieuwe boeken toevoegen niet aangevinkt. Deze exemplaren worden niet toegevoegd.'));
        for(const item of assignment.notInCollection.slice(0,30)){
          missing.append(make('p','bb-review__detail',
            item.title+' · '+item.editionIsbn+' · '+item.copies+' exemplaar/exemplaren'));
        }
        results.append(missing);
      }
    }

    function renderAssignmentReconciliation() {
      const plan = stage.decisions || { differences: [], summary: {} };
      const summary = plan.summary || {};
      const overview = make('div', 'bb-review__totals');
      overview.append(make('h4', '', 'Administratieve koppelingen controleren'));
      overview.append(make('p', '', (summary.automatic || 0)
        + ' wijzigingen uit Excel voorgesteld voor gezamenlijke bevestiging. '
        + (summary.pending || 0) + ' uitzonderingen vragen een keuze. '
        + (summary.notInCollection || 0) + ' ISBN-groepen ('
        + (summary.notInCollectionCopies || 0)
        + ' exemplaren) ontbreken of zijn niet eenduidig te koppelen.'));
      overview.append(make('p', 'hint',
        'Er worden geen boeken toegevoegd, verwijderd of opnieuw verrijkt. '
        + 'Lege Excelvelden laten bestaande uitleningen en vaste locaties ongemoeid. '
        + 'Expliciete gegevens worden voorgesteld wanneer de koppeling veilig is. '
        + 'Je bevestigt alle voorgestelde wijzigingen samen. '
        + 'Dit is geen gewone inlevering en verandert geen leesantwoord.'));
      results.append(overview);
      if ((plan.notInCollection || []).length) {
        const missing = make('details', 'bb-review__omitted');
        missing.append(make('summary', '',
          'Nieuwe of extra exemplaren: verwerk deze via de gewone boekenimport'));
        for (const item of plan.notInCollection.slice(0, 40)) {
          missing.append(make('p', 'bb-review__detail',
            (item.title || '(zonder titel)') + ' · ' + (item.editionIsbn || 'geen ISBN')
            + ' · ' + item.copies + ' exemplaar/exemplaren, Excelrij(en): '
            + (item.rows || []).join(', ')));
        }
        if (plan.notInCollection.length > 40) missing.append(make('p', 'hint',
          'Overige ISBN-groepen worden niet administratief aangepast.'));
        results.append(missing);
      }
      const controls = make('div', 'bb-review__controls');
      const reviewButton = button('Mijn keuzes controleren', 'btn btn--secondary');
      reviewButton.disabled = Boolean(remotePending || busy);
      reviewButton.addEventListener('click', () => run(async () => {
        const payload = await request(rootPath + '/' + encodeURIComponent(stage.id) + '/review', {
          revision: stage.revision, acceptWarnings: true, corrections: [],
          assignmentResolutions: [...assignmentResolutions.values()],
        });
        rememberResponse(payload, true);
        setNotice('Alle administratieve keuzes zijn opnieuw gecontroleerd.');
      }, 'De gekozen correcties worden opnieuw gecontroleerd…'));
      const applyButton = button('Voorgestelde wijzigingen bevestigen', 'btn');
      applyButton.disabled = !summary.readyToApply || hasUnreviewedChanges()
        || Boolean(remotePending || busy);
      applyButton.addEventListener('click', () => {
        if (!window.confirm('Je gaat ' + (summary.apply || 0)
          + ' administratieve correcties uitvoeren. Dit zijn geen echte '
          + 'inleveringen. Er worden geen boeken of verrijkte gegevens verwijderd. '
          + 'Bevestigen?')) return;
        run(async () => {
          const payload = await request(rootPath + '/' + encodeURIComponent(stage.id) + '/apply', {
            revision: stage.revision, confirm: true,
          });
          rememberResponse(payload);
        }, 'Bevestigde administratieve correcties worden opgeslagen…');
      });
      const cancelButton = button('Controle annuleren', 'btn btn--ghost');
      cancelButton.disabled = Boolean(remotePending || busy);
      cancelButton.addEventListener('click', () => {
        if (!window.confirm('Deze administratiecontrole annuleren?')) return;
        run(async () => {
          const payload = await request(rootPath + '/' + encodeURIComponent(stage.id) + '/cancel', {
            revision: stage.revision,
          });
          rememberResponse(payload);
        }, 'De controle wordt geannuleerd…');
      });
      controls.append(reviewButton, applyButton, cancelButton);
      const differences = Array.isArray(plan.differences) ? plan.differences : [];
      const openChoices = differences.filter(diff =>
        (assignmentResolutions.get(diff.id)?.action || diff.choice || 'pending') === 'pending');
      if (openChoices.length) {
        const keepOpen = button('Behoud huidige gegevens bij alle ' + openChoices.length
          + ' openstaande punten', 'btn btn--secondary');
        keepOpen.disabled = Boolean(remotePending || busy);
        keepOpen.addEventListener('click', () => {
          if (!window.confirm('Voor ' + openChoices.length + ' onduidelijke punten '
            + 'blijven de huidige registraties ongewijzigd. '
            + (summary.automatic || 0) + ' duidelijke Excelwijzigingen blijven '
            + 'voorgesteld en worden pas bij de definitieve bevestiging opgeslagen. '
            + 'Wil je deze keuze maken?')) return;
          run(async () => {
            const choices = new Map(assignmentResolutions);
            for (const diff of openChoices) {
              choices.set(diff.id, { id: diff.id, action: 'keep' });
            }
            const payload = await request(rootPath + '/' + encodeURIComponent(stage.id) + '/review', {
              revision: stage.revision, acceptWarnings: true, corrections: [],
              assignmentResolutions: [...choices.values()],
            });
            rememberResponse(payload, true);
            setNotice('Openstaande punten behouden. Controleer het voorstel en bevestig daarna de wijzigingen.');
          }, 'De onzekere registraties blijven behouden en het voorstel wordt gecontroleerd…');
        });
        controls.append(keepOpen);
      }
      if (summary.pending || hasUnreviewedChanges()) controls.append(make('p', 'hint',
        'Alleen echte uitzonderingen vragen een keuze. Je kunt ze afzonderlijk '
        + 'controleren of in één keer de huidige registratie behouden. '
        + 'Uitgestelde keuzes worden beheertaken. '
        + 'Sla je keuzes eerst op via “Mijn keuzes controleren”.'));
      results.append(controls);
      const exceptions = differences.filter(diff => !diff.automatic);
      const proposals = differences.filter(diff => diff.automatic);
      function renderReviewGroup(group, kind) {
        const list = make('div', 'bb-review__rowlist');
        list.dataset.reviewList = kind;
        const currentPage = kind === 'automatic' ? automaticPage : page;
        const maxPage = Math.max(0, Math.ceil(group.length / PAGE_SIZE) - 1);
        const shownPage = Math.min(currentPage, maxPage);
        if (kind === 'automatic') automaticPage = shownPage;
        else page = shownPage;
        for (const diff of group.slice(shownPage * PAGE_SIZE, (shownPage + 1) * PAGE_SIZE)) {
        const card = make('article', 'bb-review__row');
        card.dataset.reviewRowKey = 'difference:' + diff.id;
        card.append(make('strong', '',
          'Excelrij ' + diff.worksheetRow + ' · ' + (diff.title || 'Onbekend boek')));
        card.append(make('p', 'hint', [
          diff.author || '', diff.editionIsbn || '',
          diff.barcode || 'Geen individuele barcode',
        ].filter(Boolean).join(' · ')));
        if (diff.needsChoice === 'duplicate_excel_student_edition') {
          card.append(make('p', 'bb-review__reason',
            'Deze leerling krijgt in Excel meerdere exemplaren met hetzelfde ISBN. '
            + 'Kies welk exemplaar uitgeleend moet worden en behoud of controleer het andere.'));
        }
        if (diff.kind === 'issue') {
          const reasons = {
            ambiguous_physical_copy: 'Alle exemplaren met dit ISBN zijn al uitgeleend. Zonder bestaande match kan Boekenbaai niet veilig bepalen welke actieve uitlening gewijzigd moet worden.',
            ambiguous_existing_borrower: 'Meerdere exemplaren van deze ISBN-editie staan al bij dezelfde lener. Controleer de dubbele uitleenregistratie.',
            duplicate_physical_barcode: 'Dezelfde unieke exemplaarbarcode staat meerdere keren in het Excelbestand. Controleer of er werkelijk een extra exemplaar is.',
            physical_barcode_not_found: 'Deze individuele exemplaarbarcode ontbreekt in de bibliotheek, hoewel het ISBN al bekend is. Controleer de barcode.',
            conflicting_excel_borrowers: 'Excel vermeldt zowel een leerling als een klas als lener. Controleer welke registratie klopt.',
            multiple_class_contexts: 'Excel noemt meerdere of ongeldige klassen. Controleer de klasvermeldingen voordat je een vaste plek of uitlening kiest.',
            source_row_requires_review: 'Deze Excelrij bevat nog een conflict of onopgelost gegeven. Controleer de brongegevens bij de gewone boekimport.',
            physical_copy_not_found: 'Geen bestaand exemplaar gevonden met dit ISBN of deze exemplaarbarcode. Controleer de ISBN-gegevens; gebruik de gewone import als dit echt een nieuw boek is.',
            missing_valid_isbn: 'Het ISBN ontbreekt of is ongeldig.',
            title_author_mismatch: 'De titel of auteur verschilt van het opgeslagen boek.',
            edition_identity_mismatch: 'De barcode hoort bij een andere ISBN-editie.',
            duplicate_copy_rows: 'Meerdere Excelrijen verwijzen naar hetzelfde exemplaar.',
            copy_requires_single_excel_row: 'Deze Excelrij bevat meer dan één exemplaar.',
            borrower_not_uniquely_matched: 'De leerling of klas is niet eenduidig herkend.',
            fixed_location_needs_manual_identification: 'De vaste klaslocatie kan niet eenduidig worden herkend.',
            student_loan_records_disagree: 'Bestaande leerling- en uitleengegevens spreken elkaar tegen.',
          };
          card.append(make('p', 'bb-review__reason',
            reasons[diff.reason] || 'Handmatige controle vereist: ' + diff.reason));
        } else if (diff.kind === 'class_context') {
          card.append(make('p', 'bb-review__detail',
            'Excel vermeldt bij Klassen: ' + diff.className));
          const currentLoan = diff.beforeLoan?.type === 'none'
            ? 'Niet uitgeleend'
            : (diff.beforeLoan?.type === 'student' ? 'Leerling: ' : 'Klas: ')
              + (diff.beforeLoan?.name || 'Onbekend');
          card.append(make('p', 'bb-review__detail',
            'Huidige locatie: ' + (diff.beforeLocation || 'Niet geregistreerd')
            + ' · Huidige uitlening: ' + currentLoan));
          card.append(make('p', 'hint',
            'De kolom Klassen geeft niet aan of het boek vast in deze klas staat '
            + 'of tijdelijk door de klas wordt geleend. Kies de juiste betekenis. '
            + 'Er wordt niets aangepast voordat je de correctie bevestigt.'));
          if (!diff.classId) card.append(make('p', 'bb-review__reason',
            'Deze klas is niet eenduidig als klasaccount gevonden. Een vaste '
            + 'locatie kun je wel kiezen, maar een klasuitlening vereist eerst '
            + 'een herkenbaar klasaccount.'));
        } else {
          const label = diff.kind === 'loan' ? 'Uitlening' : 'Vaste locatie';
          const show = value => diff.kind === 'loan'
            ? (value.type === 'none' ? 'Geen uitlening geregistreerd'
              : (value.type === 'student' ? 'Leerling: ' : 'Klas: ') + value.name)
            : (value || 'Geen vaste locatie');
          card.append(make('p', 'bb-review__detail', 'Nu: ' + label + ' · ' + show(diff.before)));
          card.append(make('p', 'bb-review__detail', 'Excel: ' + label + ' · '
            + (diff.blankSource ? 'Geen gegevens ingevuld' : show(diff.after))));
          if (diff.description) card.append(make('p', 'hint', diff.description));
          if (diff.reason) card.append(make('p', 'bb-review__reason',
            'Niet veilig automatisch te corrigeren: ' + diff.reason));
        }
        const label = make('label', 'bb-review__field');
        label.append(make('span', '', 'Wat betekent dit verschil?'));
        const choice = make('select');
        const actions = [
          ...(!diff.automatic ? [['pending', 'Kies een beslissing']] : []),
          ['keep', 'Huidige gegevens behouden'],
          ['later', 'Later handmatig controleren'],
        ];
        if (diff.kind === 'class_context') {
          actions.splice(1, 0,
            ['class_fixed', 'Staat vast in ' + diff.className],
            ...(!diff.classId || diff.hasExplicitLoan ? [] :
              [['class_loan', 'Tijdelijk uitgeleend aan ' + diff.className]]),
            ['class_unrelated', 'Deze klasvermelding is niet van toepassing']);
        } else if (diff.kind !== 'issue' && !diff.reason) {
          actions.splice(0, 0, ['apply', diff.kind === 'loan'
            ? 'Uitlening uit Excel overnemen' + (diff.automatic ? ' (voorgesteld)' : '')
            : 'Vaste locatie uit Excel overnemen' + (diff.automatic ? ' (voorgesteld)' : '')]);
        }
        for (const [value, title] of actions) {
          const option = make('option', '', title);
          option.value = value;
          choice.append(option);
        }
        choice.value = assignmentResolutions.get(diff.id)?.action || diff.choice || 'pending';
        choice.addEventListener('change', () => {
          if (choice.value === 'pending') assignmentResolutions.delete(diff.id);
          else assignmentResolutions.set(diff.id, { id: diff.id, action: choice.value });
          render();
        });
        label.append(choice);
        card.append(label);
        list.append(card);
      }
        if (!group.length) list.append(make('p', 'hint',
          'Geen afzonderlijke controles nodig.'));
        const navigation = make('div', 'bb-review__pagination');
        if (group.length > PAGE_SIZE) {
          const prev = button('Vorige', 'btn btn--ghost');
          prev.disabled = shownPage === 0;
          prev.addEventListener('click', () => {
            if (kind === 'automatic') automaticPage--;
            else page--;
            render(true, kind);
          });
          const next = button('Volgende', 'btn btn--ghost');
          next.disabled = shownPage === maxPage;
          next.addEventListener('click', () => {
            if (kind === 'automatic') automaticPage++;
            else page++;
            render(true, kind);
          });
          navigation.append(prev, make('span', '',
            'Pagina ' + (shownPage + 1) + ' van ' + (maxPage + 1)), next);
        }
        return { list, navigation };
      }
      const exceptionsHeader = make('div', 'bb-review__section-heading');
      exceptionsHeader.append(make('h4', '',
        'Handmatig te beoordelen (' + exceptions.length + ')'));
      exceptionsHeader.append(make('p', 'hint',
        exceptions.length
          ? 'Alleen deze punten hebben geen betrouwbaar automatisch antwoord. '
            + 'Kies per punt of behoud de bestaande registratie in één keer.'
          : 'Geen handmatige controles nodig voor de bestaande registraties.'));
      results.append(exceptionsHeader);
      const manual = renderReviewGroup(exceptions, 'manual');
      results.append(manual.list);
      if (exceptions.length > PAGE_SIZE) results.append(manual.navigation);

      if (proposals.length) {
        const suggested = make('details', 'bb-review__suggested');
        suggested.open = automaticExpanded;
        suggested.addEventListener('toggle', () => {
          if (suggested.isConnected) automaticExpanded = suggested.open;
        });
        const loans = proposals.filter(diff => diff.kind === 'loan').length;
        const locations = proposals.filter(diff => diff.kind === 'location').length;
        suggested.append(make('summary', '',
          'Voorgestelde wijzigingen bekijken (' + proposals.length + ')'));
        suggested.append(make('p', 'hint',
          loans + ' uitleningen en ' + locations + ' vaste locaties. '
          + 'Deze voorstellen zijn al geselecteerd, maar worden pas na de '
          + 'definitieve bevestiging verwerkt. Je kunt een voorstel nog aanpassen.'));
        const automatic = renderReviewGroup(proposals, 'automatic');
        suggested.append(automatic.list);
        if (proposals.length > PAGE_SIZE) suggested.append(automatic.navigation);
        results.append(suggested);
      }
    }


    // Rebuilding a long review removes the focused row temporarily. Keep its
    // position in the viewport, rather than letting browser scroll anchoring
    // move the administrator to the top of the import panel.
    function render(resetListScroll = false, targetListKind = null) {
      const scrollY = Number(window.scrollY) || 0;
      // Import review may display both a scrollable exception list and a
      // separately scrollable list of proposals. Restore each independently.
      const originalLists = Array.from(results.querySelectorAll('.bb-review__rowlist'));
      const scrollPositions = new Map(originalLists.map(list =>
        [list.dataset.reviewList || '', list.scrollTop]));
      const focusedRow = document.activeElement?.closest?.('[data-review-row-key]');
      const focusedList = focusedRow?.closest?.('.bb-review__rowlist');
      const focusedListKind = focusedList?.dataset.reviewList || '';
      const rowKey = focusedRow?.dataset.reviewRowKey;
      const rowTop = focusedRow?.getBoundingClientRect().top;
      const rowTopInList = focusedRow && focusedList
        ? rowTop - focusedList.getBoundingClientRect().top : null;
      const focusedControlIndex = focusedRow
        ? Array.from(focusedRow.querySelectorAll('button, input, select, textarea'))
          .indexOf(document.activeElement) : -1;
      renderContents();
      if(typeof scheduleGuidedDraftSave==='function')scheduleGuidedDraftSave();
      if(typeof updateGuidedSaveStatus==='function')updateGuidedSaveStatus();
      const updatedLists = Array.from(results.querySelectorAll('.bb-review__rowlist'));
      const listFor = kind => updatedLists.find(list => (list.dataset.reviewList || '') === kind);
      for (const list of updatedLists) {
        const kind = list.dataset.reviewList || '';
        list.scrollTop = resetListScroll && (targetListKind === null || kind === targetListKind)
          ? 0 : (scrollPositions.get(kind) || 0);
      }
      if (resetListScroll) {
        const target = listFor(targetListKind || '');
        target?.scrollIntoView({ block: 'start', behavior: 'instant' });
        return;
      }
      const replacement = rowKey && Array.from(results.querySelectorAll('[data-review-row-key]'))
        .find(row => row.dataset.reviewRowKey === rowKey);
      const list = listFor(focusedListKind);
      if (replacement && list && rowTopInList !== null && list.contains(replacement)) {
        const nextRelativeTop = replacement.getBoundingClientRect().top
          - list.getBoundingClientRect().top;
        list.scrollTop += nextRelativeTop - rowTopInList;
      }
      const newTop = replacement && Number.isFinite(rowTop)
        ? window.scrollY + replacement.getBoundingClientRect().top - rowTop : scrollY;
      window.scrollTo({ top: Math.max(0, newTop), behavior: 'instant' });
      if (replacement && focusedControlIndex >= 0) {
        replacement.querySelectorAll('button, input, select, textarea')[focusedControlIndex]
          ?.focus({ preventScroll: true });
      }
    }

    function renderContents() {
      const activeStep=!stage||['cancelled','failed'].includes(stage.status)
        ?0:stage.status==='completed'?3
          :stage.mode==='unified_sync'?guidedStep:1;
      for(let index=0;index<stepNodes.length;index++){
        stepNodes[index].classList.toggle('bb-import__step--active',index===activeStep);
        const navigable=stage?.status==='open'
          &&stage.mode==='unified_sync'&&index>0
          &&!(index===3&&guidedStep===1);
        stepNodes[index].disabled=!navigable;
        if(index===activeStep)stepNodes[index].setAttribute('aria-current','step');
        else stepNodes[index].removeAttribute('aria-current');
      }
      const activeImport=Boolean(stage&&['preparing','open','reviewing','applying']
        .includes(stage.status));
      root.classList.toggle('bb-review--active',activeImport);
      header.querySelector('.hint').hidden=activeImport;
      enrichmentExtra.hidden=activeImport
        && !enrichmentExtra.closest('[data-bb-import-pane="enrichment"]');
      results.replaceChildren();
      deferredPanel.hidden=activeImport;
      form.hidden=activeImport;
      if (!stage) return;
      if (stage.status === 'preparing' || stage.status === 'reviewing' || stage.status === 'applying') {
        const messages = {
          preparing: 'Een boekimport wordt voorbereid. Dit scherm wordt automatisch bijgewerkt zodra de preview klaar is.',
          reviewing: 'De correcties worden opnieuw gecontroleerd. Beide sessies zien straks het resultaat.',
          applying: 'De gecontroleerde boeken worden opgeslagen. Start geen tweede import.',
        };
        results.append(make('p', '', messages[stage.status]));
        return;
      }
      if (stage.status === 'cancelled' || stage.status === 'failed') {
        results.append(make('p', '', stage.status === 'cancelled'
          ? 'Deze import is geannuleerd. Je kunt een nieuw Excelbestand kiezen.'
          : 'De import is beëindigd vanwege een fout. Je kunt opnieuw beginnen.'));
        return;
      }
      if (stage.status === 'completed') {
        const done = stage.result || {};
        if (stage.mode === 'unified_sync') {
          const complete=make('section','bb-import__complete');
          complete.append(make('h4','','3. Import afgerond'));
          complete.append(make('p','hint',
            'Alleen de geselecteerde onderdelen zijn bijgewerkt. Niet-geselecteerde '
            +'kolommen, lege Excelvelden en bestaande overige boeken zijn behouden.'));
          const stats=make('div','bb-import__stat-grid');
          for(const [count,label] of [
            [done.created||0,'Nieuwe exemplaren'],
            [done.correctedLoans||0,'Uitleningen aangepast'],
            [done.correctedLocations||0,'Vaste locaties aangepast'],
            [done.metadataUpdated||0,'Boekvelden bijgewerkt'],
          ]){
            const stat=make('div','bb-import__stat');
            stat.append(make('strong','',String(count)),make('span','',label));
            stats.append(stat);
          }
          complete.append(stats);
          const sourceLog=done.report?.automaticSourceDecisions||[];
          if(sourceLog.length){
            const audit=make('details','bb-import__selection-details');
            audit.open=automaticReceiptOpen;
            audit.addEventListener('toggle',()=>{
              if(audit.isConnected)automaticReceiptOpen=audit.open;
            });
            audit.append(make('summary','',
              'Automatische bronkeuzes en behouden gegevens ('+sourceLog.length+')'));
            audit.append(make('p','hint',
              'Hoge zekerheid: meerdere onafhankelijke ISBN-bronnen komen overeen. '
              +'Redelijke zekerheid: Boekenbaai kiest een veilige standaard. '
              +'Het volledige verslag blijft beschikbaar via de JSON-knop.'));
            const format=value=>typeof value==='string'?value
              :Array.isArray(value)?value.join(', ')
              :value&&typeof value==='object'?(value.value||JSON.stringify(value))
              :value===undefined||value===null?'leeg':String(value);
            for(const item of sourceLog.slice(0,automaticReceiptLimit)){
              const line=make('p','bb-review__detail',
                (item.isbn||'Onbekende ISBN')+' · '+item.field
                +' · '+(item.action==='keep'?'Bestaande behouden':'Bijgewerkt')
                +' ('+(item.confidence==='high'?'hoge zekerheid'
                  :item.confidence==='manual'?'beheerder':'redelijke zekerheid')+')'
                +' · '+format(item.before)+' → '+format(item.after));
              audit.append(line);
            }
            if(sourceLog.length>automaticReceiptLimit){
              const more=button('Nog '+Math.min(20,sourceLog.length-automaticReceiptLimit)
                +' keuzes bekijken','btn btn--secondary');
              more.addEventListener('click',()=>{
                automaticReceiptLimit+=20;
                automaticReceiptOpen=true;
                render();
              });
              audit.append(more);
            }
            complete.append(audit);
          }
          if(done.selectedParts){
            const selected=done.selectedParts;
            const labels=[];
            const untouched=[];
            for(const [key,label] of [['books','Nieuwe boeken'],['loans','Uitleningen'],
              ['locations','Vaste locaties']]){
              (selected[key]?labels:untouched).push(label);
            }
            const columnLabels={
              title:'Titels',author:'Auteurs',description:'Beschrijvingen',
              publisher:'Uitgevers',publishedYear:'Verschijningsjaren',
              pageCount:'Pagina-aantallen',language:'Taal',coverUrl:'Omslagen',
              easyReading:'Makkelijk lezen',suitableForExamList:'Examenleeslijst',
              tags:'Trefwoorden',manualThemes:'Thema’s',
            };
            for(const [field,label] of Object.entries(columnLabels)){
              (selected.fields?.[field]?labels:untouched).push(label);
            }
            const details=make('details','bb-import__selection-details');
            details.append(make('summary','','Wat is bij deze import meegenomen?'));
            details.append(make('p','bb-review__detail',
              'Geselecteerd: '+labels.join(', ')+'.'));
            details.append(make('p','hint',
              'Niet geselecteerd en ongewijzigd: '+untouched.join(', ')+'.'));
            complete.append(details);
          }
          if(done.deferred)complete.append(make('p','hint',
            done.deferred+' controletaken blijven voor later bewaard.'));
          complete.append(make('p','hint','Importnummer: '+(done.batchId||'onbekend')));
          if(done.report){
            const reportButton=button('Importverslag (JSON)','btn btn--secondary');
            reportButton.addEventListener('click',()=>{
              const blob=new Blob([JSON.stringify(done.report,null,2)],{type:'application/json'});
              const url=URL.createObjectURL(blob);
              const link=document.createElement('a');
              link.href=url;link.download='boekenbaai-import-'+done.batchId+'.json';link.click();
              setTimeout(()=>URL.revokeObjectURL(url),2000);
            });
            complete.append(reportButton);
          }
          results.append(complete);
          setNotice('De gezamenlijke import is afgerond.');
          return;
        }
        results.append(make('h4', '', stage.mode === 'assignment_reconcile'
          ? 'Administratieve correcties opgeslagen'
          : stage.mode === 'inventory_sync' ? 'Voorraadvergelijking voltooid' : 'Import voltooid'));
        results.append(make('p', '', (stage.mode === 'assignment_reconcile'
          ? (done.corrected || 0) + ' koppelingen gecorrigeerd, waarvan '
            + (done.correctedLoans || 0) + ' uitleningen en '
            + (done.correctedLocations || 0) + ' vaste locaties.'
          : done.created + ' fysieke exemplaren opgeslagen.'
            + (done.restoredLoans ? ' ' + done.restoredLoans + ' bestaande uitleningen overgenomen.' : ''))
          + ' Importverslag: ' + (done.batchId || 'onbekend')));
        if (done.report) {
          if (stage.mode === 'assignment_reconcile') {
            results.append(make('p', 'bb-review__detail',
              'Administratieve correcties opgeslagen zonder inlevering of wijziging van leesantwoorden.'));
            const postponed = Array.isArray(done.report.deferredDifferences)
              ? done.report.deferredDifferences : [];
            if (postponed.length) {
              const outstanding = make('section', 'bb-review__totals');
              outstanding.append(make('h4', '',
                postponed.length + ' controlepunt(en) toegevoegd aan Taken'));
              outstanding.append(make('p', 'hint',
                'De controlepunten blijven onder Taken → Boekimport controleren '
                + 'zichtbaar voor beheerders. Je kunt daar later een keuze maken '
                + 'zonder de Excel opnieuw te uploaden. Het importverslag kan ook '
                + 'als JSON worden gedownload.'));
              for (const item of postponed.slice(0, 25)) {
                outstanding.append(make('p', 'bb-review__detail',
                  'Excelrij ' + item.worksheetRow + ' · ' + item.title
                  + ' · ' + (item.barcode || item.editionIsbn || 'geen code')
                  + (item.reason ? ' · ' + item.reason : '')));
              }
              if (postponed.length > 25) outstanding.append(make('p', 'hint',
                'De overige ' + (postponed.length - 25)
                + ' verschillen staan in het volledige importverslag.'));
              results.append(outstanding);
            }
          } else if (done.report.fullyReviewed === false) {
            results.append(make('p', 'bb-review__detail',
              'De boekimport is opgeslagen, maar is nog niet volledig gecontroleerd.'
              + ' Er staan klassentaken open in het docentenportaal.'
              + (done.report.followupTasksCreated ? ' Nieuw: '
                + done.report.followupTasksCreated + ' taak/taken.' : '')));
          } else {
            results.append(make('p', 'bb-review__detail',
              'De import is volledig gecontroleerd; er zijn geen openstaande klassentaken.'));
          }
          const download = button('Download importverslag (JSON)', 'btn btn--secondary');
          download.addEventListener('click', () => {
            const blob = new Blob([JSON.stringify(done.report, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = 'boekenbaai-import-' + done.batchId + '.json';
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
          });
          results.append(download);
        }
        setNotice(done.report?.fullyReviewed === false
          ? 'De boeken zijn opgeslagen. De klascontext wordt door docenten of beheer gecontroleerd.'
          : 'De gecontroleerde import is afgerond.');
        return;
      }
      if(stage.mode==='unified_sync'){
        renderUnifiedSync();
        return;
      }
      if (stage.mode === 'assignment_reconcile') {
        renderAssignmentReconciliation();
        return;
      }
      const summary = stage.summary || {};
      const decisions = stage.decisions || { rows: [], summary: {} };
      const inventorySync = stage.mode === 'inventory_sync';
      const heading = make('div', 'bb-review__totals');
      heading.append(make('h4', '', inventorySync ? 'Voorraadvergelijking' : 'Controleoverzicht'));
      if (inventorySync) {
        heading.append(make('p', '', [
          (decisions.summary.addCopies || 0) + ' nieuwe exemplaren',
          (decisions.summary.unchangedEditions || 0) + ' edities ongewijzigd',
          (decisions.summary.blockedEditions || 0) + ' edities met controle nodig',
          (decisions.summary.omittedExistingCopies || 0) + ' bestaande exemplaren ontbreken in dit Excelbestand, blijven behouden',
          (decisions.summary.restoreLoans || 0) + ' gecontroleerde bestaande uitleningen overnemen',
          (decisions.summary.alreadyRecordedLoans || 0) + ' uitleningen al correct geregistreerd',
          (decisions.summary.previouslyImportedLoans || 0) + ' eerder overgenomen uitleningen inmiddels ingeleverd',
          (decisions.summary.classFollowups || 0) + ' Excelrijen krijgen een klascontroletaak',
          (decisions.summary.classContextsAlreadyReviewed || 0)
            + ' eerder gecontroleerde klascontexten blijven ongewijzigd',
        ].join(' · ')));
        heading.append(make('p', 'hint',
          'Excel-aantallen gelden als gewenste totaalvoorraad per ISBN. Er worden geen boeken verwijderd en geen bestaande uitleningen overschreven. Alleen expliciet getoonde, gecontroleerde ontbrekende uitleningen worden toegevoegd.'));
        if (decisions.summary.acknowledgedEditions) {
          heading.append(make('p', 'hint', decisions.summary.acknowledgedEditions
            + ' bestaande edities blijven na jouw expliciete keuze ongewijzigd.'));
        }
        if ((decisions.summary.omittedExistingCopies || 0) > 0) {
          const missing = make('details', 'bb-review__omitted');
          missing.append(make('summary', '', 'Bestaande boeken die ontbreken in dit Excelbestand (blijven behouden)'));
          for (const item of decisions.omittedEditions || []) {
            missing.append(make('p', 'bb-review__detail',
              item.title + ' · ' + (item.editionIsbn || 'ISBN onbekend') + ' · ' + item.copies
              + ' exemplaren, waarvan ' + item.borrowedCopies + ' uitgeleend'));
          }
          if ((decisions.omittedEditions || []).length >= 50) {
            missing.append(make('p', 'hint', 'De lijst toont maximaal 50 edities. De overige exemplaren blijven eveneens behouden.'));
          }
          heading.append(missing);
        }
      } else heading.append(make('p', '', [
        (summary.ready || 0) + ' klaar',
        (summary.warning || 0) + ' waarschuwing',
        (summary.conflict || 0) + ' conflict',
        (summary.unresolved || 0) + ' onopgelost',
        (summary.skipped || 0) + ' overgeslagen',
        (summary.physicalCopies || 0) + ' exemplaren',
      ].join(' · ')));
      const importedLoanCount = (decisions.rows || []).filter((row) =>
        row.canCreate && row.loanBorrower).length;
      const classTaskCount = (decisions.rows || []).filter((item) =>
        item.needsClassFollowup).length;
      if (!inventorySync && classTaskCount) {
        heading.append(make('p', 'bb-review__detail',
          classTaskCount + ' Excelrij(en) kunnen veilig worden geïmporteerd.'
          + ' De onduidelijke klascontext krijgt na het opslaan een aparte controletaak.'));
      }
      if (!inventorySync && importedLoanCount) {
        heading.append(make('p', 'bb-review__detail',
          importedLoanCount + ' bestaand(e) Excel-uitleenrecord(s) worden als uitgeleend aangemaakt. '
          + 'De oorspronkelijke uitleendatum is onbekend en wordt niet verzonnen.'));
      }
      if (stage.fileName) heading.append(make('p', 'hint', stage.fileName));
      results.append(heading);
      const controlBar = make('div', 'bb-review__controls');
      const warnLabel = make('label', 'bb-review__check');
      const warnCheck = make('input');
      warnCheck.type = 'checkbox';
      warnCheck.checked = warningsAccepted;
      warnCheck.disabled = mustRecheckWarnings;
      if (mustRecheckWarnings) warnCheck.title = 'Controleer eerst de aangepaste gegevens opnieuw.';
      warnCheck.addEventListener('change', () => { warningsAccepted = warnCheck.checked; render(); });
      warnLabel.append(warnCheck, document.createTextNode(' Ik heb alle waarschuwingen gecontroleerd en accepteer deze.'));
      const checkButton = button('Correcties controleren', 'btn btn--secondary');
      checkButton.disabled = Boolean(remotePending || busy);
      checkButton.addEventListener('click', () => run(async () => {
        const payload = await request(rootPath + '/' + encodeURIComponent(stage.id) + '/review', {
          revision: stage.revision, acceptWarnings: mustRecheckWarnings ? false : warningsAccepted,
          corrections: Array.from(corrections.values()),
          ...(inventorySync ? { inventoryResolutions: [...inventoryResolutions.values()] } : {}),
        });
        // Keep the current page and editor after checking corrected rows.
        rememberResponse(payload, true);
        setNotice('Correcties en waarschuwingen zijn opnieuw gecontroleerd.');
      }, 'Wijzigingen worden opnieuw geanalyseerd…'));
      const applyButton = button(inventorySync ? 'Synchronisatie bevestigen' : 'Definitief importeren', 'btn');
      currentApplyButton = applyButton;
      applyButton.disabled = !decisions.summary.readyToApply || hasUnreviewedChanges()
        || Boolean(remotePending) || busy;
      applyButton.addEventListener('click', () => {
        const count = inventorySync ? decisions.summary.addCopies || 0 : summary.physicalCopies || 0;
        const message = inventorySync
          ? 'Je voegt ' + count + ' ontbrekende exemplaren toe en registreert '
            + (decisions.summary.restoreLoans || 0) + ' bestaande, gecontroleerde uitleningen. '
            + 'De leenstatus van de geselecteerde fysieke boeken kan veranderen. '
            + 'Bestaande leningen worden niet overschreven en boeken worden niet verwijderd. Bevestigen?'
          : 'Je staat op het punt om ' + count + ' exemplaren toe te voegen, waarvan '
            + importedLoanCount + ' als al uitgeleend worden geregistreerd. '
            + 'Controleer de leerling/klas en het juiste exemplaar zorgvuldig. Bevestigen?';
        if (!window.confirm(message)) return;
        run(async () => {
          const payload = await request(rootPath + '/' + encodeURIComponent(stage.id) + '/apply', {
            revision: stage.revision, confirm: true,
          });
          rememberResponse(payload);
          void refreshEnrichmentStatus();
          void refreshBrave();
        }, 'Bevestigde boeken worden opgeslagen…');
      });
      const cancelButton = button('Import annuleren', 'btn btn--ghost');
      cancelButton.disabled = Boolean(remotePending || busy);
      cancelButton.addEventListener('click', () => {
        if (!window.confirm('Deze boekimport annuleren? Niet-opgeslagen correcties gaan verloren.')) return;
        run(async () => {
          const response = await request(rootPath + '/' + encodeURIComponent(stage.id) + '/cancel', {
            revision: stage.revision,
          });
          rememberResponse(response);
          setNotice('De import is geannuleerd. In een andere sessie wordt dit automatisch zichtbaar.');
        }, 'Import wordt geannuleerd…');
      });
      controlBar.append(warnLabel, checkButton, applyButton, cancelButton);
      if (!decisions.summary.readyToApply) {
        controlBar.append(make('p', 'hint', 'Importeren wordt pas mogelijk als alle conflicten zijn gecorrigeerd of overgeslagen en waarschuwingen zijn bevestigd.'));
      }
      results.append(controlBar);
      const rows = stage.rows || [];
      const maxPage = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
      page = Math.min(page, maxPage);
      const list = make('div', 'bb-review__rowlist');
      for (const row of rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
        const dec = decisions.rows.find((item) => item.index === row.index) || {};
        const card = make('article', 'bb-review__row bb-review__row--' + (row.status || 'unknown'));
        card.dataset.reviewRowKey = 'book:' + row.index;
        const first = make('div', 'bb-review__row-header');
        first.append(make('strong', '', 'Rij ' + row.sourceRowNumber + ' · ' + (row.book?.title || '(geen titel)')));
        first.append(make('span', 'bb-review__state', statusNames[row.status] || row.status));
        card.append(first);
        const originalIdentifier = row.book?.editionIsbn
          || row.identifierAnalysis?.explicit?.raw
          || row.identifierAnalysis?.legacy?.raw
          || row.identifierAnalysis?.ambiguous?.raw;
        card.append(make('p', 'bb-review__detail', [
          row.book?.author || '(geen auteur)',
          row.book?.editionIsbn || (originalIdentifier
            ? 'Ongeldig ISBN: ' + originalIdentifier : '(geen geldig ISBN)'),
          String(row.book?.quantity?.value || 1) + ' exemplaar/exemplaren',
        ].join(' · ')));
        const visibleThemes = Array.isArray(row.book?.manualThemes) && row.book.manualThemes.length
          ? row.book.manualThemes : row.book?.themes || [];
        if (visibleThemes.length) card.append(make('p', 'bb-review__detail',
          'Thema’s: ' + visibleThemes.join(', ')));
        const easyReadingSource = row.provenance?.easyReading;
        if (easyReadingSource?.source === 'excel') {
          // The agreed Excel rule is deliberately based on whether a cell is
          // filled, even when its literal content is 'nee' or 'false'.
          card.append(make('p', 'bb-review__detail',
            'Makkelijk lezen: ' + (row.book?.easyReading ? 'ja' : 'nee')
            + ' (Excel: ' + String(easyReadingSource.raw ?? '') + ')'));
        }
        if (inventorySync && dec.action) {
          const count = dec.action === 'add_copies'
            ? ' · +' + dec.addCopies + ' exemplaren totaal voor dit ISBN'
            : dec.action === 'combined' && dec.rowAddCopies
              ? ' · +' + dec.rowAddCopies + ' exemplaren vanuit deze rij'
              : dec.action === 'unchanged' ? ' · ' + dec.existingCopies + ' aanwezig'
                : '';
          card.append(make('p', 'bb-review__detail', (syncActions[dec.action] || dec.action) + count));
        }
        if (dec.previousClassFollowup) {
          card.append(make('p', 'bb-review__detail',
            'Deze klascontext is al door een medewerker gecontroleerd.'
            + ' De bestaande uitlening en eventuele inname blijven ongewijzigd.'));
        }
        if (dec.needsClassFollowup) {
          card.append(make('p', 'bb-review__detail',
            'Klasinformatie nog onduidelijk. Er wordt na bevestiging een gedeelde '
            + 'controletaak voor de betreffende klas of beheer aangemaakt.'
            + ' De uitleenstatus wordt niet automatisch gewijzigd.'));
        }
        if (dec.loanBorrower && (dec.canCreate || (inventorySync && dec.loanState))) {
          const already = dec.loanState === 'already_recorded';
          const returned = dec.loanState === 'previously_imported';
          card.append(make('p', 'bb-review__detail',
            (returned ? 'Deze oude Excel-uitlening is eerder verwerkt en inmiddels ingeleverd. Het boek blijft beschikbaar.'
              : already ? 'Uitlening staat al correct geregistreerd'
              : dec.loanState === 'existing' ? 'Dit bestaande fysieke exemplaar wordt als uitgeleend geregistreerd'
                : 'Dit nieuwe fysieke exemplaar wordt als uitgeleend geregistreerd')
            + ' · ' + (dec.loanBorrower.type === 'student' ? 'Leerling: ' : 'Klas: ')
            + dec.loanBorrower.name
            + (returned ? '' : ' · Oorspronkelijke uitleendatum onbekend')));
        }
        if (dec.reason && dec.reason !== 'skipped') {
          card.append(make('p', 'bb-review__reason', reasonNames[dec.reason] || dec.reason));
        }
        const issues = (row.issues || []).filter((issue) => issue.severity !== 'info');
        if (issues.length) {
          card.append(make('p', 'bb-review__issues', issues.map((issue) => issueNames[issue.code] || issue.code).join(' · ')));
        }
        const origin = ['title', 'author', 'editionIsbn'].map((field) => {
          const p = row.provenance?.[field];
          return p?.source ? field + ': ' + (p.header || p.source) : '';
        }).filter(Boolean);
        if (origin.length) card.append(make('p', 'hint', 'Bron: ' + origin.join(' · ')));
        const actions = make('div', 'bb-review__row-actions');
        if (inventorySync && dec.editionIsbn && dec.canKeepExisting === true
          && dec.action !== 'combined' && dec.action !== 'skipped') {
          const actionLabel = make('label', 'bb-review__field');
          actionLabel.append(make('span', '', 'Keuze voor deze bestaande ISBN-editie'));
          const choice = make('select');
          const defaultChoice = make('option', '', 'Excel volgen of verschillen eerst corrigeren');
          defaultChoice.value = '';
          const keepChoice = make('option', '', 'Huidige boeken behouden; Excel-verschil voor deze editie negeren');
          keepChoice.value = 'keep_existing';
          choice.append(defaultChoice, keepChoice);
          choice.value = inventoryResolutions.has(dec.editionIsbn) ? 'keep_existing' : '';
          choice.addEventListener('change', () => {
            updateInventoryResolution(dec.editionIsbn, choice.value === 'keep_existing');
            render();
          });
          actionLabel.append(choice);
          actions.append(actionLabel);
          if (dec.reason === 'reduction_requires_manual_review') {
            actions.append(make('p', 'hint',
              'Wil je echt exemplaren verwijderen? Doe dit bewust via het bestaande boekbeheer, met controle van eerdere uitleningen.'));
          }
        }
        const editButton = button(openEditor === row.index ? 'Invoer sluiten' : 'Rij corrigeren', 'btn btn--ghost');
        editButton.addEventListener('click', () => {
          openEditor = openEditor === row.index ? null : row.index;
          render();
        });
        if (row.issues?.some((issue) => issue.code === 'metadata_title_conflict') && row.book?.title) {
          const retainTitle = button('Excel-titel behouden', 'btn btn--secondary');
          retainTitle.addEventListener('click', () => {
            updateCorrection(row.index, 'title', row.book.title);
            render();
          });
          actions.append(retainTitle);
        }
        const skipLabel = make('label', 'bb-review__check');
        const skip = make('input');
        skip.type = 'checkbox';
        skip.checked = corrections.get(row.index)?.skip === true;
        skip.addEventListener('change', () => {
          toggleSkippedRow(corrections, skippedEdits, row.index, skip.checked);
          // Skipping the selected edition should not leave a hidden choice
          // that prevents the next server-side review from completing.
          if (inventorySync && skip.checked && row.book?.editionIsbn) {
            inventoryResolutions.delete(row.book.editionIsbn);
          }
          warningsAccepted = false;
          mustRecheckWarnings = true;
          if (openEditor === row.index && skip.checked) openEditor = null;
          render();
        });
        skipLabel.append(skip, document.createTextNode(' Deze rij overslaan'));
        actions.append(editButton, skipLabel);
        card.append(actions);
        if (openEditor === row.index && !skip.checked) editRow(row, card);
        list.append(card);
      }
      results.append(list);
      const navigation = make('div', 'bb-review__pagination');
      const prev = button('Vorige', 'btn btn--ghost');
      prev.disabled = page === 0;
      prev.addEventListener('click', () => { page -= 1; render(true); });
      const next = button('Volgende', 'btn btn--ghost');
      next.disabled = page === maxPage;
      next.addEventListener('click', () => { page += 1; render(true); });
      navigation.append(prev, make('span', '', 'Pagina ' + (page + 1) + ' van ' + (maxPage + 1)), next);
      results.append(navigation);
    }

    file.addEventListener('change',()=>{
      if(stage?.status==='cancelled'||stage?.status==='failed'){
        stage=null;
        results.replaceChildren();
      }
      updateSetupProgress(null);
      setNotice('');
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const selected = file.files?.[0];
      if (!selected) return setNotice('Kies eerst een Excelbestand.');
      if (selected.size > 25 * 1024 * 1024) return setNotice('Het Excelbestand is te groot (maximaal 25 MB).');
      // A previous cancellation must not remain visible underneath the
      // new import progress indicator.
      if(stage?.status==='cancelled'||stage?.status==='failed'){
        stage=null;
        results.replaceChildren();
      }
      setNotice('');
      updateSetupProgress('reading',0,selected.size);
      run(async () => {
        const encoded = await encodeFile(selected,(loaded,total)=>
          updateSetupProgress('reading',loaded,total));
        updateSetupProgress('analyzing');
        let pollBusy=false;
        const progressPoll=setInterval(async()=>{
          if(pollBusy||!setupProgress.isConnected)return;
          pollBusy=true;
          try{
            const active=(await request(rootPath+'/active')).stage;
            if(!active?.progress)return;
            const {completed,total,phase}=active.progress;
            if(phase==='finalizing')updateSetupProgress('finalizing');
            else if(phase==='analyzing'
              &&Number.isInteger(completed)&&Number.isInteger(total)
              &&total>0)updateSetupProgress('analyzing',completed,total);
          }catch{
            // A transient status request must never interrupt the import.
          }finally{pollBusy=false;}
        },900);
        let payload;
        try {
          const unified=importMode.value==='unified';
          const selection=selectedParts();
          if(unified&&!selection.books&&!selection.loans&&!selection.locations
            &&!Object.values(selection.fields).some(Boolean)){
            setNotice('Vink minimaal één onderdeel of boekkolom aan.');
            return;
          }
          payload = await request(rootPath, {
            file: encoded, fileName: selected.name,
            enrichIsbn: importMode.value !== 'reconcile' && metadata.checked
              &&(!unified||selection.books||Object.values(selection.fields).some(Boolean)),
            mode: unified?'unified_sync'
              : importMode.value==='reconcile'?'assignment_reconcile'
              : syncMode.checked?'inventory_sync':'create',
            ...(unified?{syncParts:selection,
              ...(selection.loans?{loanHistoryMode:loanHistoryMode.value,
                fullLoanSnapshot:completeLoans.checked}:{})}:{}),
          });
        } catch (error) {
          await syncStage();
          throw error;
        }finally{
          clearInterval(progressPoll);
        }
        rememberResponse(payload);
        const reusedFields=Number(payload.remembered?.fieldsReused||0);
        const reusedMetadata=Number(payload.decisions?.summary?.reusedPreviousMetadata||0);
        setNotice(reusedFields||reusedMetadata
          ?'Preview gereed. '+(reusedFields+reusedMetadata)
            +' eerdere goedgekeurde boekkeuzes herkend en veilig overgenomen. '
            +'Je kunt de keuzes nog controleren. De bibliotheek is nog niet gewijzigd.'
          :'Preview gereed. De bibliotheek is nog niet gewijzigd.');
      }, 'Het Excelbestand wordt gecontroleerd…').finally(()=>{
        updateSetupProgress(null);
      });
    });
    syncStage();
    void refreshDeferred();
    window.setInterval(syncStage, 1500);
    window.addEventListener('focus', syncStage);
    window.addEventListener('focus', refreshEnrichmentStatus);
    window.addEventListener('focus', () => {
      if (enrichmentExtra.open) void refreshBrave();
    });
    // One existing status timer, gated to the visible Brave panel.
    window.setInterval(() => {
      if (enrichmentExtra.open && !document.hidden) {void refreshBrave();void refreshCollection();}
    }, 8000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) syncStage();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
