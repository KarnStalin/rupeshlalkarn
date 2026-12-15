const test = require('node:test');
const assert = require('node:assert/strict');
const language = require('../language-switch.js');

test('English is the default on the original website and local previews', () => {
  assert.equal(language.currentLanguage('https://rlk.com.np/?_x_tr_tl=es'), 'en');
  assert.equal(language.currentLanguage('http://127.0.0.1:8766/research.html'), 'en');
});

test('Nepali and Spanish preserve the page, query, and section', () => {
  for (const code of ['ne', 'es']) {
    const url = new URL(language.translationURL('https://rlk.com.np/experience.html?topic=materials#research-grants', code));
    assert.equal(url.hostname, 'rlk-com-np.translate.goog');
    assert.equal(url.pathname, '/experience.html');
    assert.equal(url.hash, '#research-grants');
    assert.equal(url.searchParams.get('topic'), 'materials');
    assert.equal(url.searchParams.get('_x_tr_sl'), 'en');
    assert.equal(url.searchParams.get('_x_tr_tl'), code);
    assert.equal(language.currentLanguage(url.href), code);
  }
});

test('returning to English removes Google controls and preserves legitimate query parameters', () => {
  const url = language.translationURL('https://rlk-com-np.translate.goog/publications.html?year=2026&_rlk_translation=technical-english&_x_tr_tl=ne&_x_tr_sl=en&_x_tr_pto=wapp&_x_tr_hl=ne#paper', 'en');
  assert.equal(url, 'https://rlk.com.np/publications.html?year=2026#paper');
});

test('changing between translated languages replaces the existing target', () => {
  const url = new URL(language.translationURL('https://rlk-com-np.translate.goog/masters-thesis.html?_x_tr_sl=en&_x_tr_tl=ne', 'es'));
  assert.deepEqual(url.searchParams.getAll('_x_tr_tl'), ['es']);
  assert.equal(url.pathname, '/masters-thesis.html');
});

test('the home route and encoded paths are retained without nesting proxies', () => {
  assert.equal(new URL(language.translationURL('https://rlk.com.np/', 'ne')).pathname, '/');
  const url = language.translationURL('https://rlk-com-np.translate.goog/a%20page.html?_x_tr_tl=es#section', 'ne');
  assert.equal(new URL(url).pathname, '/a%20page.html');
  assert.equal(new URL(url).hostname, 'rlk-com-np.translate.goog');
});

test('unsupported languages are rejected and return links always use the website origin', () => {
  assert.throws(() => language.translationURL('https://rlk.com.np/', 'invalid'), RangeError);
  assert.equal(language.currentLanguage('https://rlk-com-np.translate.goog/?_x_tr_tl=invalid'), 'en');
  assert.equal(language.sourceURL('https://unrelated.example/research.html').origin, 'https://rlk.com.np');
  assert.equal(language.sourceURL('https://rlk.com.np//unrelated.example/research.html').origin, 'https://rlk.com.np');
});

test('document library and owner sign-in stay on the original domain', () => {
  for (const file of ['documents.html', 'document-admin.html', 'document-reader.html', 'doc%75ments.html']) {
    for (const code of ['en','ne','es']) {
      const url = new URL(language.translationURL(`https://rlk-com-np.translate.goog/${file}?_x_tr_tl=ne#masters-thesis`, code));
      assert.equal(url.hostname, 'rlk.com.np');
      assert.equal(url.hash, '#masters-thesis');
      assert.equal(url.searchParams.has('_x_tr_tl'), false);
    }
  }
});

test('a translated private-library page returns to the canonical sign-in page', () => {
  let redirected;
  const doc = {
    querySelector: () => ({querySelector: () => null}),
    defaultView: {location: {replace: url => {redirected = url;}}},
    createElement: () => {throw new Error('No third-party translation controls on private access pages');}
  };
  language.mount(doc, 'https://rlk-com-np.translate.goog/document-admin.html?_x_tr_tl=es');
  assert.equal(redirected, 'https://rlk.com.np/document-admin.html');
});

test('canonical library pages use an English-only utility row without copying private link fragments', () => {
  const makeNode = tag => ({tag,children:[],attributes:{},setAttribute(k,v){this.attributes[k]=v;},append(...nodes){this.children.push(...nodes);},prepend(node){this.children.unshift(node);},querySelector(){return null;}});
  for(const file of ['documents.html','document-admin.html','document-reader.html','personal.html']) {
    const header=makeNode('header');
    const doc={querySelector:()=>header,createElement:makeNode};
    language.mount(doc,`https://rlk.com.np/${file}#t=private-test-fragment`);
    assert.equal(header.children.length,1);
    const nav=header.children[0].children[0];
    assert.equal(nav.children[1].textContent,'English');
    assert.ok(!JSON.stringify(header).includes('translate.goog'));
    assert.ok(!JSON.stringify(header).includes('private-test-fragment'));
  }
});
