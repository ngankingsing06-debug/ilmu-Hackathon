# 评审：柜台二维码（/qr 和 /shop/poster）

被评对象：
- 固定地址 `app/src/app/qr/route.ts`
- 打印页 `app/src/app/shop/poster/`
- `app/src/ui/shop/qr.ts`、`poster.ts`、`print-button.tsx`
- `locale-shop-v3.ts` 末尾新加的字符串
- e2e 最后一个用例

依据：
- grilling-log Q55、Q59
- 设计稿 `pic/v3-customer/04-counter-qr.png`
- 库评估 `research/2026-12-07-qr-library.md`
- 部署清单 §5 第 4a 步

评审规则（2026-12-07 用户）：最多 2 轮，只找错误并修改，不打分。

## 第 1 轮（2026-12-07，全新只读评审子代理）

截图在 `pic/reviews/2026-12-07-counter-qr-r1/`。

### 发现的错误

| # | 级别 | 错误 | 证据 |
|---|---|---|---|
| 1 | important | A4 海报的内容贴到纸边。`@page` 边距为 0，加上 `overflow: hidden` 和内容不收缩：第一行离纸顶 3.2 mm，最后一行离纸底 1.1 mm，普通打印机会裁掉。店名长一点（例如带 Sdn Bhd），首尾两行在屏幕上和 PDF 里都直接被切掉 | `pdf-en-a4-printemu.png`、`longname-a4.png`；打印模拟实测 |
| 2 | important | 代码注释和部署清单都说「店主 Shop 页有链接」，但这个链接还没有（店主页归 B），`Print the counter QR` 这个词条也没有任何地方用到 | 全仓 grep `shop/poster` |
| 3 | important | 测试没有检查二维码里编码的内容。e2e 只看 aria-label 和网址文字，两者都来自 `address.shown`。打印检查只看宽度，不看页数和四边留白。卡片版没有溢出检查 | `e2e/customer-shop.spec.ts:109-129` |
| 4 | important（潜在） | 二维码的地址来自 `STOCKVIA_SHOP_URL`。以后店主把它改成自己的域名，新印的码就是那个域名，和 Q59 选 vercel.app 的理由不一致 | `page.tsx:31`、`mode.ts` |
| 5 | nit | 样例海报自相矛盾：顶部写「不会发货」，底部写「也可以送货」 | `ms-768-a4.png` |
| 6 | nit | HitPay 开通后付款行没有跟着变 | `poster.ts:8` |
| 7 | nit | 马来文「kod ambil」：店里其他页面用「kod ambilan」；「Imbas untuk pesan」不如「Imbas untuk buat pesanan」通行 | `locale-shop.ts:102,166,197` |
| 8 | nit | 三步说明、付款行和卡片里的中文、马来文没有 `lang` 属性，PDF 里「食」可能用了日文字形（推论） | `page.tsx` |
| 9 | nit | `/QR`（大写）返回 404；页面标题只有英文；返回键回客人首页；卡片虚线太淡（未验证）；页面上没有语言切换 | 手动测试 |
| — | 不属于本功能 | e2e 第一个用例（下单）每跑一次都占用库存，同一台服务器跑多次后，鲜奶油的可留货量用完 | `e2e-order-stock-used-up.png` |

评审确认正确的部分：
- `/qr`：GET 和 HEAD 返回 307 和 `no-store`，带查询串时也一样，没有开放重定向；伪造 Host 头不影响跳转目标；POST 返回 405。
- `/shop/poster/任意` 返回 404；`layout` 参数乱填会回落到 A4 版。
- 24 张屏幕截图和 6 张打印模拟截图里的码，全部解码为 `/qr`。
- 二维码在 A4 上 88 mm，小卡上 63 mm。
- 两种版式的 PDF 都是 1 页 A4，按钮不会印出来；关掉背景图形后黑圆仍然印出来。
- 各种宽度都没有横向滚动。
- 海报的送货承诺和结账页一致。
- `uqr` 的 integrity 与评估记录一致；没有 `dangerouslySetInnerHTML`。

不属于本功能、评审看到的问题（都是别人在做的工作）：
- `scripts/forecast.ts` 字符串没闭合，`tsc` 报 5 个错；
- `app/owner/setup/connect/pos/pos.css` 用了 3 个裸 hex 颜色，`tokens.test.ts` 不通过。

### 第 1 轮之后的修复

| # | 改了什么 | 怎么验证 |
|---|---|---|
| 1 | 海报四边各留 10.5 mm 安全区。新增 `FitSheet`（`ui/shop/fit-sheet.tsx`）：只要第一行或最后一行越过安全区，就把文字（CSS 变量 `--fit`）缩小一级，最小缩到 0.55；二维码不缩。页面一加载、字体到位、文字变化、打印前都会重新量一次。店名最多两行。小卡也一样 | e2e：打印模拟下第一行和最后一行离纸边都 ≥ 8 mm，67 个字符的长店名也一样；PDF 是 1 页 |
| 2 | 注释和部署清单改成实际情况：店主页的链接要由 B 加上，在那之前店主直接打开 `/shop/poster` | 只改了文字 |
| 3 | e2e 断言海报二维码的 path 等于 `qrModules("<站点>/qr")`，也就是图案就是这个 `/qr` 的编码；A4 和小卡的 PDF 都只有 1 页；小卡都没有溢出 | e2e 连跑两次，6/6 通过 |
| 4 | 新增可选环境变量 `STOCKVIA_QR_ORIGIN`（`counterOrigin`）：店铺网址以后换成自己的域名时，设成原来的 vercel.app 地址，新印的码就和旧码一样；格式不对就报错，不会静默回落 | `qr.test.ts`；部署清单第 3 节和第 5 节 4a |
| 5 | 样例横幅改成「Sample shop: orders are not real」（中文和马来文也改），不再和「也可以送货」矛盾 | 截图 |
| 7 | 马来文改成「Tunjukkan kod ambilan」「Imbas untuk buat pesanan」，和店里其他页面用词一致 | e2e |
| 8 | 中文和马来文片段都单独包一个 `<span lang>` | 代码 |
| 9（一部分） | 页面标题跟着语言走；裁剪虚线改成深灰 `--cust-mute` | 代码 |
| e2e 库存 | 下单那条用例最后会取消订单，把货放回货架；测试店的数据库重新导入了一次 | 连跑两次都通过 |

