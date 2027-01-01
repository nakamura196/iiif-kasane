"""Tally sample 2 (new hosts): Kasane vs Mirador on the same rows.
Usage: python3 tally.py  (run in newhosts/)"""
import csv, collections
def load(p):
    return {r['k']: r for r in csv.DictReader(open(p), delimiter='\t')}
K = load('out/result.tsv'); M = load('mirador/result.tsv')
def dom(h): return 'jp' if h.endswith('.jp') else 'other'
n = len(K); ok = sum(r['status'] == 'OK' for r in K.values())
print(f'rows {n}, hosts {len({r["host"] for r in K.values()})}, Kasane OK {ok}, Mirador OK {sum(r["status"]=="OK" for r in M.values())}')
print('Kasane causes', collections.Counter(r['cause'] for r in K.values() if r['status'] != 'OK').most_common())
print('Mirador causes', collections.Counter(r['cause'] for r in M.values() if r['status'] != 'OK').most_common())
for v in ('2', '3', ''):
    rs = [r for r in K.values() if r['version'] == v]
    print(f'version {v or "?"}: {sum(r["status"]=="OK" for r in rs)}/{len(rs)}')
for d in ('jp', 'other'):
    rs = [r for r in K.values() if dom(r['host']) == d]
    print(f'{d}: {sum(r["status"]=="OK" for r in rs)}/{len(rs)} rows, hosts {len({r["host"] for r in rs})}')
both = collections.Counter((K[k]['status'], M[k]['status']) for k in K if k in M)
print('Kasane x Mirador', dict(both))
print('-- Kasane FAIL, Mirador OK')
for k in K:
    if K[k]['status'] != 'OK' and M.get(k, {}).get('status') == 'OK':
        print(k, K[k]['host'], K[k]['version'], K[k]['bodyType'], K[k]['cause'], K[k]['manifest'])
print('-- Kasane OK, Mirador FAIL')
for k in K:
    if K[k]['status'] == 'OK' and M.get(k, {}).get('status') != 'OK':
        print(k, K[k]['host'], M[k]['cause'], K[k]['manifest'])
# host-level: hosts where every row failed in Kasane
hc = collections.defaultdict(list)
for r in K.values(): hc[r['host']].append(r['status'] == 'OK')
print('hosts all-fail', sum(not any(v) for v in hc.values()), 'hosts all-ok', sum(all(v) for v in hc.values()), 'mixed', sum(any(v) and not all(v) for v in hc.values()))
