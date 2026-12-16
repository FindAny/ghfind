# RFC：评分 v20，计入 PR 评审工作并放宽关注比规则

- 状态：草案，待负责人决定（见第 8 节）。仅原型与模拟，不合并、不发版、不改生产。
- 日期：2026-12-16。
- 基线：评分 v19 / 报告 v12 / 采集 v8（`config/release-freeze.json` 冻结中）。
- 实现：`scoring/src/score.ts`（TS）、`scoring/scoring.go`（Go）、`packages/ghfind-py/ghfind/_score.py`（Python），
  对拍夹具 `scoring/fixtures/review-credit-fixtures.json`；派生函数 `reviewReposFromTopRepos`（`scoring/src/extract.ts`）。

## 1. 问题

v19 不计评审。动因案例是 AlexStocks（apache/dubbo-go 维护者），v19 得 89.6：

- 贡献质量 23.4/27：原始分 29.27 高于证据上限 `contributionEvidenceCeiling` = 23.38，被压在上限上，
  再多的作者 PR 也没用。上限由 prestigeCap 决定：impact_prestige 0.69，未到「强声望」区间（≥0.8）。
- 他在 top repos 中评审了约 2,147 个他人 PR（1309 + 455 + 296 + 76 + 11），一个也没计分。
- 社区影响 5.4/8：following 2,483，followers 852，比值 0.34，ratioPts 只得 1/3。
  该规则针对互关刷粉，这里误伤了真实维护者。

负责人手动把他改成 95.2（贡献 27、社区 7.4）作为临时处理。v20 的目标是用通用规则让他落在这附近，而不是特例。

## 2. 评审计分放在哪里

放在**贡献质量**，六个维度与各自满分不变。两条路径：

1. **原始分加项**：`reviewPts = 4 × S`（S 为下文的评审管理度，0..1）。给原始分低于上限的人（作者 PR 不多、
   评审很多的维护者）加分；上限 4 分，相当于 PR 体量 16 分的四分之一。
2. **抬升证据上限**：`ceiling₂₀ = ceiling₁₉ + (27 − ceiling₁₉) × S`。v19 上限的含义是「大量 PR 需要声望与
   外部认可才能接近满分」；在热门项目里替别人评审 PR，正是外部社区把工作交给你把关，属于这类认可。
   只有原始分已经超过上限的人才受益，所以它不会给弱账号加分。

不放进生态影响：生态影响已经通过 commits/PRs 计入同一批热门仓库（AlexStocks 在 dubbo-go 有 1,177 个
commit），再按评审加分是对同一仓库重复计分；负责人的手动修正也保持生态影响 16.5 不变。

## 3. 评审权重

对每个评审仓库 r（只来自已通过共同创作者归属的仓库，见第 5 节）：

```
prestige(r)  = smoothstep((log10(stars + 1) − 1.5) / 2.5)      # ≤30★ 为 0，10k★ 为 1
counted(r)   = min(reviewed_prs, 8 × landed)                   # landed = 本人合并 PR + commits / 4
codeGate(r)  = smoothstep(landed / 10)
E            = Σ prestige(r) × codeGate(r) × counted(r)        # 同名仓库只计最强一行
signal       = logRatio(E / 10, 1000 / 10)                     # = min(log10(1 + E/10) / log10(101), 1)
accountGate  = smoothstep(max(merged_pr_count, impact_commit_count / 4) / 30)
S            = signal × accountGate
```

理由：

- **曲线（负责人 2026-12-16 修订）**：与 PR 体量 `16 × logRatio(merged, 200)` 同族的对数曲线，边际权重随评审数
  平滑下降；E 达到 1000 时封顶为 1，所以 4 分预算和上限抬升都有界。初稿的 `1 − exp(−E/160)`（「一次评审约等于
  半个落地 PR」）已撤回。
- **以 10 次有效评审为一个对数单位**：纯 `logRatio(E, 1000)` 在模拟里把最前面几次评审算得过重：有效评审
  0.6 次的账号 +0.3 并跨档，4.3 次的账号跨入 Mahayana。合并 PR 已经过维护者接受，单个就是有意义的单位；评审
  由自己发起，几次顺手评论不能说明在把关一个项目。单位 10 让前几次评审几乎不计（E = 3 时 signal 0.057，纯对数
  为 0.20），曲线形状不变。
