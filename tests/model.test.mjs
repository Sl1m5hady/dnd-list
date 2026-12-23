import test from 'node:test';
import assert from 'node:assert/strict';
import {createCharacter, mod, proficiency, skillBonus, passive, damage, heal, importCharacter, normalize} from '../frontend/model.mjs';
test('ability and proficiency calculations',()=>{const c=createCharacter();c.level=5;c.abilities.wis=17;c.skills.perception=2;assert.equal(mod(9),-1);assert.equal(proficiency(20),6);assert.equal(skillBonus(c,'perception'),9);assert.equal(passive(c),19)});
test('damage consumes temporary HP first; healing capped',()=>{const c=createCharacter();c.hpMax=20;c.hp=20;c.tempHp=5;damage(c,8);assert.equal(c.tempHp,0);assert.equal(c.hp,17);heal(c,100);assert.equal(c.hp,20);damage(c,50);assert.equal(c.hp,0)});
test('import is a copy, invalid input fails, normalization clamps',()=>{const c=createCharacter();c.name='<script>';const n=importCharacter(JSON.stringify({version:1,character:c}));assert.notEqual(n.id,c.id);assert.equal(n.name,c.name);assert.throws(()=>importCharacter('{}'));assert.equal(normalize({level:99,hp:100,hpMax:15}).hp,15);assert.equal(normalize({level:99}).level,20)});
