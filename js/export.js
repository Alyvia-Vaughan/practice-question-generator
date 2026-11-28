// Export for grading.
//
// Every generated batch is saved (app.js keeps them in localStorage). "Export
// for grading" turns the saved batches into three files:
//
//   questions_for_grading.html  All questions, shuffled across batches, each
//                               with a blind number. Shows only the question
//                               and its answer: no condition, target Bloom's
//                               level, DC idea, or topic.
//   batches_for_grading.html    The same questions grouped into their batches,
//                               each batch under a blind letter in shuffled
//                               order, for grading variety after the individual
//                               questions are graded.
//   grading_key.csv             For the person who generated the questions
//                               only. One row per question: its number, its
//                               batch letter, and everything hidden from
//                               graders (condition, model, topic, target level,
//                               DC idea, tokens, cost).
//
// The workflow is one export per course file: generate every condition for
// that file, export, then clear the saved batches before the next file.
// Numbers start at 1 in every export; each document lists the file(s) the
// questions were generated from at the top.

// Fisher-Yates shuffle on a copy.
export function shuffle(items, random = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Batch letters: A..Z, then AA, AB, ...
function letter(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

// Assigns blind numbers to questions (shuffled across all batches) and blind
// letters to batches (in shuffled order). Returns one row per question.
export function assignBlindIds(batches, random = Math.random) {
  const batchOrder = shuffle(batches.map((_, i) => i), random);
  const batchLetter = new Map(batchOrder.map((batchIndex, position) => [batchIndex, letter(position)]));

  const all = batches.flatMap((batch, batchIndex) =>
    batch.questions.map((question, questionIndex) => ({ batch, batchIndex, question, questionIndex }))
  );
  return shuffle(all, random).map((row, position) => ({
    ...row,
    number: position + 1,
    batchLetter: batchLetter.get(row.batchIndex),
  }));
}

export function fileNamesOf(batches) {
  return [...new Set(batches.flatMap((batch) => batch.fileNames ?? []))];
}

const escapeHtml = (text) =>
  String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const PAGE_STYLE = `
  body { max-width: 52rem; margin: 2rem auto; padding: 0 1.25rem; font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2430; }
  h1 { font-size: 1.5rem; margin-bottom: 0.25rem; }
  h2 { font-size: 1.2rem; margin-top: 2.5rem; padding-top: 1rem; border-top: 2px solid #1f2430; }
  .meta { color: #555; margin: 0.15rem 0; }
  .question { margin: 1.5rem 0; padding: 1rem 1.25rem; border: 1px solid #c9ced8; border-radius: 4px; break-inside: avoid; }
  .question h3 { margin: 0 0 0.5rem; font-size: 1.05rem; }
  .label { margin: 0.75rem 0 0.25rem; font-weight: 600; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.04em; color: #555; }
  pre { background: #f3f4f7; padding: 0.75rem 1rem; border-radius: 4px; overflow-x: auto; white-space: pre-wrap; }
  code { font: 0.9rem/1.45 ui-monospace, Consolas, monospace; }
  p code { background: #f3f4f7; padding: 0.05rem 0.3rem; border-radius: 3px; }
  @media print { body { margin: 0; } h2 { break-before: page; } }
`;

function page(title, header, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${header}
${body}
</body>
</html>
`;
}

function headerLines(batches, rows, extra) {
  const files = fileNamesOf(batches);
  return [
    `<p class="meta"><strong>Generated from:</strong> ${escapeHtml(files.join(', ') || '(no file)')}</p>`,
    `<p class="meta">${rows.length} questions in ${batches.length} batches. Exported ${escapeHtml(new Date().toLocaleString())}.</p>`,
    extra ? `<p class="meta">${extra}</p>` : '',
  ].join('\n');
}

// renderMarkdown(text) returns safe HTML for a question or answer. The page
// passes its own Markdown renderer, so code looks the same as on the site.
function questionHtml(row, renderMarkdown) {
  const { question } = row;
  return `<div class="question">
<h3>Question ${row.number}</h3>
<div class="label">Question</div>
${renderMarkdown(question.question ?? '')}
<div class="label">Answer</div>
${renderMarkdown(question.answer ?? '')}
</div>`;
}

export function questionsDocument(batches, rows, renderMarkdown) {
  const ordered = [...rows].sort((a, b) => a.number - b.number);
  return page(
    'Questions for grading',
    headerLines(batches, rows, 'Grade each question on its own. Record the question number with each grade.'),
    ordered.map((row) => questionHtml(row, renderMarkdown)).join('\n')
  );
}

export function batchesDocument(batches, rows, renderMarkdown) {
  const byLetter = new Map();
  for (const row of rows) {
    if (!byLetter.has(row.batchLetter)) byLetter.set(row.batchLetter, []);
    byLetter.get(row.batchLetter).push(row);
  }
  const letters = [...byLetter.keys()].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const sections = letters.map((batchLetter) => {
    const batchRows = byLetter.get(batchLetter).sort((a, b) => a.number - b.number);
    return `<h2>Batch ${batchLetter}</h2>
<p class="meta">${batchRows.length} questions: ${batchRows.map((row) => row.number).join(', ')}</p>
${batchRows.map((row) => questionHtml(row, renderMarkdown)).join('\n')}`;
  });
  return page(
    'Batches for grading',
    headerLines(batches, rows, 'Use after the individual questions are graded. Question numbers match questions_for_grading.html.'),
    sections.join('\n')
  );
}

const KEY_COLUMNS = [
  ['question_number', (r) => r.number],
  ['batch', (r) => r.batchLetter],
  ['condition', (r) => r.batch.condition],
  ['condition_label', (r) => r.batch.conditionLabel],
  ['question_in_batch', (r) => r.questionIndex + 1],
  ['questions_in_batch', (r) => r.batch.questions.length],
  ['requested_count', (r) => r.batch.count],
  ['files', (r) => (r.batch.fileNames ?? []).join('; ')],
  ['provider', (r) => r.batch.provider],
  ['model', (r) => r.batch.model],
  ['generated_at', (r) => r.batch.time],
  ['request_id', (r) => r.batch.request],
  ['user_request', (r) => r.batch.userRequest],
  ['topic', (r) => r.question.topic],
  ['topic_location', (r) => r.question.source],
  ['target_bloom_level', (r) => r.question.bloomLevel ?? ''],
  ['dc_idea_id', (r) => r.question.ideaId ?? ''],
  ['dc_idea', (r) => r.question.idea ?? ''],
  ['title', (r) => r.question.title],
  ['question', (r) => r.question.question],
  ['answer', (r) => r.question.answer],
  ['batch_input_tokens', (r) => r.batch.usage?.input],
  ['batch_output_tokens', (r) => r.batch.usage?.output],
  ['batch_thinking_tokens', (r) => r.batch.usage?.thinking],
  ['batch_total_tokens', (r) => r.batch.usage?.total],
  ['batch_cost', (r) => r.batch.usage?.cost],
  ['batch_calls', (r) => r.batch.usage?.steps],
  ['topic_map_tokens_in_this_request', (r) => r.batch.usage?.topicMapTotal ?? 0],
];

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

export function keyCsv(rows) {
  const ordered = [...rows].sort((a, b) => a.number - b.number);
  return [
    KEY_COLUMNS.map(([name]) => name).join(','),
    ...ordered.map((row) => KEY_COLUMNS.map(([, get]) => csvCell(get(row))).join(',')),
  ].join('\r\n');
}

// Token and cost totals for one batch's question generation, from the calls
// made for that request. A topic map call made in the same request is kept
// separate, so batch totals compare conditions fairly.
export function batchUsage(calls) {
  const questionCalls = calls.filter((call) => call.step !== 'topic map');
  const sum = (list, field) => list.reduce((total, call) => total + (Number(call[field]) || 0), 0);
  return {
    input: sum(questionCalls, 'input'),
    output: sum(questionCalls, 'output'),
    thinking: sum(questionCalls, 'thinking'),
    total: sum(questionCalls, 'total'),
    cost: Number(sum(questionCalls, 'cost').toFixed(6)),
    steps: questionCalls.map((call) => call.step).join(' + '),
    topicMapTotal: sum(calls.filter((call) => call.step === 'topic map'), 'total'),
  };
}

// A short name for the downloaded files, from the first course file:
// "lecture09.ipynb" -> "lecture09".
export function exportPrefix(batches) {
  const first = fileNamesOf(batches)[0] ?? 'questions';
  return first.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 60) || 'questions';
}