- **参考点 1000**：AlexStocks 的有效评审 E = 1795，任何不超过 1795 的参考点都让他保持 95.2；1000 是模拟中评审
  很多的维护者的上四分位附近（E 约 200–3540），也是 PR 体量满分点 200 的 5 倍。同一批 63 个账号上的对比：

  | 曲线 | AlexStocks | 全体平均 Δ | 有效评审 < 50 的 12 个账号：ΔCQ 平均 / 最大 | 评审很多的 17 个维护者：ΔCQ 平均 / 最大 | 跨档 |
  |---|---|---|---|---|---|
  | 初稿 `1 − exp(−E/160)` | 95.2 | +0.53 | +0.22 / +0.9 | +1.29 / +4.9 | 13 |
  | 纯 `logRatio(E, 1000)` | 95.2 | +0.65 | +0.75 / +2.1 | +1.28 / +4.7 | 15 |
  | `logRatio(E/10, 50)`（满分点 500） | 95.2 | +0.59 | +0.44 / +1.6 | +1.31 / +4.9 | 14 |
  | **`logRatio(E/10, 100)`（采用）** | **95.2** | **+0.54** | **+0.37 / +1.4** | **+1.21 / +4.6** | **13** |
  | `logRatio(E/10, 200)`（满分点 2000） | 95.1 | +0.49 | +0.33 / +1.2 | +1.06 / +4.0 | 13 |
- **每多一次评审的边际权重 vs 每多一个合并 PR**（原始分，单位：分）：

  | 计数 n | 评审（v20 对数，E = n） | 合并 PR（16 × logRatio(n, 200)） | 评审 / PR | 初稿指数曲线 | 纯 logRatio(E, 1000) |
  |---|---|---|---|---|---|
  | 10 | 0.0445 | 0.288 | 0.15 | 0.0236 | 0.0552 |
  | 100 | 0.0079 | 0.030 | 0.26 | 0.0134 | 0.0058 |
  | 1000 | 0.00086 | 0（200 后已满） | — | 0.00005 | 0.00058 |

  原始分之外，若原始分已超过上限，同一次评审还会抬升上限：边际为 `(27 − ceiling₁₉) × dS/dE`，
  以 AlexStocks 的 3.62 分差距计，n = 10/100/1000 时为 0.040/0.0072/0.00078。
- **signal 取值**：E = 3/10/20/40/100/200/400/1000 时为 0.057/0.15/0.24/0.35/0.52/0.66/0.81/1.0
  （初稿指数：0.019/0.061/0.12/0.22/0.47/0.71/0.92/1.0）。比指数曲线在小到中等 E 时多给、在 200–800 之间少给，
  两端一致。原始分加项最多 4 分（PR 体量最多 16 分）。
- **仓库声望**：对数星标的平滑阶梯。100★ = 0.11，300★ = 0.34，1k★ = 0.65，2k★ = 0.81，5k★ = 0.96，10k★ = 1。
- **评审必须伴随代码**：每仓库最多计本人落地工作的 8 倍，且落地工作不足 10 时渐入；账号层面还要有约 30 个
  合并 PR（或等量 commit）才给满。只有评审、没有代码的账号得 0。
- **证据缺失为 0**：没有 `review_repos` 时 S = 0，上限与原始分都与 v19 完全一致。所有新项都是非负的，
  上限只升不降，因此 v20 对任何输入都不会低于 v19（单元测试逐夹具验证）。

维护者（与 AlexStocks 同一份指标、只改评审数）在 5k★ 仓库的评审数与得分：

| 评审数 | 25 | 50 | 100 | 200 | 400 | 800 |
|---|---|---|---|---|---|---|
| 贡献质量 | 24.3 | 24.8 | 25.2 | 25.7 | 26.3 | 26.8 |
| 总分（含 v20 社区放宽；无评审数据时 91.6） | 92.5 | 93.0 | 93.4 | 93.9 | 94.5 | 95.0 |

## 4. 关注比规则

v19：`following > 2000 且 followers < 0.3 × following` 时 ratioPts = 0，否则按比值阶梯 3/2/1.5/1。
v20 保留 v19 值，另算一个放宽值，取二者较大：

