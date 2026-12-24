#!/bin/sh
# pairs.sh PRE TAG basecorners worldbase worldq k cx cy
cd /tmp/claude-0/s/258095967343/scratchpad
python3 -I v3tools/elev.py "$1" "$2" "$3" "$4" "$5" "$6" "$7" "$8"
python3 -I -c "
from PIL import Image
a=Image.open('prev6/e_$2_0.png');b=Image.open('prev6/e_$2_1.png')
W=Image.new('RGB',(a.width*2+10,a.height));W.paste(a,(0,0));W.paste(b,(a.width+10,0));W.save('prev6/pair_$2.png')"
