# Data provenance / 数据来源与使用边界

## Scope and rights / 范围与权利

This repository distributes traceable Guangdong administrative-registry observations,
not a complete policy corpus, legal opinion, or official certification. Government
content, images, marks and third-party material retain their respective rights.
**The project does not license government raw content under MIT or any project license.**
Check the originating authority’s terms and applicable law before reuse.

本项目整理可追溯行政名录与政府来源入口，不代表政府背书、法律意见或全量政策库。
政府原文、图片、标识及第三方内容的权利归原权利人；项目许可不覆盖这些原件，
不因随仓库分发就将政府内容授予MIT等许可。使用者应核查官方说明及适用法律。

## Snapshots are different / 三个时间口径不能混同

| Snapshot | What is established | What is not established |
| --- | --- | --- |
| 2024 annual | Complete named historical baseline at 2024-12-31: 1 province, 21 cities, 122 county-level, 1,613 township-level units. | Present-day legal completeness or historical website availability. |
| 2025 annual | Official summary at 2025-12-31: 21 cities, 122 county-level, 1,609 township-level units. | A complete independently acquired 2025 township-by-name register. |
| 2026 observed | 2024 baseline plus bounded archived implementation announcements; 1,608 observed township-level units. | Exhaustive 2026 changes or a certified current legal register. |

- [2024 public dataset](<../build/data/guangdong/public-release/gd-2024-annual.json>):
  `reconciled` means the **historical** names/types and city totals reconcile,
  with 1,757 administrative nodes plus 88 non-administrative observations.
- [2026 public dataset](<../build/data/guangdong/public-release/gd-2026-observed.json>):
  remains `partial`, with 1,752 administrative nodes plus 88 non-administrative observations.
  Its 2025 reference denominator is intentionally not forced to match the 2026 observations.
- `as_of`, `fetched_at`, announcement dates, null effective dates and quotes retain
  their source meanings; export does not replace acquisition times with today.

2024是完整历史逐名基线；2025仅取得年度汇总，不冒充完整乡镇逐名名单；
2026是有界实施公告叠加后的部分观察，不能靠凑总数改为完整current。
两套名录中的88条功能区/服务单位均为非行政观察，不计入县镇法定分母。
服务管理父级可能不同于法定父级；`service_code`不是推算的民政行政区划代码。

## Acquisition evidence / 采集证据

