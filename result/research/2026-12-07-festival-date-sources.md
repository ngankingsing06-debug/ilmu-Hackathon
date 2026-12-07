# 节日日期数据源：每周服务器任务该抓哪一个（2026-12-07）

问题：Stockvia 要停止在 `app/src/packages/festival-dates/index.ts` 里手写节日日期。设想每周跑一次服务器任务：抓一份马来西亚公共假期列表 → 交给 ILMU LLM 挑出家庭烘焙相关的节日并写卡片文字 → 代码校验日期后入库。本笔记比较可抓的数据源，并给出主源、备源和代码必须做的校验。

方法：2026-12-07 用 curl 把 ICS、PDF、JSON 下载到 scratchpad 后自己解析（Python 标准库、pdftotext），条款和文档页用 WebFetch 读取。没有安装任何东西，没有注册账号，没有付费。

标记：
- **[S]** 今天亲手抓取并解析到的数据或文件（URL 已给）；
- **[S-页]** 用 WebFetch 读取的提供方自家页面（经摘要模型转述，原文措辞已尽量引用）；
- **[S3]** 第三方或社区来源；
- **[I]** 我们的推断；
- **[U]** 未亲眼核实。

仓库现有表（`festival-dates/index.ts`，来自 `2026-12-05-datasets.md` 第 5 节）2027：CNY 02-06、Raya 03-10、Haji 05-17、中秋 09-15、Deepavali 10-28、圣诞 12-25。

## 结论先行

| 数据源 | 格式 | 要 key | 费用 | 2027：CNY / Raya / Haji / 中秋 / Deepavali / 圣诞 | 覆盖到 | 自动抓取条款 | 结论 |
|---|---|---|---|---|---|---|---|
| **Google "Holidays in Malaysia" 公共日历** | ICS（也可走 Calendar API v3） | ICS 不要；API 要 | 免费 | 02-06 / 03-10 (tentative) / 05-17 (tentative) / **无** / 10-28 / 12-25 [S] | CNY、Raya、Haji、圣诞到 **2031**；Deepavali 只到 **2027** [S] | `calendar.google.com/robots.txt` 是 `Disallow: /` [S]；Google 条款禁止违反 robots.txt 的自动访问 [S-页] | **主源**（建议走 Calendar API 这个正式接口） |
| **BKPP（首相署）官方 Hari Kelepasan Am** | 网页 + 每年一个 PDF | 否 | 免费 | 02-06 / 03-10* / 05-17* / **无** / 10-28* / 12-25（* = Tertakluk kepada perubahan）[S] | 只到已公布年份（2027 的 PDF 于 2026-08 发布）[S] | 网页未见条款 [U] | **权威 + 备源**：用来侦测"新一年已公布"并交叉核对 |
| officeholidays.com ICS | ICS | 否 | 免费 | 02-06 / 03-10 / 05-17 / 无 / **10-29（错）** / 12-25 [S] | 2026–2027 [S] | 条款禁止自动采集、只许个人用途 [S-页] | 不用：条款禁止 + 2027 Deepavali 错一天 |
| publicholidays.com.my | 网页（无 ICS/API） | 否 | 免费 | 02-06 / 03-10 / 05-17 / 无 / 10-28 / 12-25 [S-页] | 网页列到 2027 | 条款禁止提取工具、仅限个人非商业 [S-页] | 不用 |
| Calendarific API | JSON | 是 | 免费 500 次/月，带"Limited Upcoming Data" | 网页版：02-06 / 03-10 / 05-17 / 无 / **无** / 12-25 [S-页]；API 未测 [U] | 未写明 | 须标注 "Powered by Calendarific"；数据缓存不得超过 30 天；不得转发 [S-页] | 不用：30 天缓存限制与"存进数据库"冲突，2027 网页缺 Deepavali |
| Nager.Date | JSON | 否 | 免费 | **不覆盖马来西亚** [S] | — | — | 不用 |
| API Ninjas Holidays | JSON | 是 | 免费层只给当年 | 未测 [U] | 免费层只到当年 [S-页] | 免费层禁止商业用途 [S-页] | 不用 |
| holidayapi.com | JSON | 是 | 商用 USD 249/年起 [S-页] | 未测 [U] | 1–2050+ [S-页] | 免费层细节未写明 [U] | 不用（要钱） |
| npm `date-holidays`（离线库） | YAML 规则 | 否 | 免费 | CNY 农历规则 / Raya = 1 Shawwal 计算 / Haji 只在州级规则 / 无 / 10-28 / 12-25 [S-页] | Deepavali 逐年写到 2030 [S-页] | 代码 ISC，**数据 CC-BY-SA-4.0** [S] | 只适合作测试对照，不作来源 |
| 香港天文台农历 API | JSON | 否 | 免费 | 2027-02-06 = 正月初一，2027-09-15 = 八月十五 [S] | 不限 | 条款未查 [U] | CNY、中秋的**校验对照**（仓库已在用） |

