"""Renderer walkthrough QA. Native hosts are simulated; no browser traffic is allowed.

Usage: CHROMIUM=/tmp/chromium python3 tests/ui/tutorial_walkthrough.py [assets/index.html]
"""
from pathlib import Path
import argparse
import json
import os

from playwright.sync_api import expect, sync_playwright
from studio import APP, state


def workspace(lang='ru', established=True, assistant=True):
    data = state() if established else dict(boards=[], boardLinks=[], days={}, planner=dict(items=[]))
    data['settings'] = dict(lang=lang, transition=False, cutsceneOn=False, askTrain=False,
                            cfufixEnabled=assistant, cfufixSpeech=False,
                            cfufixTourDone=established)
    for board in data['boards']:
        board['created'] = board['updated'] = 1700000000000
    return data


def open_app(browser, html, host, dims, *, lang='ru', established=True, assistant=True):
    phone = host == 'android'
    ctx = browser.new_context(viewport=dict(width=dims[0], height=dims[1]),
                              has_touch=phone, is_mobile=phone,
                              reduced_motion='reduce', service_workers='block')
    ctx.add_init_script(r"""(() => {
        const fixture = FIXTURE, kind = KIND;
        window.tourPackets = [];
        const endpoint = {
          postMessage(raw) {
            const packet = JSON.parse(raw);
            const {id, cmd, data} = packet;
            window.tourPackets.push(packet);
            let result = null;
            if(cmd === 'load') result = JSON.parse(localStorage.getItem('tour.qa.workspace') || 'null') || fixture;
            if(cmd === 'save') localStorage.setItem('tour.qa.workspace',JSON.stringify(data));
            if(cmd === 'syncReminders') result={available:false, exact:false};
            if(cmd === 'getAutostart') result={supported:true, enabled:false};
            setTimeout(() => window.__fnsReply(id,true,result),0);
          },
          stopSpeech(){},
          readBrowserNotes(){return '[]';},
          setBrowserAppearance(){},
        };
        if(kind === 'windows') (window.chrome ||= {}).webview = endpoint;
        if(kind === 'linux') window.webkit = {messageHandlers:{fns:endpoint}};
        if(kind === 'android') window.__fnsAndroid = endpoint;
      })()""".replace('FIXTURE', json.dumps(workspace(lang, established, assistant), ensure_ascii=False))
        .replace('KIND', json.dumps(host)))
    page = ctx.new_page()
    page.set_default_timeout(6000)
    errors, unexpected = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def route(request):
        if request.request.url == APP:
            request.fulfill(status=200, content_type='text/html; charset=utf-8', body=html)
        else:
            unexpected.append(request.request.url)
            request.abort()

    ctx.route('**/*', route)
    page.goto(APP)
    page.wait_for_function('typeof started !== "undefined" && started === true')
    expect(page.locator('#hub')).to_be_visible()
    return page, errors, unexpected


CONTENT = '''
  function take({boards,boardLinks,days,planner}) {
      return JSON.parse(JSON.stringify({boards,boardLinks,days,planner}));
  }
'''


def snapshot(page):
    return page.evaluate('() => {' + CONTENT + 'return take(db);}')


def assert_workspace(page, baseline):
    assert snapshot(page) == baseline, 'user workspace changed over the course of the lesson'
    page.evaluate('typeof flushDb === "function" && flushDb()')
    saved = page.evaluate('() => {' + CONTENT + '''
      return tourPackets.filter(p=>p.cmd==='save').map(p=>take(p.data));}''')
    assert all(record == baseline for record in saved), 'a practice workspace reached native persistence'
    backup = page.evaluate('() => JSON.stringify(makeWorkspace())')
    assert all(key not in backup for key in ('fns.walkthrough.v2', 'walkthroughProgress', 'cfufixTourProgress', 'cfufixTourDone')), 'tutorial state leaked into the portable backup'


