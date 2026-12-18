import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validCards} from '../web/core.js';
const rule={id:378,german:'Regelmäßige Verben',portuguese:'-AR · -ER · -IR',category:'Grammatik-Übersicht',example_de:'',example_pt:'',learning_content:{kind:'overview'}};
test('overview without optional example does not reject the entire download',()=>{
 assert(validCards([rule,{...rule,id:388,german:'machen',learning_content:{kind:'past-verb'}}]));
});
test('invalid learning content still rejects safely',()=>{
 for(const c of [{...rule,id:null},{...rule,german:''},{...rule,example_de:{}},{...rule,portuguese:null}])assert(!validCards([c]));
 assert(!validCards([rule,rule]));assert(!validCards([]));
});
