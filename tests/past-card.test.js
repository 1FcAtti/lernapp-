import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchesAnswer} from '../web/practice.js';
import {pastCardHtml} from '../web/past-card.js';
import {mergeSnapshot,emptyState} from '../web/offline-state.js';
const card={id:388,german:'machen',example_pt:'Eu fiz comida ontem.',example_de:'Ich habe gestern Essen gemacht.',learning_content:{kind:'past-verb',infinitive:'fazer',past:[['eu','fiz'],['você','fez'],['nós','fizemos']],present:[['eu','faço'],['você','faz'],['nós','fazemos']],a_gente:'a gente fez',practice_answer:'eu fiz · você fez · nós fizemos'}};
test('past input requires all three eu voce nos forms',()=>{
 assert(matchesAnswer('EU fiz, voce fez, nos fizemos',card));
 for(const s of ['eu fiz você fez a gente fez','eu fiz você fez','eu fez você fez nós fizemos','eu fiz você fiz nós fizemos','eu fiz você fez nós fez'])assert(!matchesAnswer(s,card));
});
test('compact front and secondary present',()=>{
 const front=pastCardHtml(card,false),back=pastCardHtml(card,true);
 assert(front.includes('ich machte · du machtest · wir machten'));assert(!front.includes('Übersetze'));
 assert(back.includes('<table'));assert(back.includes('past-extra'));assert(back.includes('fizeram'));assert(back.includes('eu fiz · você fez · nós fizemos'));assert(back.includes('<details'));assert(back.includes(card.example_pt));
});
test('sync replaces cached card texts and removes retired cards without changing progress',()=>{
 const state=emptyState();state.snapshot={cards:[{id:379}],progress:[],events:[]};
 const progress=[{flashcard_id:388,phase:4,next_review_at:'2026-11-01'}];
 mergeSnapshot(state,{cards:[card],progress,events:[]});
 assert.deepEqual(state.snapshot.cards,[card]);assert.deepEqual(state.snapshot.progress,progress);
});
