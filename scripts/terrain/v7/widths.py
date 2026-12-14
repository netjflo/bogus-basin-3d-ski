
import json, math, re, numpy as np
from scipy.ndimage import median_filter, map_coordinates, gaussian_filter1d, distance_transform_edt
from shapely.geometry import LineString, mapping
from PIL import Image, ImageDraw
W='/workspace/bogus-v4-work/'; D='/workspace/bogus-basin-3d-ski/public/data/'
R=6378137.0; K=math.cos(math.radians(43.765))
T=json.load(open(W+'topo_out.json'))
chm=np.load(W+'chm.npy').astype(np.float32); meta=json.load(open(W+'chm.json')); a,b,c,d,e,f=meta['transform']
openm=(median_filter(chm,size=5)<3.0).astype(np.float32)
def sample(xy):
    col=(xy[...,0]-c)/a; row=(xy[...,1]-f)/e
    return map_coordinates(openm,[row,col],order=0,mode='constant',cval=1.0)
def profile(p,n):
    s=np.arange(-50,50.5,1.0); pts=p[None,:]+n[None,:]*(s[:,None]/K)
    v=sample(pts)>0.5; mid=50
    if not v[mid]:
        cand=[i for i in range(mid-12,mid+13) if v[i]]
        if not cand: return None
        mid=min(cand,key=lambda i:abs(i-50))
    def edge(dr):
        i=mid; cl=0
        while 0<i<len(s)-1:
            i+=dr
            if v[i]: cl=0
            else:
                cl+=1
                if cl>=3: return s[i-dr*2]
        return None
    return edge(-1), edge(1)
def resample(xy, step):
    seg=np.hypot(*np.diff(xy,axis=0).T); s=np.r_[0,np.cumsum(seg)]
    n=max(2,int(round(s[-1]/step))+1); t=np.linspace(0,s[-1],n)
    return np.c_[np.interp(t,s,xy[:,0]), np.interp(t,s,xy[:,1])], t
CAT=re.compile(r'cat ?track|catwalk|traverse|road|access|cut ?off|connector|crossover|way down|creek trail|highway|to superior|loop|sunshine|cabin', re.I)
BOWL=re.compile(r'bowl|face|glade|chute|triangle', re.I)
RANGES={'catwalk':(6,9,7),'run':(14,30,22),'bowl':(20,40,28),'park':(16,32,24)}
out_lines=[]; foot=[]; summary=[]
for L in T['lines']:
    p=L['p']; g=np.array(L['xy'])  # ground metres
    nm=p.get('name') or ''
    xy,s=resample(g,2.0)
    length=s[-1]
    cls='catwalk' if CAT.search(nm) else 'bowl' if BOWL.search(nm) else 'park' if p.get('difficulty')=='freeride' else 'run'
    # canopy corridor widths every 6 m
    merc=xy/K
    tg=np.gradient(merc,axis=0); tg/=np.linalg.norm(tg,axis=1,keepdims=True)+1e-9; nn=np.c_[-tg[:,1],tg[:,0]]
    idx=np.arange(0,len(xy),3); meas=np.full(len(xy),np.nan)
    for i in idx:
        pr=profile(merc[i],nn[i])
        if pr and pr[0] is not None and pr[1] is not None and pr[1]-pr[0]<=48: meas[i]=pr[1]-pr[0]   # wider = open hillside, not a cut
    lo,hi,dflt=RANGES[cls]
    ok=~np.isnan(meas)
    if ok.sum()>=4 and cls!='catwalk':
        med=float(np.clip(0.8*np.nanmedian(meas),lo,hi))
    elif cls=='catwalk':
        med=float(np.clip(np.nanmedian(meas) if ok.sum()>=4 else dflt, lo, hi)) if ok.sum()>=4 and np.nanmedian(meas)<14 else dflt
    else: med=dflt
    if length<60 and cls=='run' and ok.sum()<4: med=min(med,20)
    # along-run variation: gentle, bounded, rate-limited
    w=np.where(ok, 0.8*meas, np.nan)
    if ok.sum()>=2: w=np.interp(np.arange(len(w)), np.where(ok)[0], w[ok])
    else: w=np.full(len(xy),med)
    w=np.clip(w, 0.8*med, 1.2*med)
    w=gaussian_filter1d(w, sigma=25, mode='nearest')   # 25 samples * 2 m = 50 m
    rate=0.1*2.0
    for _ in range(2):
        for i in range(1,len(w)): w[i]=np.clip(w[i], w[i-1]-rate, w[i-1]+rate)
        for i in range(len(w)-2,-1,-1): w[i]=np.clip(w[i], w[i+1]-rate, w[i+1]+rate)
    w=np.clip(w,lo,hi)
    # soft taper only at free ends (junction ends stay full width so merges blend)
    ends=L.get('ends',{})
    for end in ('s','e'):
        if ends.get(end) is None:
            dist=s if end=='s' else (length-s)
            tt=np.clip(dist/30.0,0,1); sm=tt*tt*(3-2*tt)
            w=w*(0.6+0.4*sm)
    p['width_m']=round(float(np.clip(np.nanmedian(meas),6,60))) if ok.sum()>=4 else round(med)   # measured cut width (card); paint uses 0.8x
    p['width_class']=cls
    foot.append({'xy':xy.tolist(),'w':w.tolist(),'group':p.get('difficulty')})
    summary.append((nm,cls,round(med),round(float(w.min()),1),round(float(w.max()),1)))
    ll=np.c_[np.degrees(xy[:,0]/K/R), np.degrees(2*np.arctan(np.exp(xy[:,1]/K/R))-np.pi/2)]
    out_lines.append({'type':'Feature','properties':p,'geometry':{'type':'LineString','coordinates':[[round(x,7),round(y,7)] for x,y in ll[::2].tolist()+([ll[-1].tolist()] if (len(ll)-1)%2 else [])]}})
