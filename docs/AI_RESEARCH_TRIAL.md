# AI research trial configuration (draft)

Disabled by default. No provider is activated by adding its key alone. The server requires BOEKENBAAI_AI_RESEARCH_ENABLED=true and valid explicit BOEKENBAAI_AI_RESEARCH_CONFIG JSON containing ai and search arrays. Each entry must include id, enabled=true, freeOnlyVerified=true, a stable quotaAccount identifier, explicit positive request and accounting-unit limits per minute/day/month, exact models for AI, and maxUnitsPerCall for search. Search accounting uses microdollars for Exa Lite and credits for Tavily Basic; the shared ledger's tokens field represents the selected unit (see unit). Cloudflare requires accountId and an @cf/ model. Actual account quotas, provider-side free-only settings, terms, units and model capabilities must be independently verified before activation. Never commit secrets; fixed BOEKENBAAI_<PROVIDER>_API_KEY environment variables supply credentials.

Admin-only trial API: GET /api/admin/book-enrichment/ai returns enabled status, sanitized quota data, eligible books with revisions and recent jobs. POST /start with bookId, revision, confirm:true, and limits (maxQueries 1–8, maxPages 1–12, maxAiRequests 1–16, maxSearchRequests 1–16). Same-origin check applies. Only one active job, each outbound request atomically reserved against provider and job limits. Planning leaves one AI call for analysis. POST /approve with jobId, reviewRevision as revision, selected claimIds and confirm:true stores approved claims separately. No catalogue field is overwritten. No provider response body, raw source text or search snippets in durable knowledge. Interrupted or paused jobs can be explicitly resumed through POST /resume with jobId, resumeRevision as revision and confirm:true, only within the original remaining allowances. Previously started search intents are not repeated. Page attempts (including failures and redirects) are reserved before fetching and persist across restarts. Only verified source URLs and progress are durable, not raw source bodies: on resume, revalidation consumes remaining page attempts. When no useful allowance remains, the job cannot resume; a new trial needs explicit authorization. No automatic repeat of interrupted provider requests. No student route. The trial is accessible in the existing enrichment workspace through the AI-onderzoeksproef panel; it loads status lazily, allows one book with explicit request limits, and supports revision-bound individual claim approval.

This is the first integrated trial path, not collection-wide autonomy. Still required before activation: provider account checks/benchmark, actual free-only limits (including Cloudflare neurons conversion), complete cross-workflow source/edition conflict coverage, automatic collection processing and full shared taxonomy consumption, cover selection including local validation and optional vision, and actual-title production trial. See the final implementation plan. Do not merge this draft until scope and tests are satisfied.

Cover trial: optional maxCoverCandidates (0–8) explicitly limits direct image-file assessments. Existing exact-ISBN sources and verified original pages contribute candidate URLs. Reservations are persisted before download; guarded existing downloader and dimension validation reject invalid files, and content hashes identify exact duplicates. Only metadata and measured dimensions/hash persist, not downloaded image bytes. Resolution rank is NOT visual edition confirmation. No replacement is performed by this draft implementation; full visual verification, sharper-quality measurement and safe selection/application remain required.

Optional cover vision: a provider must explicitly configure visionModels (subset of its exact models) and a verified visionInputTokenCeiling. Bounded locally validated PNG/JPEG/WebP bytes (maximum 2 MiB) are sent as inline data, never a remote URL, under the same AI request and provider reservations. Text-only models are skipped. The result is structured visual evidence bound to the exact image hash, not ISBN confirmation. Missing or inconsistent title/author, wrong side, visible mismatched ISBN or quality defects prevent confident suggestions; distinct designs remain unresolved. No automatic application yet. Real provider compatibility, accounting and image benchmark remain required. 

Safe edition application is a separate opt-in (BOEKENBAAI_AI_AUTO_EDITION=true, disabled by default). At successful job completion, freshly merged exact-edition evidence can fill genuinely empty page count, publisher, year or language from a currently verified BoekenBase/Bureau ISBN/EasyCB record, only when no historical/source/catalogue conflict or manual protection exists. Other copy conflicts and deliberate manual blanks block application. Existing fields are never replaced. Audit records store previous value/provenance and source, and the job's revision advances only after its own changes. This does not yet auto-approve model-derived narrative claims or replace covers. Enable only after trial/verification.