def click(page, selector, *, timeout=None):
    item = page.locator(selector)
    if page.evaluate('fnsWin.platform') == 'android':
        item.tap(timeout=timeout)
    else:
        item.click(timeout=timeout)


def open_tutorial(page):
    click(page, '#navToggle')
    click(page, '#navSettings')
    click(page, '#cfufixReplay')
    expect(page.locator('#fnsCfufixTour')).to_be_visible()


def assert_not_external(page):
    side_effects = r'/openBrowser|openExternal|clipboard|saveFile|pick|speech|setAutostart|requestReminder/i'
    bad = page.evaluate(f'tourPackets.filter(p=>{side_effects}.test(p.cmd)).map(p=>p.cmd)')
    assert not bad, bad


def assert_onscreen(loc, dims):
    expect(loc).to_be_visible()
    box = loc.bounding_box()
    assert box, loc
    assert box['x'] >= -1 and box['x'] + box['width'] <= dims[0] + 1, (dims, box)
    assert box['y'] >= -1 and box['y'] + box['height'] <= dims[1] + 1, (dims, box)


def screenshot(page, path, filename):
    if path:
        path.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(path / filename), animations='disabled', caret='hide')


def exercise_established(browser, html, host, dims, lang, shots=None):
    page, errors, unexpected = open_app(browser, html, host, dims, lang=lang)
    root = page.locator('#fnsCfufixTour')
    catalog = page.locator('#fnsCfufixCatalog')
    baseline = snapshot(page)
    try:
        # Existing workspaces must not be forced into the new tour.
        expect(root).to_be_hidden()
        open_tutorial(page)
        expect(catalog).to_be_visible()
        buttons = catalog.locator('button[data-chapter]')
        chapter_ids = buttons.evaluate_all('nodes => nodes.map(n=>n.dataset.chapter)')
        assert set(chapter_ids) == {'start','boards','notes','drawing','slides','planning','browser','files','design','assistant'}, chapter_ids
        assert len(chapter_ids) == len(set(chapter_ids)), chapter_ids
        if lang == 'ru':
            screenshot(page, shots, f'fns-tutorial-{host}-{dims[0]}-catalog.png')
        assert_onscreen(root.locator('.fns-cfufix-tour-card'), dims)
        for chapter in chapter_ids:
            click(page, f'#fnsCfufixCatalog button[data-chapter="{chapter}"]')
            expect(page.locator('#fnsCfufixStepTitle')).not_to_be_empty()
            expect(page.locator('#fnsCfufixStepText')).not_to_be_empty()
            assert_onscreen(root.locator('.fns-cfufix-tour-card'), dims)
            if lang == 'ru' and chapter == 'drawing':
                screenshot(page, shots, f'fns-tutorial-{host}-{dims[0]}-drawing.png')
            # Complete by advancing past all visible stages. No native file/site picker.
            for _ in range(40):
                if catalog.is_visible() or not root.is_visible():
                    break
                click(page, '#fnsCfufixNext')
                page.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
                if page.locator('#fnsCfufixSpot').is_visible():
                    assert_onscreen(page.locator('#fnsCfufixSpot'), dims)
            else:
                raise AssertionError(f'Chapter {chapter} did not terminate')
            if not root.is_visible():
                open_tutorial(page)
            if not catalog.is_visible():
                click(page, '#fnsCfufixChoose')
            expect(catalog).to_be_visible()
        progress = page.evaluate('db.settings.cfufixTourProgress')
        assert progress and set(progress['done']) == set(chapter_ids), 'chapter completion did not persist'
        assert progress.get('resume') is None, 'completed chapter incorrectly marked resumable'
        page.keyboard.press('Escape')
        expect(root).to_be_hidden()
        assert_workspace(page, baseline)
        assert_not_external(page)
        assert not errors and not unexpected, (errors, unexpected)
        page.reload()
        page.wait_for_function('typeof started !== "undefined" && started === true')
        assert page.evaluate('db.settings.cfufixTourProgress') == progress, (progress, page.evaluate('db.settings.cfufixTourProgress'), page.evaluate("JSON.parse(localStorage.getItem('tour.qa.workspace')).settings.cfufixTourProgress"))
        expect(root).to_be_hidden()
        open_tutorial(page)
        expect(catalog).to_be_visible()
        assert not errors and not unexpected, (errors, unexpected)
        print(f'PASS {host} {dims} {lang}: {len(chapter_ids)} chapter flows, safe resume/replay, no data change')
    finally:
        page.context.close()


