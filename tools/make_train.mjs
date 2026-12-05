// Generates the training and validation offers from phrase templates with a fixed seed.
// The held-out test set (eval/data/test-offers.txt) was written separately and is never generated here.
import { writeFileSync } from 'node:fs';
let seed = 20261204;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
// Template lists are split: the last quarter of each list is used only for validation, so the
// confidence threshold is tuned on wording the head never trained on.
let SPLIT = 'train';
const tpl = (a) => { const k = Math.max(1, Math.floor(a.length / 4)); return pick(SPLIT === 'train' ? a.slice(0, -k) : a.slice(-k)); };
const money = (v) => pick([`$${v.toLocaleString('en-CA')}`, `$${v}`, `$${v.toLocaleString('en-CA', { minimumFractionDigits: 2 })}`]);
const FREQ = [['weekly', 'week'], ['biweekly', 'two weeks'], ['monthly', 'month'], ['bi-weekly', 'two weeks']];

const advance = [
  (A) => `Borrow [[advance|${A}]] today.`, (A) => `Get [[advance|${A}]] deposited to your account.`,
  (A) => `Loan amount: [[advance|${A}]].`, (A) => `You are approved for [[advance|${A}]].`,
  (A) => `We will advance [[advance|${A}]] to you.`, (A) => `Principal: [[advance|${A}]].`,
  (A) => `Need [[advance|${A}]]? We can help.`, (A) => `Amount financed [[advance|${A}]].`,
  (A) => `Cash to you: [[advance|${A}]].`, (A) => `Your loan of [[advance|${A}]] is ready.`,
(A) => `Funds released to you: [[advance|${A}]].`, (A) => `Cash advance of [[advance|${A}]] approved.`,
  (A) => `We can send you [[advance|${A}]] by e-transfer.`, (A) => `Requested amount [[advance|${A}]].`,
  (A) => `New loan: [[advance|${A}]].`, (A) => `The lender gives you [[advance|${A}]].`,
  (A) => `Your approved amount is [[advance|${A}]].`, (A) => `Money in your account today: [[advance|${A}]].`,
  (A) => `Amount borrowed: [[advance|${A}]].`, (A) => `Credit advanced [[advance|${A}]].`
];
const pay = [
  (N, P, f) => `[[count|${N}]] ${f[0]} payments of [[payment|${P}]].`,
  (N, P, f) => `Repay in [[count|${N}]] ${f[0]} instalments of [[payment|${P}]] each.`,
  (N, P, f) => `Payment: [[payment|${P}]] ${f[0]}, [[count|${N}]] payments in total.`,
  (N, P, f) => `You will make [[count|${N}]] payments of [[payment|${P}]] every ${f[1]}.`,
  (N, P, f) => `Your ${f[0]} payment is [[payment|${P}]] for [[count|${N}]] payments.`,
  (N, P, f) => `[[payment|${P}]] per payment x [[count|${N}]] payments, paid ${f[0]}.`,
  (N, P, f) => `We will withdraw [[payment|${P}]] each ${f[1]} for [[count|${N}]] payments.`,
  (N, P, f) => `Pay back [[payment|${P}]] every ${f[1]}, [[count|${N}]] times.`,
(N, P, f) => `Instalment [[payment|${P}]], ${f[0]}, [[count|${N}]] instalments.`,
  (N, P, f) => `[[count|${N}]] x [[payment|${P}]] (${f[0]}).`,
  (N, P, f) => `Each ${f[0]} payment: [[payment|${P}]]. Number of payments: [[count|${N}]].`,
  (N, P, f) => `Pre-authorized debit of [[payment|${P}]] every ${f[1]}, [[count|${N}]] debits in all.`,
  (N, P, f) => `You owe [[payment|${P}]] per ${f[1]} until [[count|${N}]] payments are made.`,
  (N, P, f) => `Repayment schedule: [[count|${N}]] ${f[0]} amounts of [[payment|${P}]].`,
  (N, P, f) => `Make [[count|${N}]] equal payments of [[payment|${P}]], one every ${f[1]}.`,
  (N, P, f) => `The payment is [[payment|${P}]] and there are [[count|${N}]] of them, due ${f[0]}.`
];
const termPay = [
  (T, P, u) => `Pay [[payment|${P}]] a ${u} for [[term|${T}]] ${u}s.`,
  (T, P, u) => `Term: [[term|${T}]] ${u}s. Payment [[payment|${P}]] per ${u}.`,
  (T, P, u) => `Repay over [[term|${T}]] ${u}s at [[payment|${P}]] a ${u}.`,
(T, P, u) => `Loan length [[term|${T}]] ${u}s. Each ${u} you pay [[payment|${P}]].`,
  (T, P, u) => `For [[term|${T}]] ${u}s you will pay [[payment|${P}]] every ${u}.`,
  (T, P, u) => `[[payment|${P}]]/${u} over a [[term|${T}]]-${u} term.`
];
const payday = [
  (A, P, D) => `Borrow [[advance|${A}]] today and repay [[payment|${P}]] in [[term|${D}]] days.`,
  (A, P, D) => `Payday loan: [[advance|${A}]] now, [[payment|${P}]] due on your next payday in [[term|${D}]] days.`,
  (A, P, D) => `Advance [[advance|${A}]]. One payment of [[payment|${P}]] after [[term|${D}]] days.`,
  (A, P, D) => `Get [[advance|${A}]] until payday. Pay back [[payment|${P}]] in [[term|${D}]] days.`,
  (A, P, D) => `Loan [[advance|${A}]], term [[term|${D}]] days, total to repay [[payment|${P}]].`,
  (A, P, D) => `We lend you [[advance|${A}]]. You repay [[payment|${P}]] by pre-authorized debit in [[term|${D}]] days.`,
  (A, P, D) => `[[advance|${A}]] cash advance, [[payment|${P}]] owing in [[term|${D}]] days.`,
  (A, P, D) => `Short-term loan of [[advance|${A}]] for [[term|${D}]] days. Amount due: [[payment|${P}]].`,
];
const fee = [
  (X, c) => `A [[fee|${X}|${c}]] set-up fee is deducted from your advance.`, (X, c) => `Admin fee [[fee|${X}|${c}]], taken off the loan.`,
  (X, c) => `Origination fee of [[fee|${X}|${c}]] applies.`, (X, c) => `Broker fee: [[fee|${X}|${c}]].`,
  (X, c) => `Processing charge [[fee|${X}|${c}]] payable at signing.`, (X, c) => `Application fee [[fee|${X}|${c}]].`,
(X, c) => `Documentation fee [[fee|${X}|${c}]] withheld from the funds.`, (X, c) => `Lender fee: [[fee|${X}|${c}]].`,
  (X, c) => `A one-time charge of [[fee|${X}|${c}]] is added at funding.`, (X, c) => `Brokerage commission [[fee|${X}|${c}]], paid from the loan.`,
  (X, c) => `Service fee [[fee|${X}|${c}]] due when you sign.`, (X, c) => `Underwriting fee of [[fee|${X}|${c}]].`,
  (X, c) => `Account opening charge [[fee|${X}|${c}]] is taken off.`, (X, c) => `Funding fee [[fee|${X}|${c}]].`
];
const official = [(X) => `Lien registration fee paid to the government: [[fee|${X}|official_fee]].`, (X) => `PPSA registration [[fee|${X}|official_fee]].`];
const deposit = [(X) => `[[fee|${X}|deposit]] of the loan is held in a savings account as security.`, (X) => `Required reserve deposit: [[fee|${X}|deposit]], held until the loan ends.`];
const addon = [
  (Y) => `Optional Loan Protection Plan: [[addon|${Y}|addon]] per payment.`, (Y) => `Payment protection adds [[addon|${Y}|addon]] to each payment.`,
  (Y) => `Membership in the Savings Club costs [[addon|${Y}|addon]] per payment.`, (Y) => `Warranty coverage [[addon|${Y}|addon]] each payment.`,
  (Y) => `Creditor insurance that pays off the loan balance: [[addon|${Y}|lender_insurance]] per payment.`, (Y) => `Balance insurance [[addon|${Y}|lender_insurance]] added to every payment.`,
(X) => `Government registration of our security interest: [[fee|${X}|official_fee]].`, (X) => `Provincial registry fee [[fee|${X}|official_fee]], paid to the province.`,
  (X) => `Lien filing with the personal property registry: [[fee|${X}|official_fee]].`, (X) => `Fee required by law for registering the security: [[fee|${X}|official_fee]].`,
(X) => `We keep [[fee|${X}|deposit]] of your loan on deposit until the last payment.`, (X) => `A security deposit of [[fee|${X}|deposit]] is held back from the funds.`,
  (X) => `[[fee|${X}|deposit]] must stay in a locked savings account during the loan.`, (X) => `Holdback: [[fee|${X}|deposit]] placed in a reserve account as security.`,
(Y) => `Optional life and disability coverage: [[addon|${Y}|addon]] each payment.`, (Y) => `Rewards club membership [[addon|${Y}|addon]] per payment, cancel any time.`,
  (Y) => `Job loss protection add-on [[addon|${Y}|addon]] per payment.`, (Y) => `Extended warranty plan [[addon|${Y}|addon]] with every payment.`,
  (Y) => `Credit monitoring service [[addon|${Y}|addon]] added to each payment.`, (Y) => `Roadside assistance plan [[addon|${Y}|addon]] per payment.`,
  (Y) => `Loan balance insurance, which repays the lender if you die: [[addon|${Y}|lender_insurance]] per payment.`, (Y) => `Creditor life insurance on the outstanding balance [[addon|${Y}|lender_insurance]] each payment.`,
  (Y) => `Insurance that covers the loan balance for the lender: [[addon|${Y}|lender_insurance]] per payment.`, (Y) => `Credit protection insurance on the balance owed, [[addon|${Y}|lender_insurance]] per instalment.`
];
const rate = [(R) => `Interest rate [[rate|${R}%]].`, (R) => `[[rate|${R}%]] annual interest.`, (R) => `Rate: [[rate|${R} per cent]] per year.`];
const other = [
  () => `Offer valid for [[other|${pick([7, 10, 30])}]] days.`, () => `Visit our [[other|${pick([3, 12, 40])}]] locations.`,
  () => `Rated [[other|4.${pick([2, 5, 8])}]] out of 5 by [[other|${pick(['1,200', '850', '3,400'])}]] customers.`,
  () => `In business since [[other|${pick([1998, 2004, 2015])}]].`, () => `Borrow up to [[other|${money(pick([1500, 5000, 15000]))}]].`,
  () => `Call 1-800-555-0${pick([100, 133, 177])}.`, () => `Reference [[other|${pick([40213, 88120, 551])}]].`,
  () => `Late fee [[other|${money(pick([25, 35, 45]))}]] per missed payment.`,
(R) => `Annual interest rate: [[rate|${R}%]].`, (R) => `Charged at [[rate|${R}%]] per year.`, (R) => `APR quoted by lender [[rate|${R}%]].`, (R) => `Your rate is [[rate|${R}%]].`,
() => `Funds in [[other|${pick([15, 30, 60])}]] minutes.`, () => `Over [[other|${pick(['10,000', '25,000'])}]] customers served.`,
  () => `NSF fee [[other|${money(pick([40, 45, 48]))}]] for each returned payment.`, () => `Get up to [[other|${money(pick([2000, 10000]))}]] next time.`,
  () => `Branch [[other|${pick(['0412', '118', '77'])}]].`, () => `Apply in [[other|${pick([5, 10])}]] minutes online.`
];

