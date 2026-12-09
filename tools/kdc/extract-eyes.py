# Reads the eye icons (single / separate terrain areas) of the layouts in the Warhammer Event Companion PDF and matches each to
# a pair of footprints in assets/data/kdc/deploy.json; writes tools/kdc/terrain-eyes.json. Paths below: PDF at /tmp/ec/ec.pdf.
# Run after a new companion: python3 tools/kdc/extract-eyes.py, then node tools/kdc/build.mjs. Needs pdfplumber.
import pdfplumber, json, math, re, itertools, sys
pdf=pdfplumber.open('/tmp/ec/ec.pdf')
D=json.load(open('/home/claude/monolith/assets/data/kdc/deploy.json')); MU={m['id']:m for m in D['matchups']}
DISP=['TAKE AND HOLD','PURGE THE FOE','DISRUPTION','RECONNAISSANCE','PRIORITY ASSETS']
def segcl(p,a,b):
  ax,ay=a;bx,by=b;px,py=p;dx,dy=bx-ax,by-ay;L=dx*dx+dy*dy or 1e-9;t=max(0,min(1,((px-ax)*dx+(py-ay)*dy)/L));q=(ax+t*dx,ay+t*dy);return math.hypot(q[0]-px,q[1]-py),q
def closest(P,Q):
  best=(1e9,None,None)
  for p in P:
    for i in range(len(Q)):
      d,q=segcl(p,Q[i],Q[(i+1)%len(Q)])
      if d<best[0]: best=(d,p,q)
  return best
def pairs(l,th=0.35):
  A=[p for p in l['pieces'] if p['t']=='a']; out=[]
  for i,j in itertools.combinations(range(len(A)),2):
    d,p,q=min(closest(A[i]['v'],A[j]['v']),closest(A[j]['v'],A[i]['v']),key=lambda x:x[0])
    if d<th: out.append({'a':A[i]['a'],'b':A[j]['a'],'d':round(d,2),'m':((p[0]+q[0])/2,(p[1]+q[1])/2)})
  return out
res={}
for pn in range(9,54):
  pg=pdf.pages[pn-1]; txt=pg.extract_text() or ''
  lay='ABC'.index(re.search(r'LAYOUT ([ABC])',txt).group(1))+1
  found=[]; T=txt.upper()
  for d in DISP:
    n=T.count(d)
    found+= [d]*n
  ds=sorted(set(found)); a,b=(ds[0],ds[0]) if len(ds)==1 else ds
  ims=[im for im in pg.images if 300<(im['x1']-im['x0'])<400 and 420<(im['bottom']-im['top'])<500]
  im=ims[0]; x0,y0,w,h=im['x0'],im['top'],im['x1']-im['x0'],im['bottom']-im['top']; s=w/44
  eyes=[c for c in pg.curves if len(c['pts'])==11 and 11<(c['x1']-c['x0'])<18 and 1.6<(c['x1']-c['x0'])/max(.1,c['bottom']-c['top'])<2.1]
  icons=[]
  for c in eyes:
    cx,cy=(c['x0']+c['x1'])/2,(c['top']+c['bottom'])/2
    if any(math.hypot(cx-i['px'],cy-i['py'])<4 for i in icons): continue
    ew=c['x1']-c['x0']; slash=any(len(k['pts'])==9 and ew*.9<(k['x1']-k['x0'])<ew*1.25 and abs((k['x0']+k['x1'])/2-cx)<ew*.3 and abs((k['top']+k['bottom'])/2-cy)<ew*.35 for k in pg.curves)
    icons.append({'px':cx,'py':cy,'u':(cx-x0)/s,'v':(cy-y0)/s,'open':not slash})
  L=[l for l in D['layouts'] if l['v']==lay and {MU[l['mu']]['a'].upper(),MU[l['mu']]['b'].upper()}=={a,b}]
  if len(L)!=1: print('no layout',pn,a,b,lay); continue
  l=L[0]; P=pairs(l,1.6)
  TF=[lambda u,v:(v,u),lambda u,v:(60-v,u),lambda u,v:(v,44-u),lambda u,v:(60-v,44-u)]
  best=None
  for k,f in enumerate(TF):
    pts=[f(ic['u'],ic['v']) for ic in icons]
    C=[[math.hypot(x-p['m'][0],y-p['m'][1]) + (3 if p['d']>0.35 else 0) for p in P] for (x,y) in pts]
    if len(icons)>len(P): continue
    bestp=None
    for perm in itertools.permutations(range(len(P)),len(icons)):
      c=sum(C[i][j] for i,j in enumerate(perm))
      if bestp is None or c<bestp[0]: bestp=(c,perm)
    if bestp is None: bestp=(0,())
    if best is None or bestp[0]<best[0]: best=(bestp[0],k,[(P[j],round(C[i][j],2),icons[i]['open'],[round(v,2) for v in pts[i]]) for i,j in enumerate(bestp[1])])
  res[l['id']]={'page':pn,'pairs':P,'icons':best[2],'tf':best[1],'cost':round(best[0],2)}
  print(pn, a,'|',b, 'ABC'[lay-1], 'icons',len(icons),'open',sum(i['open'] for i in icons),'pairs',len(P),'tf',best[1],'cost',round(best[0],1),'maxd',max([x[1] for x in best[2]] or [0]))
json.dump(res,open('/tmp/ec/work/res.json','w'),default=str)
out={lid:[[ic[0]['a'],ic[0]['b'],1 if ic[2] else 0,ic[3][0],ic[3][1]] for ic in r['icons']] for lid,r in res.items()}
json.dump(out,open('/home/claude/monolith/tools/kdc/terrain-eyes.json','w'),separators=(',',':'))
