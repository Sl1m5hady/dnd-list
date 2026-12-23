import {abilities, skills, createCharacter, normalize, clamp, mod, proficiency, signed, saveBonus, skillBonus, passive, damage, heal, importCharacter} from './model.mjs';
const $=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let records=[], active=null, dirty=false, saving=null, timer=null, busy=false, conflict=false, toastTimer=null;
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
const field=(c,k,label,type='text',extra='')=>'<label class="field '+extra+'"><input aria-label="'+esc(label)+'" data-field="'+k+'" type="'+type+'" value="'+esc(c[k])+'" '+(type==='number'?'step="1" min="0"':'maxlength="40000"')+'><span>'+esc(label)+'</span></label>';
const area=(c,k,label,extra='')=>'<label class="field notes-section '+extra+'"><textarea aria-label="'+esc(label)+'" data-field="'+k+'" maxlength="40000">'+esc(c[k])+'</textarea><span>'+esc(label)+'</span></label>';
const select=(key,n,max,label)=>'<select data-choice="'+key+'" aria-label="'+esc(label)+'">'+Array.from({length:max+1},(_,i)=>'<option value="'+i+'" '+(i===n?'selected':'')+'>'+i+'</option>').join('')+'</select>';
const panel=(title,body,extra='')=>'<section class="frame '+extra+'">'+body+'<h2 class="frame-label">'+title+'</h2></section>';
const skillOptions=(n,max)=>Array.from({length:max+1},(_,i)=>'<option value="'+i+'" '+(i===n?'selected':'')+'>'+['○','●','×2'][i]+'</option>').join('');
const abbreviations={str:'Сил',dex:'Лов',con:'Вын',int:'Инт',wis:'Муд',cha:'Хар'};
function render(){
 refreshPicker();
 const r=current();
 if(!r){$('sheet').innerHTML='<section class="frame empty-sheet"><h2>Лист персонажа</h2><p>Создай персонажа или импортируй JSON.</p></section>';return}
 const c=r.character;
 const scoreCards=abilities.map(([k,name])=>'<div class="ability frame"><span class="ability-label">'+name+'</span><output class="ability-mod" id="mod-'+k+'" aria-label="Модификатор: '+name+'">'+signed(mod(c.abilities[k]))+'</output><input type="number" min="1" max="30" step="1" aria-label="Значение: '+name+'" data-ability="'+k+'" value="'+c.abilities[k]+'"></div>').join('');
 const row=(k,name,kind,bonus,ability='')=>'<div class="row"><select class="check" data-proficiency="'+kind+':'+k+'" aria-label="Владение: '+name+'">'+skillOptions(c[kind][k],kind==='skills'?2:1)+'</select><output class="bonus" id="'+kind+'-'+k+'">'+signed(bonus)+'</output><strong>'+name+(ability?' <small>('+abbreviations[ability]+')</small>':'')+'</strong></div>';
 const training=abilities.map(([k,n])=>row(k,n,'saves',saveBonus(c,k))).join('');
 const skillRows=skills.map(([k,n,a])=>row(k,n,'skills',skillBonus(c,k),a)).join('');
 const identity='<div class="identity"><section class="name-frame frame"><div class="sheet-title">DUNGEONS &amp; DRAGONS</div>'+field(c,'name','Имя персонажа','text','character-name')+'</section><section class="metadata frame"><div class="class-level">'+field(c,'className','Класс')+field(c,'level','Уровень','number')+'</div>'+field(c,'background','Происхождение')+field(c,'player','Имя игрока')+field(c,'race','Раса')+field(c,'alignment','Мировоззрение')+field(c,'xp','Опыт','number')+'</section></div>';
 const combat='<section class="combat-panel"><div class="metrics"><div class="metric frame shield">'+field(c,'ac','Класс брони','number')+'</div><div class="metric frame"><output id="initiative">'+signed(mod(c.abilities.dex))+'</output><span class="label">Инициатива</span></div><div class="metric frame">'+field(c,'speed','Скорость')+'</div></div>'+
 '<div class="frame hp-current"><div class="maximum">'+field(c,'hpMax','Максимум ПЗ','number')+'</div>'+field(c,'hp','Текущие пункты здоровья','number','current-number')+'<progress id="hp-meter" max="'+Math.max(1,c.hpMax)+'" value="'+c.hp+'" aria-label="Здоровье"></progress><div class="actions"><input id="hp-amount" type="number" min="0" max="99999" value="1" aria-label="Величина изменения"><button class="danger" data-action="damage">Урон</button><button data-action="heal">Лечение</button></div></div>'+
 '<div class="frame temporary">'+field(c,'tempHp','Временные пункты здоровья','number')+'</div><div class="health-bottom"><div class="frame">'+field(c,'hitDice','Кости здоровья')+'</div><div class="frame death"><div class="death-row"><span>Успехи</span>'+select('successes',c.successes,3,'Успехи')+'</div><div class="death-row"><span>Провалы</span>'+select('failures',c.failures,3,'Провалы')+'</div><h2 class="frame-label">Испытания против смерти</h2></div></div></section>';
 const attackRows=c.attacks.map((a,i)=>'<div class="attack-row"><input data-attack="'+i+':name" aria-label="Название атаки" maxlength="200" value="'+esc(a.name)+'"><input data-attack="'+i+':bonus" aria-label="Бонус атаки" maxlength="100" value="'+esc(a.bonus)+'"><input data-attack="'+i+':damage" aria-label="Урон и вид" maxlength="200" value="'+esc(a.damage)+'"><button class="danger" data-remove="'+i+'" aria-label="Удалить атаку">×</button></div>').join('');
 const coins='<div class="coins">'+[['cp','ММ'],['sp','СМ'],['ep','ЭМ'],['gp','ЗМ'],['pp','ПМ']].map(([k,n])=>field(c,k,n,'number')).join('')+'</div>';
 $('sheet').innerHTML=identity+'<div class="paper-grid"><div class="left-column"><div class="stats-grid"><div class="abilities">'+scoreCards+'</div><div class="training">'+
 '<label class="frame band inspiration"><input data-field="inspiration" type="checkbox" '+(c.inspiration?'checked':'')+'> <span>Вдохновение</span></label><div class="frame band"><output id="prof">'+signed(proficiency(c.level))+'</output><span>Бонус умения</span></div>'+
 panel('Испытания','<div class="rows">'+training+'</div>','saving-throws')+
 panel('Навыки','<div class="rows">'+skillRows+'</div>','skills')+'</div></div>'+
 '<div class="frame band passive"><output id="passive">'+passive(c)+'</output><span>Пассивная мудрость (внимание)</span></div>'+panel('Прочие владения и языки',area(c,'languages','Прочие владения и языки','unlabelled'),'language-frame')+
 '</div><div class="middle-column">'+combat+panel('Атаки и заклинания','<div class="attack-head"><span>Название</span><span>Бонус атаки</span><span>Урон/вид</span></div>'+attackRows+'<button id="addAttack" data-action="add-attack">＋ Добавить атаку</button>'+area(c,'spells','Заклинания и ячейки'),'attacks')+
 panel('Снаряжение','<div class="equipment-body">'+coins+area(c,'equipment','Предметы и инвентарь','unlabelled')+'</div>','equipment')+
 '</div><div class="right-column"><section class="personality">'+area(c,'traits','Свойства личности','frame')+area(c,'ideals','Идеалы','frame')+area(c,'bonds','Узы','frame')+area(c,'flaws','Изъяны','frame')+'</section>'+
 panel('Умения и особенности',area(c,'features','Классовые и расовые особенности')+area(c,'notes','Заметки'),'features')+'</div></div><div class="dangerzone"><button class="danger" data-action="delete">Удалить персонажа</button></div>';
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
async function add(c){if(!(await flush()))return;const r=await api('characters','POST',c);records.push(r);active=c.id;dirty=false;conflict=false;render();status('Сохранено в SQLite')}
$('new').addEventListener('click',()=>locked(()=>add(createCharacter())));
$('characters').addEventListener('change',e=>{const next=e.target.value;locked(async()=>{if(!(await flush()))return;active=next;render()})});
$('save').addEventListener('click',async()=>{if(await flush())toast('Сохранено')});
$('export').addEventListener('click',()=>{const c=current()?.character;if(!c)return;const blob=new Blob([JSON.stringify({version:1,character:c},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=(c.name||'character').replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,100)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)});
$('import').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;if(f.size>2_000_000){toast('Слишком большой файл');return}try{const c=importCharacter(await f.text());await locked(()=>add(c))}catch(err){toast('Импорт не выполнен: '+err.message)}});
$('print').addEventListener('click',()=>window.print());
$('sheet').addEventListener('click',e=>{
 const t=e.target.closest('button');const c=current()?.character;if(!t||!c||busy)return;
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
