
# Build a routable ski graph from the v7 trails + lifts. Runs are directed downhill, lifts uphill.
import json, math, re, collections, numpy as np
from shapely.geometry import LineString, Point
W='/workspace/bogus-v4-work/'; D='/workspace/bogus-basin-3d-ski/public/data/'
R=6378137.0; K=math.cos(math.radians(43.765))
dem=np.load(W+'snow_dem.npy'); G=json.load(open(W+'snow_grid.json')); x0,y0,x1,y1=G['merc_bounds']
gh,gw=dem.shape
def to_g(lon,lat): return (math.radians(lon)*R*K, R*math.log(math.tan(math.pi/4+math.radians(lat)/2))*K)
def to_ll(x,y): return (math.degrees(x/K/R), math.degrees(2*math.atan(math.exp(y/K/R))-math.pi/2))
def elev(x,y):
    mx,my=x/K,y/K; c=(mx-x0)/(x1-x0)*gw; r=(y1-my)/(y1-y0)*gh
    if 0<=c<gw-1 and 0<=r<gh-1: return float(dem[int(r),int(c)])
    return float('nan')
trails=json.load(open(D+'bogus-trails.geojson')); lifts=json.load(open(D+'bogus-lifts.geojson')); pois=json.load(open(D+'bogus-pois.geojson'))
CAT=re.compile(r'cat ?track|catwalk|traverse|road|access|cut ?off|connector|crossover|way down|creek trail|highway|to superior|loop|sunshine|cabin', re.I)
GROUP={'novice':'green','easy':'green','intermediate':'blue','advanced':'black','expert':'double','freeride':'park'}
lines=[]
for f in trails['features']:
    p=f['properties']; g=f['geometry']
    if p.get('type')!='downhill' or g['type']!='LineString': continue   # nordic, snowshoe, skitour, polygons never routed
    xy=[to_g(*c[:2]) for c in g['coordinates']]
    lines.append({'kind':'run','name':p.get('name') or '','diff':p.get('difficulty'),'g':LineString(xy),'cat':bool(CAT.search(p.get('name') or ''))})
NR=len(lines)
liftrows=[]
for f in lifts['features']:
    p=f['properties']; g=f['geometry']
    if g['type']!='LineString' or (p.get('name') or '').startswith('Tubing'): continue
    c=g['coordinates']; a,b=c[0],c[-1]
    if (a[2] if len(a)>2 else 0) > (b[2] if len(b)>2 else 0): c=c[::-1]
    xy=[to_g(*q[:2]) for q in c]
    lines.append({'kind':'lift','name':p['name'],'type':p['type'],'g':LineString(xy),'dur':p.get('duration_min'),'len':p.get('length_m')})
# ---- split points: endpoints + places where another run's endpoint lands on a line (v7 snapped topology)
TOL=4.0
splits=collections.defaultdict(set)
for i,l in enumerate(lines):
    splits[i].update([0.0, l['g'].length])
for i,l in enumerate(lines[:NR]):
    for end in (l['g'].coords[0], l['g'].coords[-1]):
        P=Point(end)
        for j,m in enumerate(lines[:NR]):
            if j==i: continue
            d=m['g'].distance(P)
            if d<=TOL: splits[j].add(m['g'].project(P))
# ---- lift terminals: connect to the run network (transfer edges), never invent long links
transfers=[]  # (pointA_xy, pointB_xy, kind)
TERM=60.0
term_pts=[]
for i,l in enumerate(lines[NR:], start=NR):
    for which,pt in (('bottom',l['g'].coords[0]),('top',l['g'].coords[-1])):
        P=Point(pt); cand=[]
        for j,m in enumerate(lines[:NR]):
            d=m['g'].distance(P)
            if d<=TERM: cand.append((d,j))
        cand.sort()
        used=0
        for d,j in cand:
            m=lines[j]['g']; s=m.project(P)
            # prefer the run's endpoint if it is close to the projection (runs that start/end at the terminal)
            for e in (0.0, m.length):
                q=m.interpolate(e)
                if q.distance(P)<=TERM and abs(e-s)<25: s=e
            splits[j].add(s); q=m.interpolate(s)
            transfers.append((pt,(q.x,q.y),which,lines[i]['name'],d)); used+=1
            if used>=6: break
        term_pts.append((i,which,pt,len(cand)))
