// 两份 demo(SQLite)共用 schema

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS comments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  author      TEXT NOT NULL,
  author_link TEXT DEFAULT '',
  body        TEXT NOT NULL,
  visibility  TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  parent_id   INTEGER DEFAULT NULL,
  is_admin    INTEGER NOT NULL DEFAULT 0,
  ip          TEXT DEFAULT '',
  author_cid  TEXT DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  archived    INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  archived_by TEXT DEFAULT '',
  archived_by_cid TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_comments_visibility ON comments(visibility, created_at);

CREATE TABLE IF NOT EXISTS usage (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  ts              TEXT NOT NULL,
  model           TEXT NOT NULL,
  input_tokens    INTEGER NOT NULL DEFAULT 0,
  output_tokens   INTEGER NOT NULL DEFAULT 0,
  cache_hit_tokens INTEGER NOT NULL DEFAULT 0,
  source          TEXT DEFAULT 'report'
);

CREATE INDEX IF NOT EXISTS idx_usage_ts ON usage(ts);

-- AI 网关用量(按 北京日 × 北京时 × 应用令牌 × 密钥池 × 模型 聚合;每次请求 upsert 累加)
CREATE TABLE IF NOT EXISTS ai_usage (
  day             TEXT NOT NULL,                 -- 北京日 YYYY-MM-DD
  hour            INTEGER NOT NULL DEFAULT 0,    -- 北京时 0-23
  app_id          TEXT NOT NULL,                 -- 应用令牌 id
  provider_id     TEXT NOT NULL DEFAULT '',      -- 密钥池 provider id
  model           TEXT NOT NULL DEFAULT '',
  requests        INTEGER NOT NULL DEFAULT 0,
  input_tokens    INTEGER NOT NULL DEFAULT 0,
  output_tokens   INTEGER NOT NULL DEFAULT 0,
  cache_hit_tokens INTEGER NOT NULL DEFAULT 0,
  audio_seconds   INTEGER NOT NULL DEFAULT 0,    -- 音频类请求时长(秒);文本请求恒为 0
  PRIMARY KEY (day, hour, app_id, provider_id, model)
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_day ON ai_usage(day);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS events (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  ts       TEXT NOT NULL,            -- UTC 'YYYY-MM-DD HH:MM:SS'
  day      TEXT NOT NULL,            -- 北京时 YYYY-MM-DD
  cid      TEXT DEFAULT '',          -- 访客匿名 ID(UV 依据)
  type     TEXT NOT NULL,            -- 'visit' | 'leave' | 'section_view' | 'project_click' | 'resume_download' | 'contact_click' | 'vlog_play'
  target   TEXT DEFAULT '',          -- 路径 / 区块 / 项目 id / 文件名 / 联系方式 / 抖音 vid
  ua       TEXT DEFAULT '',
  referrer TEXT DEFAULT '',          -- 落地来源(访客 document.referrer,仅 admin 可见)
  dwell    INTEGER DEFAULT 0,        -- 前台停留秒数(leave = 整页;section_view = 该区块可见时长;app_impression = 3 表示 3s 仍可见)
  session  TEXT DEFAULT '',          -- 客户端会话 ID(每个标签页一个,用于 s3 / r7 口径)
  pos      INTEGER DEFAULT -1        -- 卡片在应用栏里的位置下标(app_impression 用,-1 = 未知)
);

-- 访客反馈(应用栏「?」按钮 → 站长邮箱;入库兜底,发信失败也不丢)
CREATE TABLE IF NOT EXISTS feedback (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cid        TEXT DEFAULT '',        -- 访客匿名 ID
  message    TEXT NOT NULL,
  contact    TEXT DEFAULT '',        -- 选填联系方式(方便回复)
  path       TEXT DEFAULT '',        -- 反馈时所在页面
  ua         TEXT DEFAULT '',
  ip         TEXT DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_feedback_ts ON feedback(created_at);

-- 站长给访客起的别名/备注(仅 admin 可见;cid = 访客匿名 ID)
CREATE TABLE IF NOT EXISTS visitor_aliases (
  cid        TEXT PRIMARY KEY,      -- 访客匿名 ID(与 events.cid 一致)
  alias      TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_events_day_type ON events(day, type);
CREATE INDEX IF NOT EXISTS idx_events_cid ON events(cid);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);

CREATE TABLE IF NOT EXISTS chat_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT DEFAULT '',                  -- 一次对话(访客侧 UUID)
  cid         TEXT DEFAULT '',                  -- 访客匿名 ID(MOCK 时用 mock 身份)
  day         TEXT DEFAULT '',                  -- 北京时 YYYY-MM-DD(按日统计/限流)
  role        TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content     TEXT NOT NULL,
  provider    TEXT DEFAULT '',                  -- 实际使用的 provider id
  model       TEXT DEFAULT '',
  in_tokens   INTEGER DEFAULT 0,
  out_tokens  INTEGER DEFAULT 0,
  latency_ms  INTEGER DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_chat_logs_ts ON chat_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_chat_logs_session ON chat_logs(session_id);
CREATE INDEX IF NOT EXISTS idx_chat_logs_cid ON chat_logs(cid);

CREATE TABLE IF NOT EXISTS kb_docs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source      TEXT NOT NULL,                    -- 文件路径 / 来源名
  kind        TEXT NOT NULL DEFAULT 'knowledge' CHECK (kind IN ('persona','knowledge')),
  title       TEXT DEFAULT '',
  size        INTEGER DEFAULT 0,
  sha         TEXT DEFAULT '',                  -- 内容哈希(增量蒸馏判定依据)
  status      TEXT NOT NULL DEFAULT 'pending',  -- pending | processed | error
  error       TEXT DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kb_chunks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id      INTEGER NOT NULL,
  idx         INTEGER NOT NULL DEFAULT 0,        -- 块序号
  content     TEXT NOT NULL,
  vector      BLOB,                              -- 稠密向量(float32 LE,可为空=仅关键词)
  source      TEXT DEFAULT '',
  token_len   INTEGER DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_kb_chunks_doc ON kb_chunks(doc_id);

CREATE VIRTUAL TABLE IF NOT EXISTS kb_chunks_fts USING fts5(content, source);
`

export interface CommentRow {
  id: number
  author: string
  author_link?: string
  body: string
  visibility: 'public' | 'private'
  parent_id?: number | null
  is_admin?: number
  ip?: string
  /** 访客匿名 ID:仅站长接口返回(前端其他场景不下发) */
  author_cid?: string
  /** 是否为当前访客本人所发(用于显示"删除"按钮) */
  mine?: boolean
  created_at: string
}

/** 已归档(被删除)的留言:admin 或访客删除后进入归档 */
export interface ArchivedCommentRow {
  id: number
  author: string
  author_link?: string
  body: string
  visibility: 'public' | 'private'
  parent_id?: number | null
  is_admin?: number
  ip?: string
  author_cid?: string
  created_at: string
  /** 归档时间 */
  archived_at: string
  /** 谁删除的:admin(站长)/ visitor(访客) */
  archived_by: 'admin' | 'visitor'
  /** 删除动作发起者的匿名 ID(访客删除时;站长删除留空) */
  archived_by_cid?: string
}

export interface PagedArchived {
  rows: ArchivedCommentRow[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

/** 按"顶层留言 + 其整棵回复子树"分页的结果 */
export interface PagedComments {
  /** 当前页的顶层留言及其全部回复 */
  rows: CommentRow[]
  /** 顶层留言总数(用于页码) */
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface UsageRow {
  id?: number
  ts: string
  model: string
  inputTokens: number
  outputTokens: number
  cacheHitTokens: number
  source?: string
  /** 以下为平台聚合数据(真实用量)可选字段 */
  apiKey?: string
  /** OpenCode:service account 名(可当 key 维度筛选) */
  serviceAccount?: string
  requests?: number
  cost?: number
  /** 音频类请求时长(秒);仅 AI 网关音频请求有值 */
  audioSeconds?: number
}

/** AI 网关用量行(按 北京日 × 北京时 × 应用 × 密钥池 × 模型 聚合) */
export interface AiUsageRow {
  day: string
  hour: number
  appId: string
  providerId: string
  model: string
  requests: number
  inputTokens: number
  outputTokens: number
  cacheHitTokens: number
  /** 音频类请求时长(秒);文本请求恒为 0 */
  audioSeconds: number
}

export type Visibility = 'public' | 'private'

/** 埋点事件类型(leave = 离开页面;section_view = 区块浏览,均携带 dwell 秒数;contact_click = 联系方式点击;vlog_play = 点进抖音播放器;app_click = 应用栏里未绑定其它事件的应用被点击;app_impression = 应用卡片曝光,dwell=3 表示曝光后 3s 仍可见) */
export type EventType =
  | 'visit'
  | 'project_click'
  | 'resume_download'
  | 'leave'
  | 'section_view'
  | 'contact_click'
  | 'vlog_play'
  | 'app_click'
  | 'app_impression'

/** 联系方式点击的目标(email | wechat | phone | github | guestbook) */
export type ContactTarget = 'email' | 'wechat' | 'phone' | 'github' | 'guestbook'

export interface NewEventInput {
  type: EventType
  target?: string
  cid?: string
  ua?: string
  /** 落地来源(referrer) */
  referrer?: string
  /** 前台停留秒数(leave = 整页,section_view = 该区块可见时长) */
  dwell?: number
  /** 客户端会话 ID(app_impression 必带;其他事件也带,便于按会话算 r7) */
  session?: string
  /** 卡片位置下标(app_impression 用;-1/缺省 = 未知) */
  pos?: number
}

/**
 * 应用卡片漏斗(最近 N 天,按 target=应用 id 聚合)。
 * 口径见 `docs/RESEARCH-douyin-app-platform-2026-11-11.md` 与 docs/STATS.md。
 */
export interface AppFunnelRow {
  target: string
  /** 曝光条数(app_impression 且 dwell=0) */
  impressions: number
  /** 曝光 3 秒后仍可见的条数(dwell≥3) */
  s3: number
  /** 点击条数(app_click + 命中 bind 的合并事件) */
  clicks: number
  /** clicks / impressions,无曝光记 0 */
  ctr: number
  /** s3 / impressions */
  s3Rate: number
  /** 7 天内又点过的人 / 点过的人 */
  r7: number
}

/** 单个访客在窗口内点开过的应用(用于「上次 N 天前」与探索位) */
export interface ViewerAppRow {
  target: string
  opens: number
  /** 北京日 YYYY-MM-DD */
  lastDay: string
}

export interface DayPoint {

  day: string
  pv: number
  uv: number
}

/** 单个访客的最近一条操作记录(时间与目标;区块浏览 target 形如 `/#usage`) */
export interface VisitorEvent {
  /** 北京时间 MM-DD HH:mm:ss */
  ts: string
  type: EventType
  target: string
  /** 停留秒数(仅 leave 事件) */
  dwell?: number
}

/** 站长给访客起的别名/备注(仅站长接口可见;alias 为空表示未备注) */
export interface VisitorAlias {
  /** 访客匿名 ID */
  cid: string
  /** 站长备注的别名(≤ 40 字;清空即删除备注) */
  alias: string
  updated_at: string
}

/** 单个访客的访问详情(仅站长接口/页面使用) */
export interface VisitorDetail {
  cid: string
  /** 站长给该访客起的别名(未备注则空;仅 admin 可见) */
  alias: string
  /** 曾在留言中留下的昵称(未留过则空) */
  nickname: string
  /** 北京时间 MM-DD HH:mm */
  lastSeen: string
  /** 北京时间 MM-DD HH:mm */
  firstSeen: string
  /** 是否回头客(访问 > 1 次) */
  returning: boolean
  /** 设备描述,如 "Windows · Chrome · 桌面" */
  device: string
  /** 会话数(相邻事件间隔 > 30 分钟切一次) */
  sessions: number
  /** 平均会话时长(秒) */
  avgSessionSec: number
  /** 落地来源(首个非空 referrer,空表示直接打开) */
  referrer: string
  visits: number
  resumeDownloads: number
  commentCount: number
  /** 各项目点击次数(projectId → count) */
  projectClicks: Record<string, number>
  /** 最近若干条操作 */
  recent: VisitorEvent[]
}

/** 首页统计数据(聚合,不含 cid/ip 等明细) */
export interface StatsResult {
  visits: {
    /** 总访问量 */
    pv: number
    /** 总独立访客(cid 去重) */
    uv: number
    today: { pv: number; uv: number }
    /** 近 N 分钟活跃独立访客(在线估算) */
    online: number
    /** 近 30 天趋势 */
    days: DayPoint[]
  }
  comments: {
    total: number
    today: number
    publicCount: number
    privateCount: number
    authors: number
  }
  events: {
    projectClicks: number
    resumeDownloads: number
    /** 各项目点击次数(projectId → count) */
    clicksByTarget: Record<string, number>
    /** 联系方式点击总次数 */
    contactClicks: number
    /** 各联系方式点击次数(email/wechat/phone/github/guestbook → count) */
    contactsByTarget: Record<string, number>
    /** 视频「点进播放器」总次数(每访客每天每集只计 1 次) */
    vlogPlays: number
    /** 各视频被点开播放的次数(videoId → count) */
    playsByVid: Record<string, number>
    /** 未绑定其它事件的应用被点击的总次数 */
    appClicks: number
    /** 各应用被点击次数(appId → count;仅未绑定其它事件的应用) */
    appClicksByTarget: Record<string, number>
  }
  /** 访客访问详情(按最近活跃,仅站长接口) */
  visitors: VisitorDetail[]
}

/**
 * admin 可增删/排序的项目(整表覆盖模式,存 meta 键 `projects_config`)。
 * 存 DB 时按数组顺序即展示顺序;`deleted=true` 表示已移入垃圾箱(首页不显示)。
 * 含 deleted 字段是为了支持「软删除 + 可恢复/彻底删除」。
 */
/** 一条问答记录(访客问 / 机器人答) */
export interface ChatLogRow {
  id: number
  session_id: string
  cid: string
  role: 'user' | 'assistant'
  content: string
  provider: string
  model: string
  in_tokens: number
  out_tokens: number
  latency_ms: number
  created_at: string
}

export interface NewChatLogInput {
  session_id?: string
  cid?: string
  role: 'user' | 'assistant'
  content: string
  provider?: string
  model?: string
  in_tokens?: number
  out_tokens?: number
  latency_ms?: number
}

export interface ChatDayCount {
  day: string
  count: number
}

/**
 * 一次对话(按 `session_id` 归并)的摘要。
 *
 * 为什么要有这一层:admin 的对话日志原先直接把消息流当列表渲染,一问一答被拆成
 * 两张卡片、不同访客的对话交错混排,标题写着「最近会话」给的却是「最近消息」。
 * 归并成会话后才谈得上「一次对话讲了什么」。
 */
export interface ChatSessionRow {
  /** 会话键 = `session_id`;历史空值行会并成同一组(见 chat.ts 的说明) */
  session_id: string
  /** 访客匿名 ID(MOCK 时是 mock 身份);展示时优先用 visitor_aliases 的备注 */
  cid: string
  /** 会话首条消息的北京日 */
  day: string
  started_at: string
  last_at: string
  /** 提问轮数(role='user' 的条数) */
  turns: number
  /** 消息总条数(叫 msg_count 而不是 messages,是为了让 `messages` 留给消息数组本身) */
  msg_count: number
  in_tokens: number
  out_tokens: number
  latency_ms: number
  /** 去重后的模型列表(逗号分隔;历史行可能为空) */
  models: string
  /** 首问摘要,列表里一眼看出这次聊了什么 */
  first_question: string
}

export interface ChatSessionPage {
  sessions: ChatSessionRow[]
  /** 命中筛选的会话总数(不受 limit/offset 影响,用于「已显示 x / y」) */
  total: number
}

/** 知识库文档(一份源文件的元信息 + 分类 + 处理状态) */
export interface KbDocRow {
  id: number
  source: string
  /** 蒸馏自动分类:a=人格素材(personal 口吻),b=事实知识(可检索) */
  kind: 'persona' | 'knowledge'
  title: string
  size: number
  sha: string
  status: 'pending' | 'processed' | 'error'
  error: string
  created_at: string
  updated_at: string
}

/** 知识块(从文档切出的一段文本 + 可选稠密向量) */
export interface KbChunkRow {
  id: number
  doc_id: number
  idx: number
  content: string
  vector: Uint8Array | null
  source: string
  token_len: number
}

export interface StoredProject {
  id: string
  name: string
  desc: string
  tech: string[]
  status: 'online' | 'demo' | 'building' | 'archived'
  /** 分类:personal=个人新项目(含本站),work=历史工作成果 */
  kind?: 'personal' | 'work'
  period?: string
  demoUrl?: string
  repoUrl?: string
  highlights?: { label: string; value: string }[]
  featured?: boolean
  /** true=在垃圾箱(首页不显示);缺省/false=正常 */
  deleted?: boolean
}

/** 抖音短视频(以抖音数字视频ID为唯一键,可选标题;无需下载,iframe 嵌入播放) */
export interface StoredVlogVideo {
  /** 抖音数字视频ID(来自 PC 端 douyin.com/video/<id>) */
  vid: string
  /** 可选标题;留空则前端显示「第 N 集」 */
  title?: string
  /** 画面方向:缺省=按视频宽高自动判断(宽>高为横屏) */
  orientation?: 'portrait' | 'landscape'
  /** 视频原始宽(官方接口返回,用于自动判断方向;无需手填) */
  w?: number
  /** 视频原始高 */
  h?: number
  /**
   * 横屏封面图站内路径(形如 `/vlog/<vid>.jpg`)。
   * 缺省时前端按 vid 推导 `/vlog/<vid>.jpg`,所以**不需要写库**也能生效
   * (线上库与本地库是两份,写在这里不会自动同步到线上)。
   * 仅当封面存放在别处时需要显式指定。
   */
  cover?: string
  /**
   * 封面来源:
   * - `user`:站长自己提供的封面(优先,`--force` 不会覆盖)
   * - `douyin`:抓抖音兜底(= 视频第 0 帧,只是至少不变形)
   * 缺省视为 `douyin`。
   */
  coverSrc?: 'douyin' | 'user'
  /** 封面文件最后写入时间(ISO);`--adopt` 靠它区分「脚本抓的兜底图」与「你后来替换的图」 */
  coverAt?: string
}

/** 一个旅行系列(如「东北大环线」),内含按顺序播放的短视频 */
export interface StoredVlogSeries {
  id: string
  name: string
  videos: StoredVlogVideo[]
  /** true=在垃圾箱(首页不显示);缺省/false=正常 */
  deleted?: boolean
}

/** 展示用系列(去掉 deleted) */
export type VlogSeries = Omit<StoredVlogSeries, 'deleted'>
/** 展示用视频 */
export type VlogVideo = StoredVlogVideo

/** 首页首次播放的随机起点(服务端按每次请求随机,SSR/hydration 一致) */
export interface VlogStart {
  series: number
  video: number
}

/**
 * 打开方式:
 *  - `newtab`(缺省):外链 / 站内静态文件开新标签页;站内路由仍走站内跳转
 *  - `self`:当前页打开
 *  - `panel`:站内**页内浮层**(iframe 悬浮窗),不离开站点 —— 适合自己的 web 应用
 * 未知值一律按 newtab 处理。
 */
export type AppOpenIn = 'newtab' | 'self' | 'panel'

/** 右侧应用栏条目(admin 配置;整表覆盖,存 meta 键 apps_config) */
export interface StoredApp {
  id: string
  /** 名称:hover 提示 + 无图标时的兜底首字 */
  name: string
  /** 目标地址;落库前已 `normalizeUrl`(裸域名补 https://,站内路径原样) */
  url: string
  /**
   * 图标站内路径 `/apps/<id>.<ext>`(由 /admin 面板上传,落 docker/site-content/apps/)。
   * 缺省时前端回退到 `name` 首字,所以**不需要写库**也能显示。
   */
  icon?: string
  /** 打开方式:缺省 = newtab(留空/非法值一律按 newtab 处理) */
  openIn?: AppOpenIn
  /** 可选分组名:相邻同名之间自动插一条分隔线(纯展示,不影响行为) */
  group?: string
  /**
   * 点击埋点绑定(纯统计用,不影响打开行为)。取值:
   *  - 空 → 记 `app_click`(target = 本应用 id),即「单独的应用点击」
   *  - `github` / `wechat` / `email` / `phone` / `guestbook` → 记 `contact_click`(与页面上对应按钮合并计数)
   *  - `resume` → 记 `resume_download`(与简历下载按钮合并)
   *  - 其它(项目 id,如 `proj-8f58rlh81`)→ 记 `project_click`(与项目卡「试用/repo」合并)
   */
  bind?: string
  /** 卡片一句话卖点(≤14 字,动词开头;如「30 秒测出你的 MBTI」) */
  tagline?: string
  /**
   * 首屏截图/动图站内路径(`/apps/hooks/<id>.<ext>`),用于应用卡片的「前 3 秒」。
   * 与 icon 同样只接受本站固定形态,避免任意 URL 注入。
   */
  hook?: string
  /** 卡片标签(1–3 个,如「情绪」「1 分钟」「免登录」) */
  tags?: string[]
  /** 卡片主按钮文案(如「开始」「测一测」) */
  action?: string
  /** true=在垃圾箱(前端不显示);缺省/false=正常 */
  deleted?: boolean
}

/** 展示用应用条目(去掉 deleted) */
export type AppItem = Omit<StoredApp, 'deleted'>

/** 访客反馈行(status: pending 入库=发信未定;sent=已发 mail;failed=发信失败、留库兜底) */
export interface FeedbackRow {
  id: number
  cid: string
  message: string
  contact: string
  path: string
  ua: string
  ip: string
  status: 'pending' | 'sent' | 'failed'
  created_at: string
}

/** 全站子域访客(Caddy 日志聚合,自动收录日志中出现的新域名) */
export interface SiteHostVisitorStat {
  host: string
  /** 页面浏览(真实访客的 HTML 页面加载) */
  pv: number
  /** 独立访客(IP+UA 指纹,且加载过静态资源、无扫描探测) */
  uv: number
  /** 域名总请求(含 API/机器流量,仅作参考) */
  requests: number
  todayPv: number
  todayUv: number
  /** 访问 ≥2 天的独立访客数 */
  returningUv: number
  firstSeen: string
  lastSeen: string
}

export interface SiteHostVisitorDaily {
  day: string
  pv: number
  uv: number
}

export interface SiteHostVisitorRow {
  vid: string
  ip: string
  ua: string
  device: string
  pv: number
  days: number
  returning: boolean
  firstSeen: string
  lastSeen: string
  topPages: { path: string; pv: number }[]
}

export interface SiteHostVisitorsDetail {
  host: string
  pv: number
  uv: number
  requests: number
  daily: SiteHostVisitorDaily[]
  visitors: SiteHostVisitorRow[]
  total: number
}

export interface SiteVisitorsOverview {
  ok: boolean
  /** 历史覆盖区间(北京时间 MM-DD HH:mm);空 = 还没有数据 */
  range: { firstSeen: string; lastSeen: string } | null
  /** 采集器最近一次运行时间(MM-DD HH:mm) */
  updatedAt: string
  hosts: SiteHostVisitorStat[]
}
