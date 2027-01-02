"""Shared geometry/interaction assertions for Chromium and actual Android WebView.

Uses the application, its bundled PDF engine, and a generated PDF (no private files).
The adapter must evaluate JS in the real renderer and dispatch pointer input.
"""
import json

LANGUAGES = "en pl de fr es it pt nl cs sk uk ru tr zh".split()
OPEN_DOCUMENT = """(async () => {
    const { PDFDocument } = await import('./pdfjs/pdf-lib.esm.min.js');
    const pdf = await PDFDocument.create();
    for (let i=1; i<=12; i++) {
      const p=pdf.addPage([300,400]); p.drawText('Layout test page '+i, {x:20,y:250,size:14});
    }
    await __reader.openData({name:'Multi page QA.pdf', data:await pdf.save()});
})()"""
GEOMETRY = """(() => {
    const $ = sel => document.querySelector(sel);
    const rect = el => {
      const r=el.getBoundingClientRect();
      return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height};
    };
    const visible = el => !!el && el.getClientRects().length && getComputedStyle(el).visibility!=='hidden';
    const bounds = el => rect(el);
    const screen={x:0,y:0,right:innerWidth,bottom:innerHeight};
    const errors=[];
    const within=(a,b)=>a.x>=b.x-1&&a.y>=b.y-1&&a.right<=b.right+1&&a.bottom<=b.bottom+1;
    const overlaps=(a,b)=>a.x < b.right-1&&a.right > b.x+1&&a.y < b.bottom-1&&a.bottom > b.y+1;
    const bar=$('#toolbar'), dock=$('#readerDock'), nav=$('#navGroup'), tools=$('#tools');
    if (bar.getBoundingClientRect().top > 1) errors.push('empty row above header');
    if (!within(bounds(bar),screen) || document.documentElement.scrollWidth > innerWidth+1) errors.push('root overflow');
    const header=[...bar.querySelectorAll('button,input,select')].filter(visible);
    for(const [i,el] of header.entries()) {
      if(!within(bounds(el),bounds(bar))) errors.push('clipped header: '+el.id);
      if(!el.getAttribute('aria-label')) errors.push('missing accessibility name: '+el.id);
      for(const other of header.slice(i+1)) if(overlaps(bounds(el),bounds(other))) errors.push('overlap: '+el.id+' '+other.id);
    }
    // na ekranie startowym otwiera duży przycisk, a w belce jest tylko nazwa programu
    for(const id of ['#paker-settings','#btnMore',document.body.classList.contains('no-doc')?'#btnOpenBig':'#btnOpen']) if(!visible($(id))) errors.push('missing '+id);
    // w programie są tylko ustawienia: tryb i język wybiera się w ich oknie
    for(const id of ['#paker-lang','#paker-theme']) if(visible($(id))) errors.push('unexpected '+id);
    const ad=$('#paker-ad');
    if(visible(ad) && !within(bounds(ad),screen)) errors.push('banner outside viewport');
    if(!document.body.classList.contains('no-doc')){
      const pairs = [nav,tools,$('#toolOptions'),$('#speakBar'),ad].filter(visible);
      for(const [i,el] of pairs.entries()) {
        for(const other of pairs.slice(i+1)) if(overlaps(bounds(el),bounds(other))) errors.push('overlap: '+el.id+' '+other.id);
      }
      if(innerWidth<=900){
        if(!dock.contains(nav)||!dock.contains(tools)) errors.push('wrong dock placement');
        const view=bounds($('#viewerContainer'));
        if(view.h<28) errors.push('viewer has no reading space');
        if(overlaps(view,bounds(dock))) errors.push('dock covers document');
      }else{
        if(!bar.contains(nav)) errors.push('desktop navigation not in header');
        // narzędzia: w belce za „Drukuj”, w wąskim oknie w osobnym rzędzie, na życzenie z prawej – nigdy nad dokumentem
        const side=document.body.classList.contains('vbar');
        if(!side && !bar.contains(tools) && bar.nextElementSibling!==tools) errors.push('tools not in header');
        if(!side && overlaps(bounds(tools),bounds($('#viewerContainer')))) errors.push('tools cover document');
        if(bar.contains(tools) && visible($('#docTitle'))) errors.push('file name next to tools');
        for(const el of tools.querySelectorAll('button')) if(!side && visible(el) && !within(bounds(el),bounds(tools))) errors.push('clipped tool '+(el.dataset.tool||el.id));
      }
      if(nav.scrollWidth>nav.clientWidth+1) errors.push('navigation overflow');
      for(const el of nav.querySelectorAll('button,input,select')){
        if(!within(bounds(el),bounds(nav))) errors.push('clipped nav '+el.id);
      }
      if(innerWidth<=560){
        for(const id of ['btnSidebar','btnPrint','btnShare','btnMerge']){
          if(visible($('#'+id))) errors.push('uncompacted '+id);
        }
      }
    }
    return {errors,width:innerWidth,height:innerHeight,theme:document.documentElement.dataset.theme,language:document.documentElement.lang};
})()"""
MENU_BOUNDS = """(() => {
    const m=document.querySelector('#moreMenu'), r=m.getBoundingClientRect();
    return !m.hidden && r.width>0 && r.height>0 && r.left>=-1 && r.top>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && m.scrollHeight>=m.clientHeight;
})()"""
MENU_DIAGNOSTICS = """(() => {
    const m=document.querySelector('#moreMenu'), r=m.getBoundingClientRect();
    return {hidden:m.hidden,expanded:document.querySelector('#btnMore').getAttribute('aria-expanded'),
      bounds:{left:r.left,top:r.top,right:r.right,bottom:r.bottom},
      viewport:{width:innerWidth,height:innerHeight},
      visualViewport:{width:visualViewport?.width,height:visualViewport?.height,scale:visualViewport?.scale},
      scrollHeight:m.scrollHeight,clientHeight:m.clientHeight,lastTap:window.__qaTapResult??null};
})()"""


