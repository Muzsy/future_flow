---
status: canonical
owner: product
last_reviewed: 2026-12-01
related:
  - STATUS_HU.md
  - DEVELOPMENT_PLAN_HU.md
  - product/PRODUCT_HU.md
---

# Alterward roadmap

A roadmap jövőbeli prioritásokat és sorrendet rögzít. A jelenlegi állapotot a `STATUS_HU.md`, a részletes végrehajtási állapotot a `DEVELOPMENT_PLAN_HU.md` írja le.

## Kész, de kikapcsolt funkciók — állapot: 2026-12-01

Ez a lista azért van, hogy a megépített, de élesben kikapcsolt vagy elrejtett funkciók ne merüljenek feledésbe. Az élő értékek az éles konténerekből, csak olvasva származnak, 2026-12-01-én. Ha egy kapcsolót átállítasz vagy egy elemet elrejtesz, itt is jelöld.

Élesben bekapcsolva:

- `BILLING_ENABLED`, `BILLING_ENFORCEMENT`;
- `CLOSED_SITE_ENABLED`, `CLOSED_BETA_ENABLED`, `SERVICE_ACCESS_ENFORCEMENT`;
- `DISCOVERY_ENABLED`, `OFFICIAL_PUBLICATIONS_ENABLED`, `PUBLIC_COLLECTIONS_ENABLED`, `PUBLIC_EXTERNAL_EXPOSURE_ENABLED`;
- `PUBLIC_SCENARIOS_ENABLED`, `SCENARIO_PERSONALIZATION_ENABLED`;
- `PUBLIC_FORK_PERMISSION_ENABLED`, `PUBLIC_FORK_STARTS_ENABLED`;
- `STORY_DIRECTIONS_ENABLED`, `STORY_DIRECTION_POLITICS_ENABLED`, `SINGLE_PAGE_STORY_START`.

### Saját történet közzététele — P5

A teljes út: másolat → AI-ellenőrzés → kurátori ellenőrzés → közzététel. A `PUBLICATIONS_ENABLED` csak a teljes AI- és kurátori kapuval együtt kapcsolható be ([SETUP](SETUP.md)).

| Kapcsoló | Mit tesz | Mi kell a bekapcsoláshoz | Részletek |
| --- | --- | --- | --- |
| `PUBLICATIONS_ENABLED` | Az olvasó a saját történetéből ellenőrzött, nyilvános vagy titkos linkes példányt tesz közzé. Vissza is vonhatja. | `PUBLICATION_LINK_SECRET` (védett, 64 hex), a lenti AI- és kurátori kapu, `PUBLIC_REPORTS_ENABLED`, tulajdonosi döntés | [Publication/Confirm](PUBLICATION_CONFIRM_REPORT_HU.md) |
| `PUBLIC_REVIEW_JOBS_ENABLED` | Fizetős AI-előszűrés a mentett másolatra: személyes adat, kényes tartalom. Napi korlát: `PUBLIC_REVIEW_DAILY_LIMIT`. | OpenAI-keret, költségdöntés | [AI-ellenőrzés](PUBLIC_REVIEW_JOB_REPORT_HU.md) |
| `PUBLIC_CURATION_ENABLED` | Egy megbízható kurátor átnézi a másolat szövegét a sikeres AI-ellenőrzés után. | Kurátor (gyakorlatilag a tulajdonos) ideje, moderátori parancs | [Kurátori szövegellenőrzés](PUBLIC_TEXT_CURATION_REPORT_HU.md) |
| `PUBLIC_CONTENT_BUNDLES_ENABLED` | A történet és a kiválasztott döntési pontok közös, közzétehető csomagja. Erre épül a fork. | A fenti kapuk | [Tartalomcsomag](PUBLIC_CONTENT_BUNDLE_REPORT_HU.md) |
| `PUBLIC_CONTENT_REVIEW_JOBS_ENABLED` | AI-ellenőrzés a teljes csomagra. | OpenAI-keret | [Csomag AI-ellenőrzése](PUBLIC_CONTENT_REVIEW_JOB_REPORT_HU.md) |
| `PUBLIC_CONTENT_CURATION_ENABLED` | Kurátori ellenőrzés a teljes csomagra. | Kurátor ideje | [Csomag kurátori ellenőrzése](PUBLIC_CONTENT_CURATION_REPORT_HU.md) |
| `PUBLIC_FORK_CHECKPOINTS_ENABLED` | Anonimizált, futtatható döntési pont: innen más olvasó saját ágat indíthat egy közzétett történetből. | Közzététel élesben | [Fork checkpoint](PUBLIC_FORK_CHECKPOINT_REPORT_HU.md) |
| `PUBLICATION_REFRESH_ENABLED` | Közzétett történet frissítése: új, ellenőrzött példány, a régi visszavonása. | Közzététel élesben | [Snapshotfrissítés](PUBLICATION_SNAPSHOT_REFRESH_REPORT_HU.md) |

Elrejtett felületi elem:

