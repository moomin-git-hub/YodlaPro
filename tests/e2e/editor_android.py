from playwright.sync_api import sync_playwright
import re, sys
R=[]
def chk(n, ok, x=''): R.append(('OK   ' if ok else 'FAIL ')+n+('' if ok else '  →  '+str(x)[:200]))
import pathlib
P=(pathlib.Path(__file__).resolve().parents[2] / 'android/app/src/main/assets/katex/editor.html').as_uri()
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':390,'height':800}); w=pg.wait_for_timeout
    errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("window.__ev=[];window.Android={onChange(h){window.__last=h},onHeight(){},pickImage(){__ev.push('pick')},ai(a){__ev.push('ai:'+a)},cloze(){__ev.push('cloze')},occlusion(){__ev.push('occ')}}")
    pg.goto(P); w(300)
    pg.evaluate("setup({labels:{makeCloze:'Make blank',occlusion:'Image occlusion',done:'Done',ai_answer:'Answer',ai_question:'Q',ai_example:'E',ai_explanation:'X',ai_improve:'I',image:'Image'},ai:true,dark:false,placeholder:'Question',big:true,error:false,cloze:true,occ:true})")
    ed=pg.locator('#ed'); H=lambda: ed.inner_html(); last=lambda: pg.evaluate("window.__last")
    def B(n): pg.locator(f'#bar button[aria-label="{n}"]').click(); w(80)
    def act(n): return 'on' in (pg.locator(f'#bar button[aria-label="{n}"]').get_attribute('class') or '')
    def reset(h=''):
        pg.evaluate("h=>setHtml(h)", h); ed.click(); pg.keyboard.press('Control+End'); w(60)
    def sel(word):
        ed.evaluate("""(e,w)=>{const t=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let n;while(n=t.nextNode()){const i=n.textContent.indexOf(w);if(i>=0){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+w.length);const s=getSelection();s.removeAllRanges();s.addRange(r);return}}}""", word); w(80)
    wr=lambda tg,wd: re.search(r'<('+tg+r')[^>]*>(<[^>]+>)*​?'+re.escape(wd), H()) is not None
    # compact when not focused
    pg.evaluate("document.activeElement.blur()"); w(100)
    chk('compact: format buttons hidden when unfocused', not pg.locator('#bar button[aria-label="Bold"]').is_visible())
    ed.click(); w(100); chk('full toolbar when focused', pg.locator('#bar button[aria-label="Bold"]').is_visible())
    for name,tag in [('Bold','b|strong'),('Italic','i|em'),('Underline','u'),('Strikethrough','s|strike|del'),('Subscript','sub'),('Superscript','sup'),('Code','code')]:
        reset('hello world'); sel('world'); B(name); chk(f'{name}: selection on', wr(tag,'world'), H()); chk(f'{name}: active', act(name))
        sel('world'); B(name); chk(f'{name}: selection off', not wr(tag,'world'), H())
        reset('hello'); B(name); chk(f'{name}: caret active', act(name)); pg.keyboard.type('X'); chk(f'{name}: typed formatted', wr(tag,'X'), H())
        B(name); pg.keyboard.type('Y'); chk(f'{name}: off then plain', not wr(tag,'Y'), H())
        chk(f'{name}: no stray text', ed.inner_text().replace('​','')=='helloXY', repr(ed.inner_text()))
    for name,prop in [('Colour','color'),('Highlight','background')]:
        reset('hello world'); sel('world'); B(name); pg.locator('#pop button').nth(2).click(); w(80); chk(f'{name}: selection', prop in H(), H())
    reset('Title'); B('Heading'); chk('Heading on', '<h3>Title</h3>' in H(), H()); chk('Heading active', act('Heading')); B('Heading'); chk('Heading off', '<h3>' not in H(), H())
    for name,tag in [('Bullets','ul'),('Numbered','ol')]:
        reset('one'); B(name); pg.keyboard.press('End'); pg.keyboard.press('Enter'); pg.keyboard.type('two'); chk(f'{name}', f'<{tag}><li>one</li><li>two</li></{tag}>' in H(), H()); chk(f'{name} active', act(name))
    reset(''); pg.keyboard.type('abc'); sel('abc'); B('Bold'); B('Undo'); u=H(); B('Redo'); r=H(); chk('Undo', '<b>' not in u, u); chk('Redo', '<b>abc</b>' in r, r)
    reset('go site'); sel('site'); B('Link'); pg.locator('#lnk').fill('example.com'); pg.locator('#pop button', has_text='OK').click(); w(100); chk('Link selection', 'href="https://example.com"' in H(), H())
    reset('x '); B('Link'); pg.locator('#lnk').fill('https://a.uz'); pg.locator('#pop button', has_text='OK').click(); w(100); chk('Link at caret', 'href="https://a.uz"' in H(), H())
    reset('f: '); B('Formula'); pg.locator('#fx').fill('x^2'); pg.locator('#pop button', has_text='OK').click(); w(100); chk('Formula', '$x^2$' in ed.inner_text() and ed.inner_text().startswith('f:'), H())
    reset('<b>bold</b> <i>it</i> <span style="color: red">red</span>'); B('Clear formatting'); chk('Clear all (no selection)', '<b>' not in H() and '<i>' not in H() and 'color' not in H(), H())
    reset('Paris is capital'); sel('Paris'); B('Make blank'); chk('Make blank', '{{c1::Paris}}' in ed.inner_text(), ed.inner_text()); sel('capital'); pg.keyboard.press('Control+Shift+C'); w(80); chk('Ctrl+Shift+C', '{{c2::capital}}' in ed.inner_text(), ed.inner_text())
    chk('cloze callback', pg.evaluate("__ev").count('cloze')==2, pg.evaluate("__ev"))
    B('Image occlusion'); chk('occlusion callback', 'occ' in pg.evaluate("__ev"))
    B('Image'); chk('image callback', 'pick' in pg.evaluate("__ev"))
    pg.evaluate("insertImage('file:///x.png')"); chk('insertImage', '<img' in H(), H())
    B('AI'); pg.locator('#pop button', has_text='Answer').click(); chk('AI action', 'ai:answer' in pg.evaluate("__ev"))
    reset(''); ed.click()
    pg.evaluate("""()=>{const dt=new DataTransfer();dt.setData('text/html','<b style="font-weight:normal;" id="docs-internal-guid-x"><p><span style="font-weight:400">able to </span><span style="font-weight:700">recover</span></p></b>');document.getElementById('ed').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}"""); w(100)
    chk('Docs paste', H().count('<b>')==1 and 'able to' in H() and not H().startswith('<b'), H())
    reset(''); pg.evaluate("""()=>{const dt=new DataTransfer();dt.setData('text/html','<div class="hidden"><h1>Big</h1></div>');document.getElementById('ed').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}"""); w(100)
    chk('web paste no classes', 'class=' not in H() and '<h3>Big</h3>' in H(), H())
    ed.click(); pg.keyboard.press('Control+a'); pg.keyboard.press('Backspace'); w(80); chk('placeholder returns', H()=='' and last()=='', repr(H()))
    reset('abc'); B('HTML'); pg.locator('#src').fill('<b>src</b>'); pg.locator('#bar button.txt').click(); w(80); chk('HTML round-trip', '<b>src</b>' in H() and last()=='<b>src</b>', H())
    reset('hello'); B('Code'); pg.keyboard.type('X'); chk('emit strips zwsp', '​' not in last(), repr(last()))
    print('\n'.join(R)); print('errors', errs)
    b.close()
sys.exit(1 if any(x.startswith('FAIL') for x in R) or errs else 0)
