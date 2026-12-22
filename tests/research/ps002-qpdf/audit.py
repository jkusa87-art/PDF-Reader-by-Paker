"""Research-only experiment with installed libqpdf; never opens user input."""
import ctypes as C, tempfile, hashlib
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from pypdf.constants import UserAccessPermissions as P
from pypdf.annotations import Text
from pypdf.generic import (
    NameObject as N, TextStringObject as S, DictionaryObject as D,
    ArrayObject as A, NumberObject as I, DecodedStreamObject,
)
lib=C.CDLL("libqpdf.so.30")
ptr=C.c_void_p; oh=C.c_uint; b=C.c_char_p
def bind(name, result, *args):
    f=getattr(lib,"qpdf_"+name); f.restype=result; f.argtypes=args; return f
version=bind("get_qpdf_version",b)
init=bind("init",ptr)
cleanup=bind("cleanup",None,C.POINTER(ptr))
read=bind("read",C.c_int,ptr,b,b)
error=bind("has_error",C.c_int,ptr)
warning=bind("more_warnings",C.c_int,ptr)
recover=bind("set_attempt_recovery",None,ptr,C.c_int)
silence=bind("silence_errors",None,ptr)
checked=bind("check_pdf",C.c_int,ptr)
encrypted=bind("is_encrypted",C.c_int,ptr)
assembly=bind("allow_modify_assembly",C.c_int,ptr)
page_count=bind("get_num_pages",C.c_int,ptr)
page=bind("get_page_n",oh,ptr,C.c_size_t)
has=bind("oh_has_key",C.c_int,ptr,oh,b)
key=bind("oh_get_key",oh,ptr,oh,b)
isint=bind("oh_is_integer",C.c_int,ptr,oh)
intval=bind("oh_get_int_value",C.c_longlong,ptr,oh)
newint=bind("oh_new_integer",oh,ptr,C.c_longlong)
replace=bind("oh_replace_key",None,ptr,oh,b,oh)
initwrite=bind("init_write",C.c_int,ptr,b)
preserve=bind("set_preserve_encryption",None,ptr,C.c_int)
write=bind("write",C.c_int,ptr)
object_mode=bind("set_object_stream_mode",None,ptr,C.c_int)
def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def fixture(path, alg, flags, signed=False):
    w=PdfWriter()
    for _ in range(3): w.add_blank_page(220,310)
    # Inherited rotation on page tree, overridden on one page.
    pages=w._pages.get_object(); pages[N("/Rotate")]=I(90)
    w.pages[1][N("/Rotate")]=I(270)
    for i,p in enumerate(w.pages):
        content=DecodedStreamObject()
        content.set_data(f"q 0.1 0.5 0.9 rg {10+i} 10 70 40 re f Q".encode())
        p[N("/Contents")]=w._add_object(content)
    w.add_annotation(0,Text(rect=(20,30,40,60),text="synthetic-comment-secret"))
    field=D({N("/Type"):N("/Annot"),N("/Subtype"):N("/Widget"),N("/FT"):N("/Tx"),
             N("/T"):S("synthetic-field"),N("/V"):S("synthetic-value-secret"),
             N("/Rect"):A([I(50),I(80),I(150),I(110)]), N("/P"):w.pages[1].indirect_reference})
    if signed: field[N("/FT")]=N("/Sig")
    field_ref=w._add_object(field)
    w.pages[1][N("/Annots")]=A([field_ref])
    w._root_object[N("/AcroForm")]=w._add_object(D({N("/Fields"):A([field_ref])}))
    w.add_metadata({"/Title":"synthetic title secret"})
    w.add_attachment("synthetic.txt",b"synthetic attachment secret")
    w.add_outline_item("synthetic bookmark secret",1)
    w.encrypt("synthetic-read","synthetic-owner",algorithm=alg,permissions_flag=flags)
    w.write(path)

def with_object_streams(src,dst):
    q=ptr(init()); silence(q); recover(q,0)
    try:
        assert read(q,bytes(src),b"synthetic-owner")==0
        assert initwrite(q,bytes(dst))==0
        preserve(q,1)
        object_mode(q,2)  # qpdf_o_generate, validated below
        assert write(q)==0 and not error(q) and not warning(q)
    finally: cleanup(C.byref(q))
    assert b"/ObjStm" in dst.read_bytes()
    assert data(src,"synthetic-read")==data(dst,"synthetic-read")

