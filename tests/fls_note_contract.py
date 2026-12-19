"""Composed FNS/FLS-only integration test using the real Rust stdin bridge.
Supply the private ipc_smoke example (no FLS code or private files are needed here)."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from fls_preview_contract import bridge, canvas, BOARD_ID

def exercise(exe,dir1,dir2):
    note={'id':'paper','html':'<p>До</p>','text':'До','x':8000,'y':8000}
    endpoint={'from':{'module_id':'drawing','port_key':'image_out'},'to':{'module_id':'paper','port_key':'note-image'}}
    with bridge(exe,dir1) as call:
        call('load')
        canvas(call,'open',modules=[],moduleLinks=[],assets={},noteTargets=[{'id':'paper','kind':'note-image'}])
        canvas(call,'create',id='drawing',kind='fls_editor',pos={'x':8000,'y':8000})
        for phase,x in [('down',30),('up',70)]:
            reply=canvas(call,'pointer',id='drawing',phase=phase,pointerId=1,space='raster',points=[dict(x=x,y=40,pressure=1)])
        asset=reply['modules'][0]['state']['preview_asset_id']
        assert re.fullmatch(r'(?:fls|png)_[a-f0-9]{64}',asset)
        canvas(call,'link',**endpoint)
        reply=canvas(call,'command',id='drawing',name='publish',data={})
        source=f'./note-images/{BOARD_ID}/{asset}'
        assert reply['noteOutputs']==[{'id':'paper','kind':'note-image','asset_id':asset,'source':source}]
        assert 'base64' not in json.dumps(reply)
        note['html']+=f'<img src="{source}" alt="Рисунок с холста"><p>После</p>'
        removed=canvas(call,'action',id='drawing',action='close')
        assert not removed['modules'] and not removed['moduleLinks']
        board={'id':BOARD_ID,'name':'Заметки','notes':[note],'links':[]}
        call('save',{'boards':[board],'boardLinks':[]})
        call('export',{'name':'Portable','content':{'app':'FNS','format':'fns-note','version':1,'note':note}})
        paper=json.loads((dir1/'export.fns-note.json').read_text('utf-8'))['note']['html']
        stored=json.loads((dir1/'workspace.json').read_text('utf-8'))
        assert paper==stored['boards'][0]['notes'][0]['html']
        png=base64.b64decode(re.search(r'<img src="data:image/png;base64,([^"]+)',paper)[1],validate=True)
        assert hashlib.sha256(png).hexdigest()==asset.split('_')[1]
        assert 'После' in paper and './note-images/' not in paper
    with bridge(exe,dir2) as call:
        call('load')
        call('save',stored)
        restored=call('load')
        assert 'base64' not in json.dumps(restored)
        url=restored['boards'][0]['notes'][0]['html']
        assert 'note-images/'+BOARD_ID+'/png_'+hashlib.sha256(png).hexdigest() in url
        call('save',restored)
        again=json.loads((dir2/'workspace.json').read_text('utf-8'))
        assert again['boards'][0]['notes'][0]['html']==paper
    print('PASS: actual FLS publish -> note, original source removed, byte-exact portable standalone note export, fresh-profile restore')
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('ipc',type=Path);args=parser.parse_args()
    with TemporaryDirectory() as path:
        root=Path(path);a,b=root/'one',root/'two';a.mkdir();b.mkdir();exercise(args.ipc,a,b)
