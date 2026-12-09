import type { Shape } from '../types';
import { textWidth } from '../render';

/**
 * Calculation practice. Every question is generated with fresh numbers, so it can be repeated.
 * The kinds follow what Paper 3 (HL) and the short Paper 2 calculations ask for: surplus, revenue and welfare from a figure,
 * elasticities, national income, price indices, unemployment, the multiplier, tax, trade and exchange rates.
 */
export interface Part { ask: string; answer: number; pre?: string; post?: string; marks: number; work: string[]; signed?: boolean }
export interface CalcItem { intro: string; table?: { head: string[]; rows: (string | number)[][] }; figure?: Shape[]; parts: Part[]; tip?: string }
export interface Calc { id: string; title: string; unit: number; topic: string; hl: boolean; make: () => CalcItem }

const ri = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
/** a number as it is written in an answer: at most two decimals, no trailing zeros, thousands spaced */
export const fmt = (x: number, dp = 2) => {
  const s = (Math.round(x * 10 ** dp) / 10 ** dp).toFixed(dp).replace(/\.?0+$/, '');
  const [a, b] = s.split('.');
  return a.replace(/\B(?=(\d{3})+$)/g, ' ') + (b ? '.' + b : '');
};
const pc = (x: number) => fmt(x * 100) + '%';

// ---------------------------------------------------------------- figures

const INK = '#0f172a', BLUE = '#2563eb', RED = '#dc2626', GREEN = '#16a34a';
function figure(xmax: number, ymax: number, xLabel: string, yLabel: string) {
  let n = 0;
  const b = (stroke = INK, width = 2, dash = 'solid') => ({ id: 'f' + n++, stroke, width, dash: dash as 'solid' | 'dashed', fontSize: 14 });
  const X = (q: number) => (q / xmax) * 330, Y = (p: number) => 300 - (p / ymax) * 275;
  const shapes: Shape[] = [{ ...b(), type: 'axes', x: 0, y: 300, w: 360, h: 300, xLabel, yLabel, origin: '0', xTick: '', yTick: '' }];
  const marked = new Set<number>();
  return {
    shapes,
    line(q1: number, p1: number, q2: number, p2: number, label: string, color = INK) {
      // the label of a level line goes past its end rather than on top of it
      const off = p1 === p2 ? { label: { x: textWidth(label, 14) / 2 + 2, y: 0 } } : undefined;
      shapes.push({ ...b(color), type: 'line', x1: X(q1), y1: Y(p1), x2: X(q2), y2: Y(p2), label, labelAt: 'end', arrowStart: false, arrowEnd: false, off });
    },
    /** a marked point with dashed lines to the axes, each labelled with its value */
    dot(q: number, p: number, x = true, y = true) {
      const yl = y && !marked.has(p);
      marked.add(p);
      shapes.push({ ...b(INK, 1.25, 'dashed'), type: 'point', x: X(q), y: Y(p), r: 3, label: '', dropX: x, dropY: yl, xLabel: x ? fmt(q) : '', yLabel: yl ? fmt(p) : '' });
    },
    /** a value written beside the vertical axis */
    mark(p: number) {
      if (marked.has(p)) return;
      marked.add(p);
      const t = fmt(p);
      shapes.push({ ...b(), type: 'text', x: -9 - textWidth(t, 14), y: Y(p) + 5, text: t });
    },
  };
}
/** demand P = A − bQ and supply P = C + dQ with whole-number equilibrium, and a change of m units that keeps every value whole */
function market(cs: number[] = [2, 4]) {
  const [b, d, m] = pick([[1, 1, 2], [1, 2, 2], [2, 1, 2], [2, 2, 1], [2, 2, 2]]);
  const Q0 = pick([5, 6]), C = pick(cs), A = C + (b + d) * Q0, P0 = C + d * Q0;
  return { b, d, m, Q0, C, A, P0 };
}
const GOODS = ['cooking oil', 'bottled water', 'rice', 'petrol', 'cement', 'bread', 'sugar', 'steel'];
const half = '½ × ';

// ---------------------------------------------------------------- the questions