**中秋：所有假期源都没有**（不是公共假期）。中秋必须继续由代码计算（`midAutumn()`），用香港天文台 API 做对照。

## 1. Google Calendar "Holidays in Malaysia"

URL（无 key）：`https://calendar.google.com/calendar/ical/en.malaysia%23holiday%40group.v.calendar.google.com/public/basic.ics`

亲手抓取结果 [S]（2026-12-07 12:30 UTC）：
- HTTP 200，`content-type: text/calendar; charset=utf-8`，123,049 字节，312 个 VEVENT，年份 2021–2031。`X-WR-CALNAME:Holidays in Malaysia`，`X-WR-CALDESC:Holidays and Observances in Malaysia`。
- 每个事件的 `DESCRIPTION` 区分类型：`Public holiday`、`Public holiday in <州列表>`（州假，SUMMARY 带 "(regional holiday)"）、`Observance`（只有 Valentine's Day、Easter Sunday、Christmas Eve、New Year's Eve 四种）。未定日期在 SUMMARY 带 "(tentative)"，DESCRIPTION 带 "Date is tentative and may change."
- 最新 `LAST-MODIFIED` 为 2026-11-22，说明在维护。

2027 年相关事件 [S]：

| 事件（SUMMARY） | 日期 | 类型 |
|---|---|---|
| Chinese New Year's Day | 2027-02-06 | Public holiday |
| Second Day of Chinese New Year (regional holiday) | 2027-02-07 | 州假 |
| Valentine's Day | 2027-02-14 | Observance |
| Hari Raya Puasa (tentative) | 2027-03-10 | Public holiday |
| Hari Raya Puasa Holiday Day 2 (tentative) | 2027-03-11 | Public holiday |
| Hari Raya Haji (tentative) | 2027-05-17 | Public holiday |
| Diwali (regional holiday) | 2027-10-28 | 州假（除 Sarawak 外各州） |
| Christmas Eve | 2027-12-24 | Observance |
| Christmas Day | 2027-12-25 | Public holiday |

与仓库表：CNY、Raya、Haji、Deepavali、圣诞全部一致；**没有中秋**。

覆盖年限 [S]：Chinese New Year's Day、Christmas Day 各 11 条（2021–2031）；Hari Raya Puasa、Hari Raya Haji 到 2031（2027 起标 tentative）；**Diwali 只有 7 条（2021–2027）**，即 Deepavali 只有政府公布后才出现。2028：CNY 01-26，Raya 02-27 (tentative)，Haji 05-05 (tentative)，无 Diwali。

更新速度 [S]：2026 年开斋节相关事件的 `LAST-MODIFIED` 是 2026-03-20 08:19 UTC（马来语版 10:20 UTC），Hari Raya Haji 是 2026-05-21，即目视新月宣布当天就改了。

