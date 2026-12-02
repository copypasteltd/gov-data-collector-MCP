# Policy Harness — editable draw.io views

## Deliverables / 交付物

- [Four-page editable draw.io](<policy-architecture.editable.drawio>): native uncompressed XML, individually editable shapes/connectors and stable semantic IDs.
- [Diagram IR v1](<policy-architecture.ir.json>): source model and page memberships.
- [Physical schema extraction](<physical-schema.json>): all source-defined physical columns, constraints and foreign keys.
- [Source evidence](<EVIDENCE.md>): path + line provenance for every model node/edge.

| View | SVG | PNG |
|---|---|---|
| System components / 系统组件 | [SVG](<components.svg>) | [PNG](<components.png>) |
| Execution boundaries / 执行边界 | [SVG](<execution.svg>) | [PNG](<execution.png>) |
| PostgreSQL physical ERD / 物理表 | [SVG](<erd.svg>) | [PNG](<erd.png>) |
| Geography lineage / 地区治理 | [SVG](<geography.svg>) | [PNG](<geography.png>) |

## Truth boundary / 能力边界

The installed skill doctor found neither a native draw.io CLI nor Graphviz. No installation was attempted. The SVG/PNG files are **local XML-subset previews, not native draw.io exports**. They intentionally have no embedded editable XML. The separate editable file is the source of truth. No personal browser, application server, database, Docker, WSL or SSH connection was used.

The skill canonical `build` and `views` routes are exercised before the final four custom views are written through its canonical IR writer. When Graphviz is missing, its provisional grid is replaced by deterministic semantic-layer placement and Manhattan A* obstacle routing. Coordinates are computed, not manually positioned per node. Every view has fewer than 15 model nodes; the ERD is 10 tables, not thousands of administrative records. Source provenance is preserved on cells. Relation references R1…Rn map to the readable on-page relation ledger and [evidence register](<EVIDENCE.md>).

## Scope / 范围

Source baseline commit: `7ba6e551f82b2682fd5b1c1fee98d24275487ae8`. This is a static source model, **not a live deployment attestation**.

- HTTP static/REST/MCP surface and API-key principal; no OAuth or invented admin-login flow.
- ResearchService owns durable acceptance and timed observations, not an Agent loop or external message broker. `queued` is a PostgreSQL row status.
- Independent owned native Harness child, JSON-RPC stdio, project patch, native JSONL history, research filesystem copies and PostgreSQL authority. No TLS termination or hard cancellation is asserted.
- 9 business physical tables plus internal `schema_migrations` = **10**: 4 research/publication tables, 4 geography tables and migration-3 `geo_system_content`. Policies/documents/evidence stay in JSONB; no invented entity tables.
- Snapshot identity uses composite dataset keys. Policy links pin the full already-public policy and readers recheck current real origin, positional public ID and JSONB equality. Republishing/unpublishing cannot silently rebind old links.
- National / `research_context` links do **not** propagate automatically to county/town nodes. Local counts require `explicit_applicability` + `subnational`. Registry completeness, source checks and policy coverage are independent dimensions.
- `researchContext(region)` returns scoped methods, selected-area leads and explicit ambiguity; these are not freshly verified facts.

## Reproduce / 重建

Use your installed Python (with Pillow) and the installed `ai-software-drawio` skill directory; no repository-global dependency installation is needed:

```bash
python scripts/diagrams/drawio/run_pipeline.py --skill-dir /path/to/ai-software-drawio
```

Scripts: [pipeline](<../../../scripts/diagrams/drawio/run_pipeline.py>), [model/schema extractor](<../../../scripts/diagrams/drawio/build_diagrams.py>), [layout/local preview](<../../../scripts/diagrams/drawio/render_diagrams.py>). All generated files stay in these two diagram directories. The source digest manifest allows comparison with the read baseline.

## Validation / 验收

Local review logs remain in the ignored review directory and are not part of the public repository. The public [validation summary](<VALIDATION.md>) records the actual checks and limitations. Native draw.io GUI/CLI rendering remains unavailable; no claim is made that such a render or browser DOM check passed.
