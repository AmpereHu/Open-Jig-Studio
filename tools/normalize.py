import json, math
plates=json.load(open('plates_raw.json'))
def simplify(pts,eps=0.04):
 if len(pts)<4:return pts
 # Douglas-Peucker on closed ring: split at farthest from first
 def dp(p):
  if len(p)<3:return p
  a,b=p[0],p[-1]; dmax=0;idx=0
  for i in range(1,len(p)-1):
   # distance point-line
   num=abs((b[1]-a[1])*p[i][0]-(b[0]-a[0])*p[i][1]+b[0]*a[1]-b[1]*a[0]); den=math.hypot(b[1]-a[1],b[0]-a[0]) or 1
   d=num/den
   if d>dmax:dmax,idx=d,i
  if dmax>eps:return dp(p[:idx+1])[:-1]+dp(p[idx:])
  return [a,b]
 # remove closing duplicate
 if pts[0]==pts[-1]:pts=pts[:-1]
 far=max(range(len(pts)),key=lambda i:math.dist(pts[0],pts[i]))
 ring=dp(pts[:far+1])[:-1]+dp(pts[far:]+[pts[0]])[:-1]
 return ring
out=[]
for p in plates:
 loops=p['loops']
 if p['id']==20:
  # two separate plates; assign circles by nearest loop bbox center x
  for j,l in enumerate(sorted(loops,key=lambda l:l['bbox'][0])):
   cx=(l['bbox'][0]+l['bbox'][2])/2;cy=(l['bbox'][1]+l['bbox'][3])/2
   holes=[c for c in p['circles'] if l['bbox'][0]-2<=c['x']<=l['bbox'][2]+2]
   out.append({'id':f"20{'AB'[j]}",'outline':simplify([[x-cx,y-cy] for x,y in l['poly']]),'slots':[],
     'holes':[[round(c['x']-cx,3),round(c['y']-cy,3),c['r']] for c in holes],
     'w':round(l['w'],2),'h':round(l['h'],2),'area':round(l['area'])})
  continue
 outer=loops[0];cx=(outer['bbox'][0]+outer['bbox'][2])/2;cy=(outer['bbox'][1]+outer['bbox'][3])/2
 slots=[simplify([[x-cx,y-cy] for x,y in l['poly']]) for l in loops[1:] if l['segs']>1]
 curves=[[[round(x-cx,3),round(y-cy,3)] for x,y in l['poly']] for l in loops[1:] if l['segs']==1]
 out.append({'id':str(p['id']),'outline':simplify([[x-cx,y-cy] for x,y in outer['poly']]),'slots':slots,'curves':curves,
   'holes':[[round(c['x']-cx,3),round(c['y']-cy,3),c['r']] for c in p['circles']],
   'w':round(outer['w'],2),'h':round(outer['h'],2),'area':round(outer['area'])})
for o in out:
 o['outline']=[[round(x,3),round(y,3)] for x,y in o['outline']]
 o['slots']=[[[round(x,3),round(y,3)] for x,y in s] for s in o['slots']]
json.dump(out,open('plates.json','w'),separators=(',',':'))
print(len(out),'plates')
for o in out:print(o['id'],o['w'],o['h'],'holes',len(o['holes']),'slots',len(o['slots']),'pts',len(o['outline']))
import os;print('bytes',os.path.getsize('plates.json'))