**陷阱 [S]**：2026 年英文版有 "Hari Raya Puasa Holiday" 2026-03-20 和 "Hari Raya Puasa" 2026-03-21 两条；马来语版把 03-20 标成 "Hari Raya Aidil Fitri (Hari Kedua)"。也就是说 **第一天不一定是日期最早的那条**，代码必须按名字挑 "Hari Raya Puasa"（不带 Holiday/Day 2）那条。仓库的 2026 Raya 第一天 03-21 与此一致。

其他变体 [S]：
- `en.malaysia.official%23holiday%40group.v.calendar.google.com`：268 个事件，**没有 Observance**（只有公共假期），2027 上述日期相同。
- `ms.malaysia%23holiday…`：马来语名称（"Hari Raya Aidil Fitri (tentatif)"、"Hari Deepavali (cuti serantau)"），日期相同。
- `zh-cn.malaysia%23holiday…`：返回的仍是英文名称。

条款与风险：
- `https://calendar.google.com/robots.txt` 内容为 `User-agent: * / Allow: /$ / Disallow: /` [S]。
- Google 服务条款（2026-07-30 生效）禁止 "using automated means to access content from any of our services in violation of the machine-readable instructions"，并以 robots.txt 为例 [S-页] `https://policies.google.com/terms`。按字面读，服务器定时抓 ICS 与此冲突；日历软件订阅这个 URL 是常见用法，但那是用户的日历客户端，不是我们的服务器 [I]。
- 正式接口是 Calendar API v3：`GET https://www.googleapis.com/calendar/v3/calendars/en.malaysia%23holiday%40group.v.calendar.google.com/events?key=…`。配额每项目每分钟 10,000 次，Standard Tier 免费 [S-页] `https://developers.google.com/workspace/calendar/api/guides/quota`。用 API key 读公共假日日历是社区常用做法 [S3] `https://dev.to/monfernape/get-country-holidays-using-google-calendar-api-3dh6`；**马来西亚这个日历 ID 经 API 读取我们没测（要 key）[U]**。2019 年有人报告某些假日日历 ID 走 API 返回 401 [S3]，需先测一次。
- Google 未公开说明这份数据的来源，也无准确性保证 [U]。日历 ID 未正式文档化 [S3]。
- 节日名称是英文假期名（"Diwali" 而非 "Deepavali"，"Hari Raya Puasa"），需映射到我们的 `FestivalKey` [S]。

## 2. 官方：BKPP（Bahagian Kabinet, Perlembagaan dan Perhubungan Antara Kerajaan，JPM）

页面：`https://www.kabinet.gov.my/hari-kelepasan-am/`。今天 curl 打开成功（HTTP 200）[S]；12-05 的 WebFetch 曾因 TLS 证书链报错打不开（见 `2026-12-05-datasets.md`），说明这个站对某些客户端不稳定 [I]。页脚 "TARIKH KEMASKINI : 07 Disember 2026" [S]。

页面上的下载链接 [S]：

| 年份 | 文件 | 服务器 Last-Modified |
|---|---|---|
| 2027 | `https://www.kabinet.gov.my/storage/2026/08/HKA_2027.pdf` | 2026-08-20 02:07 GMT（PDF 内 CreationDate 2026-08-10）|
| 2026 | `https://www.kabinet.gov.my/storage/2025/08/HKA-2026.pdf` | 2025-08-08 |
| 2025, 2024, 2023 | `storage/2024/11/hka_2025.pdf` 等 | — |

即**每年约 8 月公布下一年**（2026、2027 两年都是 8 月）[S]。文件名不统一（`HKA_2027`、`HKA-2026`、`hka_2025`），存放目录按上传月份 [S]，所以不能拼 URL，要从页面里找链接。

格式 [S]：PDF 1.7，6 页（联邦表、州表、联邦+州合表），有文字层（字体 Arial），`pdftotext -layout` 能取出文字；但**各州是否放假用图片打勾表示**（每页十几个图片对象），且 layout 模式下名称列与日期列错位（日期按顺序排出，名称另起一列）。联邦表 2027 按顺序对齐后：Tahun Baharu Cina 6 Februari；Hari Raya Puasa * 10 Mac（Hari Kedua * 11 Mac）；Hari Raya Qurban * 17 Mei（Hari Kedua * 18 Mei）；Hari Deepavali * 28 Oktober；Hari Krismas 25 Disember；没有中秋。"* Tertakluk kepada perubahan"（可能变动）。与仓库表一致。

