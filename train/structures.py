"""Build WRITN’s geometric priors. Requires fonttools, Pillow and numpy."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen
from urllib.parse import quote
import json, base64, re, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.basePen import BasePen
from fontTools.pens.boundsPen import BoundsPen
from PIL import Image, ImageDraw, ImageFont
from io import BytesIO
import numpy as np

rev='97b86ff6f36da243cc5de16185f9e82eebec2970'
url='https://raw.githubusercontent.com/google/fonts/'+rev+'/ofl/'
names='shrikhand abrilfatface playfairdisplay calistoga yesevaone rye unifrakturcook pirataone bangers bungee bebasneue oswald spacemono montserrat pacifico lobster caveat kalam sacramento courgette dmserifdisplay fredoka dancingscript cormorantgaramond librebaskerville fraunces'.split()
cache=Path(sys.argv[1]); cache.mkdir(parents=True,exist_ok=True)
out=Path(__file__).resolve().parents[1]/'site'/'model'/'structures'
out.mkdir(parents=True,exist_ok=True)
chars=json.loads((out.parent/'writn.json').read_text())['chars']

class Pen(BasePen):
    def __init__(self, glyphs, scale, left):
        super().__init__(glyphs)
        self.s,self.left,self.items=scale,left,[]
    def cmd(self, op, *args):
        self.items.append(op+' '.join('%d %d'%(round((x-self.left)*self.s), round(-y*self.s)) for x,y in args))
    def _moveTo(self,p):self.cmd('M',p)
    def _lineTo(self,p):self.cmd('L',p)
    def _curveToOne(self,p,q,r):self.cmd('C',p,q,r)
    def _qCurveToOne(self,p,q):self.cmd('Q',p,q)
    def _closePath(self):self.cmd('Z')
def build(name):
    def get(filename):
        fn=cache/(name+'-'+filename)
        if not fn.exists():
            for i in range(3):
                try:
                    data=urlopen(url+name+'/'+quote(filename),timeout=25).read()
                    fn.write_bytes(data)
                    break
                except Exception:
                    if i==2:raise
        return fn.read_bytes()
    meta=get('METADATA.pb').decode()
    files=re.findall('filename: "([^"]+ttf)"',meta)
    filename=next((f for f in files if 'Regular' in f),next((f for f in files if 'Italic' not in f),files[0]))
    ofl='\n'.join(line.rstrip() for line in get('OFL.txt').decode().splitlines()).rstrip()
    font=TTFont(BytesIO(get(filename)))
    if 'fvar' in font:
        axes={a.axisTag:a.defaultValue for a in font['fvar'].axes}
        if 'wght' in axes:axes['wght']={'oswald':550,'montserrat':520,'caveat':550,'fraunces':800,'fredoka':550,'dancingscript':550}.get(name,450)
        font=instantiateVariableFont(font,axes)
    raw=BytesIO();font.save(raw);raw.seek(0)
    glyphs=font.getGlyphSet(); cmap=font.getBestCmap()
    def bounds(ch):
        b=BoundsPen(glyphs);glyphs[cmap[ord(ch)]].draw(b);return b.bounds
    scale=700/bounds('H')[3]
    raster=ImageFont.truetype(raw,max(1,round(4*64/1.5*scale*font['head'].unitsPerEm/1000)))
    paths={}; masks={}
    for ch in chars:
        if ord(ch) not in cmap:continue
        box=bounds(ch)
        if not box:continue
        p=Pen(glyphs,scale,box[0])
        glyphs[cmap[ord(ch)]].draw(p)
        paths[ch]=''.join(p.items)
        img=Image.new('L',(256,256))
        ImageDraw.Draw(img).text((.30*256/1.5,256/1.5),ch,font=raster,fill=255,anchor='ls')
        masks[ch]=base64.b64encode(np.packbits(np.array(img.resize((64,64),Image.Resampling.BOX))>=100).tobytes()).decode()
    print(name,len(paths),flush=True)
    return dict(id=name,paths=paths,masks=masks),name+' · '+url+name+'/'+filename+'\n'+ofl

with ThreadPoolExecutor(max_workers=6) as pool:
    jobs={name:pool.submit(build,name) for name in names}
    bank=[];credits=[]
    for n,job in jobs.items():
        try:
            item,licence=job.result()
            bank.append(item);credits.append(licence)
        except Exception as exc:print(n,'FAILED',exc,flush=True)
if len(bank)!=len(names): sys.exit('Fix failed sources before exporting.')
(out/'bank.json').write_text(json.dumps(bank,separators=(',',':')),encoding='utf8')
(out/'credits.txt').write_text('\n\n'.join(credits)+'\n',encoding='utf8',newline='\n')