```
mass      = smoothstep(log10(followers + 1) − 2)               # 约 100 粉丝为 0，约 1000 为 1
ratioGate = smoothstep((followers / following − 0.1) / 0.2)     # 0.1 为 0，0.3（v19 刷粉线）为 1
work      = smoothstep((原创项目 + 贡献质量 + 生态影响 − 15) / 25)   # 65 分中 15 为 0，40 为 1
relief    = 3 × mass × ratioGate × work
ratioPts₂₀ = max(ratioPts₁₉, relief)
```

三项缺一不可：粉丝少的刷粉号（mass≈0）、关注数是粉丝 10 倍以上的号（ratioGate=0）、没有作品的号
（work=0）都拿不到放宽。AlexStocks：mass 0.99、ratioGate 1、work 1，relief 2.96，社区 5.4 → 7.4。

| followers / following（示例值） | v19 ratioPts | relief（work 满） |
|---|---|---|
| 852 / 2483（AlexStocks） | 1 | 2.96 |
| 400 / 600 | 1.5 | 1.96 |
| 1000 / 9500 | 0 | 0.01 |
| 1500 / 15000 | 0 | 0 |
| 300 / 9000 | 0 | 0 |
| 130 / 1600 | 1 | 0 |
| 2600 / 12000 | 0 | 1.87 |
| 5000 / 20000 | 0 | 2.53 |

风险层的 `follow_farming` 信号（`scoring/rules/risk-rules-v10.json`）与隐藏的 `spamBotScore` 不变。

## 5. 采集改动与 API 成本

GitHub API 额外调用：**0**。

- `reviewed_prs` 已由共同创作者探针在每个归属候选仓库的同一个 GraphQL 请求里查询
  （`repo:R is:pr reviewed-by:LOGIN -author:LOGIN` 的 `issueCount`，已排除自评），过去只用于展示与报告。
  v20 用 `reviewReposFromTopRepos` 把归属仓库的这项数据写进 `metrics.review_repos`
  （`{repo, stars, reviewed_prs, landed}`）。
- 旧快照不必重扫：`top_repos[].co_creator_facts` 里已有同样的数据。后端在从快照重新评分时派生
  `review_repos` 并写回发布的 metrics，SDK 的 `verifyScan` 因此能复算出相同分数。
- `contributionsCollection.totalPullRequestReviewContributions` 已经在拉取，但 v19 只用它判断
  `activity_type_count` 是否 > 0，数值被丢弃。v20 把它记为 `pr_review_contributions_last_year`，**不计分**
  （只覆盖近一年，不区分仓库，也不能排除小仓库刷量）。

覆盖面的已知缺口（后续可选，均不新增请求）：

- 个人仓库（owner = 本人）不在归属候选里，没有评审数。可以在 `fetchOwnRepoCommunityRaw` 已有的计数查询里
  再加一个 `reviewed` 别名（每个社区仓库多 1 个 search，最多 6 个），并按该仓库的社区真实度加权。
- 评审数含 dependabot / renovate 的 PR。可在查询串加 `-author:app/dependabot -author:app/renovate`；这会改变
  已采集数据的含义，需要采集版本升级（v9）。每仓库 8 倍落地工作上限与对数曲线的封顶已经限制了这部分影响。

## 6. 模拟

方法：从生产核心 D1 只读、逐个拉取 v8 快照（按用户名走 `idx_public_scan_runs_user_collection_completed`，
每次一条、LIMIT 1，共 63 个账号，未做任何全表 join）。v19 用冻结副本复算（与存储值逐一一致），
v20 用本分支代码，`review_repos` 从快照 `top_repos` 派生。样本按分数段从 `scores` 的索引范围各取若干，
另加隐藏 bot 分 ≥ 2 的账号和粉丝 300–2000 的维护者段。分数段按降序取头部，所以很多账号落在 x9.9，
是边界上的最坏情况：+0.1 就会跨档。

结果（63 个账号；除 AlexStocks 外只按类型标注；评审曲线为第 3 节采用的 `logRatio(E/10, 100)`）：