function paydayOffer() {
  const A = pick([200, 300, 400, 500, 750, 1000, 1500]);
  const D = pick([7, 10, 14, 15, 21, 28, 30, 45, 62]);
  const P = money(Math.round(A * (1 + pick([0.14, 0.15, 0.17, 0.2]))));
  const parts = [tpl(payday)(money(A), P, D)];
  if (rnd() < 0.5) parts.push(tpl(other)());
  return parts.join(' ');
}
function offer() {
  if (rnd() < 0.15) return paydayOffer();
  const A = pick([300, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000]);
  const f = pick(FREQ);
  const N = pick([6, 8, 12, 18, 24, 26, 36, 48, 52, 60, 78]);
  const P = money(Math.round((A * (1.2 + rnd())) / N * 100) / 100);
  const parts = [tpl(advance)(money(A))];
  if (rnd() < 0.75) parts.push(tpl(pay)(N, P, f));
  else { const u = pick(['week', 'month']); parts.push(tpl(termPay)(pick([12, 24, 36, 48]), P, u)); }
  if (rnd() < 0.5) parts.push(tpl(fee)(money(pick([45, 75, 99, 150, 250])), 'fee'));
  if (rnd() < 0.12) parts.push(tpl(official)(money(pick([25, 40]))));
  if (rnd() < 0.1) parts.push(tpl(deposit)(money(pick([200, 300, 500]))));
  if (rnd() < 0.45) parts.push(tpl(addon)(money(pick([2, 3.5, 4, 6, 9.99]))));
  if (rnd() < 0.3) parts.push(tpl(rate)(pick([19.9, 29.99, 34.5, 46.9])));
  if (rnd() < 0.6) parts.push(tpl(other)());
  for (let i = parts.length - 1; i > 1; i--) { const j = 1 + Math.floor(rnd() * i); [parts[i], parts[j]] = [parts[j], parts[i]]; }
  return parts.join(rnd() < 0.3 ? '\n' : ' ');
}
const train = Array.from({ length: 600 }, offer);
SPLIT = 'val';
const val = Array.from({ length: 150 }, offer);
const head = '# Generated by tools/make_train.mjs (seed 20261204). Do not edit by hand.\n';
writeFileSync('eval/data/train-offers.txt', head + train.join('\n---\n') + '\n');
writeFileSync('eval/data/val-offers.txt', head + val.join('\n---\n') + '\n');
console.log('train', train.length, 'val', val.length);
