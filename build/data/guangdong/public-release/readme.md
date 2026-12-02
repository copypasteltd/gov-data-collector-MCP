# Guangdong public data distribution / 广东公开数据分发

Two import-compatible datasets keep the original dataset IDs, node IDs, nodes,
sources, evidence, observation dates, counts and change ledger unchanged.
Only derived metadata and distribution notices are adjusted; policy_links is empty.
A fresh import has **0 public-policy mappings** and includes **no private business results**.
The original reference to 2 publications was prior local acceptance only, not included here.

- 2024: 1,757 administrative nodes + 88 non-administrative observations; historical reconciled snapshot.
- 2026: 1,752 administrative nodes + 88 non-administrative observations; partial, not a certified current register.
- A registered source is not a researched policy or proof of local applicability.
- File SHA-256, original-input hashes and distinct derived public datahashes are in [manifest.json](<manifest.json>).
- Original input hashes identify an archive; they do not publish its local path or private records.
- Raw official/service/change evidence remains outside this four-file directory.
  Source-discovery publishes only rows/seed/summary/schema-summary indexes; indexed raw/decoded HTML is not all included.
- Government content rights remain with the relevant authorities; no project license is granted over it.
- Archived HTML/scripts are untrusted evidence: do not execute them.

公开包仅含本说明、清单与两份JSON，不生成ZIP/重复CSV。名录完整性、来源登记和政策研究互不等同。
2024完整历史逐名名册、2025统计汇总和2026部分观察不能混同；88条功能区/服务单位不计法定行政分母。
源网页/图片、视觉转录、TLS限制及未随包原件说明见 [data provenance](<../../../../docs/data-provenance.md>)。

Rebuild locally: `python scripts/release/export_public_data.py`
Read-only check: `python scripts/release/export_public_data.py --check`
A public-only checkout verifies committed integrity, not a reconstruction of omitted private originals.
