import json, collections, pathlib
import pdfplumber

ROOT = pathlib.Path(__file__).parent
pdf = pdfplumber.open('vokabeln.pdf')
categories = ['Verben','Verben','Nomen','Nomen','Zeit & Häufigkeit','Satzbausteine','Pronomen & kleine Wörter','Adjektive & Beschreibungen','Präpositionen & Orte']
forms = {
 'ir':['vou','vai','vamos','vão','vais'],
 'vir':['venho','vem','vimos','vêm','vens'],
 'ver':['vejo','vê','vemos','veem','vês'],
 'ser':['sou','é','somos','são','és'],
 'estar':['estou','está','estamos','estão','estás'],
 'ter':['tenho','tem','temos','têm','tens'],
 'fazer':['faço','faz','fazemos','fazem','fazes'],
 'querer':['quero','quer','queremos','querem','queres'],
 'poder':['posso','pode','podemos','podem','podes'],
 'saber':['sei','sabe','sabemos','sabem','sabes'],
 'dar':['dou','dá','damos','dão','dás'],
 'dormir':['durmo','dorme','dormimos','dormem','dormes'],
 'sair':['saio','sai','saímos','saem','sais']
}
cards=[]
for page, category in zip(pdf.pages[2:],categories):
 for row in page.extract_tables()[0][1:]:
  assert len(row)==5, row
  de,pt,exde,expt,note=[' '.join((s or '').split()) for s in row]
  if not de: continue
  card=dict(id=len(cards)+1,german=de,portuguese=pt,category=category,example_de=exde,example_pt=expt,source_note='' if note=='—' else note,source_page=page.page_number,note='',conjugation=[])
  if pt in forms:
   a,b,c,d,t=forms[pt]
   card['category']='Unregelmäßige Verben'
   card['conjugation']=[dict(pronoun=p,german=g,form=f) for p,g,f in [('eu','ich',a),('você','du',b),('ele / ela','er / sie',b),('nós','wir',c),('vocês','ihr',d),('eles / elas','sie',d),('tu','du (Standardform)',t)]]
   card['note']='Präsens (Brasilien): você = du; a gente = wir, mit der Form von ele/ela. In Rio hört man auch tu mit der você-Form.'
  if pt=='estar': card['note']+=' Umgangssprachlich: estou → tô; está → tá.'
  if pt=='acordar': card['note']='Genauer: acordar = aufwachen; levantar(-se) = aufstehen. Wortlaut und Beispiel der Quelle wurden beibehalten.'
  cards.append(card)
assert len(cards)==152,len(cards)
assert len({(c['german'],c['portuguese']) for c in cards})==152
assert all(c['example_de'] and c['example_pt'] for c in cards)
(ROOT/'data/cards.json').write_text(json.dumps(cards,ensure_ascii=False,indent=2))
print(json.dumps(collections.Counter(c['category'] for c in cards),ensure_ascii=False))
