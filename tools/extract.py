import math, collections, json
exec(open('parse_dxf.py').read().split("# cluster")[0])
# dedupe
seen=set(); uniq=[]
for e in ents:
 if e['type']=='CIRCLE': k=('C',round(float(e['10'][0]),4),round(float(e['20'][0]),4),round(float(e['40'][0]),4))
 else:
  a=tuple(round(v,4) for v in e['_pts'][0]); b=tuple(round(v,4) for v in e['_pts'][-1])
  k=(e['type'],tuple(sorted([a,b])),round(float(e['40'][0]),4) if e['type']=='ARC' else None,
     round(float(e['10'][0]),4) if e['type']=='ARC' else None, round(float(e['20'][0]),4) if e['type']=='ARC' else None)
 if k in seen: continue
 seen.add(k); uniq.append(e)
ents=uniq
print('deduped',len(ents),collections.Counter(e['type'] for e in ents))
items=sorted(ents,key=lambda e:e['_bbox'][1]);clusters=[];cur=[];maxy=-1e9
for e in items:
 if cur and e['_bbox'][1]>maxy+2:clusters.append(cur);cur=[];maxy=-1e9
 cur.append(e);maxy=max(maxy,e['_bbox'][3])
if cur:clusters.append(cur)
clusters=list(reversed(clusters))

def key(p): return (round(p[0],3),round(p[1],3))
def components(segs):
 parent=list(range(len(segs)))
 def find(a):
  while parent[a]!=a: parent[a]=parent[parent[a]];a=parent[a]
  return a
 mp={}
 for i,e in enumerate(segs):
  for p in (e['_pts'][0],e['_pts'][-1]):
   k=key(p)
   if k in mp:
    a,b=find(i),find(mp[k])
    if a!=b:parent[b]=a
   else:mp[k]=i
 comps=collections.defaultdict(list)
 for i in range(len(segs)):comps[find(i)].append(segs[i])
 return list(comps.values())

def chain(segs):
 # adjacency node -> [(segidx, othernode, pts oriented from node)]
 adj=collections.defaultdict(list)
 for i,e in enumerate(segs):
  a,b=key(e['_pts'][0]),key(e['_pts'][-1])
  adj[a].append((i,b,e['_pts'])); adj[b].append((i,a,list(reversed(e['_pts']))))
 used=set(); start=key(segs[0]['_pts'][0]); node=start; poly=[]
 for _ in range(len(segs)+2):
  nxt=None
  for cand in adj[node]:
   if cand[0] not in used: nxt=cand;break
  if nxt is None: break
  i,other,pts=nxt; used.add(i)
  if not poly: poly.extend(pts)
  else: poly.extend(pts[1:])
  node=other
  if node==start and len(used)>=len(segs): break
 return poly, len(used), len(segs)

def area(poly):
 return abs(sum(poly[i][0]*poly[(i+1)%len(poly)][1]-poly[(i+1)%len(poly)][0]*poly[i][1] for i in range(len(poly)))/2) if len(poly)>2 else 0
def bbox(pts): return [min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts)]

plates=[]
for ci,c in enumerate(clusters,1):
 segs=[e for e in c if e['type']!='CIRCLE' and math.dist(e['_pts'][0],e['_pts'][-1])>0.05]
 circles=[e for e in c if e['type']=='CIRCLE']
 # connect open endpoints across components with virtual line segments (greedy nearest)
 for _ in range(20):
  deg=collections.Counter()
  for e in segs:
   deg[key(e['_pts'][0])]+=1;deg[key(e['_pts'][-1])]+=1
  open_nodes=[k for k,v in deg.items() if v==1]
  if len(open_nodes)<2: break
  pairs=sorted((math.dist(a,b),a,b) for i,a in enumerate(open_nodes) for b in open_nodes[i+1:])
  d,a,b=pairs[0]
  if d>8: break
  segs.append({'type':'LINE','_pts':[a,b],'_bbox':bbox([a,b]),'virtual':True})
 comps=components(segs)
 loops=[]
 for comp in comps:
  poly,used,total=chain(comp)
  if len(poly)<3: continue
  bb=bbox(poly); loops.append({'poly':poly,'bbox':bb,'area':area(poly),'segs':total,'used':used,'w':bb[2]-bb[0],'h':bb[3]-bb[1]})
 loops.sort(key=lambda l:-l['area'])
 print(ci,'loops',[(round(l['w'],1),round(l['h'],1),round(l['area']),l['used'],l['segs']) for l in loops],'circles',len(circles))
 plates.append({'id':ci,'loops':loops,'circles':[{'x':float(e['10'][0]),'y':float(e['20'][0]),'r':float(e['40'][0])} for e in circles]})
json.dump(plates,open('plates_raw.json','w'))