可机读性：半机读。文字能抽，但表格对齐要靠推断，州别信息在图片里 [S]。Vercel 上没有 pdftotext，要用 JS 的 PDF 解析库 [I]。

条款：页面未见使用条款链接 [U]；日期本身是事实 [I]。

## 3. 其他公共假期源

### officeholidays.com
- ICS：`https://www.officeholidays.com/ics/malaysia`，HTTP 200，`text/calendar`，118 个事件，**只有 2026–2027** [S]。`REFRESH-INTERVAL:PT48H` [S]。
- 2027：CNY 02-06、Raya 03-10、Haji 05-17、圣诞 12-25，**Deepavali 2027-10-29**（该事件 `LAST-MODIFIED:20250714`，官方 2026-08 公布 10-28 后没改）[S]。网页 `https://www.officeholidays.com/countries/malaysia/2027` 也写 Oct 29 [S-页]。
- 条款 `https://www.officeholidays.com/about/terms-and-conditions`：不得 "conduct any systematic or automated data collection activities"、不得用 "robot, spider or other automated means"；"You may only use our website for your own personal purposes"；不得 "exploit material from our website for a commercial purpose" [S-页]。
- 结论：条款禁止，数据已有一处过期错误。不用。

### publicholidays.com.my
- `https://publicholidays.com.my/2027-dates/`：CNY 02-06、Raya 03-10、Haji 05-17、Deepavali 10-28、圣诞 12-25，无中秋；无 ICS/API；2027 写"from multiple sources"，没给官方链接 [S-页]。
- 条款 `https://publicholidays.com.my/terms-conditions`："It is not permitted to use extraction tools or tools to download parts of this website"；"for your own personal and non-commercial use only" [S-页]。不用。

### Calendarific
- 定价 `https://calendarific.com/pricing`：Free USD 0，500 次/月，"Attribution Required"，"Limited Upcoming Data"；Starter USD 12/月或 100/年，10,000 次 [S-页]。要 API key [S-页]。
- 支持 MY 及 15 个州 [S-页] `https://calendarific.com/supported-countries`。
- 网页 `https://calendarific.com/holidays/2027/MY`：CNY 02-06、Raya 03-10、Haji 05-17、圣诞 12-25，**2027 没有 Deepavali，也没有中秋** [S-页]。API 返回什么没测 [U]。
- 条款 `https://calendarific.com/terms`：§4.3(c) "You must not cache, store, or persist the Data returned from our API for more than thirty (30) calendar days"；§4.1(b) 须显示 "Powered by Calendarific"；§4.2(e) 不得转发数据 [S-页]。我们要把日期存进数据库长期用，与 30 天限制冲突。不用。

### Nager.Date
- `https://date.nager.at/api/v3/AvailableCountries` 的列表里没有 MY（有 SG、ID）；`/api/v3/PublicHolidays/2027/MY` 返回 HTTP 204 空 [S]。不覆盖。

### API Ninjas、holidayapi.com
- API Ninjas `https://api-ninjas.com/api/holidays`：要 key；"/v2/holidays: Free plans can omit it or pass the current year; other years require a premium plan"；"Commercial use of the Holidays API is not permitted on the free tier"；未写明覆盖马来西亚 [S-页]。不用。
- holidayapi.com `https://holidayapi.com/pricing`：Countries 计划 USD 249/年，含商用 [S-页]；免费层范围未写明 [U]。要钱，不用。

