# Builds eval/external-v2/offers.jsonl and ground-truth.jsonl. Every excerpt is checked to be a verbatim
# substring of the fetched page (whitespace collapsed). Labels: only non-"other" numbers are tagged.
import re, json, hashlib, sys
P = '/tmp/r5/pages/'
norm = lambda f: re.sub(r'\s+', ' ', open(P + f, errors='ignore').read())
SRC = {
 'goday': ('GoDay', 'https://www.goday.ca/', 'p10.txt'),
 'godayblog': ('GoDay', 'https://goday.ca/blog/payday-loans-in-vancouver-how-they-work-costs-and-bc-rules-for-borrowers/', 'p113.txt'),
 'captain': ('Captain Cash', 'https://captaincash.ca/', 'p102.txt'),
 'c2g': ('Credit2Go', 'https://credit2go.ca/en/how-to-get-a-personal-loan-with-bad-credit-in-canada/', 'p104.txt'),
 'c2gapr': ('Credit2Go', 'https://credit2go.ca/en/apr-disclosure/', 'p206.txt'),
 'easycap': ('EasyCap', 'https://www.easycap.ca/', 'p105.txt'),
 'dolli': ('Dolli', 'https://dolli.ca/', 'p107.txt'),
 'unity': ('Unity Loans', 'https://unityloans.ca/', 'p108.txt'),
 'tide': ('Tide Water Financial', 'https://tidewaterfinancial.ca/', 'p212.txt'),
 'cashstop': ('Cash Stop Loans', 'https://cashstoploans.com/', 'p213.txt'),
 'ns': ('Government of Nova Scotia', 'https://www.novascotia.ca/payday-loans-your-rights', 'p109.txt'),
 'mb': ('Government of Manitoba', 'https://www.gov.mb.ca/consumerinfo/initiatives/money-matters/payday-loan-regulations.html', 'p110.txt'),
 'cpbc': ('Consumer Protection BC', 'https://www.consumerprotectionbc.ca/consumer-help/consumer-information-payday-loans/', 'p112.txt'),
 'ab': ('Government of Alberta', 'https://www.alberta.ca/payday-loans', 'p117.txt'),
}
# (source, excerpt, [(number text, occurrence, role)])  occurrence counts matches of that exact text in the excerpt.
O = [
 ('goday', 'British Columbia: The APR on a $300.00 loan for 14 days in BC is 365% at the rate of $14.00 per $100 borrowed. Online BC Payday License # 67513.', [('$300.00',0,'advance'),('14',0,'term'),('365%',0,'rate')]),
 ('goday', 'Ontario Residents: The cost of borrowing at GoDay.ca is $14.00 per $100.00 for each $100.00 advanced. On a $500.00 loan for 14 days, the cost of borrowing is $70.00, with a total payback amount of $570.00 and an annual percentage rate of 365%. The maximum allowable cost of borrowing under payday loan agreements is $14.00 for each $100.00 advanced.', [('$500.00',0,'advance'),('14',0,'term'),('$570.00',0,'payment'),('365%',0,'rate')]),
 ('goday', 'New Brunswick Residents: The maximum charges permitted for a Payday Loan is 14% of the principal. We charge $14 per $100 borrowed. On a $300 loan for 14 days, the total cost of borrowing is $42, with a total payback amount of $342 and an APR of 365%.', [('$300',0,'advance'),('14',0,'term'),('$342',0,'payment'),('365%',0,'rate')]),
 ('goday', 'Nova Scotia Residents: The total cost of borrowing $100.00 for 14 days is $14.00. Payday Loans are High Cost Loans.', [('$100.00',0,'advance'),('14',0,'term')]),
 ('goday', 'Saskatchewan Residents: The maximum allowable cost of borrowing under payday loan agreements in Saskatchewan is $14 per $100 borrowed. We charge $14 per each $100 borrowed. On a $300 loan for 14 days, the total cost of borrowing is $42, with a total payback amount of $342 and an APR of 365%.', [('$300',0,'advance'),('14',0,'term'),('$342',0,'payment'),('365%',0,'rate')]),
 ('goday', 'Manitoba Residents: The APR on a $300.00 loan for 12 days is 425.83% on a rate of $14.00 per $100.00 borrowed.', [('$300.00',0,'advance'),('12',0,'term'),('425.83%',0,'rate')]),
 ('goday', 'Alberta Residents: The APR on a $300 loan for 42 days is 121.67% for a borrower who is paid weekly on a rate of $14.00 per $100 borrowed.', [('$300',0,'advance'),('42',0,'term'),('121.67%',0,'rate')]),
 ('goday', 'PEI Residents: The cost of borrowing at GoDay.ca is $14.00 per $100.00 per each $100.00 advanced. On a $300.00 loan for 14 days, the cost of borrowing is $42.00, with a total payback amount of $342.00. The maximum allowable cost of borrowing under payday loan agreements is $14.00 per each $100.00 advanced.', [('$300.00',0,'advance'),('14',0,'term'),('$342.00',0,'payment')]),
 ('godayblog', 'Borrow $300 for 14 days and the fee is $42, so you repay $342.', [('$300',0,'advance'),('14',0,'term'),('$342',0,'payment')]),
 ('godayblog', 'Borrow $500 for 14 days and the fee is $70, so you repay $570.', [('$500',0,'advance'),('14',0,'term'),('$570',0,'payment')]),
 ('godayblog', 'Borrow $1,000 for 14 days and the fee is $140, so you repay $1,140.', [('$1,000',0,'advance'),('14',0,'term'),('$1,140',0,'payment')]),
 ('captain', 'Unlike payday loans that demand a lump-sum on your next paycheque, Captain Cash lets you repay over 90–150 days. Choose weekly, bi-weekly, or monthly installments to match your pay schedule. A $500 loan repays at approximately $750 total at 23% APR.', [('90',0,'term'),('150',0,'term'),('$500',0,'advance'),('23%',0,'rate')]),
 ('captain', "Our APR is 23%. As a representative example: a $500 loan repays approximately $750 in total over 90–150 days. An NSF fee of $45 applies for failed payments. A deferral fee of $25 applies with 48 hours' notice. Full costs are disclosed before you sign — no surprises.", [('23%',0,'rate'),('$500',0,'advance'),('90',0,'term'),('150',0,'term')]),
 ('c2g', 'Representative example: a $1,000 loan repaid in 4 bi-weekly instalments of $257.48 means a total repayment of $1,029.92, for a total cost of borrowing of $29.92.', [('$1,000',0,'advance'),('4',0,'count'),('$257.48',0,'payment')]),
 ('c2g', 'Short terms mean large instalments. In our example, a $1,000 loan means four instalments of $257.48 in about two months.', [('$1,000',0,'advance'),('four',0,'count'),('$257.48',0,'payment'),('two',0,'term')]),
 ('c2gapr', 'Amount borrowed: $1,000.00 Nominal annual rate: 31.00%, compounded daily APR: 34.50% Repayment: 4 bi-weekly instalments of $257.48 Total cost of borrowing: $29.92 Total repayment: $1,029.92', [('$1,000.00',0,'advance'),('31.00%',0,'rate'),('34.50%',0,'rate'),('4',0,'count'),('$257.48',0,'payment')]),
 ('easycap', '34.99% Annual Percentage Rate $1,000 loan over 120 days. No hidden fees, no membership costs, no broker charges. The total cost is exactly what you see below. Loan Amount $1,000.00 Number of Payments 8 bi-weekly Payment Amount $139.38 Total Repayment $1,115.04 Total Cost of Borrowing $115.04 Annual Percentage Rate 34.99%', [('34.99%',0,'rate'),('$1,000',0,'advance'),('120',0,'term'),('$1,000.00',0,'advance'),('8',0,'count'),('$139.38',0,'payment'),('34.99%',1,'rate')]),
 ('dolli', '34.99% Annual Percentage Rate $1,000 loan over 120 days. No hidden fees, no membership costs, no broker charges. The total cost is exactly what you see below. Loan Amount $1,000.00 Number of Payments 8 bi-weekly Payment Amount $139.38 Total Repayment $1,115.04 Total Cost of Borrowing $115.04 Annual Percentage Rate 34.99%', [('34.99%',0,'rate'),('$1,000',0,'advance'),('120',0,'term'),('$1,000.00',0,'advance'),('8',0,'count'),('$139.38',0,'payment'),('34.99%',1,'rate')]),
 ('unity', '34.99% Annual Percentage Rate $1,000 loan over 120 days. Loan Amount $1,000.00 Number of Payments 8 bi-weekly Payment Amount $139.38 Total Repayment $1,115.04 Total Cost of Borrowing $115.04 Annual Percentage Rate 34.99%', [('34.99%',0,'rate'),('$1,000',0,'advance'),('120',0,'term'),('$1,000.00',0,'advance'),('8',0,'count'),('$139.38',0,'payment'),('34.99%',1,'rate')]),
 ('tide', 'Example: A $500 loan over 90 days at 32% APR would cost $39.45 in interest, with total repayment of $539.45.', [('$500',0,'advance'),('90',0,'term'),('32%',0,'rate')]),
 ('tide', 'British Columbia Residents: The maximum fee allowed for a short-term loan in BC is 14% of the principal. We charge $14 per $100 borrowed. For example, a $300 loan over 62 days has a total borrowing cost of $42, requiring repayment of $342, with an APR of 82.45%', [('$300',0,'advance'),('62',0,'term'),('$342',0,'payment'),('82.45%',0,'rate')]),
 ('tide', 'Manitoba Residents: The maximum allowable charge is 14% of the principal. We charge $14 per $100 loaned. Example: A $300 loan for 62 days costs $42 to borrow, with total repayment of $342 and an APR of 82.45%.', [('$300',0,'advance'),('62',0,'term'),('$342',0,'payment'),('82.45%',0,'rate')]),
 ('tide', 'Nova Scotia Residents: Cost of borrowing is $14.00 per $100 on a $300 loan for 62 days (82.45% APR).', [('$300',0,'advance'),('62',0,'term'),('82.45%',0,'rate')]),
 ('tide', 'Ontario Residents: Maximum cost is $14 per $100 borrowed. We charge $14 per $100. A $500 loan for 90 days costs $70 to borrow, with total repayment of $570 and an APR of 56.89%.', [('$500',0,'advance'),('90',0,'term'),('$570',0,'payment'),('56.89%',0,'rate')]),
 ('tide', 'Saskatchewan Residents: Maximum cost is $14 per $100 borrowed. We charge $14 per $100. A $300 loan for 62 days costs $42 to borrow, with total repayment of $342 and an APR of 82.45%.', [('$300',0,'advance'),('62',0,'term'),('$342',0,'payment'),('82.45%',0,'rate')]),
 ('cashstop', 'British Columbia Residents: The maximum charges permitted in British Columbia for a Payday Loan is 14% of the principal. We charge $14 per $100 borrowed. On a $300 loan for 14 days, the total cost of borrowing is $42, with a total payback amount of $342 and an APR of 365.00%. BC License #49756.', [('$300',0,'advance'),('14',0,'term'),('$342',0,'payment'),('365.00%',0,'rate')]),
 ('cashstop', 'For a $300.00 loan for 14 days: Total cost of borrowing = $42.00 Annual Percentage Rate =365% per year.', [('$300.00',0,'advance'),('14',0,'term'),('365%',0,'rate')]),
 ('ns', 'Payday lenders can charge a maximum of $14 for every $100 borrowed. The maximum charge for a default (or paying late) is $20. They can charge you up to 30% interest (annual interest rate) on the outstanding balance if you default (or pay late).', []),
 ('ns', 'The lender must have a sign in the place of business that shows the cost of borrowing. It is calculated on a $300 loan due after 14 days. The calculations must show the total that must be paid and the annual interest rate.', [('$300',0,'advance'),('14',0,'term')]),
 ('mb', 'If you believe you need to borrow from a payday lender, you need to know that the maximum rate you may be charged for a payday loan is 14 per cent of the amount you borrow. If you took a two-week loan for $100, it could cost you up to $14.', [('two',0,'term'),('$100',0,'advance')]),
 ('cpbc', 'The limit on the cost of borrowing is 14%. This means if your payday loan was $100, you should not be charged more than $14, including all charges and fees.', [('$100',0,'advance')]),
 ('ab', 'A payday loan is a loan of $1,500 or less. The term of the loan cannot exceed 62 days. Effective January 1, 2025 the maximum fee a payday lender can charge is $14 per $100, which includes all fees and charges related to the loan.', []),
]
offers, truth = [], []
for n, (src, ex, tags) in enumerate(O, 1):
    pub, url, f = SRC[src]
    assert ex in norm(f), f'not verbatim: {src} {ex[:60]}'
    oid = f'H{n:02d}'
    spans = []
    for t, occ, role in tags:
        def ok(m):
            a, b = m.start(), m.end()
            pv, nx, nx2 = ex[a-1:a], ex[b:b+1], ex[b+1:b+2]
            if pv.isdigit() or pv in ('$', ',', '.') and not t.startswith('$'): return False
            if pv.isdigit(): return False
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
