import test from 'node:test';
import assert from 'node:assert/strict';
import {createCharacter, mod, proficiency, skillBonus, passive, damage, heal, importCharacter, normalize} from '../frontend/model.mjs';
test('ability and proficiency calculations',()=>{const c=createCharacter();c.level=5;c.abilities.wis=17;c.skills.perception=2;assert.equal(mod(9),-1);assert.equal(proficiency(20),6);assert.equal(skillBonus(c,'perception'),9);assert.equal(passive(c),19)});
test('damage consumes temporary HP first; healing capped',()=>{const c=createCharacter();c.hpMax=20;c.hp=20;c.tempHp=5;damage(c,8);assert.equal(c.tempHp,0);assert.equal(c.hp,17);heal(c,100);assert.equal(c.hp,20);damage(c,50);assert.equal(c.hp,0)});
test('import is a copy, invalid input fails, normalization clamps',()=>{const c=createCharacter();c.name='<script>';const n=importCharacter(JSON.stringify({version:1,character:c}));assert.notEqual(n.id,c.id);assert.equal(n.name,c.name);assert.throws(()=>importCharacter('{}'));assert.equal(normalize({level:99,hp:100,hpMax:15}).hp,15);assert.equal(normalize({level:99}).level,20)});

test('proficiency increases at levels 5, 9, 13 and 17',()=>{
 for(const [level, expected] of [[1,2],[4,2],[5,3],[8,3],[9,4],[12,4],[13,5],[16,5],[17,6],[20,6]])assert.equal(proficiency(level),expected)
});
test('proficiency and expertise apply only to the selected skill',()=>{
 const c=createCharacter();c.level=9;c.abilities.dex=14;c.skills.stealth=2;
 assert.equal(skillBonus(c,'stealth'),10);assert.equal(skillBonus(c,'acrobatics'),2)
});
test('death saves, money and invalid numeric values are clamped',()=>{
 const c=normalize({successes:9,failures:-1,gp:2000000,inspiration:77,level:'NaN',abilities:{str:-3,dex:99}});
 assert.equal(c.successes,3);assert.equal(c.failures,0);assert.equal(c.gp,999999);assert.equal(c.inspiration,1);assert.equal(c.level,1);assert.equal(c.abilities.str,1);assert.equal(c.abilities.dex,30)
});
test('temporary HP can absorb all damage; negative heal/damage ignored',()=>{
 const c=createCharacter();c.hpMax=10;c.hp=8;c.tempHp=5;damage(c,3);assert.equal(c.tempHp,2);assert.equal(c.hp,8);
 damage(c,-5);heal(c,-3);assert.equal(c.hp,8);assert.equal(c.tempHp,2);
});
test('invalid imports rejected and attacks truncated',()=>{
 for(const bad of ['null','[]','{"character":null}','{"foo":1}','not json'])assert.throws(()=>importCharacter(bad));
 assert.equal(normalize({attacks:Array(55).fill({name:'a',bonus:'+1',damage:'x'})}).attacks.length,50)
});
