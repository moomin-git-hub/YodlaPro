from playwright.sync_api import sync_playwright
import time, sys, re
import os
URL=os.environ.get('APP_URL', 'http://localhost:3001/')
R=[]
def chk(name, ok, extra=''): R.append(('OK   ' if ok else 'FAIL ')+name+('' if ok else '  →  '+str(extra)[:220]))
def run(pg,w,errs):
    ed=pg.locator('.rich-edit').nth(0); tb=ed.locator('xpath=..').locator('div.no-scrollbar').first
    H=lambda: ed.inner_html()
    def B(n): tb.get_by_label(n, exact=True).click(); w(120)
    def act(n): return 'bg-brand-500/15' in (tb.get_by_label(n, exact=True).get_attribute('class') or '')
    def reset(html=''):
        ed.evaluate("(e,h)=>{e.innerHTML=h;e.dispatchEvent(new Event('input',{bubbles:true}))}", html); ed.click(); pg.keyboard.press('Control+End'); w(80)
    def sel(word):
        ed.evaluate("""(e,w)=>{const t=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let n;while(n=t.nextNode()){const i=n.textContent.indexOf(w);if(i>=0){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+w.length);const s=getSelection();s.removeAllRanges();s.addRange(r);return}}}""", word); w(80)
    def wrapped(tagre, word): return re.search(r'<('+tagre+r')[^>]*>(<[^>]+>)*'+'\u200b?'+re.escape(word), H()) is not None
    inline=[('Bold','b|strong'),('Italic','i|em'),('Underline','u'),('Strikethrough','s|strike|del'),('Subscript','sub'),('Superscript','sup'),('Code','code')]
    for name,tag in inline:
        reset('hello world'); sel('world'); B(name)
        chk(f'{name}: selection on', wrapped(tag,'world'), H()); chk(f'{name}: active on selection', act(name))
        sel('world'); B(name); chk(f'{name}: selection off', not wrapped(tag,'world'), H())
        reset('hello'); B(name); chk(f'{name}: caret toggle active', act(name)); pg.keyboard.type('X'); chk(f'{name}: typed text formatted', wrapped(tag,'X'), H())
        B(name); pg.keyboard.type('Y'); chk(f'{name}: toggle off then typed plain', not wrapped(tag,'Y') and 'Y' in ed.inner_text(), H())
        chk(f'{name}: no placeholder text', 'code' not in ed.inner_text() if name!='Code' else ed.inner_text().replace('​','') in ('helloXY',), repr(ed.inner_text()))
    # colour / highlight
    for name,prop in [('Text colour','color'),('Highlight','background')]:
        reset('hello world'); sel('world'); tb.get_by_label(name, exact=True).click(); w(150); pg.locator('[data-pop] button').nth(2).click(); w(100)
        chk(f'{name}: selection', prop in H() and 'world' in H(), H())
        reset('hello'); tb.get_by_label(name, exact=True).click(); w(150); pg.locator('[data-pop] button').nth(2).click(); w(100); pg.keyboard.type('Z')
        chk(f'{name}: caret then type', re.search(prop+r'[^>]*>Z', H()) is not None, H())
        if name=='Highlight':
            sel('Z'); tb.get_by_label(name, exact=True).click(); w(150); pg.locator('[data-pop] button').last.click(); w(100)
            chk('Highlight: remove (no colour)', 'background' not in H() or 'transparent' in H() and False, H())
    # heading
    reset('Title'); B('Heading'); chk('Heading on', '<h3>Title</h3>' in H(), H()); chk('Heading active', act('Heading'))
    pg.keyboard.press('End'); pg.keyboard.press('Enter'); pg.keyboard.type('body'); chk('Heading: Enter makes normal line', re.search(r'<h3>[^<]*body', H()) is None, H())
    sel('Title'); B('Heading'); chk('Heading off', '<h3>Title' not in H(), H())
    # lists
    for name,tag in [('Bullets','ul'),('Numbered','ol')]:
        reset('one'); B(name); pg.keyboard.press('End'); pg.keyboard.press('Enter'); pg.keyboard.type('two')
        chk(f'{name}: two items', f'<{tag}><li>one</li><li>two</li></{tag}>' in H(), H()); chk(f'{name}: active', act(name))
        pg.keyboard.press('Enter'); pg.keyboard.press('Enter'); pg.keyboard.type('after'); chk(f'{name}: double Enter exits list', re.search(r'<li>after', H()) is None, H())
        sel('two'); B(name); chk(f'{name}: off for item', H().count('<li>')<=1, H())
    # undo / redo after formatting
    reset(''); pg.keyboard.type('abc'); sel('abc'); B('Bold'); B('Undo'); u=H(); B('Redo'); r=H()
    chk('Undo formatting', '<b>' not in u, u); chk('Redo formatting', '<b>abc</b>' in r, r)
    reset(''); pg.keyboard.type('xyz'); B('Undo'); chk('Undo typing', 'xyz' not in ed.inner_text(), H())
    # link
    reset('go site'); sel('site'); B('Link'); pg.get_by_role('dialog').locator('input').fill('https://example.com'); pg.get_by_role('dialog').get_by_role('button', name='Insert').click(); w(200)
    chk('Link on selection', re.search(r'<a [^>]*href="https://example.com"[^>]*>site</a>', H()) is not None, H())
    reset('x '); B('Link'); pg.get_by_role('dialog').locator('input').fill('https://a.uz'); pg.get_by_role('dialog').get_by_role('button', name='Insert').click(); w(200)
    chk('Link at caret', 'href="https://a.uz"' in H() and H().index('x')<H().index('a.uz'), H())
    pg.keyboard.type('after'); chk('typing after link not linked', re.search(r'after</a>', H()) is None, H())
    # formula
    reset('f: '); B('Formula (LaTeX)'); pg.get_by_role('dialog').locator('input').fill('x^2'); pg.get_by_role('dialog').get_by_role('button', name='Insert').click(); w(200)
    chk('Formula inserted at caret', '$x^2$' in ed.inner_text() and ed.inner_text().startswith('f:'), H())
    # clear formatting
    reset('<b>bold</b> <i>it</i> <span style="color: red">red</span>'); sel('bold'); B('Clear formatting'); chk('Clear formatting selection', '<b>' not in H(), H())
    reset('<b>bold</b> <i>it</i> <span style="color: red">red</span>'); B('Clear formatting'); chk('Clear formatting with no selection clears all', '<b>' not in H() and '<i>' not in H() and 'color' not in H(), H())
    # image
    reset('pic '); 
    with pg.expect_file_chooser() as fc: B('Add image')
    import base64; open('/tmp/p.png','wb').write(base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='))
    fc.value.set_files('/tmp/p.png'); w(800); chk('Add image', '<img' in H(), H())
    # HTML source toggle
    reset('abc'); tb.get_by_role('button', name='HTML').click(); w(150); ta=pg.locator('textarea.font-mono').first
    ta.fill('<b>src</b>'); pg.get_by_role('button', name='Done').first.click(); w(200); ed=pg.locator('.rich-edit').nth(0)
    chk('HTML mode round-trip', '<b>src</b>' in ed.inner_html(), ed.inner_html())
    # AI popup opens
    tb.get_by_label('AI', exact=True).click(); w(150); chk('AI menu opens', pg.locator('[data-pop]').count()>0); pg.keyboard.press('Escape'); w(100); chk('AI menu closes on Esc', pg.locator('[data-pop]').count()==0)
    # Make blank
    ed=pg.locator('.rich-edit').nth(0); reset('Paris is capital'); sel('Paris'); tb.get_by_role('button', name='Make blank').click(); w(150)
    chk('Make blank wraps selection', '{{c1::Paris}}' in ed.inner_text(), ed.inner_text())
    sel('capital'); pg.keyboard.press('Control+Shift+C'); w(150); chk('Ctrl+Shift+C next blank', '{{c2::capital}}' in ed.inner_text(), ed.inner_text())

with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':390,'height':850}); w=pg.wait_for_timeout
    errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); w(800)
    if pg.get_by_role('button', name='Skip').count(): pg.get_by_role('button', name='Skip').click()
    if pg.get_by_role('button', name='Sign up').count():
        pg.get_by_role('button', name='Sign up').click()
        pg.locator('input[autocomplete=name]').fill('V'); pg.locator('input[type=email]').fill(f'b{time.time()}@x.uz'); pg.locator('input[autocomplete=new-password]').fill('secret123')
        pg.locator('form button[type=submit]').click(); w(1500)
    for n in ["I've saved it", 'Get started']:
        if pg.get_by_role('button', name=n).count(): pg.get_by_role('button', name=n).click(); w(500)
    pg.goto(URL+'#/card/new'); w(800)
    try:
        run(pg,w,errs)
    finally:
        print('\n'.join(R)); print('pageerrors', errs)
    b.close()
import sys
sys.exit(1 if any(x.startswith('FAIL') for x in R) else 0)