没改：
- 第 6 条：自取单网上付款（Q57）还没做，现在自取只能在柜台付，海报写的是对的。Q57 做好时再改这一行。
- 第 9 条的其余几项：
  - `/QR` 大写：Windows 文件名不分大小写，不能再建一个 `QR` 目录；要在共享的 `next.config` 里加转向，不在我的范围。
  - 返回键回客人首页：这样也能用。
  - 打印页没有语言切换：语言跟着 cookie 走，店主在商店页切换一次就行。

## 第 2 轮（2026-12-07，全新只读评审子代理，最后一轮）

截图在 `pic/reviews/2026-12-07-counter-qr-r2/`。评审跑过的检查：`tsc` 只有别人的 `scripts/forecast.ts` 报错；depcruise 通过；243 个单元测试通过；e2e 6/6 通过。

第 1 轮问题复核：
- 修好：#4、#5、#7、#8，以及 e2e 占用库存的问题。
- #6 不改，评审认可理由。
- 部分修好：#1、#2、#3、#9。

| # | 级别 | 错误 | 证据 |
|---|---|---|---|
| 1 | important | 店名太长时被截成「…」，但缩字逻辑看不到被截断（截断后元素高度不变），印出来缺字 | `cards-longname-clamped.png`、`a4-83name-clamped.png` |
| 2 | important | 小卡左右只留 6.3 mm（`padding: 5cqw 3cqw`），文字和样例横幅离纸边 6.6–7.5 mm | `cards-zh-edge-7mm.png` |
| 3 | nit | 关掉 JS 时，样例店 A4 的最后一行跑出纸外 4.5 mm | `nojs-sample-a4-overflow.png` |
| 4 | nit | e2e 的二维码比对是同一个函数自己比自己；小卡没有长店名用例，也没查左右留白 | `e2e/customer-shop.spec.ts` |
| 5 | nit | `tabular-nums` 让连字符变宽：「SMP - Bakeware」 | `ms-320-hyphen-gaps.png` |
| 6 | nit | 小卡上的中文在「订 / 单」中间断行 | `cards-zh-edge-7mm.png` |
| 7 | nit | 中文界面下，海报上的英文没有 `lang="en"` | 代码 |
| 8 | nit | `STOCKVIA_QR_ORIGIN` 接受 http，但报错文字说必须是 https | `qr.ts:20` |
| 9 | nit | 店主页还没有入口（归 B）；中文「选材料」不准，店里也卖器具 | 代码 |

### 第 2 轮之后的修复

| # | 改了什么 | 怎么验证 |
|---|---|---|
| 1 | `FitSheet` 判断「太高」时，也把任何被截断的段落算进去（`scrollHeight > clientHeight`），所以长店名会继续缩字，直到能完整显示 | e2e：A4 和小卡都用 57 字符店名，断言没有段落被截断 |
| 2 | 小卡左右留白改成 4cqw（8.4 mm） | e2e：A4 和小卡的所有文字和二维码，离四边纸边都 ≥ 8 mm（默认店名和长店名都测） |
| 3 | `FitSheet` 加 `start`，作为没有 JS 时的字号；样例店 A4 从 0.9 开始 | 关掉 JS 打印模拟：A4 离纸边 14.7 mm，小卡 8.7 mm，没有截断 |
| 4 | 单元测试加 golden：固定网址 `https://kedai-roti.vercel.app/qr` 的编码先用 OpenCV 解码确认，再把它的 sha256 写进 `qr.test.ts`，编码器有任何变化都会失败 | `qr.test.ts` 7/7 |
| 5 | `.poster-sheet` 用 `font-variant-numeric: normal`，连字符恢复正常宽度 | 截图 |
| 6 | 海报里的中文用 `word-break: keep-all`，只在标点处断行 | 截图：「样例商店：订单不是真的」 |
| 7 | `.poster-sheet` 加 `lang="en"`，中文和马来文片段各自带 `lang` | 代码 |
| 8 | 只接受 https；http 只允许 localhost | `qr.test.ts` |
| 9 | 中文改成「选商品或食谱套装」 | 代码 |

最后的结果：
- 单元测试 263 个通过（`src/ui`、`src/app/qr`、locale）；
- e2e 连跑两次，都是 6/6 通过；
- 截图里所有二维码都解码为 `/qr`；
- 两种版式的 PDF 都是 1 页 A4。

按两轮的规则到此结束。还没做的：
- 店主页的入口：要由 B 在 `app/src/app/owner/shop/page.tsx` 加一行链接，词条已经准备好；
- `/QR` 大写会 404；
- 真机打印和手机相机扫码还没有试。
