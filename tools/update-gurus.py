"""
유명 포트폴리오 만들기  (실행: py tools/update-gurus.py  →  data/gurus/*.json)

"유명 포트폴리오" 탭(js/features/famous/)이 읽는 파일을 만들어요.
브라우저는 SEC를 직접 못 받아서(CORS 안 됨), GitHub Actions가 매주 이 스크립트를 돌려 파일로 만들어 둬요
(.github/workflows/update-gurus.yml). 내 PC에서 돌려도 같아요.

받는 곳
  - 미국 SEC 13F 공시 (분기 말 기준, 45일 안에 공시. 미국 상장 주식 롱 포지션만)
      data.sec.gov/submissions/CIK##########.json   → 가장 최근 13F-HR 두 개 (이번·지난 분기)
      www.sec.gov/Archives/edgar/data/<cik>/<번호>/   → 종목 표(informationTable XML)
    SEC는 요청에 연락처가 든 User-Agent를 달라고 해요. 환경 변수 SEC_UA로 넣어요
    (GitHub에서는 저장소 Secret SEC_UA. 공개 저장소에 이메일을 적지 않으려고요).
  - OpenFIGI (13F에는 티커가 없고 CUSIP만 있어서 티커로 바꿔요. 키 없이 분당 25번, 한 번에 10개)
      바꾼 결과는 data/gurus/cusip.json에 모아 두고 다시 묻지 않아요.
  - 국민연금 국내주식: 공공데이터포털 "국민연금공단_국내주식 투자정보"(연말 기준, 1년에 한 번 9월쯤 올라와요) CSV.
      스크립트가 새 연도 파일을 data/gurus/raw/nps-kr-YYYY.csv로 받아 둬요 (fetch_nps_kr).
      해외 서버에서 막히면 받아 둔 파일을 그대로 써요. 그때는 내 PC에서 돌리거나 직접 받아 같은 이름으로 넣어요.

만드는 파일
  data/gurus/index.json   { "items": [{ id, name, who, kind, market, asOf, filed, count, top, stale }] }
  data/gurus/<id>.json    { id, name, ..., total, cur, holdings: [{ k, n, p, v, c, pp }], etc, sold: [...] }
    k = 'us:AAPL' · 'kr:005930' (내 포트폴리오 비중 맞추기의 목표 키와 같아요, 못 찾으면 null)
    n = 이름, p = 비중 %, v = 평가액(달러/원), c = 지난 분기보다 'new' 신규 | 'add' 늘림 | 'cut' 줄임 | 'same',
    pp = 지난 분기 비중 %, etc = 상위 밖 나머지 비중 %, sold = 지난 분기에 있다가 이번에 다 판 종목
    s = 트레이딩뷰 영문 섹터 ('ETF', 못 찾으면 '') — 화면이 portfolio/sector.js SECTOR_KO로 한글로 바꿔요
    sectors = [{ s, p, pp }] 전체 종목 평가액으로 낸 섹터 비중 (이번·지난 분기). 그래서 모든 종목의 티커를 찾아 둬요
    w = { 'us:AAPL': 6.6412, ... } 티커를 찾은 모든 종목의 비중 % (내 포트폴리오와 비교, 상위 100개 밖 종목도)
  섹터는 트레이딩뷰 scanner(scanner.tradingview.com, 키 없음)에서 한 번에 받아요 (내 포트폴리오 도넛 [섹터별]과 같은 분류).
  내용이 그대로면 파일을 다시 쓰지 않아요 (날짜만 바뀐 커밋이 생기지 않게).
"""
import csv
import glob
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'gurus')
CUSIP_FILE = os.path.join(OUT, 'cusip.json')
TOP = 100            # 종목은 비중 큰 순서로 이만큼만 담아요 (나머지는 etc 한 줄)
STALE_DAYS = 200     # 기준일이 이보다 오래되면 "최근 공시 없음"