- 没有一个账号降分；30 个不变，33 个上升，平均 +0.54，最大 +5.60（AlexStocks，仍为 95.2）。
- 变化只出现在贡献质量（最大 +4.6）和社区影响（最大 +2.0，只有 2 个账号变化：AlexStocks 和一个
  粉丝/关注 0.70 的维护者 +0.5）。其余四个维度对所有账号都是 0。
- v19 复算与存储的 v19 总分 63/63 完全一致。
- 缺失数据：14 个账号没有任何归属仓库（因此没有 `reviewed_prs`），它们的贡献质量全部不变。另对全部 63 个
  账号去掉 `review_repos` 再算一次 v20：没有一个低于 v19。v8 快照里有归属仓库的账号都带有 `reviewed_prs`。
- 档位变化 13 个：12 个起点在 x9.8–x9.9（取样方式导致的边界），其中 6 个只涨了 0.2–0.9；
  由大量评审带来的是 5 个评审很多的维护者（+1.2 ~ +4.6）、一个在大型编译器仓库有 39 次评审的中段账号（+1.4）
  和 AlexStocks。
- 一个新人账号评审了 53 个 PR，但都在小仓库，有效评审 0，不加分。
- 5 个关注远多于粉丝的账号：社区影响全部不变；其中 1 个因为在真实仓库里有 57 次评审，贡献质量 +1.1。

| 类型 | 数量 | 平均 Δ | 最大 Δ | 上升数 | 档位变化 |
|---|---|---|---|---|---|
| AlexStocks | 1 | +5.60 | +5.60 | 1 | 1（Integration → Mahayana） |
| 顶级维护者（v19 ≥ 95，评审 < 200） | 4 | +0.08 | +0.10 | 3 | 0 |
| 评审很多的维护者（评审 ≥ 200） | 17 | +1.21 | +4.60 | 17 | 5 |
| 强维护者（85–95） | 5 | +0.40 | +0.80 | 4 | 4（都在 89.8–89.9） |
| 中上（70–85） | 14 | +0.24 | +1.00 | 6 | 2（都在 79.9） |
| 中段（50–70） | 8 | +0.17 | +1.40 | 1 | 1（69.9） |
| 新人 / 低分（< 50） | 9 | 0 | 0 | 0 | 0 |
| 疑似互关刷粉（关注 ≥ 1000 且 ≥ 5 倍粉丝） | 5 | +0.22 | +1.10 | 1 | 0 |

逐账号明细（ΔCQ = 贡献质量，ΔCI = 社区影响；other dims 为其它四个维度的变化；评审为原始数 / 加权有效数）：

