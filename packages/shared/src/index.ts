// 主题 / 布局元数据
export {
  THEMES,
  THEME_IDS,
  DEFAULT_THEME,
  DEFAULT_APPEARANCE,
  APPEARANCE_META_KEY,
  THEME_STORAGE_KEY,
  themeInitScript,
  isValidTheme,
  getTheme,
  LAYOUTS,
  LAYOUT_IDS,
  DEFAULT_LAYOUT,
  LAYOUT_STORAGE_KEY,
  isValidLayout,
} from './theme.js'
export type { Theme, Texture, Mode, Layout, LayoutId, AppearanceConfig } from './theme.js'

// 功能特性 id(单环境,全部放行)
export { FEATURE_IDS } from './features.js'
export type { FeatureId } from './features.js'

// 内容资料
export {
  PROFILE,
  LINKS,
  TECH,
  TIMELINE,
  PROJECTS,
  NAV,
  NAV_INIT_SCRIPT,
  SECTION_LABELS,
  SITE_META,
  CONTACTS,
  normalizeUrl,
  isExternalUrl,
} from './content.js'
export type {
  LinkItem,
  TechItem,
  TimelineEntry,
  Project,
  Profile,
  SiteMeta,
  Contacts,
} from './content.js'

// 站点内容 DB 覆盖(meta.site_content):叠加在 content.json 之上
export { mergeSiteContent } from './site-content-merge.js'
export type { SiteContentOverride, SectionHeader, SiteSections } from './site-content-merge.js'

// 项目数据(整表覆盖:admin 可增删/排序/软删,存 meta 键 projects_config)
export type { StoredProject } from './schema.js'

// 抖音短视频数据(整表覆盖:admin 可增删/排序/软删,存 meta 键 vlog_config)
export type { StoredVlogSeries, StoredVlogVideo, VlogSeries, VlogVideo, VlogStart } from './schema.js'

// 右侧应用栏数据(整表覆盖:admin 可增删/排序/软删,存 meta 键 apps_config)
export type { StoredApp, AppItem, AppOpenIn } from './schema.js'

// 计价与统计
export {
  PRICING,
  priceOf,
  estimateCost,
  costOfRows,
  tokensOf,
  roundCny,
} from './pricing.js'
export type { ModelPrice, UsageRow as PricingUsageRow, CostParts } from './pricing.js'

// mock 数据(仅供 demo)
export { genMockUsage, dailyAggregate, modelAggregate } from './mock.js'

// 数据库 schema
export { SCHEMA_SQL } from './schema.js'
export type { CommentRow, PagedComments, UsageRow, AiUsageRow, Visibility, EventType, NewEventInput, DayPoint, StatsResult, VisitorDetail, VisitorEvent, SiteHostVisitorStat, SiteHostVisitorDaily, SiteHostVisitorRow, SiteHostVisitorsDetail, SiteVisitorsOverview } from './schema.js'

// 格式化
export { fmtInt, fmtCompact, fmtCny, fmtUsd, fmtDate, fmtDateTime } from './format.js'

// 时间助手(UTC / 北京时间)
export { nowIso, bjDay, bjTime, bjTimeSec, tsMs } from './time.js'

// 用量区块筛选存档(客户端/服务端共用)
export { USAGE_SEL_COOKIE, DEFAULT_SEL, defaultRangeSel, parseUsageSel, encodeUsageSel, writeUsageSelCookie, DATA_SOURCES, RANGES } from './usage-sel.js'
export type { UsageSel, RangeSel, Range as UsageRange, DataSource, DataSource as UsageSource, SourceAvailability } from './usage-sel.js'

// OpenCode Go 订阅价目(费用折算)
export { GO_MODELS, goPriceOf, estimateGoCost, isGoModelKnown, expiredPromos } from './go-pricing.js'
export type { GoModel, GoPrice } from './go-pricing.js'

// AI 网关配置体检(隐形模型 / 孤儿绑定;面板与服务端共用)
export { auditGatewayConfig, modelOptions, isModelInList } from './ai-gateway-audit.js'
export type { GatewayAuditIssue, AuditIssueKind, AuditAppLike, AuditProviderLike } from './ai-gateway-audit.js'

// OpenCode Go 订阅配额合并(本月已满的 workspace 不参与 5h/本周/本月)
export { mergeGoQuota, GO_MONTHLY_CAP_PCT } from './go-quota.js'
export type { GoQuota, GoQuotaWindow } from './go-quota.js'

// CSV 解析(通用)
export { parseCsv, num } from './csv.js'

// DeepSeek 平台导出 amount-*.csv 解析(按表头名,兼容平台改版)
export { parseAmountCsv, MAX_AMOUNT_ROWS } from './deepseek-csv.js'
export type { DeepseekAmountCsv } from './deepseek-csv.js'