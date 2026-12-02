# Architecture and workflow atlas / 架构与流程图集

[English overview](<../../README.md>) · [中文说明](<../../README.zh-CN.md>) · [Roadmap](<../roadmap.md>)

## Read the right view / 按问题选择

| Question / 问题 | Artifact / 图内容 |
| --- | --- |
| Components, ownership, trust and execution / 组件与执行归属 | [Editable four-view draw.io atlas](<drawio/policy-architecture.editable.drawio>) · [PNG overview](<drawio/components.png>) |
| Full physical persistence / 完整物理存储 | [ERD SVG](<drawio/erd.svg>) · [ERD PNG](<drawio/erd.png>) · [Schema extraction](<drawio/physical-schema.json>) |
| Native runtime, session and application boundary / 原生运行时与应用边界 | [Execution SVG](<drawio/execution.svg>) · [PNG](<drawio/execution.png>) |
| Register, source, policy lineage / 名录与来源政策血缘 | [Geography SVG](<drawio/geography.svg>) · [PNG](<drawio/geography.png>) |
| Dependencies, estimates and review gates / 依赖、估算与验收关口 | [English Gantt](<../roadmap.md>) · [中文甘特图](<../roadmap.zh-CN.md>) · [Mermaid](<../roadmap.mmd>) · [Calendar file](<../roadmap.ics>) |

## Interactive Archify views / 可交互架构与生命周期

- [System architecture HTML](<archify/policy-mcp.html>): 10 components / 13 relationships, with source-backed ownership and persistence boundaries.
- [Research lifecycle HTML](<archify/policy-research.html>): 9 states / 32 transitions, including clarification, cancellation-pending and uncertain recovery.
- [Authored candidates and source notes](<archify/README.md>) · [Exact check boundary](<archify/verification.json>). Showcase validation, delivery and strict provenance checks passed; browser inspection could not run in the current Windows toolchain. No visual review is claimed for these HTML views.

GitHub displays Markdown/Mermaid and PNG/SVG, but standalone HTML must be downloaded/opened locally; `.drawio` remains editable in diagrams.net.

本图集基于仓库源码，不是实时部署拓扑认证。图上没有Redis/外部队列、自建Agent循环、网页登录管理后台或硬费用封顶等未实现组件。PostgreSQL是应用权威状态；原生会话材料不是文件数据库fallback。

## Provenance and quality / 证据与质量

- Source baseline: `7ba6e551f82b2682fd5b1c1fee98d24275487ae8`. Later documentation commits do not change those cited source bytes.
- [Draw.io source evidence](<drawio/EVIDENCE.md>) and [validation boundary](<drawio/VALIDATION.md>) distinguish structural/semantic checks from native exports and previews.
- Draw.io CLI/Graphviz availability and Archify browser checks depend on local toolchains. Missing checks are disclosed, never replaced by a claim of full verification.
- The Gantt dates are planning estimates, not commitments or scheduled background work. The `.ics` is an export file only, not a created scheduler.
- Government-source count completeness, source discovery, actual document research and policy applicability are separate dimensions.