### npm `date-holidays`（commenthol）
- 数据 `https://raw.githubusercontent.com/commenthol/date-holidays/master/data/countries/MY.yaml`：CNY 用农历规则；开斋节按 "1 Shawwal" 计算，2026 有手动修正（disable 03-20, enable 03-21），**2027 没有修正**，所以 2027 开斋节是算出来的，算出哪天我们没运行验证 [U]；Hari Raya Haji 只在州级规则里出现 [S-页]；Deepavali 逐年写死，2027 为 10-28，到 2030 [S-页]；无中秋。
- 仓库最近推送 2026-12-05，MY 文件最近一次日期更新 2026-02-26；npm 4.0.1，许可证 "ISC AND CC-BY-SA-4.0"（数据是 CC-BY-SA）[S] `https://api.github.com/repos/commenthol/date-holidays`。
- 结论：离线、无网络，但伊斯兰节日靠计算、数据是相同方式共享许可。最多作测试里的第二对照，不作来源，不加依赖。

### 香港天文台农历 API（CNY、中秋对照）
- `https://data.weather.gov.hk/weatherAPI/opendata/lunardate.php?date=2027-02-06` → 正月初一；`…2027-09-15` → 八月十五；2028-01-26 → 正月初一；2028-10-03 → 八月十五 [S]。与仓库 `chineseNewYear()`、`midAutumn()` 的 2027 结果一致。使用条款未查 [U]。

## 4. ILMU API（docs.ilmu.ai）

- Base URL（OpenAI 兼容）：`https://api.ilmu.ai/v1` [S-页] `https://docs.ilmu.ai`。
- 模型（`https://docs.ilmu.ai/docs/models/comparison.md`）[S-页]：`ilmu-v3.1`（旗舰推理，200k 上下文）、`ilmu-mini-v3.3`（官方建议起步模型，200k）、`ilmu-vision-v1.3`、`ilmu-glm-5.3`（1M）、`ilmu-glm-5.3-flash`（1M）；`nemo-super`、`ilmu-nemo-nano` 只在 Claw 套餐。
- JSON：Chat Completions 支持 `response_format` 的 `json_object` 和 `json_schema` [S-页] `https://docs.ilmu.ai/docs/getting-started/migrating.md`。`ilmu-v3.1`、`ilmu-mini-v3.3` 的 JSON mode 标 Yes；`ilmu-glm-5.3` 只支持 `json_object`，且回复可能包在 Markdown 代码块里 [S-页]。文档原话 "JSON mode guarantees valid JSON, not schema correctness"；必须在 prompt 里自己要求 JSON；"Some models wrap the JSON in a Markdown code fence" [S-页] `https://docs.ilmu.ai/docs/api/structured-outputs.md`。另：不支持的参数会被忽略、仍返回 200 [S-页]。
- 工具调用：`tools`、`tool_choice` 支持 [S-页]。
- **网页搜索**：有服务器端 `web_search` 工具，但只在 `ilmu-glm-5.3`、`ilmu-glm-5.3-flash` 上开启，且请求里不写任何参数就会自动给模型用；`ilmu-v3.1`、`ilmu-mini-v3.3` "never search"。每次 RM 0.04，结果按输入 token 计费；查询会发给第三方搜索商；Chat Completions 的响应里**不报告**是否搜索过 [S-页] `https://docs.ilmu.ai/docs/capabilities/web-search.md`。
- 价格（RM / 百万 token，输入/输出）：`ilmu-mini-v3.3` 0.20 / 1.20；`ilmu-v3.1` 4.00 / 16.00；`ilmu-glm-5.3-flash` 0.55 / 1.85；`ilmu-glm-5.3` 5.15 / 16.05 [S-页] `https://docs.ilmu.ai/docs/models/pricing.md`。
- 限速：PAYG 默认每模型 60 RPM，实际上限看 `x-ratelimit-limit-requests` 头；429 用 `x-ilmu-error-code` 区分 `rate_limit.exceeded`（等 `Retry-After`）和 `billing.token_quota_exhausted`（重试无用）[S-页] `https://docs.ilmu.ai/docs/platform/rate-limits.md`。

