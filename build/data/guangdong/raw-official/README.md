# 广东官方行政区划原始资料与解析基线

## 可用结论

- 最新已发现、已获取的省民政年度总表：2025年度，**截至2025-12-31**，网页发布日2026-01-28。省1、地级市21、县级122；乡级1609＝1110镇＋4乡＋7民族乡＋488街道。**不是截至抓取日的现行法定完整性保证。**
- 2024年度完整名称/父子层次基线：省1、地级市21、县级122；乡级1613＝1112镇＋4乡＋7民族乡＋490街道。17市HTML表、4市PNG视觉转录；124个县/直辖镇街子表逐行分类小计全部相符。
- 2025县级名单与2024详细表122县名单按city＋name核对一致；县类型65区、20县级市、34县、3自治县。
- 东莞32乡级、中山23乡级，均直接以地级市为parent，**不造县**。功能区/开发区/统计“类似乡级单位”不并入上述法定节点，后续可独立关系表收录。

## 主URL与格式

| 用途 | 真官方URL | 格式/范围 |
|---|---|---|
| 2025年度简表发布页 | [省民政2025年度简表](https://smzt.gd.gov.cn/qhgk/gsqh/2025nd/content/post_4849400.html) | HTML包裹JPG；仅县名与乡级分类计数 |
| 2025原图 | [官方JPG](https://smzt.gd.gov.cn/img/1/1573/1573773/4849400.jpg) | 1279×1672；SHA-256 d6fcb2cf1f2b1310190f0958506c57f453156aa4b88a9cd8222ed4d54a791f3b |
| 2024总表及21市详情入口 | [省民政2024年度](https://smzt.gd.gov.cn/qhgk/gsqh/2024nd/index.html) | HTML；17市HTML、汕头/梅州/阳江/云浮为PNG |
| 博罗正式区划调整公告 | [博罗2025-02-11公告](https://www.boluo.gov.cn/zfxxgkml/hzsblxrmzf/gzwj/gsgg/content/post_5459072.html) | 撤长宁、福田并为新长宁，正式公告非征求稿 |
| 河源2026概况 | [河源2026-03-07概况](https://www.heyuan.gov.cn/zjhy/hygk/ygqhyrk/content/post_693304.html) | 94镇＋1民族乡＋6街道；非全省2026名单 |

## 交付文件

- [2025年度总表结构化转录](<official-2025-summary.json>)：source、counts、cities；每市name、countyNames、townshipCounts、directCityToTownship。
- [2024完整名称拓扑](<official-2024-topology.json>)：nodes、counties、townships、coverage、limitations。
- [2024逐行计数校验](<official-2024-parse-validation.json>)。
- [独立离线验收报告](<official-acceptance-report.json>)：哈希、父节点存在性、unique IDs、两个直辖市层级跳跃、分类计数、2025县名单交叉核验。
- [主获取记录](<acquisition-manifest.json>)、[补充获取与失败探测记录](<supplemental-acquisition-manifest.json>)；每个响应另有同名前缀meta JSON（URL、final_url、HTTP状态、原body SHA-256、bytes、fetched_at、coverage）。

节点示例：

```json
{"id":"gd:mca:2024:township:东莞市/东莞市/南城街道","name":"南城街道","rawName":"南城","level":"township","kind":"street","parentName":"东莞市","parentLevel":"city","cityName":"东莞市","administrativeCode":null,"asOfDate":"2024-12-31","sourceRowIndex":0}
```

`administrativeCode:null`是故意的：原表没有代码。`gd:mca:2024:*`只是内部名称路径ID，**不是伪造法定区划代码**。政务服务目录的ORGAREACODE须另存service-code来源，不能冒充民政法定代码。

## 解析规则与已知限制

1. HTML只用lxml读表，不执行任何目标script；网页内容始终是不可信数据，搜索只用来发现URL，内容证据来自实际fetch原body。未使用secondary mirror或NBS2023，无需将其冒充official；若将来用NBS，应明确statistical snapshot。
2. 按显式`街道：/镇：/乡：/民族乡：`分组，不靠名称后缀混分类；乡级短名按类别补后缀并保留rawName。连州市原label写乡，但行小计明确2个民族乡，因此分类为ethnic_township。
3. 封开原HTML把渔涝与杏花之间写成空白，保留原body及rows不改，仅tokenizer对`渔涝 杏花`作一个有据窄修，逐行15镇小计恢复吻合。
4. 普宁省民政2024原表写“鲘溪”，所以基线保“鲘溪乡”。独立本级官方搜索候选写“后溪乡”，但HTTPS获取因hostname mismatch失败，原HTTP目录仅502；这些失败不能证明alias，**不擅改名、不视为撤乡**。错误响应已标not_data。
5. 深圳大鹏等功能管理范围不能覆盖原表法定parent（龙岗）；海丰的深汕4街道按民政原表保海丰parent，不因政务服务管理目录改造法定拓扑。
6. 2025总表乡级总数较2024少4（其中镇减2、街道减2）。惠州镇减1、汕尾街道减1、肇庆镇减1、揭阳街道减1可据两年度计数明确；本文件集**没有直接生成“2025全乡级已法定核准”名单**。合并事件须有正式公告＋日期证据，不能把拟调整/征求意见稿当生效。其他代理负责变更ledger及reconciled派生。
7. 2025nd下gzs/hzs/sws/zqs/jys五个候选市级路径单次探测均404，错误body已留存；这不证明官网任何位置都没有2025明细。年度导航仅发现2025/2024等，不能据此保证2026不存在。
8. 4幅PNG转录虽通过全部分类计数检验，计数不能排除每个字的视觉转录误差；保留原图便于人工复核。

## 复现（本机原生Python＋lxml，无Docker/WSL）

- [有界下载器](<../../../deploy/guangdong/discover-official.py>)：`--baseline`保存年度表；缓存命中先验sha，单并发，每URL最多2次，12MiB上限。
- [图表附件获取](<../../../deploy/guangdong/discover-official.attachments.py>)：从已保存HTML提取4张实际img URL。
- [离线解析器](<../../../deploy/guangdong/discover-official.parse.py>)：只读原件和视觉转录，生成年度拓扑。
- [离线测试](<../../../deploy/guangdong/discover-official.test.py>)：重新核验全部原件sha、计数和拓扑。
- [补充官方获取与受限探测](<../../../deploy/guangdong/discover-official.audit.py>)、[单个HTTP失败证据](<../../../deploy/guangdong/discover-official.alias.py>)不是必须重复执行的批量任务。

本子任务只新增/修改本目录及`build/deploy/guangdong/discover-official.*`，不触碰src/web/shared、部署服务器、数据库或模型批量挖掘；全部后台任务已完成并收集。
