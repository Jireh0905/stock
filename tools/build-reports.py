"""
시황 분석 목록 만들기  (실행: py tools/build-reports.py [자료 폴더] [저장할 파일])

reports/ 폴더에 올린 시황 자료(HTML)와 근거(md)를 읽어 게시판 목록 reports/index.json을 만들어요.
앱의 "시황 분석" 화면(js/features/report)이 이 목록을 받아 보여줘요.

  - 파일 이름 맨 앞 8자리(YYYYMMDD 또는 YYYY-MM-DD)가 날짜예요. 예: "20261210 시황 분석.html", "20261210 근거.md"
  - 같은 날짜의 HTML 하나 = 글 하나. 같은 날짜의 md는 그 글의 "근거"예요.
  - 제목 = HTML의 <head> 안 <title>, 한 줄 요약 = 처음 나오는 <h2> 글자 (없으면 처음 <p>)
  - 날짜를 못 읽는 파일·HTML·md가 아닌 파일은 건너뛰고 알려요 (배포는 막지 않아요)

누가 부르나요?
  - GitHub Actions "사이트 배포"(.github/workflows/deploy.yml)가 배포할 사이트 묶음(_site)에 index.json을 만들어 넣어요.
    그래서 휴대폰에서 GitHub에 파일만 올려도 목록이 저절로 생겨요. index.json은 저장소에 올리지 않아요.
  - 로컬 serve.py가 /reports/index.json 요청 때 이 파일의 build()를 불러요.
  - tools/check-site.py가 배포 전 검사에서 이 파일로 읽혀지는지 확인해요.
파이썬 기본 기능만 써요 (설치할 것 없음).
"""
import datetime
import html
import json
import os
import re
import sys

NAME = re.compile(r'^(\d{4})-?(\d{2})-?(\d{2})')
EXTS = {'.html': 'html', '.htm': 'html', '.md': 'md'}
SUMMARY_MAX = 140


def text_of(fragment):
    """HTML 조각 → 글자 (태그 빼고, 공백 하나로)"""
    t = re.sub(r'<[^>]+>', ' ', fragment)
    return re.sub(r'\s+', ' ', html.unescape(t)).strip()


def read_html(path):
    """HTML에서 제목과 한 줄 요약을 읽어요"""
    with open(path, encoding='utf-8', errors='replace') as f:
        s = f.read()
    head = re.search(r'<head\b.*?</head>', s, re.S | re.I)
    m = re.search(r'<title[^>]*>(.*?)</title>', head.group(0) if head else s[:20000], re.S | re.I)
    title = text_of(m.group(1)) if m else ''
    body_at = re.search(r'<body\b', s, re.I)
    body = s[body_at.start():] if body_at else s
    body = re.sub(r'<(script|style|svg)\b.*?</\1>', ' ', body, flags=re.S | re.I)
    m = re.search(r'<h2\b[^>]*>(.*?)</h2>', body, re.S | re.I) or re.search(r'<p\b[^>]*>(.*?)</p>', body, re.S | re.I)
    summary = text_of(m.group(1)) if m else ''
    if len(summary) > SUMMARY_MAX:
        summary = summary[:SUMMARY_MAX - 1].rstrip() + '…'
    return title, summary


def build(folder):
    """
    @returns ({ version, updated, items: [{ id, date, html, md, title, summary, size }] (최신 날짜부터) }, [경고 글자])
    """
    warnings = []
    by_date = {}
    names = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
    for name in names:
        path = os.path.join(folder, name)
        if name == 'index.json' or name.startswith('.') or not os.path.isfile(path):
            continue
        kind = EXTS.get(os.path.splitext(name)[1].lower())
        m = NAME.match(name)
        date = None
        if m:
            try:
                date = datetime.date(int(m[1]), int(m[2]), int(m[3])).isoformat()
            except ValueError:
                date = None
        if not kind or not date:
            warnings.append(f'{name}: 이름 맨 앞에 날짜(YYYYMMDD)가 있는 .html·.md 파일만 목록에 넣어요')
            continue
        by_date.setdefault(date, {'html': [], 'md': []})[kind].append(name)

    items = []
    for date in sorted(by_date, reverse=True):
        htmls, mds = by_date[date]['html'], by_date[date]['md']
        if not htmls:
            warnings.append(f'{date}: 근거(md)만 있고 시황 HTML이 없어요 — 근거만 보여줘요')
        for i, h in enumerate(htmls or [None]):
            md = mds[i] if i < len(mds) else (mds[0] if len(mds) == 1 else None)
            title, summary, size = '', '', 0
            if h:
                title, summary = read_html(os.path.join(folder, h))
                size = os.path.getsize(os.path.join(folder, h))
            items.append({
                'id': date if i == 0 else f'{date}-{i + 1}',
                'date': date,
                'html': h,
                'md': md,
                'title': title or f'{date} 시황 분석',
                'summary': summary,
                'size': size,
            })
        if len(mds) > max(len(htmls), 1):
            warnings.append(f'{date}: 근거(md)가 HTML보다 많아요 — 남는 것은 목록에 넣지 않아요')
    kst = datetime.timezone(datetime.timedelta(hours=9))
    data = {
        'version': 1,
        'updated': datetime.datetime.now(kst).isoformat(timespec='seconds'),
        'items': items,
    }
    return data, warnings


def main():
    # 윈도우 터미널에서도 한글이 깨지지 않게 (GitHub 서버는 원래 UTF-8)
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    folder = sys.argv[1] if len(sys.argv) > 1 else 'reports'
    out = sys.argv[2] if len(sys.argv) > 2 else None
    data, warnings = build(folder)
    gh = os.environ.get('GITHUB_ACTIONS') == 'true'
    for w in warnings:
        print(f'::warning::{w}' if gh else f'[주의] {w}')
    text = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    if out:
        os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
        with open(out, 'w', encoding='utf-8') as f:
            f.write(text)
        print(f'시황 분석 목록: 글 {len(data["items"])}개 → {out}')
    else:
        print(json.dumps(data, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
