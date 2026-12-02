# Repository publication verification / 仓库发布验证

Verified against an independent export of the staged files. No personal environment files, running application, model, production database, Docker or WSL were used. Source-backed diagrams pin commit `7ba6e551f82b2682fd5b1c1fee98d24275487ae8`; documentation/public-data changes do not alter those cited source bytes.

| Check | Observed result |
| --- | --- |
| Locked installation | `npm ci --prefix build` succeeded in the clean export |
| TypeScript | `npm run build --prefix build` succeeded |
| Application checks | 71 passed, 0 failed: 70 unit checks + 1 pure geography fixture check; real DB suite bodies were not executed without explicit test URLs |
| PDF boundaries | 10 passed, 0 failed, 1 native registration test explicitly skipped because the official native dependencies were not installed in the application tree |
| Public distribution | Both import-compatible datasets validated; policy_links empty and mapped research counters zero; IDs, sources, evidence and method-area references checked |
| Documentation links | 26 Markdown files and 382 relative references passed before this final report was added; the final link checker runs again for the commit |
| Publication scan | Actual staged blobs and tracked content checked for credential patterns, deployed private addresses, host-local paths and deployed business identifiers; no findings. This is defense in depth, not a guarantee that every possible secret format is detected. |
| Exact archived bytes | Git attributes preserve evidence and standalone HTML bytes rather than normalizing their original whitespace or invalidating hashes |
| Archify | Both candidates passed showcase validation, delivery and strict source/provenance checks; automated browser gate failed in the Windows toolchain. No browser or visual pass is claimed. |
| draw.io | Editable four-page XML, source semantics and structural checks passed; 28 connector crossing warnings remain, no node overlaps or through-node routes. PNG/SVG are XML-subset previews, not native exports. |
| Roadmap | Bilingual dates/dependency graph/calendar consistency checked; dates are estimates, not commitments; no scheduler created |

GitHub Actions is supplied in the repository; its result must be inspected separately after push. Local success is not presented as a completed hosted-CI run. See [diagram atlas](<diagrams/README.md>), [test boundaries](<testing.md>) and [data provenance](<data-provenance.md>).

本次验证的是公开仓库的干净检出，不是重新认证全部政策来源或当前法定区划完整性。私密客户端配置、密钥、模型中转地址、研究会话、生产业务映射、数据库备份、浏览器资料和旧原型均未纳入仓库。政府归档脚本只作不可信原件保存，不执行。
