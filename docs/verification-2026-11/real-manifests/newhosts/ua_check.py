"""For every Kasane FAIL row, fetch the manifest with Origin + HeadlessChrome UA and with Origin + ordinary Chrome UA.
Records status and Access-Control-Allow-Origin for each. Output: out/ua-check.tsv"""
import csv, subprocess, concurrent.futures as cf
H = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36'
C = H.replace('HeadlessChrome', 'Chrome')
def get(u, ua):
    r = subprocess.run(['curl', '-s', '-o', '/dev/null', '-D', '-', '-m', '25', '-L', '-A', ua, '-H', 'Origin: https://kasane.ldas.jp', '-H', 'Accept: application/ld+json,application/json,*/*', u], capture_output=True, text=True)
    st, ac = '', ''
    for l in r.stdout.splitlines():
        if l.startswith('HTTP/'): st = l.split()[1]; ac = ''
        elif l.lower().startswith('access-control-allow-origin'): ac = l.split(':', 1)[1].strip()
    return st or 'ERR', ac
rows = [r for r in csv.DictReader(open('out/result.tsv'), delimiter='\t') if r['status'] != 'OK']
def one(r): return [r['k'], r['host'], r['cause'], *get(r['manifest'], H), *get(r['manifest'], C)]
with cf.ThreadPoolExecutor(8) as ex: res = list(ex.map(one, rows))
w = csv.writer(open('out/ua-check.tsv', 'w'), delimiter='\t')
w.writerow(['k', 'host', 'cause', 'headless_status', 'headless_acao', 'chrome_status', 'chrome_acao']); w.writerows(res)
