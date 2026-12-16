/* A small structured editor. Stored documents contain text and whitelisted list/mark data, never HTML. */
((factory)=>{const editor=factory();if(typeof module==='object'&&module.exports)module.exports=editor;else globalThis.RLKPersonalEditor=editor;})(()=>{
 'use strict';
 const numberStyles=['1','a','A','i','I'];
 function normalize(document){
  if(!document||document.v!==1||!Array.isArray(document.blocks))throw new Error('Invalid formatted entry.');
  let nodes=0,characters=0;
  function blocks(source,depth=0){
   if(!Array.isArray(source)||depth>6)throw new Error('This list has too many nested levels.');
   return source.map(block=>{
    if(++nodes>4000||!block||typeof block!=='object')throw new Error('This entry has too much formatting.');
    if(block.type==='paragraph'){
     if(!Array.isArray(block.runs))throw new Error('Invalid formatted paragraph.');
     return {type:'paragraph',runs:block.runs.map(run=>{
      if(++nodes>4000||typeof run?.text!=='string')throw new Error('Invalid formatted text.');
      characters+=run.text.length;if(characters>20000)throw new Error('Keep the main text within 20,000 characters.');
      return {text:run.text,...(run.bold===true?{bold:true}:{}),...(run.italic===true?{italic:true}:{})};
     })};
    }
    if(block.type==='list'){
     if(typeof block.ordered!=='boolean'||!Array.isArray(block.items))throw new Error('Invalid formatted list.');
     const style=numberStyles.includes(block.style)?block.style:'1';const start=Number.isInteger(block.start)&&block.start>=1&&block.start<=9999?block.start:1;
     return {type:'list',ordered:block.ordered,style,start,items:block.items.map(item=>{
      if(++nodes>4000||!item)throw new Error('Invalid list item.');return {blocks:blocks(item.blocks,depth+1)};
     })};
    }
    throw new Error('Unsupported formatted content.');
   });
  }
  const result={v:1,blocks:blocks(document.blocks)};
  if(plain(result).length>20000)throw new Error('Keep the main text within 20,000 characters.');return result;
 }
 function marker(value,style){
  if(style==='1')return String(value);
  if(style==='a'||style==='A'){let text='';for(let n=value;n>0;n=Math.floor((n-1)/26))text=String.fromCharCode(97+(n-1)%26)+text;return style==='A'?text.toUpperCase():text;}
  if(value>3999)return String(value);
  let text='',n=value;for(const [size,glyph]of [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']])while(n>=size){text+=glyph;n-=size;}
  return style==='I'?text.toUpperCase():text;
 }
 function plain(document){
  function lines(blocks,depth=0){return blocks.flatMap(block=>{
   if(block.type==='paragraph')return [block.runs.map(run=>run.text).join('')];
   return block.items.flatMap((item,index)=>{
    const prefix='  '.repeat(depth)+(block.ordered?marker(block.start+index,block.style)+'. ':'• '),output=[];
    item.blocks.forEach((child,childIndex)=>{
     if(child.type==='list')output.push(...lines([child],depth+1));
     else output.push((childIndex===0?prefix:'  '.repeat(depth+1))+child.runs.map(run=>run.text).join(''));
    });
    if(!item.blocks.length)output.push(prefix.trimEnd());return output;
   });
  });}
  return lines(document.blocks).join('\n');
 }
 function fromText(text=''){return normalize({v:1,blocks:String(text).split('\n').map(text=>({type:'paragraph',runs:text?[{text}]:[]}))});}
 function render(document,doc=globalThis.document){
  const safe=normalize(document),fragment=doc.createDocumentFragment();
  function append(blocks,parent){for(const block of blocks){
   if(block.type==='paragraph'){
    const p=doc.createElement('p');for(const run of block.runs){let n=doc.createTextNode(run.text);if(run.italic){const em=doc.createElement('em');em.appendChild(n);n=em;}if(run.bold){const strong=doc.createElement('strong');strong.appendChild(n);n=strong;}p.appendChild(n);}if(!p.childNodes.length)p.appendChild(doc.createElement('br'));parent.appendChild(p);
   }else{
    const list=doc.createElement(block.ordered?'ol':'ul');if(block.ordered){list.type=block.style;list.start=block.start;}
    for(const item of block.items){const li=doc.createElement('li');append(item.blocks,li);list.appendChild(li);}parent.appendChild(list);
   }
  }}append(safe.blocks,fragment);return fragment;
 }
 function create({host,toolbar,legacy,onChange=()=>{}}){
  const doc=host.ownerDocument;let savedRange=null,lastError='',restoring=false;
  function inline(source,marks={}){
   const result=[];for(const n of source){
    if(n.nodeType===3){const text=n.textContent.replace(/\u00a0/g,' ');if(text)result.push({text,...marks});continue;}
    if(n.nodeType!==1)continue;
    if(['SCRIPT','STYLE','IMG','IFRAME','OBJECT','SVG'].includes(n.tagName))continue;
    if(n.tagName==='BR'){result.push({text:'\n',...marks});continue;}
    const next={...marks};if(['B','STRONG'].includes(n.tagName)||Number(n.style.fontWeight)>=600)next.bold=true;if(['I','EM'].includes(n.tagName)||n.style.fontStyle==='italic')next.italic=true;
    result.push(...inline(n.childNodes,next));
   }return result;
  }
  function readBlocks(source){
   const result=[];let pending=[];
   const flush=()=>{if(pending.length){const runs=inline(pending);result.push({type:'paragraph',runs:runs.length===1&&runs[0].text==='\n'?[]:runs});pending=[];}};
   for(const n of source){
    if(n.nodeType===1&&['OL','UL'].includes(n.tagName)){
     flush();const list={type:'list',ordered:n.tagName==='OL',style:n.getAttribute('type')||'1',start:Number(n.getAttribute('start'))||1,items:[]};
     for(const child of n.children){
      if(child.tagName==='LI')list.items.push({blocks:readBlocks(child.childNodes)});
      else if(['OL','UL'].includes(child.tagName)){
       // Native browser indentation can place a nested list beside its previous li.
       if(!list.items.length)list.items.push({blocks:[]});list.items[list.items.length-1].blocks.push(...readBlocks([child]));
      }
     }result.push(list);
    }else if(n.nodeType===1&&['P','DIV','BLOCKQUOTE','H1','H2','H3','H4'].includes(n.tagName)){
     flush();const nested=readBlocks(n.childNodes);result.push(...(nested.length?nested:[{type:'paragraph',runs:[]}]));
    }else pending.push(n);
   }flush();return result;
  }
  function getDocument(){return normalize({v:1,blocks:readBlocks(host.childNodes)});}
  function sync(){try{const value=getDocument();legacy.value=plain(value);lastError='';host.removeAttribute('aria-invalid');}catch(error){lastError=error.message;host.setAttribute('aria-invalid','true');}onChange(lastError);updateToolbar();}
  function saveSelection(){if(restoring||toolbar.contains(doc.activeElement))return;const selection=doc.getSelection();if(selection?.rangeCount&&host.contains(selection.anchorNode)&&host.contains(selection.focusNode))savedRange=selection.getRangeAt(0).cloneRange();}
  function restoreSelection(){const bookmark=savedRange?.cloneRange();restoring=true;host.focus();const selection=doc.getSelection();selection.removeAllRanges();if(bookmark&&host.contains(bookmark.commonAncestorContainer))selection.addRange(bookmark);else{const range=doc.createRange();range.selectNodeContents(host);range.collapse(false);selection.addRange(range);}restoring=false;}
  function currentElement(){const n=doc.getSelection()?.anchorNode;return n?.nodeType===1?n:n?.parentElement;}
  function currentList(){const n=currentElement();return n&&host.contains(n)?n.closest('ol,ul'):null;}
  function updateToolbar(){
   if(restoring||toolbar.contains(doc.activeElement))return;
   const selection=doc.getSelection(),inside=selection&&host.contains(selection.anchorNode),list=inside?currentList():null;
   for(const button of toolbar.querySelectorAll('[data-command]')){
    const command=button.dataset.command;if(['indent','outdent'].includes(command))button.disabled=!list;
    if(['bold','italic','insertOrderedList','insertUnorderedList'].includes(command)){
     let active=false;try{active=inside&&doc.queryCommandState(command);}catch{}button.setAttribute('aria-pressed',String(Boolean(active)));
    }
   }
   const numbering=list?.tagName==='OL';toolbar.querySelector('[data-number-style]').value=numbering?(list.getAttribute('type')||'1'):'1';toolbar.querySelector('[data-number-start]').disabled=!numbering;toolbar.querySelector('[data-number-start]').value=numbering?(list.getAttribute('start')||'1'):'1';
  }
  function command(name){restoreSelection();try{doc.execCommand('styleWithCSS',false,false);doc.execCommand(name,false,null);}catch{}saveSelection();sync();}
  function insertText(text){restoreSelection();try{if(!doc.execCommand('insertText',false,text))throw new Error('Use text insertion fallback.');}catch{const selection=doc.getSelection();if(selection.rangeCount){const range=selection.getRangeAt(0);range.deleteContents();const n=doc.createTextNode(text);range.insertNode(n);range.setStartAfter(n);range.collapse(true);selection.removeAllRanges();selection.addRange(range);}}saveSelection();sync();}
  function bind(){
   host.addEventListener('input',sync);host.addEventListener('keyup',saveSelection);host.addEventListener('mouseup',saveSelection);host.addEventListener('focusout',saveSelection);
   host.addEventListener('paste',event=>{event.preventDefault();saveSelection();insertText((event.clipboardData?.getData('text/plain')||'').slice(0,20000));});
   host.addEventListener('drop',event=>{event.preventDefault();saveSelection();insertText((event.dataTransfer?.getData('text/plain')||'').slice(0,20000));});
   host.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&event.shiftKey&&(['7','8'].includes(event.key)||['Digit7','Digit8'].includes(event.code))){event.preventDefault();command(event.key==='7'||event.code==='Digit7'?'insertOrderedList':'insertUnorderedList');}
    else if(event.key==='Tab'&&currentList()){event.preventDefault();command(event.shiftKey?'outdent':'indent');}
   });
  }
  function reset(value=null,text=''){
   // Replace the editing host to discard selection and native undo history on close or lock.
   const replacement=host.cloneNode(false);replacement.replaceChildren();host.replaceWith(replacement);host=replacement;savedRange=null;lastError='';host.removeAttribute('aria-invalid');
   const safe=value?normalize(value):fromText(text);host.appendChild(render(safe,doc));legacy.value=plain(safe);bind();updateToolbar();
  }
  toolbar.addEventListener('pointerdown',event=>{if(event.target.closest('button'))event.preventDefault();});
  toolbar.querySelectorAll('[data-command]').forEach(button=>button.addEventListener('click',()=>command(button.dataset.command)));
  toolbar.querySelector('[data-number-style]').addEventListener('change',event=>{
   const style=event.target.value;restoreSelection();if(!currentList()||currentList().tagName!=='OL')doc.execCommand('insertOrderedList');const list=currentList();if(list?.tagName==='OL')list.type=numberStyles.includes(style)?style:'1';saveSelection();sync();
  });
  toolbar.querySelector('[data-number-start]').addEventListener('change',event=>{
   const start=Number(event.target.value);restoreSelection();const list=currentList();if(list?.tagName==='OL'&&Number.isInteger(start)&&start>=1&&start<=9999)list.start=start;saveSelection();sync();
  });
  doc.addEventListener('selectionchange',()=>{saveSelection();updateToolbar();});bind();
  return {getDocument,getText:()=>plain(getDocument()),reset,clear:()=>reset(),focus:()=>host.focus(),getError:()=>lastError};
 }
 return {normalize,plain,fromText,render,create};
});