def attempt(src,dst,password):
    # For research, explicit independent conservative permission and signature gate.
    # A product would need a strict native gate covering all PDF signatures/XFA and
    # authentication, unsupported algorithms, size limits and malformed input.
    r=PdfReader(src,strict=True)
    if not r.decrypt(password): return "wrong_password"
    root=r.trailer["/Root"]; acro=root.get("/AcroForm")
    if "/Perms" in root or (acro and ("/XFA" in acro.get_object() or any(
        field.get_object().get("/FT")=="/Sig" for field in acro.get_object()["/Fields"]))):
        return "protected"
    if not int(r.trailer["/Encrypt"]["/P"]) & int(P.ASSEMBLE_DOC): return "permission_denied"
    q=ptr(init()); silence(q); recover(q,0)
    def good():
        if error(q) or warning(q): raise RuntimeError("qpdf error/warning")
    try:
        assert read(q,bytes(src),password.encode())==0; good()
        assert checked(q)==0; good()
        assert encrypted(q) and assembly(q)
        assert page_count(q)==3; good()
        p=page(q,0); ancestor=p
        old=0
        for _ in range(64):
            if has(q,ancestor,b"/Rotate"):
                v=key(q,ancestor,b"/Rotate")
                assert isint(q,v); old=intval(q,v); break
            if not has(q,ancestor,b"/Parent"): break
            ancestor=key(q,ancestor,b"/Parent")
        else: raise RuntimeError("parent depth")
        assert old % 90==0; good()
        replace(q,p,b"/Rotate",newint(q,(old+90)%360)); good()
        assert initwrite(q,bytes(dst))==0; good()
        preserve(q,1); good()
        assert write(q)==0; good()
        return "rotated"
    finally: cleanup(C.byref(q))

def data(p,password):
    r=PdfReader(p,strict=True); assert r.is_encrypted
    assert r.decrypt(password)
    enc=r.trailer["/Encrypt"]
    # P/R/V and the password-verification/key material must remain unchanged.
    def rawdict(o):
        if isinstance(o,D): return {str(k):rawdict(v) for k,v in o.items()}
        if isinstance(o,A): return [rawdict(x) for x in o]
        if hasattr(o,"original_bytes"): return o.original_bytes
        if isinstance(o,bytes): return o
        return str(o)
    return (rawdict(enc), rawdict(r.trailer["/ID"][0]),
        [p.rotation for p in r.pages], [p.get_contents().get_data() for p in r.pages],
        r.pages[0]["/Annots"][0].get_object()["/Contents"],
        r.get_fields()["synthetic-field"]["/V"], r.metadata.title,
        r.attachments["synthetic.txt"],r.outline[0]["/Title"])

def main():
 print("qpdf",version().decode())
 with tempfile.TemporaryDirectory() as d:
  folder=Path(d)
  allowed=P.ASSEMBLE_DOC|P.PRINT|P.FILL_FORM_FIELDS|P.EXTRACT_TEXT_AND_GRAPHICS
  blocked=P.PRINT|P.FILL_FORM_FIELDS
  for alg in ("AES-128","AES-256"):
   for streams in (False,True):
    for password in ("synthetic-read","synthetic-owner"):
     src=folder/"source.pdf"; dst=folder/"rotated.pdf"; dst.unlink(missing_ok=True)
     fixture(src,alg,allowed)
     if streams:
      tmp=folder/"compressed.pdf"; with_object_streams(src,tmp); src=tmp
     source_hash=digest(src)
     before=data(src,password)
     assert before[0]["/R"] == ("4" if alg=="AES-128" else "6")
     assert attempt(src,dst,password)=="rotated"
     after=data(dst,password); assert before[0]==after[0] and before[1]==after[1], "encryption changed"
     assert after[2]==[(before[2][0]+90)%360,*before[2][1:]]
     assert before[3:]==after[3:] and source_hash==digest(src)
     for pwd in ("synthetic-read","synthetic-owner"):
       assert data(dst,pwd)==after
     assert not PdfReader(dst,strict=True).decrypt("wrong")
     for marker in (b"synthetic-comment-secret",b"synthetic-value-secret",b"synthetic attachment secret",b"synthetic title secret",b"synthetic bookmark secret"):
      assert marker not in dst.read_bytes()
     print(alg,"object-streams" if streams else "plain-xref",password.removeprefix("synthetic-"),"encryption dict, ID, permissions, both passwords, annotation, form, attachment, bookmark, stream, page selection, original: PASS")
   for flags,signed,password,expected in [(blocked,False,"synthetic-read","permission_denied"),(blocked,False,"synthetic-owner","permission_denied"),(allowed,True,"synthetic-owner","protected"),(allowed,False,"wrong","wrong_password")]:
    src=folder/"denied.pdf"; dst=folder/"must-not-exist.pdf"
    fixture(src,alg,flags,signed); source_hash=digest(src)
    assert attempt(src,dst,password)==expected and not dst.exists() and digest(src)==source_hash
    print(alg,expected,"PASS")
if __name__=="__main__": main()
