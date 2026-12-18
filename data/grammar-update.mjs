// Reviewed, targeted content import from Portugiesisch_Alltagsgrammatik_einfach.docx.
// This manifest is not runtime state. Never seed/reset user_flashcard_progress.
const source='Portugiesisch_Alltagsgrammatik_einfach.docx';
function variants(text){
 const initial=text.split(/\s*\/\s*/).flatMap(v=>[v.replace(/[()]/g,''),v.replace(/\(Eu\)\s*/g,'')]);
 const subjects=initial.flatMap(s=>[s,s.replace(/^Eu /i,''),/^(tô|vou|volto|passo|compro|faço) /i.test(s)?'Eu '+s.charAt(0).toLowerCase()+s.slice(1):s]);
 return [...new Set(subjects.flatMap(s=>[s,s.replace(/\btô(?=\s|[.!?]|$)/gi,'estou').replace(/\btá(?=\s|[.!?]|$)/gi,'está')]))];
}
function card(german,portuguese,rule,verbs=[],kind='application',extra={}){
 return {german,portuguese,category:kind==='normal'?'Alltagssätze':'Grammatik-Anwendung',example_de:german,example_pt:portuguese.replace(/\(Eu\)/g,'Eu'),note:'',source_note:'Quelle: '+source,verb_infinitives:verbs,conjugation:[],learning_content:{kind,rule,answers:variants(portuguese),...extra}};
}
export const normalCards=[
 ['Ich habe Hunger.','(Eu) tô com fome.','com + fome (Hunger)'],
 ['Ich habe Durst.','(Eu) tô com sede.','com + sede (Durst)'],
 ['Mir ist kalt.','(Eu) tô com frio.','com + frio (Kälte)'],
 ['Mir ist heiß.','(Eu) tô com calor.','com + calor (Hitze)'],
 ['Ich habe Angst.','(Eu) tô com medo.','com + medo (Angst)'],
 ['Ich habe Kopfschmerzen.','(Eu) tô com dor de cabeça.','com + dor de cabeça'],
 ['Ich habe es eilig.','(Eu) tô com pressa.','com + pressa (Eile)'],
 ['Ich habe Lust auf Kaffee.','(Eu) tô com vontade de tomar café.','com vontade de + Verb'],
 ['Ich habe Zweifel.','(Eu) tô com dúvida.','com + dúvida (Zweifel)'],
 ['Ich habe Glück.','(Eu) tô com sorte.','com + sorte (Glück)'],
 ['Ich bin müde.','Tô cansado.','cansado = Adjektiv → ohne com'],
 ['Ich bin glücklich.','Tô feliz.','feliz = Adjektiv → ohne com'],
 ['Ich bin krank.','Tô doente.','doente = Adjektiv → ohne com'],
 ['Ich bin zu Hause.','Tô em casa.','Ort → estar + Ortsangabe']
].map(([de,pt,rule])=>card(de,pt,rule,pt.includes('tomar')?['estar','tomar']:['estar'],'normal',{
 explanation:pt.includes('com')?'Tô ist die gesprochene Kurzform von estou. Eu (ich) kann im Gespräch wegfallen.':'Tô = estou. Bei diesen Adjektiven und Ortsangaben steht kein com.',
 ...(pt.includes('fome')?{explanation:'Tenho fome ist ebenfalls grammatisch korrekt. Hier übst du die lockere brasilianische Form tô com fome.'}:{}),
 ...(pt.includes('sede')?{explanation:'Tenho sede ist ebenfalls grammatisch korrekt. Hier übst du die lockere brasilianische Form tô com sede.'}:{})
}));
normalCards.push(card('Bis morgen!','Até amanhã!','até = bis (zeitliche Grenze)',[],'normal'));
export const applicationCards=[
 ['Ich gehe zum Supermarkt.','Vou ao mercado.','WOHIN → a + o = ao; gesprochen auch pro',['ir'],{answers:['Vou pro mercado.','Eu vou ao mercado.','Eu vou pro mercado.']}],
 ['Ich gehe zur Apotheke.','Vou à farmácia.','WOHIN → a + a = à; gesprochen auch pra',['ir'],{answers:['Vou pra farmácia.','Eu vou à farmácia.','Eu vou pra farmácia.']}],
 ['Ich bin im Supermarkt.','Tô no mercado.','WO → em + o = no',['estar']],
 ['Ich bin in der Apotheke.','Tô na farmácia.','WO → em + a = na',['estar']],
 ['Ich komme vom Supermarkt zurück.','Volto do mercado.','WOHER → de + o = do',['voltar']],
 ['Ich komme von der Apotheke zurück.','Volto da farmácia.','WOHER → de + a = da',['voltar']],
 ['Ich gehe am Supermarkt vorbei.','Passo pelo mercado.','WEG → por + o = pelo',['passar']],
 ['Ich gehe an der Apotheke vorbei.','Passo pela farmácia.','WEG → por + a = pela',['passar']],
 ['Ich kaufe die Flasche für dich.','Compro a garrafa pra você.','EMPFÄNGER → für wen? → pra',['comprar']],
 ['Ich mache das für dich (deinetwegen).','Faço isso por você.','GRUND / MOTIVATION → por',['fazer']],
 ['Ich gehe durch diese Straße.','Passo por essa rua.','WEG → wo entlang? → por',['passar']],
 ['Ich gehe über den Platz.','Passo pela praça.','WEG → por + a = pela',['passar']],
 ['Ich gehe zu einer Party.','Vou a uma festa.','a vor einem unbestimmten Artikel: uma festa',['ir']],
 ['Ich gehe bis zur Apotheke.','Vou até a farmácia.','até = bis (zu) → Grenze / Erreichen',['ir']],
 ['Ich komme zu dir hin.','Eu vou até você.','até você = bis zu dir / zu dir hin',['ir']],
 ['Ich komme zu dir nach Hause.','Eu vou pra sua casa.','pra sua casa → Ziel ist dein Zuhause',['ir']],
 ['Ich bleibe bis neun.','Eu fico até as nove.','até = bis → zeitliche Grenze',['ficar']],
 ['Ich brauche einen Schlüssel.','Eu preciso de uma chave.','precisar de + Sache',['precisar']],
 ['Ich mag Kaffee.','Eu gosto de café.','gostar de + Sache',['gostar']],
 ['Ich mag den Supermarkt.','Eu gosto do mercado.','gostar de + o = gostar do',['gostar']],
 ['Ich mag die Apotheke.','Eu gosto da farmácia.','gostar de + a = gostar da',['gostar']],
 ['Der Schlüssel ist im Schrank.','A chave tá no armário.','WO → em + o = no',['estar']],
 ['Der Schlüssel ist in der Tasche.','A chave tá na bolsa.','WO → em + a = na',['estar']],
 ['Ich gehe mit dir.','Eu vou com você.','com = mit',['ir']],
 ['Gehst du mit mir?','Você vai comigo?','comigo = mit mir',['ir']],
 ['dieser Supermarkt','esse mercado','Mit Nomen: mercado ist männlich → esse',[]],
 ['diese Apotheke','essa farmácia','Mit Nomen: farmácia ist weiblich → essa',[]],
 ['Das verstehe ich nicht.','Eu não entendo isso.','Ohne Nomen: isso bezeichnet eine Sache oder Aussage',['entender']],
 ['Das hier ist mein Ticket.','Isto é meu ingresso.','isto = dies hier; im brasilianischen Alltag häufig auch isso',['ser'],{answers:['Isso é meu ingresso.']}],
 ['jenes Ticket dort','aquele ingresso','Weiter weg, männliches Nomen → aquele',[]],
 ['jener Laden dort','aquela loja','Weiter weg, weibliches Nomen → aquela',[]],
 ['dieses Ticket hier bei mir','Este ingresso aqui.','Lehrbuchform: este = hier bei mir',[],{explanation:'In Brasilien wird im Gespräch häufig auch esse verwendet.',answers:['Esse ingresso aqui.']}],
 ['dieses Ticket da bei dir','Esse ingresso aí.','esse + aí → bei dir / bereits erwähnt',[]],
 ['Ich mag diesen Laden.','Eu gosto dessa loja.','de + essa = dessa',['gostar']],
 ['Ich wohne in diesem Viertel.','Eu moro nesse bairro.','em + esse = nesse',['morar']],
 ['Ich mag jenen Platz dort.','Eu gosto daquela praça.','de + aquela = daquela',['gostar']],
 ['Ich bin in jenem Laden dort.','Eu tô naquela loja.','em + aquela = naquela',['estar']],
 ['Der Supermarkt ist groß.','O mercado é grande.','ser → allgemeine Beschreibung',['ser']],
 ['Der Supermarkt ist gerade geschlossen.','O mercado tá fechado.','estar → aktueller Zustand',['estar']],
 ['Die Apotheke ist klein.','A farmácia é pequena.','ser → allgemeine Beschreibung',['ser']],
 ['Die Apotheke ist geöffnet.','A farmácia tá aberta.','estar → aktueller Zustand',['estar']],
 ['Der Kellner ist lustig.','O garçom é engraçado.','ser → allgemeine Beschreibung',['ser']],
 ['Der Kellner ist müde.','O garçom tá cansado.','estar → Zustand',['estar']],
 ['Sie ist hübsch.','Ela é bonita.','ser → allgemeine Beschreibung',['ser']],
 ['Sie sieht heute hübsch aus.','Ela tá bonita hoje.','estar → Eindruck / Zustand heute',['estar']],
 ['Dieser Supermarkt ist groß.','Esse mercado é grande.','esse + männliches Nomen; ser für die Beschreibung',['ser']]
].map(([de,pt,rule,verbs,extra={}])=>card(de,pt,rule,verbs,'application',{...extra,answers:[...variants(pt),...(extra.answers||[])]}));
// Aquele ingresso lá adds no distinct learning goal to aquele ingresso.
applicationCards.find(c=>c.portuguese==='aquele ingresso').learning_content.answers.push('Aquele ingresso lá.');
function overview(german,portuguese,headers,rows,explanation,example_de,example_pt,verbs,practice_answer){
 return {...card(german,portuguese,'',verbs,'overview'),category:'Grammatik-Übersicht',example_de,example_pt,learning_content:{kind:'overview',table:{headers,rows},explanation,practice_answer}};
}
export const overviewCards=[
 overview('Welche Formen benutze ich bei WOHIN, WO, WOHER und WEG?','ao / pro · à / pra · no / na · do / da · pelo / pela',
  ['Frage','männlich','weiblich'],[['WOHIN','ao / pro','à / pra'],['WO','no','na'],['WOHER','do','da'],['WEG','pelo','pela']],
  'pro/pra ist gesprochener, ao/à neutraler. à = a + a. Vergleiche o mercado und a farmácia.',
  'Ich gehe zur Apotheke. Ich bin in der Apotheke.','Vou à farmácia. Tô na farmácia.',['ir','estar'],'Vou à farmácia.'),
 overview('Wie verbinden sich de, em, a, para und por mit o / a?','do / da · no / na · ao / à · pro / pra · pelo / pela',
  ['Grundwort','+ o','+ a','Bedeutung'],[['de','do','da','von / aus'],['em','no','na','in / an / bei'],['a','ao','à','zu / nach'],['para / pra','pro','pra','zu / nach / für'],['por','pelo','pela','durch / entlang / wegen']],
  'Pra kann auch ohne Artikel stehen: pra você. Pro ist die gesprochene Form von para o.',
  'Ich komme vom Supermarkt zurück.','Volto do mercado.',['voltar'],'Volto do mercado.'),
 overview('Wann nehme ich para / pra und wann por?','para / pra: destino · por: motivo ou caminho',
  ['Form','Frage','Beispiel'],[['para / pra','Wohin? Für wen?','pra farmácia / pra você'],['por','Warum? Wo entlang?','por você / por essa rua']],
  'Para/pra: Ziel oder Empfänger. Por: Grund, Motivation oder Weg. Das sind Orientierungshilfen, keine Regeln für jeden Satz.',
  'Ich kaufe die Flasche für dich. Ich mache das deinetwegen.','Compro a garrafa pra você. Faço isso por você.',['comprar','fazer'],'Faço isso por você.'),
 overview('Was unterscheidet a, ao, à, pra und até?','a · ao · à · pra / pro · até',
  ['Form','Einsatz'],[['a','zu / nach: a uma festa'],['ao = a + o','zum: ao mercado'],['à = a + a','zur: à farmácia'],['pra / pro','gesprochen: pra farmácia / pro mercado'],['até','bis zu: até a farmácia'],['até você','zu dir hin'],['pra sua casa','zu dir nach Hause']],
  'Für „Ich komme zu dir“ übe Eu vou até você oder Eu vou pra sua casa, nicht Eu vou pra você. Até gilt auch zeitlich: Até amanhã!',
  'Ich komme zu dir nach Hause.','Eu vou pra sua casa.',['ir'],'Eu vou até você.'),
 overview('Wie verwende ich de, em und com?','precisar de · gostar de · em · com · comigo',
  ['Baustein','Beispiel'],[['precisar de','preciso de uma chave'],['gostar de','gosto de café'],['de + o / a','gosto do mercado / da farmácia'],['em + o / a','no armário / na bolsa'],['com','com você'],['comigo','mit mir']],
  'De gehört zu precisar de und gostar de. Em bezeichnet hier den Ort. Com heißt mit; comigo heißt mit mir.',
  'Der Schlüssel ist in der Tasche.','A chave tá na bolsa.',['precisar','gostar','estar'],'A chave tá na bolsa.'),
 overview('Esse, essa oder isso: Steht ein Nomen dahinter?','esse mercado · essa farmácia · isso',
  ['Verwendung','Formen'],[['mit männlichem Nomen','esse / este / aquele'],['mit weiblichem Nomen','essa / esta / aquela'],['neutral, ohne Nomen','isso / isto / aquilo']],
  'Mit Nomen passt die Form zum Geschlecht. Für eine ganze Sache oder Aussage ohne Nomen benutzt du meist isso, isto oder aquilo.',
  'Das verstehe ich nicht.','Eu não entendo isso.',['entender'],'Eu não entendo isso.'),
 overview('Wie zeige ich auf etwas hier, bei dir oder weiter weg?','este / esta / isto · esse / essa / isso · aquele / aquela / aquilo',
  ['Entfernung','Formen'],[['hier bei mir','este / esta / isto'],['bei dir / erwähnt','esse / essa / isso'],['weiter weg','aquele / aquela / aquilo']],
  'In Brasilien werden esse/essa/isso oft auch direkt beim Sprecher verwendet. Este/esta/isto sind korrekt, im Gespräch aber weniger häufig.',
  'Dieses Ticket hier. Dieses Ticket da. Jenes Ticket dort.','Este ingresso aqui. Esse ingresso aí. Aquele ingresso lá.',[],'Esse ingresso aí.'),
 overview('Wie entstehen desse, nesse, daquele und naquele?','desse / dessa · nesse / nessa · daquele / daquela · naquele / naquela',
  ['Verbindung','männlich','weiblich'],[['de + esse / essa','desse','dessa'],['em + esse / essa','nesse','nessa'],['de + aquele / aquela','daquele','daquela'],['em + aquele / aquela','naquele','naquela']],
  'Die Präposition verschmilzt mit dem Hinweiswort. Das Nomen bestimmt weiterhin männlich oder weiblich.',
  'Ich mag diesen Laden. Ich wohne in diesem Viertel.','Eu gosto dessa loja. Eu moro nesse bairro.',['gostar','morar'],'Eu moro nesse bairro.'),
 overview('É oder tá: Was ist es – oder wie / wo ist es?','é = ser · tá = estar',
  ['Verb','Bedeutung','Formen'],[['ser','Identität / allgemeine Beschreibung','eu sou · você é'],['estar','Zustand / Ort','eu tô / estou · você tá / está']],
  'Tá ist gesprochenes está. Nicht nur „dauerhaft oder vorübergehend“: Orte stehen normalerweise mit estar, selbst wenn etwas dauerhaft dort liegt.',
  'Der Supermarkt ist groß. Er ist gerade geschlossen.','O mercado é grande. O mercado tá fechado.',['ser','estar'],'O mercado tá fechado.')
];
export const candidates=[...normalCards,...applicationCards,...overviewCards];
// Explicitly resolve existing IDs from reviewed database evidence, never by fuzzy match.
export const targetedUpdates=[
 {id:47,expected_portuguese:'fome',patch:{example_pt:'(Eu) tô com fome.',example_de:'Ich habe Hunger.',verb_infinitives:['estar'],note:'Tenho fome ist grammatisch korrekt. Für den lockeren brasilianischen Alltag üben wir hier tô com fome.'}},
 {id:48,expected_portuguese:'sede',patch:{example_pt:'Você tá com sede.',verb_infinitives:['estar'],note:'Ter sede ist grammatisch korrekt. Im lockeren brasilianischen Alltag hört man oft estar com sede.'}},
 {id:121,expected_portuguese:'até você',patch:{example_pt:'Eu vou até você.',verb_infinitives:['ir'],note:'Zu dir hin: Eu vou até você. Zu dir nach Hause: Eu vou pra sua casa.'}}
];
export const sourceDuplicates=['Vou pra farmácia / Eu vou à farmácia → Alternative derselben Anwendungskarte','Vou pro mercado → Alternative derselben Anwendungskarte','Aquele ingresso lá → Alternative von aquele ingresso','Wiederholte Sätze der Mini-Übung → bereits passende Alltags-/Anwendungskarten'];
// Existing examples individually checked; metadata only, no rewriting of sentences.
export const existingExampleVerbs={
 1:['ir'],2:['vir'],3:['ver'],4:['ser'],5:['estar'],6:['ter'],7:['fazer'],8:['querer','comer'],9:['poder','ficar'],10:['saber','querer'],11:['dar'],12:['dormir'],13:['falar'],14:['gostar'],15:['comer'],16:['beber'],17:['ficar'],18:['poder','pegar'],19:['achar','vir'],20:['precisar'],21:['deixar','dormir'],22:['trabalhar'],23:['saber','morar'],24:['nadar'],25:['ter','comprar'],26:['poder','ligar'],27:['voltar'],28:['esperar'],29:['mandar'],30:['terminar'],31:['querer','sair'],32:['acordar'],33:['tentar','ir','dormir'],34:['encontrar'],35:['assistir'],36:['querer','escutar'],37:['ficar'],38:['ir'],39:['estar'],40:['beber'],41:['beber'],42:['beber'],43:['fazer'],44:['comer'],45:['beber'],46:['precisar'],47:['estar'],48:['estar'],49:['ter'],50:['ficar'],51:['estar'],52:['fazer'],53:['trabalhar'],54:['dormir'],55:['mandar'],56:['encontrar'],57:['assistir'],58:['beber'],59:['ir'],60:['falar'],61:['falar'],62:['precisar'],63:['ir'],64:['estar'],65:['estar'],66:['trabalhar'],67:['estar'],68:['estar'],69:['comer'],70:['escutar'],71:['ter'],72:['estar'],73:['querer','comer'],74:['ter'],75:['trabalhar'],76:['vir'],77:['querer','vir'],78:['ir'],79:['acordar'],80:['sair'],81:['beber'],82:['trabalhar'],83:['estar'],84:['ter'],85:['comer'],86:['ligar'],87:['beber'],88:['estar'],89:['estar'],90:['saber'],91:['beber'],92:['ir'],93:['estar'],94:['ficar'],95:['beber'],96:['ir'],97:['ficar'],98:['trabalhar'],99:['trabalhar'],100:['dormir'],101:['ir','estar'],102:['ir'],103:['estar','ir'],104:['estar','ficar'],105:['ter','vir'],106:['acordar','beber'],107:['trabalhar','esperar'],108:['ir','beber'],109:['comer','ir'],110:['ir','comer'],111:['saber','querer'],112:['saber','vir'],113:['saber','vir'],114:['saber','morar'],115:['querer','assistir'],116:['ficar'],117:['estar','ficar'],118:['ir'],119:['falar'],120:['vir'],121:['ir'],122:['ligar'],123:['ver'],124:['precisar'],125:['ter','beber'],126:['querer','ligar'],127:['querer'],128:['dormir'],129:['beber'],130:['falar'],131:['beber'],132:['estar'],133:['ser'],134:['achar'],135:['ser'],136:['ser'],137:['parecer'],138:['querer','fazer'],139:['beber'],140:['estar'],141:['estar'],142:['ir'],143:['estar'],144:['ir'],145:['estar'],146:['voltar'],147:['ir'],148:['estar'],149:['ficar'],150:['estar'],151:['estar'],152:['estar']
};
