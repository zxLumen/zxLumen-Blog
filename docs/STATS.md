# 首页统计(访客 / 留言 / 事件)

统计分三处展示,均为聚合数字,不含任何 cid/ip 明细:

## 展示位置

- **访客统计(悬浮)**:首页**右上角悬浮按钮**(如「访问 12 · 访客 5」),**可拖动**(位置记入 `localStorage`),
  **鼠标悬停展开**浮层(移走自动折叠),显示 **访问量(PV)**、**访客(UV)**、近 7 天 PV 趋势。**公开可见**,功能门控 `visitor-stats`。
  - **触屏(设备不能悬浮)交互不同**:`hover` 不可用的设备只认**点击** —— 点按钮开、**第二次点即收起**;
    打开期间**滚动页面立刻收起**,点按钮/浮层以外处也收起。桌面仍纯 hover(点击不参与开关、
    滚动不收起)。判定用 `floating.canHover()`(`matchMedia('(hover: hover)')`,与视口宽 `narrow`
    解耦,视口宽只管定位)。**「服务器状态」悬浮件同样口径**。
- **项目点击**:每个**项目卡**上常驻显示「N 次点击」。
  - `demoUrl === '/'`(**指向本站,即「本页 · 个人主页」**)的项目:显示**全站访问量(PV)**,不显示链接点击;
  - 其余(外部 demo/repo)项目:N = **链接点击次数**(点「试用/repo」按钮 `project_click` 累计)。
- **admin「统计」Tab**:`/admin` → 统计,展示 **留言**(总/今日/公开/仅站长可见/留言者)、
   **简历下载**、**项目点击**(按项目列出)、**联系点击**(按方式列出:邮件/微信/电话/GitHub/留言)、
   **视频播放**(按视频列出:访客点进播放器的次数,每访客每天每集只计 1 次)、
   **应用点击**(按应用列出:未绑定其它事件的应用被点击的次数)、
  **访客**(PV/UV/今日/在线)、
**访客明细**(全部历史访客,按最近活跃倒序:昵称/别名、匿名 ID、访问/留言/简历/项目点击、最近活跃;
   **新客/回头客**徽标直接显示在折叠行昵称旁;
   点击行展开:首访时间、新客/回头客、会话次数与平均时长、设备(系统·浏览器·终端)、
   来源(referrer)、项目点击明细、最近事件流(最多 200 条))。仅站长可见。
   - **新客 / 回头客判定**:按**访问日(北京时间自然日)去重**——访问过 **≥ 2 个不同日期**为「回头客」,
     仅在某一天访问(即使当天访问多次)为「新客」。
   - **站长别名 / 备注**:每行有「起名 / 备注」按钮,行内输入(≤ 40 字,回车或点「保存」写入,
     Esc 取消),**只有站长自己看得见**,访客侧接口一律不下发。存新表 `visitor_aliases`
     (cid 主键 + 别名 + 更新时间,老库首次打开自动建表);接口 `GET /api/admin/visitor-alias`
     (仅站长),`POST { cid, alias }`,`alias` 为空串即清除。
     展示优先级:**站长备注 > 访客留言昵称 > cid 前 8 位**;两者都有时两个都显示。

## 采集方式(客户端 beacon)

- 页面加载时,`TrackBeacon` 向 `POST /api/track` 上报 `{type:'visit', target: pathname}`。
- 项目「试用/repo」链接、简历「下载」按钮点击时上报 `project_click`(target=项目 id)/ `resume_download`。
- **联系方式**点击上报 `contact_click`(target=`email` / `wechat` / `phone` / `github` / `guestbook`):
  邮件、微信、电话(页脚 compact 与关于页 full 两处)、GitHub、留言按钮。
- **应用栏点击**按每条应用的「绑定埋点」决定上报成什么(见 `StoredApp.bind` 与 `resolveAppTrack`):
  - 空 → `app_click`(target=应用 id),即**独立的应用点击**;
  - `github`/`wechat`/`email`/`phone`/`guestbook` → `contact_click`,与页面对应按钮**合并计数**;
  - `resume` → `resume_download`,与简历下载按钮**合并**;
  - 其它(项目 id,如 `proj-8f58rlh81`)→ `project_click`,与项目卡「试用/repo」**合并**。
  只重真点击(拖动后浏览器补发的那次 click 会被源码里的 `onClickCapture` 吞掉)。
- **应用卡片曝光**上报 `app_impression`(target=应用 id,带 `pos` 位置下标与 `session` 会话 id):
  应用栏用 `IntersectionObserver` 观察,卡片可见 ≥50% 时上报一次(`dwell=0`);
  **3 秒后仍可见且页面在前台**再报一条 `dwell=3` 的心跳。每次挂载内每张卡只报一次,
  刷新算新的一次曝光。`s3 = dwell=3 条数 / dwell=0 条数`。
  漏斗聚合脚本:`node scripts/app-funnel.mjs`(默认读 `apps/next-home/data/zx.db`,
  可选 `--db <path>` / `--days N`,输出 impression / click / ctr / s3 / r7 的 markdown 表)。
