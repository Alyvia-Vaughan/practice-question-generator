// Offline check of the grading export (no browser, no API key).
// Run from the repo root:  node tests/check_export.mjs

import { assignBlindIds, batchUsage, batchesDocument, exportPrefix, keyCsv, questionsDocument } from '../js/export.js';

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failures += 1;
};

const conditions = ['contentgen', 'revised', 'dc', 'blooms'];
const batches = conditions.map((condition, b) => ({
  request: `r${b}`, time: '2026-11-27T00:00:00Z', condition, conditionLabel: `Label ${condition}`,
  provider: 'gemini', model: 'gemini-3.5-flash-lite', count: 6, fileNames: ['lecture09.ipynb'], userRequest: '',
  usage: batchUsage([
    { step: 'topic map', input: 100, output: 10, thinking: 0, total: 110, cost: 0.001 },
    { step: 'questions', input: 50, output: 20, thinking: 0, total: 70, cost: 0.0005 },
  ]),
  questions: Array.from({ length: 6 }, (_, q) => ({
    title: `T${b}-${q}`, topic: 'Grouping', source: 'lecture09.ipynb: cell 5 to cell 7',
    question: `SECRET-${b}-${q} Write code.`, answer: '```python\nexo\n```',
    ...(condition === 'blooms' ? { bloomLevel: 'Apply' } : {}),
    ...(condition === 'dc' ? { ideaId: 3, idea: 'IDEA-TEXT' } : {}),
  })),
}));

const rows = assignBlindIds(batches);
const numbers = rows.map((r) => r.number).sort((a, b) => a - b);
check(numbers.length === 24 && numbers.every((n, i) => n === i + 1), 'questions are numbered 1 to 24 with no gaps');
check(new Set(rows.map((r) => r.batchLetter)).size === 4, 'each batch gets its own letter');
check(rows.slice(0, 6).some((r) => r.batchIndex !== rows[0].batchIndex), 'question numbers are shuffled across batches');

const render = (text) => `<div>${text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</div>`;
const questionsHtml = questionsDocument(batches, rows, render);
const batchesHtml = batchesDocument(batches, rows, render);
for (const [name, html] of [['questions doc', questionsHtml], ['batches doc', batchesHtml]]) {
  check(html.includes('lecture09.ipynb'), `${name}: shows the file name at the top`);
  check(!/Label |contentgen|blooms|IDEA-TEXT|"Apply"|Target|Grouping|cell 5/.test(html), `${name}: hides condition, idea, target level, and topic`);
  check(html.includes('Question 24') && html.includes('SECRET-2-0'), `${name}: has every question and answer`);
}
check((batchesHtml.match(/<h2>Batch /g) ?? []).length === 4, 'batches doc has one section per batch');

const csv = keyCsv(rows);
const lines = csv.split('\r\n');
check(lines.length === 25, 'key has a header plus one row per question');
check(lines[0].startsWith('question_number,batch,condition'), 'key columns start with number, batch, condition');
const dcRow = lines.find((line) => line.includes('SECRET-2-0'));
check(dcRow.includes('"IDEA-TEXT"') && dcRow.includes('"dc"'), 'key keeps the condition and DC idea');
check(lines.find((l) => l.includes('SECRET-3-0')).includes('"Apply"'), 'key keeps the target Bloom level');
check(csv.includes('"50"') && csv.includes('"110"'), 'key separates batch tokens (50 in) from topic map tokens (110)');
check(exportPrefix(batches) === 'lecture09', 'download names start with the file name');

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