def exercise_practice_and_shortcuts(browser, html):
    page, errors, unexpected = open_app(browser, html, 'windows', (1366, 800))
    try:
        try_button=page.locator('#fnsCfufixTry')
        resume=page.locator('#fnsCfufixResumeLead')
        tour=page.locator('#fnsCfufixTour')
        baseline = snapshot(page)
        open_tutorial(page)
        page.keyboard.press('Control+Alt+n')
        expect(page.locator('#fnsQuickNote')).to_be_hidden()
        click(page, '#fnsCfufixCatalog button[data-chapter="start"]')
        for _ in range(8):
            if try_button.is_visible() and try_button.is_enabled():
                break
            click(page, '#fnsCfufixNext')
        else:
            raise AssertionError('quick start has no practical try step')
        click(page, '#fnsCfufixTry')
        expect(tour).to_be_hidden()
        expect(resume).to_be_visible()
        assert_workspace(page, baseline)
        click(page, '#fnsCfufixResumeLead')
        expect(tour).to_be_visible()
        expect(resume).to_be_hidden()
        page.keyboard.press('Escape')
        expect(tour).to_be_hidden()
        assert_workspace(page, baseline)
        open_tutorial(page)
        click(page, '#fnsCfufixCatalog button[data-chapter="boards"]')
        click(page, '#fnsCfufixNext')
        exercise = page.locator('#fnsCfufixPractice')
        expect(exercise).to_be_visible()
        expect(exercise).to_have_attribute('data-linked', 'false')
        click(page, '#fnsCfufixPracticeLeft')
        click(page, '#fnsCfufixPracticeRight')
        expect(exercise).to_have_attribute('data-linked', 'true')
        click(page, '#fnsCfufixPracticeRight')
        click(page, '#fnsCfufixPracticeLeft')
        expect(exercise).to_have_attribute('data-linked', 'false')
        page.keyboard.press('Escape')
        assert_workspace(page, baseline)
        assert_not_external(page)
        assert not errors and not unexpected, (errors, unexpected)
        print('PASS practical path: shortcut blocking, practice pause and resume, linking and unlinking sample cards')
    finally:
        page.context.close()


def exercise_in_editor(browser, html):
    page, errors, unexpected = open_app(browser, html, 'windows', (1366, 800))
    try:
        click(page, '#navToggle')
        click(page, '#navNotes')
        page.locator('#fnsNotes .fns-note-preview').filter(has_text='Сценарий ролика').click()
        edit = page.locator('#nfEditor')
        expect(edit).to_be_visible()
        edit.press('Control+End')
        page.keyboard.insert_text(' Тест незакрытой заметки.')
        expected_text = edit.inner_text()
        assert 'Тест незакрытой заметки.' in expected_text
        page.keyboard.press('F1')
        expect(page.locator('#fnsCfufixCatalog')).to_be_visible()
        page.keyboard.press('Escape')
        expect(page.locator('#fnsCfufixTour')).to_be_hidden()
        expect(edit).to_be_visible()
        assert edit.inner_text() == expected_text
        click(page, '#fnsCfufixHelpNote')
        click(page, '#fnsCfufixCatalog button[data-chapter="planning"]')
        for _ in range(2):
            click(page, '#fnsCfufixNext')
            expect(page.locator('#fnsPlannerDialog')).to_be_hidden()
            expect(page.locator('#fnsDailyDialog')).to_be_hidden()
        page.keyboard.press('Escape')
        expect(page.locator('#fnsCfufixTour')).to_be_hidden()
        expect(page.locator('#fnsCfufixHelpNote')).to_be_focused()
        expect(edit).to_be_visible()
        assert edit.inner_text() == expected_text
        assert_not_external(page)
        assert not errors and not unexpected, (errors, unexpected)
        print('PASS active note: F1, Help button, chapter preview and Escape preserve unsaved editor text')
    finally:
        page.context.close()