- **视频播放**上报 `vlog_play`(target=抖音 vid),**只在访客真的点进播放器时**才上报
  —— 打开首页、切换系列/集数、左右箭头、滑动切换都**不**计。抖音 iframe 跨域,收不到它内部的
  点击,也不发播放事件(播放器 3 个 bundle 的 `postMessage` 全是埋点/调试内部用途),因此改为
  监听**父窗口失焦 + `document.activeElement` 变成当前集的 `<iframe>`** 来反推「用户点了播放」
  (播放/暂停/进度条/全屏等都算「点了一下」)。纯被动监听,不拦截事件 → 播放交互零变化。
  - **去重**:服务端按 `cid + day + type + target` **原子去重**(每人每天同一集只记 1 次,
    `Db.addEventOnce`,单条 `INSERT … WHERE NOT EXISTS` 抗并发),前端另加本页级去重。
  - 已知限制:**iOS Safari / 微信内置浏览器等若不触发 iframe 获焦,这些平台会记 0**(漏记,非虚高)。
  - 2026-09-28 之前的历史数据是旧口径(每次进首页即计 1 次),偏高,admin 已标注。
- **防抖**:同一访客对同一 `type+target` 在 **2 秒内**重复上报只记一次(防手抖双击 / beacon 重试);
  `visit` / `leave` 不防抖。
- **停留时长**:页面**前台可见**时计时(切后台/隐藏暂停,回来继续累加),在离开
  (`pagehide` / `visibilitychange→hidden`)时上报 `{type:'leave', dwell: 秒数}`。
  仅前台计时,后台挂机不计入 → 更接近真实阅读时长。
- **区块浏览**:用 `IntersectionObserver` 观察 `section[id]`(projects/usage/about/guestbook),
  区块可见(≥50%)时计时,离开视口/卸载时上报 `{type:'section_view', target:'/#<id>', dwell: 秒数}`
  (可见 < 1s 不计)。`section_view` **不计入 PV/UV**。
- 服务端 `POST /api/track`:
  - **始终采集**(匿名聚合);
  - **排除**:站长本人(`isAdmin`)、常见爬虫/扫描器 UA;
  - **例外(MOCK)**:站长开启 MOCK(`zx_mock`,即以某匿名访客身份浏览)时**放行**,
    按该 mock cid 写入数据库,便于验收 多身份 PV/UV/点击 等链路;
  - 按 IP 宽松限流(120/分钟),超限静默丢弃;
  - 首次访问下发访客匿名 ID `zx_cid`(httpOnly)。
- 想产生统计数据请用 MOCK 切换身份(每个 mock 身份 = 一台独立设备)。

## 数据模型

`events` 表(`packages/shared/src/schema.ts`):

| 列 | 说明 |
|---|---|
| ts | UTC `YYYY-MM-DD HH:MM:SS` |
| day | 北京时 `YYYY-MM-DD`(UV/PV 按此聚合) |
| cid | 访客匿名 ID(UV 依据) |
| type | `visit` / `leave` / `section_view` / `project_click` / `resume_download` / `contact_click` / `vlog_play` / `app_click` |
| target | 路径 / 区块(`/#usage`)/ 项目 id / 文件名 / 联系方式 / 抖音 vid / 应用 id |
| ua | User-Agent(仅用于过滤,不展示) |
| referrer | 落地来源(document.referrer,仅 admin 可见) |
| dwell | 停留秒数(`leave` = 整页前台停留;`section_view` = 该区块可见时长) |

聚合在 `Db.stats()`(`packages/shared/src/server/db.ts`);SSR 由 `page.tsx` 计算后下发。

## 项目(admin 可增删/排序)

`/admin` → **项目** Tab 可**新增 / 编辑 / 排序(上移下移)/ 删除**项目:

- 存储:`meta` 键 `projects_config`(完整有序 JSON 数组;顺序即展示顺序)。首次未配置时以静态 `PROJECTS`(content.local.ts)为初始列表。
- **软删除**:删除 = 移入「垃圾箱」(标记 `deleted`,`/admin` 可恢复或彻底删除);首页不显示垃圾箱项目。
- 接口:`GET/POST/DELETE /api/admin/projects`(仅站长):GET 取全部(含垃圾箱)、POST 整表保存、DELETE 恢复静态默认。
- SSR:`page.tsx` 用 `getVisibleProjects()`(排除垃圾箱)下发给首页,**保存即生效**。

## 口径

- **PV** = `type='visit'` 行数(`leave` 不计入 PV);**UV** = 按 `(day, cid)` 去重;**在线** = 近 N 分钟(默认 5)内出现过的 cid 数(粗略估算)。
- **视频播放** = `type='vlog_play'` 行数,已按「同一访客 · 同一北京日 · 同一 vid」原子去重,
  所以数字 ≈ **「访客-视频」对数**(同一集同一人一天反复点只算 1 次;换一天可再计)。
- **会话**:同一 cid 相邻事件间隔 > 30 分钟切一次。
- **平均会话时长**:优先用会话内 `leave` 事件的 `dwell` 求和(真实前台停留);若该会话无 `dwell`(老数据 / 未触发离开上报),回退为「会话内首末事件间隔」估算。
- **admin 访客明细**:展开后显示「看过区块」(按区块聚合计数,用中文名)与「最近操作」(访问/点击/下载,`leave`/`section_view` 不重复列流水);区块目标形如 `/#usage`,显示为友好名(见 `SECTION_LABELS`)。
- 访客口径:**排除站长本人与 MOCK**;过滤爬虫;UV 按天去重。

## 隐私

公开区块**只展示聚合数字**,不含 cid / ip / 原始访问明细;cid 为随机匿名 ID,不下发前端。