Missing-cover auto-fill is separately opt-in (BOEKENBAAI_AI_AUTO_COVER=true, default off). Only a missing unprotected cover with a current exact BoekenBase/EasyCB front-cover record and matching clean visual assessment may be applied. Existing covers on any same-edition copy and manual choices prevent application. The original verified bytes are stored through the existing content-addressed asset store without a second download; the final locked commit checks identity, source evidence, hash and asset availability again, records the previous state and updates the job revision. Existing-cover replacement and perceptual quality comparison remain follow-up work. Candidates measured before vision was available may be reassessed within a fresh download allowance; changed bytes invalidate earlier visual evidence.

Approved research topics now contribute to the existing deterministic Help me kiezen question selection and recommendation ranking through a shared read-only identity-bound consumer. Only approved canonical concepts with central/important/present relevance can add evidence; incidental, unknown, narrative and unapproved claims cannot. Parent topics can match specific evidence, never the reverse. Manual themes retain precedence and explicitly cleared themes suppress AI topic evidence. Both content-addressed advisor caches incorporate the approved trait snapshot. No new student AI calls or external data transfer.

Catalogue read API: GET /api/books and GET /api/books/:id expose a read-only researchTopics array containing only approved canonical subject/theme/genre/activity/story-element/reading-trait/motif labels, IDs and relevance. Hidden/private copies, manually suppressed themes, unknown and incidental proposals are excluded. The optional exact topic query parameter accepts known synonyms and matches descendants without reverse broad-to-specific matching. Existing title/author search and editing behavior remain intact; the redesigned book card and topic-filter UI are part of the planned UX PR. No raw research evidence or learner data is added to the catalogue response.

Legacy exact-edition enrichment now checks the same durable AI research evidence before writing. Free comparison, individual ISBN trial, legacy EasyCB application and Brave page application cannot bypass an already recorded source conflict or apply a value contradicting a known observation. Comparison previews surface the recorded conflict, including conflict flags for which individual values have been evicted. Unrelated safe fields remain available. Direct manual book editing remains available for an explicit correction.

Existing exact-ISBN source records now contribute selected already stored public description/keyword/subject/category fields to the bounded analysis corpus, even when web search returns no candidates. No extra ISBN request or page allowance is needed for cached records; original pages retain priority in the text budget. Provenance uses an actual source URL when present, otherwise the named provider. No invented URLs, copied raw provider objects, private notes or durable prompt/response bodies. Actual external use still requires verified provider settings and the live trial.

Existing-cover comparison: explicitly configured pairVisionModels can receive two bounded images, reserving twice the verified single-image token ceiling. Only an unprotected, locally cached cover with public metadata provenance is eligible for comparison with a currently verified BoekenBase/EasyCB candidate. The existing bytes are read by validated content hash. Comparison distinguishes same/different/unknown design, quality and defects; auto upgrade is a separate opt-in (BOEKENBAAI_AI_AUTO_COVER_UPGRADE=true, default off). A clean candidate of the same design must be materially better (both dimensions at least 1.5x or an identified defect removed without reducing dimensions), with exact hash, source and live revision checks. No change when uncertain, another edition/printing may be involved, or a sibling has a protected/different cover. Audit records previous reference; actual local file retention/rollback and real image benchmarks remain to be verified before enabling. No new dependency; perceptual comparison is via configured pair vision, not a local pixel similarity algorithm.

Collection research queue (first controlled series, max 20 editions per confirmation): a read-only plan prioritizes incomplete books, deduplicates by edition identity, skips previously attempted unchanged editions, excludes hidden/private copies, and shows the sum of all per-book request caps. Exact preview revision and active administrator confirmation are required. Sequential jobs reuse existing durable quotas and leases. A partial/quota/error/interruption pauses the series; resume continues remaining queued editions without resetting any allowance, while individual interrupted jobs remain available separately when the series is finished. Pause finishes the current job; cancel prevents further jobs. Open proposals and resumable jobs are not evicted to make room. Later autonomous import-triggered collection handling remains part of #463. No live requests performed.

Collection management UI and admin HTTP routes: /batch/preview, /batch/start, /batch/control. Preview lists chosen titles and total maxima; confirmation binds the exact plan revision. Progress reports queued/running/review/complete/exception/cancelled counts and consumed allowances. Pause, resume remaining titles, or cancel waiting titles. All stored results can be found through title/author/ISBN search and pagination; outstanding reviews are shown first. No additional job is started by merely opening the UI.

