export const abilities = [
 ['str','Сила'],['dex','Ловкость'],['con','Выносливость'],
 ['int','Интеллект'],['wis','Мудрость'],['cha','Харизма']
];
export const skills = [
 ['acrobatics','Акробатика','dex'],['animal','Дрессировка','wis'],['arcana','Магия','int'],['athletics','Атлетика','str'],
 ['deception','Обман','cha'],['history','История','int'],['perception','Внимание','wis'],['intimidation','Запугивание','cha'],
 ['investigation','Расследование','int'],['medicine','Медицина','wis'],['nature','Природа','int'],['insight','Проницательность','wis'],
 ['performance','Исполнение','cha'],['persuasion','Убеждение','cha'],['religion','Религия','int'],['sleight','Ловкость рук','dex'],
 ['stealth','Скрытность','dex'],['survival','Выживание','wis']
];
const textFields = ['name','className','race','background','alignment','player','speed','hitDice','equipment','languages','features','traits','ideals','bonds','flaws','notes','spells'];
const numericFields = {level:[1,20,1],xp:[0,99999999,0],ac:[0,99,10],hpMax:[0,99999,0],hp:[0,99999,0],tempHp:[0,99999,0],inspiration:[0,1,0],successes:[0,3,0],failures:[0,3,0],cp:[0,999999,0],sp:[0,999999,0],ep:[0,999999,0],gp:[0,999999,0],pp:[0,999999,0]};
export const clamp=(x,min,max,fallback=min)=>{const n=typeof x==='number'?x:typeof x==='string'&&x.trim()!==''?Number(x):NaN;return Number.isFinite(n)?Math.max(min,Math.min(max,Math.trunc(n))):fallback};
const cleanText=x=>typeof x==='string'?x.slice(0,40000):'';
const uid=()=>globalThis.crypto?.randomUUID?.()??String(Date.now())+'-'+Math.random().toString(36).slice(2);
export function normalize(raw={}){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Неверный формат персонажа');
 const c={id:typeof raw.id==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(raw.id)?raw.id:uid()};
 for(const k of textFields)c[k]=cleanText(raw[k]);
 for(const [k,[min,max,def]] of Object.entries(numericFields))c[k]=clamp(raw[k],min,max,def);
 c.hp=Math.min(c.hp,c.hpMax);
 c.abilities=Object.fromEntries(abilities.map(([k])=>[k,clamp(raw.abilities?.[k],1,30,10)]));
 c.saves=Object.fromEntries(abilities.map(([k])=>[k,clamp(raw.saves?.[k],0,1,0)]));
 c.skills=Object.fromEntries(skills.map(([k])=>[k,clamp(raw.skills?.[k],0,2,0)]));
 c.attacks=Array.isArray(raw.attacks)?raw.attacks.slice(0,50).filter(x=>x&&typeof x==='object').map(x=>({name:cleanText(x.name).slice(0,200),bonus:cleanText(x.bonus).slice(0,100),damage:cleanText(x.damage).slice(0,200)})):[];
 return c;
}
export const createCharacter=()=>normalize({});
export const mod=score=>Math.floor((score-10)/2);
export const proficiency=level=>2+Math.floor((clamp(level,1,20,1)-1)/4);
export const signed=n=>n>=0?'+'+n:String(n);
export const saveBonus=(c,key)=>mod(c.abilities[key])+proficiency(c.level)*c.saves[key];
export const skillBonus=(c,key)=>{const s=skills.find(x=>x[0]===key);return mod(c.abilities[s[2]])+proficiency(c.level)*c.skills[key]};
export const passive=c=>10+skillBonus(c,'perception');
export function damage(c,n){n=clamp(n,0,99999,0);const absorbed=Math.min(c.tempHp,n);c.tempHp-=absorbed;c.hp=Math.max(0,c.hp-(n-absorbed));}
export function heal(c,n){c.hp=Math.min(c.hpMax,c.hp+clamp(n,0,99999,0))}
export function roll(sides,bonus=0,random=Math.random){return Math.floor(random()*sides)+1+bonus}
export function importCharacter(json){const obj=JSON.parse(json);const raw=obj?.character??obj;if(!raw||typeof raw!=='object'||Array.isArray(raw)||!('abilities' in raw))throw Error('Файл не похож на лист персонажа');return {...normalize(raw),id:uid()}}
export function normalizeStore(raw) {
 if(!raw||!Array.isArray(raw.characters)||raw.characters.length===0)throw Error('Неверное хранилище');
 const seen=new Set();const characters=raw.characters.slice(0,100).map(normalize).map(c=>{if(seen.has(c.id))c.id=uid();seen.add(c.id);return c});
 const active=characters.some(c=>c.id===raw.active)?raw.active:characters[0].id;return {version:1,active,characters};
}