# lodges
LODGES=[f for f in pois['features'] if 'Lodge' in f['properties']['name'] and f['properties'].get('kind')!='peak']
lodge_nodes=[]
for f in LODGES:
    pt=to_g(*f['geometry']['coordinates'][:2]); P=Point(pt); cand=sorted((lines[j]['g'].distance(P),j) for j in range(NR))
    k=0
    for d,j in cand:
        if d>160 or k>=4: break
        m=lines[j]['g']; s=m.project(P); splits[j].add(s); q=m.interpolate(s)
        transfers.append((pt,(q.x,q.y),'lodge',f['properties']['name'],d)); k+=1
    lodge_nodes.append((f['properties']['name'],pt))
# ---- nodes = clustered split points
pts=[]; owner=[]
for i,l in enumerate(lines):
    for s in sorted(splits[i]):
        q=l['g'].interpolate(s); pts.append((q.x,q.y)); owner.append((i,s))
for a,b,*_ in transfers: pts.append(a); pts.append(b)
for n,pt in lodge_nodes: pts.append(pt)
P=np.array(pts)
from scipy.spatial import cKDTree
kd=cKDTree(P); par=list(range(len(P)))
def fnd(i):
    while par[i]!=i: par[i]=par[par[i]]; i=par[i]
    return i
for i,j in kd.query_pairs(TOL): par[fnd(i)]=fnd(j)
roots={}; nodes=[]
def node_of(idx):
    r=fnd(idx)
    if r not in roots:
        roots[r]=len(nodes); members=[k for k in range(len(P)) if False]
        nodes.append(P[r].tolist())
    return roots[r]
idx_of={}
for k in range(len(P)): idx_of[k]=node_of(k)
# recompute node coords as mean of members
acc=collections.defaultdict(list)
for k,n in idx_of.items(): acc[n].append(P[k])
nodes=[np.mean(acc[n],axis=0).tolist() for n in range(len(nodes))]
def nearest_node(pt):
    d,k=kd.query(pt); return idx_of[k]
edges=[]
SPEED={'green':6.0,'blue':7.0,'black':7.0,'double':6.0,'park':5.0}
def ll_coords(geom, a, b):
    from shapely.ops import substring
    seg=substring(geom,a,b); return [[round(v,6) for v in to_ll(x,y)] for x,y in seg.coords]
flatpairs=0
k=0
for i,l in enumerate(lines):
    ss=sorted(splits[i])
    for a,b in zip(ss[:-1],ss[1:]):
        if b-a<0.5: continue
        qa=l['g'].interpolate(a); qb=l['g'].interpolate(b)
        na=nearest_node((qa.x,qa.y)); nb=nearest_node((qb.x,qb.y))
        if na==nb: continue
        L=b-a; coords=ll_coords(l['g'],a,b)
        if l['kind']=='lift':
            dur=float(l['dur'])*60 if l.get('dur') else (L/(1.0 if l['type']=='magic_carpet' else (5.0 if 'Express' in l['name'] else 2.3)))
            frac=L/l['g'].length
            edges.append({'a':na,'b':nb,'k':'lift','n':l['name'],'len':round(L),'t':round(dur*frac+(90 if a==0 else 0)),'c':coords})
            continue
        ea,eb=elev(qa.x,qa.y),elev(qb.x,qb.y)
        grp=GROUP.get(l['diff'],'blue'); v=5.0 if l['cat'] else SPEED[grp]
        t=round(L/v)
        e={'k':'run','n':l['name'],'g':grp,'cat':l['cat'],'len':round(L),'t':t}
        if not (math.isnan(ea) or math.isnan(eb)) and abs(ea-eb)<=3.0:
            # flat traverse: skiable both ways (skating), mark as flat
            edges.append({**e,'a':na,'b':nb,'c':coords,'flat':1}); edges.append({**e,'a':nb,'b':na,'c':coords[::-1],'flat':1}); flatpairs+=1
        elif not math.isnan(ea) and not math.isnan(eb) and eb>ea:
            edges.append({**e,'a':nb,'b':na,'c':coords[::-1]})
        else:
            edges.append({**e,'a':na,'b':nb,'c':coords})
