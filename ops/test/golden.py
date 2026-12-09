#!/usr/bin/env python3
"""Reference-job prices, kept encrypted (same passcode as the master) so no price leaves the repo in the clear.
   golden.py check  <scenarios.json>   exit 1 if any reference job changed price, hours or job-level charges
   golden.py accept <scenarios.json>   record the current prices as the new reference (after a deliberate change)
In CI (public logs) only the job names and the size of the change are printed, never the prices."""
import base64, gzip, hashlib, json, os, pathlib, sys
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = pathlib.Path(__file__).resolve().parent
FILE, MASTER = HERE / 'golden.enc', HERE.parents[1] / 'data' / 'master.enc'


def key(salt, it):
    return hashlib.pbkdf2_hmac('sha256', os.environ['OC_PASS'].encode(), salt, it, 32)


def load():
    env = json.loads(FILE.read_text())
    return json.loads(gzip.decompress(AESGCM(key(base64.b64decode(env['salt']), env['it'])).decrypt(base64.b64decode(env['iv']), base64.b64decode(env['ct']), None)))


def save(data):
    m = json.loads(MASTER.read_text())  # same salt and work factor as the master
    iv = os.urandom(12)
    ct = AESGCM(key(base64.b64decode(m['salt']), m['it'])).encrypt(iv, gzip.compress(json.dumps(data, sort_keys=True).encode()), None)
    FILE.write_text(json.dumps({'v': 1, 'it': m['it'], 'salt': m['salt'], 'iv': base64.b64encode(iv).decode(), 'ct': base64.b64encode(ct).decode()}))


def main():
    mode, now = sys.argv[1], json.load(open(sys.argv[2]))
    if mode == 'accept':
        save(now)
        print(f'reference prices recorded for {len(now)} jobs')
        return 0
    if not FILE.exists():
        print('no reference prices yet: run  bash ops/test/run.sh --accept')
        return 1
    old, quiet, diffs, fresh = load(), bool(os.environ.get('CI')), [], []
    for k in sorted(set(old) | set(now)):
        a, b = old.get(k), now.get(k)
        if a is None:
            fresh.append(k)  # a reference job added since the last --accept: nothing to compare it with yet
        elif b is None:
            diffs.append(f'{k}: job removed')
        elif any(abs(x - y) > 0.011 for x, y in zip(a, b)):
            ta, tb = a[0] + a[1], b[0] + b[1]
            pct = f'{(tb - ta) / ta * 100:+.1f}%' if ta else 'n/a'
            diffs.append(f'{k}: total {pct}' + ('' if quiet else f'  (work {a[0]} -> {b[0]}, delivery/disposal/rental {a[1]} -> {b[1]}, hours {a[2]} -> {b[2]})'))
    for d in diffs:
        print('PRICE MOVED', d)
    for k in fresh:
        print('NOT RECORDED YET', k)
    if fresh:
        print(f'{len(fresh)} new reference job(s) have no recorded price, so they are not protected yet. Record them:  OC_PASS=... bash ops/test/run.sh --accept')
    print(json.dumps({'checked': len(now), 'moved': len(diffs), 'not_recorded': len(fresh)}))
    if diffs:
        print('If these changes are intended, record them:  OC_PASS=... bash ops/test/run.sh --accept')
    return 1 if diffs else 0


if __name__ == '__main__':
    sys.exit(main())
