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
