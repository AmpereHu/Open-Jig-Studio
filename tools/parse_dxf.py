# DXF plate parser. Usage (from tools/): python3 extract.py <source.dxf>
#   extract.py runs this file's parsing part, then writes plates_raw.json;
#   python3 normalize.py -> plates.json; copy it to ../data/plates.json and run build_plates.py.
import math, collections, json, sys
if len(sys.argv)<2: sys.exit('usage: python3 extract.py <source.dxf>')
lines=open(sys.argv[1],errors='ignore').read().splitlines()
pairs=[(lines[i].strip(),lines[i+1].strip()) for i in range(0,len(lines)-1,2)]
ents=[];cur=None;inn=False
for c,v in pairs:
 if c=='2' and v=='ENTITIES': inn=True;continue
 if not inn:continue
 if c=='0' and v=='ENDSEC':break
 if c=='0':
  if cur:ents.append(cur)
  cur={'type':v}
 elif cur is not None:cur.setdefault(c,[]).append(v)
if cur:ents.append(cur)

def sample(e,n=24):
 x,y=float(e['10'][0]),float(e['20'][0])
 if e['type']=='LINE':
  x2,y2=float(e['11'][0]),float(e['21'][0]); return [(x,y),(x2,y2)]
 if e['type']=='CIRCLE':
  r=float(e['40'][0]); return [(x+r*math.cos(2*math.pi*k/n),y+r*math.sin(2*math.pi*k/n)) for k in range(n)]
 if e['type']=='ARC':
  r=float(e['40'][0]);a1=float(e['50'][0]);a2=float(e['51'][0])
  if a2<a1:a2+=360
  m=max(2,min(64,int(abs(a2-a1)/5)+1))
  return [(x+r*math.cos(math.radians(a1+(a2-a1)*k/m)),y+r*math.sin(math.radians(a1+(a2-a1)*k/m))) for k in range(m+1)]
 return []
for e in ents:
 pts=sample(e);e['_pts']=pts;e['_bbox']=(min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts))
# cluster by y-interval overlap with tolerance gap
for gap in [0,1,2,3,5]:
 items=sorted(ents,key=lambda e:e['_bbox'][1]);clusters=[];cur=[];maxy=-1e9
 for e in items:
  if cur and e['_bbox'][1]>maxy+gap:
   clusters.append(cur);cur=[];maxy=-1e9
  cur.append(e);maxy=max(maxy,e['_bbox'][3])
 if cur:clusters.append(cur)
 print('gap',gap,'clusters',len(clusters),[len(c) for c in clusters])
# detailed gap=2
gap=2;items=sorted(ents,key=lambda e:e['_bbox'][1]);clusters=[];cur=[];maxy=-1e9
for e in items:
 if cur and e['_bbox'][1]>maxy+gap:
  clusters.append(cur);cur=[];maxy=-1e9
 cur.append(e);maxy=max(maxy,e['_bbox'][3])
if cur:clusters.append(cur)
for i,c in enumerate(reversed(clusters),1):
 bb=(min(e['_bbox'][0] for e in c),min(e['_bbox'][1] for e in c),max(e['_bbox'][2] for e in c),max(e['_bbox'][3] for e in c))
 print(i,'y',round(bb[1],2),round(bb[3],2),'w',round(bb[2]-bb[0],2),'h',round(bb[3]-bb[1],2),'n',len(c),collections.Counter(e['type'] for e in c))
