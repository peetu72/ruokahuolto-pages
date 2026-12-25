// Pure list operations. Quantities use decimal rational arithmetic, never guessed units.
export const DAYS=['','Ma','Ti','Ke','To','Pe','La','Su'];
export const uid=()=>globalThis.crypto?.randomUUID?.()??('id-'+Date.now()+'-'+Math.random().toString(36).slice(2));
const U={g:['mass','1'],kg:['mass','1000'],mg:['mass','0.001'],ml:['volume','1'],cl:['volume','10'],dl:['volume','100'],l:['volume','1000'],tl:['volume','5'],rkl:['volume','15']};
const unitInfo=u=>Object.hasOwn(U,u)?U[u]:['custom:'+u,'1'];
const gcd=(a,b)=>b?gcd(b,a%b):a;
const rat=(n,d=1n)=>{const g=gcd(n,d);return [n/g,d/g]};
const plus=(a,b)=>rat(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
const times=(a,b)=>rat(a[0]*b[0],a[1]*b[1]);
const div=(a,b)=>rat(a[0]*b[1],a[1]*b[0]);
function parse(s){
  const v=String(s??'').trim().replace(',','.');
  if(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)||v.length>80)return null;
  const [whole,frac='']=v.split('.');
  return rat(BigInt((whole||'0')+frac),10n**BigInt(frac.length));
}
function format(a){
  const [n,d]=a;let q=n/d,r=n%d,str=String(q);
  if(!r)return {text:str,approx:false};
  str+='.';
  for(let i=0;r&&i<8;i++){r*=10n;str+=String(r/d);r%=d;}
  return {text:str,approx:!!r};
}
const folded=v=>String(v??'').trim().toLocaleLowerCase('fi');
const same=(a,b)=>a.product_id!=null&&b.product_id!=null?String(a.product_id)===String(b.product_id):folded(a.name)===folded(b.name);
const catalogProduct=(catalog,id)=>catalog?.products?.find(p=>p.id===id);
export function initialState(){
  return {schema:1,nextWeek:1,localProducts:[],lists:[
    {id:'food',name:'Ruokaostokset',type:'food',week:null,items:[]},
    {id:'tools',name:'Tokmanni / Puuilo',type:'continuous',items:[]},
    {id:'sailing',name:'Purjehdus',type:'reusable',items:[]},
    {id:'hike',name:'Retki',type:'reusable',items:[]}
  ]};
}
export function createList(state,name,type='custom'){
  const list={id:uid(),name:name.trim(),type,items:[]};
  if(!list.name)throw Error('Anna listalle nimi.');
  state.lists.push(list);return list;
}
export function itemFrom(row,origin='recipe'){
  return {id:uid(),name:row.name,product_id:row.product_id??null,category_id:row.category_id??null,
    category:row.category??'Muut',sort_order:row.sort_order??9999,
    quantity:row.quantity==null?'':String(row.quantity),unit:row.unit||'',warning:row.warning||null,
    done:false,checkedAt:null,origin};
}
function itemFor(catalog,row,origin){
  const p=catalogProduct(catalog,row.product_id);
  if(!p)throw Error('Tuote puuttuu keittokirjan tiedoista.');
  const c=catalog.categories.find(c=>c.id===p.category_id);
  return itemFrom({name:p.name,product_id:p.id,category_id:p.category_id,category:c?.name??'Muut',
    sort_order:c?.sort_order??9999,quantity:row.quantity,unit:row.unit,warning:row.warning},origin);
}
function getRat(i){
  // Rounded values and unknown units remain separate.
  if(i.warning||!i.unit)return null;
  return parse(i.quantity);
}
export function addItems(list,incoming,catalog){
  for(const item of incoming){
    const amount=getRat(item);
    const match=amount&&list.items.find(x=>!x.done&&(!['food','week'].includes(list.type)||x.origin===item.origin||x.origin!=='manual'&&item.origin!=='manual')&&same(x,item)&&getRat(x)&&unitInfo(x.unit)[0]===unitInfo(item.unit)[0]);
    if(match){
      const dim=unitInfo(match.unit)[0];
      const sum=plus(times(getRat(match),parse(unitInfo(match.unit)[1])),times(amount,parse(unitInfo(item.unit)[1])));
      const pref=catalogProduct(catalog,match.product_id)?.default_unit;
      let target=pref&&unitInfo(pref)[0]===dim?pref:match.unit;
      let result=format(div(sum,parse(unitInfo(target)[1])));
      if(result.approx&&dim==='volume'){target='ml';result=format(sum);}
      if(result.approx&&dim==='mass'){target='g';result=format(sum);}
      match.quantity=result.text;match.unit=target;
      if(result.approx) match.warning='Määrä pyöristetty';
      if(match.origin==='manual'||item.origin==='manual')match.origin='manual';
    }else if(!item.quantity&&!item.unit&&list.items.some(x=>!x.done&&same(x,item)&&!x.quantity&&!x.unit&&!x.warning&&!item.warning)){
      // Identical unspecified requirements need only one reminder.
      const existing=list.items.find(x=>!x.done&&same(x,item)&&!x.quantity&&!x.unit&&!x.warning);
      if(item.origin==='manual')existing.origin='manual';
    }else list.items.push(item);
  }
}
export function recipeItems(catalog,id,servings){
  const recipe=catalog.recipes.find(r=>r.id===id);
  if(!recipe)throw Error('Reseptiä ei löydy.');
  if(!Number.isInteger(servings)||servings<1||servings>100)throw Error('Annosmäärän tulee olla 1–100.');
  const original=recipe.servings;
  const scale=original?rat(BigInt(servings),BigInt(original)):rat(1n);
  return recipe.ingredients.map(i=>{
    const p=catalogProduct(catalog,i.product_id),unit=i.unit||p?.default_unit||'';
    const q=parse(i.quantity_decimal);let quantity=i.quantity_original;
    let warning=unit?null:'Yksikkö tarkistettava';
    if(q){const result=format(times(q,scale));quantity=result.text;if(result.approx)warning='Määrä pyöristetty';}
    else warning='Määrä tarkistettava';
    if(!original)warning='Alkuperäinen annosmäärä puuttuu';
    return itemFor(catalog,{product_id:i.product_id,quantity,unit,warning},'recipe');
  });
}
export function weeklyItems(catalog){
  return catalog.weekly_items.map(i=>{
    const unit=i.quantity_decimal==null?'':i.unit||catalogProduct(catalog,i.product_id)?.default_unit||'';
    return itemFor(catalog,{product_id:i.product_id,quantity:i.quantity_decimal,unit,
      warning:i.quantity_decimal!=null&&!unit?'Yksikkö tarkistettava':null},'weekly');
  });
}
export function templateItems(catalog,week){
  const t=catalog.shopping.templates.find(t=>t.week===week);
  if(!t)throw Error('Viikon kauppalistapohjaa ei löydy.');
  return t.items.map(i=>itemFrom(i,'template'));
}
export function openWeek(state,catalog,week,refresh=false){
  const id='week-'+week;
  let l=state.lists.find(l=>l.id===id);
  if(!l){
    l={id,name:'Viikko '+week,type:'week',week,items:templateItems(catalog,week)};
    state.lists.push(l);
  }else if(refresh){
    const manual=l.items.filter(i=>i.origin==='manual'&&!i.done);
    l.items=[...templateItems(catalog,week),...manual];
  }
  return l;
}
export function startFood(state,catalog,week=null,carry=true){
  const l=state.lists.find(l=>l.type==='food');
  if(!l)throw Error('Ruokaostoslistaa ei löydy.');
  const kept=carry?l.items.filter(i=>i.origin==='manual'&&!i.done):[];
  // Keep the new template and carried manual additions as distinct rows, so later
  // next-week transitions never carry generated quantities along with manual ones.
  l.items=week==null?[]:templateItems(catalog,week);
  l.items.push(...kept);
  l.week=week;
  if(week!=null)state.nextWeek=week%catalog.shopping.cycle_weeks+1;
  return l;
}
export function checkItem(item,done,now=Date.now()){
  item.done=done;item.checkedAt=done?now:null;
}
export function manualAdd(state,list,fields,catalog){
  const name=fields.name.trim();if(!name)throw Error('Anna tuotteen nimi.');
  const row=itemFrom({...fields,name},'manual');
  // Restore an old checked reminder only if no active match exists.
  const active=list.items.find(i=>!i.done&&same(i,row)&&i.unit===row.unit);
  const old=list.items.find(i=>i.done&&same(i,row)&&i.unit===row.unit);
  if(active&&!row.quantity){return active;}
  if(!active&&old){Object.assign(old,{...row,id:old.id,quantity:row.quantity||old.quantity});return old;}
  // Explicit manual amounts stay independent of generated quantities.
  list.items.push(row);
  return row;
}
export function rememberProduct(state,item){
  const name=item.name.trim();if(!name)return;
  const p={name,product_id:item.product_id??null,category_id:item.category_id??null,
    category:item.category,sort_order:item.sort_order,default_unit:item.unit||''};
  state.localProducts=state.localProducts.filter(x=>folded(x.name)!==folded(name));
  state.localProducts.push(p);
}
export function sortItems(items){
  return [...items].sort((a,b)=>Number(a.done)-Number(b.done)||
    (a.done?(b.checkedAt??0)-(a.checkedAt??0):(a.sort_order??9999)-(b.sort_order??9999)||
      String(a.category).localeCompare(String(b.category),'fi')||a.name.localeCompare(b.name,'fi')));
}
// A plain-text snapshot of the shopping still to do. Never change list state.
export function shoppingListText(list){
  const oneLine=value=>String(value??'').replace(/\s+/g,' ').trim();
  const active=sortItems(list.items).filter(i=>!i.done);
  const lines=[oneLine(list.name)||'Ostoslista'];
  const groups=[];
  for(const item of active){
    const category=oneLine(item.category)||'Muut';
    let group=groups.find(g=>g.id===item.category_id&&g.category===category);
    if(!group){group={id:item.category_id,category,items:[]};groups.push(group);}
    group.items.push(item);
  }
  for(const group of groups){
    lines.push('',group.category);
    for(const i of group.items){
      const amount=oneLine(i.quantity);
      const quantity=amount?[amount,oneLine(i.unit)].filter(Boolean).join(' '):'';
      lines.push('• '+oneLine(i.name)+(quantity?' – '+quantity:'')+(i.warning?' ('+oneLine(i.warning)+')':''));
    }
  }
  return lines.join('\n');
}
export function validateCatalog(c){
  if(c?.schema!==1||!Array.isArray(c.products)||!Array.isArray(c.categories)||!Array.isArray(c.recipes)
    ||!Array.isArray(c.weekly_items)||!Array.isArray(c.shopping?.templates)||!Array.isArray(c.meal_plan))
    throw Error('Keittokirjan tietomuoto ei ole yhteensopiva.');
  return c;
}
export function validateBackup(b){
  const s=b?.state;
  if(b?.format!=='ruokahuolto-phone-backup'||b.version!==1||s?.schema!==1||
    !Array.isArray(s.lists)||!Array.isArray(s.localProducts)||!Number.isInteger(s.nextWeek)||s.nextWeek<1||
    s.lists.filter(l=>l.type==='food').length!==1||new Set(s.lists.map(l=>l.id)).size!==s.lists.length||
    s.lists.some(l=>typeof l.id!=='string'||typeof l.name!=='string'||!Array.isArray(l.items)||
      new Set(l.items.map(i=>i.id)).size!==l.items.length||l.items.some(i=>typeof i.id!=='string'||typeof i.name!=='string'||
        typeof i.done!=='boolean'||typeof i.quantity!=='string'||typeof i.unit!=='string'||typeof i.category!=='string'))||
    s.localProducts.some(p=>typeof p.name!=='string'||typeof p.category!=='string'))
    throw Error('Varmuuskopio ei ole kelvollinen.');
  return structuredClone(s);
}
