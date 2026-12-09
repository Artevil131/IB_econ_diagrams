import type { Template } from './templates';

// Search over the diagram presets. A typed word counts as found when it appears as typed, or when it is
// within a letter or two of a word of the diagram (a typo), so "tarrif" and "monoply" still find theirs.

/** Words people search by that are not in a diagram's name: synonyms, abbreviations, everyday examples. */
const KEYWORDS: [RegExp, string][] = [
  [/PPC/, 'production possibilities curve frontier ppf scarcity trade-off'],
  [/Circular flow/, 'households firms injections leakages withdrawals'],
  [/Excess supply/, 'glut'],
  [/Consumer and producer surplus|Allocative efficiency/, 'social community surplus welfare'],
  [/PED/, 'price elasticity of demand'],
  [/PES/, 'price elasticity of supply'],
  [/Engel/, 'yed income elasticity normal luxury necessity'],
  [/elastic/, 'elasticity'],
  [/Price ceiling/, 'price cap control rent control shortage'],
  [/Price floor/, 'price support surplus'],
  [/Indirect tax/, 'excise sales vat duty incidence burden'],
  [/Indirect tax|Subsidy$|Price ceiling|Price floor|Tariff|Quota|externality|Monopoly — market power|Monopoly compared/, 'welfare loss deadweight dwl'],
  [/ubsidy/, 'grant government support'],
  [/externality/, 'spillover external cost benefit msc msb mpc mpb market failure'],
  [/Negative externality of production/, 'pollution factory emissions'],
  [/Negative externality of consumption|demerit/, 'demerit goods smoking cigarettes alcohol'],
  [/Positive externality of consumption/, 'merit goods education healthcare vaccines'],
  [/Positive externality of production/, 'research training'],
  [/Pigouvian|Carbon tax/, 'pollution green corrective emissions'],
  [/Tradable permits/, 'cap and trade emissions trading carbon credits pollution'],
  [/Legislation/, 'ban law rules standards'],
  [/Education and awareness/, 'advertising campaign nudge'],
  [/Perfect competition/, 'price taker perfectly competitive mr mc ac atc ar shut down'],
  [/Monopoly/, 'single seller price maker mr mc ac'],
  [/Natural monopoly/, 'economies of scale lrac utilities'],
  [/oligopoly/, 'cartel collusion opec'],
  [/Game theory/, 'prisoners dilemma nash oligopoly'],
  [/Monopolistic competition/, 'product differentiation mr mc ac'],
  [/abnormal profit/, 'supernormal economic profit'],
  [/Business cycle/, 'trade cycle boom recession recovery trough peak gdp'],
  [/AD curve|AD increases|fall in AD|AD\/AS/, 'aggregate demand'],
  [/SRAS/, 'short-run aggregate supply'],
  [/LRAS/, 'long-run aggregate supply full employment potential output'],
  [/AS — Keynesian|Keynesian AS/, 'aggregate supply spare capacity'],
  [/[Dd]eflationary/, 'recessionary recession negative output gap'],
  [/[Ii]nflationary gap/, 'positive output gap overheating boom'],
  [/^Growth/, 'economic growth gdp'],
  [/Minimum wage/, 'wage floor labour market real wage'],
  [/Structural unemployment/, 'labour market jobs'],
  [/Cyclical unemployment/, 'demand-deficient recession jobs'],
  [/Cost-push/, 'stagflation supply shock oil price'],
  [/Deflation —/, 'falling prices'],
  [/Phillips/, 'inflation unemployment trade-off nairu natural rate srpc lrpc'],
  [/Lorenz/, 'gini coefficient inequality'],
  [/Money market/, 'central bank liquidity'],
  [/monetary policy/, 'interest rates central bank quantitative easing'],
  [/fiscal policy/, 'government spending taxes budget stimulus austerity multiplier'],
  [/Crowding out/, 'government borrowing interest rate private investment'],
  [/Supply-side/, 'productivity deregulation training infrastructure'],
  [/Free trade/, 'international gains consumer surplus'],
  [/Comparative advantage/, 'absolute advantage specialisation opportunity cost'],
  [/Tariff/, 'duty import tax customs protectionism'],
  [/Quota/, 'import limit protectionism'],
  [/Production subsidy|Export subsidy/, 'protectionism domestic producers'],
  [/exchange rate|Appreciation|Depreciation/, 'currency forex foreign exchange'],
  [/Fixed exchange/, 'peg pegged reserves devaluation revaluation'],
  [/Managed exchange/, 'dirty float band'],
  [/Current account/, 'balance of payments trade deficit'],
  [/J-curve/, 'marshall lerner trade balance depreciation'],
  [/Poverty cycle/, 'poverty trap development low income savings investment'],
];

export interface Entry { text: string; tight: string; words: string[] }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function entry(t: Template, unit: string): Entry {
  const keys = KEYWORDS.filter(([re]) => re.test(t.name)).map(k => k[1]).join(' ');
  const text = norm(`${t.name} ${t.topic} ${unit}${t.hl ? ' hl' : ''} ${keys}`);
  return { text, tight: text.replace(/ /g, ''), words: [...new Set(text.split(' '))] };
}

/** How many single-letter slips (missed, extra, wrong, or two swapped) turn a into b. */
function slips(a: string, b: string): number {
  let before: number[] | null = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let c = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (before && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c = Math.min(c, before[j - 2] + 1);
      row[j] = c;
    }
    before = prev; prev = row;
  }
  return prev[b.length];
}

/** One slip is forgiven in a short word, two in a longer one, three in a very long one. */
const near = (q: string, w: string) => slips(q, w) <= (q.length < 6 ? 1 : q.length < 10 ? 2 : 3);

function close(q: string, w: string): boolean {
  // (people rarely get the first letter wrong, and insisting on it keeps unrelated words out)
  if (q.length < 4 || q[0] !== w[0]) return false;
  if (Math.abs(q.length - w.length) <= 3 && near(q, w)) return true;
  // a word that is still being typed: compare it with the start of the diagram's word
  return w.length > q.length + 1 && (near(q, w.slice(0, q.length)) || near(q, w.slice(0, q.length + 1)));
}

/** A test for one search, or null when nothing is typed. Every typed word has to be found. */
export function matcher(query: string): ((e: Entry) => boolean) | null {
  const qs = norm(query).split(' ').filter(Boolean);
  if (!qs.length) return null;
  return e => qs.every(q =>
    q.length < 3 ? e.words.some(w => w.startsWith(q))   // "ad" means AD, not every word with "ad" inside
      : e.text.includes(q) || (q.length > 4 && e.tight.includes(q)) || e.words.some(w => close(q, w)));   // tight: "jcurve"
}
