const test=require('node:test'),assert=require('node:assert/strict');
const editor=require('../personal-editor.js');
const paragraph=(text,marks={})=>({type:'paragraph',runs:[{text,...marks}]});
test('legacy plain notes round-trip without interpreting HTML or losing line breaks',()=>{
 const text='A private thought\n\n<img src=x onerror=alert(1)>\n';
 assert.equal(editor.plain(editor.fromText(text)),text);
});
test('numbered procedures keep alphabetic starts, nested bullets, and Roman numbering',()=>{
 const doc=editor.normalize({v:1,blocks:[paragraph('Procedure'),{type:'list',ordered:true,style:'a',start:3,items:[{blocks:[paragraph('Prepare sample',{bold:true}),{type:'list',ordered:false,items:[{blocks:[paragraph('Record the batch')]}]}]},{blocks:[paragraph('Measure')]}]},{type:'list',ordered:true,style:'i',start:4,items:[{blocks:[paragraph('Review')]}]}]});
 assert.equal(editor.plain(doc),'Procedure\nc. Prepare sample\n  • Record the batch\nd. Measure\niv. Review');
 assert.equal(doc.blocks[1].items[0].blocks[0].runs[0].bold,true);
 assert.deepEqual(editor.normalize(doc),doc);
});
test('stored formatting has a bounded text-only schema, with no HTML or executable attributes',()=>{
 const doc=editor.normalize({v:1,blocks:[{type:'paragraph',html:'<script>bad()</script>',runs:[{text:'Keep this',bold:true,onclick:'bad()',style:'background:url(https://invalid.test/)'}]},{type:'list',ordered:true,style:'url(https://invalid.test/)',start:-5,items:[]}]});
 assert.ok(!JSON.stringify(doc).includes('script'));assert.ok(!JSON.stringify(doc).includes('invalid.test'));assert.ok(!JSON.stringify(doc).includes('onclick'));
 assert.equal(doc.blocks[1].style,'1');assert.equal(doc.blocks[1].start,1);
 assert.throws(()=>editor.normalize({v:1,blocks:[{type:'html',value:'<img src=x>'}]}));
 assert.throws(()=>editor.fromText('x'.repeat(20001)));
 let nested=paragraph('Deep');for(let i=0;i<9;i++)nested={type:'list',ordered:true,items:[{blocks:[nested]}]};
 assert.throws(()=>editor.normalize({v:1,blocks:[nested]}));
});
