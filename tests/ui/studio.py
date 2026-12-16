"""FNS Studio reference flows through the bundled renderer with isolated state.

The simulated bridge never opens websites or accesses a real workspace.
"""
import argparse
from datetime import datetime, timezone, timedelta
import hashlib
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from atlas_ui import open_extra

APP = 'https://workspace.fns.invalid/index.html'
NOW = datetime(2026, 12, 16, 13, 6, tzinfo=timezone(timedelta(hours=7)))
SAMPLE = 'https://unused.invalid/'

def state():
    def note(i,x,y,label,body):
        return dict(id=i,x=x,y=y,w=250,text=label+' '+body,html='<b>'+label+'</b><br/>'+body,
                    flag=None,created=1700000000000,updated=1700000000000,imgs=[])
    return dict(boards=[
        dict(id='b1',name='Творческая мастерская',x=105,y=55,notes=[
            note('n1',7900,7940,'Сценарий ролика','Начать с крупного плана. Проверить свет и звук.'),
            note('n2',8230,8110,'Палитра','Чернильный синий, тёплая охра, немного сиреневого.')],links=[['n1','n2']]),
        dict(id='b2',name='Дом и уют',x=440,y=64,notes=[
            note('n3',8000,8000,'На выходных','Пересадить монстеру.')],links=[]),
    ],boardLinks=[['b1','b2']],
      days={'2026-12-16':dict(title='График работы',text='09:00 — Мастерская\n18:30 — Встреча',image=None,checks=[])},
      planner=dict(items=[
        dict(id='a1',kind='alarm',label='Встреча в мастерской',date='2026-12-16',time='18:30',dueAt=int(NOW.replace(hour=18,minute=30).timestamp()*1000),enabled=False,done=False),
        dict(id='a2',kind='deadline',label='Отправить макет',date='2026-12-17',time='20:00',dueAt=int(NOW.replace(day=17,hour=20,minute=0).timestamp()*1000),enabled=False,done=False),
      ]),
      settings=dict(lang='ru',transition=False,askTrain=False,cfufixEnabled=False,cfufixSpeech=False,cutsceneOn=False))

def mount(browser, size, kind, html, *, touch=False):
    is_android = kind=='android'
    ctx=browser.new_context(viewport=dict(width=size[0],height=size[1]),is_mobile=is_android,has_touch=is_android or touch,
                            timezone_id='Asia/Novokuznetsk',reduced_motion='reduce',service_workers='block')
    page=ctx.new_page()
    page.set_default_timeout(4500)
    page.clock.set_fixed_time(NOW)
    base=r"""(() => {
      const fixture=STATE, kind=KIND;
      window.qaRequests=[];
      window.qaWorkspace=fixture;
      const endpoint={postMessage(raw){
        const {id,cmd,data}=JSON.parse(raw);
        window.qaRequests.push({cmd,data});
        let answer=null;
        if(cmd==='load')answer=window.qaWorkspace;
        if(cmd==='save')window.qaWorkspace=data;
        if(cmd==='syncReminders')answer={available:false,exact:false};
        setTimeout(()=>window.__fnsReply(id,true,answer),0);
      },stopSpeech(){},readBrowserNotes(){return '[]';},setBrowserAppearance(){}};
      if(kind==='android')window.__fnsAndroid=endpoint;
      if(kind==='windows'){window.chrome||={};window.chrome.webview=endpoint;}
      if(kind==='linux')window.webkit={messageHandlers:{fns:endpoint}};
    })()""".replace('STATE',json.dumps(state(),ensure_ascii=False)).replace('KIND',json.dumps(kind))
    page.add_init_script(base)
    errors=[];blocked=[]
    page.on('pageerror',lambda e: errors.append(getattr(e,'stack',None) or str(e)))
    def route(r):
        if r.request.url==APP:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=html)
        else:blocked.append(r.request.url);r.abort()
    page.route('**/*',route)
    page.goto(APP)
    
    try: page.wait_for_function('()=>started===true')
    except Exception: print('BOOT',errors,blocked,page.locator('#storageIssue').all_inner_texts(),file=__import__('sys').stderr);raise
    page.evaluate('document.fonts.ready.then(()=>true)')
    assert page.evaluate('window.fnsWin.platform')==kind
    return page,errors,blocked

def take(page, out, stem):
    if out:
        out.mkdir(exist_ok=True,parents=True)
        page.screenshot(path=str(out/f'{stem}.png'),animations='disabled',caret='hide')

def tap(page, s):
    if page.evaluate('fnsWin.platform')=='android': page.locator(s).tap()
    else: page.locator(s).click()

def run_one(browser, dims, host, html, out):
    p,errors,blocked=mount(browser,dims,host,html)
    tag=host+'-'+str(dims[0])
    try:
        expect(p.locator('#hub')).to_be_visible()
        assert p.evaluate('[...db.boardLinks[0]]')==['b1','b2']
        take(p,out,tag+'-boards')
        open_extra(p,"Calendar")
        modal=p.locator('#fnsPlannerDialog')
        expect(modal).to_be_visible()
        tap(p,'[data-planner-day="2026-12-16"]')
        expect(p.locator('.daily-calendar-card')).to_contain_text('График работы')
        take(p,out,tag+'-calendar')
        tap(p,'#daily-calendar-card-open')
        expect(p.locator('#fnsDailyDialog')).to_be_visible()
        expect(p.locator('#daily-title-input')).to_have_value('График работы')
        p.locator('#daily-title-input').fill('Работа и встреча')
        p.evaluate('flushDb()')
        assert p.evaluate("qaWorkspace.days['2026-12-16'].title")=='Работа и встреча'
        take(p,out,tag+'-day')
        tap(p,'.daily-close')
        expect(p.locator('.daily-calendar-card')).to_contain_text('Работа и встреча')
        tap(p,'.planner-close')
        expect(modal).to_be_hidden()
        p.evaluate('enterBoard(db.boards[0])')
        expect(p.locator('.note')).to_have_count(2)
        assert p.evaluate("state.links.length") == 1
        if p.locator('#phoneFit').is_visible():tap(p,'#phoneFit')
        take(p,out,tag+'-canvas')
        p.evaluate('openNoteFocus(state.notes[0],true)')
        expect(p.locator('#nfEditor')).to_contain_text('Сценарий ролика')
        take(p,out,tag+'-editor')
        p.evaluate('closeNoteFocus(true)')
        if p.evaluate("typeof fnsBrowser !== 'undefined'"):
            p.evaluate('fnsBrowser.open()') 
            p.wait_for_function("()=>qaRequests.some(q=>q.cmd==='openBrowser')")
        assert p.evaluate("db.boardLinks.length===1 && db.boards.length===2")
        assert not errors,errors
        assert not blocked,blocked
        print('PASS',tag, dims, 'calendar snapshot, day editing and save, notes, linked boards, browser opener',flush=True)
    finally:
        p.context.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('html',type=Path)
    ap.add_argument('--shots',type=Path)
    ap.add_argument('--quick',action='store_true')
    a=ap.parse_args();blob=a.html.read_bytes();print('Renderer:',hashlib.sha256(blob).hexdigest())
    profiles=[((390,844),'android'),((1366,820),'windows')]
    if not a.quick:profiles += [((320,568),'android'),((844,390),'android'),((1280,800),'linux')]
    with sync_playwright() as pw:
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--disable-gpu']) as b:
            for dims,k in profiles:run_one(b,dims,k,blob.decode('utf-8'),a.shots)