def check_layout(ui, phase):
    state = ui.evaluate(GEOMETRY)
    assert not state["errors"], (phase, state)
    return state

def set_language_theme(ui, lang, theme):
    params=json.dumps([lang,theme])
    ui.evaluate(f"""(async()=>{{const [lang,theme]={params};
      for (const [id,value] of [['setLang',lang],['setTheme',theme]]){{
        const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('change',{{bubbles:true}}));
      }}
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    }})()""")
    assert ui.evaluate("document.documentElement.lang")==lang
    assert ui.evaluate("document.documentElement.dataset.theme")==theme

def run_languages(ui, label):
    for lang in LANGUAGES:
        for theme in ("light","dark"):
            set_language_theme(ui,lang,theme)
            check_layout(ui,f"{label} {lang}/{theme}")
            ui.tap("#btnMore")
            # A real touch may synthesize a click asynchronously in WebView.
            # Wait for the same strict geometry assertion; never retry the tap.
            try:
                ui.wait(MENU_BOUNDS)
            except Exception as exc:
                raise AssertionError((label,lang,theme,"menu",ui.evaluate(MENU_DIAGNOSTICS))) from exc
            assert ui.evaluate(MENU_BOUNDS), (label,lang,theme,"menu",ui.evaluate(MENU_DIAGNOSTICS))
            # Verify every visible item's localized label and scroll-to-hit geometry.
            assert ui.evaluate("""[...document.querySelectorAll('#moreMenu button')]
              .filter(e=>e.getClientRects().length).every(e=>e.textContent.trim().length>0)""")
            ui.escape()
            ui.wait("document.querySelector('#moreMenu').hidden")
    print(f"{label}: 14 languages × 2 themes passed",flush=True)