| # | type | v19 | v20 | Δ | ΔCQ | ΔCI | other dims | realm v19→v20 | reviews raw / effective | followers / following (ratio band) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | AlexStocks (motivating case) | 89.60 | 95.20 | +5.60 | +3.6 | +2.0 | 0 | Integration → **Mahayana** | 2147 / 1795 | 852 / 2483 |
| 2 | review-heavy maintainer | 98.80 | 99.00 | +0.20 | +0.2 | +0.0 | 0 | Mahayana | 568 / 568 | >= 10 |
| 3 | review-heavy maintainer | 98.70 | 98.80 | +0.10 | +0.1 | +0.0 | 0 | Mahayana | 242 / 219 | >= 10 |
| 4 | review-heavy maintainer | 98.70 | 98.90 | +0.20 | +0.2 | +0.0 | 0 | Mahayana | 996 / 936 | >= 10 |
| 5 | top maintainer | 98.70 | 98.80 | +0.10 | +0.1 | +0.0 | 0 | Mahayana | 36 / 35 | >= 10 |
| 6 | review-heavy maintainer | 98.50 | 98.60 | +0.10 | +0.1 | +0.0 | 0 | Mahayana | 235 / 234 | >= 10 |
| 7 | review-heavy maintainer | 98.50 | 98.70 | +0.20 | +0.2 | +0.0 | 0 | Mahayana | 395 / 360 | 1-10 |
| 8 | review-heavy maintainer | 98.40 | 98.60 | +0.20 | +0.2 | +0.0 | 0 | Mahayana | 633 / 623 | >= 10 |
| 9 | review-heavy maintainer | 98.40 | 98.60 | +0.20 | +0.2 | +0.0 | 0 | Mahayana | 4206 / 3540 | >= 10 |
| 10 | top maintainer | 98.40 | 98.50 | +0.10 | +0.1 | +0.0 | 0 | Mahayana | 101 / 79 | >= 10 |
| 11 | top maintainer | 98.30 | 98.40 | +0.10 | +0.1 | +0.0 | 0 | Mahayana | 44 / 40 | >= 10 |
| 12 | review-heavy maintainer | 98.30 | 98.50 | +0.20 | +0.2 | +0.0 | 0 | Mahayana | 400 / 383 | >= 10 |
| 13 | top maintainer | 98.30 | 98.30 | +0.00 | +0.0 | +0.0 | 0 | Mahayana | 0 / 0 | 1-10 |
| 14 | strong maintainer | 89.90 | 90.40 | +0.50 | +0.5 | +0.0 | 0 | Integration → **Mahayana** | 29 / 20 | >= 10 |
| 15 | review-heavy maintainer | 89.90 | 93.30 | +3.40 | +3.4 | +0.0 | 0 | Integration → **Mahayana** | 396 / 306 | >= 10 |
| 16 | review-heavy maintainer | 89.90 | 91.10 | +1.20 | +1.2 | +0.0 | 0 | Integration → **Mahayana** | 1160 / 1146 | >= 10 |
| 17 | strong maintainer | 89.90 | 90.70 | +0.80 | +0.8 | +0.0 | 0 | Integration → **Mahayana** | 29 / 25 | 1-10 |
| 18 | strong maintainer | 89.90 | 90.20 | +0.30 | +0.3 | +0.0 | 0 | Integration → **Mahayana** | 5 / 4 | 1-10 |
| 19 | review-heavy maintainer | 89.80 | 92.90 | +3.10 | +3.1 | +0.0 | 0 | Integration → **Mahayana** | 1076 / 1021 | 1-10 |
| 20 | strong maintainer | 89.80 | 89.80 | +0.00 | +0.0 | +0.0 | 0 | Integration | 0 / 0 | 1-10 |
| 21 | strong maintainer | 89.80 | 90.20 | +0.40 | +0.4 | +0.0 | 0 | Integration → **Mahayana** | 122 / 94 | 1-10 |
| 22 | review-heavy maintainer | 89.80 | 94.40 | +4.60 | +4.6 | +0.0 | 0 | Integration → **Mahayana** | 807 / 754 | 1-10 |
| 23 | review-heavy maintainer | 89.60 | 89.70 | +0.10 | +0.1 | +0.0 | 0 | Integration | 259 / 252 | >= 10 |
| 24 | upper-mid | 84.90 | 85.00 | +0.10 | +0.1 | +0.0 | 0 | Integration | 9 / 9 | >= 10 |
| 25 | review-heavy maintainer | 84.90 | 85.80 | +0.90 | +0.9 | +0.0 | 0 | Integration | 430 / 203 | 1-10 |
| 26 | review-heavy maintainer | 84.90 | 86.80 | +1.90 | +1.9 | +0.0 | 0 | Integration | 845 / 810 | >= 10 |
| 27 | upper-mid | 84.90 | 85.90 | +1.00 | +1.0 | +0.0 | 0 | Integration | 25 / 24 | 1-10 |
| 28 | upper-mid | 84.90 | 85.50 | +0.60 | +0.6 | +0.0 | 0 | Integration | 132 / 84 | 1-10 |
| 29 | review-heavy maintainer | 79.90 | 82.60 | +2.70 | +2.7 | +0.0 | 0 | VoidRefining → **Integration** | 291 / 284 | 1-10 |
| 30 | upper-mid | 79.90 | 80.10 | +0.20 | +0.2 | +0.0 | 0 | VoidRefining → **Integration** | 5 / 3 | 1-10 |
| 31 | upper-mid | 79.90 | 79.90 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 0 / 0 | >= 10 |
| 32 | upper-mid | 79.90 | 80.80 | +0.90 | +0.9 | +0.0 | 0 | VoidRefining → **Integration** | 68 / 64 | 0.3-1 |
| 33 | upper-mid | 79.90 | 79.90 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 2 / 1 | 1-10 |
| 34 | follow-farmer pattern | 78.70 | 79.80 | +1.10 | +1.1 | +0.0 | 0 | VoidRefining | 57 / 57 | 0.1-0.3 |
| 35 | follow-farmer pattern | 78.20 | 78.20 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 0 / 0 | < 0.1 |
| 36 | upper-mid | 78.00 | 78.00 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 1 / 1 | >= 10 |
| 37 | follow-farmer pattern | 78.00 | 78.00 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 0 / 0 | 0.1-0.3 |
| 38 | upper-mid | 77.86 | 77.86 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 0 / 0 | 1-10 |
| 39 | follow-farmer pattern | 77.10 | 77.10 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 0 / 0 | 0.1-0.3 |
| 40 | follow-farmer pattern | 77.00 | 77.00 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 1 / 0 | 0.1-0.3 |
| 41 | upper-mid | 77.00 | 77.00 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 0 / 0 | 1-10 |
| 42 | review-heavy maintainer | 76.37 | 77.67 | +1.30 | +1.3 | +0.0 | 0 | VoidRefining | 1033 / 1033 | >= 10 |
| 43 | upper-mid | 74.90 | 74.90 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 1 / 1 | 1-10 |
| 44 | upper-mid | 74.90 | 74.90 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 0 / 0 | >= 10 |
| 45 | upper-mid | 74.90 | 74.90 | +0.00 | +0.0 | +0.0 | 0 | VoidRefining | 0 / 0 | 1-10 |
| 46 | upper-mid | 74.90 | 75.40 | +0.50 | +0.0 | +0.5 | 0 | VoidRefining | 0 / 0 | 0.3-1 |
| 47 | mid | 69.90 | 71.30 | +1.40 | +1.4 | +0.0 | 0 | Deity → **VoidRefining** | 39 / 39 | 0.1-0.3 |
| 48 | mid | 69.90 | 69.90 | +0.00 | +0.0 | +0.0 | 0 | Deity | 0 / 0 | 1-10 |
| 49 | mid | 69.90 | 69.90 | +0.00 | +0.0 | +0.0 | 0 | Deity | 0 / 0 | >= 10 |
| 50 | mid | 69.90 | 69.90 | +0.00 | +0.0 | +0.0 | 0 | Deity | 0 / 0 | 1-10 |
| 51 | mid | 59.90 | 59.90 | +0.00 | +0.0 | +0.0 | 0 | NascentSoul | 0 / 0 | 1-10 |
| 52 | mid | 59.90 | 59.90 | +0.00 | +0.0 | +0.0 | 0 | NascentSoul | 0 / 0 | >= 10 |
| 53 | mid | 59.90 | 59.90 | +0.00 | +0.0 | +0.0 | 0 | NascentSoul | 0 / 0 | 0.1-0.3 |
| 54 | mid | 59.90 | 59.90 | +0.00 | +0.0 | +0.0 | 0 | NascentSoul | 0 / 0 | 0.3-1 |
| 55 | newcomer / low | 49.90 | 49.90 | +0.00 | +0.0 | +0.0 | 0 | GoldenCore | 53 / 0 | 0.3-1 |
| 56 | newcomer / low | 49.90 | 49.90 | +0.00 | +0.0 | +0.0 | 0 | GoldenCore | 0 / 0 | 1-10 |
| 57 | newcomer / low | 49.90 | 49.90 | +0.00 | +0.0 | +0.0 | 0 | GoldenCore | 0 / 0 | 0.1-0.3 |
| 58 | newcomer / low | 39.90 | 39.90 | +0.00 | +0.0 | +0.0 | 0 | Foundation | 0 / 0 | 0.1-0.3 |
| 59 | newcomer / low | 39.90 | 39.90 | +0.00 | +0.0 | +0.0 | 0 | Foundation | 0 / 0 | < 0.1 |
| 60 | newcomer / low | 39.90 | 39.90 | +0.00 | +0.0 | +0.0 | 0 | Foundation | 0 / 0 | < 0.1 |
| 61 | newcomer / low | 29.90 | 29.90 | +0.00 | +0.0 | +0.0 | 0 | Qi | 0 / 0 | < 0.1 |
| 62 | newcomer / low | 29.90 | 29.90 | +0.00 | +0.0 | +0.0 | 0 | Qi | 0 / 0 | 1-10 |
| 63 | newcomer / low | 29.90 | 29.90 | +0.00 | +0.0 | +0.0 | 0 | Qi | 0 / 0 | < 0.1 |