对本任务的含义 [I]：用 `ilmu-mini-v3.3` + `json_schema`。它不会上网，日期只能来自我们喂进去的列表，这正是我们要的；glm 系列会悄悄搜索、日期来源不可追溯，不要用。只喂未来 18 个月内、已过滤的约 30 条事件（不是整份 123 KB 的 ICS），每周一次，费用估计每次不到 RM 0.01。

## 5. 推荐

**主源：Google "Holidays in Malaysia"**，经 **Calendar API v3**（API key，免费）读取 `en.malaysia#holiday@group.v.calendar.google.com`，参数 `timeMin=今天`、`timeMax=今天+2 年`、`singleEvents=true`。理由：唯一一个同时满足免费、机读、有州别/tentative 标记、维护及时（目视新月当天更新）、2027 五个节日全部与官方 PDF 一致的源。之所以走 API 而不是 ICS：ICS 所在的 calendar.google.com 的 robots.txt 禁止一切，Google 条款不许违反它的自动访问；API 是 Google 提供的正式接口 [I]。**第一步要做的**：建一个 key 测一次这个日历 ID 走 API 能否返回（我们没测，[U]）。如果 API 不通，同一份数据的 ICS URL 能用，但要接受上面的条款风险，由用户决定。

**备源：BKPP 官方页面**。每周任务同时抓 `https://www.kabinet.gov.my/hari-kelepasan-am/`，找 `HKA_<年份>.pdf` 链接：
- 出现新年份的 PDF 时（约每年 8 月），提醒 Owner/团队"<年份> 官方假期已公布"，并用 PDF 文字（交给 LLM 对齐表格）与 Google 的日期逐项比对；
- Google 抓取失败时，保留数据库里已有的日期，不清空，屏幕标"日期来源暂时不可用"；
- 手写表 `GAZETTED` 降为最后兜底和测试夹具，不再是来源。

**中秋和春节**：继续用代码计算（`midAutumn()`、`chineseNewYear()`），香港天文台 API 作测试对照。Google 的 CNY 只用来互相核对。**圣诞**固定 12-25。

**ILMU 的分工**：LLM 只做两件事：从已过滤的事件里挑出与烘焙相关的（返回事件 UID 或原样 SUMMARY + 日期），并写卡片文字。日期不由 LLM 生成。

### 代码必须检查的事
1. **抓取**：HTTP 200；JSON（API）或 `text/calendar`（ICS）；日历名为 "Holidays in Malaysia"；事件数在合理范围（今天 ICS 每年 25–35 条）。任何一项不对，整次作废，不写库。
2. **LLM 输出只能引用输入**：每个选中的节日，其日期必须与某个输入事件的 DTSTART 完全相同，且该事件的 SUMMARY 用现有的 `festivalKeyOf()` 能识别为同一个 `FestivalKey`。对不上的丢弃。用 `json_schema` 并在代码里再验一遍结构（JSON mode 不保证结构），先剥掉可能的 Markdown 代码块。
3. **按名字挑第一天，不按最早日期**：Raya 取 SUMMARY 为 "Hari Raya Puasa"（不含 "Holiday"/"Day 2"）的那条；Haji 取 "Hari Raya Haji"（不含 "Day 2"/"holiday"）；CNY 取 "Chinese New Year's Day"；Deepavali 取 "Diwali"。2026 年的 "Hari Raya Puasa Holiday" 在第一天之前一天，就是反例。
4. **与计算值核对**：CNY 必须等于 `chineseNewYear(year)`，不等就不写、报警。中秋只用 `midAutumn(year)`，不从外部取。圣诞必须是 12-25。
5. **合理区间** [I]：CNY 在 01-21 至 02-20；Deepavali 在 10-15 至 11-15；Haji 比同年 Raya 晚 66–71 天；Raya 比上一年早 10–12 天（伊斯兰历每年约短 11 天）。超出就不写、报警。
6. **"tentative"/"Tertakluk kepada perubahan" 要保存**：存一个 `tentative` 布尔值（来自 SUMMARY 的 "(tentative)"），屏幕上标"可能变动"。
7. **日期变动不悄悄覆盖**：已存的日期与新抓的不同（例如目视新月后 Raya 挪一天），写入新日期，同时给 Owner 一条"Raya 从 X 改到 Y"的通知，因为备货窗口跟着变。每条记录存 `source`、抓取时间和事件的 `LAST-MODIFIED`/`updated`。
8. **缺年份不猜**：Google 只在政府公布后才列 Deepavali（目前只到 2027）。某年缺 Deepavali，就保持"该年未覆盖"（现有 `sellingWindows()` 跳过未覆盖年份的做法保留），不推算。
9. **只增不删**：抓到的列表变短（例如源出错只返回一年），不删除已有年份。
10. **两源对照**：BKPP PDF 公布的年份，Raya/Haji/Deepavali 与 Google 不一致时，以官方为准并报警（officeholidays 的 2027 Deepavali 10-29 就是一个第三方源落后于官方的实例）。

