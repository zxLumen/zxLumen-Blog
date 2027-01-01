#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 Caddy 访问日志聚合成「按域名的访客统计」SQLite,供主站 admin 读取。

- 数据源:Caddy access log(所有站点共用一个文件,含已滚动的 *.log.gz)。
- 域名无需配置:日志里出现的 host 自动入库 → 新增子域/新域名自动出现。
- 访客口径:GET + 2xx/304 + 响应 Content-Type 为 HTML 的「页面浏览」;
  排除机器/爬虫 UA、健康检查、444 拦截。身份 = sha1(ip|ua) 前 16 位。
- 增量:滚动 gz 只处理一次;正在写的 access*.log 记录字节 offset,下次只读新增部分。
  滚动时旧 live 的 offset 用于跳过新 gz 开头已处理过的部分,避免重复计数。

用法:
  python3 collect-site-visitors.py                 # 增量(生产 cron 每 5 分钟)
  python3 collect-site-visitors.py --rebuild       # 清空重算全部历史
  python3 collect-site-visitors.py --logs DIR --db PATH
"""
import argparse
import datetime
import gzip
import hashlib
import json
import os
import re
import sqlite3
import sys
import time

DEFAULT_LOGS = os.environ.get('CADDY_DATA_DIR', '/var/lib/docker/volumes/docker_caddy-data/_data')
DEFAULT_DB = os.environ.get(
    'SITE_VISITORS_DB',
    '/var/lib/docker/volumes/docker_zx-data/_data/site_visitors.db',
)
APP_UID = int(os.environ.get('ZX_APP_UID', '10001'))
APP_GID = int(os.environ.get('ZX_APP_GID', '10001'))
BATCH_LINES = 20000

BOT_RE = re.compile(
    r'bot|crawl|spider|slurp|bingpreview|embedly|quora|pinterest|headless|'
    r'python-requests|python-urllib|curl|wget|go-http-client|axios|node-fetch|'
    r'okhttp|scrapy|httpclient|libwww|postman|insomnia|facebookexternalhit|'
    r'synthetic-monitoring|uptime|monitor|healthcheck|zabbix|nagios|prometheus|'
    r'zx-online-smoke|bissa|nemesiis|fingerprint',
    re.I,
)
# 明显扫描/敏感文件探测路径:命中即把该访客标成扫描器(不计入访客统计)
SCAN_PATH_RE = re.compile(
    r'/\.'
    r'|wp-|phpmyadmin|admin\.php|\.php(?:$|\?)'
    r'|/(?:actuator|server-status|phpinfo|info\.php|telescope|_profiler|elmah\.axd'
    r'|credentials?|secrets?|backup|dump|docker-compose|composer\.json'
    r'|package(?:-lock)?\.json|Jenkinsfile)'
    r'|\.(?:env|git|aws|sql|bak|old|zip|rar|7z|tar|gz|pem|key|swp|orig|save)$',
    re.I,
)
# 浏览器加载的静态资源:一个真实访客至少会加载一次(用于排除不加载资源的扫描器)
ASSET_RE = re.compile(
    r'/_next/|/assets/|/_assets/|/static/'
    r'|\.(?:js|mjs|css|woff2?|ttf|png|jpe?g|webp|gif|svg|ico)(?:\?|$)',
    re.I,
)
MACHINE_PATHS = ('/api/health', '/healthz')
IP_HOST_RE = re.compile(r'^\d{1,3}(?:\.\d{1,3}){3}$')
GZ_NAME_RE = re.compile(r'(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})')


def day_bj(ts: float) -> str:
    return datetime.datetime.fromtimestamp(ts + 8 * 3600, datetime.timezone.utc).strftime('%Y-%m-%d')


def parse_device(ua: str) -> str:
    typ = '桌面'
    if re.search(r'iPad|Tablet', ua, re.I):
        typ = '平板'
    elif re.search(r'Mobi|iPhone|Android', ua, re.I):
        typ = '手机'
    osn = '其他系统'
    if re.search(r'Windows', ua, re.I):
        osn = 'Windows'
    elif re.search(r'Mac OS|Macintosh', ua, re.I):
        osn = 'macOS'
    elif re.search(r'iPhone|iPad|iPod', ua, re.I):
        osn = 'iOS'
    elif re.search(r'Android', ua, re.I):
        osn = 'Android'
    elif re.search(r'Linux', ua, re.I):
        osn = 'Linux'
    br = '其他浏览器'
    if re.search(r'Edg/', ua):
        br = 'Edge'
    elif re.search(r'OPR/|Opera', ua, re.I):
        br = 'Opera'
    elif re.search(r'Chrome/', ua):
        br = 'Chrome'
    elif re.search(r'Firefox/', ua):
        br = 'Firefox'
    elif re.search(r'Safari/', ua):
        br = 'Safari'
    return f'{osn} · {br} · {typ}'


def is_machine(uri: str, ua: str) -> bool:
    if '/api/collector/' in uri or '/monitoring' in uri:
        return True
    if uri.split('?', 1)[0] in MACHINE_PATHS:
        return True
    if 'synthetic-monitoring' in (ua or '').lower():
        return True
    return False


def header_first(headers: dict, name: str):
    low = name.lower()
    if not isinstance(headers, dict):
        return ''
    for k, v in headers.items():
        if str(k).lower() == low:
            if isinstance(v, list):
                return str(v[0]) if v else ''
            return str(v)
    return ''


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS files(
  name TEXT PRIMARY KEY,
  inode INTEGER,
  offset INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS hosts(
  host TEXT PRIMARY KEY,
  requests INTEGER NOT NULL DEFAULT 0,
  pv INTEGER NOT NULL DEFAULT 0,
  first_ts INTEGER NOT NULL DEFAULT 0,
  last_ts INTEGER NOT NULL DEFAULT 0,
  last_req_ts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS visitors(
  host TEXT NOT NULL,
  vid TEXT NOT NULL,
  ip TEXT NOT NULL,
  ua TEXT NOT NULL,
  device TEXT NOT NULL,
  pv INTEGER NOT NULL DEFAULT 0,
  asset_reqs INTEGER NOT NULL DEFAULT 0,
  scan_reqs INTEGER NOT NULL DEFAULT 0,
  first_ts INTEGER NOT NULL,
  last_ts INTEGER NOT NULL,
  PRIMARY KEY(host, vid)
);
CREATE INDEX IF NOT EXISTS idx_visitors_host_last ON visitors(host, last_ts DESC);
CREATE TABLE IF NOT EXISTS visitor_days(
  host TEXT NOT NULL,
  vid TEXT NOT NULL,
  day TEXT NOT NULL,
  pv INTEGER NOT NULL,
  PRIMARY KEY(host, vid, day)
);
CREATE INDEX IF NOT EXISTS idx_vdays_host_day ON visitor_days(host, day);
CREATE TABLE IF NOT EXISTS visitor_pages(
  host TEXT NOT NULL,
  vid TEXT NOT NULL,
  path TEXT NOT NULL,
  pv INTEGER NOT NULL,
  PRIMARY KEY(host, vid, path)
);
"""


