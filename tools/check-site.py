"""
사이트 배포 전 검사  (실행: py tools/check-site.py  →  문제가 없으면 "검사 통과", 있으면 목록을 보여주고 실패(1)로 끝나요)

GitHub Actions의 "사이트 배포"(.github/workflows/deploy.yml)가 배포하기 전에 이 검사를 돌려요.
하나라도 실패하면 배포하지 않아서, 깨진 코드가 올라가도 사이트는 이전 상태 그대로 열려요.
MFC로 치면 빌드가 실패하면 설치 파일을 만들지 않는 것과 같아요.

검사하는 것
  1. data/*.json 이 JSON으로 읽히는지, 종목 목록 모양(updated, items)이 맞는지, 종목 수가 너무 적지 않은지
  2. index.html 이 부르는 이 사이트의 파일(css, js)이 실제로 있는지
  3. 모든 js 파일의 import 경로(import ... from './x.js', import('./x.js'))가 실제 파일을 가리키는지
  4. js 안에서 불러 쓰는 data/ 파일이 실제로 있는지
JS 문법 검사는 GitHub 서버의 Node로 따로 해요 (이 PC에는 Node가 없어서 여기서는 안 해요).
파이썬 기본 기능만 써요 (설치할 것 없음).
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 종목 목록이 이보다 적으면 받다가 잘못된 거예요 (지금 국내 약 3,850개, 미국 약 3,200개)
MIN_ITEMS = {'data/stocks.json': 2000, 'data/us-stocks.json': 1000}

errors = []


def rel(path):
    return os.path.relpath(path, ROOT).replace('\\', '/')


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def strip_comments(src):
    """주석 속 예시 코드(import ... from '...')를 검사하지 않으려고 주석을 지워요 (글자 안의 // 는 그대로)"""
    out, i, n = [], 0, len(src)
    quote = None
    while i < n:
        c = src[i]
        if quote:
            out.append(c)
            if c == '\\' and i + 1 < n:
                out.append(src[i + 1])
                i += 2
                continue
            if c == quote:
                quote = None
            i += 1
        elif c in '\'"`':
            quote = c
            out.append(c)
            i += 1
        elif src.startswith('/*', i):
            end = src.find('*/', i + 2)
            i = n if end < 0 else end + 2
        elif src.startswith('//', i):
            end = src.find('\n', i)
            i = n if end < 0 else end
        else:
            out.append(c)
            i += 1
    return ''.join(out)


def check_json():
    for name in ('data/stocks.json', 'data/us-stocks.json'):
        path = os.path.join(ROOT, name)
        if not os.path.isfile(path):
            errors.append(f'{name}: 파일이 없어요')
            continue
        try:
            data = json.loads(read(path))
        except ValueError as e:
            errors.append(f'{name}: JSON으로 읽히지 않아요 ({e})')
            continue
        items = data.get('items') if isinstance(data, dict) else None
        if not isinstance(items, list) or not isinstance(data.get('updated'), str):
            errors.append(f'{name}: 모양이 달라요 (updated, items가 있어야 해요)')
            continue
        if len(items) < MIN_ITEMS[name]:
            errors.append(f'{name}: 종목이 너무 적어요 ({len(items)}개)')
        bad = next((x for x in items if not (isinstance(x, list) and len(x) >= 3 and all(isinstance(v, str) for v in x[:3]))), None)
        if bad is not None:
            errors.append(f'{name}: 종목 한 줄 모양이 이상해요: {bad!r}'[:200])


def check_index():
    html = read(os.path.join(ROOT, 'index.html'))
    for ref in re.findall(r'(?:src|href)="([^"]+)"', html):
        if re.match(r'^(https?:|//|#|mailto:|data:)', ref):
            continue   # 다른 사이트(글꼴 등)·문서 안 링크는 빼요
        if not os.path.isfile(os.path.join(ROOT, ref.split('?')[0])):
            errors.append(f'index.html: 없는 파일을 불러요 → {ref}')


IMPORT_RE = re.compile(r'''(?:\bimport\s*\(\s*|\bfrom\s*|\bimport\s+)(['"])([^'"]+)\1''')
DATA_RE = re.compile(r'''(['"`])(data/[\w./-]+\.json)\1''')


def check_js():
    count = 0
    for folder, _, files in os.walk(os.path.join(ROOT, 'js')):
        for f in files:
            if not f.endswith('.js'):
                continue
            path = os.path.join(folder, f)
            src = strip_comments(read(path))
            count += 1
            for _, spec in IMPORT_RE.findall(src):
                if not spec.startswith('.'):
                    errors.append(f'{rel(path)}: 상대 경로가 아닌 import예요 → {spec}')
                    continue
                target = os.path.normpath(os.path.join(folder, spec))
                if not os.path.isfile(target):
                    errors.append(f'{rel(path)}: 없는 파일을 import해요 → {spec}')
            for _, data in DATA_RE.findall(src):
                if not os.path.isfile(os.path.join(ROOT, data)):
                    errors.append(f'{rel(path)}: 없는 data 파일을 불러요 → {data}')
    return count


def main():
    # 윈도우 터미널에서도 한글이 깨지지 않게 (GitHub 서버는 원래 UTF-8)
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    check_json()
    check_index()
    n = check_js()
    if errors:
        print(f'검사 실패: {len(errors)}개')
        for e in errors:
            print('  - ' + e)
        sys.exit(1)
    print(f'검사 통과: data JSON 2개, index.html, js {n}개')


if __name__ == '__main__':
    main()
