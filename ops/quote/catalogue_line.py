#!/usr/bin/env python3
"""Print the expected Homeworks catalogue (from the decrypted master) as one compact line, id:price:hours;...
for the lead intake's daily drift check. Master base price and budgeted hours; assessment-only services = fee/fee hours.
usage: python3 ops/quote/catalogue_line.py <decrypted master.json>"""
import json, sys
M = json.load(open(sys.argv[1]))
out = []
for s in sorted(M['services'], key=lambda s: s['id']):
    p, h = (s.get('fee') or 45, s.get('fee_hrs') or 1) if s.get('kind') == 'assess' else (s['base'], s.get('base_ph') or 0)
    out.append(f"{s['id']}:{round(p, 2):g}:{round(h, 2):g}")
print(';'.join(out))