def open_db(path: str) -> sqlite3.Connection:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    db = sqlite3.connect(path, timeout=30)
    db.execute('PRAGMA journal_mode=DELETE')
    db.execute('PRAGMA synchronous=NORMAL')
    db.execute('PRAGMA busy_timeout=30000')
    db.executescript(SCHEMA_SQL)
    return db


class Aggregator:
    def __init__(self, db: sqlite3.Connection):
        self.db = db
        self.n = 0
        self.lines = 0
        self.pageviews = 0
        self.requests = 0
        self.hosts = {}
        self.visitors = {}
        self.vdays = {}
        self.vpages = {}

    def flush(self):
        if self.n == 0:
            return
        with self.db:
            self.db.executemany(
                """INSERT INTO hosts(host,requests,pv,first_ts,last_ts,last_req_ts)
                   VALUES(?,?,?,?,?,?)
                   ON CONFLICT(host) DO UPDATE SET
                     requests = requests + excluded.requests,
                     pv = pv + excluded.pv,
                     first_ts = CASE WHEN hosts.first_ts = 0 THEN excluded.first_ts
                                     ELSE MIN(hosts.first_ts, excluded.first_ts) END,
                     last_ts = MAX(hosts.last_ts, excluded.last_ts),
                     last_req_ts = MAX(hosts.last_req_ts, excluded.last_req_ts)""",
                self.hosts.values(),
            )
            self.db.executemany(
                """INSERT INTO visitors(host,vid,ip,ua,device,pv,asset_reqs,scan_reqs,first_ts,last_ts)
                   VALUES(?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(host, vid) DO UPDATE SET
                     pv = visitors.pv + excluded.pv,
                     asset_reqs = visitors.asset_reqs + excluded.asset_reqs,
                     scan_reqs = visitors.scan_reqs + excluded.scan_reqs,
                     first_ts = MIN(visitors.first_ts, excluded.first_ts),
                     last_ts = MAX(visitors.last_ts, excluded.last_ts),
                     ip = excluded.ip, ua = excluded.ua, device = excluded.device""",
                self.visitors.values(),
            )
            self.db.executemany(
                """INSERT INTO visitor_days(host,vid,day,pv) VALUES(?,?,?,?)
                   ON CONFLICT(host, vid, day) DO UPDATE SET pv = visitor_days.pv + excluded.pv""",
                ((h, v, d, n) for (h, v, d), n in self.vdays.items()),
            )
            self.db.executemany(
                """INSERT INTO visitor_pages(host,vid,path,pv) VALUES(?,?,?,?)
                   ON CONFLICT(host, vid, path) DO UPDATE SET pv = visitor_pages.pv + excluded.pv""",
                ((h, v, p, n) for (h, v, p), n in self.vpages.items()),
            )
        self.hosts.clear()
        self.visitors.clear()
        self.vdays.clear()
        self.vpages.clear()
        self.n = 0

    def add_line(self, raw: bytes):
        self.lines += 1
        self.n += 1
        try:
            self._add_line(raw)
        finally:
            if self.n >= BATCH_LINES:
                self.flush()

    def _add_line(self, raw: bytes):
        i = raw.find(b'{')
        if i < 0:
            return
        try:
            d = json.loads(raw[i:])
        except Exception:
            return
        req = d.get('request') or {}
        host = str(req.get('host') or '').split(':')[0].strip().lower()
        if not host or ' ' in host or IP_HOST_RE.match(host):
            return
        ts = float(d.get('ts') or 0)
        if ts <= 0:
            return
        ts_int = int(ts)
        self.requests += 1
        h = self.hosts.get(host)
        if h is None:
            h = [host, 0, 0, 0, 0, 0]  # host, requests, pv, first_ts, last_ts, last_req_ts
            self.hosts[host] = h
        h[1] += 1
        if h[3] == 0 or ts_int < h[3]:
            h[3] = ts_int
        if ts_int > h[5]:
            h[5] = ts_int

        status = int(d.get('status') or 0)
        uri = str(req.get('uri') or '')
        method = str(req.get('method') or '').upper()
        path = uri.split('?', 1)[0][:300] or '/'
        headers = req.get('headers') or {}
        ua = header_first(headers, 'user-agent')[:300]
        if not ua or BOT_RE.search(ua) or is_machine(uri, ua):
            return
        ip = str(req.get('client_ip') or req.get('remote_ip') or '')[:64]
        vid = hashlib.sha1((ip + '|' + ua).encode('utf-8')).hexdigest()[:16]

        def vis():
            v = self.visitors.get((host, vid))
            if v is None:
                v = [host, vid, ip, ua, parse_device(ua), 0, 0, 0, ts_int, ts_int]
                self.visitors[(host, vid)] = v
            return v

        # 444 拦截 / 敏感路径探测:标记扫描器,不进入访客明细
        if status == 444 or SCAN_PATH_RE.search(path):
            v = vis()
            v[7] += 1
            return
        if status == 0:
            return
        # 静态资源请求:只用于判定「真实浏览器」,不算页面浏览
        if ASSET_RE.search(path) and status in (200, 204, 206, 304):
            v = vis()
            v[6] += 1
            return
        if method != 'GET' or status not in (200, 304):
            return
        ext = path.rsplit('/', 1)[-1]
        if '.' in ext:
            return
        resp_headers = d.get('resp_headers') or {}
        ct = header_first(resp_headers, 'content-type').lower()
        is_html = 'text/html' in ct or 'application/xhtml' in ct
        if not is_html and status == 304 and not ct:
            is_html = not path.startswith(('/api', '/_next', '/_assets', '/assets', '/icons'))
        if not is_html:
            return

        day = day_bj(ts)
        self.pageviews += 1
        h[2] += 1
        if ts_int > h[4]:
            h[4] = ts_int
        v = vis()
        v[5] += 1
        if ts_int < v[8]:
            v[8] = ts_int
        if ts_int > v[9]:
            v[9] = ts_int
        k = (host, vid, day)
        self.vdays[k] = self.vdays.get(k, 0) + 1
        pk = (host, vid, path)
        self.vpages[pk] = self.vpages.get(pk, 0) + 1


