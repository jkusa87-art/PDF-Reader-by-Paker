import test from 'node:test';import assert from 'node:assert/strict';
import {validateRecovery,recoveryName,createRecoveryStore} from '../web/recovery.js';
const pdf=new TextEncoder().encode('%PDF-1.7\n');
test('recovery copies validate PDF and do not keep source paths',()=>{
 assert.equal(validateRecovery('key','C:\\private\\document.pdf',pdf).name,'document.pdf');
 assert.equal(recoveryName('/tmp/private/doc.pdf','-recovered'),'doc-recovered.pdf');
 assert.throws(()=>validateRecovery('key','bad',new Uint8Array(20)),{code:'recoveryInvalid'});
});
test('recovery limit protects existing copies and replacing same id is allowed',()=>{
 const old=Array.from({length:8},(_,i)=>({id:String(i),size:pdf.length}));
 assert.throws(()=>validateRecovery('new','doc',pdf,old),{code:'recoveryFull'});
 assert.equal(validateRecovery('0','doc',pdf,old).id,'0');
 assert.throws(()=>validateRecovery('1','doc',pdf,[{id:'2',size:96*1048576}]),{code:'recoveryFull'});
});
test('storage unavailable fails explicitly',async()=>{
 await assert.rejects(createRecoveryStore('test',null).list(),{code:'recoveryUnavailable'});
});