export const CALCS: Calc[] = [
  {
    id: 'tax', title: 'Indirect tax: revenue, surplus and welfare loss', unit: 2, topic: '2.7 Role of government in microeconomics', hl: true,
    make() {
      const { b, d, m, Q0, C, A, P0 } = market(), t = (b + d) * m, Q1 = Q0 - m, Pc = P0 + b * m, Pp = P0 - d * m, good = pick(GOODS);
      const xmax = Q0 + 3, ymax = A + 2, f = figure(xmax, ymax, 'Quantity (thousand units per month)', 'Price ($ per unit)');
      f.line(0, A, Math.min(xmax, (A - 1) / b), A - b * Math.min(xmax, (A - 1) / b), 'D', BLUE);
      const qs = Math.min(xmax, (ymax - 1 - C) / d), qt = Math.min(xmax, (ymax - 1 - C - t) / d);
      f.line(0, C, qs, C + d * qs, 'S', INK);
      f.line(0, C + t, qt, C + t + d * qt, 'S + tax', RED);
      f.mark(A); f.mark(C);
      f.dot(Q0, P0); f.dot(Q1, Pc); f.dot(Q1, Pp, false, true);
      return {
        intro: `The figure shows the market for ${good} in a country. The government imposes a specific (per-unit) tax on ${good}, shifting the supply curve from S to S + tax.`,
        figure: f.shapes,
        parts: [
          { ask: 'Identify the tax per unit.', answer: t, pre: '$', marks: 1, work: [`The vertical distance between S + tax and S at the new quantity: ${fmt(Pc)} − ${fmt(Pp)} = <b>$${fmt(t)}</b>`] },
          { ask: 'Calculate the government’s tax revenue.', answer: t * Q1, pre: '$', post: 'thousand', marks: 2, work: [`Tax revenue = tax per unit × quantity sold after the tax`, `= ${fmt(t)} × ${fmt(Q1)} = <b>$${fmt(t * Q1)} thousand</b>`] },
          { ask: 'Calculate the change in consumer surplus caused by the tax.', answer: ((Pc - P0) * (Q0 + Q1)) / 2, pre: '$', post: 'thousand', marks: 2, work: [`Before: ${half}(${fmt(A)} − ${fmt(P0)}) × ${fmt(Q0)} = ${fmt(((A - P0) * Q0) / 2)}`, `After: ${half}(${fmt(A)} − ${fmt(Pc)}) × ${fmt(Q1)} = ${fmt(((A - Pc) * Q1) / 2)}`, `Consumer surplus <b>falls by $${fmt(((Pc - P0) * (Q0 + Q1)) / 2)} thousand</b>`] },
          { ask: 'Calculate the welfare loss caused by the tax.', answer: (t * m) / 2, pre: '$', post: 'thousand', marks: 2, work: [`The triangle between D and S from the new quantity to the old one:`, `${half}${fmt(t)} × (${fmt(Q0)} − ${fmt(Q1)}) = <b>$${fmt((t * m) / 2)} thousand</b>`] },
        ],
        tip: 'Quantity is in thousands, so every area is in $ thousand. A “change” needs its direction: say that consumer surplus falls.',
      };
    },
  },
  {
    id: 'subsidy', title: 'Subsidy: cost, surplus and revenue', unit: 2, topic: '2.7 Role of government in microeconomics', hl: true,
    make() {
      const { b, d, m, Q0, C, A, P0 } = market([4, 6]), s = (b + d) * m, Q1 = Q0 + m, Pc = P0 - b * m, Pp = P0 + d * m, good = pick(GOODS);
      const xmax = Q1 + 2, ymax = A + 2, f = figure(xmax, ymax, 'Quantity (thousand units per month)', 'Price ($ per unit)');
      const qd = Math.min(xmax, (A - 1) / b), qs = Math.min(xmax, (ymax - 1 - C) / d), q0 = Math.max(0, (s - C) / d), q1 = Math.min(xmax, (ymax - 1 - C + s) / d);
      f.line(0, A, qd, A - b * qd, 'D', BLUE);
      f.line(0, C, qs, C + d * qs, 'S', INK);
      f.line(q0, C - s + d * q0, q1, C - s + d * q1, 'S + subsidy', GREEN);
      f.mark(A);
      f.dot(Q0, P0); f.dot(Q1, Pc); f.dot(Q1, Pp, false, true);
      return {
        intro: `The figure shows the market for ${good}. The government grants producers a subsidy per unit, shifting the supply curve from S to S + subsidy.`,
        figure: f.shapes,
        parts: [
          { ask: 'Identify the subsidy per unit.', answer: s, pre: '$', marks: 1, work: [`The vertical distance between the two supply curves at the new quantity: ${fmt(Pp)} − ${fmt(Pc)} = <b>$${fmt(s)}</b>`] },
          { ask: 'Calculate the total cost of the subsidy to the government.', answer: s * Q1, pre: '$', post: 'thousand', marks: 2, work: [`Cost = subsidy per unit × quantity sold after the subsidy`, `= ${fmt(s)} × ${fmt(Q1)} = <b>$${fmt(s * Q1)} thousand</b>`] },
          { ask: 'Calculate the change in consumer surplus.', answer: ((P0 - Pc) * (Q0 + Q1)) / 2, pre: '$', post: 'thousand', marks: 2, work: [`Before: ${half}(${fmt(A)} − ${fmt(P0)}) × ${fmt(Q0)} = ${fmt(((A - P0) * Q0) / 2)}`, `After: ${half}(${fmt(A)} − ${fmt(Pc)}) × ${fmt(Q1)} = ${fmt(((A - Pc) * Q1) / 2)}`, `Consumer surplus <b>rises by $${fmt(((P0 - Pc) * (Q0 + Q1)) / 2)} thousand</b>`] },
          { ask: 'Calculate the change in producers’ revenue (including the subsidy).', answer: Pp * Q1 - P0 * Q0, pre: '$', post: 'thousand', marks: 2, work: [`Before: ${fmt(P0)} × ${fmt(Q0)} = ${fmt(P0 * Q0)}`, `After: producers receive ${fmt(Pp)} per unit: ${fmt(Pp)} × ${fmt(Q1)} = ${fmt(Pp * Q1)}`, `Revenue <b>rises by $${fmt(Pp * Q1 - P0 * Q0)} thousand</b>`] },
        ],
        tip: 'Producers receive the price consumers pay plus the subsidy — read it from the original supply curve at the new quantity.',
      };
    },
  },
  {
    id: 'ceiling', title: 'Price ceiling: shortage and surplus', unit: 2, topic: '2.7 Role of government in microeconomics', hl: true,
    make() {
      const { b, d, m, Q0, C, A, P0 } = market(), Pm = P0 - d * m, Qs = Q0 - m, Qd = Q0 + (d * m) / b, good = pick(['rental housing (thousand flats)', 'maize flour', 'bread', 'cooking gas']);
      const xmax = Qd + 2, ymax = A + 2, f = figure(xmax, ymax, 'Quantity (thousand units)', 'Price ($ per unit)');
      const qd = Math.min(xmax, (A - 1) / b), qs = Math.min(xmax, (ymax - 1 - C) / d);
      f.line(0, A, qd, A - b * qd, 'D', BLUE);
      f.line(0, C, qs, C + d * qs, 'S', INK);
      f.line(0, Pm, xmax, Pm, 'P_{max}', RED);
      f.mark(A); f.mark(C);
      f.dot(Q0, P0); f.dot(Qs, Pm); f.dot(Qd, Pm);
      return {
        intro: `The figure shows the market for ${good}. The government sets a maximum price (price ceiling) of $${fmt(Pm)}.`,
        figure: f.shapes,
        parts: [
          { ask: 'Calculate the shortage (excess demand) created by the price ceiling.', answer: Qd - Qs, post: 'thousand units', marks: 1, work: [`Quantity demanded − quantity supplied at $${fmt(Pm)}: ${fmt(Qd)} − ${fmt(Qs)} = <b>${fmt(Qd - Qs)} thousand units</b>`] },
          { ask: 'Calculate the change in consumer expenditure.', answer: P0 * Q0 - Pm * Qs, pre: '$', post: 'thousand', marks: 2, work: [`Before: ${fmt(P0)} × ${fmt(Q0)} = ${fmt(P0 * Q0)}`, `After: only ${fmt(Qs)} thousand units are supplied: ${fmt(Pm)} × ${fmt(Qs)} = ${fmt(Pm * Qs)}`, `Expenditure <b>falls by $${fmt(P0 * Q0 - Pm * Qs)} thousand</b>`] },
          { ask: 'Calculate the change in producer surplus.', answer: ((P0 - Pm) * (Q0 + Qs)) / 2, pre: '$', post: 'thousand', marks: 2, work: [`Before: ${half}(${fmt(P0)} − ${fmt(C)}) × ${fmt(Q0)} = ${fmt(((P0 - C) * Q0) / 2)}`, `After: ${half}(${fmt(Pm)} − ${fmt(C)}) × ${fmt(Qs)} = ${fmt(((Pm - C) * Qs) / 2)}`, `Producer surplus <b>falls by $${fmt(((P0 - Pm) * (Q0 + Qs)) / 2)} thousand</b>`] },
        ],
        tip: 'With a ceiling the quantity actually traded is the quantity SUPPLIED — use it, not the quantity demanded, for spending and surplus.',
      };
    },
  },
  {
    id: 'ped', title: 'Price elasticity of demand and revenue', unit: 2, topic: '2.5 Elasticities of demand', hl: false,
    make() {
      let p1 = 0, dp = 0, q1 = 0, e = 0;
      do { p1 = pick([4, 5, 8, 10, 20]); dp = pick([0.1, 0.2, 0.25, 0.5]) * pick([1, -1]); q1 = pick([200, 400, 600, 800]); e = pick([0.4, 0.5, 0.8, 1.5, 2, 2.5]); } while (Math.abs(dp * e) > 0.8);
      const p2 = p1 * (1 + dp), q2 = q1 * (1 - dp * e), good = pick(['cinema tickets', 'bus journeys', 'cups of coffee', 'concert tickets', 'haircuts']);
      const up = dp > 0;
      return {
        intro: `A firm ${up ? 'raises' : 'cuts'} the price of its ${good}. The table shows the price and the quantity demanded per week before and after the change.`,
        table: { head: ['', 'Price ($)', 'Quantity demanded'], rows: [['Before', fmt(p1), fmt(q1)], ['After', fmt(p2), fmt(q2)]] },
        parts: [
          { ask: 'Calculate the price elasticity of demand (PED).', answer: e, marks: 2, work: [`% change in quantity demanded = (${fmt(q2)} − ${fmt(q1)}) ÷ ${fmt(q1)} × 100 = ${pc(-dp * e)}`, `% change in price = (${fmt(p2)} − ${fmt(p1)}) ÷ ${fmt(p1)} × 100 = ${pc(dp)}`, `PED = ${pc(-dp * e)} ÷ ${pc(dp)} = <b>${fmt(-e)}</b> (the sign is usually dropped: ${fmt(e)}, so demand is price ${e > 1 ? 'elastic' : 'inelastic'})`] },
          { ask: 'Calculate the change in the firm’s total revenue.', answer: p2 * q2 - p1 * q1, pre: '$', marks: 2, work: [`Before: ${fmt(p1)} × ${fmt(q1)} = ${fmt(p1 * q1)}`, `After: ${fmt(p2)} × ${fmt(q2)} = ${fmt(p2 * q2)}`, `Total revenue <b>${p2 * q2 > p1 * q1 ? 'rises' : 'falls'} by $${fmt(Math.abs(p2 * q2 - p1 * q1))}</b> — as expected when demand is ${e > 1 ? 'elastic' : 'inelastic'} and the price ${up ? 'rises' : 'falls'}`] },
        ],
        tip: 'Always % change in quantity on top. The upside-down formula scores zero, and PED is a number, never a percentage.',
      };
    },
  },
  {
    id: 'ped-use', title: 'Using a given PED', unit: 2, topic: '2.5 Elasticities of demand', hl: false,
    make() {
      const e = pick([0.2, 0.4, 0.5, 1.5, 2]), dp = pick([5, 10, 20]), q1 = pick([500, 1000, 2000, 4000]), good = pick(['cigarettes', 'petrol', 'restaurant meals', 'train tickets']);
      const dq = e * dp, q2 = q1 * (1 - dq / 100);
      return {
        intro: `The price elasticity of demand for ${good} is estimated to be −${fmt(e)}. A tax raises the price by ${dp}%. Before the tax, ${fmt(q1)} units were sold per day.`,
        parts: [
          { ask: 'Calculate the percentage change in the quantity demanded.', answer: dq, post: '%', marks: 2, work: [`PED = % change in quantity ÷ % change in price`, `% change in quantity = PED × % change in price = −${fmt(e)} × ${dp} = <b>−${fmt(dq)}%</b> (a fall of ${fmt(dq)}%)`] },
          { ask: 'Calculate the quantity sold per day after the tax.', answer: q2, post: 'units', marks: 1, work: [`${fmt(q1)} × (1 − ${fmt(dq / 100)}) = <b>${fmt(q2)} units</b>`] },
        ],
      };
    },
  },
  {
    id: 'yed', title: 'Income elasticity of demand', unit: 2, topic: '2.5 Elasticities of demand', hl: false,
    make() {
      const dy = pick([5, 10, 20]), e = pick([-0.5, -0.2, 0.4, 0.5, 1.5, 2]), q1 = pick([200, 400, 500, 1000]), y1 = pick([20000, 30000, 40000]);
      const q2 = q1 * (1 + (dy * e) / 100), y2 = y1 * (1 + dy / 100), good = pick(['bus journeys', 'instant noodles', 'restaurant meals', 'foreign holidays', 'second-hand clothes']);
      return {
        intro: `Average annual income in a town rises from $${fmt(y1)} to $${fmt(y2)}. Over the same period the quantity of ${good} demanded per month changes from ${fmt(q1)} to ${fmt(q2)}, ceteris paribus.`,
        parts: [
          { ask: 'Calculate the income elasticity of demand (YED). Include the sign.', answer: e, signed: true, marks: 2, work: [`% change in quantity demanded = (${fmt(q2)} − ${fmt(q1)}) ÷ ${fmt(q1)} × 100 = ${pc((dy * e) / 100)}`, `% change in income = (${fmt(y2)} − ${fmt(y1)}) ÷ ${fmt(y1)} × 100 = ${dy}%`, `YED = ${pc((dy * e) / 100)} ÷ ${dy}% = <b>${fmt(e)}</b>`, e < 0 ? 'Negative: an <b>inferior good</b> — demand falls as income rises.' : e > 1 ? 'Positive and above 1: a normal good that is income elastic (a luxury).' : 'Positive and below 1: a normal good that is income inelastic (a necessity).'] },
        ],
        tip: 'For YED the sign carries the meaning — negative means inferior — so never drop it.',
      };
    },
  },
  {
    id: 'pes', title: 'Price elasticity of supply', unit: 2, topic: '2.6 Elasticity of supply', hl: false,
    make() {
      const p1 = pick([10, 20, 40, 50]), dp = pick([0.1, 0.2, 0.25, 0.5]), e = pick([0.2, 0.4, 0.5, 1.2, 1.6, 2]), q1 = pick([500, 1000, 2000]);
      const p2 = p1 * (1 + dp), q2 = q1 * (1 + dp * e), good = pick(['coffee beans', 'cotton shirts', 'avocados', 'bicycles', 'copper']);
      return {
        intro: `The world price of ${good} rises from $${fmt(p1)} to $${fmt(p2)} per unit. A producer responds by raising the quantity supplied from ${fmt(q1)} to ${fmt(q2)} units per month.`,
        parts: [
          { ask: 'Calculate the price elasticity of supply (PES).', answer: e, marks: 2, work: [`% change in quantity supplied = (${fmt(q2)} − ${fmt(q1)}) ÷ ${fmt(q1)} × 100 = ${pc(dp * e)}`, `% change in price = (${fmt(p2)} − ${fmt(p1)}) ÷ ${fmt(p1)} × 100 = ${pc(dp)}`, `PES = ${pc(dp * e)} ÷ ${pc(dp)} = <b>${fmt(e)}</b>, so supply is price ${e > 1 ? 'elastic' : 'inelastic'}`] },
        ],
      };
    },
  },
  {
    id: 'vat', title: 'Tax inside a tax-inclusive price', unit: 2, topic: '2.7 Role of government in microeconomics', hl: true,
    make() {
      const r = pick([5, 10, 20, 25]), net = pick([40, 60, 80, 120, 200, 360]), gross = net * (1 + r / 100), q = pick([150, 400, 2500]), good = pick(['a pair of trainers', 'a textbook', 'a mobile phone case', 'a restaurant meal']);
      return {
        intro: `The price of ${good} is $${fmt(gross)}, which includes an ad valorem tax (VAT) of ${r}%. A shop sells ${fmt(q)} of them in a month.`,
        parts: [
          { ask: 'Calculate the amount of tax included in the price of one unit.', answer: gross - net, pre: '$', marks: 2, work: [`The price is ${100 + r}% of the price before tax: ${fmt(gross)} ÷ ${fmt(1 + r / 100)} = ${fmt(net)}`, `Tax = ${fmt(gross)} − ${fmt(net)} = <b>$${fmt(gross - net)}</b>`] },
          { ask: 'Calculate the tax revenue the government receives from these sales.', answer: (gross - net) * q, pre: '$', marks: 1, work: [`${fmt(gross - net)} × ${fmt(q)} = <b>$${fmt((gross - net) * q)}</b>`] },
        ],
        tip: `Taking ${r}% of the final price is the usual mistake: the tax is ${r}% of the price BEFORE tax.`,
      };
    },
  },
  {
    id: 'costs', title: 'Costs, revenue and profit from a table', unit: 2, topic: '2.11 Market failure — market power', hl: true,
    make() {
      const P = pick([20, 24, 30]), fixed = pick([10, 20, 30]);
      // marginal cost falls, then rises through the price: profit is greatest at the last unit whose MC is below the price
      const steps = [0.8, 0.5, 0.4, 0.7, 1.1, 1.5].map(k => Math.round((P * k) / 2) * 2);
      const tc = [fixed]; for (const s of steps) tc.push(tc[tc.length - 1] + s);
      const best = steps.reduce((bi, s, i) => (s < P ? i + 1 : bi), 0), k = pick([2, 3, 4]);
      return {
        intro: `A firm in a perfectly competitive market sells its product at a price of $${P}. The table shows its total cost at each level of daily output.`,
        table: { head: ['Output (units)', ...tc.map((_, i) => String(i))], rows: [['Total cost ($)', ...tc.map(c => fmt(c))]] },
        parts: [
          { ask: `Calculate the average total cost when output is ${k} units.`, answer: tc[k] / k, pre: '$', marks: 1, work: [`ATC = total cost ÷ output = ${fmt(tc[k])} ÷ ${k} = <b>$${fmt(tc[k] / k)}</b>`] },
          { ask: `Calculate the marginal cost of the ${k + 1}${['', 'st', 'nd', 'rd'][k + 1] ?? 'th'} unit.`, answer: tc[k + 1] - tc[k], pre: '$', marks: 1, work: [`MC = change in total cost = ${fmt(tc[k + 1])} − ${fmt(tc[k])} = <b>$${fmt(tc[k + 1] - tc[k])}</b>`] },
          { ask: 'Identify the profit-maximising level of output.', answer: best, post: 'units', marks: 1, work: [`Marginal revenue is the price, $${P}. The firm expands while MC is below MR: the last unit worth producing is unit <b>${best}</b> (MC $${fmt(steps[best - 1])}; the next would cost $${fmt(steps[best] ?? 0)}).`] },
          { ask: 'Calculate the firm’s profit at that output.', answer: P * best - tc[best], pre: '$', marks: 2, work: [`Total revenue = ${P} × ${best} = ${fmt(P * best)}`, `Profit = TR − TC = ${fmt(P * best)} − ${fmt(tc[best])} = <b>$${fmt(P * best - tc[best])}</b>`] },
        ],
      };
    },
  },
  {
    id: 'gdp', title: 'GDP and GNI from the expenditure approach', unit: 3, topic: '3.1 Measuring economic activity', hl: false,
    make() {
      const C = ri(30, 60) * 10, I = ri(8, 20) * 10, G = ri(10, 25) * 10, X = ri(8, 20) * 10, M = ri(8, 20) * 10, nfi = pick([-40, -25, -10, 15, 30]);
      const gdp = C + I + G + X - M;
      return {
        intro: 'The table shows national income data for a country in one year.',
        table: { head: ['', '$ billion'], rows: [['Consumption', C], ['Investment', I], ['Government spending', G], ['Exports', X], ['Imports', M], ['Net income from abroad', fmt(nfi).replace('-', '−')]] },
        parts: [
          { ask: 'Calculate the country’s nominal GDP.', answer: gdp, pre: '$', post: 'billion', marks: 2, work: [`GDP = C + I + G + (X − M)`, `= ${C} + ${I} + ${G} + (${X} − ${M}) = <b>$${fmt(gdp)} billion</b>`] },
          { ask: 'Calculate the country’s GNI.', answer: gdp + nfi, pre: '$', post: 'billion', marks: 1, work: [`GNI = GDP + net income from abroad = ${fmt(gdp)} ${nfi < 0 ? '−' : '+'} ${Math.abs(nfi)} = <b>$${fmt(gdp + nfi)} billion</b>`] },
        ],
        tip: 'Imports are subtracted: they are spending on other countries’ output.',
      };
    },
  },
  {
    id: 'real-gdp', title: 'Real GDP, growth and GDP per capita', unit: 3, topic: '3.1 Measuring economic activity', hl: false,
    make() {
      const d1 = 100, d2 = pick([104, 105, 108, 110, 125]), r1 = pick([400, 500, 800]), g = pick([0.02, 0.03, 0.05, -0.02]), r2 = r1 * (1 + g), n2 = (r2 * d2) / 100, pop = pick([8, 10, 16, 20, 25]);
      return {
        intro: 'The table shows data for a country. Year 1 is the base year.',
        table: { head: ['', 'Year 1', 'Year 2'], rows: [['Nominal GDP ($ billion)', fmt(r1), fmt(n2)], ['GDP deflator', d1, d2], ['Population (million)', fmt(pop), fmt(pop)]] },
        parts: [
          { ask: 'Calculate real GDP in year 2.', answer: r2, pre: '$', post: 'billion', marks: 2, work: [`Real GDP = nominal GDP ÷ GDP deflator × 100`, `= ${fmt(n2)} ÷ ${d2} × 100 = <b>$${fmt(r2)} billion</b>`] },
          { ask: 'Calculate the rate of real economic growth between year 1 and year 2. Include the sign.', answer: g * 100, post: '%', signed: true, marks: 2, work: [`Growth = (${fmt(r2)} − ${fmt(r1)}) ÷ ${fmt(r1)} × 100 = <b>${pc(g)}</b>`] },
          { ask: 'Calculate real GDP per capita in year 2.', answer: (r2 * 1000) / pop, pre: '$', marks: 2, work: [`Real GDP per capita = real GDP ÷ population`, `= $${fmt(r2)} billion ÷ ${fmt(pop)} million = <b>$${fmt((r2 * 1000) / pop)}</b>`] },
        ],
        tip: 'Watch the units: billions divided by millions gives thousands.',
      };
    },
  },
  {
    id: 'unemployment', title: 'Unemployment rate', unit: 3, topic: '3.3 Macroeconomic objectives', hl: false,
    make() {
      const lf = pick([20, 25, 40, 50]), u = pick([0.04, 0.05, 0.06, 0.08, 0.12]), un = lf * u, pop = lf * pick([1.6, 1.8, 2]);
      return {
        intro: 'The table shows labour market data for a country.',
        table: { head: ['', 'Million'], rows: [['Total population', fmt(pop)], ['Employed', fmt(lf - un)], ['Unemployed', fmt(un)]] },
        parts: [
          { ask: 'Calculate the unemployment rate.', answer: u * 100, post: '%', marks: 2, work: [`Labour force = employed + unemployed = ${fmt(lf - un)} + ${fmt(un)} = ${fmt(lf)} million`, `Unemployment rate = unemployed ÷ labour force × 100 = ${fmt(un)} ÷ ${fmt(lf)} × 100 = <b>${pc(u)}</b>`] },
        ],
        tip: 'Divide by the labour force, not by the population: people who are not looking for work are in neither group.',
      };
    },
  },
  {
    id: 'cpi', title: 'Inflation rate from a price index', unit: 3, topic: '3.3 Macroeconomic objectives', hl: true,
    make() {
      const a = 100, b = pick([102, 104, 105, 108]), r = pick([0.025, 0.05, 0.1, -0.02]), c = Math.round(b * (1 + r) * 100) / 100, rate = ((c - b) / b) * 100;
      return {
        intro: 'The table shows the consumer price index (CPI) of a country.',
        table: { head: ['Year', '2023', '2024', '2025'], rows: [['CPI', a, b, fmt(c)]] },
        parts: [
          { ask: 'Calculate the rate of inflation in 2024.', answer: b - a, post: '%', marks: 1, work: [`(${b} − ${a}) ÷ ${a} × 100 = <b>${fmt(b - a)}%</b>`] },
          { ask: 'Calculate the rate of inflation in 2025. Include the sign.', answer: rate, post: '%', signed: true, marks: 2, work: [`Inflation = (CPI this year − CPI last year) ÷ CPI last year × 100`, `= (${fmt(c)} − ${b}) ÷ ${b} × 100 = <b>${fmt(rate)}%</b>${rate < 0 ? ' — deflation' : ''}`] },
        ],
        tip: 'Divide by the PREVIOUS year’s index, not by 100: the change in index points is only the inflation rate when the starting value is 100.',
      };
    },
  },
  {
    id: 'basket', title: 'Building a price index from a basket', unit: 3, topic: '3.3 Macroeconomic objectives', hl: true,
    make() {
      const items = [['Bread (loaves)', ri(4, 10) * 5, pick([2, 3, 4])], ['Bus tickets', ri(2, 6) * 10, pick([1, 2, 2.5])], ['Haircuts', ri(1, 4), pick([10, 15, 20])]] as [string, number, number][];
      const up = [pick([1.1, 1.25, 1.5]), pick([1, 1.2, 1.5]), pick([1, 1.1, 1.2])], p2 = items.map((it, i) => Math.round(it[2] * up[i] * 100) / 100);
      const c1 = items.reduce((s, it) => s + it[1] * it[2], 0), c2 = items.reduce((s, it, i) => s + it[1] * p2[i], 0), idx = (c2 / c1) * 100;
      return {
        intro: 'The table shows the basket of goods and services bought by a typical household each month, and their prices in two years. Year 1 is the base year.',
        table: { head: ['Item', 'Quantity', 'Price in year 1 ($)', 'Price in year 2 ($)'], rows: items.map((it, i) => [it[0], it[1], fmt(it[2]), fmt(p2[i])]) },
        parts: [
          { ask: 'Calculate the cost of the basket in year 1.', answer: c1, pre: '$', marks: 1, work: [items.map(it => `${it[1]} × ${fmt(it[2])}`).join(' + ') + ` = <b>$${fmt(c1)}</b>`] },
          { ask: 'Calculate the cost of the basket in year 2.', answer: c2, pre: '$', marks: 1, work: [items.map((it, i) => `${it[1]} × ${fmt(p2[i])}`).join(' + ') + ` = <b>$${fmt(c2)}</b>`] },
          { ask: 'Calculate the price index for year 2.', answer: idx, marks: 2, work: [`Index = cost in year 2 ÷ cost in the base year × 100`, `= ${fmt(c2)} ÷ ${fmt(c1)} × 100 = <b>${fmt(idx)}</b>`, `so prices rose by ${fmt(idx - 100)}% between the two years`] },
        ],
        tip: 'The quantities stay the same in both years — only the prices change.',
      };
    },
  },
  {
    id: 'multiplier', title: 'The Keynesian multiplier', unit: 3, topic: '3.6 Demand management — fiscal policy', hl: true,
    make() {
      const [mps, mpt, mpm] = pick([[0.1, 0.1, 0.05], [0.1, 0.2, 0.1], [0.2, 0.2, 0.1], [0.15, 0.25, 0.1], [0.1, 0.05, 0.05], [0.2, 0.1, 0.1]]), w = mps + mpt + mpm, k = 1 / w, dg = pick([20, 40, 50, 80, 200]);
      return {
        intro: `In an economy the marginal propensity to save is ${fmt(mps)}, the marginal rate of taxation is ${fmt(mpt)} and the marginal propensity to import is ${fmt(mpm)}. The government increases its spending by $${fmt(dg)} million.`,
        parts: [
          { ask: 'Calculate the value of the multiplier.', answer: k, marks: 2, work: [`Multiplier = 1 ÷ (MPS + MPT + MPM)`, `= 1 ÷ (${fmt(mps)} + ${fmt(mpt)} + ${fmt(mpm)}) = 1 ÷ ${fmt(w)} = <b>${fmt(k)}</b>`] },
          { ask: 'Calculate the maximum increase in real GDP that could result.', answer: k * dg, pre: '$', post: 'million', marks: 1, work: [`Change in GDP = multiplier × change in spending = ${fmt(k)} × ${fmt(dg)} = <b>$${fmt(k * dg)} million</b>`] },
        ],
        tip: 'The same multiplier is 1 ÷ (1 − MPC): the three leakages together are whatever is not spent on domestic output.',
      };
    },
  },
  {
    id: 'real-interest', title: 'Real interest rate', unit: 3, topic: '3.5 Demand management — monetary policy', hl: true,
    make() {
      const i = pick([3, 4.5, 6, 7.5, 9]), inf = pick([1.5, 2, 4, 5.5, 8]);
      return {
        intro: `A commercial bank charges a nominal interest rate of ${fmt(i)}% on loans. The annual inflation rate is ${fmt(inf)}%.`,
        parts: [{ ask: 'Calculate the real interest rate. Include the sign.', answer: i - inf, post: '%', signed: true, marks: 1, work: [`Real interest rate = nominal rate − inflation rate = ${fmt(i)} − ${fmt(inf)} = <b>${fmt(i - inf)}%</b>${i < inf ? ' — borrowers repay less, in real terms, than they borrowed' : ''}`] }],
      };
    },
  },
  {
    id: 'tax-bands', title: 'Progressive income tax', unit: 3, topic: '3.4 Economics of inequality and poverty', hl: true,
    make() {
      const b1 = pick([10000, 12000]), b2 = pick([30000, 40000]), r2 = pick([10, 20]), r3 = pick([30, 40]), inc = b2 + pick([10000, 20000, 30000]), rise = pick([5000, 10000]);
      const tax = ((b2 - b1) * r2 + (inc - b2) * r3) / 100;
      return {
        intro: `The table shows a country’s income tax system. A worker earns $${fmt(inc)} a year.`,
        table: { head: ['Annual income ($)', 'Marginal tax rate'], rows: [[`0 – ${fmt(b1)}`, '0%'], [`${fmt(b1 + 1)} – ${fmt(b2)}`, `${r2}%`], [`Above ${fmt(b2)}`, `${r3}%`]] },
        parts: [
          { ask: 'Calculate the income tax the worker pays.', answer: tax, pre: '$', marks: 2, work: [`Nothing on the first ${fmt(b1)}`, `${r2}% of (${fmt(b2)} − ${fmt(b1)}) = ${fmt(((b2 - b1) * r2) / 100)}`, `${r3}% of (${fmt(inc)} − ${fmt(b2)}) = ${fmt(((inc - b2) * r3) / 100)}`, `Total = <b>$${fmt(tax)}</b>`] },
          { ask: 'Calculate the worker’s average tax rate.', answer: (tax / inc) * 100, post: '%', marks: 2, work: [`Average rate = tax paid ÷ income × 100 = ${fmt(tax)} ÷ ${fmt(inc)} × 100 = <b>${fmt((tax / inc) * 100)}%</b>`] },
          { ask: `The worker’s income rises by $${fmt(rise)}. Calculate the additional income tax paid.`, answer: (rise * r3) / 100, pre: '$', marks: 1, work: [`All of the extra income falls in the top band: ${r3}% of ${fmt(rise)} = <b>$${fmt((rise * r3) / 100)}</b>`] },
        ],
        tip: 'Each rate applies only to the slice of income inside its band, never to the whole income.',
      };
    },
  },
  {
    id: 'tariff', title: 'Tariff: imports, revenue and welfare loss', unit: 4, topic: '4.2 Types of trade protection', hl: true,
    make() {
      const [b, d, m] = pick([[1, 1, 2], [1, 2, 2], [2, 1, 2], [2, 2, 1], [2, 2, 2]]), C = pick([2, 3]), qs0 = pick([2, 3]), Pw = C + d * qs0, t = d * m, qs1 = qs0 + m, n = t / b, qd1 = qs1 + pick([3, 4]), qd0 = qd1 + n, A = Pw + b * qd0;
      // tall enough to show the two domestic curves crossing above the world price
      const xmax = qd0 + 2, ymax = Math.ceil(Math.max(Pw + t + 4, (C + (d * (A - C)) / (b + d)) * 1.3 + 1)), good = pick(['rice', 'steel', 'sugar', 'garments', 'wheat']);
      const f = figure(xmax, ymax, 'Quantity (million tonnes)', 'Price ($ hundred per tonne)');
      const q0 = Math.max(0, (A - (ymax - 1)) / b), q1 = Math.min(xmax, (A - 1) / b), qs = Math.min(xmax, (ymax - 1 - C) / d);
      f.line(q0, A - b * q0, q1, A - b * q1, 'D', BLUE);
      f.line(0, C, qs, C + d * qs, 'S', INK);
      f.line(0, Pw, xmax, Pw, 'P_{world}', GREEN);
      f.line(0, Pw + t, xmax, Pw + t, 'P_{world} + tariff', RED);
      f.dot(qs0, Pw); f.dot(qd0, Pw, true, false); f.dot(qs1, Pw + t); f.dot(qd1, Pw + t, true, false);
      return {
        intro: `The figure shows the domestic demand (D) and domestic supply (S) for ${good} in a country that can import at the world price. The government imposes a tariff on imported ${good}.`,
        figure: f.shapes,
        parts: [
          { ask: 'Calculate the quantity of imports before the tariff.', answer: qd0 - qs0, post: 'million tonnes', marks: 1, work: [`Domestic demand − domestic supply at the world price: ${fmt(qd0)} − ${fmt(qs0)} = <b>${fmt(qd0 - qs0)} million tonnes</b>`] },
          { ask: 'Calculate the government’s tariff revenue.', answer: t * (qd1 - qs1) * 100, pre: '$', post: 'million', marks: 2, work: [`Imports after the tariff = ${fmt(qd1)} − ${fmt(qs1)} = ${fmt(qd1 - qs1)} million tonnes`, `Tariff per tonne = ${fmt(Pw + t)} − ${fmt(Pw)} = ${fmt(t)} ($ hundred) = $${fmt(t * 100)}`, `Revenue = ${fmt(t * 100)} × ${fmt(qd1 - qs1)} million = <b>$${fmt(t * (qd1 - qs1) * 100)} million</b>`] },
          { ask: 'Calculate the change in the revenue of domestic producers.', answer: ((Pw + t) * qs1 - Pw * qs0) * 100, pre: '$', post: 'million', marks: 2, work: [`Before: $${fmt(Pw * 100)} × ${fmt(qs0)} million = ${fmt(Pw * qs0 * 100)}`, `After: $${fmt((Pw + t) * 100)} × ${fmt(qs1)} million = ${fmt((Pw + t) * qs1 * 100)}`, `Revenue <b>rises by $${fmt(((Pw + t) * qs1 - Pw * qs0) * 100)} million</b>`] },
          { ask: 'Calculate the welfare loss caused by the tariff.', answer: ((t * m) / 2 + (t * n) / 2) * 100, pre: '$', post: 'million', marks: 2, work: [`Two triangles, one each side of the imports that remain:`, `${half}${fmt(t * 100)} × (${fmt(qs1)} − ${fmt(qs0)}) = ${fmt(((t * m) / 2) * 100)}  (inefficient domestic production)`, `${half}${fmt(t * 100)} × (${fmt(qd0)} − ${fmt(qd1)}) = ${fmt(((t * n) / 2) * 100)}  (lost consumption)`, `Total = <b>$${fmt(((t * m) / 2 + (t * n) / 2) * 100)} million</b>`] },
        ],
        tip: 'Prices are in $ hundred per tonne and quantities in million tonnes: convert the price to dollars before multiplying.',
      };
    },
  },
  {
    id: 'fx', title: 'Exchange rates and prices', unit: 4, topic: '4.5 Exchange rates', hl: false,
    make() {
      const [home, sym, foreign, fs] = pick([['euro', '€', 'US dollar', 'US$'], ['pound', '£', 'US dollar', 'US$'], ['US dollar', 'US$', 'peso', 'MXN '], ['euro', '€', 'krona', 'SEK ']]);
      const big = fs === 'MXN ' || fs === 'SEK ', r1 = big ? pick([10, 16, 20]) : pick([1.2, 1.25, 1.5]), ch = pick([-0.2, -0.1, 0.1, 0.2]), r2 = r1 * (1 + ch), price = pick([40, 60, 250, 800, 20000]), item = pick(['a machine', 'a bicycle', 'a consignment of wine', 'a car']);
      return {
        intro: `The exchange rate is ${sym}1 = ${fs}${fmt(r1)}. A firm exports ${item} priced at ${sym}${fmt(price)}. Later the ${home} ${ch < 0 ? 'depreciates' : 'appreciates'} to ${sym}1 = ${fs}${fmt(r2)}.`,
        parts: [
          { ask: `Calculate the price of the good in ${foreign}s at the original exchange rate.`, answer: price * r1, pre: fs, marks: 1, work: [`${fmt(price)} × ${fmt(r1)} = <b>${fs}${fmt(price * r1)}</b>`] },
          { ask: `Calculate the change in its ${foreign} price after the exchange rate changes.`, answer: price * (r2 - r1), pre: fs, marks: 2, work: [`New price = ${fmt(price)} × ${fmt(r2)} = ${fs}${fmt(price * r2)}`, `The price <b>${ch < 0 ? 'falls' : 'rises'} by ${fs}${fmt(Math.abs(price * (r2 - r1)))}</b>: ${ch < 0 ? 'a depreciation makes exports cheaper' : 'an appreciation makes exports dearer'} abroad`] },
          { ask: `Calculate how many ${home}s one ${foreign} buys at the new rate (2 decimal places${big ? ' or more' : ''}).`, answer: 1 / r2, pre: sym, marks: 1, work: [`1 ÷ ${fmt(r2)} = <b>${sym}${fmt(1 / r2, big ? 4 : 2)}</b>`] },
        ],
      };
    },
  },
  {
    id: 'current-account', title: 'Balance of payments: the current account', unit: 4, topic: '4.6 Balance of payments', hl: true,
    make() {
      const xg = ri(20, 60), mg = ri(20, 60), xs = ri(8, 30), ms = ri(8, 30), inc = ri(-12, 12), tr = ri(-6, 6), fdi = ri(2, 15);
      const sgn = (v: number) => fmt(v).replace('-', '−'), ca = xg - mg + xs - ms + inc + tr;
      return {
        intro: 'The table shows selected balance of payments data for a country in one year.',
        table: { head: ['', '$ billion'], rows: [['Exports of goods', xg], ['Imports of goods', mg], ['Exports of services', xs], ['Imports of services', ms], ['Net income', sgn(inc)], ['Net current transfers', sgn(tr)], ['Foreign direct investment (net)', fdi]] },
        parts: [
          { ask: 'Calculate the balance of trade in goods. Include the sign.', answer: xg - mg, pre: '$', post: 'billion', signed: true, marks: 1, work: [`Exports of goods − imports of goods = ${xg} − ${mg} = <b>${sgn(xg - mg)} billion</b>${xg < mg ? ' (a deficit)' : ''}`] },
          { ask: 'Calculate the current account balance. Include the sign.', answer: ca, pre: '$', post: 'billion', signed: true, marks: 2, work: [`Current account = balance of trade in goods + balance of trade in services + net income + net current transfers`, `= (${xg} − ${mg}) + (${xs} − ${ms}) + (${sgn(inc)}) + (${sgn(tr)}) = <b>${sgn(ca)} billion</b> — a ${ca < 0 ? 'deficit' : 'surplus'}`] },
        ],
        tip: 'Foreign direct investment belongs to the financial account: leave it out.',
      };
    },
  },
  {
    id: 'comparative', title: 'Opportunity cost and comparative advantage', unit: 4, topic: '4.1 Benefits of international trade', hl: true,
    make() {
      const [a, b] = pick([['Kenya', 'Vietnam'], ['Chile', 'Japan'], ['Ghana', 'Poland']]), [x, y] = pick([['tea', 'textiles'], ['wheat', 'machinery'], ['rice', 'cloth']]);
      const ax = pick([20, 40, 60]), ka = pick([0.5, 2, 3]), bx = pick([30, 50, 80]);
      let kb = pick([0.25, 1, 1.5, 4]); if (kb === ka) kb = ka * 2;
      const ay = ax * ka, by = bx * kb;
      return {
        intro: `Using all of its resources, each country can produce either of the two quantities shown, or any combination along a straight-line PPC.`,
        table: { head: ['', `${x[0].toUpperCase() + x.slice(1)} (units)`, `${y[0].toUpperCase() + y.slice(1)} (units)`], rows: [[a, ax, fmt(ay)], [b, bx, fmt(by)]] },
        parts: [
          { ask: `Calculate the opportunity cost of one unit of ${x} in ${a}, in units of ${y}.`, answer: ka, marks: 1, work: [`${fmt(ay)} ÷ ${ax} = <b>${fmt(ka)}</b> units of ${y}`] },
          { ask: `Calculate the opportunity cost of one unit of ${x} in ${b}, in units of ${y}.`, answer: kb, marks: 1, work: [`${fmt(by)} ÷ ${bx} = <b>${fmt(kb)}</b> units of ${y}`, `<b>${ka < kb ? a : b}</b> gives up less ${y} for each unit of ${x}, so it has the comparative advantage in ${x}; ${ka < kb ? b : a} has it in ${y}.`] },
        ],
        tip: 'Comparative advantage goes to the LOWER opportunity cost, not to whoever can produce more.',
      };
    },
  },
];

/** Whether a typed answer earns the mark: the right value to two decimal places (or within half a percent), sign ignored unless it matters. */
export function right(p: Part, typed: string): boolean | null {
  // 1,5 is one and a half; 1,500 and 1 500 are fifteen hundred
  const t = typed.replace(/[\s$€£%]|US|MXN|SEK/gi, '').replace('−', '-').replace(/^(-?\d+),(\d{1,2})$/, '$1.$2').replace(/,/g, '');
  if (!t || isNaN(+t)) return null;
  const v = p.signed ? +t : Math.abs(+t), a = p.signed ? p.answer : Math.abs(p.answer);
  return Math.abs(v - a) <= Math.max(0.011, Math.abs(a) * 0.005);
}
