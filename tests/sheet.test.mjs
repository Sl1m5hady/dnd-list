import test from 'node:test';
import assert from 'node:assert/strict';
import {createCharacter, abilities, skills} from '../frontend/model.mjs';

test('paper sheet renders every character field; no dice controls; derived values work', async()=>{
 const c=createCharacter(); c.name='<script>alert(1)</script>'; c.hpMax=15; c.hp=12;
 c.attacks=[{name:'Sword',bonus:'+3',damage:'1d8'}];
 const nodes=new Map();
 const element=id=>{
  if(!nodes.has(id))nodes.set(id,{id,textContent:'',innerHTML:'',listeners:{},classList:{toggle(){}},
   addEventListener(type,fn){this.listeners[type]=fn},replaceChildren(){},value:''});
  return nodes.get(id);
 };
 globalThis.document={getElementById:element,createElement:tag=>({tag}),querySelector:()=>({value:''})};
 globalThis.window={addEventListener(){}};
 globalThis.fetch=async()=>({ok:true,json:async()=>[{character:c,revision:1}]});
 await import('../frontend/app.mjs');
 await new Promise(resolve=>setImmediate(resolve));
 const html=element('sheet').innerHTML;
 assert.ok(html.includes('paper-grid'));
 assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
 for(const key of ['name','className','level','background','player','race','alignment','xp','ac','speed','hp','hpMax','tempHp','hitDice','equipment','languages','spells','features','traits','ideals','bonds','flaws','notes','cp','sp','ep','gp','pp','inspiration'])
  assert.ok(html.includes('data-field="'+key+'"'),key);
 for(const [k] of abilities){assert.ok(html.includes('data-ability="'+k+'"'));assert.ok(html.includes('id="mod-'+k+'"'));assert.ok(html.includes('data-proficiency="saves:'+k+'"'))}
 for(const [k] of skills)assert.ok(html.includes('data-proficiency="skills:'+k+'"'));
 for(const key of ['successes','failures'])assert.ok(html.includes('data-choice="'+key+'"'));
 assert.ok(html.includes('data-attack="0:name"'));
 assert.ok(!/data-roll|roll-result|Кубики/.test(html));
 const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(ids.length,new Set(ids).size,'duplicate IDs');
 const onInput=element('sheet').listeners.input;
 onInput({target:{dataset:{ability:'wis'},value:'16',type:'number'}});
 assert.equal(element('mod-wis').textContent,'+3');
 assert.equal(element('passive').textContent,13);
 // Do not leave a simulated autosave running beyond the test.
 const save=element('save').listeners.click;
 globalThis.fetch=async()=>({ok:true,json:async()=>({revision:2})});
 await save();
});
