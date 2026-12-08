#!/usr/bin/env python3
"""Age of Sigmar points for the collection tracker, from GW's "Battle Profiles" PDF.

usage: python3 tools/aos/build.py battle_profiles.pdf [out.js]   (needs: pip install pdfplumber)
       -> apps/collection/aos-points.js

Reads the HEROES / UNITS tables of every faction (and the Warhammer Legends ones, marked as such) word by
word with their positions and writes {v, label, factions, units} in the same compact shape as the 40k data:
units[faction] = [[id, name, [[models, 0, points, 0, 0], ...]], ...].
Units of more than one model also get the reinforced size (double models, double points) unless their notes
say they cannot be reinforced. Faction terrain and manifestation lores are added as one entry (one set) each with
the points listed; universal manifestation lores get a list of their own. Regiments of Renown, battle formations,
traits, artefacts and spell/prayer lores are not models to collect and are skipped.
"""
import json, os, re, sys, unicodedata
from collections import Counter
import pdfplumber

GA = {  # Grand Alliance of each faction (order of the document)
    'Order': ['Cities of Sigmar', 'Daughters of Khaine', 'Idoneth Deepkin', 'Kharadron Overlords', 'Khazalite Holds', 'Lumineth Realm-lords', 'Seraphon', 'Stormcast Eternals', 'Sylvaneth'],
    'Chaos': ['Blades of Khorne', 'Disciples of Tzeentch', 'Hedonites of Slaanesh', 'Helsmiths of Hashut', 'Maggotkin of Nurgle', 'Skaven', 'Slaves to Darkness'],
    'Death': ['Flesh-eater Courts', 'Nighthaunt', 'Ossiarch Bonereapers', 'Soulblight Gravelords'],
    'Destruction': ['Gloomspite Gitz', 'Ironjawz', 'Kruleboyz', 'Ogor Mawtribes', 'Sons of Behemat'],
}
UNIVERSAL = 'Universal Manifestations'
LABELS = ['Scourge of Aqshy', 'Allies of the Free Cities', 'Legion of the First Prince']
MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

def slug(s):
    s = unicodedata.normalize('NFD', s.lower()); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9]+', '-', s.replace('’', '').replace("'", '')).strip('-')