def get_state(db, name):
    return db.execute('SELECT inode, offset, done FROM files WHERE name=?', (name,)).fetchone()


def set_state(db, name, inode, offset, done):
    with db:
        db.execute(
            """INSERT INTO files(name,inode,offset,done,updated_at) VALUES(?,?,?,?,?)
               ON CONFLICT(name) DO UPDATE SET inode=excluded.inode, offset=excluded.offset,
                 done=excluded.done, updated_at=excluded.updated_at""",
            (name, inode, offset, done, int(time.time())),
        )


def get_meta(db, k, default=''):
    r = db.execute('SELECT v FROM meta WHERE k=?', (k,)).fetchone()
    return r[0] if r else default


def set_meta(db, k, v):
    with db:
        db.execute('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', (k, str(v)))


def parse_gz_name(name: str):
    m = GZ_NAME_RE.search(name)
    return m.group(1) if m else name


def process_gz(agg: Aggregator, path: str, skip: int) -> int:
    size = 0
    with gzip.open(path, 'rb') as f:
        if skip > 0:
            remain = skip
            while remain > 0:
                chunk = f.read(min(remain, 1024 * 1024))
                if not chunk:
                    break
                remain -= len(chunk)
                size += len(chunk)
        for line in f:
            size += len(line)
            agg.add_line(line)
    return size


