#!/bin/sh
# quad4.sh PRE OUT half zoom x1 y1 x2 y2 x3 y3 x4 y4
cd /tmp/claude-0/s/258095967343/scratchpad
pre=$1
out=$2
half=$3
zoom=$4
shift 4
i=0
while [ $# -gt 1 ]; do
  python3 -I v3tools/crop.py $pre $1 $2 $half prev6/q_$i.png $zoom
  shift 2
  i=$((i + 1))
done
python3 -I -c "
from PIL import Image
import glob
n=$i
ims=[Image.open('prev6/q_%d.png'%k) for k in range(n)]
w,h=ims[0].size
cols=2;rows=(n+1)//2
W=Image.new('RGB',(cols*(w+8),rows*(h+8)))
for k,im in enumerate(ims): W.paste(im,((k%2)*(w+8),(k//2)*(h+8)))
W.save('$out')"