nt=0
for a,b,which,name,d in transfers:
    na=nearest_node(a); nb=nearest_node(b)
    if na==nb: continue
    t=round(d/1.2)+5
    kind='walk'
    if which=='bottom':   # skier at run node walks/skates to the lift loading point
        edges.append({'a':nb,'b':na,'k':kind,'n':name,'len':round(d),'t':t,'c':[list(map(lambda v: round(v,6),to_ll(*b))),list(map(lambda v: round(v,6),to_ll(*a)))]})
    elif which=='top':    # unload and slide to the run
        edges.append({'a':na,'b':nb,'k':kind,'n':name,'len':round(d),'t':t,'c':[list(map(lambda v: round(v,6),to_ll(*a))),list(map(lambda v: round(v,6),to_ll(*b)))]})
    else:                 # lodge, both ways
        ca=list(map(lambda v: round(v,6),to_ll(*a))); cb=list(map(lambda v: round(v,6),to_ll(*b)))
        edges.append({'a':na,'b':nb,'k':kind,'n':name,'len':round(d),'t':t,'c':[ca,cb]}); edges.append({'a':nb,'b':na,'k':kind,'n':name,'len':round(d),'t':t,'c':[cb,ca]})
    nt+=1
# ---- gap analysis
out_deg=collections.Counter(e['a'] for e in edges); in_deg=collections.Counter(e['b'] for e in edges)
lift_bottoms={e['a'] for e in edges if e['k']=='lift'}; lift_tops={e['b'] for e in edges if e['k']=='lift'}
lodge_ids={nearest_node(pt):n for n,pt in lodge_nodes}
adj=collections.defaultdict(list)
for e in edges: adj[e['a']].append(e['b'])
def reach(s):
    seen={s}; st=[s]
    while st:
        u=st.pop()
        for v in adj[u]:
            if v not in seen: seen.add(v); st.append(v)
    return seen
gaps=[]
for n in range(len(nodes)):
    if out_deg[n]==0 and in_deg[n]>0:
        r=reach(n)
        names=sorted({e['n'] for e in edges if e['b']==n})
        lon,lat=to_ll(*nodes[n])
        gaps.append({'type':'dead-end (no way on)','at':[round(lon,5),round(lat,5)],'runs':names})
for e in edges:
    pass
# lifts whose top cannot reach any lift bottom
liftnames={}
for e in edges:
    if e['k']=='lift': liftnames[e['n']]=(e['a'],e['b'])
lift_report={}
for n,(a,b) in liftnames.items():
    r=reach(b); lift_report[n]={'top_reaches_lift_bottoms':sorted({m for m,(aa,bb) in liftnames.items() if aa in r}), 'top_links':sum(1 for e in edges if e['a']==b and e['k']!='lift')}
for i,which,pt,nc in term_pts:
    if nc==0: lon,lat=to_ll(*pt); gaps.append({'type':'lift %s with no run within %d m'%(which,TERM),'lift':lines[i]['name'],'at':[round(lon,5),round(lat,5)]})
# crossings without a shared node (reported, not connected)
cross=0
for i in range(NR):
    for j in range(i+1,NR):
        it=lines[i]['g'].intersection(lines[j]['g'])
        if it.is_empty: continue
        ps=[it] if it.geom_type=='Point' else [g for g in getattr(it,'geoms',[]) if g.geom_type=='Point']
        for q in ps:
            n1=nearest_node((q.x,q.y)); 
            if math.dist(nodes[n1],(q.x,q.y))>TOL: cross+=1
nodes_ll=[[round(v,6) for v in to_ll(*xy)]+[round(elev(*xy),1) if not math.isnan(elev(*xy)) else None] for xy in nodes]
graph={'nodes':nodes_ll,'edges':edges,'lodges':{n:nearest_node(pt) for n,pt in lodge_nodes},
       'meta':{'source':'OSM trails/lifts (v7 cleaned topology) + USGS 3DEP 1 m lidar for direction','terminal_link_m':TERM,'junction_tol_m':TOL}}
json.dump(graph, open(D+'bogus-graph.json','w'), separators=(',',':'))
rep={'nodes':len(nodes),'edges':len(edges),'run_pieces':sum(1 for e in edges if e['k']=='run'),'lift_edges':sum(1 for e in edges if e['k']=='lift'),'transfers':nt,'flat_two_way_pieces':flatpairs,'crossings_without_node':cross,'gaps':gaps,'lifts':lift_report}
json.dump(rep, open('/workspace/bogus-ski-qa/v8-graph-report.json','w'), indent=1)
print(json.dumps({k:v for k,v in rep.items() if k not in ('gaps','lifts')})); print(len(gaps),'gaps'); 
for g in gaps[:40]: print(g)
for n,v in lift_report.items(): print(n, v)
