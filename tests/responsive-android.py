#!/usr/bin/env python3
"""Real Android WebView geometry + touch, via ADB and its DevTools renderer endpoint.
Requires a separately built Debug APK, an emulator, and websockets. Never enable
DevTools in production or expose the device's debugging socket outside localhost.
"""
import json
import subprocess
import time
import urllib.request
from websockets.sync.client import connect
from layout_checks import OPEN_DOCUMENT, MENU_BOUNDS, check_layout, run_languages, exercise_controls, create_note

PACKAGE="io.github.jkusa87art.pakerreader"

def adb(*args):
    return subprocess.check_output(["adb",*args],text=True).strip()

def retry(fn,seconds=40):
    until=time.monotonic()+seconds
    last=None
    while time.monotonic()<until:
        try:
            result=fn()
            if result: return result
        except Exception as e: last=e
        time.sleep(.15)
    raise AssertionError(f"Timed out: {last}")

class UI:
    def __init__(self):
        pid=retry(lambda:adb("shell","pidof",PACKAGE))
        adb("forward","tcp:9228","localabstract:webview_devtools_remote_"+pid)
        def get_page():
            with urllib.request.urlopen("http://127.0.0.1:9228/json/list",timeout=3) as r:
                return next((x for x in json.load(r) if x.get("type")=="page" and "appassets.androidplatform.net" in x.get("url","")),None)
        target=retry(get_page)
        url=target["webSocketDebuggerUrl"].replace("localhost:9228","127.0.0.1:9228")
        self.ws=connect(url,open_timeout=15,max_size=16*1024*1024)
        self.n=0
        print("Native WebView target:",target["url"],flush=True)
    def call(self,method,**params):
        self.n+=1; n=self.n
        self.ws.send(json.dumps({"id":n,"method":method,"params":params}))
        while True:
            data=json.loads(self.ws.recv(timeout=60))
            if data.get("id")!=n: continue
            if "error" in data: raise RuntimeError(data["error"])
            return data.get("result",{})
    def evaluate(self,js):
        data=self.call("Runtime.evaluate",expression=js,returnByValue=True,awaitPromise=True,userGesture=True)
        if "exceptionDetails" in data: raise RuntimeError(data["exceptionDetails"])
        return data.get("result",{}).get("value")
    def wait(self,js): return retry(lambda:self.evaluate(js))
    def tap(self,sel,wait_click=True):
        # Scroll real overflow containers first; fail if centered hit misses the actual control.
        js=json.dumps(sel)
        self.wait(f"!!document.querySelector({js})?.getClientRects().length")
        pos=self.evaluate(f"""(async()=>{{const e=document.querySelector({js});
          if(!e||!e.getClientRects().length||e.disabled) throw Error('missing/disabled '+{js});
          e.scrollIntoView({{block:'nearest',inline:'center'}});
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          const hit=document.elementFromPoint(x,y);
          if(!e.contains(hit))throw Error('blocked '+{js}+' by '+(hit?.id||hit?.className));
          // Chromium's touchEnd command may finish before a trusted DOM click.
          // The capture listener observes it; it does not dispatch any event.
          window.__qaTapResult=null;
          document.addEventListener('click',ev=>{{
            window.__qaTapResult={{selector:{js},trusted:ev.isTrusted,matched:e.contains(ev.target),actual:ev.target.id||ev.target.nodeName}};
          }},{{once:true,capture:true}});
          return {{x,y}};
        }})()""")
        self.call("Input.dispatchTouchEvent",type="touchStart",touchPoints=[pos])
        self.call("Input.dispatchTouchEvent",type="touchEnd",touchPoints=[])
        if wait_click:
            try: self.wait("!!window.__qaTapResult")
            except Exception as exc:
                raise AssertionError(f"No click delivered for {sel} at {pos}") from exc
            result=self.evaluate("window.__qaTapResult")
            assert result["trusted"] and result["matched"], (sel,pos,result)
    def escape(self):
        # Real system Back; wait for its native-to-JS callback, not a synthetic KeyboardEvent.
        adb("shell","input","keyevent","KEYCODE_BACK")
        time.sleep(.25)

def foreground():
    output=adb("shell","dumpsys","activity","activities")
    return "\n".join(line for line in output.splitlines() if "ResumedActivity" in line)

def rotation_state(ui):
    # Keep diagnostics to this isolated emulator; the guest has only generated fixtures.
    info=adb("shell","dumpsys","display")
    display=[line.strip() for line in info.splitlines()
             if "rotation" in line.lower() and ("displayinfo" in line.lower()
                                               or "mRotation" in line or "rotation=" in line)]
    viewport=ui.evaluate("""({width:innerWidth,height:innerHeight,
      dpr:devicePixelRatio,type:screen.orientation?.type,angle:screen.orientation?.angle,
      visibility:document.visibilityState})""")
    return {"foreground":foreground(),"rotationMode":adb("shell","wm","user-rotation"),
            "display":display[:12],"viewport":viewport}


def rotate_landscape(ui):
    # Request a real WindowManager rotation, as opposed to a settings database
    # write that the display policy may not apply immediately (API 35).
    # In particular don't override activity orientation restrictions or inject
    # fake CSS viewport dimensions to make this assertion pass.
    assert PACKAGE in foreground(), foreground()
    print("Before real rotation:",json.dumps(rotation_state(ui)),flush=True)
    adb("shell","wm","user-rotation","lock","1")
    try:
        ui.wait("innerWidth>innerHeight")
    except Exception as exc:
        raise AssertionError(("WindowManager rotation did not produce landscape",
                              rotation_state(ui))) from exc
    state=rotation_state(ui)
    assert PACKAGE in state["foreground"], state
    assert state["viewport"]["width"]>state["viewport"]["height"], state
    print("After real rotation:",json.dumps(state),flush=True)


