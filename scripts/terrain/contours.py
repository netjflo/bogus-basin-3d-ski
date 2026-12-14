
import numpy as np, json, math, os
from scipy.ndimage import gaussian_filter
from skimage.measure import find_contours, approximate_polygon
W='/workspace/bogus-v4-work/'
g=np.load(W+'grid_contour.npy'); m=json.load(open(W+'grid_contour.json'))
mb=m['merc_bounds']; H,Wd=g.shape; R=6378137.0
gs=gaussian_filter(g.astype(np.float64), 2.2)
ft=gs*3.28084
feats=[]; npts=0
lo=int(math.ceil(np.nanmin(ft)/20)*20); hi=int(np.nanmax(ft)//20*20)
for lev in range(lo, hi+1, 20):
    idx = lev%100==0
    for c in find_contours(ft, lev):
        if len(c) < (8 if idx else 14): continue
        c=approximate_polygon(c, tolerance=0.9 if idx else 1.2)
        if len(c)<3: continue
        r=c[:,0]; col=c[:,1]
        x=mb[0]+(col+0.5)/Wd*(mb[2]-mb[0]); y=mb[3]-(r+0.5)/H*(mb[3]-mb[1])
        lon=np.degrees(x/R); lat=np.degrees(2*np.arctan(np.exp(y/R))-math.pi/2)
        coords=[[round(a,6),round(b,6)] for a,b in zip(lon,lat)]
        npts+=len(coords)
        feats.append({'type':'Feature','properties':{'e':lev,'i':1 if idx else 0},'geometry':{'type':'LineString','coordinates':coords}})
fc={'type':'FeatureCollection','attribution':'Contours from USGS 3DEP 1 m lidar','features':feats}
p='/workspace/bogus-basin-3d-ski/public/data/bogus-contours.geojson'
json.dump(fc, open(p,'w'), separators=(',',':'))
print(len(feats),'lines', npts,'pts', round(os.path.getsize(p)/1e6,2),'MB', lo, hi)
