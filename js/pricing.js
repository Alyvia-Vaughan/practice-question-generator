// Standard paid-tier prices in US dollars per 1 million tokens, used to estimate
// what a session costs and to show each model's rates in the model menu.
// Free-tier Gemini calls are not billed, so for them this is what the same
// usage would cost on a paid key.
//
// Thinking/reasoning tokens are billed at the output rate by both providers.
// Gemini reports them separately from output; OpenAI already counts them inside
// output, so estimateCost adds Gemini's thinking tokens to output.
//
// Rates are the short-context prices. A few models charge more above a prompt
// length threshold (e.g. over 200K tokens); course files rarely get that long.
//
// Prices last checked 2026-11-14 (Gemini: Google's official rates as listed on
// computeprices.com; OpenAI: benchlm.ai and aipricing.guru, which agree).
// Update this table when prices change. A model can list several periods; the
// one whose `from` date has most recently passed applies.

const always = (input, output) => [{ from: '2000-01-01', input, output }];

export const PRICES = {
  // Gemini 3.6-3.8 Flash have introductory prices through 2026-12-31.
  'gemini-3.8-flash': [
    { from: '2000-01-01', input: 0.75, output: 3.75 },
    { from: '2027-01-01', input: 1.5, output: 7.5 },
  ],
  'gemini-3.7-flash': [
    { from: '2000-01-01', input: 0.75, output: 3.75 },
    { from: '2027-01-01', input: 1.5, output: 7.5 },
  ],
  'gemini-3.6-flash': [
    { from: '2000-01-01', input: 0.75, output: 3.75 },
    { from: '2027-01-01', input: 1.5, output: 7.5 },
  ],
  'gemini-3.5-flash': always(1.5, 9),
  'gemini-3.5-flash-lite': always(0.3, 2.5),
  'gemini-3.1-pro': always(2, 12),
  'gemini-3.1-flash-lite': always(0.25, 1.5),
  'gemini-2.5-pro': always(1.25, 10),
  'gemini-2.5-flash': always(0.3, 2.5),
  'gemini-2.5-flash-lite': always(0.1, 0.4),
  'gemini-2.0-flash': always(0.15, 0.6),
  'gemini-2.0-flash-lite': always(0.075, 0.3),

  'gpt-6-astra': always(10, 50),
  'gpt-6.1-sol': always(2, 10),
  'gpt-6-sol': always(2, 10),
  'gpt-6.1-terra': always(1, 5),
  'gpt-6-luna': always(0.1, 0.5),
  'gpt-5.6-sol': always(4, 20), // promotional price, confirmed through 2026-11-21
  'gpt-5.6-terra': always(2, 12),
  'gpt-5.6-luna': always(0.2, 1.2),
  'gpt-5.5': always(5, 30),
  'gpt-5.5-pro': always(30, 180),
  'gpt-5.4': always(2.5, 15),
  'gpt-5.4-pro': always(30, 180),
  'gpt-5.4-mini': always(0.75, 4.5),
  'gpt-5.4-nano': always(0.2, 1.25),
  'gpt-5.2': always(1.75, 14),
  'gpt-5.1': always(1.25, 10),
  'gpt-5': always(1.25, 10),
  'gpt-5-mini': always(0.25, 2),
  'gpt-5-nano': always(0.05, 0.4),
  'gpt-4.1': always(2, 8),
  'gpt-4.1-mini': always(0.4, 1.6),
  'gpt-4.1-nano': always(0.1, 0.4),
  'gpt-4o': always(2.5, 10),
  'gpt-4o-mini': always(0.15, 0.6),
  'gpt-4-turbo': always(10, 30),
  'o4-mini': always(1.1, 4.4),
  'o3': always(2, 8),
  'o3-mini': always(1.1, 4.4),
  'o3-pro': always(20, 80),
  'o1': always(15, 60),
  'o1-mini': always(1.1, 4.4),
  'o1-pro': always(150, 600),
};

// Providers list versions of the same model under longer IDs, such as
// gemini-3.1-pro-preview, gemini-2.0-flash-001 or gpt-4o-2024-08-06. These are
// priced like the base model, so the suffix is removed before looking it up.
const VERSION_SUFFIX = /(-preview.*|-exp.*|-latest|-\d{3}|-\d{2}-\d{4}|-\d{4}-\d{2}-\d{2})$/;

function priceKey(model) {
  if (PRICES[model]) return model;
  const base = model.replace(VERSION_SUFFIX, '');
  return PRICES[base] ? base : null;
}

// Returns { input, output } for a model on a date, or null if the model
// isn't in the table.
export function priceFor(model, date = new Date()) {
  const key = priceKey(model);
  if (!key) return null;
  const day = date.toISOString().slice(0, 10);
  return PRICES[key].filter((period) => period.from <= day).at(-1);
}

// Estimated cost in dollars of one call, or null if the model has no price.
export function estimateCost(model, usage, date = new Date()) {
  const price = priceFor(model, date);
  if (!price) return null;
  const billedOutput = (usage.output || 0) + (usage.thinking || 0);
  return ((usage.input || 0) * price.input + billedOutput * price.output) / 1e6;
}

// Short label for the model menu: input / output dollars per 1M tokens,
// e.g. "$0.75 / $4.50".
export function priceLabel(model) {
  const price = priceFor(model);
  if (!price) return 'no price';
  const money = (n) => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
  return `${money(price.input)} / ${money(price.output)}`;
}