# junction ends: never let a wide run's round cap poke out past a narrower host; ease down to the host width
from scipy.spatial import cKDTree
allp=np.vstack([np.array(fo['xy']) for fo in foot]); allw=np.concatenate([fo['w'] for fo in foot])
owner=np.concatenate([[k]*len(fo['w']) for k,fo in enumerate(foot)])
kd=cKDTree(allp)
for k,fo in enumerate(foot):
    xy=np.array(fo['xy']); w=np.array(fo['w']); s=np.r_[0,np.cumsum(np.hypot(*np.diff(xy,axis=0).T))]
    for end in ('s','e'):
        P=xy[0] if end=='s' else xy[-1]
        idx=[i for i in kd.query_ball_point(P, 6.0) if owner[i]!=k]
        if not idx: continue
        hw=float(np.max(allw[idx])); we=w[0] if end=='s' else w[-1]
        if we<=hw: continue
        dist=s if end=='s' else (s[-1]-s); L=min(45.0, 0.5*s[-1])
        t=np.clip(dist/L,0,1); sm=t*t*(3-2*t)
        w=np.minimum(w, hw+(w-hw)*sm) if True else w
    fo['w']=w.tolist()
# ribbons for selection highlight: constant robust width
rib=[]
def gl(xy): return np.c_[np.degrees(xy[:,0]/K/R), np.degrees(2*np.arctan(np.exp(xy[:,1]/K/R))-np.pi/2)]
for ft,fo in zip(out_lines,foot):
    poly=LineString(fo['xy']).buffer(ft['properties']['width_m']/2, quad_segs=6).simplify(0.6)
    ring=gl(np.array(poly.exterior.coords))
    rib.append({'type':'Feature','properties':{'name':ft['properties'].get('name'),'type':'downhill','difficulty':ft['properties'].get('difficulty'),'tid':ft['properties'].get('id'),'official':ft['properties'].get('official'),'official_lifts':ft['properties'].get('official_lifts')},'geometry':{'type':'Polygon','coordinates':[[[round(x,7),round(y,7)] for x,y in ring]]}})
trails={'type':'FeatureCollection','features':out_lines+T['others']}
json.dump(trails, open(D+'bogus-trails.geojson','w'), separators=(',',':'))
json.dump({'type':'FeatureCollection','features':rib}, open(D+'bogus-ribbons.geojson','w'), separators=(',',':'))
json.dump(foot, open(W+'footprints.json','w'))
# ---------- alpha mask on the snow-layer grid (mercator-linear, pixel-exact with the Blender render)
PX=1.6
def merc(lon,lat): return math.radians(lon)*R, R*math.log(math.tan(math.pi/4+math.radians(lat)/2))
x0,y1=merc(-116.118,43.788); x1,y0=merc(-116.054,43.750)
Wd=int(round((x1-x0)/PX)); Hd=int(round((y1-y0)/PX)); x1=x0+Wd*PX; y0=y1-Hd*PX
grid={'merc_bounds':[x0,y0,x1,y1],'w':Wd,'h':Hd,'px':PX,
      'lonlat':{'west':math.degrees(x0/R),'east':math.degrees(x1/R),'north':math.degrees(2*math.atan(math.exp(y1/R))-math.pi/2),'south':math.degrees(2*math.atan(math.exp(y0/R))-math.pi/2)}}
json.dump(grid, open(W+'snow_grid.json','w'))
SS=2  # supersample for clean disk edges
img=Image.new('L',(Wd*SS,Hd*SS),0); dr=ImageDraw.Draw(img)
for fo in foot:
    xy=np.array(fo['xy'])/K; w=np.array(fo['w'])/K
    # dense: 1 sample per ~0.8 px
    seg=np.hypot(*np.diff(xy,axis=0).T); s=np.r_[0,np.cumsum(seg)]
    t=np.arange(0,s[-1]+1e-6, 0.8*PX); X=np.interp(t,s,xy[:,0]); Y=np.interp(t,s,xy[:,1]); Wi=np.interp(t,s,w)
    for xx,yy,ww in zip(X,Y,Wi):
        cx=(xx-x0)/PX*SS; cy=(y1-yy)/PX*SS; r=ww/2/PX*SS
        dr.ellipse([cx-r,cy-r,cx+r,cy+r], fill=255)
m=np.asarray(img.resize((Wd,Hd), Image.BOX)).astype(np.float32)/255.0
inside=m>0.5
din=distance_transform_edt(inside)*PX*K; dout=distance_transform_edt(~inside)*PX*K   # ground metres
sd=din-dout+(m-0.5)*PX*K   # subpixel-ish
def sstep(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
alpha=sstep(-3.5, 6.0, sd)        # feathered edge: ~3 m outside to 4.5 m inside
core=sstep(0, 7.0, din)           # gently brighter towards the corridor centre
np.save(W+'snow_alpha.npy', alpha.astype(np.float16)); np.save(W+'snow_core.npy', core.astype(np.float16))
Image.fromarray((alpha*255).astype(np.uint8)).resize((Wd//4,Hd//4)).save(W+'snow_alpha_prev.png')
print('grid', Wd, Hd, grid['lonlat'])
import collections
print(collections.Counter(x[1] for x in summary))
for x in sorted(summary, key=lambda x: -x[2])[:6]: print(x)
for x in sorted(summary, key=lambda x: x[2])[:4]: print(x)
