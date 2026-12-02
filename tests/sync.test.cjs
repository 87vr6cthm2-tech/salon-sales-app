'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../data-core.js'),P=require('../excel-parser.js'),E=require('../sync-crypto.js'),S=require('../sync-protocol.js');
const record=(v=100,month=1,staff=null,year=2026,store='funabori')=>({store,year,month,staff,values:staff?{named:v}:{sales:v}});
const h='a'.repeat(64),keyId='b'.repeat(64),envelope={keyId,revision:1,previous:null};
const payload=rs=>({version:2,records:rs,sourceHashes:[h]});
test('explicit shared delivery migrates personal records, even with previously imported source',()=>{
 const d=C.empty();d.accessMode='personal';d.personalName='木村';d.records=[record(90,12,'木村',2025)];d.imports=[h];
 const p={...payload([record(),record(100,1,'山岸')]),sharing:{mode:'store-all',store:'funabori'}};
 const result=S.apply(d,p,envelope,h);assert.equal(result.next.accessMode,'shared');assert.equal(result.next.records.length,3);assert.equal(d.accessMode,'personal');assert.equal(d.records.length,1);
 const skipped=S.apply(d,p,envelope,h,'skip');assert.equal(skipped.next.accessMode,'personal');assert.equal(skipped.next.records.length,1);
 assert.throws(()=>S.apply(d,{...p,sharing:{mode:'store-all',store:'mizue'}},envelope,h));
});
test('shared upgrade still blocks conflicting values and leaves original untouched',()=>{
 const d=C.empty();d.accessMode='personal';d.personalName='木村';d.records=[record(100,1,'木村')];
 const p={...payload([record(200,1,'木村'),record()]),sharing:{mode:'store-all',store:'funabori'}};
 assert.equal(S.apply(d,p,envelope,h).blocked,true);assert.equal(d.accessMode,'personal');
 const accepted=S.apply(d,p,envelope,h,true);assert.equal(accepted.next.accessMode,'shared');assert.equal(accepted.next.records[0].values.named,200);
});
test('repeat import is idempotent; blanks do not erase past values',()=>{let d=C.merge(null,[record()]).next;assert.equal(C.merge(d,[record()]).changes,0);const result=C.merge(d,[{...record(),values:{retail:0}}]);assert.equal(result.next.records[0].values.sales,100);assert.equal(result.next.records[0].values.retail,0)});
test('conflicts never silently replace existing values',()=>{const old=C.merge(null,[record()]).next,result=C.merge(old,[record(80)]);assert.equal(result.conflicts.length,1);assert.equal(result.next.records[0].values.sales,100);assert.equal(C.merge(old,[record(80)],true).next.records[0].values.sales,80);assert.equal(old.records[0].values.sales,100)});
test('store, year, month and staff keys remain distinct',()=>{const d=C.merge(null,[record(),record(200,1,null,2025),record(300,1,null,2026,'mizue'),record(400,1,'木村'),record(500,2)]).next;assert.equal(d.records.length,5);assert.equal(C.project(d,'mizue',2026).storeMonthly.months[0].sales,300)});
test('reject duplicate keys, negative counts, NaN, rates above 100 and unknown fields',()=>{assert.throws(()=>C.records([record(),record()]));for(const values of [{customers:-1},{customers:1.5},{sales:NaN},{reservation:101},{evil:0}])assert.throws(()=>C.records([{...record(),values}]))});
test('personal view rejects administrator payload before storing any records',()=>{const d=C.empty();d.accessMode='personal';d.personalName='木村';assert.throws(()=>C.merge(d,[record(),record(100,1,'木村')]));assert.equal(d.records.length,0)});
test('legacy migration preserves summaries and older store history',()=>{const old={year:2026,staff:[{name:'木村',months:[{month:1,named:100}],summary:{note:'keep'}}],storeMonthly:{months:[{month:1,sales:100}]},storeHistory:{2025:[{month:1,sales:90}]}};const d=C.migrate(old);assert.equal(d.records.length,3);assert.equal(d.legacy.staff[0].summary.note,'keep')});
test('manifest rollback, gaps and changed historical hashes rejected',()=>{S.checkManifest({version:2,keyId,updates:[{revision:1,hash:h}]},keyId);assert.throws(()=>S.checkManifest({version:2,keyId,updates:[]},keyId,{revision:1,hash:h}));assert.throws(()=>S.checkManifest({version:2,keyId,updates:[{revision:2,hash:h}]},keyId));assert.throws(()=>S.checkManifest({version:2,keyId,updates:[{revision:1,hash:'c'.repeat(64)}]},keyId,{revision:1,hash:h}))});
test('ordered updates survive missed visits and reject replay',()=>{const first=S.apply(null,payload([record()]),envelope,h);assert.throws(()=>S.apply(first.next,payload([record()]),envelope,h));const second=S.apply(first.next,{...payload([record(200,2)]),sourceHashes:['c'.repeat(64)]},{...envelope,revision:2,previous:h},'d'.repeat(64));assert.equal(second.next.records.length,2);assert.equal(second.next.sync[keyId].revision,2)});
test('sync conflict does not advance revision until explicitly accepted',()=>{const old=C.merge(null,[record()]).next;const r=S.apply(old,payload([record(200)]),envelope,h);assert.equal(r.blocked,true);assert.equal(r.next.sync[keyId],undefined);const accepted=S.apply(old,payload([record(200)]),envelope,h,true);assert.equal(accepted.next.sync[keyId].revision,1)});
test('repeat source file cannot undo a later correction',()=>{let d=S.apply(null,payload([record()]),envelope,h).next;d=C.merge(d,[record(200)],true).next;const r=S.apply(d,payload([record()]),{...envelope,revision:2,previous:h},'c'.repeat(64));assert.equal(r.next.records[0].values.sales,200)});
test('storage quota failure does not replace live data',()=>{const raw=JSON.stringify(C.empty());global.localStorage={getItem:()=>raw,setItem:()=>{throw Error('QuotaExceeded')}};assert.throws(()=>C.save(C.empty()));delete global.localStorage});
test('parser ignores formula-only future customer zeros and supports next year',()=>{const rows=[['木村','総客数','指名客数','フリー客数'],['１月',10,9,1],['２月',null,null,0]];const r=P.parse({'2027年客数':rows},'funabori');assert.equal(r.records.length,1);assert.equal(r.records[0].year,2027)});
test('parser does not interpret summary numeric rows as month actuals',()=>{const rows=[['木村','新規'],['１月',0.5],[1,12.5]];assert.equal(P.parse({'2026年再来率':rows},'funabori').records[0].values.retentionNew,50)});
test('RSA/AES round trip, wrong recipient, metadata and ciphertext tamper fail',async()=>{
 const pair=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:3072,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['encrypt','decrypt']);const pub=await crypto.subtle.exportKey('jwk',pair.publicKey),priv=await crypto.subtle.exportKey('jwk',pair.privateKey);
 const p=payload([record()]),e=await E.encrypt(p,pub,1,null);assert.deepEqual(await E.decrypt(e,priv),p);assert(!JSON.stringify(e).includes('sales'));
 await assert.rejects(E.encrypt(p,priv,1,null));await assert.rejects(E.decrypt({...e,revision:2},priv));await assert.rejects(E.decrypt({...e,keyId:'f'.repeat(64)},priv));await assert.rejects(E.decrypt({...e,ciphertext:(e.ciphertext[0]==='A'?'B':'A')+e.ciphertext.slice(1)},priv));
});

test('verified scoped delivery auto-corrects without changing unrelated values or input',()=>{
 const old=C.merge(null,[record(100),record(70,2)]).next;
 const p={...payload([record(200),record(300,3)]),sharing:{mode:'store-all',store:'funabori'}};
 const result=S.applyPublished(old,p,envelope,h);
 assert.equal(result.autoCorrected,1);assert.equal(result.next.records[0].values.sales,200);
 assert.equal(result.next.records[1].values.sales,70);assert.equal(result.next.records.length,3);
 assert.equal(old.records[0].values.sales,100);assert.equal(result.next.sync[keyId].revision,1);
 assert.equal(S.applyPublished(old,payload([record(200)]),envelope,h).blocked,true);
 assert.throws(()=>S.applyPublished(old,{...p,sharing:{mode:'store-all',store:'mizue'}},envelope,h));
 assert.throws(()=>S.applyPublished(result.next,p,envelope,h));
});
