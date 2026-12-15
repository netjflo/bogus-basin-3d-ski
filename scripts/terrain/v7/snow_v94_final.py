# v9.4 final: runs/bowls/parks at a constant 22 m, catwalks at a constant narrow width.
# Same grid, feather/core curves and compositing as v7 widths.py + snow_comp.py.
import json, math, sys, numpy as np
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw
from skimage import io
W='/workspace/bogus-v4-work/'; O='/workspace/bogus-v94/'; D='/workspace/bogus-basin-3d-ski/'
K=math.cos(math.radians(43.765))
WRUN=float(sys.argv[1]); WCAT=float(sys.argv[2]); TAG=sys.argv[3]; FLARE=(len(sys.argv)>4 and sys.argv[4]=='flare')
foot=json.load(open(W+'footprints.json'))
T=json.load(open(D+'public/data/bogus-trails.geojson'))
fs=[f for f in T['features'] if f['geometry']['type']=='LineString' and f['properties'].get('width_class')]
assert len(fs)==len(foot)
cls=[f['properties']['width_class'] for f in fs]; names=[f['properties'].get('name') for f in fs]
G=json.load(open(W+'snow_grid.json')); x0,y0,x1,y1=G['merc_bounds']; Wd,Hd,PX=G['w'],G['h'],G['px']

# per-corridor width profile along the footprint samples (ground metres)
profs=[]
for k,fo in enumerate(foot):
    xy=np.array(fo['xy']); profs.append(np.full(len(xy), WCAT if cls[k]=='catwalk' else WRUN))
allp=np.vstack([np.array(fo['xy']) for fo in foot])
owner=np.concatenate([[k]*len(fo['xy']) for k,fo in enumerate(foot)])
kd=cKDTree(allp)
# catwalk ends that touch a wider run: ease the run side? No: ease the catwalk INTO the junction with a short flare
# so the join is smooth instead of a hard step, over at most 20 m, only where the end lands on another corridor.
flared=[]
for k,fo in enumerate(foot):
    if cls[k]!='catwalk': continue
    xy=np.array(fo['xy']); w=profs[k].copy(); s=np.r_[0,np.cumsum(np.hypot(*np.diff(xy,axis=0).T))]
    for end in ('s','e'):
        P=xy[0] if end=='s' else xy[-1]
        idx=[i for i in kd.query_ball_point(P, 6.0) if owner[i]!=k and cls[owner[i]]!='catwalk']
        if not idx or not FLARE: continue
        hw=WRUN
        dist=s if end=='s' else (s[-1]-s); L=min(20.0, 0.4*s[-1])
        if L<=0: continue
        t=np.clip(dist/L,0,1); sm=t*t*(3-2*t)
        w=np.maximum(w, np.minimum(w + (hw-w)*(1-sm), hw))
        flared.append((names[k], end))
    profs[k]=w
print('flared catwalk ends', len(flared), flared)

SS=2
img=Image.new('L',(Wd*SS,Hd*SS),0); dr=ImageDraw.Draw(img)
for k,fo in enumerate(foot):
    xy=np.array(fo['xy'])/K; w=profs[k]/K
    seg=np.hypot(*np.diff(xy,axis=0).T); s=np.r_[0,np.cumsum(seg)]
    t=np.arange(0,s[-1]+1e-6, 0.8*PX); X=np.interp(t,s,xy[:,0]); Y=np.interp(t,s,xy[:,1]); Wi=np.interp(t,s,w)
    for xx,yy,ww in zip(X,Y,Wi):
        cx=(xx-x0)/PX*SS; cy=(y1-yy)/PX*SS; r=ww/2/PX*SS
        dr.ellipse([cx-r,cy-r,cx+r,cy+r], fill=255)
m=np.asarray(img.resize((Wd,Hd), Image.BOX)).astype(np.float32)/255.0
inside=m>0.5
din=distance_transform_edt(inside)*PX*K; dout=distance_transform_edt(~inside)*PX*K
sd=din-dout+(m-0.5)*PX*K
def sstep(a,b,x):
    t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
alpha=sstep(-3.5, 6.0, sd); core=sstep(0, 7.0, din)
sh=io.imread(W+'snow_shade.png').astype(np.float32); sh=sh/(65535.0 if sh.max()>255 else 255.0); sh=sh[...,:3]
lum=sh.mean(-1,keepdims=True)
ref=np.percentile(lum[alpha>0.5],80)
tone=np.clip(lum/ref,0,1.15)**0.75
snow=np.array([0.955,0.972,1.0])[None,None,:]
rgb=np.clip(snow*(0.88+0.12*tone)*(0.95+0.05*core[...,None]),0,1)
al=alpha*(0.62+0.38*core)
out=np.dstack([rgb*255, al*255]).astype(np.uint8)
nw=4096; nh=round(Hd*nw/Wd)
a=out.astype(np.float32); pm=np.dstack([a[...,:3]*a[...,3:4]/255, a[...,3]])
b=np.asarray(Image.fromarray(np.clip(pm+0.5,0,255).astype(np.uint8),'RGBA').resize((nw,nh), Image.LANCZOS)).astype(np.float32)
al2=b[...,3:4]/255; rgb2=np.where(al2>0.002, b[...,:3]/np.maximum(al2,1e-6), 255)
res=np.dstack([np.clip(rgb2+0.5,0,255), b[...,3]]).astype(np.uint8)
Image.fromarray(res,'RGBA').save(O+'run-snow-'+TAG+'.webp','WEBP',quality=86,method=6,alpha_quality=90)
print(TAG, WRUN, WCAT, (nw,nh), 'painted frac', round(float((alpha>0.5).mean()),4))
