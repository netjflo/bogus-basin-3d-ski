
import json, math, re, copy, collections, numpy as np
from shapely.geometry import LineString, Point, mapping
from shapely.ops import unary_union
from shapely.strtree import STRtree
from scipy.ndimage import median_filter, map_coordinates, gaussian_filter1d
W='/workspace/bogus-v4-work/'; D='/workspace/bogus-basin-3d-ski/public/data/'
R=6378137.0; K=math.cos(math.radians(43.765))
import os
if not os.path.exists(W+'trails_v6.geojson'):
    json.dump(json.load(open(D+'bogus-trails.geojson')), open(W+'trails_v6.geojson','w'))
src=json.load(open(W+'trails_v6.geojson'))
def to_g(ll):  # lon/lat -> ground metres (mercator * K)
    ll=np.asarray(ll)[:,:2]
    return np.c_[np.radians(ll[:,0])*R*K, R*np.log(np.tan(np.pi/4+np.radians(ll[:,1])/2))*K]
def to_ll(xy):
    return np.c_[np.degrees(xy[:,0]/K/R), np.degrees(2*np.arctan(np.exp(xy[:,1]/K/R))-np.pi/2)]
def L_of(xy): return float(np.hypot(*np.diff(xy,axis=0).T).sum()) if len(xy)>1 else 0.0
def resample(xy, step):
    seg=np.hypot(*np.diff(xy,axis=0).T); s=np.r_[0,np.cumsum(seg)]
    if s[-1]<1e-6: return xy[:1].repeat(2,0)
    n=max(2,int(round(s[-1]/step))+1); t=np.linspace(0,s[-1],n)
    return np.c_[np.interp(t,s,xy[:,0]), np.interp(t,s,xy[:,1])]
def dedup(xy):
    keep=[0]
    for i in range(1,len(xy)):
        if np.hypot(*(xy[i]-xy[keep[-1]]))>0.3: keep.append(i)
    if keep[-1]!=len(xy)-1 and len(keep)>1: keep[-1]=len(xy)-1
    return xy[keep]
def tangent(xy, end, dist=12.0):
    # unit direction pointing OUT of the line at the given end ('s' or 'e')
    p=xy if end=='e' else xy[::-1]
    acc=0; i=len(p)-1
    while i>0 and acc<dist: acc+=np.hypot(*(p[i]-p[i-1])); i-=1
    v=p[-1]-p[i]; n=np.linalg.norm(v); return v/n if n>1e-9 else np.array([1.0,0])
stats=collections.Counter()
CAT=re.compile(r'cat ?track|catwalk|traverse|road|access|cut ?off|connector|crossover|way down|ridge trail|creek trail|run-?out', re.I)
BOWL=re.compile(r'bowl|face|glade|chute|meadow|park|triangle', re.I)
feats=src['features']
lines=[]; others=[]
for f in feats:
    p=f['properties']; g=f['geometry']
    if p.get('type')=='downhill' and g['type']=='LineString' and len(g['coordinates'])>=2:
        lines.append({'p':copy.deepcopy(p),'xy':dedup(to_g(g['coordinates']))})
    else: others.append(f)
n0=len(lines)
# --- B. zig-zags / micro-wiggles: remove sharp reversals on short legs, light simplify
def dezig(xy):
    changed=True; cnt=0
    while changed and len(xy)>3:
        changed=False
        for i in range(1,len(xy)-1):
            a=xy[i]-xy[i-1]; b=xy[i+1]-xy[i]; la=np.linalg.norm(a); lb=np.linalg.norm(b)
            if la<1e-6 or lb<1e-6: continue
            ang=math.degrees(math.acos(np.clip(a@b/la/lb,-1,1)))
            if ang>100 and min(la,lb)<15:
                xy=np.delete(xy,i,0); changed=True; cnt+=1; break
    return xy, cnt
for l in lines:
    xy=np.asarray(LineString(l['xy']).simplify(0.8, preserve_topology=False).coords)
    xy,c=dezig(xy); stats['zigzag vertices removed']+=c; l['xy']=xy
