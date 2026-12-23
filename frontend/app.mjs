import {abilities, skills, createCharacter, normalize, clamp, mod, proficiency, signed, saveBonus, skillBonus, passive, damage, heal, roll, importCharacter} from './model.mjs';
const $=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let records=[], active=null, dirty=false, saving=null, timer=null, busy=false, conflict=false, toastTimer=null;
let rollText='Выбери кубик или нажми на модификатор.';
const current=()=>records.find(r=>r.character.id===active);
const status=(msg,error=false)=>{$('status').textContent=msg;$('status').classList.toggle('error',error)};
const toast=msg=>{$('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4200)};
async function api(path,method='GET',body){
 const res=await fetch('./api/'+path,{method,credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 if(!res.ok){let data;try{data=await res.json()}catch{}const reason=typeof data?.detail==='string'?data.detail:'HTTP '+res.status;const err=new Error(reason);err.status=res.status;throw err}
 return res.status===204?null:res.json();
}
function refreshPicker(){
 $('characters').replaceChildren(...records.map(r=>{const o=document.createElement('option');o.value=r.character.id;o.textContent=r.character.name||'Без имени';o.selected=o.value===active;return o}));
}
const field=(c,k,label,type='text',extra='')=>'<label class="field '+extra+'">'+esc(label)+'<input data-field="'+k+'" type="'+type+'" value="'+esc(c[k])+'" '+(type==='number'?'step="1" min="0"':'maxlength="40000"')+'></label>';
const area=(c,k,label)=>'<label class="field notes-section">'+esc(label)+'<textarea data-field="'+k+'" maxlength="40000">'+esc(c[k])+'</textarea></label>';
const select=(key,n,max,label)=>'<select data-choice="'+key+'" aria-label="'+esc(label)+'">'+Array.from({length:max+1},(_,i)=>'<option value="'+i+'" '+(i===n?'selected':'')+'>'+i+'</option>').join('')+'</select>';
const panel=(title,body)=>'<section class="panel"><h2>'+title+'</h2>'+body+'</section>';
const skillOptions=(n,max)=>Array.from({length:max+1},(_,i)=>'<option value="'+i+'" '+(i===n?'selected':'')+'>'+['—','✓','×2'][i]+'</option>').join('');
function render(){
 refreshPicker();
 const r=current();
 if(!r){$('sheet').innerHTML='<section class="panel"><h2>Здесь будет история твоего персонажа</h2><p class="muted">Создай персонажа или импортируй JSON.</p></section>';return}
 const c=r.character;
 const scoreCards=abilities.map(([k,name])=>'<div class="ability"><span>'+name+'</span><input type="number" min="1" max="30" step="1" aria-label="'+name+'" data-ability="'+k+'" value="'+c.abilities[k]+'"><button data-roll="ability:'+k+'" aria-label="Бросить '+name+'" id="mod-'+k+'">'+signed(mod(c.abilities[k]))+'</button></div>').join('');
 const row=(k,name,kind,bonus,ability='')=>'<div class="row"><select class="check" data-proficiency="'+kind+':'+k+'" aria-label="Владение: '+name+'">'+skillOptions(c[kind][k],kind==='skills'?2:1)+'</select><button class="bonus" data-roll="'+kind+':'+k+'" id="'+kind+'-'+k+'">'+signed(bonus)+'</button><strong>'+name+(ability?' <small>('+abilities.find(x=>x[0]===ability)[1]+')</small>':'')+'</strong></div>';
 const training=abilities.map(([k,n])=>row(k,n,'saves',saveBonus(c,k))).join('');
 const skillRows=skills.map(([k,n,a])=>row(k,n,'skills',skillBonus(c,k),a)).join('');
 const identity='<section class="panel identity">'+field(c,'name','Имя персонажа','text','wide')+field(c,'className','Класс')+field(c,'level','Уровень','number')+field(c,'race','Раса')+field(c,'background','Происхождение')+field(c,'alignment','Мировоззрение')+field(c,'player','Игрок')+field(c,'xp','Опыт','number')+'</section>';
 const combat='<div class="metrics"><div class="metric"><span class="label">Класс брони</span><input aria-label="Класс брони" data-field="ac" type="number" min="0" value="'+c.ac+'"></div><div class="metric"><span class="label">Инициатива</span><button id="initiative" class="mini" data-roll="ability:dex">'+signed(mod(c.abilities.dex))+'</button></div><div class="metric"><span class="label">Скорость</span><input aria-label="Скорость" data-field="speed" value="'+esc(c.speed)+'" placeholder="30 фт."></div></div>'+
 '<div class="hp">'+field(c,'hp','Текущие ПЗ','number')+field(c,'hpMax','Макс. ПЗ','number')+field(c,'tempHp','Временные','number')+'</div><progress id="hp-meter" max="'+Math.max(1,c.hpMax)+'" value="'+c.hp+'" aria-label="Здоровье"></progress><div class="actions"><input id="hp-amount" type="number" min="0" max="99999" value="1" aria-label="Величина изменения"><button class="danger" data-action="damage">Урон</button><button data-action="heal">Лечение</button></div>'+field(c,'hitDice','Кости здоровья')+
 '<div class="death-row"><span>Спасброски от смерти · успехи</span>'+select('successes',c.successes,3,'Успехи')+'</div><div class="death-row"><span>Провалы</span>'+select('failures',c.failures,3,'Провалы')+'</div>';
 const attackRows=c.attacks.map((a,i)=>'<div class="attack-row"><input data-attack="'+i+':name" aria-label="Название атаки" placeholder="Меч" maxlength="200" value="'+esc(a.name)+'"><input data-attack="'+i+':bonus" aria-label="Бонус атаки" placeholder="+5" maxlength="100" value="'+esc(a.bonus)+'"><input data-attack="'+i+':damage" aria-label="Урон и вид" placeholder="1d8 + 3" maxlength="200" value="'+esc(a.damage)+'"><button class="danger" data-remove="'+i+'" aria-label="Удалить атаку">×</button></div>').join('');
 const coins='<div class="coins">'+[['cp','ММ'],['sp','СМ'],['ep','ЭМ'],['gp','ЗМ'],['pp','ПМ']].map(([k,n])=>field(c,k,n,'number')).join('')+'</div>';
 $('sheet').innerHTML=identity+'<div class="layout"><div class="stack">'+
 panel('Характеристики','<div class="abilities">'+scoreCards+'</div><div class="metrics proficiency"><div class="metric"><span class="label">Бонус умения</span><output id="prof">'+signed(proficiency(c.level))+'</output></div><div class="metric"><span class="label">Пасс. внимание</span><output id="passive">'+passive(c)+'</output></div></div><label class="inspiration"><input data-field="inspiration" type="checkbox" '+(c.inspiration?'checked':'')+'> Вдохновение</label><h3>Спасброски</h3><div class="rows">'+training+'</div>')+
 panel('Навыки','<p class="muted">— нет владения · ✓ владение · ×2 компетентность</p><div class="rows">'+skillRows+'</div>')+
 '</div><div class="stack">'+panel('Бой и здоровье',combat)+panel('Атаки и заклинания',(attackRows||'<p class="empty">Пока нет атак.</p>')+'<button id="addAttack" data-action="add-attack">＋ Добавить атаку</button><h3>Заклинания</h3>'+area(c,'spells','Заклинания и ячейки'))+
 panel('Снаряжение',coins+area(c,'equipment','Предметы и инвентарь')+area(c,'languages','Прочие владения и языки'))+
 panel('Кубики','<div class="roll-bar">'+[4,6,8,10,12,20,100].map(n=>'<button data-roll="d:'+n+'">d'+n+'</button>').join('')+'</div><div class="roll-result" id="roll-result" aria-live="polite">'+esc(rollText)+'</div>')+
 '</div><div class="stack">'+panel('Личность',area(c,'traits','Черты личности')+area(c,'ideals','Идеалы')+area(c,'bonds','Узы')+area(c,'flaws','Изъяны'))+
 panel('Умения и особенности',area(c,'features','Классовые и расовые особенности')+area(c,'notes','Заметки'))+'</div></div><div class="dangerzone"><button class="danger" data-action="delete">Удалить персонажа</button></div>';
}
function refreshDerived(c){
 for(const [k] of abilities){$('mod-'+k).textContent=signed(mod(c.abilities[k]));$('saves-'+k).textContent=signed(saveBonus(c,k))}
 for(const [k] of skills)$('skills-'+k).textContent=signed(skillBonus(c,k));
 $('prof').textContent=signed(proficiency(c.level));$('passive').textContent=passive(c);$('initiative').textContent=signed(mod(c.abilities.dex));
 $('hp-meter').max=Math.max(1,c.hpMax);$('hp-meter').value=c.hp;
}
function markDirty(){dirty=true;status('Изменения не сохранены');clearTimeout(timer);if(!conflict)timer=setTimeout(()=>flush(),500)}
async function flush(){
 clearTimeout(timer);
 if(conflict)return false;
 if(saving){const ok=await saving;if(!ok)return false;if(dirty)return flush();return !conflict}
 if(!dirty||!current())return true;
 const r=current(), snapshot=structuredClone(r.character), revision=r.revision;
 dirty=false;status('Сохранение…');
 let failed=false;
 saving=(async()=>{try{const next=await api('characters/'+encodeURIComponent(snapshot.id),'PUT',{character:snapshot,revision});r.revision=next.revision;if(!dirty)status('Сохранено в SQLite');return true}
 catch(e){dirty=true;failed=true;conflict=e.status===409;status(conflict?'Конфликт: экспортируй свою версию, затем обнови страницу':'Не удалось сохранить. Нажми «Сохранить» повторно.',true);return false}
 })();
 await saving;saving=null;
 if(failed)return false;
 if(dirty)return flush();
 return true;
}
function onInput(e){
 const r=current();if(!r||busy)return;const c=r.character,t=e.target;
 if(t.dataset.field){
  let k=t.dataset.field;
  if(t.type==='checkbox')c[k]=t.checked?1:0;
  else if(t.type==='number'){
   const limits={level:[1,20],xp:[0,99999999],ac:[0,99],hp:[0,c.hpMax],hpMax:[0,99999],tempHp:[0,99999]};
   const [min,max]=limits[k]??[0,999999];c[k]=clamp(t.value,min,max,min);
   if(k==='hpMax'&&c.hp>c.hpMax){c.hp=c.hpMax;const hp=document.querySelector('[data-field="hp"]');hp.value=c.hp}
  }else c[k]=t.value;
  if(k==='name')refreshPicker();
 } else if(t.dataset.ability)c.abilities[t.dataset.ability]=clamp(t.value,1,30,10);
 else if(t.dataset.proficiency){const [kind,k]=t.dataset.proficiency.split(':');c[kind][k]=Number(t.value)}
 else if(t.dataset.choice)c[t.dataset.choice]=Number(t.value);
 else if(t.dataset.attack){const [idx,k]=t.dataset.attack.split(':');c.attacks[idx][k]=t.value}
 else return;
 refreshDerived(c);markDirty();
}
$('sheet').addEventListener('input',onInput);
$('sheet').addEventListener('change',e=>{const t=e.target,c=current()?.character;if(!c)return;if(t.type==='number'){if(t.dataset.field)t.value=c[t.dataset.field];if(t.dataset.ability)t.value=c.abilities[t.dataset.ability]}});
async function locked(fn){if(busy)return;busy=true;$('sheet').inert=true;try{await fn()}catch(e){toast('Ошибка: '+e.message);status('Операция не выполнена',true)}finally{busy=false;$('sheet').inert=false;refreshPicker()}}
async function add(c){if(!(await flush()))return;const r=await api('characters','POST',c);records.push(r);active=c.id;dirty=false;conflict=false;rollText='Выбери кубик или нажми на модификатор.';render();status('Сохранено в SQLite')}
$('new').addEventListener('click',()=>locked(()=>add(createCharacter())));
$('characters').addEventListener('change',e=>{const next=e.target.value;locked(async()=>{if(!(await flush()))return;active=next;rollText='Выбери кубик или нажми на модификатор.';render()})});
$('save').addEventListener('click',async()=>{if(await flush())toast('Сохранено')});
$('export').addEventListener('click',()=>{const c=current()?.character;if(!c)return;const blob=new Blob([JSON.stringify({version:1,character:c},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=(c.name||'character').replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,100)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)});
$('import').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;if(f.size>2_000_000){toast('Слишком большой файл');return}try{const c=importCharacter(await f.text());await locked(()=>add(c))}catch(err){toast('Импорт не выполнен: '+err.message)}});
$('print').addEventListener('click',()=>window.print());
$('sheet').addEventListener('click',e=>{
 const t=e.target.closest('button');const c=current()?.character;if(!t||!c||busy)return;
 if(t.dataset.roll){const [kind,key]=t.dataset.roll.split(':');let sides=20,bonus=0,label='d20';
  if(kind==='d'){sides=Number(key);label='d'+key}else if(kind==='ability'){bonus=mod(c.abilities[key]);label=abilities.find(x=>x[0]===key)[1]}else if(kind==='saves'){bonus=saveBonus(c,key);label='Спасбросок: '+abilities.find(x=>x[0]===key)[1]}else {bonus=skillBonus(c,key);label=skills.find(x=>x[0]===key)[1]}
  const raw=roll(sides);rollText=label+': '+raw+(bonus!==0?' '+signed(bonus):'')+' = '+(raw+bonus);$('roll-result').textContent=rollText;toast(rollText);return;
 }
 if(t.dataset.remove!==undefined){c.attacks.splice(Number(t.dataset.remove),1);markDirty();render();return}
 const a=t.dataset.action;
 if(a==='damage'||a==='heal'){const n=Number($('hp-amount').value);if(a==='damage')damage(c,n);else heal(c,n);document.querySelector('[data-field="hp"]').value=c.hp;document.querySelector('[data-field="tempHp"]').value=c.tempHp;refreshDerived(c);markDirty()}
 if(a==='add-attack'){if(c.attacks.length>=50){toast('Максимум 50 атак');return}c.attacks.push({name:'',bonus:'',damage:''});markDirty();render();document.querySelector('[data-attack="'+(c.attacks.length-1)+':name"]').focus()}
 if(a==='delete'&&confirm('Удалить персонажа «'+(c.name||'Без имени')+'»? Экспортируй его заранее, если нужен.'))locked(async()=>{if(!(await flush()))return;const r=current();await api('characters/'+encodeURIComponent(c.id)+'?revision='+r.revision,'DELETE');records=records.filter(x=>x.character.id!==c.id);active=records[0]?.character.id??null;dirty=false;render();status('Персонаж удалён')});
});
window.addEventListener('beforeunload',e=>{if(dirty||saving){e.preventDefault();e.returnValue=''}});
async function start(){
 try{records=(await api('characters')).map(r=>({character:normalize(r.character),revision:r.revision}));active=records[0]?.character.id??null;render();status('Подключено к SQLite')}
 catch(e){status('Не удалось подключиться к серверу. Обнови страницу.',true);$('sheet').textContent=e.message}
}
start();