Opt-in deterministic knowledge application (BOEKENBAAI_AI_AUTO_KNOWLEDGE=true, default off): explicit known keywords/subjects from currently verified exact ISBN BoekenBase/EasyCB records can be recorded directly as approved canonical concepts with present relevance and named provenance; no model call is needed for this decision, even if a separate analysis fails. Unrecognized terms, source categories, narrative details, relevance upgrades and content warnings still require review. Manual/cleared themes and explicitly protected enrichment tags are respected, and existing approved concepts are not duplicated. No automatic claim of centrality or use of unapproved generated prose.

A global pause during the last search or while reserving a source page is treated as an interruption. Only bounded unverified HTTPS candidate references are checkpointed separately from verified source URLs, not search snippets or source bodies. A resumed job reuses those links under the original remaining page and AI allowance; links must still pass the guarded fetch/parser and exact identity check. The prior search is not charged again. Older valid review revisions advance only after controlled automatic changes to the identical live book; manual/stale revisions remain blocked. Review selections persist during status polling until saved or no longer valid.

On-demand free ISBN research uses the existing shared source gate and provider adapters. maxIsbnLookups (0–4; absent means disabled) counts logical ISBN lookups, not raw HTTP requests. Previously terminally checked sources are reused; BoekenBase, Bureau ISBN, EasyCB if configured and Open Library may be queried within the explicit allowance. Credential-dependent Google Books/ISBNBarcode are not newly activated by this path. Each attempt is durably reserved before the request, never repeated automatically in the same job; exact-identity responses use existing check storage and immediately contribute to the shared conflict/cover/content evidence. The UI shows the separate individual and aggregate lookup limits. A skipped gate/busy source or interrupted result is not claimed as a successful lookup.


Automatic cover rollback: audit entries now have stable IDs, and the original local asset remains referenced by garbage collection until restoration. The admin-only same-origin POST /cover/rollback requires auditId, the current book revision and explicit confirmation. It permits only the latest non-restored automatic change whose edition, exact cover references and metadata provenance still match. A previous local asset must still validate; no replacement download or external provider is used. It is also available with AI disabled. Restoration protects the result as an explicit manual cover choice (including a deliberate empty cover) and records the actor and time. Active research or global import pause blocks restoration; stale or manually changed covers are not overwritten. Original asset retention is intentionally not time-limited, bounded by the existing audit limit. Real image benchmarks and live provider verification remain required before activation.


Controlled text-model benchmark: select a configured exact provider/model in the AI trial panel. The existing master AI research switch and verified free-only provider settings are required. The server fixes the allowance to one AI request, zero search/ISBN/page/image requests and disables all automatic application and proposal approval. Only previously checked public exact-ISBN sources are used. A versioned corpus hash binds the same ordered evidence to a queued run; if the stored sources change before execution, it ends without any provider call. Compare results with the same full hash (short code in UI) and benchmark version. The report includes exact model, provider-reported token count, conservative reserved token count, elapsed milliseconds and request status, without prompt/response or credentials. The normal durable provider ledger and job reservation apply, including on failure. Model quality still requires comparing source-grounded proposed content against a manual reference. A benchmark on stored sources is not the live end-to-end search/vision trial. No provider has been activated by adding this code.


2026-12-03: Review follow-up: expired research leases are reconciled inside the local rollback transaction, before the active-job check. Benchmarks may evict only disposable benchmark history; normal research removes disposable benchmarks first. Neither a full benchmark history nor an interrupted benchmark causes a regular completed job to be removed by a new benchmark. Regression tests cover the 600-job retention boundary.

Small free-tier context: the optional server-side `analysisInputBytes` field in BOEKENBAAI_AI_RESEARCH_CONFIG accepts integers 2000–24000 (default 24000). It bounds the actual UTF-8 JSON model input, including encoding overhead, while retaining prefixes from multiple independently verified sources. The provider reservation still includes the system instruction, output allowance and safety overhead. Benchmark protocol v2 always uses 3800 input bytes for equal comparisons; source count and hash describe the actual submitted corpus. For initial Groq tests, use 3800 if the verified account TPM supports the complete conservative reservation; never raise a provider quota just to make a task fit. Broader input can be configured after verifying a higher free limit. Clipping is a bounded first analysis, not a claim that all source information has been read.


## Eerste echte proef: Groq + Tavily (voorbereid op 3 december 2026)

