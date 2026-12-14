const {test}=require('node:test');const assert=require('node:assert/strict');
const helper=import('../document-reader-search.js');
test('document search is case insensitive, normalizes ligatures and joins PDF text runs',async()=>{
 const {buildTextIndex,findOccurrences}=await helper;
 const page=buildTextIndex([{str:'Emission'},{str:'  improvement\n'},{str:'of'},{str:'JATROPHA'},{str:'  blend'},{str:'ﬁlter'}]);
 assert.equal(page.text,'emission improvement of jatropha blend filter');
 assert.deepEqual(findOccurrences(page.text,'IMPROVEMENT  of Jatropha'),[{start:9,end:32}]);
 assert.equal(findOccurrences(page.text,'filter').length,1);
 const match=findOccurrences(page.text,'of jatropha')[0];
 assert.deepEqual(page.segments.filter(s=>s.start<match.end&&s.end>match.start).map(s=>s.itemIndex),[2,3]);
});
test('search treats punctuation literally and bounds common-word results',async()=>{
 const {findOccurrences}=await helper;
 assert.equal(findOccurrences('a.b a+b [blend]','a.b').length,1);
 assert.equal(findOccurrences('aaaa','a',2).length,2);
 assert.deepEqual(findOccurrences('fuel blend','\n  '),[]);
 assert.deepEqual(findOccurrences('fuel blend','missing'),[]);
});