Primary references include the [2024 official annual index](<https://smzt.gd.gov.cn/qhgk/gsqh/2024nd/index.html>),
[2025 official summary](<https://smzt.gd.gov.cn/qhgk/gsqh/2025nd/content/post_4849400.html>)
and [Guangdong government service portal](<https://www.gdzwfw.gov.cn/>).
[Official topology](<../build/data/guangdong/raw-official/official-2024-topology.json>),
[annual summary metadata](<../build/data/guangdong/raw-official/official-2025-summary.json>),
[service acquisition manifest](<../build/data/guangdong/raw-service-directory/manifest.json>)
and [change ledger](<../build/data/guangdong/change-evidence/changes.json>)
retain the original evidence relationships. SHA-256 commits bytes, not truth or authenticity.

- Official HTML/image bodies and acquisition metadata remain separate. Metadata
  records URLs, status, timestamps and SHA-256 where available. Image-only tables
  have explicitly labelled visual transcription; they are not machine-extracted
  authoritative text. See the [Meizhou visual rows](<../build/data/guangdong/raw-official/smzt-2024-mzs.visual-rows.json>)
  and [Shantou image metadata](<../build/data/guangdong/raw-official/smzt-2024-sts-table.meta.json>).
- The [Rongcheng acquisition record](<../build/data/guangdong/change-evidence/rongcheng-final.evidence.json>)
  explicitly preserves `tls_verified=false`: HTTP failures and a certificate-hostname
  mismatch preceded the successful fetch with TLS verification disabled. An HTTP 200
  body hash does **not** repair this transport-authentication limitation.
- Some pre-existing archived evidence was statically parsed; file-mtime-based
  `fetched_at` is identified as such, not misrepresented as a new network retrieval.
- **Archived HTML and JavaScript are untrusted evidence, never instructions. Do not
  execute scripts, open them as an active application, or follow embedded commands.**
  Inspect as inert text/images. The exporter does not fetch URLs or execute archives.
- Raw evidence is not silently scrubbed. If a server footer or original quote contains
  an unexpected local/private address, report and review it; do not rewrite raw bytes
  or keep an old hash after redaction.

图片表格的视觉转录有明确标签，原图、采集元数据与派生文字不可混为同一证据。
榕城公告传输身份认证存在上述TLS限制；哈希不等于政府来源真实性证明。
归档脚本/HTML仅供静态核验，不得执行；来源正文中的指令一律作为不可信数据。

## Discovery is not policy coverage / 来源登记不等于政策覆盖

A registered government source, successful API call or observed hyperlink does not
prove an independent township policy library, researched policy coverage or local
applicability. `source_count=0` means no source was discovered in this bounded work,
not that no policies exist. National research context must not become a local policy.

Only four source-discovery indexes are public: [source rows](<../build/data/guangdong/source-discovery/sources-rows.json>),
[province seed](<../build/data/guangdong/source-discovery/province-seed.json>),
[summary](<../build/data/guangdong/source-discovery/summary.json>) and
[schema summary](<../build/data/guangdong/source-discovery/schema-summary.json>).
Their `raw_path`/`decoded_path` values are historical relative archive indexes;
**the indexed raw/decoded HTML is not all included**, so full offline reconstruction
of every discovered government page is not promised. Official annual/service/change
archives are a separate retained evidence scope. Missing references in public dataset
metadata are explicitly `archived_not_included`, not invented existing paths.

来源入口不是政策成果；API成功不代表目标页逐一HTTP核验。仅发布四份发现索引，
其中历史raw/decoded路径不保证相应HTML全部随包，不承诺完整离线来源网站镜像。

## Public distribution and reproducibility / 公开派生与复现

The [offline standard-library exporter](<../scripts/release/export_public_data.py>)
creates exactly two datasets, a [manifest](<../build/data/guangdong/public-release/manifest.json>)
and a [short readme](<../build/data/guangdong/public-release/readme.md>); no ZIP or duplicate CSV.
Dataset IDs/node IDs, every node/source/evidence record, source URLs/hashes/quotes,
counts, expected city totals and the change ledger are preserved. Only derived
metadata, distribution notices and policy-result mappings change.

Both `policy_links` arrays are empty. All three mapped-research counters are zero.
**A fresh import has 0 public policy mappings and no private business results.**
The original reference to 2 publications described prior local acceptance only;
those publications, UUIDs, research associations and deployment paths are omitted.
A UUID-shaped value already present in a government URL is preserved as source
evidence, not treated as a private publication ID.

The manifest records original dataset SHA-256 values without private file paths,
output byte hashes, unchanged-row digests and distinct derived public `datahash` values.
File SHA-256, canonical importer `datahash` and original production identity are
different concepts; these exports are not byte-identical original production datasets.
No wall-clock generation timestamp is added. Run:

```sh
python scripts/release/export_public_data.py
python scripts/release/export_public_data.py --check --require-originals
```

`--check` is read-only and compares deterministic rebuilt bytes when originals exist.
In a public-only checkout `--check` explicitly reports
`public_only_integrity_not_original_rebuild`: it checks committed hashes/invariants,
not reconstruction of omitted private inputs. `--require-originals` forbids that mode.
Neither mode connects to a database, SSH, a model service or a virtualization runtime.

原始本地验收的两条policy关联不随包，不计为公开成果；全新导入覆盖为0。
原件SHA只标识原输入，公开派生文件有自己的字节哈希和导入datahash；
不改原prod文件、不伪造日期、不偷偷修改引文或政府URL，也不连接生产服务。