## 7. 防刷分析

| 攻击 | v20 结果 |
|---|---|
| 自评 | 查询已用 `-author:LOGIN` 排除。 |
| 只评审、不写代码的账号 | 每仓库上限 8 × 落地工作，账号门槛要求合并 PR；归属本身也要求实质代码。增益 0（夹具 `review_only_account_no_code`）。 |
| 小号在自己的小仓库互评 | ≤30★ 声望为 0（夹具 `tiny_repo_alt_review_ring`，增益 0）。100★ / 500★ 的刷星仓库里 5000 次评审，弱账号最多 +1.6 / +2.0。 |
| 在超大仓库刷 LGTM 评论式评审 | 必须先成为该仓库的归属共同创作者；计数上限 8 × 本人落地工作；对数曲线在 E = 1000 封顶、4 分上限。弱账号在一个 40 万星仓库刷 10 万次：49.9 → 51.0；三个各刷 10 万次：49.9 → 51.9，不跨入高档。 |
| 对数曲线前段偏重（新风险） | 对数曲线不像指数那样在前段平缓。以 10 次有效评审为单位后，E = 3 只给 signal 0.057；弱账号在 10k★ 仓库有 20 次有效评审时 +0.5。样本中有效评审 < 50 的 12 个账号贡献质量平均 +0.37、最大 +1.4（纯 `logRatio(E, 1000)` 为 +0.75 / +2.1）。 |
| 机器人 PR 的橡皮图章 | 当前计数包含 bot PR；8 倍上限与对数封顶限制影响，查询层排除留作 v9 采集改动。 |
| 单个小仓库刷到很多评审 | 同上，声望与上限两道限制。 |
| 只靠评审把弱账号推进高档 | 弱账号原始分低于上限，抬升上限对其无效；原始分加项 ≤ 4 × accountGate。单元测试断言增益 ≤ 4、分数 < 60。对数曲线在 E ≥ 1000 时为 1，不会无界增长。 |
| 互关刷粉 | 关注是粉丝 10 倍以上不放宽；粉丝 < 100 不放宽；无作品不放宽。样本中两个约 1:10 的账号放宽 < 0.1，社区影响不变。 |

