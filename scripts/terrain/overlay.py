
import numpy as np, sys
from PIL import Image
W='/workspace/bogus-v4-work/'; O='/workspace/bogus-basin-3d-ski/public/data/'
def load(n):
    a=np.array(Image.open(W+n)).astype(np.float32)/65535; return a
def overlay(a, ref_pct, shadow_rgb, hi_rgb, hi_gain, gamma, out):
    ref=np.percentile(a, ref_pct); v=a/ref
    sh=np.clip(1-v,0,1)**gamma; hi=np.clip(v-1,0,1)*hi_gain
    rgb=np.where((sh>0)[...,None], np.array(shadow_rgb,np.float32), np.array(hi_rgb,np.float32))
    al=np.clip(np.maximum(sh,hi),0,0.92)
    img=np.dstack([rgb, al[...,None]*255]).astype(np.uint8)
    Image.fromarray(img,'RGBA').save(O+out, 'WEBP', quality=82, method=6)
    print(out, a.shape, 'ref', round(float(ref),3), 'alpha mean', round(float(al.mean()),3), 'p95', round(float(np.percentile(al,95)),3))
which=sys.argv[1:]
if 'sun' in which: overlay(load('relief_sun.png'), 70, (14,18,40), (255,226,180), 1.4, 0.9, 'relief-sun.webp')
if 'ao' in which: overlay(load('relief_ao.png'), 92, (10,16,30), (255,255,255), 0.0, 1.15, 'relief-ao.webp')