def focused_window():
    output=adb("shell","dumpsys","window")
    return "\n".join(line.strip() for line in output.splitlines()
                     if "mCurrentFocus=" in line or "mFocusedApp=" in line)


def wait_focused(*packages):
    def identify():
        current=foreground()
        window=focused_window()
        for pkg in packages:
            # Require both a resumed activity and the focused actual window.
            # During chooser transitions, a resumed activity alone can precede
            # focus and BACK can then be delivered elsewhere.
            if pkg + "/" in current and any(
                "mCurrentFocus=" in line and pkg + "/" in line
                for line in window.splitlines()
            ):
                return {"activity":current,"window":window}
        return None
    try:
        retry(identify)
        time.sleep(.35)
        return retry(identify)
    except Exception as exc:
        raise AssertionError(("Focus not settled",packages,foreground(),focused_window())) from exc


def require_external(ui,selector,kind):
    ui.tap(selector,wait_click=False)
    # Native activity can pause WebView before its DOM result can be queried;
    # the system picker/chooser transition is stronger evidence of this tap.
    expected={
        "Open":("com.google.android.documentsui","com.android.documentsui"),
        "Save":("com.google.android.documentsui","com.android.documentsui"),
        "Share":("com.android.intentresolver","com.google.android.intentresolver","android"),
        "Print":("com.android.printspooler","com.google.android.printspooler"),
    }[kind]
    assert PACKAGE not in expected
    active=wait_focused(*expected)
    assert PACKAGE not in active["activity"], active
    expected_activity={"Open":"PickActivity","Save":"PickActivity",
                       "Share":"ChooserActivity","Print":"PrintActivity"}[kind]
    assert expected_activity in active["activity"], active
    print(kind+" launched focused native UI: "+json.dumps(active),flush=True)
    adb("shell","input","keyevent","KEYCODE_BACK")
    wait_focused(PACKAGE)
    ui.wait("!document.body.inert")

def main():
    # 320dp, portrait, and offline banner fixture rendered by real Paker SDK; no network/private data.
    adb("shell","wm","density","320")
    adb("shell","wm","size","640x1400")
    adb("shell","wm","user-rotation","lock","0")
    adb("shell","settings","put","system","font_scale","1.0")
    adb("shell","svc","wifi","disable")
    adb("shell","svc","data","disable")
    adb("shell","monkey","-p",PACKAGE,"-c","android.intent.category.LAUNCHER","1")
    ui=UI()
    try:
        ui.wait("!!window.__reader")
        ui.evaluate("""localStorage.setItem('paker-banners',JSON.stringify({banners:[{id:'layout-test',title:'QA banner',text:'Local fixture'}]}))""")
        ui.call('Page.reload')
        ui.wait("!!window.__reader && !!document.querySelector('#paker-ad') && !document.querySelector('#paker-ad').hidden")
        assert ui.evaluate("innerWidth")<=360
        assert ui.evaluate("document.body.classList.contains('android')")
        check_layout(ui,"native welcome")
        require_external(ui,"#btnOpen","Open")
        ui.evaluate(OPEN_DOCUMENT)
        ui.wait("__reader.pdfViewer.pagesCount===12 && !!document.querySelector('#viewer .page canvas')")
        assert ui.evaluate("getComputedStyle(document.querySelector('#paker-ad')).display")!="none"
        run_languages(ui,"native portrait")
        exercise_controls(ui,"native portrait",compact=True)
        ui.tap("#btnMore")
        ui.escape()
        ui.wait("document.querySelector('#moreMenu').hidden")
        assert ui.evaluate("__reader.pdfViewer.pagesCount") == 12
        # Native share, print and save-as picker; cancel, then retain the document.
        for btn,kind in (("btnShare","Share"),("btnPrint","Print")):
            ui.tap("#btnMore"); require_external(ui,f"[data-proxy={btn}]",kind)
        require_external(ui,"#btnSave","Save")
        adb("shell","settings","put","system","font_scale","1.8")
        ui.wait("parseFloat(document.documentElement.style.getPropertyValue('--ui-scale'))>1.5")
        run_languages(ui,"native enlarged text")
        ui.tap("#btnMore"); ui.wait(MENU_BOUNDS)
        rotate_landscape(ui)
        ui.wait(MENU_BOUNDS)
        assert ui.evaluate(MENU_BOUNDS)
        ui.escape()
        ui.wait("document.querySelector('#moreMenu').hidden")
        run_languages(ui,"native landscape enlarged text")
        exercise_controls(ui,"native landscape",compact=False)
        # On a dirty document: Back opens the existing confirmation, a second Back cancels.
        create_note(ui)
        ui.tap("#btnMore")
        ui.escape()
        ui.wait("document.querySelector('#moreMenu').hidden && __reader.dirty")
        ui.escape()
        ui.wait("document.querySelector('#dlgConfirm').open")
        ui.escape()
        ui.wait("!document.querySelector('#dlgConfirm').open && __reader.dirty")
        ui.escape()
        ui.wait("document.querySelector('#dlgConfirm').open")
        ui.tap("#dlgConfirm button[value=discard]")
        ui.wait("document.body.classList.contains('no-doc')")
        ui.escape()
        retry(lambda:PACKAGE not in foreground())
        print("Native system Back and orientation passed",flush=True)
    finally:
        ui.ws.close()
        adb("forward","--remove","tcp:9228")
        adb("shell","wm","size","reset")
        adb("shell","wm","density","reset")
        adb("shell","settings","put","system","font_scale","1.0")
        adb("shell","wm","user-rotation","free")
        adb("shell","svc","wifi","enable")
        adb("shell","svc","data","enable")

if __name__=="__main__": main()
