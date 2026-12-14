
import numpy as np, rasterio, json, os, math, io, time
from rasterio.merge import merge
from rasterio.warp import reproject, Resampling
from rasterio.transform import from_bounds
from PIL import Image
t0=time.time()
W='/workspace/bogus-v4-work/'
OUT='/workspace/bogus-basin-3d-ski/public/dem/'
os.makedirs(OUT, exist_ok=True)
srcs=[rasterio.open(W+f) for f in ['x56.tif','x57.tif']]
arr, tr = merge(srcs, bounds=(568000, 4841500, 577500, 4850006), nodata=-999999.0)
arr=arr[0].astype(np.float32); arr[arr< -1000]=np.nan
print('mosaic', arr.shape, np.nanmin(arr), np.nanmax(arr), 'nan%', np.isnan(arr).mean()*100, time.time()-t0)
crs=srcs[0].crs
R=6378137.0
def merc(lon,lat): return (math.radians(lon)*R, R*math.log(math.tan(math.pi/4+math.radians(lat)/2)))
def tile_bounds(z,x,y):
    n=2**z; s=2*math.pi*R/n; o=math.pi*R
    return (x*s-o, o-(y+1)*s, (x+1)*s-o, o-y*s)
def lonlat2tile(lon,lat,z):
    n=2**z; x=(lon+180)/360*n; y=(1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n
    return x,y
def warp_to(bounds, w, h, res=Resampling.bilinear):
    dst=np.full((h,w), np.nan, np.float32)
    reproject(arr, dst, src_transform=tr, src_crs=crs, src_nodata=np.nan, dst_transform=from_bounds(*bounds, w, h), dst_crs='EPSG:3857', dst_nodata=np.nan, resampling=res)
    return dst
# ---------- terrarium tiles
REG=(-116.15, 43.728, -116.045, 43.798)
CORE=(-116.138, 43.737, -116.062, 43.793)
cov={}
total=0
for z in range(13,17):
    box = CORE if z==16 else REG
    x0,y0=lonlat2tile(box[0],box[3],z); x1,y1=lonlat2tile(box[2],box[1],z)
    xs=range(math.ceil(x0), math.floor(x1)); ys=range(math.ceil(y0), math.floor(y1))
    if z==16: xs=range(math.floor(x0), math.ceil(x1)); ys=range(math.floor(y0), math.ceil(y1))
    lst=[]
    for x in xs:
        for y in ys:
            b=tile_bounds(z,x,y)
            h=warp_to(b,256,256, Resampling.average if z<16 else Resampling.bilinear)
            if np.isnan(h).any(): continue
            v=np.round((h+32768.0)*16)/16
            r=np.floor(v/256); g=np.floor(v)-r*256; bl=(v-np.floor(v))*256
            img=np.stack([r,g,bl],-1).clip(0,255).astype(np.uint8)
            os.makedirs(f'{OUT}{z}/{x}', exist_ok=True)
            p=f'{OUT}{z}/{x}/{y}.png'; Image.fromarray(img,'RGB').save(p, optimize=True)
            total+=os.path.getsize(p); lst.append([x,y])
    cov[z]=lst; print('z',z,len(lst),'tiles', round(total/1e6,1),'MB', round(time.time()-t0))
json.dump({'encoding':'terrarium','tileSize':256,'source':'USGS 3DEP 1 m lidar DEM (NV_USFSR4_D23, 2023)','tiles':cov}, open(OUT+'coverage.json','w'), separators=(',',':'))
# ---------- grids for Blender + contours (mercator, bbox = slope overlay bounds)
B=(-116.14, 43.738, -116.064, 43.792)
mb=merc(B[0],B[1])+merc(B[2],B[3]); mb=(mb[0],mb[1],mb[2],mb[3])
wm=mb[2]-mb[0]; hm=mb[3]-mb[1]
GW=2600; GH=int(round(GW*hm/wm))
g=warp_to(mb, GW, GH, Resampling.average)
print('blender grid', GW, GH, 'cell merc m', wm/GW, 'nan', np.isnan(g).sum())
np.save(W+'grid_blender.npy', g); json.dump({'merc_bounds':mb,'w':GW,'h':GH,'scale':1/math.cos(math.radians(43.765))}, open(W+'grid_blender.json','w'))
CW=3000; CH=int(round(CW*hm/wm))
np.save(W+'grid_contour.npy', warp_to(mb, CW, CH, Resampling.average)); json.dump({'merc_bounds':mb,'w':CW,'h':CH}, open(W+'grid_contour.json','w'))
print('done', round(time.time()-t0))
