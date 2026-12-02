'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../data-core.js'),P=require('../excel-parser.js');
test('store retention import uses marked monthly section and ignores blank future months',()=>{
 const rows=[['2026','1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'],['総売',1000,1200],['技術',900,1000],['店販',100,200],['再来店率','１月','２月','３月','４月','５月','６月','７月','８月','９月','１０月','１１月','１２月'],['新規',0.4,0.5,0],['新再',0.6,0.7],['再来',0.8,0.9],['常連',0.95,0.98],['リターン',0.3,0.4],['累計',0.85,0.89]];
 const parsed=P.parse({'2026年':rows},'funabori');
 assert.equal(parsed.records.length,2);
 assert.equal(parsed.records[0].values.retentionNew,40);
 assert.equal(parsed.records[1].values.retentionRegular,98);
 assert.equal(parsed.records[1].values.retentionCumulative,89);
 assert.equal(C.merge(C.merge(null,parsed.records).next,parsed.records).changes,0);
});