## 未能核实

- Google Calendar API 用 API key 读马来西亚假日日历 ID 是否可行（需要建 key）[U]。
- Google 假日数据的来源与准确性承诺 [U]。
- Calendarific API（而非网页）对 2027 MY 的返回 [U]。
- `date-holidays` 对 2027 开斋节算出的日期 [U]。
- BKPP 网站与香港天文台 API 的使用条款 [U]。
- 2026 年开斋节实际放假安排：Google 与 officeholidays 都写第一天是 2026-03-21，另有 03-20 假日；仓库写 21–22 Mar，第一天一致，第二天未再核实 [S/U]。

## 来源

- Google ICS：`https://calendar.google.com/calendar/ical/en.malaysia%23holiday%40group.v.calendar.google.com/public/basic.ics`（及 `en.malaysia.official`、`ms.malaysia`、`zh-cn.malaysia` 变体）；`https://calendar.google.com/robots.txt`；`https://policies.google.com/terms`；`https://developers.google.com/workspace/calendar/api/guides/quota`；`https://dev.to/monfernape/get-country-holidays-using-google-calendar-api-3dh6`
- BKPP：`https://www.kabinet.gov.my/hari-kelepasan-am/`；`https://www.kabinet.gov.my/storage/2026/08/HKA_2027.pdf`；`https://www.kabinet.gov.my/storage/2025/08/HKA-2026.pdf`
- officeholidays：`https://www.officeholidays.com/ics/malaysia`；`https://www.officeholidays.com/countries/malaysia/2027`；`https://www.officeholidays.com/about/terms-and-conditions`
- publicholidays.com.my：`https://publicholidays.com.my/2027-dates/`；`https://publicholidays.com.my/terms-conditions`
- Calendarific：`https://calendarific.com/pricing`；`https://calendarific.com/supported-countries`；`https://calendarific.com/holidays/2027/MY`；`https://calendarific.com/terms`
- Nager.Date：`https://date.nager.at/api/v3/AvailableCountries`；`https://date.nager.at/api/v3/PublicHolidays/2027/MY`
- API Ninjas：`https://api-ninjas.com/api/holidays`；holidayapi：`https://holidayapi.com/pricing`
- date-holidays：`https://raw.githubusercontent.com/commenthol/date-holidays/master/data/countries/MY.yaml`；`https://api.github.com/repos/commenthol/date-holidays`；`https://registry.npmjs.org/date-holidays/latest`
- 香港天文台：`https://data.weather.gov.hk/weatherAPI/opendata/lunardate.php?date=2027-09-15`
- ILMU：`https://docs.ilmu.ai`；`https://docs.ilmu.ai/docs/models/comparison.md`；`https://docs.ilmu.ai/docs/models/pricing.md`；`https://docs.ilmu.ai/docs/getting-started/migrating.md`；`https://docs.ilmu.ai/docs/api/structured-outputs.md`；`https://docs.ilmu.ai/docs/capabilities/web-search.md`；`https://docs.ilmu.ai/docs/platform/rate-limits.md`