def exercise_disabled_and_damaged_state(browser, html):
    page, errors, unexpected = open_app(browser, html, 'windows', (1024, 720), assistant=False)
    try:
        # Simulate data from an old/partially corrupt local implementation, not
        # a remote response. The guide must stay accessible and recover.
        page.evaluate('''() => {
          const data = JSON.parse(JSON.stringify(db));
          data.settings.cfufixTourProgress = {
            offered: true, done: ["invented","start","start",null],
            resume: {chapter: "missing", step: 9999}
          };
          localStorage.setItem('tour.qa.workspace', JSON.stringify(data));
        }''')
        page.reload()
        page.wait_for_function('typeof started !== "undefined" && started === true')
        expect(page.locator('#fnsCfufix')).to_be_hidden()
        open_tutorial(page)
        expect(page.locator('#fnsCfufixCatalog button[data-chapter="start"]')).to_be_visible()
        expect(page.locator('#fnsCfufixCatalog button[data-chapter="invented"]')).to_have_count(0)
        click(page, '#fnsCfufixCatalog button[data-chapter="boards"]')
        expect(page.locator('#fnsCfufixStepTitle')).not_to_be_empty()
        page.keyboard.press('Escape')
        expect(page.locator('#fnsCfufixTour')).to_be_hidden()
        assert not errors and not unexpected, (errors, unexpected)
        print('PASS assistant disabled and damaged tutorial progress: manual replay and Escape still work')
    finally:
        page.context.close()


def exercise_first_visit(browser, html):
    page, errors, unexpected = open_app(browser, html, 'windows', (1280, 800), established=False)
    try:
        baseline = snapshot(page)
        invite = page.locator('#fnsCfufixInvite')
        expect(invite).to_be_visible(timeout=9500)
        click(page, '#fnsCfufixDecline')
        expect(invite).to_be_hidden()
        expect(page.locator('#fnsCfufixTour')).to_be_hidden()
        assert_workspace(page, baseline)
        page.reload()
        page.wait_for_function('typeof started !== "undefined" && started === true')
        # The previous greeting is >5 s; allow enough real time to catch an unwanted re-prompt.
        page.wait_for_timeout(5750)
        expect(invite).to_be_hidden()
        open_tutorial(page)
        expect(page.locator('#fnsCfufixCatalog')).to_be_visible()
        assert not errors and not unexpected, (errors, unexpected)
        print('PASS fresh launch: optional invite, decline persists across restart, replay still available')
    finally:
        page.context.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('html', nargs='?', default=Path(__file__).resolve().parents[2] / 'assets/index.html', type=Path)
    parser.add_argument('--quick', action='store_true')
    parser.add_argument('--shots', type=Path)
    args = parser.parse_args()
    html = args.html.read_text(encoding='utf-8')
    with sync_playwright() as pw:
        launch_args = ['--no-sandbox', '--disable-gpu'] if os.environ.get('CHROMIUM') else []
        with pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'), args=launch_args) as browser:
            exercise_established(browser, html, 'windows', (1366, 800), 'ru', args.shots)
            if not args.quick:
                exercise_established(browser, html, 'linux', (1024, 600), 'en')
                exercise_established(browser, html, 'android', (320, 568), 'ru', args.shots)
                exercise_established(browser, html, 'android', (844, 390), 'en')
                exercise_practice_and_shortcuts(browser, html)
                exercise_in_editor(browser, html)
                exercise_first_visit(browser, html)
                exercise_disabled_and_damaged_state(browser, html)