def clean(s):
    s = re.sub(r'[\x00-\x1f✹]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()

def lines_of(page):
    words = page.extract_words(x_tolerance=1.5, y_tolerance=2)
    words = [w for w in words if clean(w['text'])]
    rows = []
    for w in sorted(words, key=lambda w: (round(w['top']), w['x0'])):
        for r in rows:
            if abs(r['top'] - w['top']) <= 2: r['w'].append(w); break
        else: rows.append({'top': w['top'], 'w': [w]})
    for r in rows: r['w'].sort(key=lambda w: w['x0']); r['text'] = clean(' '.join(w['text'] for w in r['w']))
    return sorted(rows, key=lambda r: r['top'])

def main(pdf_path, out):
    caps = {n.upper().replace(' ', ''): (n, g) for g, ns in GA.items() for n in ns}  # headings are letter-spaced: compare without spaces
    factions, units, seen = {}, {}, set()
    with pdfplumber.open(pdf_path) as pdf:
        first = clean(pdf.pages[0].extract_text() or '')
        m = re.search(r'(' + '|'.join(MONTHS) + r') (\d{4})', first, re.I)
        label = (m.group(1).title() + ' ' + m.group(2)) if m else ''
        v = ('%s-%02d' % (m.group(2), MONTHS.index(m.group(1).lower()) + 1)) if m else ''
        legends = False
        for page in pdf.pages[2:]:
            cur = None; cols = None
            rows = []  # one table at a time
            def flush():
                if rows and cur: take(rows, cols, cur, legends, caps, factions, units, seen)
                rows.clear()
            for ln in lines_of(page):
                t = ln['text']; up = t.upper()
                if t.replace(' ', '').startswith('WARHAMMERLEGENDS'): flush(); legends = True; continue  # the section heading, not notes
                if up.replace(' ', '') in caps and ln['w'][0]['x0'] > 120: flush(); cur = up.replace(' ', ''); cols = None; continue
                if 'UNIT SUMMARY' in up or up.startswith('REGIMENTS') or (re.match(r'^(TYPE|NAME) ', up) and 'POINTS' in up and t.split()[0].isupper()) or up.startswith('UNIVERSAL MANIFESTATION'):
                    flush(); cols = None; continue
                if ' SIZE' in up and 'POINTS' in up:
                    flush()
                    xs = {w['text']: w['x0'] for w in ln['w']}
                    unit_x = next(w['x0'] for w in ln['w'] if w['text'] == 'UNIT' and w['x0'] > 60)
                    pts_x = xs.get('POINTS'); nxt = min([w['x0'] for w in ln['w'] if w['x0'] > pts_x + 30] or [pts_x + 80])
                    notes_x = xs.get('NOTES', nxt); base_x = max([w['x0'] for w in ln['w'] if w['text'] == 'BASE'] or [9999])
                    cols = {'unit': unit_x, 'pts': pts_x, 'next': nxt, 'notes': notes_x, 'base': base_x}
                    continue
                if cols: rows.append(ln)
            flush()
    extras(pdf_path, caps, factions, units, seen)
    order = [n for g in GA.values() for n in g] + [UNIVERSAL]
    fl = sorted(factions.values(), key=lambda f: order.index(f['name']))
    for k in units: units[k].sort(key=lambda u: u[1])
    data = {'v': v, 'label': label, 'factions': fl, 'units': units}
    with open(out, 'w') as f:
        f.write('// Age of Sigmar points from the GW battle profiles (%s) – generated by tools/aos/build.py, do not edit\nconst AOS = ' % label)
        f.write(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(f'{label}: {len(fl)} factions, {sum(len(x) for x in units.values())} units -> {out}')

def take(rows, cols, cur, legends, caps, factions, units, seen):
    name_max = cols['unit'] - 4
    nums = []   # rows with a unit size and points
    for ln in rows:
        size = [w for w in ln['w'] if re.fullmatch(r'\d{1,3}', w['text']) and cols['unit'] - 6 <= w['x0'] <= cols['pts'] - 2]
        pts = [w for w in ln['w'] if re.fullmatch(r'\d{1,4}', w['text']) and cols['pts'] - 8 <= w['x0'] < cols['next'] - 4]
        if size and pts: nums.append({'top': ln['top'], 'size': int(size[0]['text']), 'pts': int(pts[0]['text']), 'name': [], 'notes': []})
    if not nums: return
    for ln in rows:
        nm = clean(' '.join(w['text'] for w in ln['w'] if w['x1'] <= name_max + 2))
        nt = clean(' '.join(w['text'] for w in ln['w'] if cols['notes'] - 4 <= w['x0'] < cols['base'] - 4))
        best = min(nums, key=lambda n: (abs(n['top'] - ln['top']), n['top']))
        if abs(best['top'] - ln['top']) > 12: continue
        if nm: best['name'].append((ln['top'], nm))
        if nt: best['notes'].append(nt)
    name, g = caps[cur]
    fid = 'aos-' + slug(name)
    factions.setdefault(fid, {'id': fid, 'name': name, 'parent': None, 'ga': g})
    lst = units.setdefault(fid, [])
    for n in nums:
        parts = [t for _, t in sorted(n['name'])]
        if not parts: continue
        nm = clean(' '.join(parts))
        for lab in LABELS:  # Army of Renown versions are printed with the army's name in front: "Scourge of Aqshy Fellwater Troggoths"
            if nm.startswith(lab + ' '): nm = nm[len(lab) + 1:] + ' (' + lab + ')'
        nm += ' (Legends)' if legends else ''
        uid = 'aos:' + fid[4:] + ':' + slug(nm)
        if uid in seen: continue
        seen.add(uid)
        bands = [[n['size'], 0, n['pts'], 0, 0]]
        if n['size'] > 1 and 'cannot be reinforced' not in ' '.join(n['notes']).lower(): bands.append([n['size'] * 2, 0, n['pts'] * 2, 0, 0])
        lst.append([uid, nm, bands])

def extras(pdf_path, caps, factions, units, seen):
    """Faction terrain and manifestation lores (models to collect, though the PDF lists a lore only by name, not each
    manifestation), plus the universal manifestation lores as a list of their own."""
    import subprocess
    txt = subprocess.run(['pdftotext', '-layout', pdf_path, '-'], capture_output=True, text=True, check=True).stdout
    for page in txt.split('\f')[2:]:
        cur = None; universal = False
        for line in page.split('\n'):
            line = re.sub(r'[\x00-\x08\x0b-\x1f]', '', line)  # badges (NEW / UPDATED) come out as control characters
            key = re.sub(r'\s+', '', line).upper()
            if key in caps and line.startswith(' ' * 15): cur = key; universal = False; continue
            if key == 'UNIVERSALMANIFESTATIONLORES': cur = None; universal = True; continue
            if line.strip().isupper() and (key.startswith('REGIMENTSOFRENOWN') or key.startswith('WARHAMMERLEGENDS')): cur = None; universal = False
            m = re.match(r'^(Faction Terrain|Manifestation Lore)\s{2,}(.+?)\s{2,}(\d{1,4})(\s|$)', line)
            if m and cur:
                name, g = caps[cur]; nm = clean(m.group(2)) + ' (' + m.group(1) + ')'
                add(factions, units, seen, name, g, nm, m.group(3))
                continue
            m = re.match(r'^(\S.+?)\s{2,}(\d{1,4})\s*$', line)
            if universal and m and not line.startswith('NAME'):
                add(factions, units, seen, UNIVERSAL, 'Universal', clean(m.group(1)) + ' (Manifestation Lore)', m.group(2))

def add(factions, units, seen, name, g, nm, pts):
    fid = 'aos-' + slug(name)
    factions.setdefault(fid, {'id': fid, 'name': name, 'parent': None, 'ga': g})
    uid = 'aos:' + fid[4:] + ':' + slug(nm)
    if uid in seen: return
    seen.add(uid); units.setdefault(fid, []).append([uid, nm, [[1, 0, int(pts), 0, 0]]])

if __name__ == '__main__':
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else os.path.join(root, 'apps', 'collection', 'aos-points.js'))