# --- C. duplicates / overlaps
def near_frac(a, b, tol=5.0):
    pts=resample(a,5.0); B=LineString(b)
    return np.mean([B.distance(Point(q))<=tol for q in pts])
drop=set()
order=sorted(range(len(lines)), key=lambda i: L_of(lines[i]['xy']))
geoms=[LineString(l['xy']) for l in lines]; tree=STRtree(geoms)
for i in order:
    if i in drop: continue
    for j in tree.query(geoms[i].buffer(6)):
        j=int(j)
        if j==i or j in drop or L_of(lines[j]['xy'])<L_of(lines[i]['xy']): continue
        ni=(lines[i]['p'].get('name') or ''); nj=(lines[j]['p'].get('name') or '')
        if (ni==nj or not ni) and near_frac(lines[i]['xy'], lines[j]['xy'])>=0.85:
            drop.add(i); stats['duplicate/overlapping segments removed']+=1; break
lines=[l for k,l in enumerate(lines) if k not in drop]
# --- D. overshoots + spurs
def ends_free(idx, end, tol=12.0):
    p=lines[idx]['xy'][-1 if end=='e' else 0]
    return all(LineString(l['xy']).distance(Point(p))>tol for k,l in enumerate(lines) if k!=idx)
for i,l in enumerate(lines):
    for end in ('s','e'):
        xy=l['xy']; Ls=L_of(xy)
        if Ls<40: continue
        G=LineString(xy)
        for k,o in enumerate(lines):
            if k==i: continue
            inter=G.intersection(LineString(o['xy']))
            if inter.is_empty: continue
            pts=[inter] if inter.geom_type=='Point' else [g for g in getattr(inter,'geoms',[]) if g.geom_type=='Point']
            for q in pts:
                s=G.project(q); tail = Ls-s if end=='e' else s
                if 0.5<tail<=12:
                    # trim the dangling overshoot past the crossing
                    sub = (0, s) if end=='e' else (s, Ls)
                    t=np.linspace(sub[0],sub[1],max(2,int((sub[1]-sub[0])/2)+1))
                    l['xy']=np.array([G.interpolate(v).coords[0] for v in t]); stats['overshoots trimmed']+=1
                    G=LineString(l['xy']); Ls=L_of(l['xy']); break
keep=[]
for i,l in enumerate(lines):
    Ls=L_of(l['xy']); nm=l['p'].get('name') or ''
    if Ls<15 or (not nm and Ls<35 and (ends_free(i,'s') or ends_free(i,'e'))):
        stats['tiny spurs removed']+=1; continue
    keep.append(l)
lines=keep
# --- E. endpoint snapping: clusters of endpoints -> shared node, else T onto nearest line
EP=[(i,e) for i in range(len(lines)) for e in ('s','e')]
pos={k:(lines[k[0]]['xy'][0] if k[1]=='s' else lines[k[0]]['xy'][-1]) for k in EP}
par={k:k for k in EP}
def fnd(k):
    while par[k]!=k: par[k]=par[par[k]]; k=par[k]
    return k
for a in range(len(EP)):
    for b in range(a+1,len(EP)):
        ka,kb=EP[a],EP[b]
        if ka[0]==kb[0]: continue
        if np.hypot(*(pos[ka]-pos[kb]))<=10: par[fnd(ka)]=fnd(kb)
clusters=collections.defaultdict(list)
for k in EP: clusters[fnd(k)].append(k)
target={}; kind={}
for c in clusters.values():
    if len(c)>1:
        m=np.mean([pos[k] for k in c],axis=0)
        for k in c:
            target[k]=m; kind[k]='node'
        if max(np.hypot(*(pos[k]-m)) for k in c)>0.3: stats['endpoint clusters snapped to a shared node']+=1
