// The reader and the Edge function use this exact same vocabulary projection.
export const clean=s=>String(s??'').normalize('NFC').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ').trim();
export const lemmaKey=s=>clean(s).replace(/^(?:o|a|os|as|um|uma|uns|umas) /,'').replace(/[.!?,;:…]+$/,'').trim();
export const tokens=s=>[...String(s).matchAll(/[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*|\d+(?:[.,]\d+)*/gu)];
const basics={
 eu:'ich',você:'du',vocês:'ihr',tu:'du',ele:'er',ela:'sie',nós:'wir',eles:'sie',elas:'sie',lhe:'ihm / ihr',lhes:'ihnen',mim:'mir / mich',me:'mir / mich',te:'dir / dich',se:'sich / wenn',nos:'uns / in den',gente:'Leute (a gente = wir)',meu:'mein',meus:'meine',minha:'meine',minhas:'meine',seu:'dein / sein',sua:'deine / ihre',seus:'deine / seine',suas:'deine / ihre',nosso:'unser',nossa:'unsere',nossos:'unsere',nossas:'unsere',
 o:'der / das',a:'die / zu',os:'die',as:'die',um:'ein',uma:'eine',uns:'einige',umas:'einige',e:'und',ou:'oder',nem:'auch nicht',mas:'aber',não:'nicht / nein',sim:'ja',com:'mit',de:'von / aus',em:'in / an',por:'durch / für',para:'für / nach',pra:'für / nach',pro:'zum / für den',pras:'für die',pros:'für die',da:'von der',do:'vom',das:'von den',dos:'von den',na:'in der (em + a)',no:'im (em + o)',nas:'in den (em + as)',ao:'zum',aos:'zu den',à:'zur',às:'zu den / um',pelo:'durch den',pela:'durch die',pelos:'durch die',pelas:'durch die',num:'in einem',numa:'in einer',nuns:'in einigen',numas:'in einigen',até:'bis',sem:'ohne',que:'dass / was',quem:'wer',quando:'wann / als',como:'wie / als',porque:'weil',onde:'wo',então:'dann / also',enquanto:'während',aqui:'hier',ali:'da / dort',lá:'dort',já:'schon',também:'auch',mais:'mehr',menos:'weniger',só:'nur',bem:'gut / sehr',muito:'sehr / viel',muita:'viel',muitos:'viele',muitas:'viele',tão:'so',tudo:'alles',todos:'alle',toda:'die ganze',todas:'alle',todo:'jeder',essa:'diese',esse:'dieser',isso:'das',este:'dieser',esta:'diese',isto:'dies hier',aquele:'jener',aquela:'jene',aquilo:'das dort',nessa:'in dieser',nesse:'in diesem',desse:'von diesem',dessa:'von dieser',dele:'von ihm',dela:'von ihr',deles:'von ihnen',delas:'von ihnen',naquele:'in jenem',naquela:'in jener',algo:'etwas',alguma:'eine / irgendeine',algum:'ein / irgendein',ainda:'noch',cada:'jeder',tambem:'auch',mesmo:'selbst / wirklich',pois:'denn',tanto:'so viel',qual:'welche / welcher',quais:'welche',sobre:'über',entre:'zwischen',atrás:'hinter',obrigado:'danke',obrigada:'danke',oi:'hallo',aqueles:'jene',aquelas:'jene',essas:'diese',esses:'diese',estas:'diese',estes:'diese',alguns:'einige',algumas:'einige',ninguém:'niemand',alguém:'jemand',comigo:'mit mir',contigo:'mit dir',conosco:'mit uns',neste:'in diesem',nesta:'in dieser',destes:'von diesen',deste:'von diesem',desta:'von dieser',daquele:'von jenem',daquela:'von jener',disso:'davon',disto:'hiervon',nisso:'darin',naquilo:'in jenem',daquilo:'davon',aonde:'wohin',porém:'aber',apesar:'trotz',embora:'obwohl',desde:'seit',durante:'während',após:'nach',assim:'so',aí:'da / dann'
};
const irregular={
 pôr:'ponho põe pomos põem pus pôs pusemos puseram punha púnhamos punham pondo posto',
 rir:'rio ri rimos riem riu riram ria ríamos riam rindo',
 ir:'vou vai vamos vão ia íamos iam fui foi fomos foram indo',vir:'venho vem vimos vêm vinha vínhamos vinham vim veio viemos vieram vindo',
 ver:'vejo vê vemos veem via víamos viam vi viu vimos viram vendo',ser:'sou é somos são era éramos eram fui foi fomos foram sendo',
 estar:'estou está estamos estão tô tá tava tavam távamos tava estava estávamos estavam estive esteve estivemos estiveram estando',
 ter:'tenho tem temos têm tinha tínhamos tinham tive teve tivemos tiveram tendo',fazer:'faço faz fazemos fazem fiz fez fizemos fizeram fazia fazíamos faziam fazendo',
 querer:'quero quer queremos querem quis quisemos quiseram queria queríamos queriam',poder:'posso pode podemos podem pude pôde pudemos puderam podia podíamos podiam',
 saber:'sei sabe sabemos sabem soube soube soubemos souberam sabia sabíamos sabiam',dar:'dou dá damos dão dei deu demos deram dava dávamos davam',
 dizer:'digo diz dizemos dizem disse dissemos disseram dizia dizíamos diziam dizendo',trazer:'trago traz trazemos trazem trouxe trouxemos trouxeram trazia trazíamos traziam trazendo trazido',
 haver:'há havia houve haviam houveram havendo',dormir:'durmo dorme dormimos dormem',sair:'saio sai saímos saem saí saiu saíram saía saíamos saíam',
 conseguir:'consigo consegue conseguimos conseguem',pedir:'peço pede pedimos pedem',sentir:'sinto sente sentimos sentem',perder:'perco perde perdemos perdem',cair:'caio cai caímos caem caí caiu caíram caía caíam caíamos',ler:'leio lê lemos leem li leu lemos leram lia líamos liam',ouvir:'ouço ouve ouvimos ouvem',escolher:'escolho escolhe escolhemos escolhem',parecer:'pareço parece parecemos parecem'
};
const forms=s=>typeof s==='string'?s.split(' '):[];
export function verbForms(inf){
 const stem=inf.slice(0,-2),suffix=inf.slice(-2);
 const endings={ar:'o a as am ando ava avas avam ávamos ei aste ou amos aram',er:'o e es emos em endo ia ias íamos iam i este eu eram',ir:'o e es imos em indo ia ias íamos iam i iste iu iram'};
 const all=new Set([inf,...forms(irregular[inf])]);
 if(inf==='haver'||inf==='rir')return all;
 if(/^(fazer|dizer|saber|poder|querer|trazer)$/.test(inf)){
  all.add(stem+'endo');return all;
 }
 if(inf==='cair'||inf==='sair')all.add(stem+'indo');
 if(endings[suffix]&&!['ir','ser','ter','vir','ver','estar','dar','sair','cair','ler'].includes(inf)){
  for(const e of forms(endings[suffix])) {
   let a=stem;
   if(e==='ei')a=a.replace(/c$/,'qu').replace(/g$/,'gu').replace(/ç$/,'c');
   if(e==='o'&&suffix==='er')a=a.replace(/c$/,'ç').replace(/g$/,'j');
   if(e==='o'&&suffix==='ir'&&irregular[inf])continue;
   all.add(a+e);
  }
 }
 return all;
}
const specialPlural={bom:'bons','pãozinho':'pãezinhos','cartão':'cartões','irmã':'irmãs','fácil':'fáceis','difícil':'difíceis','mal':'males','português':'portugueses','inglês':'ingleses','país':'países','garçom':'garçons','café':'cafés','mão':'mãos','irmão':'irmãos','pão':'pães','alemão':'alemães','chão':'chãos','pé':'pés','cão':'cães','mês':'meses','ônibus':'ônibus','lápis':'lápis'};
function plural(v){return specialPlural[v]||(v.endsWith('ão')?v.slice(0,-2)+'ões':v.endsWith('m')?v.slice(0,-1)+'ns':/[aoue]l$/.test(v)?v.slice(0,-1)+'is':v.endsWith('il')?v.slice(0,-1)+'s':/[rz]$/.test(v)?v+'es':v+'s');}
const validSingle=s=>/^[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)*$/u.test(s);
function heads(card){
 const c=card.learning_content||{};
 if(c.kind==='past-verb')return [clean(c.infinitive)];
 if(c.kind==='overview'||card.category==='Grammatik-Übersicht')return [];
 return card.portuguese.split(/\s*\/\s*/).map(s=>lemmaKey(s.replace(/\s*\(de\)$/,'')).replace(/ de$/,'')).filter(Boolean);
}
export function makeIndex(cards){
 const map=new Map(),phrases=new Map(),lexemes=new Map(),verbCards=new Map();
 const add=(v,card,lemma,rank)=>{
  v=clean(v);if(!validSingle(v))return;
  const entries=map.get(v)||[];
  if(!entries.some(e=>e.card.id===card.id&&e.lemma===lemma&&e.rank>=rank))entries.push({card,lemma,rank});
  map.set(v,entries.sort((a,b)=>b.rank-a.rank));
 };
 for(const c of cards){
  if(c.learning_content?.kind==='past-verb')continue;
  for(const head of heads(c)){
   const isVerb=/Verben$/.test(c.category)||head==='parecer';
   if(!validSingle(head)){
    const parts=head.split(' ');if(parts.length>1&&parts.length<=5&&parts.every(validSingle)&&!['Grammatik-Anwendung','Alltagssätze'].includes(c.category))phrases.set(head,c);
    continue;
   }
   add(head,c,head,6);if(!lexemes.has(c.id))lexemes.set(c.id,head);
   if(isVerb){verbCards.set(head,c);for(const f of verbForms(head))add(f,c,head,3);for(const row of c.conjugation||[])add(row.form,c,head,5);}
   if(/Nomen|Adjektive/.test(c.category)){
    add(plural(head),c,head,4);
    if(['cabelos','juntos','juntas'].includes(head))add(head.slice(0,-1),c,head.slice(0,-1),2);
    if(/Adjetivos|Adjektive/.test(c.category)&&head.endsWith('o')&&!head.includes(' ')&&!c.portuguese.includes('/')){
     const f=head.slice(0,-1)+'a';add(f,c,head,3);add(plural(f),c,head,3);
    }
    if(['amigo','irmão','professor','menino','filho'].includes(head)){
     const feminine=head==='irmão'?'irmã':head==='professor'?'professora':head.slice(0,-1)+'a';
     add(feminine,c,head,3);add(plural(feminine),c,head,3);
    }
   }
  }
 }
 for(const c of cards){
  const l=c.learning_content;if(l?.kind!=='past-verb')continue;
  const head=clean(l.infinitive).replace(/ de$/,''),card=verbCards.get(head)||c;
  if(!lexemes.has(card.id))lexemes.set(card.id,head);
  add(head,card,head,4);
  for(const f of verbForms(head))add(f,card,head,2);
  for(const [,f] of [...(l.past||[]),...(l.present||[])])add(f,card,head,5);
 }
 return {map,phrases,lexemes,verbs:new Set(verbCards.keys())};
}
export const bucket=p=>p?.mastered_at?'mastered':p?.phase>=4?'high':'early';
export function resolveWord(surface,hint,index,rows){
 const s=clean(surface),h=lemmaKey(hint?.lemma);
 // Only split genuine enclitic verb forms (e.g. chamou-me). Hyphenated nouns stay intact.
 const bare=s.replace(/-(?:me|te|se|nos|lhe|lhes|o|a|os|as)$/u,'');
 const options=index.map.get(s)||(bare!==s?index.map.get(bare)?.filter(x=>index.verbs.has(x.lemma)):null)||[];
 let functional=Object.hasOwn(basics,s)||/^\d/.test(s);
 // A model hint can disambiguate "fui" (ir/ser) but cannot assign a phase or invent a known match.
 const hinted=options.find(x=>x.lemma===h);
 let selected=hinted||options[0];
 if(hinted&&h!==s)functional=false;
 // A shared form without a disambiguating lemma has no trustworthy single phase.
 if(!functional&&!hinted&&selected?.lemma!==s&&new Set(options.map(x=>x.lemma)).size>1){
  const choices=[...new Map(options.map(x=>[x.lemma,x.card.german])).entries()];
  return {form:surface,lemma:s,german:choices.map(([l,d])=>l+' · '+d).join(' / '),kind:'grammar',functional:false,ambiguous:true};
 }
 if(functional&&selected&&selected.lemma!==s&&h!==selected.lemma)selected=null;
 if(selected){
  const p=rows.get(selected.card.id);
  return {form:surface,lemma:selected.lemma,german:selected.card.german,id:selected.card.id,phase:p?.phase||1,mastered:!!p?.mastered_at,kind:bucket(p),functional,example:selected.card.example_pt||''};
 }
 if(functional)return {form:surface,lemma:s,german:basics[s]||s,kind:'grammar',functional:true};
 const plausible=h&&(h===s||plural(h)===s||verbForms(h).has(s)||(h.endsWith('o')&&[h.slice(0,-1)+'a',h.slice(0,-1)+'as'].includes(s)));
 return {form:surface,lemma:plausible?h:s,german:hint?.german||'',kind:'new',functional:false};
}
export function inspectText(text,words,index,rows,expressions=[]){
 const hints=new Map(),parts=tokens(text);
 for(const w of words||[]){
  const key=clean(w?.form).replace(/^[“‘«(]+|[.!?,;:…»”’)]+$/gu,'');
  if(key&&(!hints.has(key)||w.german&&!hints.get(key).german))hints.set(key,w);
 }
 const result=parts.map(m=>({...resolveWord(m[0],hints.get(clean(m[0])),index,rows),at:m.index}));
 for(let i=0;i<parts.length;i++){
  for(let j=Math.min(parts.length,i+5);j>i+1;j--){
   const key=clean(text.slice(parts[i].index,parts[j-1].index+parts[j-1][0].length));
   const phrase=expressions.find(e=>clean(e.form)===key);
   if(phrase&&!wordExists(phrase.lemma,index)&&!wordExists(key,index)){
    for(let k=i;k<j;k++)result[k].phrase??=phrase;
   }
   const card=index.phrases.get(key);
   if(!card)continue;
   const p=rows.get(card.id);
   for(let k=i;k<j;k++){
    const w=result[k];if(w.functional||w.id)continue;
    Object.assign(w,{id:card.id,lemma:key,german:card.german,phase:p?.phase||1,mastered:!!p?.mastered_at,kind:bucket(p),example:card.example_pt||''});
   }
   break;
  }
 }
 return result;
}
export function distribution(tagged){
 const n={mastered:0,high:0,early:0,new:0};let total=0;
 for(const w of tagged){if(!w.functional&&!w.ambiguous){n[w.kind]++;total++;}}
 return {counts:n,total,percent:Object.fromEntries(Object.entries(n).map(([k,v])=>[k,Math.round(100*v/(total||1))]))};
}
export const LEVELS=Object.freeze({
 easy:{label:'Leicht',fresh:10},medium:{label:'Mittel',fresh:20},hard:{label:'Schwierig',fresh:30}
});

// The pools always remain disjoint. Only the writing prompt combines mastered and high at stage 1.
export function storyPlan(pools,difficulty='easy',length=100){
 const fresh=LEVELS[difficulty]?.fresh??10;
 const stage=pools.mastered.length>=150?3:pools.mastered.length>=50?2:1;
 const vocabulary=stage===1?{mastered:[],high:[...pools.mastered,...pools.high],early:pools.early}:pools;
 const m=stage===3?45:stage===2?30:0;
 const targets={mastered:m,high:85-fresh-m,early:15,new:fresh};
 const upper=pools.mastered.length+pools.high.length;
 // A tiny advanced vocabulary should not be responsible for most of a long story.
 // Below 100 advanced words shift a proportional share to early, not to new words.
 if(upper<100&&pools.early.length){
  for(const k of ['mastered','high']){
   const moved=Math.round(targets[k]*(100-upper)/100);
   targets[k]-=moved;targets.early+=moved;
  }
 }
 // Estimate about half the text as content words. Prefer well-supplied buckets;
 // no widening the unknown-word budget merely because one pool is missing.
 const keys=['high','mastered','early'];
 const capacity=k=>Math.min(100,Math.floor(400*vocabulary[k].length/length));
 let deficit=0;
 for(const k of keys){
  const extra=Math.max(0,targets[k]-capacity(k));targets[k]-=extra;deficit+=extra;
 }
 for(const k of keys){
  const amount=Math.min(deficit,capacity(k)-targets[k]);targets[k]+=amount;deficit-=amount;
 }
 // Only an extremely small total inventory can exhaust every known group.
 // Avoid forcing artificial repetition when fewer than ~length/5 words exist.
 targets.new+=deficit;
 return {stage,targets,vocabulary};
}
export function storyVocabulary(cards,rows,index=makeIndex(cards)){
 const pools={mastered:[],high:[],early:[]},unique=new Map();
 // Count each usable headword once, not every spelling, past tense or example.
 for(const [id,s] of index.lexemes){
  if(!s||Object.hasOwn(basics,s)||!validSingle(s))continue;
  const prev=unique.get(s),p=rows.get(id);
  if(!prev||(!prev.mastered_at&&(p?.mastered_at||(p?.phase||1)>prev.phase)))unique.set(s,p||{phase:1});
 }
 for(const [s,p] of unique)pools[bucket(p)].push(s);
 const {stage,targets}=storyPlan(pools);
 return {pools,stage,targets};
}
export function wordExists(lemma,index){const key=lemmaKey(lemma);return index.map.has(key)||index.phrases.has(key);}
