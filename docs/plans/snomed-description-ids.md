# SNOMED CT description IDs: options and implementation plan

Date: 29 November 2026. Status: phases 1 to 5 built and checked locally against release 43.2.0, not yet deployed. Phase 6 is deferred.

Decision 1 was answered: codelist entries record the concept ID and the chosen description ID, and show the chosen term. Existing codelists are not backfilled.

## Recommendation

Load the SNOMED CT **Description** and **Language reference set** files from the TRUD UK Monolith RF2 release into the codelist tool's Postgres database. The codelist tool owns the data and serves a small read-only API that GP Connect calls.

Keep using the NHS Terminology Server for search, hierarchy, ECL and validation. Only description data becomes local.

## What was checked

| Fact | Source |
|---|---|
| The NHS server's expansion designations carry no description IDs, and the ECL description ID filter returns 422 | Codelist tool `docs/terminology-server-migration.md`; GP Connect probe, 28 November |
| The codelist tool already holds `snomed_description_ids` (3.5 million IDs, no terms), seeded once from the last RF2 import and never refreshed | Local `codelist.dump`; migration 076 |
| It previously dropped description IDs in concept description lists and the matched term in description ID search, to save space | Same migration notes |
| It already has a TRUD client with checksum verification, a daily release check and an RF2 package importer (PCD, item 659) | `trudApi.ts`, `trudChecker.ts`, `pcdPackageImportService.ts` |
| The public syndication feed's SNOMED binaries are prebuilt Ontoserver indexes (about 2.9 GB zips). It listed no RF2 package | `syndication.xml`, fetched 29 November |
| TRUD item 1799 is the Monolith RF2 Snapshot (International, UK Clinical, Drug and Pathology), released about monthly, under the SNOMED CT UK affiliate licence. The item page says "Draft for Trial Use" | TRUD item and licence pages |
| The VPS is 4 vCPU, 8 GB RAM, shared by all your apps | VPS notes |

## Options

| Option | Gives description IDs and terms | Cost on the VPS | Verdict |
|---|---|---|---|
| **RF2 files into Postgres** | Yes, complete, including inactive | About 0.6 to 0.8 GB of database (estimate); no new service | **Recommended** |
| Syndication feed | Not as RF2 in the public feed. Its indexes are for running Ontoserver, which needs its own licence | Large | Not suitable. The pasted answer is wrong on this point unless an authenticated feed differs |
| Hermes | Concept descriptions and search return them. No documented lookup by description ID | A new Java service and its own index; memory needs not stated | Good fallback. Adds a second system to update |
| Snowstorm | Yes (per the pasted answer; not re-checked) | At least 8 GB RAM with Elasticsearch | Ruled out |
| Snowstorm Lite | Not stated in its documentation | About 500 MB RAM once indexed | Unproven for this need |

Why Postgres wins: you need two lookups (concept to descriptions, description ID to concept), both simple indexed queries, and the codelist tool already has most of the loading machinery. Choose Hermes only if you later want to replace the NHS server's search altogether.

## Design

```
TRUD item 1799 ──> codelist tool loader ──> codelist DB: snomed_terms
                                                  │
                          codelist tool UI <──────┤
                                                  │ /api/reference/v1  (token)
                                   GP Connect server ──> Create a Record, clinical views
```

An API rather than a shared database keeps your "one database and one role per app" convention, and GP Connect never depends on the codelist tool's schema. The trade-off is that description features pause if the codelist tool is down, so GP Connect must carry on without them.

### Table (migration 100)

`snomed_terms`

| Column | Notes |
|---|---|
| `description_id bigint` | Primary key |
| `concept_id bigint` | Indexed |
| `term text` | |
| `type smallint` | FSN or synonym |
| `active boolean` | Inactive rows are kept so old records still resolve |
| `nhs_acceptability smallint` | Preferred, acceptable or none, from the NHS realm language reference sets (clinical 999001261000000100, pharmacy 999000691000001104) |
| `module_id bigint`, `effective_time date` | |

No text search index: term search stays on the NHS server.

## Phases

### Phase 0: prerequisites (you)
1. Subscribe to TRUD item 1799 and accept its licence.
2. Confirm the codelist tool's `TRUD_API_KEY` is set in production.
3. Check free disk space on the VPS (`df -h`). The zip is several GB while loading.

