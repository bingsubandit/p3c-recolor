import sys,json; R='/home/user/work/rendereval/tools/cardrender/'
sys.path[:0]=[R+'render',R]
src=open(R+'render/make_scene.py').read()
assert 'ua = 100.0' in src
src=src.replace('ua = 100.0','ua = 0.0').replace('box=[ua - 8, W + 2','box=[ua - 2, W + 2').replace('if __name__ == "__main__":','if 0:').replace('os.path.abspath(__file__)',repr(R+'render/x.py'))
g={'__name__':'ms'}; exec(compile(src,'ms','exec'),g)
D='/tmp/claude-0/s/258095967343/scratchpad/rendereval/'
g['card_scene'](D+'dec/r0056',D+'full.json',1626.0)
s=json.load(open(D+'full.json')); o=json.load(open(R+'render/scenes/card_0056.json'))
assert s['lights']==o['lights'] or max(abs(a-b) for l,m in zip(s['lights'],o['lights']) for a,b in zip(l['radiance'],m['radiance']))<1e-6
s['blocks'][0]['window']=[[100,119],[0,6],[0,20]]; s['blocks'][0]['absorbing']=['bottom']; s['name']='card-full'
o['blocks'][0]['window']=[[100,119],[0,6],[0,20]]
for x in (s,o): x['camera']['crop']=[1588,566,320,320]; x['camera'].pop('spp',None)
json.dump(s,open(R+'cycles/basis_full.json','w')); json.dump(o,open(R+'cycles/basis_part.json','w'))
print(len(s['blocks'][0]['cells']),s['blocks'][0]['cells'][:3],s['blocks'][1]['box'])