未处理：评审的质量（approve 是否走过场）无法用计数判断。需要的话可以取样评审正文长度或 CHANGES_REQUESTED
比例，但每个仓库会多 1 次请求，本稿不做。

## 8. 需要负责人决定

1. 是否接受「评审抬升贡献上限」这一思路，以及 4 分原始加项、对数曲线参数（单位 10、满分点 1000）、8 倍落地上限。
2. 关注比放宽是否用作品分（原创 + 贡献 + 生态）做门槛，还是改用更窄的信号（例如合并 PR 数）。
3. 是否在 v20 一起做个人仓库评审（不新增请求，多 1 个 search 别名）和 bot 排除（需采集 v9）。
4. AlexStocks 的手动 95.2：v20 复算正好 95.2，发布后可以撤掉手动值。
5. `pr_review_contributions_last_year` 是否展示，或在之后的版本用作「近期仍在评审」的修正。

## 9. 版本与发布

- 评分 v19 → **v20**（输出变化）。报告 v12 不变（报告文本已经引用 `reviewed_prs`）；若希望报告点评评审贡献，
  另行升级报告版本。
- 采集保持 v8：新增字段对旧快照可派生，不需要重扫。若采纳第 5 节的 bot 排除，则需采集 v9。
- 前端「Scoring rules in detail」各语言文案（`src/messages/*.json` 的 `rules.contribution_quality` 与
  `rules.community_influence`）要补上评审项和关注比放宽公式，否则页面公式与实际计分不一致。
- 需要修改 `config/release-versions.json`（targetRelease.score = v20、publicScoreReadOrder 增加 v20 等），
  并通过 `scripts/check-release-versions.mts`。
- **阻塞**：`config/release-freeze.json` 冻结了下一次发版（score_release_fallbacks 会复制完整快照，核心 D1
  空间不足）。冻结解除前不能发布 v20；本 RFC 与两个草稿 PR 都不改版本号、缓存版本或冻结文件。
