import {DAYS,initialState,createList,itemFrom,addItems,recipeItems,weeklyItems,templateItems,openWeek,startFood,checkItem,manualAdd,rememberProduct,sortItems,shoppingListText,validateCatalog,validateBackup} from './model.mjs';
import {read,write,change} from './storage.mjs';

const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const main=$('main'), dialog=$('dialog'), body=$('dialog-body');
let state,catalog,tab='lists',selected=null,builder=null,search='',recipeCategory='',toastTimer;
let onlineCatalog=false, busy=false;
let pendingCatalog=null, catalogRequest=null, lastCheck=0, registration=null;
let reloadApproved=false, hadController=!!navigator.serviceWorker?.controller, controllerChanged=false;
function editing(){return busy||dialog.open||!!$('quick-name')?.value.trim()||!!document.activeElement?.matches('input, textarea, select, [contenteditable]');}
function applyCatalog(){
  if(!pendingCatalog||editing())return;
  catalog=pendingCatalog;pendingCatalog=null;status();render();
}
function updateBanner(){
  if(registration?.waiting||controllerChanged)$('update-banner').classList.remove('hidden');
}
async function setupWorker(){
  if(!('serviceWorker' in navigator))return;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(reloadApproved){location.reload();return;}
    if(hadController){controllerChanged=true;updateBanner();}
    hadController=true;
  });
  registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
  function watch(){
    const worker=registration.installing;
    if(worker)worker.addEventListener('statechange',()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller)updateBanner();});
  }
  registration.addEventListener('updatefound',watch);watch();updateBanner();
}
$('apply-update').onclick=()=>{
  if(editing()){toast('Sulje muokkaus ja tallenna ostokset ennen päivitystä.');return;}
  if(registration?.waiting){reloadApproved=true;registration.waiting.postMessage('SKIP_WAITING');}
  else if(controllerChanged)location.reload();
};
function checkUpdates(force=false){
  if(!state||(!force&&Date.now()-lastCheck<5000))return;
  lastCheck=Date.now();
  refreshCatalog().catch(()=>{});
  registration?.update().catch(()=>{});
}
document.addEventListener('focusout',()=>setTimeout(applyCatalog,0));
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('ruokahuolto-phone'):null;
const listBy=(s,id)=>s.lists.find(l=>l.id===id);
const current=()=>listBy(state,selected);
const button=(action,label,extra='',cls='')=>`<button type="button" class="${cls}" data-action="${action}" ${extra}>${label}</button>`;
const options=(items,value)=>items.map(o=>`<option value="${esc(o.value)}" ${String(o.value)===String(value)?'selected':''}>${esc(o.label)}</option>`).join('');
const actionAttrs=id=>`data-id="${esc(id)}"`;
function toast(message){$('toast').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').textContent='',3500);}
function status(){ $('status').textContent=!catalog?'Ei keittokirjaa':pendingCatalog?'Keittokirjan päivitys valmis':onlineCatalog?'Keittokirja ajan tasalla':'Paikallinen kopio'; }
function showError(e){if(dialog.open)$('dialog-error').textContent=e.message;else toast(e.message);}
function open(html){body.innerHTML=html;$('dialog-error').textContent='';if(!dialog.open)dialog.showModal();}
function close(){dialog.close();builder=null;}
$('close').onclick=close;
dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}});
dialog.addEventListener('close',()=>{builder=null;applyCatalog();});
async function update(fn,message){
  if(busy)return false;
  busy=true;
  try{state=await change(fn);channel?.postMessage('state');render();if(message)toast(message);return true;}
  catch(e){showError(e);return false;}
  finally{busy=false;applyCatalog();}
}
async function refreshCatalog(){
  if(catalogRequest)return catalogRequest;
  catalogRequest=(async()=>{
    try{
      const response=await fetch('./data.json',{cache:'no-store'});
      if(!response.ok)throw Error('Keittokirjaa ei voitu hakea.');
      const next=validateCatalog(await response.json());
      if(next.revision!==catalog?.revision&&next.revision!==pendingCatalog?.revision){
        await write('catalog',next);
        pendingCatalog=next;
      }else if(next.revision===catalog?.revision){pendingCatalog=null;}
      onlineCatalog=true;applyCatalog();status();
    }catch(e){onlineCatalog=false;status();if(!catalog)render();throw e;}
  })();
  try{return await catalogRequest;}finally{catalogRequest=null;}
}
function requireCatalog(){if(!catalog)throw Error('Lataa keittokirja ensin verkossa.');}
function listDescription(list){
  if(list.type==='week')return 'Viikkolista';
  if(list.type==='food')return list.week?'Viikko '+list.week+' · ruokakauppa':'Aktiivinen ruokakauppalista';
  return list.type==='reusable'?'Uudelleenkäytettävä':list.type==='continuous'?'Jatkuva lista':'Oma lista';
}
function render(){
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('selected',b.dataset.tab===tab));
  if(tab==='lists'){const l=current();l?renderList(l):renderOverview();}
  else if(tab==='plan')renderPlan();
  else if(tab==='recipes')renderRecipes();
  else renderSettings();
}
function renderOverview(){
  const weeks=catalog?.shopping.templates??[];
  const card=l=>`<button class="list-card" data-action="open-list" ${actionAttrs(l.id)}><span><strong>${esc(l.name)}</strong><small>${esc(listDescription(l))}</small></span><span class="count">${l.items.filter(i=>!i.done).length} jäljellä ›</span></button>`;
  main.innerHTML=`<div class="name-row"><h1>Ostoslistat</h1>${button('new-list','+ Uusi lista','','primary')}</div>
    <h2>Viikkolistat</h2>${weeks.map(t=>{
      const l=listBy(state,'week-'+t.week);
      return `<button class="list-card" data-action="open-week" data-id="${t.week}"><span><strong>Viikko ${t.week}</strong><small>${l?'Tallennettu viikkolista':'Ruokalistan pohja'}</small></span><span class="count">${l?l.items.filter(i=>!i.done).length+' jäljellä':t.items.length+' ostosta'} ›</span></button>`;
    }).join('')||'<p class="muted">Lataa keittokirja nähdäksesi viikkopohjat.</p>'}
    <h2>Muut listat</h2>${state.lists.filter(l=>l.type!=='week'||!weeks.some(t=>t.week===l.week)).map(card).join('')}`;
}
function productChoices(){
  const m=new Map();
  for(const p of catalog?.products??[]){
    const c=catalog.categories.find(c=>c.id===p.category_id);
    m.set(p.name.toLocaleLowerCase('fi'),{...p,product_id:p.id,category:c?.name??'Muut',sort_order:c?.sort_order??9999});
  }
  for(const p of state.localProducts){
    const key=p.name.toLocaleLowerCase('fi'), existing=m.get(key);
    // Current catalog wins for product ID, remembered manual preference for category.
    m.set(key,existing?{...existing,...p,product_id:existing.id}:p);
  }
  return [...m.values()].sort((a,b)=>a.name.localeCompare(b.name,'fi'));
}
function findProduct(name){return productChoices().find(p=>p.name.toLocaleLowerCase('fi')===name.trim().toLocaleLowerCase('fi'));}
function categoryChoices(){
  const map=new Map();
  for(const c of catalog?.categories??[])map.set(c.id,{id:c.id,name:c.name,sort_order:c.sort_order});
  for(const p of [...state.localProducts,...state.lists.flatMap(l=>l.items)])if(p.category&&!map.has(p.category_id??'local:'+p.category)){
    const id=p.category_id??'local:'+p.category;map.set(id,{id,name:p.category,sort_order:p.sort_order??9999});
  }
  if(![...map.values()].some(c=>c.name==='Muut'))map.set('local:Muut',{id:'local:Muut',name:'Muut',sort_order:9999});
  return [...map.values()].sort((a,b)=>a.sort_order-b.sort_order||a.name.localeCompare(b.name,'fi'));
}
function renderItem(i){
  return `<div class="item ${i.done?'done':''}"><button type="button" class="item-check" data-action="toggle" ${actionAttrs(i.id)} aria-pressed="${i.done}">
    <span class="circle">${i.done?'✓':''}</span><span class="item-name">${esc(i.name)}${i.warning?'<span class="warning">'+esc(i.warning)+'</span>':''}</span>
    <span class="qty">${esc(i.quantity)} ${i.quantity?esc(i.unit):''}</span></button><button type="button" class="edit-item" data-action="edit-item" ${actionAttrs(i.id)} aria-label="Muokkaa: ${esc(i.name)}">⋯</button></div>`;
}
function renderList(l){
  const sorted=sortItems(l.items),active=sorted.filter(i=>!i.done),done=sorted.filter(i=>i.done);
  const groups=[];
  for(const i of active){let group=groups.find(g=>g.category===i.category&&g.id===i.category_id);
    if(!group){group={category:i.category,id:i.category_id,items:[]};groups.push(group);}group.items.push(i);}
  main.innerHTML=`<div class="name-row">${button('back','‹','aria-label="Takaisin"','back')}<h1>${esc(l.name)}</h1>${button('list-menu','⋯','aria-label="Listan asetukset"')}</div>
    <p class="muted">${esc(listDescription(l))} · ${active.length} jäljellä</p>
    <form id="quick-add" class="toolbar"><input class="grow" id="quick-name" list="products" autocomplete="off" placeholder="Lisää ostos…" aria-label="Tuotteen nimi" required><datalist id="products">${productChoices().map(p=>'<option value="'+esc(p.name)+'"></option>').join('')}</datalist><button class="primary">Lisää</button></form>
    <div class="list-tools">${button('add-recipes','+ Lisää pohjasta / reseptejä',catalog?'':'disabled')}${l.type==='food'?button('start','Uusi ostosjakso',catalog?'':'disabled'):l.type==='week'?button('refresh-week','Palauta viikkopohja',catalog?'':'disabled'):''}${button('paste','Lisää monta')}${button('share-list','Jaa lista',active.length?'':'disabled')}</div>
    ${active.length?groups.map(g=>`<h3>${esc(g.category)}</h3><div class="items">${g.items.map(renderItem).join('')}</div>`).join(''):'<p class="empty">Ei avoimia ostoksia.</p>'}
    ${done.length?`<h2>Kuitatut (${done.length})</h2><div class="list-tools">${button('reset','Palauta kaikki')}${button('clear','Poista kuitatut','','danger')}</div><div class="items">${done.map(renderItem).join('')}</div>`:''}`;
}
function renderPlan(){
  if(!catalog){main.innerHTML='<h1>Ruokalista</h1><p class="empty">Lataa keittokirja ensin verkossa.</p>';return;}
  const recipes=new Map(catalog.recipes.map(r=>[r.id,r]));
  main.innerHTML='<h1>Ruokalista</h1>'+Array.from({length:catalog.shopping.cycle_weeks},(_,i)=>i+1).map(w=>`<section class="card plan-week"><h2>Viikko ${w}</h2>${catalog.meal_plan.filter(m=>m.week===w).map(m=>`<div class="meal-row"><span class="day">${DAYS[m.weekday]}</span><button data-action="meal-recipe" data-id="${m.main_recipe_id}" data-side="${m.side_recipe_id??''}">${esc(recipes.get(m.main_recipe_id)?.name)}${m.side_recipe_id?' ja '+esc(recipes.get(m.side_recipe_id)?.name):''}</button></div>`).join('')||'<p class="muted">Ei aterioita.</p>'}</section>`).join('');
}
function renderRecipes(){
  if(!catalog){main.innerHTML='<h1>Reseptit</h1><p class="empty">Lataa keittokirja ensin verkossa.</p>';return;}
  const cats=[...new Map(catalog.recipes.map(r=>[r.category_id,r.category])).entries()];
  main.innerHTML=`<h1>Keittokirja</h1><input id="recipe-search" placeholder="Hae reseptiä…" value="${esc(search)}"><select id="recipe-category" class="recipe-filter">${options([{value:'',label:'Kaikki reseptit'},...cats.map(([value,label])=>({value,label}))],recipeCategory)}</select><div id="recipe-results"></div>`;renderRecipeResults();
}
function matches(r,q){return r.name.toLocaleLowerCase('fi').includes(q.toLocaleLowerCase('fi'));}
function renderRecipeResults(){
  $('recipe-results').innerHTML=catalog.recipes.filter(r=>matches(r,search)&&(!recipeCategory||r.category_id===recipeCategory)).map(r=>`<button class="recipe-result" data-action="meal-recipe" data-id="${r.id}"><span>${esc(r.name)}<small> · ${esc(r.category)}</small></span>›</button>`).join('')||'<p>Ei hakutuloksia.</p>';
}
function showRecipes(ids){
  requireCatalog();
  const details=ids.map(id=>catalog.recipes.find(r=>r.id===id)).filter(Boolean);
  if(!details.length)throw Error('Reseptiä ei löydy.');
  open(details.map((r,i)=>{
    const rows=r.ingredients.map(x=>{const p=catalog.products.find(p=>p.id===x.product_id);return `<li>${esc(x.quantity_original)} ${esc(x.unit||p?.default_unit||'')} ${esc(p?.name)}${!x.unit&&!p?.default_unit?' <small>(yksikkö tarkistettava)</small>':''}</li>`;}).join('');
    return `<section><${i===0?'h2 id="dialog-title"':'h2'}>${esc(r.name)}</h2><p class="muted">${r.servings??'–'} annosta${r.servings_review?' (tarkistettava)':''}</p><h3>Ainesosat</h3><ul>${rows}</ul><h3>Valmistusohje</h3><p class="instructions">${esc(r.instructions)}</p>${r.source_credit?'<p class="muted">'+esc(r.source_credit)+'</p>':''}</section>`;
  }).join('')+button('recipe-to-list','Lisää ainesosat ostoslistaan',`data-recipes="${details.map(r=>r.id).join(',')}"`,'primary full'));
}
function renderSettings(){
  main.innerHTML=`<h1>Asetukset</h1><section class="card"><h2>Keittokirja</h2><p>${catalog?`${catalog.recipes.length} reseptiä · ${catalog.products.length} tuotetta`:'Ei ladattu'}</p><p class="muted">Keittokirjan päivitys ei muuta aktiivisia ostoslistoja.</p>
    ${button('refresh','Päivitä keittokirja','','primary')}</section><h2>Varmuuskopiointi</h2><section class="card stack"><p>Ostoslistat, kuittaukset ja omat tuotteet ovat vain tässä selaimessa. Tallenna varmuuskopio ennen puhelimen vaihtamista tai selaimen tietojen tyhjentämistä.</p>
    ${button('backup','Vie varmuuskopio')}${button('restore','Palauta varmuuskopio')}<input type="file" id="backup-file" class="hidden" accept=".json,application/json">
    ${button('persist','Pyydä pysyvää tallennustilaa')}</section><p class="muted">Ruokahuolto v0.5.1 · ostoslistat vain tällä laitteella</p>`;
}
function newList(){
  open(`<h2 id="dialog-title">Uusi lista</h2><form id="new-list-form"><label>Nimi<input name="name" required autofocus></label><label>Listan tyyppi<select name="type"><option value="custom">Oma lista</option><option value="continuous">Jatkuva</option><option value="reusable">Uudelleenkäytettävä</option></select></label><button class="primary full">Luo lista</button></form>`);
}
function editItem(l,item=null,name=''){
  const p=findProduct(item?.name||name), cats=categoryChoices();
  const defaultCategory=item?.category_id??p?.category_id??cats.find(c=>c.name==='Muut')?.id;
  open(`<h2 id="dialog-title">${item?'Muokkaa ostosta':'Lisää ostos'}</h2><form id="item-form" data-id="${esc(item?.id??'')}"><label>Tuote<input name="name" value="${esc(item?.name??name)}" required list="item-products"><datalist id="item-products">${productChoices().map(p=>'<option value="'+esc(p.name)+'"></option>').join('')}</datalist></label>
    <div class="form-grid"><label>Määrä<input name="quantity" value="${esc(item?.quantity)}" placeholder="Vapaa määrä"></label><label>Yksikkö<input name="unit" value="${esc(item?.unit??p?.default_unit??'')}" placeholder="esim. g, kpl"></label></div>
    <label>Osasto<select name="category">${options([...cats.map(c=>({value:c.id,label:c.name})),{value:'__new',label:'+ Oma osasto'}],defaultCategory)}</select></label><label id="custom-category" class="hidden">Oma osasto<input name="custom"></label>
    <button class="primary full">Tallenna</button></form>${item?button('delete-item','Poista pysyvästi',actionAttrs(item.id),'danger full'):''}`);
}
function listMenu(l){
  open(`<h2 id="dialog-title">Listan asetukset</h2><form id="rename-form"><label>Nimi<input name="name" required value="${esc(l.name)}"></label><button class="primary full">Tallenna nimi</button></form><hr>
    <div class="stack">${button('reset','Palauta kaikki kuittaukset')}${button('clear','Poista kaikki kuitatut','','danger')}${l.type!=='food'?button('delete-list','Poista lista pysyvästi','','danger'):''}</div>`);
}
function startDialog(){
  requireCatalog();
  const week=Math.min(state.nextWeek,catalog.shopping.cycle_weeks);
  open(`<h2 id="dialog-title">Uusi ostosjakso</h2><p>Korvaa aktiivisen ruokakauppalistan. Kuittaamattomat käsin lisätyt ostokset voi säilyttää.</p><form id="start-form"><label>Viikko<select name="week">${options(catalog.shopping.templates.map(t=>({value:t.week,label:'Viikko '+t.week})),week)}</select></label><label class="checklabel"><input type="checkbox" name="carry" checked> Säilytä kuittaamattomat käsin lisätyt</label><button class="primary full">Ota viikon pohja käyttöön</button></form><hr>${button('start-adhoc','Muodosta ad hoc -lista','','full')}`);
}
function startBuilder(listId,ids=[],replace=false){
  requireCatalog();
  builder={listId,replace,week:null,weekly:replace,carry:true,query:'',recipes:ids.map(id=>({id,servings:catalog.recipes.find(r=>r.id===id)?.servings||2}))};
  renderBuilder();
}
function renderBuilder(){
  const b=builder;
  open(`<h2 id="dialog-title">${b.replace?'Uusi ad hoc -kauppalista':'Lisää resepteistä'}</h2>
    <label>Ostoslista<select id="builder-list" ${b.replace?'disabled':''}>${options(state.lists.map(l=>({value:l.id,label:l.name})),b.listId)}</select></label>
    <label>Lisää viikkopohja<select id="builder-week">${options([{value:'',label:'Ei viikkopohjaa'},...catalog.shopping.templates.map(t=>({value:t.week,label:'Viikko '+t.week}))],b.week??'')}</select></label>
    <label class="checklabel"><input type="checkbox" id="builder-weekly" ${b.weekly?'checked':''} ${b.week?'disabled':''}> Lisää jokaviikkoiset ostokset ${b.week?'(sisältyvät viikkopohjaan)':''}</label>
    ${b.replace?'<label class="checklabel"><input type="checkbox" id="builder-carry" checked> Säilytä kuittaamattomat käsin lisätyt</label>':''}
    <h3>Valitut reseptit</h3><p class="muted">Oletuksena yksi alkuperäinen resepti. Muuta annosmäärää vain, jos haluat skaalata sitä.</p><div id="builder-chosen"></div>
    <input id="builder-query" placeholder="Hae lisättävää reseptiä…" value="${esc(b.query)}"><div id="builder-results"></div>
    ${button('builder-save',b.replace?'Muodosta ostoslista':'Lisää ostoslistaan','','primary full')}`);
  if(b.replace)$('builder-carry').checked=b.carry;
  renderChosen();renderBuilderResults();
}
function renderChosen(){
  $('builder-chosen').innerHTML=builder.recipes.map((x,i)=>{
    const r=catalog.recipes.find(r=>r.id===x.id);
    return `<div class="chosen"><div>${esc(r.name)}<small>Alkuperäinen resepti: ${r.servings??"–"} annosta</small><small class="warning">${!r.servings?'Annosmäärä puuttuu':r.servings_review?'Alkuperäinen annosmäärä tarkistettava':''}</small></div><input type="number" min="1" max="100" step="1" aria-label="Annoksia: ${esc(r.name)}" data-serving="${i}" value="${x.servings}">${button('builder-remove','×',`data-index="${i}" aria-label="Poista resepti"`)}</div>`;
  }).join('')||'<p class="muted">Ei valittuja reseptejä.</p>';
}
function renderBuilderResults(){
  const q=builder.query.trim();
  $('builder-results').innerHTML=q?catalog.recipes.filter(r=>matches(r,q)&&!builder.recipes.some(x=>x.id===r.id)).map(r=>button('builder-add',esc(r.name)+' +',actionAttrs(r.id),'recipe-result')).join('')||'<p>Ei hakutuloksia.</p>':'';
}
function pasteDialog(){
  open('<h2 id="dialog-title">Lisää monta ostosta</h2><p>Liitä yksi tuotteen nimi per rivi. Tunnetut tuotteet saavat osastonsa automaattisesti.</p><form id="paste-form"><textarea name="lines" rows="8" required></textarea><button class="primary full">Lisää listalle</button></form>');
}
function sharePreview(text){
  open(`<h2 id="dialog-title">Jaa ostoslista</h2><p>Voit kopioida kuittaamattomat ostokset ja liittää ne viestiin.</p>
    <textarea id="share-text" class="share-text" rows="12" readonly aria-label="Jaettava ostoslista">${esc(text)}</textarea>
    ${button('copy-share','Kopioi ostoslista','','primary full')}`);
}
async function shareList(list){
  if(!list.items.some(i=>!i.done))return;
  const text=shoppingListText(list);
  if(typeof navigator.share==='function'){
    try{await navigator.share({text});return;}
    catch(e){if(e.name==='AbortError')return;}
  }
  sharePreview(text);
}
async function copyShare(){
  const field=$('share-text');
  try{await navigator.clipboard.writeText(field.value);toast('Ostoslista kopioitu');}
  catch(e){field.focus();field.select();field.setSelectionRange(0,field.value.length);$('dialog-error').textContent='Valitse Kopioi selaimen valikosta.';}
}
function backup(){
  const blob=new Blob([JSON.stringify({format:'ruokahuolto-phone-backup',version:1,state},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ruokahuolto-listat-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function getFields(form){
  const f=new FormData(form),name=String(f.get('name')).trim(),p=findProduct(name);
  if(!name)throw Error('Anna tuotteen nimi.');
  let cat=categoryChoices().find(c=>c.id===f.get('category'));
  if(f.get('category')==='__new'){
    const n=String(f.get('custom')).trim();if(!n)throw Error('Anna osaston nimi.');
    cat=categoryChoices().find(c=>c.name.toLocaleLowerCase('fi')===n.toLocaleLowerCase('fi'))||{id:'local:'+n,name:n,sort_order:9999};
  }
  return {name,product_id:p?.product_id??null,category_id:cat?.id??null,category:cat?.name??'Muut',sort_order:cat?.sort_order??9999,
    quantity:String(f.get('quantity')||'').trim(),unit:String(f.get('unit')||'').trim(),warning:null};
}
function quickFields(name,p){return {name:p?.name??name,product_id:p?.product_id??null,category_id:p?.category_id??null,category:p?.category??'Muut',sort_order:p?.sort_order??9999,quantity:'',unit:p?.default_unit||''};}
function isItemEditing(form){return !!form.dataset.id;}
document.addEventListener('submit',async e=>{
  e.preventDefault();const form=e.target,f=new FormData(form),l=current();
  try{
    if(form.id==='quick-add'){
      const name=$('quick-name').value.trim(),p=findProduct(name);if(!name)return;
      if(!p){editItem(l,null,name);return;}
      await update(s=>{const dest=listBy(s,l.id),i=manualAdd(s,dest,quickFields(name,p),catalog);rememberProduct(s,i);});
      $('quick-name')?.focus();
    }else if(form.id==='new-list-form'){
      if(await update(s=>{const n=createList(s,String(f.get('name')),String(f.get('type')));selected=n.id;})){close();render();}
    }else if(form.id==='item-form'){
      const fields=getFields(form);
      if(await update(s=>{const dest=listBy(s,l.id);
        if(isItemEditing(form)){
          const i=dest.items.find(i=>i.id===form.dataset.id);if(!i)throw Error('Ostosta ei löydy.');
          Object.assign(i,fields);rememberProduct(s,i);
        }else{const i=manualAdd(s,dest,fields,catalog);rememberProduct(s,i);}
      },'Tallennettu'))close();
    }else if(form.id==='rename-form'){
      const name=String(f.get('name')).trim();if(!name)throw Error('Anna nimi.');
      if(await update(s=>listBy(s,l.id).name=name))close();
    }else if(form.id==='start-form'){
      const week=Number(f.get('week')),carry=f.has('carry');
      if(l.items.length&&!confirm('Otetaanko uusi ostosjakso käyttöön? Edellinen pohja ja kuittaukset poistuvat.'))return;
      if(await update(s=>startFood(s,catalog,week,carry),'Viikon pohja otettu käyttöön'))close();
    }else if(form.id==='paste-form'){
      const names=String(f.get('lines')).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      if(await update(s=>{const dest=listBy(s,l.id);for(const n of names){const i=manualAdd(s,dest,quickFields(n,findProduct(n)),catalog);rememberProduct(s,i);}},'Ostokset lisätty'))close();
    }
  }catch(e){showError(e);}
});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.id==='recipe-search'){search=t.value;renderRecipeResults();}
  if(t.id==='builder-query'){builder.query=t.value;renderBuilderResults();}
  if(t.dataset.serving!=null&&builder)builder.recipes[Number(t.dataset.serving)].servings=Number(t.value);
});
document.addEventListener('change',async e=>{
  const t=e.target;
  if(t.id==='recipe-category'){recipeCategory=t.value;renderRecipeResults();}
  if(t.id==='builder-list'&&builder)builder.listId=t.value;
  if(t.id==='builder-weekly'&&builder)builder.weekly=t.checked;
  if(t.id==='builder-week'&&builder){builder.week=Number(t.value)||null;if(builder.week)builder.weekly=false;renderBuilder();}
  if(t.id==='builder-carry'&&builder)builder.carry=t.checked;
  if(t.name==='category'&&t.closest('#item-form'))$('custom-category').classList.toggle('hidden',t.value!=='__new');
  if(t.name==='name'&&t.closest('#item-form')){
    const p=findProduct(t.value);if(p){const form=t.form;if(!isItemEditing(form)){form.elements.unit.value=p.default_unit||'';if(p.category_id)form.elements.category.value=p.category_id;}}
  }
  if(t.id==='backup-file'&&t.files[0]){
    try{
      const data=validateBackup(JSON.parse(await t.files[0].text()));
      if(confirm('Korvataanko kaikki tämän laitteen ostoslistat varmuuskopiolla?')){
        await write('state',data);state=data;selected=null;channel?.postMessage('state');render();toast('Varmuuskopio palautettu');
      }
    }catch(e){showError(e);}
    t.value='';
  }
});
document.addEventListener('click',async e=>{
  const b=e.target.closest('button');
  if(!b||b.disabled)return;
  if(b.dataset.tab){tab=b.dataset.tab;selected=null;applyCatalog();render();return;}
  const a=b.dataset.action,id=b.dataset.id,l=current();
  if(!a)return;
  try{
    switch(a){
      case 'open-list': selected=id;render();break;
      case 'open-week':await update(s=>{selected=openWeek(s,catalog,Number(id)).id;});break;
      case 'refresh-week':if(confirm('Palautetaanko viikkopohja? Vanhat kuittaukset ja reseptipohjan muutokset poistuvat. Kuittaamattomat käsin lisätyt säilyvät.'))await update(s=>openWeek(s,catalog,l.week,true),'Viikkopohja palautettu');break;
      case 'back':selected=null;render();break;
      case 'new-list':newList();break;
      case 'list-menu':listMenu(l);break;
      case 'edit-item':editItem(l,l.items.find(i=>i.id===id));break;
      case 'toggle':await update(s=>{const i=listBy(s,l.id).items.find(i=>i.id===id);if(i)checkItem(i,!i.done);});break;
      case 'delete-item':if(confirm('Poistetaanko ostos pysyvästi?')&&await update(s=>{const x=listBy(s,l.id);x.items=x.items.filter(i=>i.id!==id);}))close();break;
      case 'reset':if(await update(s=>listBy(s,l.id).items.forEach(i=>checkItem(i,false))))close();break;
      case 'clear':if(confirm('Poistetaanko kaikki kuitatut ostokset pysyvästi?')&&await update(s=>{const x=listBy(s,l.id);x.items=x.items.filter(i=>!i.done);}))close();break;
      case 'delete-list':if(confirm('Poistetaanko koko lista pysyvästi?')&&await update(s=>{s.lists=s.lists.filter(x=>x.id!==l.id);selected=null;}))close();break;
      case 'start':startDialog();break;
      case 'start-adhoc':startBuilder(l.id,[],true);break;
      case 'add-recipes':startBuilder(l.id);break;
      case 'meal-recipe':showRecipes([Number(id),...(b.dataset.side?[Number(b.dataset.side)]:[])]);break;
      case 'recipe-to-list':startBuilder(l?.id??state.lists.find(x=>x.type==='food').id,b.dataset.recipes.split(',').map(Number));break;
      case 'builder-add':{const r=catalog.recipes.find(r=>r.id===Number(id));builder.recipes.push({id:r.id,servings:r.servings||2});builder.query='';$('builder-query').value='';renderChosen();renderBuilderResults();break;}
      case 'builder-remove':builder.recipes.splice(Number(b.dataset.index),1);renderChosen();renderBuilderResults();break;
      case 'builder-save':{
        const build=structuredClone(builder);if(!build.week&&!build.weekly&&!build.recipes.length&&!build.replace)throw Error('Valitse resepti tai vakio-ostokset.');
        const incoming=[...(build.week?templateItems(catalog,build.week):build.weekly?weeklyItems(catalog):[]),...build.recipes.flatMap(r=>recipeItems(catalog,r.id,r.servings))];
        if(!build.replace&&listBy(state,build.listId)?.items.length&&!confirm('Lisätäänkö valitut ainekset nykyisiin ostoksiin? Olemassa olevat määrät eivät nollaudu.'))return;
        if(build.replace&&l.items.length&&!confirm('Korvataanko aktiivinen lista ad hoc -listalla?'))return;
        if(await update(s=>{const dest=build.replace?startFood(s,catalog,null,build.carry):listBy(s,build.listId);if(!dest)throw Error('Listaa ei löydy.');addItems(dest,incoming,catalog);selected=dest.id;tab='lists';},'Ostoslista päivitetty'))close();
        break;}
      case 'paste':pasteDialog();break;
      case 'share-list':await shareList(l);break;
      case 'copy-share':await copyShare();break;
      case 'refresh':try{await refreshCatalog();toast('Keittokirja päivitetty');}catch(e){toast(e.message);}break;
      case 'backup':backup();break;
      case 'restore':$('backup-file').click();break;
      case 'persist':{const granted=await navigator.storage?.persist?.();toast(granted?'Pysyvä tallennustila myönnetty':'Selain ei myöntänyt pysyvää tallennustilaa. Ota varmuuskopio.');break;}
    }
  }catch(e){showError(e);}
});
async function launch(){
  try{
    state=await read('state')??await change(()=>{});
    catalog=await read('catalog');if(catalog)validateCatalog(catalog);
    status();render();
    if(channel)channel.onmessage=async()=>{state=await read('state')??state;if(!dialog.open)render();};
    setupWorker().catch(()=>toast('Offline-käynnistys ei ole käytettävissä.'));
    try{await refreshCatalog();}catch(e){if(!catalog)toast('Keittokirjaa ei voitu ladata.');}
  }catch(e){main.textContent='Paikallinen tallennus ei toimi: '+e.message;}
}
window.addEventListener('offline',()=>{onlineCatalog=false;status();});
window.addEventListener('online',()=>checkUpdates(true));
window.addEventListener('focus',()=>checkUpdates());
document.addEventListener('visibilitychange',()=>{if(!document.hidden){applyCatalog();checkUpdates();}});
setInterval(()=>{if(!document.hidden)checkUpdates();},60000);
launch();
