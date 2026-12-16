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
  5. 이름 있는 import(import { a, b } from './x.js', import x from './x.js')의 이름을 그 파일이 실제로 export하는지
     (export function/const/let/class, export { ... }, export default 를 글자로 찾아요. export * 가 있는 파일은 건너뛰어요)
  6. 시황 분석 자료(reports/)로 목록을 만들 수 있는지 (tools/build-reports.py). 이름이 규칙에 안 맞는 파일은 [주의]만 하고 통과해요
  7. 유명 포트폴리오(data/gurus/): 목록(index.json)의 곳마다 상세 파일이 있고 모양(holdings 등)이 맞는지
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
# import 이름 짝 검사용: import 앞부분(이름들)과 경로
NAMED_IMPORT_RE = re.compile(r'''\bimport\s+([\w$\s,{}*]+?)\s+from\s*(['"])([^'"]+)\2''')
EXPORT_DECL_RE = re.compile(r'''\bexport\s+(?:async\s+)?(?:function\s*\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)''')
EXPORT_LIST_RE = re.compile(r'''\bexport\s*\{([^}]*)\}''')

_exports_cache = {}


def exports_of(path):
    """그 파일이 export하는 이름들 (export * 가 있거나 const 여러 개를 한 줄에 export하면 None = 검사 안 함)"""
    if path not in _exports_cache:
        src = strip_comments(read(path))
        if re.search(r'\bexport\s*\*', src) or re.search(r'\bexport\s+(?:const|let|var)\s*[\[{]', src):
            _exports_cache[path] = None
        else:
            names = set(EXPORT_DECL_RE.findall(src))
            for group in EXPORT_LIST_RE.findall(src):
                for part in group.split(','):
                    words = part.split()
                    if words:
                        names.add(words[-1])   # a as b → b
            if re.search(r'\bexport\s+default\b', src):
                names.add('default')
            _exports_cache[path] = names
    return _exports_cache[path]


def imported_names(clause):
    """import 앞부분에서 가져오는 이름들: 'a, { b, c as d }' → ['default', 'b', 'c'] (* as ns 는 빼요)"""
    names = []
    m = re.search(r'\{([^}]*)\}', clause)
    if m:
        for part in m.group(1).split(','):
            words = part.split()
            if words:
                names.append(words[0])   # a as b → a
        clause = clause[:m.start()] + clause[m.end():]
    for part in clause.split(','):
        part = part.strip()
        if part and not part.startswith('*'):
            names.append('default')
    return names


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
            for clause, _, spec in NAMED_IMPORT_RE.findall(src):
                target = os.path.normpath(os.path.join(folder, spec))
                if not spec.startswith('.') or not os.path.isfile(target):
                    continue   # 위에서 이미 오류로 적었어요
                have = exports_of(target)
                if have is None:
                    continue
                for name in imported_names(clause):
                    if name not in have:
                        if name == 'default':
                            errors.append(f'{rel(path)}: {spec} 에 export default가 없어요')
                        else:
                            errors.append(f"{rel(path)}: {spec} 은(는) '{name}'을(를) export하지 않아요")
    return count


def check_reports():
    """시황 분석: 배포 때와 같은 tools/build-reports.py로 목록을 만들어 봐요"""
    import importlib.util
    spec = importlib.util.spec_from_file_location('build_reports', os.path.join(ROOT, 'tools', 'build-reports.py'))
    mod = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(mod)
        data, warnings = mod.build(os.path.join(ROOT, 'reports'))
    except Exception as e:   # 목록을 못 만들면 배포 때도 실패해요
        errors.append(f'reports/: 시황 분석 목록을 만들지 못해요 ({e})')
        return 0
    for w in warnings:
        print(f'[주의] reports/{w}')
    if os.path.exists(os.path.join(ROOT, 'reports', 'index.json')):
        print('[주의] reports/index.json은 배포 때 새로 만들어서 덮어써요 (저장소에 올리지 않아도 돼요)')
    return len(data['items'])


def check_gurus():
    """유명 포트폴리오: 목록의 곳마다 상세 파일이 읽히고 종목 모양이 맞는지 (tools/update-gurus.py가 만들어요)"""
    folder = os.path.join(ROOT, 'data', 'gurus')
    try:
        items = json.loads(read(os.path.join(folder, 'index.json')))['items']
    except Exception as e:
        errors.append(f'data/gurus/index.json: 읽을 수 없어요 ({e})')
        return 0
    for it in items:
        name = f"data/gurus/{it.get('id')}.json"
        try:
            d = json.loads(read(os.path.join(ROOT, name)))
        except Exception as e:
            errors.append(f'{name}: 읽을 수 없어요 ({e})')
            continue
        hs = d.get('holdings')
        if not isinstance(hs, list) or not hs or not all(isinstance(h.get('n'), str) and isinstance(h.get('p'), (int, float)) for h in hs):
            errors.append(f'{name}: 종목(holdings) 모양이 맞지 않아요')
        for k in ('name', 'asOf', 'market', 'cur', 'total', 'count', 'source'):
            if k not in d:
                errors.append(f'{name}: {k}가 없어요')
    return len(items)


def main():
    # 윈도우 터미널에서도 한글이 깨지지 않게 (GitHub 서버는 원래 UTF-8)
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    check_json()
    check_index()
    n = check_js()
    r = check_reports()
    g = check_gurus()
    if errors:
        print(f'검사 실패: {len(errors)}개')
        for e in errors:
            print('  - ' + e)
        sys.exit(1)
    print(f'검사 통과: data JSON 2개, index.html, js {n}개, 시황 분석 글 {r}개, 유명 포트폴리오 {g}곳')


if __name__ == '__main__':
    main()
