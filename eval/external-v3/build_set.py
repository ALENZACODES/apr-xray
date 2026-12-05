# Builds eval/external-v3/offers.jsonl and ground-truth.jsonl, the fresh round 3 test set.
# Every excerpt is checked to be a verbatim substring of the fetched page (tags stripped, whitespace collapsed).
# Labels: only non-"other" numbers are tagged. Labels were written by hand and committed before the frozen reader ran.
import re, json, hashlib, sys, html
P = '/tmp/r6/pages/'
def norm(f):
    s = open(P + f, errors='ignore').read()
    s = re.sub(r'(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>', ' ', s)
    s = re.sub(r'(?s)<[^>]+>', ' ', s)
    return re.sub(r'\s+', ' ', html.unescape(s))
# Publishers in the two development sets (the 24-offer pilot and the 32-offer v2 holdout). None may appear here.
EXCLUDED = ['365 Loans', '514Loans', 'Alter Cash', 'Cash 4 You', 'Express Cash', 'Government of Ontario', 'Lenditt', 'Loans Canada',
 'Loansville', 'Magical Credit', 'My Canada Payday', 'Prudent Financial', 'Speedy Cash', 'Spring Financial', 'iCash', 'Captain Cash',
 'Cash Stop Loans', 'Consumer Protection BC', 'Credit2Go', 'Dolli', 'EasyCap', 'GoDay', 'Government of Alberta', 'Government of Manitoba',
 'Government of Nova Scotia', 'Tide Water Financial', 'Unity Loans']
