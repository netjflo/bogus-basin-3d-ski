
import numpy as np, rasterio, json, math
from rasterio.merge import merge
from rasterio.warp import reproject, Resampling
from rasterio.transform import from_bounds
W='/workspace/bogus-v4-work/'
g=json.load(open(W+'snow_grid.json')); x0,y0,x1,y1=g['merc_bounds']
srcs=[rasterio.open(W+f) for f in ['x56.tif','x57.tif']]
arr,tr=merge(srcs, bounds=(569500,4843000,577800,4850006), nodata=-999999.0); arr=arr[0].astype(np.float32); arr[arr<-1000]=np.nan
GW=int(round((x1-x0)/2.0)); GH=int(round((y1-y0)/2.0))
dst=np.full((GH,GW),np.nan,np.float32)
reproject(arr,dst,src_transform=tr,src_crs=srcs[0].crs,src_nodata=np.nan,dst_transform=from_bounds(x0,y0,x1,y1,GW,GH),dst_crs='EPSG:3857',dst_nodata=np.nan,resampling=Resampling.average)
print('grid',GW,GH,'nan',int(np.isnan(dst).sum()), np.nanmin(dst), np.nanmax(dst))
dst=np.where(np.isnan(dst), np.nanmin(dst), dst)
np.save(W+'snow_dem.npy', dst)