# 대상: id, 화면 이름, 누구인지, 종류(pension 연기금 · fund 기관 · investor 투자자), SEC CIK
#   노르웨이 국부펀드(Norges Bank, CIK 1374170)는 13F 종목 표를 비공개로 내서(isConfidentialOmitted) 뺐어요 (12-16).
GURUS = [
    ('nps-us', '국민연금 (해외)', '국민연금공단 · 미국 상장 주식', 'pension', 1608046),
    ('berkshire', '버크셔 해서웨이', '워런 버핏', 'investor', 1067983),
    ('bridgewater', '브리지워터', '레이 달리오가 세운 헤지펀드', 'fund', 1350694),
    ('pershing', '퍼싱 스퀘어', '빌 애크먼', 'investor', 2026053),   # 2026년부터 Pershing Square Inc.가 냄 (예전 CIK 1336528은 13F-NT만)
    ('duquesne', '듀케인 패밀리 오피스', '스탠리 드러켄밀러', 'investor', 1536411),
    ('himalaya', '히말라야 캐피털', '리 루', 'investor', 1709323),
]
NPS_KR = ('nps-kr', '국민연금 (국내)', '국민연금공단 · 국내 주식', 'pension')
KIND_ORDER = {'pension': 0, 'fund': 1, 'investor': 2}
# 국민연금 파일의 짧은 이름 → 종목코드 (data/stocks.json은 한국거래소 정식 이름이고 우선주가 없어서).
#   상위 100개 안에서 못 찾은 이름이 생기면 실행 끝에 [주의]로 알려줘요. 그때 여기에 더해요.
KR_ALIAS = {
    '현대차': '005380', '한국전력': '015760', '삼성화재': '000810', 'KT&G': '033780', 'LSELECTRIC': '010120',
    'KT': '030200', 'LIG넥스원': '079550', '삼성전자우': '005935', 'SK바이오팜': '326030', '현대차2우B': '005387',
    'KCC': '002380',
}

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')


def ua():
    v = os.environ.get('SEC_UA', '').strip()
    if not v:
        sys.exit('SEC_UA 환경 변수가 없어요. 예: SEC_UA="Jireh stock app 연락처이메일" (README "유명 포트폴리오 자료")')
    return v


def get(url, data=None, headers=None, tries=4):
    for i in range(tries):
        req = urllib.request.Request(url, data=data, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503) and i < tries - 1:
                time.sleep(10 * (i + 1))
                continue
            raise
        except urllib.error.URLError:
            if i < tries - 1:
                time.sleep(5)
                continue
            raise


def sec(url):
    time.sleep(0.15)   # 초당 10번 아래로
    return get(url, headers={'User-Agent': ua(), 'Accept-Encoding': 'identity'})


def latest_13f(cik):
    """가장 최근 13F-HR 두 개 [(기준일, 공시일, 접수번호), ...] (고친 공시 13F-HR/A는 일부만 담을 수 있어 빼요)"""
    d = json.loads(sec(f'https://data.sec.gov/submissions/CIK{cik:010d}.json'))
    r = d['filings']['recent']
    out = []
    for i, form in enumerate(r['form']):
        if form == '13F-HR':
            out.append((r['reportDate'][i], r['filingDate'][i], r['accessionNumber'][i]))
    out.sort(reverse=True)
    # 같은 기준일이 두 번이면(다시 낸 공시) 나중에 낸 것
    seen, uniq = set(), []
    for x in out:
        if x[0] not in seen:
            seen.add(x[0])
            uniq.append(x)
    return uniq[:2]


