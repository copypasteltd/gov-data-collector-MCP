# Validation summary / 实际验收摘要

Source baseline: `7ba6e551f82b2682fd5b1c1fee98d24275487ae8`. This report concerns the [editable four-page artifact](<policy-architecture.editable.drawio>) and [IR model](<policy-architecture.ir.json>), not a live deployment.

## Completed checks

| Check | Actual result |
|---|---|
| Skill and exact schema read | ai-software-drawio instructions, Diagram IR v1 schema, XML/layout/semantic/fallback references read. Required model/node/edge fields checked against the installed schema. |
| Toolchain doctor | Completed, exit 0. Native draw.io CLI **missing**, exact CLI path unavailable; Graphviz **missing**. No install attempted. |
| Canonical build / views | Both completed, exit 0. Skill grid fallback used for intermediate outputs; final custom pages use its IR writer plus deterministic computed geometry. |
| Editable structure | 4 uncompressed mxGraphModel pages, individual node and connector objects, stable data-model-id/provenance and cross-page links. Not a flattened image. |
| Model scope | 35 semantic nodes / 50 semantic edges. Pages: components 13 nodes / 16 edges; execution 13 / 14; physical ERD 10 / 11; geography 14 / 16. |
| validate.py --score | Exit 0: **0 errors, 28 crossing warnings**; score **280** = 0 through-vertex routes, 28 crossings, **0 node overlaps**. Not strict-warning-clean. |
| Architecture policy | diagramctl test exit 0: **0 errors / 0 warnings**, for no-direct-internet-to-database, trust-boundaries-use-protocol and accessible-contrast. This tests diagram semantics, not running security controls. |
| Source-specific semantics | **10/10 checks passed**: exact physical-table set, complete provenance, migration-3 content, dataset-scoped parent FK, public-policy snapshot equality, explicit subnational local count, unsupported hard cancel, no private values in IR, obstacle-free routes, exact 4-page scope. |
| PNG visual inspection | All final [components](<components.png>), [execution](<execution.png>), [ERD](<erd.png>) and [geography](<geography.png>) previews opened through read_image after the bounded repair. Model labels and physical columns are readable; no observed clipping or node overlap. Relation ledgers identify R references. Remaining connector crossings are retained and disclosed. |
| Native draw.io / browser DOM verification | **Not run / unavailable**. No native renderer, desktop editor or viewer DOM acceptance is claimed. |

## Render limitations

The [SVG](<components.svg>) and [PNG](<components.png>) outputs, and the other three page previews linked in the [index](<README.md>), are **local XML-subset previews**, not draw.io-native exports and not XML-embedded editable PNGs. They use the editable artifact’s computed positions, orthogonal paths and explicit labels. Their purpose is review, not to certify exact mxGraph renderer behavior. Open the separate editable artifact in diagrams.net/draw.io for editing.

One bounded visual-repair pass added the actual MCP execution path, process/storage boundary labels, shorter long labels, explicit label anchors and separated routes. Route separation increased crossing count from the earlier 13 to 28 while preserving zero through-node routes and zero node overlaps; no unbounded repair loop was attempted. Some crossed connectors still require manual fine-tuning in a native editor if zero crossings are mandatory.

The ERD shows **all 9 business physical tables plus internal schema_migrations**. Its FK columns/cardinalities appear in the on-page relation ledger and [schema extraction](<physical-schema.json>); composite FK membership is not repeated beside every column label. JSONB nested policy/document/evidence values are not invented physical tables.

## Execution and cleanup

- Only native local Python ran. No application runtime, PostgreSQL connection, Docker, WSL, SSH, Git write, personal browser, owned browser, GUI tool or daemon was started by this task.
- Background jobs: initial UTF-8 failure `bash-6673c43a2bf548b3` (exit 1, collected); corrected generation `bash-8e63db4e393041eb` (exit 0, collected); final bounded repair `bash-d9d1bbbc18e543f2` (exit 0, collected). **No task-owned jobs remain running.**
- Raw local checks, sanitized tool logs, source digest inventory and geometry diagnostics remain in the ignored local review directory. They are not published links.
- Changes are confined to the drawio documentation directory and its matching scripts directory. No credentials or production records were read.