def run(args):
    if args.rebuild and os.path.exists(args.db):
        for suffix in ('', '-wal', '-shm', '-journal'):
            try:
                os.remove(args.db + suffix)
            except FileNotFoundError:
                pass
    db = open_db(args.db)
    agg = Aggregator(db)
    started = time.time()

    names = os.listdir(args.logs)
    gz_names = sorted(
        (n for n in names if n.startswith('access') and n.endswith('.log.gz')),
        key=parse_gz_name,
    )
    live_names = sorted(n for n in names if n.startswith('access') and n.endswith('.log'))

    # 0) 先检查 live 文件是否刚被滚动(在 gz 处理前确定 pending_skip)
    pending_skip = int(get_meta(db, 'pending_skip', '0') or 0)
    live_plan = {}
    for name in live_names:
        path = os.path.join(args.logs, name)
        try:
            st = os.stat(path)
        except OSError:
            continue
        row = get_state(db, name)
        offset = 0
        if row is not None:
            old_inode, old_offset, _done = row
            if old_inode == st.st_ino and st.st_size >= old_offset:
                offset = old_offset
            else:
                if old_offset > 0 and name == 'access-main.log':
                    pending_skip = old_offset
                offset = 0
        live_plan[name] = (st.st_ino, offset)

    # 1) 滚动归档(oldest → newest),每个文件只处理一次
    unseen_gz = [n for n in gz_names if not (get_state(db, n) and get_state(db, n)[2] == 1)]
    files_gz = 0
    for name in unseen_gz:
        path = os.path.join(args.logs, name)
        skip = pending_skip if pending_skip > 0 else 0
        try:
            size = process_gz(agg, path, skip)
            agg.flush()
            set_state(db, name, os.stat(path).st_ino, size, 1)
            if pending_skip > 0:
                pending_skip = 0
                set_meta(db, 'pending_skip', 0)
            files_gz += 1
        except Exception as e:
            print(f'[collect-site-visitors] gz failed {name}: {e}', file=sys.stderr)
    if pending_skip != int(get_meta(db, 'pending_skip', '0') or 0):
        set_meta(db, 'pending_skip', pending_skip)

    # 2) 正在写的 access*.log:按字节 offset 增量读
    lines_before_live = agg.lines
    for name in live_names:
        if name not in live_plan:
            continue
        inode, offset = live_plan[name]
        path = os.path.join(args.logs, name)
        try:
            with open(path, 'rb') as f:
                f.seek(offset)
                data = f.read()
        except OSError as e:
            print(f'[collect-site-visitors] read failed {name}: {e}', file=sys.stderr)
            continue
        nl = data.rfind(b'\n')
        if nl < 0:
            set_state(db, name, inode, offset, 0)
            continue
        complete = data[: nl + 1]
        for line in complete.splitlines():
            agg.add_line(line)
        agg.flush()
        set_state(db, name, inode, offset + nl + 1, 0)

    agg.flush()
    live_lines = agg.lines - lines_before_live
    set_meta(db, 'last_run', int(time.time()))

    # 3) 权限:让 appuser(10001) 可读
    for suffix in ('', '-wal', '-shm', '-journal'):
        p = args.db + suffix
        if os.path.exists(p):
            try:
                os.chmod(p, 0o644)
                if os.geteuid() == 0:
                    os.chown(p, APP_UID, APP_GID)
            except OSError:
                pass

    n_hosts = db.execute('SELECT COUNT(*) FROM hosts').fetchone()[0]
    n_visitors = db.execute('SELECT COUNT(*) FROM visitors').fetchone()[0]
    n_pv = db.execute('SELECT COALESCE(SUM(pv),0) FROM hosts').fetchone()[0]
    db.close()
    print(
        f'[collect-site-visitors] ok gz={files_gz} live_lines={live_lines} '
        f'pageviews_batch={agg.pageviews} requests_batch={agg.requests} hosts={n_hosts} '
        f'visitors={n_visitors} total_pv={n_pv} elapsed={time.time() - started:.1f}s',
        flush=True,
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--logs', default=DEFAULT_LOGS)
    ap.add_argument('--db', default=DEFAULT_DB)
    ap.add_argument('--rebuild', action='store_true')
    args = ap.parse_args()
    run(args)


if __name__ == '__main__':
    main()