def holdings_of(cik, acc):
    """종목 표 → {cusip: {'name', 'value', 'shares'}} (주식만: 옵션(putCall)·채권(PRN)은 빼요)"""
    base = f'https://www.sec.gov/Archives/edgar/data/{cik}/{acc.replace("-", "")}/'
    items = json.loads(sec(base + 'index.json'))['directory']['item']
    xmls = [it['name'] for it in items if it['name'].lower().endswith('.xml') and it['name'] != 'primary_doc.xml']
    rows = {}
    for name in xmls:
        root = ET.fromstring(sec(base + name))
        tag = lambda e: e.tag.split('}')[-1]
        for t in root.iter():
            if tag(t) != 'infoTable':
                continue
            f = {tag(c): c for c in t.iter()}
            if 'putCall' in f and (f['putCall'].text or '').strip():
                continue
            if (f.get('sshPrnamtType').text or '').strip() != 'SH':
                continue
            cusip = f['cusip'].text.strip().upper()
            x = rows.setdefault(cusip, {'name': f['nameOfIssuer'].text.strip(), 'value': 0, 'shares': 0})
            x['value'] += float(f['value'].text)
            x['shares'] += float(f['sshPrnamt'].text)
    # 평가액은 달러로 내야 하는데 천 달러로 낸 곳이 있어요 → 1주 값이 1달러도 안 되면 1000을 곱해요
    px = sorted(x['value'] / x['shares'] for x in rows.values() if x['shares'] > 0)
    if px and px[len(px) // 2] < 1:
        for x in rows.values():
            x['value'] *= 1000
    return rows


def load_json(path, default):
    try:
        with open(path, encoding='utf-8') as fp:
            return json.load(fp)
    except FileNotFoundError:
        return default


def map_cusips(cusips, cache):
    """OpenFIGI로 CUSIP → [티커, 이름]. 못 찾으면 [None, None]으로 기억해요"""
    todo = [c for c in cusips if c not in cache]
    for i in range(0, len(todo), 10):
        part = todo[i:i + 10]
        body = json.dumps([{'idType': 'ID_CUSIP', 'idValue': c, 'exchCode': 'US'} for c in part]).encode()
        res = json.loads(get('https://api.openfigi.com/v3/mapping', data=body, headers={'Content-Type': 'application/json'}))
        for c, r in zip(part, res):
            data = [x for x in r.get('data', []) if x.get('marketSector') == 'Equity']
            cache[c] = [data[0]['ticker'].replace('/', '.'), data[0]['name']] if data else [None, None]
        print(f'  OpenFIGI {min(i + 10, len(todo))}/{len(todo)}')
        time.sleep(2.6)   # 분당 25번 아래로
    return cache


STOP = {'inc', 'corp', 'corporation', 'co', 'company', 'plc', 'pl', 'ltd', 'limited', 'holdings', 'holding', 'hldngs', 'hldgs',
        'group', 'the', 'sa', 'nv', 'ag', 'se', 'new', 'del', 'com', 'lp', 'llc', 'n', 'v'}


def norm(s):
    words = re.sub(r'[^a-z0-9 ]', ' ', s.lower().replace('&', ' and ')).split()
    return ''.join(w for w in words if w not in STOP)


def name_index(us):
    """OpenFIGI가 못 찾은 종목(외국에 본사를 둔 회사 등)을 영어 이름으로 찾으려고: 정리한 이름 → 티커 (같은 이름이 둘이면 못 씀)"""
    idx = {}
    for x in us:
        if x[4] != 'S':
            continue
        k = norm(x[2])
        idx[k] = None if k in idx else x[0]
    return idx


def tidy_name(s):
    return ' '.join(w if len(w) <= 3 and w.isupper() and w in ('INC', 'LTD', 'PLC', 'ADR', 'ETF', 'SPDR') else w.capitalize() for w in s.split())


def build_us(g, cache, us_names, by_name):
    gid, name, who, kind, cik = g
    filings = latest_13f(cik)
    if not filings:
        print(f'[주의] {gid}: 13F 공시가 없어요')
        return None
    report, filed, acc = filings[0]
    now = holdings_of(cik, acc)
    prev = holdings_of(cik, filings[1][2]) if len(filings) > 1 else {}
    total = sum(x['value'] for x in now.values())
    ptotal = sum(x['value'] for x in prev.values()) or 1
    order = sorted(now.items(), key=lambda kv: -kv[1]['value'])
    top = order[:TOP]
    sold = sorted(((c, x) for c, x in prev.items() if c not in now), key=lambda kv: -kv[1]['value'])[:15]
    # 섹터 비중을 전체 종목으로 내려고 이번·지난 분기 모든 종목의 티커를 찾아요 (처음 한 번은 오래 걸리고, 그 뒤로는 cusip.json에서)
    map_cusips(list(dict.fromkeys([c for c, _ in order] + [c for c, _ in sorted(prev.items(), key=lambda kv: -kv[1]['value'])])), cache)

    def label(c, x):
        t, figi = cache.get(c, [None, None])
        if not t:
            t = by_name.get(norm(x['name']))
        return (f'us:{t}' if t else None), (us_names.get(t) or tidy_name(figi or x['name']))

    rows = []
    for c, x in top:
        k, n = label(c, x)
        p = prev.get(c)
        if not p:
            ch = 'new' if prev else 'same'
        elif x['shares'] > p['shares'] * 1.02:
            ch = 'add'
        elif x['shares'] < p['shares'] * 0.98:
            ch = 'cut'
        else:
            ch = 'same'
        rows.append({'k': k, 'n': n, 'p': round(x['value'] / total * 100, 2), 'v': round(x['value']), 'c': ch,
                     'pp': round(p['value'] / ptotal * 100, 2) if p else None})
    etc = round(100 - sum(r['p'] for r in rows), 2) if len(order) > TOP else 0
    sold_rows = []
    for c, x in sold:
        k, n = label(c, x)
        sold_rows.append({'k': k, 'n': n, 'pp': round(x['value'] / ptotal * 100, 2)})
    return {
        'id': gid, 'name': name, 'who': who, 'kind': kind, 'market': 'us',
        'asOf': report, 'filed': filed, 'prevAsOf': filings[1][0] if len(filings) > 1 else None,
        'stale': (date.today() - date.fromisoformat(report)).days > STALE_DAYS,
        'source': {'label': 'SEC 13F', 'url': f'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK={cik}&type=13F-HR'},
        'cur': 'usd', 'total': round(total), 'count': len(order),
        'holdings': rows, 'etc': max(etc, 0), 'sold': sold_rows,
        # 섹터 비중 계산용 (main에서 sectors로 바꾸고 지워요): [(종목 키, 평가액)]
        '_now': [(label(c, x)[0], x['value']) for c, x in order],
        '_prev': [(label(c, x)[0], x['value']) for c, x in prev.items()],
    }


def fetch_nps_kr():
    """공공데이터포털에서 가장 최근 연도 CSV를 받아 둬요 (이미 있으면 안 받아요). 실패해도 멈추지 않아요"""
    try:
        page = get('https://www.data.go.kr/data/3070507/fileData.do').decode('utf-8', 'replace')
        m = re.search(r"fn_fileDataDown\('3070507',\s*'([^']+)'", page)
        y = re.search(r'국내주식 투자정보_(\d{4})1231', page)
        if not m or not y:
            print('[주의] 국민연금 국내: 공공데이터포털 화면에서 파일을 못 찾았어요 (받아 둔 파일을 써요)')
            return
        path = os.path.join(OUT, 'raw', f'nps-kr-{y.group(1)}.csv')
        if os.path.exists(path):
            return
        info = json.loads(get(f'https://www.data.go.kr/tcs/dss/selectFileDataDownload.do?publicDataPk=3070507&publicDataDetailPk={m.group(1)}&fileDetailSn=1'))
        raw = get(f"https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId={info['atchFileId']}&fileDetailSn=1")
        if b',' not in raw[:200]:
            print('[주의] 국민연금 국내: 받은 파일이 CSV가 아니에요 (받아 둔 파일을 써요)')
            return
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as fp:
            fp.write(raw)
        print(f'국민연금 국내: {y.group(1)}년 말 파일을 받았어요')
    except Exception as e:
        print(f'[주의] 국민연금 국내 파일 받기 실패: {e} (받아 둔 파일을 써요)')


def build_nps_kr(kr_codes):
    """국민연금 국내주식 (공공데이터포털 CSV, data/gurus/raw/nps-kr-YYYY.csv — 연도는 기준 연말)"""
    files = sorted(glob.glob(os.path.join(OUT, 'raw', 'nps-kr-*.csv')))
    if not files:
        return None
    path = files[-1]
    year = re.search(r'(\d{4})', os.path.basename(path)).group(1)
    raw = open(path, 'rb').read()
    text = None
    for enc in ('utf-8-sig', 'cp949'):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            pass
    rows = list(csv.reader(text.splitlines()))
    head = [h.strip() for h in rows[0]]
    col = lambda *keys: next(i for i, h in enumerate(head) if any(k in h for k in keys))
    i_name, i_val, i_pct = col('종목명'), col('평가액'), col('비중')
    items = []
    for r in rows[1:]:
        if len(r) <= max(i_name, i_val, i_pct) or not r[i_name].strip():
            continue
        n = r[i_name].strip()
        v = float(r[i_val].replace(',', '') or 0) * 1e8   # 억 원
        items.append({'n': n, 'v': v, 'p': float(r[i_pct].replace('%', '').replace(',', '') or 0)})
    items.sort(key=lambda x: -x['v'])
    total = sum(x['v'] for x in items)
    holdings, keys = [], []
    for i, x in enumerate(items):
        key = x['n'].replace(' ', '')
        code = kr_codes.get(key) or KR_ALIAS.get(key)
        keys.append((f'kr:{code}' if code else None, x['v']))
        if i >= TOP:
            continue
        if not code:
            print(f"[주의] 국민연금 국내: '{x['n']}' 종목코드를 못 찾았어요 (KR_ALIAS에 더해요)")
        holdings.append({'k': f'kr:{code}' if code else None, 'n': x['n'], 'p': round(x['v'] / total * 100, 2),
                         'v': round(x['v']), 'c': 'same', 'pp': None})
    gid, name, who, kind = NPS_KR
    return {
        'id': gid, 'name': name, 'who': who, 'kind': kind, 'market': 'kr',
        'asOf': f'{year}-12-31', 'filed': None, 'prevAsOf': None,
        'stale': (date.today() - date(int(year), 12, 31)).days > 550,
        'source': {'label': '공공데이터포털 (연말 기준)', 'url': 'https://www.data.go.kr/data/3070507/fileData.do'},
        'cur': 'krw', 'total': round(total), 'count': len(items),
        'holdings': holdings, 'etc': round(100 - sum(h['p'] for h in holdings), 2) if len(items) > TOP else 0, 'sold': [],
        '_now': keys, '_prev': [],   # 종목 목록에 없는 작은 종목(코드 못 찾음)은 섹터 "모름"
    }


def tv_sectors(keys, us_exch):
    """트레이딩뷰 섹터: 종목 키 → 영문 섹터 (ETF는 'ETF', 못 찾으면 '')
    내 포트폴리오 도넛 [섹터별]과 같은 분류예요 (js/features/portfolio/sector.js SECTOR_KO가 한글로 바꿔요).
    미국 종목은 거래소를 붙여야 해서 종목 목록(us-stocks.json)에 없으면 NASDAQ·NYSE·AMEX를 다 물어봐요."""
    ask = {}
    for k in keys:
        kind, code = k.split(':', 1)
        if kind == 'kr':
            ask[f'KRX:{code}'] = k
        else:
            for ex in ([us_exch[code]] if code in us_exch else ['NASDAQ', 'NYSE', 'AMEX']):
                ask[f'{ex}:{code}'] = k
    out = {}
    names = list(ask)
    for i in range(0, len(names), 400):
        body = json.dumps({'symbols': {'tickers': names[i:i + 400]}, 'columns': ['sector', 'type']}).encode()
        res = json.loads(get('https://scanner.tradingview.com/global/scan', data=body, headers={'Content-Type': 'text/plain'}))
        for row in res.get('data', []):
            sector, typ = (row.get('d') or [None, None])[:2]
            out[ask[row['s']]] = 'ETF' if typ == 'fund' else (sector or '')
        time.sleep(1)
    return out


def add_sectors(results, us_exch):
    """종목마다 섹터(s)를 붙이고, 곳마다 섹터 비중 sectors = [{ s, p, pp }] (전체 종목 평가액 기준, 큰 순서)"""
    todo = [r for r in results if '_now' in r]
    keys = sorted({k for r in todo for k, _ in r['_now'] + r['_prev'] if k})
    try:
        sec = tv_sectors(keys, us_exch)
    except Exception as e:   # 섹터를 못 받아도 종목·비중은 그대로 만들어요 (지난 파일의 섹터를 써요)
        print(f'[주의] 트레이딩뷰 섹터 받기 실패: {e} (지난 섹터를 써요)')
        sec = None
    for r in todo:
        now, prev = r.pop('_now'), r.pop('_prev')
        # 모든 종목 비중 (내 포트폴리오와 비교용: 상위 100개 밖 작은 종목도 맞춰 보려고). 같은 키(클래스 주식 등)는 더해요
        tot = sum(v for _, v in now) or 1
        w = {}
        for k, v in now:
            if k:
                w[k] = w.get(k, 0) + v / tot * 100
        r['w'] = {k: round(p, 4) for k, p in sorted(w.items(), key=lambda kv: -kv[1]) if p >= 0.00005}
        if sec is None:
            old = load_json(os.path.join(OUT, f"{r['id']}.json"), {}) or {}
            olds = {h.get('k'): h.get('s') for h in old.get('holdings', [])}
            for h in r['holdings']:
                h['s'] = olds.get(h['k'], '')
            r['sectors'] = old.get('sectors', [])
            continue
        for h in r['holdings']:
            h['s'] = sec.get(h['k'], '') if h['k'] else ''
        for h in r['sold']:
            h['s'] = sec.get(h['k'], '') if h['k'] else ''

        def weights(rows):
            tot = sum(v for _, v in rows) or 1
            w = {}
            for k, v in rows:
                s = sec.get(k, '') if k else ''
                w[s] = w.get(s, 0) + v / tot * 100
            return w
        a, b = weights(now), (weights(prev) if prev else {})
        r['sectors'] = sorted(({'s': s, 'p': round(a.get(s, 0), 2), 'pp': round(b[s], 2) if s in b else (0 if prev else None)}
                               for s in set(a) | set(b)), key=lambda x: (-x['p'], -(x['pp'] or 0)))


def write_if_changed(path, data):
    text = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    if os.path.exists(path) and open(path, encoding='utf-8').read() == text:
        return False
    with open(path, 'w', encoding='utf-8', newline='\n') as fp:
        fp.write(text)
    return True


def main():
    os.makedirs(OUT, exist_ok=True)
    us = load_json(os.path.join(ROOT, 'data', 'us-stocks.json'), {'items': []})['items']
    us_names = {x[0]: x[1] or x[2] for x in us}   # 한글 이름이 없으면(일부 ETF) 영어 이름
    by_name = name_index(us)
    kr = load_json(os.path.join(ROOT, 'data', 'stocks.json'), {'items': []})['items']
    kr_codes = {x[1].replace(' ', ''): x[0] for x in kr}
    cache = load_json(CUSIP_FILE, {})
    results, failed = [], []
    fetch_nps_kr()
    nps = build_nps_kr(kr_codes)
    if nps:
        results.append(nps)
    for g in GURUS:
        print(f'{g[0]} …')
        try:
            r = build_us(g, cache, us_names, by_name)
        except Exception as e:   # 한 곳이 실패해도 나머지는 만들어요 (지난 파일은 그대로)
            print(f'[실패] {g[0]}: {e}')
            failed.append(g[0])
            old = load_json(os.path.join(OUT, f'{g[0]}.json'), None)
            r = old
        if r:
            results.append(r)
        write_if_changed(CUSIP_FILE, dict(sorted(cache.items())))   # 곳마다 저장 (OpenFIGI가 중간에 끊겨도 찾은 만큼은 남게)
    add_sectors(results, {x[0]: x[3] for x in us})
    changed = 0
    for r in results:
        changed += write_if_changed(os.path.join(OUT, f"{r['id']}.json"), r)
    order = {g[0]: i for i, g in enumerate([NPS_KR] + GURUS)}
    results.sort(key=lambda r: (KIND_ORDER[r['kind']], order.get(r['id'], 99)))
    index = {'items': [{
        'id': r['id'], 'name': r['name'], 'who': r['who'], 'kind': r['kind'], 'market': r['market'],
        'asOf': r['asOf'], 'filed': r['filed'], 'count': r['count'], 'stale': r['stale'],
        'top': [h['n'] for h in r['holdings'][:3]],
    } for r in results]}
    changed += write_if_changed(os.path.join(OUT, 'index.json'), index)
    print(f'완료: {len(results)}곳, 바뀐 파일 {changed}개' + (f', 실패 {", ".join(failed)}' if failed else ''))
    if failed and len(failed) == len(GURUS):
        sys.exit(1)


if __name__ == '__main__':
    main()
