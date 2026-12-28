#!/usr/bin/env python3
"""Real Chromium tests. Real PDF viewer; native Android bridge is simulated here only."""
import functools
import http.server
import json
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
from layout_checks import OPEN_DOCUMENT, MENU_BOUNDS, check_layout, run_languages, exercise_controls, create_note, check_dialog_buttons, set_language_theme

class UI:
    def __init__(self,page,touch=False):
        self.page=page
        self.touch=touch
    def evaluate(self,js): return self.page.evaluate(js)
    def wait(self,js): self.page.wait_for_function(js)
    def tap(self,sel):
        target=self.page.locator(sel)
        target.scroll_into_view_if_needed()
        # Playwright waits for the genuine hit target (no force).
        if self.touch: target.tap()
        else: target.click()
    def escape(self): self.page.keyboard.press("Escape")

class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

def main():
    directory=Path(__file__).resolve().parents[1]/"web"
    with http.server.ThreadingHTTPServer(("127.0.0.1",0), functools.partial(Handler,directory=directory)) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as p:
            params={"args":["--no-sandbox"]}
            if os.environ.get("CHROMIUM_PATH"): params["executable_path"]=os.environ["CHROMIUM_PATH"]
            browser=p.chromium.launch(**params)
            for platform in ("android","windows","linux"):
                ua="Mozilla/5.0 (Linux; Android 15; Pixel; wv) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36" if platform=="android" else f"Mozilla/5.0 ({'Windows NT 10.0; Win64; x64' if platform=='windows' else 'X11; Linux x86_64'}; wv) AppleWebKit/537.36 Chrome/131 Safari/537.36"
                context=browser.new_context(viewport={"width":320 if platform=="android" else 1366,"height":700},user_agent=ua,has_touch=platform=="android",is_mobile=platform=="android")
                bridge="""window.messages=[];const send=s=>{let m=JSON.parse(s);messages.push(m);if(m.cmd==='save')setTimeout(()=>PakerReader.receive({event:'saved',name:m.name,path:'qa.pdf'}),0);};"""
                bridge+= "window.PakerHost={postMessage:send};" if platform=="android" else "window.external.sendMessage=send;window.external.receiveMessage=()=>{};"
                context.add_init_script(bridge)
                context.route("https://pakersoft.com/**",lambda r:r.fulfill(status=200,json={"banners":[{"id":"layout-test","title":"QA banner","text":"Local test data"}]}))
                page=context.new_page(); ui=UI(page,touch=platform=="android")
                page.goto(f"http://127.0.0.1:{server.server_port}/")
                ui.wait("!!window.__reader")
                ui.evaluate(f"PakerReader.receive({json.dumps({'event':'info','platform':platform,'merge':platform=='windows'})})")
                check_layout(ui,platform+" welcome")
                before=page.viewport_size
                for w,h in ((360,330),(320,250),(780,190)):  # telefon z otwartą klawiaturą, pionowo i bokiem
                    page.set_viewport_size({"width":w,"height":h})
                    ui.wait(f"innerWidth==={w} && innerHeight==={h}")
                    check_dialog_buttons(ui,f"{platform} {w}x{h}")
                page.set_viewport_size(before)
                ui.wait(f"innerWidth==={before['width']}")
                ui.tap("#btnOpenBig"); ui.wait("messages.some(m=>m.cmd==='open')")
                ui.evaluate(OPEN_DOCUMENT)
                ui.wait("__reader.pdfViewer.pagesCount===12 && !document.querySelector('#loading').hidden===false")
                ui.wait("document.querySelector('#viewer .page canvas')!==null")
                # Resize an already open menu across the compact breakpoint.
                ui.tap("#btnMore"); ui.wait(MENU_BOUNDS)
                page.set_viewport_size({"width":1024,"height":600})
                ui.wait("innerWidth===1024 && innerHeight===600")
                ui.wait(MENU_BOUNDS)
                assert ui.evaluate(MENU_BOUNDS)
                ui.escape()
                ui.wait("document.querySelector('#moreMenu').hidden")
                sizes=[(320,640),(360,720),(412,915),(640,360),(844,390),(320,320)] if platform=="android" else [(1366,768),(1920,1080),(1024,600),(1280,720),(1440,900),(1601,900),(901,640)]
                for w,h in sizes:
                    page.set_viewport_size({"width":w,"height":h})
                    ui.wait(f"innerWidth==={w} && innerHeight==={h}")
                    ui.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
                    for zoom in (1,1.8):
                        ui.evaluate(f"document.documentElement.style.setProperty('--ui-scale','{zoom}')")
                        run_languages(ui,f"{platform} {w}x{h} text {zoom}")
                    ui.evaluate("document.documentElement.style.setProperty('--ui-scale','1')")
                    if platform!="android" and w>=1280:
                        set_language_theme(ui,"pl","light")
                        assert ui.evaluate("document.querySelector('#toolbar').contains(document.querySelector('#tools'))"),(w,"tools should fit in the header")
                    if platform!="android" and w==1366:
                        ui.tap("#btnBarPos"); ui.wait("document.body.classList.contains('vbar') && document.querySelector('#readerDock').contains(document.querySelector('#tools'))")
                        check_layout(ui,platform+" tools on the right")
                        ui.tap("#btnBarPos"); ui.wait("document.querySelector('#toolbar').contains(document.querySelector('#tools'))")
                        check_layout(ui,platform+" tools back in the header")
                    if platform=="android" and w<=560:
                        for action,cmd in (("btnPrint","print"),("btnShare","share")):
                            ui.tap("#btnMore"); ui.tap(f"[data-proxy={action}]")
                            ui.wait(f"messages.some(m=>m.cmd==='{cmd}')")
                    if (platform=="android" and w==320 and h==640) or (platform!="android" and w==1366):
                        exercise_controls(ui,platform,compact=platform=="android")
                        create_note(ui)
                        ui.tap("#btnSave")
                        ui.wait("messages.some(m=>m.cmd==='save') && !document.body.inert && !__reader.dirty")
                        ui.wait("__reader.pdfDoc.getPage(1).then(p=>p.getAnnotations()).then(a=>a.some(x=>x.contentsObj?.str==='Layout regression note'))")
                        print(platform+": note, undo/redo and saved annotation survived PDF reload",flush=True)
                context.close()
            browser.close()

if __name__=="__main__": main()
