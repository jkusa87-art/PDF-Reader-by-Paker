import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../web/pdfjs/pdf-lib.esm.min.js';
import { parsePageSelection, rotateDocumentPages } from '../web/page-rotation.js';
import { bakeMarkups } from '../web/markups.js';
const n = L.PDFName.of;

async function fixture() {
  const doc = await L.PDFDocument.create();
  const p = doc.addPage([300,400]); p.drawText('First page');
  doc.addPage([400,500]).setRotation(L.degrees(90));
  doc.addPage([500,600]).drawText('Third page');
  const field = doc.getForm().createTextField('name'); field.setText('Original value');
  field.addToPage(p,{x:10,y:100,width:100,height:20});
  return doc.save();
}
test('page range parser selects deduplicated indexes and rejects invalid input',()=>{
  assert.deepEqual(parsePageSelection('1, 2-3, 1',3),[0,1,2]);
  for (const s of ['', '0', '3-2', '1,', '4', '1.5', '1-99999999999','a']) assert.throws(()=>parsePageSelection(s,3));
});
test('selected page rotation preserves page count, annotation geometry and form values',async()=>{
  const base=await bakeMarkups(await fixture(),[{id:'note-1',page:0,type:'note',rect:[10,20,40,50],text:'Original note',color:'#112233'}]);
  const original=base.slice();
  const before=await L.PDFDocument.load(base);
  const note=before.context.lookup(before.getPage(0).node.Annots().asArray().at(-1));
  const result=await rotateDocumentPages(base,[0,2,2],-90);
  assert.deepEqual(base,original);
  const out=await L.PDFDocument.load(result);
  assert.deepEqual(out.getPages().map(p=>p.getRotation().angle),[270,90,270]);
  assert.deepEqual(out.getPages().map(p=>p.getSize()),before.getPages().map(p=>p.getSize()));
  const afterNote=out.context.lookup(out.getPage(0).node.Annots().asArray().at(-1));
  assert.equal(afterNote.get(n('Contents')).decodeText(),'Original note');
  assert.equal(String(afterNote.get(n('Rect'))),String(note.get(n('Rect'))));
  assert.equal(out.getForm().getTextField('name').getText(),'Original value');
  const again=await L.PDFDocument.load(await rotateDocumentPages(result,[0,2],90));
  assert.deepEqual(again.getPages().map(p=>p.getRotation().angle),[0,90,0]);
});
test('encryption with and without a user password fails closed',async()=>{
  for (const password of ['', 'user']) {
    const src=await L.PDFDocument.load(await fixture());
    src.encrypt({userPassword:password,ownerPassword:'owner'});
    const bytes=await src.save(); const original=bytes.slice();
    await assert.rejects(rotateDocumentPages(bytes,[0],90),e=>e.code==='PAKER_ROTATION_PROTECTED');
    assert.deepEqual(bytes,original);
  }
});
test('signature dictionary and document permissions fail closed',async()=>{
  const doc=await L.PDFDocument.load(await fixture());
  const sig=doc.context.register(doc.context.obj({Type:'Sig',ByteRange:[0,1,2,3]}));
  doc.catalog.set(n('Perms'),doc.context.obj({DocMDP:sig}));
  await assert.rejects(rotateDocumentPages(await doc.save(),[0],90),e=>e.code==='PAKER_ROTATION_PROTECTED');
});
test('reject invalid direction or selected index',async()=>{
  const bytes=await fixture();
  for (const [selection,delta] of [[[],90],[[3],90],[[0],45],[[0.5],90]]) await assert.rejects(rotateDocumentPages(bytes,selection,delta));
});

test('signature field without catalog permissions fails closed',async()=>{
  const doc=await L.PDFDocument.load(await fixture());
  const fields=doc.catalog.lookup(n('AcroForm'),L.PDFDict).lookup(n('Fields'),L.PDFArray);
  fields.push(doc.context.register(doc.context.obj({FT:'Sig',T:L.PDFString.of('Signature')})));
  await assert.rejects(rotateDocumentPages(await doc.save({updateFieldAppearances:false}),[0],90),e=>e.code==='PAKER_ROTATION_PROTECTED');
});
