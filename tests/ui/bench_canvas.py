from pathlib import Path
from statistics import median
import argparse
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description='Measure FNS note-thread redraws in Chromium.')
parser.add_argument('paths', nargs='+')
parser.add_argument('--browser', help='Optional path to a Chromium executable')
parser.add_argument('--fonts', default=str(Path(__file__).resolve().parents[2] / 'assets/fonts.css'))
args = parser.parse_args()
fonts = Path(args.fonts).read_text()
with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, executable_path=args.browser)
    for path in args.paths:
        page = browser.new_page(viewport={'width': 1440, 'height': 920})
        html = Path(path).read_text()
        def route_asset(route):
            if route.request.url == 'http://127.0.0.1:47681/':
                route.fulfill(content_type='text/html', body=html)
            elif route.request.url.startswith('https://fonts.googleapis.com/css2?'):
                route.fulfill(content_type='text/css', body=fonts)
            else:
                route.abort()
        page.route('**/*', route_asset)
        page.goto('http://127.0.0.1:47681/')
        page.wait_for_function("document.body.classList.contains('inhub')")
        page.evaluate('document.fonts.ready.then(() => true)')
        result = page.evaluate("""() => {
          document.querySelectorAll('canvas').forEach(el => el.remove());
          const notes=Array.from({length:500},(_,i)=>({id:String(i),x:8000+(i%20)*300,y:8000+Math.floor(i/20)*170,text:'Note '+i,html:'Note '+i,imgs:[],w:240,created:Date.now()}));
          const links=Array.from({length:499},(_,i)=>[String(i),String(i+1)]).concat(Array.from({length:300},(_,i)=>[String(i),String(i+20)]));
          db.settings.transition=false;
          enterBoard({id:'bench',name:'Bench',notes,links});
          drawLinks();
          const frames=[];
          for(let i=0;i<24;i++){
            notes[0].x+=1;
            const el=board.querySelector('.note');
            el.style.left=notes[0].x+'px';
            const begin=performance.now();
            drawLinks();
            frames.push(performance.now()-begin);
          }
          if(svg.querySelectorAll('line').length!==links.length)throw Error('wrong edge count');
          const startX=+(svg.querySelector('line').getAttribute('x1'));
          if(startX!==notes[0].x+board.querySelector('.note').offsetWidth/2)throw Error('stale endpoint');
          return frames.slice(4);
        }""")
        print(f'{path}: median sync thread redraw {median(result):.2f} ms (20 samples)')
        page.close()
    browser.close()