- **„Prepare a story copy”** a privát történet oldalán. Ez a közzététel első lépése ([leírás](PUBLIC_PREVIEW_EDITOR_REPORT_HU.md)).
  - 2026-12-01-től csak akkor látszik, ha a `PUBLICATIONS_ENABLED` be van kapcsolva ([#256](https://github.com/Muzsy/future_flow/pull/256)), különben zsákutcába vinne.
  - A kapcsolóval magától visszajön.

Tulajdonosi döntés (2026-12-01): a közzétételt az első 10–20 felhasználó után vizsgáljuk újra: költség, moderálás, próbaút.

### Nyilvános olvasói funkciók — P5

| Kapcsoló | Mit tesz | Mi kell a bekapcsoláshoz | Részletek |
| --- | --- | --- | --- |
| `SAVED_LIVES_ENABLED` | Bejelentkezve egy nyilvános történet elmenthető a saját `/saved` listába. Kikapcsolva a nyilvános olvasó azt írja: „Saved lives are not available yet”. | Tulajdonosi döntés | [Mentés és link](SAVED_LIVES_AND_SHARE_REPORT_HU.md) |
| `PUBLIC_REPORTS_ENABLED` | Nyilvános történet bejelentése és moderátori döntés: elutasítás, figyelmeztetés, elrejtés, eltávolítás. | Moderátori folyamat. Közösségi közzététel előtt kötelező. | [Bejelentés és moderáció](PUBLIC_REPORTS_AND_MODERATION_REPORT_HU.md) |
| `PUBLIC_METRICS_ENABLED` | Nyilvános olvasások, mentések, bejelentések és közzétételek összesített mérése. | Az adatvédelmi tájékoztató ellenőrzése | [Aktivitásmérés](PUBLIC_ACTIVITY_METRICS_REPORT_HU.md) |

### Szcenáriók — P5/P6

| Kapcsoló | Mit tesz | Mi kell a bekapcsoláshoz | Részletek |
| --- | --- | --- | --- |
| `SCENARIO_VERSIONS_ENABLED` | Verziózott, saját szcenáriósablon: identitás, célok, szereplők, korlátok, ebből személyre szabható kezdőhelyzet. | Tulajdonosi döntés, katalógusstratégia | [ScenarioVersion](SCENARIO_VERSION_REPORT_HU.md) |

### Közös történetek (Shared) — P2/P4

| Kapcsoló | Mit tesz | Mi kell a bekapcsoláshoz | Részletek |
| --- | --- | --- | --- |
| `SHARED_CONTEXTS_ENABLED` | A közös történetek alapja: több olvasó egy közös keretben. | S3 kiadási kapu: adatvédelem, költség, meghívás | [Shared spec](plans/alterward_shared_context_implementation_docs/MASTER_SHARED_CONTEXT_SPEC_HU.md) |
| `SHARED_FRIEND_ENABLED` | Baráti közös történet, a P2 első típusa. | P2 belépési feltételei (lent) | ugyanott |
| `SHARED_CONNECTED_ENABLED`, `SHARED_WORLD_ENABLED` | A Shared további típusai (P4). | P2 tapasztalatai, külön termékdöntés | ugyanott |

### Kódban vagy tulajdonosi döntéssel korlátozott

- **Magyar nyelvű történetek:** a `packages/contracts/src/locales.ts` `enabledLocales = ['en']`. A felület magyar szövegei megvannak, de magyar élet nem indítható. Ez a P6 „további nyelvek” része.
- **A 16 régebbi hivatalos történet** élesben olvasható, de nem kereshető (`curation:exposure`, `none` mód). Tulajdonosi döntés 2026-12-01: csak a két mintatörténet kereshető.

## P0 — Documentation governance és canonicalization — DONE

Cél: több AI agent párhuzamos munkája determinisztikus source-of-truth mellett.

Elkészült:

- root `AGENTS.md`;
- docs router és governance;
- kanonikus STATUS/ROADMAP/PRODUCT/ARCHITECTURE;
- Shared + monetization konszolidáció;
- operations konszolidáció;
- ADR/archive rendezés;
- dokumentációs CI;
- az eredeti P01–P13 + Shared S0–S7 részletes terv kanonikus migrációja `DEVELOPMENT_PLAN_HU.md`-be.

## P1 — Meghívásos személyes éles indulás

**Állapot, 2026-12-01: éles.**

- A személyes szolgáltatás élesben fut, nyílt regisztrációval: 53 hely, 3 foglalt. A korábbi tízfős meghívásos hullámok helyett ez lett.
- Az árazás és a számlázás be van kapcsolva.
- 2026-11-25 óta az egyképernyős gyors indító az alap.
- 2026-11-30-án elindult a felhasználószerzés: kereshetőség, mérés, indulási anyagok. Külső felhasználó még nincs.
- Részletek: [STATUS_HU](STATUS_HU.md#kiadási-és-bétaállapot).

Az alábbi, 2026-11-01-i terv történeti leírásként marad meg.

**Tulajdonosi döntés — 2026-11-01:** végleges működésű személyes éles szolgáltatást készítünk, eleinte 10 új meghívottal, majd további tízfős csoportokkal. A teljes ingyenes/fizetős működés az első csoport előtt készül el; a nyílt önregisztráció szerveroldalon zárt marad. További csoport hozzáadása ugyanazon alkalmazás rendes felhasználókezelése, új bétaablak vagy keretreset nélkül.

A v9 C5 motor befagyasztott. Meglévő alap: teljes saját fiókos történetút PASS, működő háromfős béta, schema039 és backup/restore bizonyítékok, implementált billing-mag, a #128/#130/#129 main-integrációja saját zöld CI-kkel. Az utóbbi integrációs alap `a7b5296`; a legutóbb megőrzött serving-proof továbbra `e8693158`/schema039, billing OFF. A két állapot nem azonos.

A sorrend: tartós meghívás/admission és üzemeltetési kikapcsolás → teljes fizetési/felhasználói út, USD-költségvédelem és végleges feltételek → pontos forrás rolloutja és mért E2E → első tíz → mérés alapján következő tíz. Az elfogadott ajánlat 1 ingyenes fejezet, normál 14,99 USD bruttó/8 fejezet; az első tíz kijelölt fióknak három ciklusig 9,99 USD bruttó/5 fejezet. Későbbi csoportnak nincs automatikus kupon.

Az alkalmazandó N08-minőségi, privacy/security, költség- és recovery-kapuk érvényesek. A fizetős scope-ra a korábbi béta-helyettesítés nem automatikus; új API-méréshez külön számszerű engedély kell. A motor további finomítása és az archetípus-fejlesztés DEFERRED. A régi béta története és ledgerje változatlanul megőrzendő, átvezetése külön végrehajtási lépés.

Részletes munkacsomagok és acceptance: [master plan I01–I07](DEVELOPMENT_PLAN_HU.md#23-meghívásos-éles-indulás-munkacsomagjai--2026-11-01), P08 és B01. A nyílt önregisztráció később ugyanennek a szolgáltatásnak a hozzáférés-bővítése; nem Community/Shared aktiválás.

## P2 — Shared friend beta — a személyes indulás után

Cél: valós kétfős/baráti interakció tesztje, első körben öt baráti pár, legfeljebb 10 személy.

Belépési feltételek:

- P1 tapasztalatok értékelve;
- Shared privacy/personal impact retention szabályok ellenőrizve;
- downgrade lifecycle döntés lezárva;
- sponsored Guest UX és targeted invite E2E ellenőrizve;
- költség- és rate-limit monitorozás aktív.

A Shared beta első terméktípusa `friend_group`.

Részletes végrehajtás: `DEVELOPMENT_PLAN_HU.md` S3 + S7 sponsored Guest része + D01.

## P3 — Billing és személyes éles működés — P1 előfeltétele

Cél: a meglévő billing-alapot teljes személyes éles előfizetési szolgáltatássá integrálni. Ez a P1 előfeltétele, nem a Shared beta után következő munka.

A provider/fejezetmodell, SQL tároló, Checkout/webhook és generálási kapu alapja kész; a következő feladatok a felhasználói bekötés, minden elérhető generálás kapuzása, lemondás/visszatérítés, tartós konfigurációkezelés/kikapcsolás, élő Stripe/feltételek és a teljes mért út. A személyes árak elfogadottak; gazdaságossági feltevések továbbra méréssel ellenőrizendők. A billing az olvasást és az adatkontrollt nem teszi fizetési túszzá. A Shared tier és slot nem személyes fejezetkvóta.

Részletes végrehajtás: `DEVELOPMENT_PLAN_HU.md` B01 és I01–I06; termékszabály: [MONETIZATION_HU](product/MONETIZATION_HU.md).

## P4 — Shared relationship expansion

A friend beta után, mérési adatok alapján:

- romantic relationship;
- work project;
- hobby group;
- sports team.

A domainben meglévő típusok release-e külön termékdöntés. A séma létezése nem jelent automatikus termékaktiválást.

Részletes végrehajtás: `DEVELOPMENT_PLAN_HU.md` S4–S6.

## P5 — Community/public release expansion

A már meglévő publication/discovery/fork/curation/moderation infrastruktúra publikus termékbe vezetése csak külön release-gate után.

Fókusz:

- privacy és publikálási consent;
- moderation/abuse;
- Discovery minőség;
- fork attribution/provenance;
- public/private állapot egyértelműsége;
- valós retention és engagement mérés.

A P09–P12 technikai foundation jelentős része már elkészült; a publikus launchot a P13 gate kezeli.

Részletes végrehajtás: `DEVELOPMENT_PLAN_HU.md` P09–P13.

## P6 — Scale és platform expansion

Csak valós termékhasználat után:

- nagyobb Official/Scenario katalógus;
- további nyelvek;
- mobil kliens ugyanarra az API/domain alapra;
- kifinomultabb agent/tooling csak igazolt igény esetén.

## Nem aktuális infrastruktúra-cél

Jelenleg nem prioritás:

- vector DB alapú projektmemória;
- külön agent orchestrator;
- RAG a saját repository dokumentációjára;
- MCP-alapú központi projektmemória.

Előbb a Git repository kanonikus tudásrétegét kell stabilan használni.