SRC = {
 'avant': ('Avant', 'https://www.avant.com/personal-loans', 'avant.html'),
 'bestegg': ('Best Egg', 'https://www.bestegg.com/', 'bestegg.html'),
 'citi': ('Citi', 'https://www.citi.com/personal-loans', 'citi.html'),
 'discover': ('Discover', 'https://www.discover.com/personal-loans/', 'discover.html'),
 'happymoney': ('Happy Money', 'https://happymoney.com/', 'happymoney.html'),
 'harmoney': ('Harmoney', 'https://www.harmoney.com.au/personal-loans', 'harmoney.html'),
 'lendingclub': ('LendingClub', 'https://www.lendingclub.com/personal-loan', 'lendingclub.html'),
 'moneyme': ('MONEYME', 'https://www.moneyme.com.au/personal-loans', 'moneyme.html'),
 'moneysmart': ('Moneysmart (ASIC)', 'https://moneysmart.gov.au/loans/payday-loans', 'moneysmart.html'),
 'onemain': ('OneMain Financial', 'https://www.onemainfinancial.com/personal-loans', 'onemain.html'),
 'opploans': ('OppLoans', 'https://www.opploans.com/', 'opploans.html'),
 'plenti': ('Plenti', 'https://www.plenti.com.au/personal-loans', 'plenti.html'),
 'prosper': ('Prosper', 'https://www.prosper.com/personal-loans', 'prosper.html'),
 'upgrade': ('Upgrade', 'https://www.upgrade.com/personal-loans/', 'upgrade.html'),
 'upstart': ('Upstart', 'https://www.upstart.com/', 'upstart.html'),
 'wellsfargo': ('Wells Fargo', 'https://www.wellsfargo.com/personal-loans/', 'wellsfargo.html'),
 'wisr': ('Wisr', 'https://wisr.com.au/personal-loans', 'wisr.html'),
 'lendingmate': ('LendingMate', 'https://lendingmate.ca/', 'lendingmate.html'),
 'skycap': ('SkyCap Financial', 'https://skycapfinancial.com/', 'skycap.html'),
}
A, PY, C, T, R, F = 'advance', 'payment', 'count', 'term', 'rate', 'fee'
O = [
 ('avant', 'Example: A $5,700 loan with an administration fee of 9.99% and an amount financed of $5,130.57, repayable in 36 monthly installments, would have an APR of 29.95% and monthly payments of $217.66.',
  [('$5,700',0,A),('9.99%',0,F),('36',0,C),('29.95%',0,R),('$217.66',0,PY)]),
 ('bestegg', 'a 5-year $10,000 loan with a 9.99% APR has 60 scheduled monthly payments of $201.81',
  [('5',0,T),('$10,000',0,A),('9.99%',0,R),('60',0,C),('$201.81',0,PY)]),
 ('bestegg', 'a 3-year $5,000 loan with 6.99% APR has 36 scheduled monthly payments of $152.83.',
  [('3',0,T),('$5,000',0,A),('6.99%',0,R),('36',0,C),('$152.83',0,PY)]),
 ('bestegg', 'A 5-year secured loan of $20,000 with an APR of 9.99% has 60 scheduled monthly payments of $412.16',
  [('5',0,T),('$20,000',0,A),('9.99%',0,R),('60',0,C),('$412.16',0,PY)]),
 ('bestegg', 'a 3-year secured loan of $12,500 with an APR of 15.99% has 36 scheduled monthly payments of $ 426.25.',
  [('3',0,T),('$12,500',0,A),('15.99%',0,R),('36',0,C),('$ 426.25',0,PY)]),
 ('citi', 'For example, if you borrow $10,000 for 36 months at 15.99% APR, to repay your loan you will have to make 36 monthly payments of approximately $351.52.',
  [('$10,000',0,A),('36',0,T),('15.99%',0,R),('36',1,C),('$351.52',0,PY)]),
 ('citi', 'If you are in default, your interest rate may increase by 2.00%.', []),
 ('discover', "For example, if you get approved for a $15,000 loan at 11.99% APR for a term of 72 months, you'll pay just $293 per month.",
  [('$15,000',0,A),('11.99%',0,R),('72',0,T),('$293',0,PY)]),
 ('discover', 'You must have a minimum individual or household annual income of $25,000, be over 18 years of age, and have a valid US SSN to be considered for a Discover personal loan.', []),
 ('happymoney', 'Example — A loan of $16,000 at 11.84% Annual Percentage Rate (APR) will result in 48 monthly payments of $408.00.',
  [('$16,000',0,A),('11.84%',0,R),('48',0,C),('$408.00',0,PY)]),
 ('happymoney', 'Happy Money’s lending partners offer fixed rates between 8.95% APR and 35.99% APR for loan amounts from $5,000 to $50,000. The minimum rate for loan amounts above $15,000 is 11.09% APR.', []),
 ('harmoney', 'Example loan. For users with exceptional credit quality, for an unsecured loan of $20,000 borrowed for 36 months with a fixed interest rate of 5.94% p.a. (comparison rate 5.94% p.a.) the total amount you would need to repay would be $21,884 (made up of $20,000 in principal, $1,884 in interest and $0 in establishment fees).',
  [('$20,000',0,A),('36',0,T),('5.94%',0,R),('5.94%',1,R),('$20,000',1,A),('$0',0,F)]),
 ('lendingclub', 'A representative example of payment terms for a Personal Loan is as follows: a borrower receives a loan of $15,262 for a term of 36 months, with an interest rate of 13.99% and a 6% origination fee of $916, for an APR of 18.40%. In this example, the borrower will receive $14,346 and will make 36 monthly payments of $522.',
  [('$15,262',0,A),('36',0,T),('13.99%',0,R),('6%',0,F),('$916',0,F),('18.40%',0,R),('36',1,C),('$522',0,PY)]),
 ('lendingclub', 'Loan amounts range from $1,000 to $75,000 and loan term lengths range from 24 months to 84 months.', []),
 ('moneyme', 'Representative example: a loan of $30,000 over 5 years with an interest rate of 9.44% p.a. (10.82% p.a. comparison rate) would require monthly repayments of $649.56, with total repayments of $38,973.48, including a $495 establishment fee and a $10 monthly fee.',
  [('$30,000',0,A),('5',0,T),('9.44%',0,R),('10.82%',0,R),('$649.56',0,PY),('$495',0,F),('$10',0,F)]),
 ('moneysmart', "For example, to pay back a $2,000 payday loan over one year, your total repayments will be about $3,360. That's $1,360 more than you borrowed.",
  [('$2,000',0,A),('one',0,T)]),
 ('moneysmart', "A payday loan of $1,200 would have a $240 establishment fee and a $48 monthly fee. If Alisha repaid the loan over one year, her repayments would add up to $2,016. That's an extra $816 just for fees.",
  [('$1,200',0,A),('$240',0,F),('$48',0,F),('one',0,T)]),
 ('moneysmart', "For a $2,000 loan, that's a $400 establishment fee and $80 for the monthly fee.",
  [('$2,000',0,A),('$400',0,F),('$80',0,F)]),
 ('moneysmart', "Payday lenders can charge you these fees: Establishment fee maximum fee is 20% of the amount borrowed Monthly fee maximum fee per month is 4% of the amount borrowed", []),
 ('onemain', 'Example Loan: A $6,000 loan with a 24.99% APR repayable in 60 monthly installments would have monthly payments of $176.07.',
  [('$6,000',0,A),('24.99%',0,R),('60',0,C),('$176.07',0,PY)]),
 ('onemain', 'Borrowers in these states are subject to these minimum loan sizes: Alabama: $2,100. California: $3,000. Georgia: $3,100.', []),
 ('opploans', 'For example, if you request a $1,000 Cash Advance, you will be charged a $100 Cash Advance Fee (10% of the $1,000 request) and you will receive the remaining $900 Advance Proceeds (the amount of the Cash Advance request minus the Cash Advance Fee).',
  [('$1,000',0,A),('$100',0,F),('10%',0,F),('$1,000',1,A)]),
 ('plenti', 'Representative example: Based on an unsecured personal loan of $30,000 over 60 months a borrower with an exceptional credit history can expect to pay a total of $34,757.21. This represents a comparison rate of 5.95% p.a. and includes all interest and fees included in your loan repayments over the life of the loan.',
  [('$30,000',0,A),('60',0,T),('5.95%',0,R)]),
 ('prosper', 'For example, a three-year $10,000 personal loan with an interest rate of 17.29% and an 8.99% origination fee results in a 24.19% APR. You would receive $9,101.00 and make 36 scheduled monthly payments of $357.97.',
  [('three',0,T),('$10,000',0,A),('17.29%',0,R),('8.99%',0,F),('24.19%',0,R),('36',0,C),('$357.97',0,PY)]),
 ('prosper', 'A five-year $10,000 personal loan with an interest rate of 15.63% and an 8.99% origination fee results in a 20.02% APR. You would receive $9,101.00 and make 60 scheduled monthly payments of $241.22.',
  [('five',0,T),('$10,000',0,A),('15.63%',0,R),('8.99%',0,F),('20.02%',0,R),('60',0,C),('$241.22',0,PY)]),
 ('upgrade', 'For example, if you receive a $10,000 unsecured loan with a 36-month term and a 17.59% APR (which includes a 13.94% yearly interest rate and a 5% one-time origination fee), you would receive $9,500 and would have a required monthly payment of $341.48. Over the life of the loan, your payments would total $12,293.46.',
  [('$10,000',0,A),('36',0,T),('17.59%',0,R),('13.94%',0,R),('5%',0,F),('$341.48',0,PY)]),
 ('upgrade', '5% one-time origination fee ($500) Your money You would get $9,500 deposited directly in your account $10,000 - $500 = $9,500 Loan amount - Origination fee Your payments And, each month you would pay back $335.30 over 36 months',
  [('5%',0,F),('$500',0,F),('$10,000',0,A),('$500',1,F),('$335.30',0,PY),('36',0,T)]),
 ('upstart', 'Representative example of payment terms for this type of loan is as follows: a borrower receives a loan of $1,000 for a term of 12 months, and an origination fee of $205, for an APR of 35.95%. In this example, the borrower will receive $1000 and will make 12 monthly payments of $100.44.',
  [('$1,000',0,A),('12',0,T),('$205',0,F),('35.95%',0,R),('12',1,C),('$100.44',0,PY)]),
 ('upstart', 'A representative example of payment terms for an unsecured Personal Loan is as follows: a borrower receives a loan of $10,000 for a term of 60 months, with an interest rate of 19.12% and an 8.31% origination fee of $831, for an APR of 23.48%. In this example, the borrower will receive $9,169 and will make 60 monthly payments of $261.',
  [('$10,000',0,A),('60',0,T),('19.12%',0,R),('8.31%',0,F),('$831',0,F),('23.48%',0,R),('60',1,C),('$261',0,PY)]),
 ('wellsfargo', 'Representative example of repayment terms for an unsecured personal loan: For $15,000 borrowed over 48 months at 14.99% Annual Percentage Rate (APR), the monthly payment is $417.',
  [('$15,000',0,A),('48',0,T),('14.99%',0,R),('$417',0,PY)]),
 ('wisr', 'Loan example: for a borrower with excellent credit, a loan of $30,000 over a 5 year term, with an interest rate of 7.79% p.a. ( comparison rate 8.70% p.a. ) and a $650 establishment fee, the monthly repayment would be $618.40 and the total cost over the life of the loan ( including the establishment fee ) would be $37,103.74',
  [('$30,000',0,A),('5',0,T),('7.79%',0,R),('8.70%',0,R),('$650',0,F),('$618.40',0,PY)]),
 ('lendingmate', 'Representative Example: $10,000 over 36 months (secured by guarantee) repaying $498.66 per month, total repayable $17,951.76.',
  [('$10,000',0,A),('36',0,T),('$498.66',0,PY)]),
 ('lendingmate', '$8,000 over 36 Months , repaying $398.93 per month, total repayable $14,361.48 . Interest Rate 43% per annum.',
  [('$8,000',0,A),('36',0,T),('$398.93',0,PY),('43%',0,R)]),
 ('skycap', 'For example, $1000 borrowed for 12 months at 29.99% have monthly payments of $97.48 and a total cost of borrowing of $169.79.',
  [('$1000',0,A),('12',0,T),('29.99%',0,R),('$97.48',0,PY)]),
]
assert not set(p for p, _, _ in SRC.values()) & set(EXCLUDED), 'a development publisher is in the test set'
offers, truth = [], []
for n, (src, ex, tags) in enumerate(O, 1):
    pub, url, f = SRC[src]
    assert ex in norm(f), f'not verbatim: {src} {ex[:60]}'
    oid = f'R{n:02d}'
    spans = []
    for t, occ, role in tags:
        def ok(m):
            a, b = m.start(), m.end()
            pv, nx, nx2 = ex[a-1:a], ex[b:b+1], ex[b+1:b+2]
            if pv.isdigit() or pv in ('$', ',', '.') and not t.startswith('$'): return False
            if nx.isdigit() or (nx in ',.' and nx2.isdigit()): return False
            if not t.endswith('%') and (nx == '%' or ex[b:b+9].lower() in (' per cent', ' percent')): return False
            if t.isalpha() and (pv.isalpha() or nx.isalpha()): return False
            return True
        idx = [m.start() for m in re.finditer(re.escape(t), ex) if ok(m)]
        assert len(idx) > occ, f'{oid} {t} occ {occ}'
        s = idx[occ]
        spans.append({'start': s, 'end': s + len(t), 'text': t, 'role': role, 'charge': None})
    offers.append({'id': oid, 'publisher': pub, 'url': url, 'fetched': '2026-12-05', 'text': ex, 'sha256': hashlib.sha256(ex.encode()).hexdigest()})
    truth.append({'id': oid, 'spans': sorted(spans, key=lambda x: x['start'])})
out = sys.argv[1]
open(out + '/offers.jsonl', 'w').write(''.join(json.dumps(o, ensure_ascii=False) + '\n' for o in offers))
open(out + '/ground-truth.jsonl', 'w').write(''.join(json.dumps(t, ensure_ascii=False) + '\n' for t in truth))
print(len(offers), 'offers', len(set(o['publisher'] for o in offers)), 'publishers', sum(len(t['spans']) for t in truth), 'tags')
