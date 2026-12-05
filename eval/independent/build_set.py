# Builds eval/independent/offers.jsonl and ground-truth.jsonl from public pages fetched Dec 5 2026.
import json, re, hashlib
D='/tmp/aprx-ext/'; OUT='eval/independent/'  # page text saved from each URL on 2026-12-05 (not committed)
P=lambda n: open(D+f'p{n}.txt').read()
U={1:'https://cash4you.ca/il-landing-page/',2:'https://www.expresscash.ca/financial-disclosures',3:'https://365.loans/ca/calculator',4:'https://514loans.com/unsecured-loans-canada/',6:'https://www.ontario.ca/page/guide-payday-lenders',7:'https://secure.cash4you.ca/OnlineLoan',10:'https://www.mycanadapayday.com/about-us.html',11:'https://www.speedycash.ca/faqs/',12:'https://apps.apple.com/ca/app/lenditt-instant-personal-loan/id6475189709',13:'https://www.prudentfinancial.net/the-difference-between-secured-and-unsecured-bad-credit-loans-in-ontario/',14:'https://altercash.ca/1500-loan/',15:'https://springfinancial.ca/personal-loans-manitoba/',17:'https://www.loansville.ca/payday-loan-cost-ontario',23:'https://www.iCASH.ca',26:'https://www.magicalcredit.ca',27:'https://www.loanscanada.ca'}
PUB={1:'Cash 4 You',2:'Express Cash',3:'365 Loans',4:'514Loans',6:'Government of Ontario',7:'Cash 4 You',10:'My Canada Payday',11:'Speedy Cash',12:'Lenditt (App Store listing)',13:'Prudent Financial',14:'Alter Cash',15:'Spring Financial',17:'Loansville',23:'iCash',26:'Magical Credit',27:'Loans Canada'}
A,PM,C,T,R,F='advance','payment','count','term','rate','fee'
O=[
 (1,'For example, a $1,000','of $1,196.02.',[('$1,000',A),('34.37%',R),('12',T),('12',C),('$99.67',PM)]),
 (2,'Amount borrowed $300.00 Transaction','paid bi-weekly over 2 months.',[('$300.00',A),('$0.95',F,'fee'),('28%',R),('61',T),('4',C),('$121.16',PM),('2',T)]),
 (3,'consider a CAD $10,000','CAD $1,075.',[('$10,000',A),('10%',R),('24',T),('$461',PM)]),
 (3,'borrowing CAD $5,000','CAD $640.',[('$5,000',A),('12%',R),('24',T),('1%',R),('$235',PM)]),
 (4,'a $300.00 loan at an APR','is the cost of borrowing.',[('$300.00',A),('32%',R),('98',T),('7',C),('$44.99',PM)]),
 (6,'You are providing a payday loan','(14 days).',[('$500',A),('($570)',PM),('2',T),('14',T)]),
 (7,'The maximum allowable cost of borrowing per $100 borrowed in Ontario is $15.00.','APR of 391.07%.',[('$500',A),('14',T),('$575',PM),('391.07%',R)]),
 (7,'Manitoba residents: The maximum','APR of 517.08%.',[('$300',A),('12',T),('$351',PM),('517.08%',R)]),
 (7,'Example: For a monthly paid customer','The APR for the loans is 46.93%.',[('$1,000',A),('12',T),('$105.89',PM),('46.93%',R)]),
 (10,'Ontario: We charge','APR of 365.00%.',[('$500',A),('14',T),('$570',PM),('365.00%',R)]),
 (10,'Manitoba : We charge','APR of 425.83%.',[('$300',A),('12',T),('$342',PM),('425.83%',R)]),
 (10,'Alberta: We charge','amount owing of $342',[('$300',A),('$342',PM)]),
 (11,'we charge $14 per $100 borrowed. On a $300','APR of 365.00%.',[('$300',A),('14',T),('$342',PM),('365.00%',R)]),
 (12,'Representative Example Borrow','if payments are made on time.',[('$250',A),('70',T),('26.07%',R),('10',C),('$25',PM)]),
 (12,'Representative Example Loan Amount','6 installments of $956.62',[('$5,000',A),('6',T),('30%',R),('1.99%',F,'fee'),('6',C),('$956.62',PM)]),
 (13,'A typical $1,000.00 loan','optional life insurance.',[('$1,000.00',A),('12',T),('$20',F,'fee'),('$104.33',PM)]),
 (14,'Representative example: you borrow','you repay $315.66 in total.',[('$300',A),('16',T),('8',C),('$39.34',PM),('$39.33',PM),('28%',R),('$0.95',F,'fee')]),
 (15,'With a $5,000 loan at 9.99%','around $161.',[('$5,000',A),('9.99%',R),('36',T),('$161',PM)]),
 (17,'Example: Your $500 loan for 14 days Amount','Total You Repay $570.00',[('$500',A),('14',T),('$500.00',A),('365%',R),('$570.00',PM)]),
 (23,'The maximum allowable cost of borrowing under the payday loan agreement is $14 for every $100 advanced. On a $500 loan of 14 days','APR of 365%.',[('$500',A),('14',T),('$570',PM),('365%',R)]),
 (23,'on a $100 loan for 14 days','APR of 365.00%.',[('$100',A),('14',T),('$114',PM),('365.00%',R)]),
 (26,'Example: A $5,000 loan repaid','optional Loan Protection Plan coverage.',[('$5,000',A),('36',C),('$300.40',PM),('34.86%',R)]),
 (26,'On a $1,000.00 loan for 14 days','annual percentage rate of 365.00%.',[('$1,000.00',A),('14',T),('$1,140.00',PM),('365.00%',R)]),
 (27,'a $1,000 loan at 29.99% APR','($169.76 in interest).',[('$1,000',A),('29.99%',R),('12',T),('$97.48',PM)]),
]
offers=[];truth=[]
for i,(n,s,e,tags) in enumerate(O):
  t=P(n); a=t.find(s); assert a>=0,(n,s); b=t.find(e,a); assert b>=0,(n,e); text=t[a:b+len(e)]
  spans=[];pos=0
  for tg in tags:
    tx,role=tg[0],tg[1]
    j=text.find(tx,pos)
    # whole-token match: skip occurrences glued to other digits
    while j>=0 and ((j>0 and (text[j-1].isdigit() or text[j-1] in '.,')) or (j+len(tx)<len(text) and text[j+len(tx)].isdigit())): j=text.find(tx,j+1)
    assert j>=0,(i,tx)
    if tx.startswith('(') and tx.endswith(')'): j+=1; tx=tx[1:-1]
    if role: spans.append({'start':j,'end':j+len(tx),'text':tx,'role':role,'charge':tg[2] if len(tg)>2 else None})
    pos=j+len(tx)
  oid=f'X{i+1:02d}'
  offers.append({'id':oid,'publisher':PUB[n],'url':U[n],'fetched':'2026-12-05','text':text,'sha256':hashlib.sha256(text.encode()).hexdigest()})
  truth.append({'id':oid,'spans':spans})
open(OUT+'offers.jsonl','w').write(''.join(json.dumps(o,ensure_ascii=False)+'\n' for o in offers))
open(OUT+'ground-truth.jsonl','w').write(''.join(json.dumps(o,ensure_ascii=False)+'\n' for o in truth))
print(len(offers),'offers',sum(len(x['spans']) for x in truth),'tagged spans',len(set(o['publisher'] for o in offers)),'publishers')
