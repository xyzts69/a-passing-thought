'use strict';
const $ = id => document.getElementById(id);
const api = 'https://api.github.com/repos/xyzts69/a-passing-thought';
const base = new URL('./', location.href);
const uuid = () => crypto.randomUUID();
const status = message => { $('status').textContent = message; };
const textBlock = (text = '') => ({type: 'text', text});
const dateTW = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Taipei'}).format(new Date());
function blank() {
  return {id:uuid(), title:'', originalTitle:'', meta:'', path:'', sha:'', date:dateTW(), blocks:[textBlock()], rev:0};
}
function element(tag, text, css) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (css) el.className = css;
  return el;
}
function button(text, click) {
  const b = element('button', text);
  b.onclick = click;
  return b;
}
const okPath = path => /^_posts\/\d{4}-\d\d-\d\d-[^/\\?#\r\n]+\.md$/u.test(path);
function safeSrc(src) {
  try {
    const u = new URL(src, base);
    return u.protocol === 'https:' || u.origin === location.origin ? u.href : '';
  } catch { return ''; }
}
const escapeAttr = s => String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function imageTag(p) {
  if (p.raw) return p.raw;
  const src = p.data ? base.pathname + assetPath(p) : p.src;
  return '<img src="' + escapeAttr(src) + '" alt="' + escapeAttr(p.alt) + '" style="width:' + p.size + '%;max-width:100%;height:auto" />';
}
function bodyText(blocks) {
  return blocks.map(b => {
    if (b.type === 'text') return b.text;
    if (b.raw) return b.raw;
    if (b.photos.length === 1) return imageTag(b.photos[0]);
    const tags = b.photos.map(p => {
      const q = {...p, raw:'', size:100};
      return '<div style="flex:1 1 0;min-width:0">' + imageTag(q) + '</div>';
    });
    return '<div class="notebook-pair" style="display:flex;gap:2%;align-items:flex-start">\n'+tags.join('\n')+'\n</div>';
  }).join('\n\n');
}
function manuscript(d) {
  let meta = d.meta;
  if (!meta) meta = 'title: ' + JSON.stringify(d.title.trim());
  else if (d.title !== d.originalTitle) {
    if (!/^title:[^\n]*$/m.test(meta) || /^title:\s*[>|]/m.test(meta)) throw Error('這篇使用了特殊的標題格式，請在 GitHub 修改標題。');
    meta = meta.replace(/^title:[^\n]*$/m, () => 'title: ' + JSON.stringify(d.title.trim()));
  }
  const body = bodyText(d.blocks);
  if (d.original && d.title === d.originalTitle && body === d.initialBody) return d.original;
  return '---\n'+meta+'\n---\n\n'+body.trimEnd()+'\n';
}
function readImage(tag) {
  if (tag.startsWith('![')) {
    const m = /^!\[([^\]]*)\]\((\S+?)\)$/.exec(tag);
    if (!m || !safeSrc(m[2])) return null;
    return {src:m[2],alt:m[1],size:100,raw:tag};
  }
  // Parse only the attribute text in a detached, inert template.
  const t = element('template');
  t.innerHTML = tag;
  const img = t.content.firstElementChild;
  if (img?.tagName !== 'IMG') return null;
  const src=img.getAttribute('src');
  if (!src || !safeSrc(src)) return null;
  const pct = /^([\d.]+)%$/.exec(img.style.width || img.getAttribute('width') || '');
  const px = parseFloat(img.style.width || img.getAttribute('width')) || 672;
  return {src,alt:img.getAttribute('alt') || '',size:Math.min(100,Math.max(1,Math.round(pct ? Number(pct[1]) : px/672*100))),raw:tag};
}
function parseBlocks(body) {
  const out = [], lines=body.replace(/\r\n/g,'\n').trim().split('\n');
  let buffer=[], fence='';
  const flush=() => { if(buffer.length) out.push(textBlock(buffer.join('\n'))); buffer=[]; };
  for (let i=0;i<lines.length;i++) {
    const line=lines[i], val=line.trim();
    if (/^\s*([\x60~])\1\1/.test(line)) {
      const c=val[0]; fence=fence === c ? '' : fence || c; buffer.push(line); continue;
    }
    if (fence) {buffer.push(line);continue;}
    if (!val) {flush();continue;}
    if (val.startsWith('<div class="notebook-pair"') && lines[i+3]?.trim()==='</div>') {
      const photos=lines.slice(i+1,i+3).map(l=>l.match(/^\s*<div[^>]*>(<img\b[^>]*>)<\/div>\s*$/i)?.[1]).map(s=>s && readImage(s));
      if (photos.every(Boolean)) {flush();out.push({type:'photos',photos,raw:lines.slice(i,i+4).join('\n')});i+=3;continue;}
    }
    if (/^<img\b[^>]*\/?>$/i.test(val) || /^!\[[^\]]*\]\(\S+\)$/.test(val)) {
      const img=readImage(val);
      if (img) {flush();out.push({type:'photos',photos:[img]});continue;}
    }
    buffer.push(line);
  }
  flush();return out.length ? out : [textBlock()];
}
function importPost(src, title, path, sha) {
  const m=/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(src);
  if (!m) throw Error('文章格式無法辨識，請在 GitHub 檢查原稿。');
  const d=blank();
  Object.assign(d,{title,originalTitle:title,meta:m[1],path,sha,original:src,blocks:parseBlocks(m[2])});
  d.initialBody=bodyText(d.blocks);
  return d;
}
function assetPath(p) {
  if (!/^[a-f0-9-]{36}$/.test(p.id)) throw Error('照片識別碼有誤。');
  const type=/^data:image\/(png|jpeg|webp|gif);base64,/.exec(p.data)?.[1];
  if (!type) throw Error('照片格式有誤。');
  return 'assets/notes/'+p.id+'.'+(type==='jpeg'?'jpg':type);
}
let db, draft=blank(), catalog=[], selected='', preview=false, dirty=false, timer, chain=Promise.resolve(), opening=false;
const txDone = tx => new Promise((ok,no)=>{tx.oncomplete=ok;tx.onerror=()=>no(tx.error);tx.onabort=()=>no(tx.error || Error('草稿已在另一個分頁修改。請先下載備份。'));});
function getAll() {
  return new Promise((yes,no)=>{const r=db.transaction('drafts').objectStore('drafts').getAll();r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);});
}
async function save() {
  clearTimeout(timer);
  chain=chain.catch(()=>{}).then(async()=>{
    if(!dirty) return;
    if(!db) throw Error('這個瀏覽器無法儲存草稿，請下載備份。');
    const d=draft, snap=structuredClone(d), tx=db.transaction('drafts','readwrite'), table=tx.objectStore('drafts'), done=txDone(tx);
    const r=table.get(d.id);
    r.onsuccess=()=>{if((r.result?.rev || 0)!==snap.rev){tx.abort();return;}snap.rev++;table.put(snap);};
    dirty=false;
    try {await done;d.rev=snap.rev;status('已儲存於這個瀏覽器');await shelf();}
    catch(e){dirty=true;status(e.message || '儲存失敗，請下載草稿備份。');throw e;}
  });
  return chain;
}
function edited() {
  dirty=true;status('正在儲存草稿…');clearTimeout(timer);
  timer=setTimeout(()=>save().catch(e=>status(e.message)),320);
}
async function shelf() {
  const locals=db ? await getAll() : [];
  const sel=$('shelf');
  sel.replaceChildren(new Option('開啟筆記…',''));
  function group(title,entries) {
    if (!entries.length) return;
    const opt=element('optgroup');opt.label=title;
    entries.forEach(([label,value])=>opt.append(new Option(label,value)));sel.append(opt);
  }
  group('這個瀏覽器的草稿',locals.map(d=>[d.title || '無標題草稿','d:'+d.id]));
  group('網站上的文章',catalog.map(p=>[p.title,'p:'+p.path]));
  if(locals.some(d=>d.id===draft.id)) sel.value='d:'+draft.id;
}
function resizeText(el) {
  el.style.height='auto';el.style.height=Math.max(45,el.scrollHeight+3)+'px';
}
function render() {
  selected=preview?'':selected;
  $('title').value=draft.title;$('title').hidden=preview;
  $('preview-title').textContent=draft.title || '無標題';$('preview-title').hidden=!preview;
  $('preview').textContent=preview?'繼續編輯':'預覽';$('preview').setAttribute('aria-pressed',String(preview));
  $('insert').hidden=preview;$('paper').classList.toggle('preview',preview);
  const list=$('blocks');list.replaceChildren();
  draft.blocks.forEach((b,i)=>{
    const block=element('section',undefined,'block');list.append(block);
    const tools=element('div',undefined,'tools photo-options');
    const actions=(index,delta)=>{const other=index+delta;[draft.blocks[other],draft.blocks[index]]=[draft.blocks[index],draft.blocks[other]];selected='';edited();render();};
    if(b.type==='text'){
      if(preview){block.append(element('div',b.text,'read-text'));return;}
      const box=element('textarea');box.rows=2;box.value=b.text;box.placeholder='在這裡寫下…';box.setAttribute('aria-label','段落 '+(i+1));
      box.oninput=()=>{b.text=box.value;resizeText(box);edited();};block.append(box);requestAnimationFrame(()=>resizeText(box));
    } else {
      const row=element('div',undefined,'photos');block.append(row);
      b.photos.forEach((p,j)=>{
        const key=i+'-'+j, figure=element('figure',undefined,'photo'+(selected===key?' active':''));
        figure.style.width=(b.photos.length===2?49:p.size)+'%';
        const img=element('img');img.alt=p.alt || '照片 '+(j+1);img.src=p.data || safeSrc(p.src);
        if(!preview) {
          img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label','調整照片 '+(i+1)+'–'+(j+1));
          img.onclick=()=>{selected=key;render();};img.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();img.click();}};
        }
        figure.append(img);row.append(figure);
        if(!preview && selected===key) {
          const clear=()=>{delete b.raw;delete p.raw;};
          if(b.photos.length===1) [['小',40],['中',65],['滿欄',100]].forEach(([label,size])=>{
            const choice=button(label,()=>{clear();p.size=size;edited();render();});choice.setAttribute('aria-pressed',String(p.size===size));tools.append(choice);
          });
          const label=element('label','圖片說明');const alt=element('input');alt.value=p.alt;
          alt.oninput=()=>{clear();p.alt=alt.value;img.alt=p.alt || '照片';edited();};label.append(alt);tools.append(label);
        }
      });
      if(!preview && b.photos.length===1 && draft.blocks[i+1]?.photos?.length===1)
        tools.append(button('與下一張並排',()=>{delete b.raw;b.photos.push(draft.blocks.splice(i+1,1)[0].photos[0]);selected=i+'-0';edited();render();}));
      if(!preview && b.photos.length===2) tools.append(button('拆成兩張',()=>{draft.blocks.splice(i,1,...b.photos.map(p=>({type:'photos',photos:[p]})));selected='';edited();render();}));
    }
    if(preview) return;
    if(tools.childElementCount) block.append(tools);
    const menu=element('details',undefined,'block-menu');
    const actionsRow=element('div',undefined,'tools');
    menu.append(element('summary',b.type==='text'?'段落操作':'照片操作'),actionsRow);
    if(i>0) actionsRow.append(button('上移',()=>actions(i,-1)));
    if(i+1<draft.blocks.length) actionsRow.append(button('下移',()=>actions(i,1)));
    actionsRow.append(button('下方插入段落',()=>addText(i+1)),button('下方插入照片',()=>pick(i+1)));
    actionsRow.append(button('移除',()=>{if(!confirm('從草稿移除這個段落或照片組？'))return;draft.blocks.splice(i,1);if(!draft.blocks.length)draft.blocks.push(textBlock());selected='';edited();render();}));
    block.append(menu);
  });
}
function addText(i) {draft.blocks.splice(i,0,textBlock());edited();render();$('blocks').children[i].querySelector('textarea')?.focus();}
let insertAt=0;
function pick(i){insertAt=i;$('photos').click();}
const readFile=file=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(r.error);r.readAsDataURL(file);});
async function loadPhotos() {
  const files=Array.from($('photos').files), d=draft;
  $('photos').value='';
  const blocks=await Promise.all(files.map(async f=>{
    if(!['image/png','image/jpeg','image/webp','image/gif'].includes(f.type)) throw Error('請選 JPG、PNG、WebP 或 GIF 照片。');
    if(f.size>24*1024*1024) throw Error('單張照片請小於 24 MB。');
    return {type:'photos',photos:[{id:uuid(),data:await readFile(f),alt:'',size:100}]};
  }));
  if(d!==draft) throw Error('筆記已切換，請重新選照片。');
  if(blocks.length){draft.blocks.splice(insertAt,0,...blocks);selected=insertAt+'-0';edited();render();}
}
async function request(suffix,{token='',method='GET',body}={}) {
  const headers={Accept:'application/vnd.github+json'};
  if(token) headers.Authorization='Bearer '+token;
  if(body) headers['Content-Type']='application/json';
  const r=await fetch(api+suffix,{method,headers,credentials:'omit',cache:'no-store',...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok){const e=Error(r.status===401?'權杖無效或已到期。':r.status===403?'GitHub 拒絕了操作，請檢查權限或稍後再試。':'GitHub 回覆 '+r.status+'，請重新確認草稿與線上版本。');e.status=r.status;throw e;}
  return r.json();
}
const fileRoute = path=>'/contents/'+path.split('/').map(encodeURIComponent).join('/');
async function loadPost(item) {
  const file=await request(fileRoute(item.path)+'?ref=main');
  if(file.encoding!=='base64') throw Error('文章超出可載入的大小，請在 GitHub 開啟。');
  const src=new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0)));
  return importPost(src,item.title,item.path,file.sha);
}
async function switchTo(value) {
  if(opening || !value) return;opening=true;$('paper').inert=true;$('shelf').disabled=true;$('new').disabled=true;
  try {
    await save();
    let next;
    if(value==='new') next=blank();
    else if(value.startsWith('d:'))next=(await getAll()).find(x=>'d:'+x.id===value);
    else {const item=catalog.find(p=>'p:'+p.path===value);if(item) next=await loadPost(item);}
    if(!next)throw Error('找不到這篇筆記。');
    draft=next;selected='';preview=false;status(next.sha && !next.rev?'已讀取網站上的版本':'草稿存在這個瀏覽器');render();await shelf();
  } catch(e){status(e.message);}finally{opening=false;$('paper').inert=false;$('shelf').disabled=false;$('new').disabled=false;}
}
function validatedBackup(d) {
  if(typeof d?.title!=='string' || typeof d.meta!=='string'||!Array.isArray(d.blocks)||!d.blocks.length || (d.path && !okPath(d.path))) throw Error('無法辨識草稿檔。');
  for(const b of d.blocks){
    if(b.type==='text'&&typeof b.text==='string') continue;
    if(b.type!=='photos'||!Array.isArray(b.photos)||![1,2].includes(b.photos.length)) throw Error('草稿照片格式有誤。');
    for(const p of b.photos){
      if(p.data)assetPath(p);else if(typeof p.src!=='string'||!safeSrc(p.src))throw Error('草稿圖片網址有誤。');
      if(typeof p.alt!=='string'||!(p.size>0 && p.size<=100))throw Error('草稿圖片尺寸有誤。');
    }
  }return {...d,id:uuid(),rev:0};
}
function backup() {
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,draft})],{type:'application/json'}));
  const a=element('a');a.href=url;a.download=(draft.title.trim()||'念頭')+'.draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function utf8base64(text) {
  const bytes=new TextEncoder().encode(text);let out='';
  for(let i=0;i<bytes.length;i+=16384)out+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(out);
}
async function publish(token,progress=()=>{}) {
  const d=draft;
  const path=d.path || '_posts/'+d.date+'-note-'+d.id+'.md';
  if(!okPath(path)) throw Error('文章路徑有誤。');
  const content=manuscript(d), encoded=utf8base64(content);
  const read=url=>request(url,{token}), write=(url,body,method='POST')=>request(url,{token,method,body});
  const ref=await read('/git/ref/heads/main'), head=ref.object.sha;
  let current;try{current=await read(fileRoute(path)+'?ref='+head);}catch(e){if(e.status!==404)throw e;}
  // A retry after a lost network response can recognize the already-published bytes.
  if(current?.content && current.content.replace(/\s/g,'')===encoded) return {path,sha:current.sha,content};
  if((current?.sha || '')!==d.sha) throw Error('線上原稿有更新。請先下載草稿備份，再開啟網站上的版本核對。');
  const parent=await read('/git/commits/'+head), tree=[];
  const imageCount=new Set(d.blocks.flatMap(b=>(b.photos||[]).filter(p=>p.data).map(p=>p.id))).size;
  for(const b of d.blocks){for(const p of b.photos || []){
    if(!p.data) continue;
    const filename=assetPath(p);
    if(tree.some(n=>n.path===filename)) continue;
    progress('正在上傳照片 '+(tree.length+1)+'／'+imageCount+'…');
    const blob=await write('/git/blobs',{content:p.data.split(',')[1],encoding:'base64'});
    tree.push({path:filename,mode:'100644',type:'blob',sha:blob.sha});
  }}
  progress('正在提交文章…');
  const blob=await write('/git/blobs',{content:encoded,encoding:'base64'});
  tree.push({path,mode:'100644',type:'blob',sha:blob.sha});
  const next=await write('/git/trees',{base_tree:parent.tree.sha,tree});
  const commit=await write('/git/commits',{message:'發表筆記：'+d.title,tree:next.sha,parents:[head]});
  await write('/git/refs/heads/main',{sha:commit.sha,force:false},'PATCH');
  return {path,sha:blob.sha,content};
}
function on(id,event,fn){$(id).addEventListener(event,e=>Promise.resolve().then(()=>fn(e)).catch(err=>status(err.message)));}
export function startWriter(session) {
  const fileMenu=document.querySelector('.file-menu');
  if(fileMenu) {
    fileMenu.addEventListener('click',event=>{if(event.target.closest('button'))fileMenu.open=false;});
    document.addEventListener('click',event=>{if(!fileMenu.contains(event.target))fileMenu.open=false;});
    fileMenu.addEventListener('keydown',event=>{if(event.key==='Escape'){fileMenu.open=false;fileMenu.querySelector('summary').focus();}});
  }
  on('lock','click',async()=>{
    const workspace=$('workspace');
    workspace.inert=true;
    try {await save();session.signOut();}
    catch(error){workspace.inert=false;throw error;}
  });
  on('title','input',()=>{draft.title=$('title').value;edited();});
  on('new','click',()=>switchTo('new'));on('shelf','change',()=>switchTo($('shelf').value));
  on('preview','click',()=>{preview=!preview;render();});
  on('addText','click',()=>addText(draft.blocks.length));on('addPhoto','click',()=>pick(draft.blocks.length));on('photos','change',loadPhotos);
  on('backup','click',backup);on('restore','click',()=>$('backup-file').click());
  on('backup-file','change',async()=>{const f=$('backup-file').files[0];$('backup-file').value='';if(!f)return;const next=validatedBackup(JSON.parse(await f.text()).draft);await save();draft=next;preview=false;selected='';edited();render();});
  on('publish','click',()=>{if(!draft.title.trim() || !bodyText(draft.blocks).trim())throw Error('請先寫下標題和內容。');$('summary').textContent='即將公開《'+draft.title+'》';$('publish-status').textContent='';$('publish-box').showModal();});
  on('cancel','click',()=>$('publish-box').close());
  $('publish-box').addEventListener('cancel',e=>{if($('confirm').disabled)e.preventDefault();});
  on('confirm','click',async()=>{
    $('confirm').disabled=true;$('cancel').disabled=true;$('publish-status').textContent='正在確認身分並送出文章與照片…';
    try {
      await save();
      const token=await session.publicationToken();
      const {path,sha,content}=await publish(token,message=>{$('publish-status').textContent=message;}), refreshed=importPost(content,draft.title,path,sha);
      Object.assign(draft,{...refreshed,id:draft.id,rev:draft.rev});
      if(!catalog.some(p=>p.path===path))catalog.unshift({path,title:draft.title});
      else catalog.find(p=>p.path===path).title=draft.title;
      edited();render();$('publish-box').close();
      await save();status('已提交到 GitHub，網站部署完成後就能閱讀。');
    } catch(e){$('publish-status').textContent=e.message || '送出失敗，草稿仍在。';}
    finally{$('confirm').disabled=false;$('cancel').disabled=false;}
  });
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && dirty)save().catch(e=>status(e.message));});
  async function init() {
    render();
    const r=indexedDB.open('passing-thought-writer-v1',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('drafts',{keyPath:'id'});
    r.onsuccess=()=>{db=r.result;shelf().catch(e=>status(e.message));};r.onerror=()=>status('此瀏覽器無法儲存草稿，請下載備份。');
    try{const r=await fetch('editor-notes.json',{cache:'no-store'});if(!r.ok)throw Error();catalog=(await r.json()).filter(p=>okPath(p.path));await shelf();}
    catch{status('文章清單讀取失敗，可稍後重新整理。');}
  }
  let paperWidth=0;
  const paperSize=new ResizeObserver(([entry])=>{
    const width=entry.contentRect.width;
    if(width>0 && width!==paperWidth){
      paperWidth=width;
      document.querySelectorAll('#blocks textarea').forEach(resizeText);
    }
  });
  paperSize.observe($('paper'));
  init();
}
