#!/usr/bin/env python3
"""Check public/catalog/manifest.json: provenance, licences, duplicates, files and previews. Exit 1 on failure."""
import hashlib, io, json, os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'catalog')
ALLOWED = {'CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'CC-BY-SA-3.0', 'CC-BY-SA-4.0', 'public-domain'}
TRANSPARENT = {'character', 'creature', 'prop', 'effect', 'lettering'}
m = json.load(open(os.path.join(OUT, 'manifest.json')))
rejected = {r.get('sourceId') for r in json.load(open(os.path.join(ROOT, 'catalog', 'sources.json'))).get('rejected', [])}
errs = []
for sid, s in m['sources'].items():
    for k in ['creator', 'sourceUrl', 'licenseUrl', 'humanAuthorshipEvidence', 'published']:
        if not s.get(k): errs.append(f'source {sid}: missing {k}')
    if s.get('license') not in ALLOWED: errs.append(f'source {sid}: licence {s.get("license")} not allowed')
    if s.get('license', '').startswith('CC-BY') and not s.get('attributionText'): errs.append(f'source {sid}: CC BY without attributionText')
    if not s.get('files') or any(not f.get('sha256') for f in s['files']): errs.append(f'source {sid}: missing file hashes')
    if sid in rejected: errs.append(f'source {sid} is on the rejected list')
ids, shas = set(), {}
def check_art(eid, a, cat):
    p = os.path.join(OUT, a['file'])
    if not os.path.exists(p): return errs.append(f'{eid}: missing {a["file"]}')
    data = open(p, 'rb').read()
    if hashlib.sha256(data).hexdigest() != a['sha256'] or len(data) != a['bytes']: errs.append(f'{eid}: hash or size mismatch')
    if a['sha256'] in shas: errs.append(f'{eid}: duplicate art of {shas[a["sha256"]]}')
    shas[a['sha256']] = eid
    try:
        im = Image.open(io.BytesIO(data)); im.load()
    except Exception as e:
        return errs.append(f'{eid}: art does not decode ({e})')
    if im.size != (a['width'], a['height']): errs.append(f'{eid}: dimensions differ from the manifest')
    if cat in TRANSPARENT and (im.mode != 'RGBA' or im.getchannel('A').getextrema()[0] > 0): errs.append(f'{eid}: {cat} art must be transparent')
    for k, pt in a.get('anchors', {}).items():
        if not (0 <= pt['x'] < im.width and 0 <= pt['y'] < im.height): errs.append(f'{eid}: {k} anchor outside the image')
for e in m['entries']:
    if e['id'] in ids: errs.append(f'duplicate entry id {e["id"]}')
    ids.add(e['id'])
    src = m['sources'].get(e['sourceId'])
    if not src: errs.append(f'{e["id"]}: unknown source'); continue
    if e['attributionRequired'] != src['license'].startswith('CC-BY'): errs.append(f'{e["id"]}: attributionRequired is wrong')
    if not e.get('modifications'): errs.append(f'{e["id"]}: missing modifications')
    try:
        Image.open(os.path.join(OUT, e['thumb'])).load()
    except Exception as ex:
        errs.append(f'{e["id"]}: broken preview ({ex})')
    if 'art' in e: check_art(e['id'], e['art'], e['category'])
    elif 'kit' in e:
        if not e['kit']['variants']: errs.append(f'{e["id"]}: kit without variants')
        for v in e['kit']['variants']: check_art(f'{e["id"]}/{v["name"]}', v['art'], e['category'])
    else: errs.append(f'{e["id"]}: no art')
for p in m['packs']:
    for i in p['entryIds']:
        if i not in ids: errs.append(f'pack {p["id"]}: unknown entry {i}')
cats = {}
for e in m['entries']: cats[e['category']] = cats.get(e['category'], 0) + 1
print('entries:', len(m['entries']), cats)
print('packs:', {p['id']: len(p['entryIds']) for p in m['packs']}, 'sources:', len(m['sources']))
if errs:
    print('\n'.join('FAIL ' + x for x in errs)); sys.exit(1)
print('catalog OK')