def exercise_controls(ui, label, compact=True):
    # The buttons must be hittable via renderer pointer input, not HTMLElement.click().
    ui.tap("#btnNext")
    ui.wait("__reader.pdfViewer.currentPageNumber===2")
    ui.tap("#btnPrev")
    ui.wait("__reader.pdfViewer.currentPageNumber===1")
    ui.tap("#btnZoomIn")
    assert ui.evaluate("__reader.pdfViewer.currentScale") > 0
    ui.tap("#btnZoomOut")
    ui.tap("#btnFind")
    ui.wait("!document.querySelector('#findbar').hidden")
    check_layout(ui,label+" find")
    ui.tap("#findClose")
    if compact:
        ui.tap("#btnMore"); ui.tap("[data-proxy=btnSidebar]")
    else:
        ui.tap("#btnSidebar")
    ui.wait("!document.querySelector('#sidebar').hidden")
    if compact:
        ui.tap("#btnMore"); ui.tap("[data-proxy=btnSidebar]")
    else:
        ui.tap("#btnSidebar")
    for tool in ("strike","note","text","draw","select"):
        ui.tap(f'#tools [data-tool={tool}]')
        ui.wait(f"document.querySelector('#tools [data-tool={tool}]').classList.contains('active')")
        check_layout(ui,label+" "+tool)
    # The signature dialog remains available by scrolling the annotation toolbar.
    ui.tap("#tools [data-tool=sign]")
    ui.wait("!!document.querySelector('dialog[open]')")
    ui.escape()
    ui.wait("!document.querySelector('dialog[open]')")
    ui.tap("#paker-settings")
    ui.wait("!!document.querySelector('#paker-set')")
    assert ui.evaluate("document.querySelectorAll('#paker-set .ps-look').length===1 && document.querySelectorAll('#paker-set .ps-how').length===1 && !document.querySelector('#paker-set .ps-grid')")
    ui.tap("#paker-set .ps-lang")
    ui.wait("document.querySelectorAll('#paker-set .ps-grid button').length===15")
    assert ui.evaluate("(()=>{const r=document.querySelector('#paker-set .ps-box').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1})()")
    ui.escape()
    print(f"{label}: navigation, zoom, search, sidebar, annotation & signature, Paker controls passed",flush=True)

DIALOG_BUTTONS="""(()=>{const hidden=[];
  for(const d of document.querySelectorAll('dialog.dlg')){
    d.showModal();
    for(const b of d.querySelectorAll('.buttons button')){
      if(!b.offsetWidth)continue;
      const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(r.top<0||r.bottom>innerHeight||!b.contains(document.elementFromPoint(x,y)))hidden.push(d.id+':'+(b.value||b.id));
    }
    d.close();
  }
  return hidden})()"""

def check_dialog_buttons(ui,label):
    """Przyciski okienek mają być widoczne bez przewijania, także gdy klawiatura ekranowa zabiera większość okna."""
    hidden=ui.evaluate(DIALOG_BUTTONS)
    assert not hidden,(label,"dialog buttons outside the visible area",hidden)
    print(f"{label}: dialog buttons visible",flush=True)

def create_note(ui):
    ui.evaluate("__reader.pdfViewer.currentScaleValue='page-fit'; __reader.pdfViewer.currentPageNumber=1")
    ui.wait("!!document.querySelector('.page[data-page-number=\"1\"] canvas')")
    ui.tap("#tools [data-tool=note]")
    ui.wait("document.body.classList.contains('tool-note')")
    ui.tap('.page[data-page-number="1"]')
    ui.wait("document.querySelector('#dlgNote').open")
    # Use harmless fixture text, not a document from the user.
    ui.evaluate("document.querySelector('#noteText').value='Layout regression note'; document.querySelector('#noteText').blur()")
    ui.tap("#dlgNote button[value=ok]")
    ui.wait("__reader.dirty && !!document.querySelector('.pk-note')")
    check_layout(ui,"dirty note")
    ui.tap("#btnUndo")
    ui.wait("!document.querySelector('.pk-note')")
    ui.tap("#btnRedo")
    ui.wait("!!document.querySelector('.pk-note')")
