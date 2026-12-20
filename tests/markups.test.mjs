import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../web/pdfjs/pdf-lib.esm.min.js';
import {bakeMarkups,quadsRect,screenLines} from '../web/markups.js';
const q=[10,40,80,40,10,20,80,20];
const mark=(type,id='test')=>({type,id,page:0,color:'#ffaa00',quads:[q],rect:[10,20,40,50],text:'Zażółć gęślą jaźń'});
const fixture=async()=>{const d=await L.PDFDocument.create();const p=d.addPage([300,400]);p.drawText('QA');const f=d.getForm().createTextField('name');f.setText('Before');f.addToPage(p,{x:10,y:100,width:100,height:20});return d.save()};
test('underline, strike and Unicode note survive reloading',async()=>{
  const out=await bakeMarkups(await fixture(),[mark('underline','1'),mark('strike','2'),mark('note','3')]);
  const d=await L.PDFDocument.load(out),a=d.getPages()[0].node.Annots().asArray().map(r=>d.context.lookup(r));
  const n=L.PDFName.of;
  assert.deepEqual(a.map(x=>String(x.get(n('Subtype')))),['/Widget','/Underline','/StrikeOut','/Text']);
  assert.equal(a[3].get(n('Contents')).decodeText(),'Zażółć gęślą jaźń');
  assert.equal(d.getForm().getTextField('name').getText(),'Before');
});
test('empty markups preserve exact input',async()=>{
  const b=await fixture();assert.strictEqual(await bakeMarkups(b,[]),b);
});
test('annotation geometry',()=>{
  assert.deepEqual(quadsRect([q],2),[8,18,82,42]);
  const a=screenLines(mark('underline'),{width:100,height:100,scale:1,convertToViewportPoint:(x,y)=>[x,100-y]});
  assert.equal(a.length,1);assert.ok(a[0].ax<a[0].bx);
});
test('encrypted file rejects unsafe rewrite rather than returning an unprotected PDF',async()=>{
  const d=await L.PDFDocument.load(await fixture());d.encrypt({userPassword:'test',ownerPassword:'test'});
  const b=await d.save();await assert.rejects(bakeMarkups(b,[mark('note')]));
});
test('invalid page and geometry fail instead of silently losing an annotation',async()=>{
 const b=await fixture();
 await assert.rejects(bakeMarkups(b,[{...mark('note'),page:20}]),/missing page/);
 await assert.rejects(bakeMarkups(b,[{...mark('underline'),quads:[[1,2]]}]),/geometry/);
 await assert.rejects(bakeMarkups(b,[mark('unknown')]),/geometry/);
});
test('passwordless-user encrypted PDF still rejects custom markup rewrite',async()=>{
 const d=await L.PDFDocument.load(await fixture());d.encrypt({userPassword:'',ownerPassword:'owner-only'});
 await assert.rejects(bakeMarkups(await d.save(),[mark('note')]),e=>e.code==='PAKER_ENCRYPTED_MARKUPS');
});
test('saved Paker annotations can be listed, changed and removed without touching widgets',async()=>{
 const {listSavedMarkups, updateSavedMarkup}=await import('../web/markups.js');
 const doc=await L.PDFDocument.load(await fixture());
 const p=doc.getPage(0);
 p.node.addAnnot(doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Text',Rect:[20,20,40,40],Contents:L.PDFHexString.fromText('external'),T:L.PDFHexString.fromText('Another author'),NM:L.PDFString.of('1')})));
 const b=await bakeMarkups(await doc.save(),[mark('note','1'),mark('underline','2')]);
 const items=await listSavedMarkups(b);
 assert.deepEqual(items.map(x=>[x.id,x.type]),[['1','note'],['2','underline']]);
 const changed=await updateSavedMarkup(b,items[0],{text:'Nowa notatka w Łodzi',color:'#112233'});
 const listed=await listSavedMarkups(changed);
 assert.equal(listed[0].text,'Nowa notatka w Łodzi');assert.equal(listed[0].color,'#112233');
 const removed=await updateSavedMarkup(changed,items[1],{delete:true});
 assert.equal((await listSavedMarkups(removed)).length,1);
 const result=await L.PDFDocument.load(removed);assert.equal(result.getForm().getTextField('name').getText(),'Before');
 assert.ok(result.getPage(0).node.Annots().asArray().some(r=>result.context.lookup(r).get(L.PDFName.of('Contents'))?.decodeText()==='external'));
 await assert.rejects(updateSavedMarkup(removed,items[1],{delete:true}),/missing/);
});
test('locked saved annotations and duplicate IDs cannot be modified',async()=>{
 const {listSavedMarkups,updateSavedMarkup}=await import('../web/markups.js');
 const b=await bakeMarkups(await fixture(),[mark('note','same'),mark('note','same')]);
 await assert.rejects(updateSavedMarkup(b,{id:'same',page:0},{delete:true}),/ambiguous/);
 const single=await L.PDFDocument.load(await bakeMarkups(await fixture(),[mark('note','locked')]));
 const ann=single.context.lookup(single.getPage(0).node.Annots().asArray().at(-1));ann.set(L.PDFName.of('F'),L.PDFNumber.of(128));
 const bytes=await single.save();assert.equal((await listSavedMarkups(bytes))[0].locked,true);
 await assert.rejects(updateSavedMarkup(bytes,{id:'locked',page:0},{delete:true}),/locked/);
});