### Phase 1: loader (codelist tool)
1. Download one release by hand and confirm the file names, column layout, which language reference set files it holds, and the zip size. Adjust the table if needed.
2. Migration 100: `snomed_terms` and a staging table.
3. `descriptionImportService.ts`: download with the existing `downloadTrudRelease`, then **stream** the files from the zip into staging with `COPY`. The PCD importer's `adm-zip` reads whole files into memory, which won't work at this size inside the 1 GB limit. New dependencies: `yauzl`, `pg-copy-streams`.
4. Before swapping staging into place, check: row count not more than 5% below the current one; every active concept in `snomed_concepts` has an NHS preferred term (report exceptions); known pairs resolve. A failed check leaves the old data live.
5. Register item 1799 with the release checker and import automatically, as PCD does. Add a manual "Load descriptions" button and show the loaded release on the admin overview. Delete the zip afterwards.
6. Tests with a tiny fixture zip.

Done when: all of the guidance's example IDs that are in the UK release resolve, a second run is harmless, and memory stays under the limit.

### Phase 2: codelist tool features
1. Point `resolveDescriptionIds` and `conceptByDescriptionId` at `snomed_terms`; show the matched term again.
2. Show description IDs, preferred and acceptable flags and inactive status in a concept's description list.
3. Add export columns: preferred term description ID, FSN description ID.
4. Once verified, drop `snomed_description_ids`.

### Phase 3: reference API (codelist tool)
- `GET /api/reference/v1/concepts/:conceptId/descriptions` returns the release, the preferred description and all descriptions.
- `POST /api/reference/v1/descriptions/lookup` takes up to 500 IDs and returns concept, term, type and active flag.
- Bearer token (`REFERENCE_API_TOKEN`), constant-time comparison, its own rate limit. No user or codelist data is reachable through it.

### Phase 4: GP Connect server
1. Optional settings `REFERENCE_API_URL` (production: `http://codelist:3000`) and `REFERENCE_API_TOKEN`.
2. Proxy routes under `/api/snomed/descriptions`, for signed-in users, with a small cache.
3. If unset or unreachable, return "unavailable"; nothing else changes.
4. Replace `resolveDescriptionIdToConcept`, which can't resolve inactive descriptions, keeping it as the fallback.

### Phase 5: Create a Record
1. `SnomedPicker` and `DmdPicker`: after a code is picked, load its descriptions and offer **Term**. Default to the synonym that exactly matches what was typed, otherwise the preferred term. Only active descriptions acceptable in the NHS realm are offered, never the FSN.
2. Draft model: store `{ descriptionId, preferredTerm }` beside each coded field (problem, allergy agent and reaction, vaccine, procedure, coded data, diary, investigation parts, consultation items, medication). Clear it whenever the code changes. Older drafts still load.
3. `generate/concept.ts` output:
   - `display` = NHS preferred term
   - `descriptionId` extension on the coding
   - `descriptionDisplay` only when the chosen term differs from `display`
   - `userSelected: true`, no `text`
   - With no description data: today's output
4. Confirm the extension URL against the STU3 StructureDefinition and the profile validator. Suppliers use both `fhir.hl7.org.uk` and `fhir.nhs.uk`.
5. Tests for the preferred term, a synonym, no data available, and a changed code.

Done when: choosing "Heart attack" produces the guidance's synonym example, and the app displays "Heart attack" when the record is loaded back.

### Phase 6: loaded records (optional)
1. Show the description ID beside the SNOMED code.
2. Warn when a description ID doesn't belong to its concept, or is inactive.
3. Include the original description ID in the transfer degrade note. Degrading currently removes the extension, so that ID is lost.

## Deployment and development

- Order: codelist tool (phases 1 to 3), run the first load, then GP Connect (4 and 5).
- On the VPS add `REFERENCE_API_TOKEN` to `/opt/vps/.env` and both compose services, then `docker compose up -d codelist gpc`.
- Local development: run the codelist tool on port 3000 and point GP Connect at it.
- Backups already cover the data through `pg_dumpall`; it can also be rebuilt from TRUD.

## Risks

| Risk | Handling |
|---|---|
| The NHS server and the loaded release differ | Show both versions. A concept missing locally gets no description ID |
| TRUD changes file layout | Validation fails before the swap; old data stays |
| Licence terms for showing content in publicly reachable apps | Read the affiliate licence at subscription; keep the API token-protected and the apps sign-in only |
| Load strains the shared VPS | Stream, run overnight, delete the zip |
| Item 1799 is marked "Draft for Trial Use" | If that matters, load Clinical and Drug releases (items 101 and 105) instead; confirm whether pathology content is then needed |

## Decisions needed

1. In the codelist tool, should each codelist entry **remember a chosen description** (and export it), or is it enough to view, search and export description IDs? The plan assumes the latter. Remembering them changes codelist history and versions.
2. Are you happy for GP Connect to depend on the codelist tool for this?
3. Should phase 6 be included?