Dit is een uitvoerbaar kandidaatprofiel voor de eerste gecontroleerde proef, **geen verklaring dat de accounts al ingesteld zijn**. Groq documenteert voor GPT-OSS 20B en 120B een Free Plan met 30 RPM, 1.000 RPD, 8.000 TPM en 200.000 TPD per model; controleer de werkelijke account-/organisatielimieten voordat de configuratie wordt geactiveerd. Tavily publiceert 1.000 gratis credits per maand, Basic Search kost één credit. De gratis Researcher-limiet is 100 RPM. De onderstaande lokale proefmaxima zijn opzettelijk veel lager en gelden gedeeld per provider; het maandmaximum voor Groq is een extra lokale grens, geen beweerd providerquotum.

Bronnen gecontroleerd op 3 december 2026:
- https://console.groq.com/docs/rate-limits
- https://console.groq.com/docs/billing-faqs
- https://console.groq.com/docs/legal/services-agreement
- https://console.groq.com/docs/model/openai/gpt-oss-20b
- https://console.groq.com/docs/model/openai/gpt-oss-120b
- https://docs.tavily.com/documentation/api-credits
- https://docs.tavily.com/documentation/rate-limits
- https://docs.tavily.com/documentation/api-reference/endpoint/search

### Account- en serverconfiguratie

