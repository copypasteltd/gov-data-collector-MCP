# Source evidence / 源码证据

Baseline source commit: 7ba6e551f82b2682fd5b1c1fee98d24275487ae8. Static source model, not a running deployment attestation.
No live credentials, host addresses, machine-local paths or production IDs are used.

## Nodes

| Semantic ID | Source |
|---|---|
| clients | [build/src/http.ts:94–159](<../../../build/src/http.ts#L94-L159>) |
| http | [build/src/http.ts:76–162](<../../../build/src/http.ts#L76-L162>) |
| auth | [build/src/auth.ts:6–32](<../../../build/src/auth.ts#L6-L32>) |
| mcp | [build/src/mcp.ts:12–25](<../../../build/src/mcp.ts#L12-L25>) |
| research-service | [build/src/domain/research-service.ts:49–68](<../../../build/src/domain/research-service.ts#L49-L68>) |
| policy-service | [build/src/domain/policy-service.ts:19–59](<../../../build/src/domain/policy-service.ts#L19-L59>) |
| area-service | [build/src/domain/area-service.ts:5–16](<../../../build/src/domain/area-service.ts#L5-L16>) |
| repository | [build/src/storage/repository.ts:299–335](<../../../build/src/storage/repository.ts#L299-L335>) |
| geography-repository | [build/src/storage/geography.ts:254–260](<../../../build/src/storage/geography.ts#L254-L260>) |
| prompt | [build/src/domain/prompt.ts:2–19](<../../../build/src/domain/prompt.ts#L2-L19>) |
| adapter | [build/src/harness/adapter.ts:339–426](<../../../build/src/harness/adapter.ts#L339-L426>) |
| postgres | [build/src/storage/schema.ts:10–88](<../../../build/src/storage/schema.ts#L10-L88>) |
| workspace | [build/src/domain/research-service.ts:166–181](<../../../build/src/domain/research-service.ts#L166-L181>) |
| native | [build/src/harness/adapter.ts:543–587](<../../../build/src/harness/adapter.ts#L543-L587>) |
| config | [build/src/config.ts:105–145](<../../../build/src/config.ts#L105-L145>) |
| patch | [build/runtime/policy.patch.yml:1–17](<../../../build/runtime/policy.patch.yml#L1-L17>) |
| native-history | [build/runtime/README.md:8–11](<../../../build/runtime/README.md#L8-L11>) |
| configured-tools | [build/runtime/README.md:49–53](<../../../build/runtime/README.md#L49-L53>) |
| dataset-input | [build/src/storage/geography.ts:19–40](<../../../build/src/storage/geography.ts#L19-L40>) |
| dataset-validator | [build/src/storage/geography.ts:101–201](<../../../build/src/storage/geography.ts#L101-L201>) |
| content-import | [build/src/storage/geography-content.ts:64–82](<../../../build/src/storage/geography-content.ts#L64-L82>) |
| public-whitelist | [build/src/storage/geography.ts:204–219](<../../../build/src/storage/geography.ts#L204-L219>) |
| coverage | [build/src/storage/geography.ts:275–313](<../../../build/src/storage/geography.ts#L275-L313>) |
| area-detail | [build/src/storage/geography.ts:349–376](<../../../build/src/storage/geography.ts#L349-L376>) |
| context | [build/src/storage/geography.ts:380–406](<../../../build/src/storage/geography.ts#L380-L406>) |
| table:research | [build/src/storage/schema.ts:15–39](<../../../build/src/storage/schema.ts#L15-L39>) |
| table:events | [build/src/storage/schema.ts:44–51](<../../../build/src/storage/schema.ts#L44-L51>) |
| table:replies | [build/src/storage/schema.ts:53–65](<../../../build/src/storage/schema.ts#L53-L65>) |
| table:publications | [build/src/storage/schema.ts:67–81](<../../../build/src/storage/schema.ts#L67-L81>) |
| table:geo_datasets | [build/src/storage/geography-schema.ts:3–8](<../../../build/src/storage/geography-schema.ts#L3-L8>) |
| table:geo_areas | [build/src/storage/geography-schema.ts:11–33](<../../../build/src/storage/geography-schema.ts#L11-L33>) |
| table:geo_sources | [build/src/storage/geography-schema.ts:37–53](<../../../build/src/storage/geography-schema.ts#L37-L53>) |
| table:geo_policy_links | [build/src/storage/geography-schema.ts:56–69](<../../../build/src/storage/geography-schema.ts#L56-L69>) |
| table:geo_system_content | [build/src/storage/geography-content.ts:87–94](<../../../build/src/storage/geography-content.ts#L87-L94>) |
| table:schema_migrations | [build/src/storage/repository.ts:688–693](<../../../build/src/storage/repository.ts#L688-L693>) |

## 01 System components / 系统组件

| Ref | Source → Target | Relation | Evidence |
|---|---|---|---|
| R1 | clients → http | HTTP requests | [build/src/http.ts:94–159](<../../../build/src/http.ts#L94-L159>) |
| R2 | http → auth | request principal | [build/src/http.ts:94–99](<../../../build/src/http.ts#L94-L99>) |
| R3 | http → mcp | /mcp | [build/src/http.ts:94–99](<../../../build/src/http.ts#L94-L99>) |
| R4 | mcp → research-service | start / get / reply / cancel | [build/src/mcp.ts:45–52](<../../../build/src/mcp.ts#L45-L52>) |
| R5 | mcp → policy-service | policy_search / policy_get | [build/src/mcp.ts:39–43](<../../../build/src/mcp.ts#L39-L43>) |
| R6 | http → policy-service | catalog / publish / unpublish | [build/src/http.ts:122–141](<../../../build/src/http.ts#L122-L141>) |
| R7 | http → area-service | /api/areas GET | [build/src/http.ts:107–120](<../../../build/src/http.ts#L107-L120>) |
| R8 | area-service → geography-repository | summary / list / detail | [build/src/domain/area-service.ts:6–16](<../../../build/src/domain/area-service.ts#L6-L16>) |
| R9 | research-service → repository | idempotency / state / events | [build/src/domain/research-service.ts:62–68](<../../../build/src/domain/research-service.ts#L62-L68>) |
| R10 | policy-service → repository | public copy / owner scoped read | [build/src/domain/policy-service.ts:21–59](<../../../build/src/domain/policy-service.ts#L21-L59>) |
| R11 | geography-repository → repository | snapshot / write transaction | [build/src/storage/geography.ts:380–413](<../../../build/src/storage/geography.ts#L380-L413>) |
| R12 | repository → postgres | SQL + advisory locks | [build/src/storage/repository.ts:307–335](<../../../build/src/storage/repository.ts#L307-L335>) |
| R13 | research-service → geography-repository | systemContext(region) | [build/src/main.ts:20–21](<../../../build/src/main.ts#L20-L21>) |
| R14 | research-service → prompt | buildResearchPrompt | [build/src/domain/research-service.ts:168–181](<../../../build/src/domain/research-service.ts#L168-L181>) |
| R15 | research-service → adapter | create / submit / observe | [build/src/domain/research-service.ts:175–206](<../../../build/src/domain/research-service.ts#L175-L206>) |
| R16 | research-service → workspace | write input/context; read result | [build/src/domain/research-service.ts:166–181](<../../../build/src/domain/research-service.ts#L166-L181>) |

## 02 Execution boundaries / 执行边界

| Ref | Source → Target | Relation | Evidence |
|---|---|---|---|
| R1 | clients → http | HTTP requests | [build/src/http.ts:94–159](<../../../build/src/http.ts#L94-L159>) |
| R2 | http → mcp | /mcp | [build/src/http.ts:94–99](<../../../build/src/http.ts#L94-L99>) |
| R3 | mcp → research-service | start / get / reply / cancel | [build/src/mcp.ts:45–52](<../../../build/src/mcp.ts#L45-L52>) |
| R4 | research-service → repository | idempotency / state / events | [build/src/domain/research-service.ts:62–68](<../../../build/src/domain/research-service.ts#L62-L68>) |
| R5 | repository → postgres | SQL + advisory locks | [build/src/storage/repository.ts:307–335](<../../../build/src/storage/repository.ts#L307-L335>) |
| R6 | research-service → adapter | create / submit / observe | [build/src/domain/research-service.ts:175–206](<../../../build/src/domain/research-service.ts#L175-L206>) |
| R7 | research-service → workspace | write input/context; read result | [build/src/domain/research-service.ts:166–181](<../../../build/src/domain/research-service.ts#L166-L181>) |
| R8 | adapter → native | spawn + session JSON-RPC | [build/src/harness/adapter.ts:554–587](<../../../build/src/harness/adapter.ts#L554-L587>) |
| R9 | config → adapter | explicit route + profile dirs | [build/src/config.ts:105–145](<../../../build/src/config.ts#L105-L145>) |
| R10 | config → patch | append final --patch | [build/src/config.ts:114–124](<../../../build/src/config.ts#L114-L124>) |
| R11 | patch → native | native profile overlay | [build/src/config.ts:124–124](<../../../build/src/config.ts#L124-L124>) |
| R12 | native → native-history | native persistence | [build/runtime/README.md:8–11](<../../../build/runtime/README.md#L8-L11>) |
| R13 | native → workspace | working-directory/set | [build/src/harness/adapter.ts:376–377](<../../../build/src/harness/adapter.ts#L376-L377>) |
| R14 | native → configured-tools | configured native capabilities | [build/runtime/README.md:49–53](<../../../build/runtime/README.md#L49-L53>) |

## 03 PostgreSQL physical ERD / 全部物理表

| Ref | Source → Target | Relation | Evidence |
|---|---|---|---|
| R1 | table:research → table:events | 1 : 0..N | research_id | [build/src/storage/schema.ts:44–51](<../../../build/src/storage/schema.ts#L44-L51>) |
| R2 | table:research → table:replies | 1 : 0..N | research_id, user_id | [build/src/storage/schema.ts:53–65](<../../../build/src/storage/schema.ts#L53-L65>) |
| R3 | table:research → table:publications | 1 : 0..1 | research_id, user_id | [build/src/storage/schema.ts:67–81](<../../../build/src/storage/schema.ts#L67-L81>) |
| R4 | table:geo_datasets → table:geo_areas | 1 : 0..N | dataset_id | [build/src/storage/geography-schema.ts:11–33](<../../../build/src/storage/geography-schema.ts#L11-L33>) |
| R5 | table:geo_areas → table:geo_areas | 0..1 : 0..N | dataset_id, parent_id | [build/src/storage/geography-schema.ts:11–33](<../../../build/src/storage/geography-schema.ts#L11-L33>) |
| R6 | table:geo_datasets → table:geo_sources | 1 : 0..N | dataset_id | [build/src/storage/geography-schema.ts:37–53](<../../../build/src/storage/geography-schema.ts#L37-L53>) |
| R7 | table:geo_areas → table:geo_sources | 0..1 : 0..N | dataset_id, area_id | [build/src/storage/geography-schema.ts:37–53](<../../../build/src/storage/geography-schema.ts#L37-L53>) |
| R8 | table:geo_datasets → table:geo_policy_links | 1 : 0..N | dataset_id | [build/src/storage/geography-schema.ts:56–69](<../../../build/src/storage/geography-schema.ts#L56-L69>) |
| R9 | table:publications → table:geo_policy_links | 1 : 0..N | public_id | [build/src/storage/geography-schema.ts:56–69](<../../../build/src/storage/geography-schema.ts#L56-L69>) |
| R10 | table:geo_areas → table:geo_policy_links | 1 : 0..N | dataset_id, area_id | [build/src/storage/geography-schema.ts:56–69](<../../../build/src/storage/geography-schema.ts#L56-L69>) |
| R11 | table:geo_datasets → table:geo_system_content | 1 : 0..N | dataset_id | [build/src/storage/geography-content.ts:87–94](<../../../build/src/storage/geography-content.ts#L87-L94>) |

## 04 Geography lineage / 地区治理血缘

| Ref | Source → Target | Relation | Evidence |
|---|---|---|---|
| R1 | dataset-input → dataset-validator | strict schema + canonical digest | [build/src/storage/geography.ts:102–107](<../../../build/src/storage/geography.ts#L102-L107>) |
| R2 | dataset-validator → table:geo_datasets | immutable import / single active | [build/src/storage/geography.ts:409–423](<../../../build/src/storage/geography.ts#L409-L423>) |
| R3 | table:geo_datasets → table:geo_areas | same snapshot; ordered inserts | [build/src/storage/geography.ts:423–426](<../../../build/src/storage/geography.ts#L423-L426>) |
| R4 | table:geo_datasets → table:geo_sources | preserve observed URLs | [build/src/storage/geography.ts:428–430](<../../../build/src/storage/geography.ts#L428-L430>) |
| R5 | content-import → table:geo_system_content | validate dataset / activate | [build/src/storage/geography-content.ts:69–81](<../../../build/src/storage/geography-content.ts#L69-L81>) |
| R6 | table:publications → table:geo_policy_links | pin real-public policy JSONB | [build/src/storage/geography.ts:432–439](<../../../build/src/storage/geography.ts#L432-L439>) |
| R7 | table:geo_policy_links → public-whitelist | recheck full snapshot | [build/src/storage/geography.ts:213–218](<../../../build/src/storage/geography.ts#L213-L218>) |
| R8 | table:publications → public-whitelist | current real-public items | [build/src/storage/geography.ts:205–211](<../../../build/src/storage/geography.ts#L205-L211>) |
| R9 | table:geo_areas → coverage | administrative denominator only | [build/src/storage/geography.ts:275–282](<../../../build/src/storage/geography.ts#L275-L282>) |
| R10 | public-whitelist → coverage | distinct; explicit + subnational | [build/src/storage/geography.ts:280–302](<../../../build/src/storage/geography.ts#L280-L302>) |
| R11 | table:geo_sources → area-detail | registered / checked separately | [build/src/storage/geography.ts:362–369](<../../../build/src/storage/geography.ts#L362-L369>) |
| R12 | table:geo_areas → area-detail | same-dataset ancestry | [build/src/storage/geography.ts:354–360](<../../../build/src/storage/geography.ts#L354-L360>) |
| R13 | public-whitelist → area-detail | only selected-area valid links | [build/src/storage/geography.ts:363–376](<../../../build/src/storage/geography.ts#L363-L376>) |
| R14 | table:geo_system_content → context | scoped issues / changes | [build/src/storage/geography.ts:385–405](<../../../build/src/storage/geography.ts#L385-L405>) |
| R15 | table:geo_areas → context | unique match or ambiguity | [build/src/storage/geography.ts:387–405](<../../../build/src/storage/geography.ts#L387-L405>) |
| R16 | context → prompt | methods + leads; reverify | [build/src/domain/prompt.ts:16–18](<../../../build/src/domain/prompt.ts#L16-L18>) |
