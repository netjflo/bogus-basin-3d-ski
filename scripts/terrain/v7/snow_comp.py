
import numpy as np, json, os
from skimage import io
from PIL import Image
W='/workspace/bogus-v4-work/'; D='/workspace/bogus-basin-3d-ski/public/data/'
G=json.load(open(W+'snow_grid.json'))
sh=io.imread(W+'snow_shade.png').astype(np.float32)
sh=sh/ (65535.0 if sh.max()>255 else 255.0)
sh=sh[...,:3]
a=np.load(W+'snow_alpha.npy').astype(np.float32); core=np.load(W+'snow_core.npy').astype(np.float32)
assert sh.shape[:2]==a.shape, (sh.shape, a.shape)
lum=sh.mean(-1,keepdims=True)
# lift shadows so the snow stays luminous, keep the Blender terrain modelling as gentle tone
ref=np.percentile(lum[a>0.5],80)
tone=np.clip(lum/ref,0,1.15)**0.75
snow=np.array([0.955,0.972,1.0])[None,None,:]
rgb=snow*(0.88+0.12*tone)*(0.95+0.05*core[...,None])
rgb=np.clip(rgb,0,1)
alpha=a*(0.62+0.38*core)
out=np.dstack([rgb*255, alpha*255]).astype(np.uint8)
im=Image.fromarray(out,'RGBA')
im.save(D+'run-snow.webp','WEBP',quality=86,method=6,alpha_quality=90)
im.resize((im.width//4,im.height//4)).save(W+'snow_prev.png')
print('webp', os.path.getsize(D+'run-snow.webp')//1024,'KB', im.size, 'ref', float(ref))