1. Controleer in Groq Console (https://console.groq.com/keys) dat het account op Free blijft, beide model-ID's werkelijk beschikbaar zijn, de gebruikslimieten minstens de hieronder gekozen maxima toelaten en betaalde verwerking niet is ingeschakeld. Groq uitsluitend door volwassenen gebruiken voor openbare boekinformatie in het beheer; geen leerlingverkeer. Controleer de model- en providerrechten voor deze concrete toepassing.
2. Controleer bij https://app.tavily.com/ dat Researcher/Free actief is, betaalde aanvulling uitstaat en het resterende gratis saldo de proef dekt. Gebruik één API-key per gekozen provider; geen sleutels bijmaken om limieten te omzeilen.
3. Bewaar sleutels alleen in de private omgevingsvariabelen van de bestaande Sliplane-service: BOEKENBAAI_GROQ_API_KEY en BOEKENBAAI_TAVILY_API_KEY. Geen sleutels in GitHub, screenshots, rapporten of chat. Gebruik vaste niet-geheime quotaAccount-labels voor dezelfde werkelijke accounts. Verander deze labels niet om een limiet te resetten.
4. De onderstaande JSON is een **uitgeschakeld voorbeeld** voor BOEKENBAAI_AI_RESEARCH_CONFIG. Stel enabled en freeOnlyVerified pas op true na controle van de werkelijke gratis accountinstellingen. Houd de master switch BOEKENBAAI_AI_RESEARCH_ENABLED=false zolang CI, review, accountcontrole en gecontroleerde deployment niet afgerond zijn. De vier automatische flags BOEKENBAAI_AI_AUTO_KNOWLEDGE, BOEKENBAAI_AI_AUTO_EDITION, BOEKENBAAI_AI_AUTO_COVER en BOEKENBAAI_AI_AUTO_COVER_UPGRADE blijven false tijdens de eerste proef.

```json
{
  "analysisInputBytes": 3800,
  "ai": [
    {
      "id": "groq",
      "enabled": false,
      "freeOnlyVerified": false,
      "quotaAccount": "boekenbaai-groq-account",
      "models": [
        "openai/gpt-oss-20b",
        "openai/gpt-oss-120b"
      ],
      "limits": {
        "requestsPerMinute": 1,
        "requestsPerDay": 12,
        "requestsPerMonth": 48,
        "tokensPerMinute": 8000,
        "tokensPerDay": 96000,
        "tokensPerMonth": 384000
      }
    }
  ],
  "search": [
    {
      "id": "tavily",
      "enabled": false,
      "freeOnlyVerified": false,
      "quotaAccount": "boekenbaai-tavily-account",
      "maxUnitsPerCall": 1,
      "limits": {
        "requestsPerMinute": 4,
        "requestsPerDay": 20,
        "requestsPerMonth": 100,
        "tokensPerMinute": 4,
        "tokensPerDay": 20,
        "tokensPerMonth": 100
      }
    }
  ]
}
```

Dit is alleen een profiel voor de eerste proef. Een afzonderlijke betaalde fallback, extra modelaccount of automatisch opgewaardeerd tegoed is niet toegestaan. Geen nieuwe reserveringen wanneer een provider geen geverifieerde gratis verwerking kan garanderen. Cloudflare Workers AI blijft kandidaat (https://developers.cloudflare.com/workers-ai/platform/pricing/); eerst modelafhankelijke neuronberekening en accountinstellingen verifiëren. Gemini blijft kandidaat, niet automatisch geactiveerd: https://ai.google.dev/gemini-api/terms en https://ai.google.dev/gemini-api/docs/pricing; de voorwaarden voor leeftijd, Europese gebruikers en gescheiden beheer moeten op de daadwerkelijke toepassing worden beoordeeld. Een betaalmiddel op zich is geen bezwaar; ongecontroleerde betaalde verwerking wel.

### Uitvoering en acceptatie

- Vooraf: bewaar een back-up van de database en controleer exact welke commit is uitgerold. Geen productie- of leerlinggegevens naar de provider. Kies een bestaande editie met voldoende al gecontroleerde openbare ISBN-inhoud. Vergelijk 20B en 120B afzonderlijk op dezelfde volledige corpus-hash. Eén modelverzoek per proef. De gekozen lokale RPM/TPM-grens betekent dat nieuwe verzoeken binnen een nog volle minuut worden geweigerd.
- Eerste reguliere proef op één editie: maxQueries=2, maxSearchRequests=2, maxPages=4, maxAiRequests=1, maxCoverCandidates=0, maxIsbnLookups=0. Eén analysemogelijkheid en deterministische zoekplanning; geen auto-apply. Controleer vooraf of de editie al bruikbaar bronmateriaal heeft. Test later een ontbrekende editie met expliciet bevestigde extra gratis ISBN-opvragen.
- Handmatig referentieonderzoek: beoordeel identiteit (titel/auteur/ISBN), feitelijke juistheid, volledigheid van relevante onderwerpen en trefwoorden, Nederlandse formulering, bronbewijs per claim, ongefundeerde claims, en samenhang van beschrijving. Controleer dat een opgeslagen bronfragment werkelijk de voorgestelde claim ondersteunt; aanwezigheid van een letterlijk fragment alleen bewijst de semantische relatie niet. Leg de feitelijke resultaten vast, zonder onnodige reproductie van auteursrechtelijk beschermde teksten.
- Registreer per run: exacte editie, provider/model, corpus-hash, status, gemelde en gereserveerde tokens, duur, aantal zoek- en AI-verzoeken, bronverwijzingen, aantal correcte/onjuiste/onzekere claims, ontbrekende relevante informatie, verschil in gratis accountverbruik, bevestigde kosten. Een onbereikbaar model, ontbrekende bron of geweigerde reservering geldt niet als geslaagde proef.
- Eerste kandidaat-edities om in het werkelijke catalogusoverzicht te verifiëren: ISBN 9789048846757 (eerder paginatalconflict) en ISBN 9789044727524 (eerder gevonden balletinformatie). Gebruik geen fictieve productie-edities of leerlinggegevens. Laat de volgende selectie uiteenlopende boektypen, talen en metadata-kwaliteit dekken.
- Pas nadat de tekstproef correct werkt: beeldprovider afzonderlijk verifiëren, beperkte echte omslagvergelijking, daarna eventueel gecontroleerde automatische toepassing. Geen bulkcollectieverrijking zolang deze proef niet geslaagd is. De offline HTTP-regressie met nagebootste providers vervangt geen echte providerproef.

### Invulstaat resultaten

| Run / ISBN | Model en corpus | Correct / onjuist / onzeker | Ontbrekende gegevens | Verzoeken en tokens | Duur | Accountverbruik / kosten | Besluit |
|---|---|---|---|---|---|---|---|
| Nog niet uitgevoerd | | | | | | | |


4 december 2026: de echte productieproef op 9789044727524 gebruikte drie Groq-verzoeken (13.680 gereserveerde tokens) en één Tavily-credit, zonder bruikbare claims of geverifieerde webpagina's; boekrevisie onveranderd. PR #463 corrigeert JSON-uitvoer, analysemetingen en diagnosestatussen. Aanvullend: begrensde bronpogingdiagnostiek zonder brontekst, zichtbare effectieve automatische instellingen en providerplafonds, en een specifiek veilig titelgeval voor de reeks Lezen is te gek met exact ISBN en volledige auteur. Losse ongeldige claims worden afgewezen zonder andere geldig onderbouwde voorstellen te verliezen; benchmarkprotocol 4. Historische afwijsredenen kunnen niet worden teruggehaald. Geen nieuwe externe verzoeken bij deze correctie.


Vervolg #463: naast directe bronpagina's worden relevante openbare Tavily Basic-zoekfragmenten (https://docs.tavily.com/documentation/api-reference/endpoint/search; direct teruggegeven snippets binnen hetzelfde zoekverzoek) afzonderlijk als voorlopige werkbron geanalyseerd. De bron moet de titel en volledige auteur voldoende lokaal identificeren; losstaande snippets worden niet samengevoegd om identiteit te creëren. Maximaal vier fragmentbronnen in de geheugensessie, geen ruwe tekst in de database, nooit editie- of omslagbewijs. Voorstellen blijven gemarkeerd als zoekfragment en vereisen expliciete bevestiging van onafhankelijke controle bij handmatige goedkeuring. De actuele providerplafonds, flags en gevalideerde SLIPLANE_COMMIT_HASH zijn zichtbaar in beheer (https://docs.sliplane.io/services/deploying-a-service/). Standaardwaarden van de losse proef zijn 2 zoekrichtingen, 2 zoekverzoeken, 1 AI-verzoek, 4 bronpogingen, 0 omslagen en 0 ISBN-opvragen. Benchmarkprotocol 5 vanwege gewijzigde instructie. Geen aanvullende credits of live verzoeken gebruikt voor deze codewijzigingen.


Bronbudget per zoekrichting: bij de eerste proef met twee richtingen en vier bronpogingen blijft in beginsel twee pogingen per richting beschikbaar (ongebruikte ruimte kan naar de volgende richting). Mislukte pogingen en redirects tellen nog steeds binnen het totale oorspronkelijke maximum. Regressie: vier mislukte pagina's verdeeld over twee zoekrichtingen, beide zoekopdrachten uitgevoerd, geen budgetverhoging.


### Combined schema and content correction (PR #464, benchmark protocol 7)
The protocol-5 retest produced zero accepted benchmark claims and nine integrated proposals, including one provisional search-fragment claim. Protocol 6 introduced the strict Groq response schema, Dutch instruction, exact source IDs and rejection counts. Protocol 7 also prioritizes substantive book content: a short narrative in own words, named characters with actions/roles rather than isolated names, setting/conflict/structure/motifs when supported, followed by short searchable topics. One source excerpt must support the complete proposed claim. No invented narrative or automatic approval. Short inputs may use up to 2800 completion tokens instead of 1800 when the conservative 8000-token ceiling permits; the existing durable provider/job caps remain authoritative. Synthetic regression fixtures check actual request structure, richer proposal storage and invalid quote rejection, not model reasoning quality. Benchmark protocol change invalidates older queued comparisons. Production acceptance still requires repeating the same two benchmarks and integrated book test under approved request maxima, checking actual Dutch descriptions and source-backed character/action details, followed by a small diverse collection trial if successful. No live calls or production data changes in this PR.


### Follow-up after PR #464 production test (4 December 2026)
Protocol 7: Groq 20B stored-source benchmark provider_error; 120B returned 15 Dutch proposals (1,840 reported tokens); Tavily + 20B reached output_limit (3,838 total reported tokens). Three Groq requests, two Tavily requests, 19,681 reserved tokens; total billed/provider usage not independently verified. Do not equate total tokens with completion tokens. Protocol 8 gives Groq 120B precedence over 20B for content analysis when both are already configured; no change to explicit benchmarks, plan requests, other providers, or quota gates. Prompt prioritizes a coherent summary and concrete actions, distinguishes anthology stories, restricts motif claims to evidenced recurrence and asks for at most 16 relevant proposals rather than 40. Output allowance is adaptive up to 4,096 tokens for short corpora, within actual provider and job caps; no account limit increase. Persist only bounded HTTP status, allowlisted error classifications, completion/ reasoning token counts and finish reason if available; no raw provider errors or model reasoning. Full benchmark hash and protocol visible in admin. No incomplete JSON is applied. Existing source verification and separate fragment confirmation remain unchanged. Next production acceptance: one regular Tavily + 120B trial on the same book, not another round of both model benchmarks; explicit maximum 1 Groq request and 2 Tavily basic credits, 4 page attempts, no automatic approval or writes. Evaluate summary, exact actions, source support, source fragments, Dutch text and diagnostics; if successful, a separate authorized diverse-title trial. No provider requests made during development. Groq reference: https://console.groq.com/docs/api-reference and https://console.groq.com/docs/errors.