geoms=[LineString(l['xy']) for l in lines]
for k in EP:
    if k in kind: continue
    p=pos[k]; best=None
    for j,g in enumerate(geoms):
        if j==k[0]: continue
        d=g.distance(Point(p))
        if d<=12 and (best is None or d<best[0]): best=(d,j)
    if best:
        q=np.array(geoms[best[1]].interpolate(geoms[best[1]].project(Point(p))).coords[0])
        target[k]=q; kind[k]=('T',best[1])
        if best[0]>0.3: stats['T-junction ends snapped onto host run']+=1
def move_end(xy, end, delta, fall=40.0):
    if np.hypot(*delta)<1e-6: return xy
    p=xy if end=='e' else xy[::-1]
    s=np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))]; s=s[-1]-s
    fl=min(fall, 0.45*s[0]) if s[0]>0 else 1
    t=np.clip(1-s/fl,0,1); w=t*t*(3-2*t)
    p=p+w[:,None]*delta[None,:]
    return p if end=='e' else p[::-1]
for (i,e),q in target.items():
    xy=lines[i]['xy']; cur=xy[-1] if e=='e' else xy[0]
    lines[i]['xy']=move_end(resample(xy,3.0), e, q-cur)
    lines[i].setdefault('ends',{})[e]=kind[(i,e)]
# --- F. merge same-name chains through nodes of degree 2
def endpt(l,e): return l['xy'][-1] if e=='e' else l['xy'][0]
merged=True
while merged:
    merged=False
    for i in range(len(lines)):
        nm=lines[i]['p'].get('name') or ''
        if not nm: continue
        for e in ('s','e'):
            P=endpt(lines[i],e)
            touching=[(j,f) for j in range(len(lines)) for f in ('s','e') if not (j==i and f==e) and np.hypot(*(endpt(lines[j],f)-P))<0.5]
            same=[(j,f) for j,f in touching if j!=i and (lines[j]['p'].get('name') or '')==nm]
            if len(same)==1:
                j,f=same[0]
                a=lines[i]['xy'] if e=='e' else lines[i]['xy'][::-1]
                b=lines[j]['xy'] if f=='s' else lines[j]['xy'][::-1]
                ta=tangent(a,'e'); tb=-tangent(b,'s')
                if ta@tb < math.cos(math.radians(70)): continue   # not a continuation
                new=np.vstack([a,b[1:]])
                pi,pj=lines[i]['p'],lines[j]['p']
                Li,Lj=pi.get('length_m',0) or 0, pj.get('length_m',0) or 0
                p=copy.deepcopy(pi if Li>=Lj else pj)
                p['length_m']=Li+Lj; p['length_mi']=round((Li+Lj)/1609.34,2)
                for kk,fn in (('top_elev_ft',max),('start_elev_m',max)):
                    if pi.get(kk) is not None and pj.get(kk) is not None: p[kk]=fn(pi[kk],pj[kk])
                for kk,fn in (('bottom_elev_ft',min),('end_elev_m',min)):
                    if pi.get(kk) is not None and pj.get(kk) is not None: p[kk]=fn(pi[kk],pj[kk])
                if p.get('top_elev_ft') is not None and p.get('bottom_elev_ft') is not None: p['vertical_ft']=round(p['top_elev_ft']-p['bottom_elev_ft'])
                if pi.get('max_slope_deg') is not None and pj.get('max_slope_deg') is not None: p['max_slope_deg']=max(pi['max_slope_deg'],pj['max_slope_deg'])
                for kk in ('avg_slope_deg','avg_path_grade_deg'):
                    if pi.get(kk) is not None and pj.get(kk) is not None and Li+Lj>0: p[kk]=round((pi[kk]*Li+pj[kk]*Lj)/(Li+Lj),1)
                ends={'s':lines[i].get('ends',{}).get('s' if e=='e' else 'e'), 'e':lines[j].get('ends',{}).get('e' if f=='s' else 's')}
                lines[i]={'p':p,'xy':new,'ends':ends}; del lines[j]
                stats['same-name segments merged into continuous runs']+=1; merged=True; break
        if merged: break
# --- G. smooth (Chaikin, endpoints fixed) -> resample 3 m
def chaikin(xy, it=3):
    for _ in range(it):
        if len(xy)<3: break
        q=0.75*xy[:-1]+0.25*xy[1:]; r=0.25*xy[:-1]+0.75*xy[1:]
        mid=np.empty((2*(len(xy)-1),2)); mid[0::2]=q; mid[1::2]=r
        xy=np.vstack([xy[0], mid[1:-1], xy[-1]])
    return xy
from scipy.ndimage import gaussian_filter1d
def gsmooth(xy, sigma_m=24.0, step=3.0):
    xy=resample(xy,step)
    if len(xy)<5: return xy
    sg=sigma_m/step
    sm=np.c_[gaussian_filter1d(xy[:,0],sg,mode='nearest'), gaussian_filter1d(xy[:,1],sg,mode='nearest')]
    s=np.r_[0,np.cumsum(np.hypot(*np.diff(xy,axis=0).T))]; d=np.minimum(s, s[-1]-s)
    t=np.clip(d/(2.5*sigma_m),0,1); w=(t*t*(3-2*t))[:,None]   # pin the ends so junctions stay put
    return (1-w)*xy+w*sm
for l in lines:
    l['xy']=resample(chaikin(gsmooth(l['xy']),2),3.0)
# --- H. T-junction fillets: bend the last stretch so it merges into the host direction, then land exactly on host
geoms=[LineString(l['xy']) for l in lines]
names=[l['p'].get('name') for l in lines]
def host_index(i, P):
    best=None
    for j,g in enumerate(geoms):
        if j==i: continue
        d=g.distance(Point(P))
        if d<=14 and (best is None or d<best[0]): best=(d,j)
    return best[1] if best else None
fillets=0
for i,l in enumerate(lines):
    for e in ('s','e'):
        if not (isinstance(l.get('ends',{}).get(e),tuple)): continue
        xy=l['xy'] if e=='e' else l['xy'][::-1]
        P=xy[-1]; j=host_index(i,P)
        if j is None: continue
        g=geoms[j]; s=g.project(Point(P)); P2=np.array(g.interpolate(s).coords[0])
        a=np.array(g.interpolate(max(0,s-6)).coords[0]); b=np.array(g.interpolate(min(g.length,s+6)).coords[0])
        t=b-a; t/=np.linalg.norm(t)+1e-9
        Ls=L_of(xy); f=min(30.0, 0.35*Ls)
        if f<6: continue
        acc=0; k=len(xy)-1
        while k>0 and acc<f: acc+=np.hypot(*(xy[k]-xy[k-1])); k-=1
        Q=xy[k]; tq=xy[k]-xy[max(0,k-2)]; tq/=np.linalg.norm(tq)+1e-9
        chord=P2-Q; dl=np.linalg.norm(chord)
        if dl<1: continue
        th=t if t@chord>=0 else -t
        tm=0.5*th+0.5*chord/dl; tm/=np.linalg.norm(tm)
        B0,B1,B2,B3=Q,Q+tq*dl/3,P2-tm*dl/3,P2
        u=np.linspace(0,1,max(4,int(dl/3)+1))[:,None]
        bez=(1-u)**3*B0+3*(1-u)**2*u*B1+3*(1-u)*u**2*B2+u**3*B3
        xy=np.vstack([xy[:k],bez])
        l['xy']=xy if e=='e' else xy[::-1]; fillets+=1
stats['T-junction fillets (tangential merges)']=fillets
json.dump({'lines':[{'p':l['p'],'xy':l['xy'].tolist(),'ends':{k:(v if isinstance(v,str) or v is None else 'T') for k,v in l.get('ends',{}).items()}} for l in lines], 'others':others, 'stats':dict(stats), 'n0':n0}, open(W+'topo_out.json','w'))
print(n0,'->',len(lines),'downhill lines'); print(json.dumps(dict(stats),indent=1))
