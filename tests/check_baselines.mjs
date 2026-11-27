// Offline check of the two baselines (no API key, no browser).
// Reads the sample files, builds the topic map prompt, feeds in a hand-written
// topic map as if the model returned it, builds both question prompts, and
// parses a hand-written model response.
//
// Run from the repo root:  node tests/check_baselines.mjs
// Add --print to see the full prompts.

import { readFile } from 'node:fs/promises';
import { readCourseFile } from '../js/files.js';
import { buildTopicMapPrompt, parseTopicMap, describeSources } from '../js/topic_map.js';
import { buildQuestionPrompt, parseQuestions } from '../js/question_prompts.js';
import { buildStructurePrompt, buildQuestionPrompt as originalQuestionPrompt } from '../prototypes/js/prompts.js';
import { buildBrainstormPrompt, ideaList, ROLES, buildBloomsBlock, BLOOM_LEVELS } from '../js/strategies.js';

const print = process.argv.includes('--print');
const fixture = async (name) => new File([await readFile(new URL(`./fixtures/${name}`, import.meta.url))], name);
let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failures += 1;
};

// Course file reader
const notebook = await readCourseFile(await fixture('lecture.ipynb'));
const java = await readCourseFile(await fixture('MinHeap.java'));
const markdown = await readCourseFile(await fixture('notes.md'));

for (const file of [notebook, java, markdown]) {
  console.log(`\n${file.name}: ${file.fileType}, ${file.detail}`);
  file.units.forEach((unit) => console.log(`  unit ${unit.n}: ${unit.locator} (${unit.type})`));
}
check(notebook.units.length === notebook.cells.length, 'notebook: one unit per cell, old cells view unchanged');
check(java.cells.length === 1 && java.units.length > 1, 'java: old view is one cell, new view is several line chunks');
check(java.units.every((unit) => /^lines \d+-\d+$/.test(unit.locator)), 'java: every unit has a line range');
check(markdown.units.some((unit) => unit.locator.includes('Collisions')), 'markdown: split at headings');

// Topic map
const files = [notebook];
const topicMapPrompt = buildTopicMapPrompt(files);
check(!/notebook structure analyzer|Range Cell/.test(topicMapPrompt), 'topic map prompt has no notebook-only wording');
check(topicMapPrompt.includes('[File 1, unit 4, cell 4] (code)'), 'topic map prompt labels units with file, unit, and location');
check(!topicMapPrompt.includes('Gas Giant  1096'), 'topic map prompt leaves out saved outputs (like ContentGen)');
check(buildTopicMapPrompt([java]).includes('Java source file'), 'java gets the Java file-type note');
check(buildStructurePrompt([java]) === null, 'for comparison: the original structure prompt skips a single .java file');

const fakeTopicMap = JSON.stringify({
  title: 'Lecture 9: Grouping and Plotting',
  topics: [
    { id: 1, topic: 'Agenda', sources: [{ file: 1, start: 1, end: 2 }], concepts: [], functions: [], datasets: [] },
    { id: 2, topic: 'Loading data', sources: [{ file: 1, start: 3, end: 4 }], concepts: ['reading CSV files'], functions: ['bpd.read_csv'], datasets: ['exo'] },
    { id: 3, topic: 'Grouping', sources: [{ file: 1, start: 5, end: 7 }], concepts: ['aggregation', 'groupby'], functions: ['groupby', 'mean', 'count'], datasets: ['exo', 'types'] },
    { id: 4, topic: 'Scatter plots', sources: [{ file: 1, start: 8, end: 9 }], concepts: ['relationship between two variables'], functions: ['plot'], datasets: ['exo'] },
    { id: 5, topic: 'Line plots', sources: [{ file: 1, start: 10, end: 11 }], concepts: ['trends over time'], functions: ['plot', 'median'], datasets: ['exo'] },
    { id: 6, topic: 'Bar charts', sources: [{ file: 1, start: 12, end: 99 }], concepts: ['comparing categories'], functions: ['plot'], datasets: ['types'] },
  ],
});
const topicMap = parseTopicMap(fakeTopicMap, files);
check(topicMap.topics[5].sources[0].end === notebook.units.length, 'a range past the end of the file is clamped');
topicMap.topics.forEach((topic) => console.log(`  ${topic.topic}: ${describeSources(topic, files)}`));

// The two question prompts
const contentgen = buildQuestionPrompt({ baseline: 'contentgen', files, topicMap, count: 10, request: '' });
const revised = buildQuestionPrompt({ baseline: 'revised', files, topicMap, count: 10, request: '' });

const instructions = (prompt) => prompt.slice(prompt.indexOf('2. Generate a new code example'), prompt.indexOf('# Material Details'));
check(instructions(contentgen) === instructions(revised), 'both baselines share the same instructions, batch section, and response format');
check(!/Jupyter notebook lecture|notebook_content|numpy has been imported/.test(contentgen), 'question prompt has no notebook-only wording');
check(contentgen.includes('Material content: [') && contentgen.includes('Material structure: {'), 'contentgen baseline sends the whole material and the structure JSON');
check(!revised.includes('Material content:') && revised.includes('## Topic: Grouping'), 'revised baseline sends topic summaries instead of the whole material');
check(revised.includes('Taught in: lecture.ipynb: cell 5 to cell 7'), 'revised topic summaries say where each topic is taught');
check(revised.includes("types = exo.groupby('Type').mean()"), 'revised excerpts include the topic units and outputs');
check(buildQuestionPrompt({ baseline: 'revised', files: [java], topicMap: parseTopicMap(JSON.stringify({ title: 'Heap', topics: [{ id: 1, topic: 'Heap', sources: [{ file: 1, start: 1, end: 2 }], concepts: ['heap'], functions: ['add'], datasets: [] }] }), [java]), count: 3, request: '' }).includes('```java'), 'java material asks for java code in answers');

const original = originalQuestionPrompt({ request: '', files, structure: fakeTopicMap, count: 10 });
console.log(`\nPrompt sizes (characters): topic map ${topicMapPrompt.length}, contentgen baseline ${contentgen.length}, revised baseline ${revised.length}, original tool ${original.length}`);

const fakeResponse = JSON.stringify({
  questions: [
    { topic: 'Grouping', title: 'Count by detection', summary: "Question: Using `exo`, count planets per `Detection`.\n\nAnswer:\n```python\nexo.groupby('Detection').count()\n```" },
    { topic: 'Made-up topic', title: 'Odd', summary: 'Question: ?\n\nAnswer:\n```python\nexo\n```' },
  ],
});
const questions = parseQuestions(fakeResponse, { topicMap, files });
check(questions[0].source.includes('cell 5') && questions[0].answer.includes('count()'), 'parsed questions carry topic location, question, and answer');
check(questions[1].source === '(topic not in the topic map)', 'a topic name not in the map is flagged');

// DC: brainstorm prompt and convergent block
const brainstorm = buildBrainstormPrompt({ files, topicMap, count: 10 });
check(brainstorm.includes('Ignore the required programming concepts'), 'DC brainstorm keeps the CreativeDC divergent wording');
check(brainstorm.includes("exo = bpd.read_csv('data/exoplanets.csv')"), 'DC brainstorm sees the units that create the datasets');
check(!brainstorm.includes("types.plot(kind='barh'"), 'DC brainstorm does not see the lecture code examples');
check(!/You are a .*(professor|teacher)|Bloom/i.test(brainstorm), 'DC brainstorm has no role or Bloom content');

const ideas = [
  { id: 1, topic: 'Grouping', idea: 'Which detection method finds the heaviest planets?' },
  { id: 2, topic: 'grouping', idea: 'Do planet types differ by decade?' },
  { id: 3, topic: 'Scatter plots', idea: 'Do far planets look bigger?' },
];
const list = ideaList(ideas, topicMap);
check(list.includes('Grouping:\n  1.') && list.includes('  2. Do planet types'), 'ideas are grouped under their topic (topic name case ignored)');
const dcPrompt = buildQuestionPrompt({
  baseline: 'revised', files, topicMap, count: 10, request: '',
  addOn: `# Brainstormed Ideas\n${list}`,
  extraFields: { ideaId: { schema: { type: 'integer' }, example: '<id>' } },
});
check(dcPrompt.startsWith(revised.slice(0, revised.indexOf('# Response Format'))), 'DC prompt is the revised prompt with the ideas added before the response format');
check(dcPrompt.includes('"ideaId": <id>'), 'DC response format asks for ideaId');

// Roles: only the opening changes
check(revised.includes('You are an educational content generator analyzing course material (lecture.ipynb, a Jupyter notebook)'), 'baselines keep ContentGen\'s opening line');
check(Object.keys(ROLES).join() === 'professor,researcher,ta,peer', 'roles are professor, researcher, TA, peer');
const afterOpening = (prompt) => prompt.slice(prompt.indexOf('# Context'));
for (const [id, role] of Object.entries(ROLES)) {
  const rolePrompt = buildQuestionPrompt({ baseline: 'revised', files, topicMap, count: 10, request: '', role });
  const opening = revised.split('# Context')[0].trim();
  const ok = rolePrompt.startsWith(revised.slice(0, revised.indexOf(opening) + opening.length))
    && rolePrompt.includes(`Write these questions from the perspective of ${role.perspective}`)
    && (rolePrompt.match(/You are /g) ?? []).length === (revised.match(/You are /g) ?? []).length
    && afterOpening(rolePrompt) === afterOpening(revised);
  check(ok, `role ${id}: ContentGen opening kept, one role block added after it, rest word for word`);
}

// Bloom's: preset levels, multiples of 6
const bloomsBlock = buildBloomsBlock(12);
check(bloomsBlock.includes('write exactly 2 questions for each of the six levels') && bloomsBlock.includes('12 questions in total'), "Bloom's: 12 questions = 2 per level");
check(BLOOM_LEVELS.every((level) => bloomsBlock.includes(`- ${level}:`)), "Bloom's: all six level guidelines are in the block");
let rejected = false;
try { buildBloomsBlock(10); } catch { rejected = true; }
check(rejected, "Bloom's: a count that isn't a multiple of 6 is rejected");
check(!/advanced educational|rigorous practice|scaffolding|perspective of|Brainstormed/i.test(bloomsBlock), "Bloom's block has no role, DC, or removed-line wording");
const bloomsPrompt = buildQuestionPrompt({ baseline: 'revised', files, topicMap, count: 12, request: '', addOn: bloomsBlock,
  extraFields: { bloomLevel: { schema: { type: 'string' }, example: '"Remember"' } } });
const revised12 = buildQuestionPrompt({ baseline: 'revised', files, topicMap, count: 12, request: '' });
check(bloomsPrompt.startsWith(revised12.slice(0, revised12.indexOf('# Response Format')).trimEnd()), "Bloom's prompt is the revised prompt with the level block added before the response format");

if (print) {
  console.log("\n===== BLOOM'S BLOCK (12 questions) =====\n", bloomsBlock);
  console.log('\n===== ROLE (TA) QUESTION PROMPT, OPENING =====\n',
    buildQuestionPrompt({ baseline: 'revised', files, topicMap, count: 10, request: '', role: ROLES.ta }).split('# Context')[0]);
  console.log('\n===== DC BRAINSTORM PROMPT =====\n', brainstorm);
  console.log('\n===== TOPIC MAP PROMPT =====\n', topicMapPrompt);
  console.log('\n===== CONTENTGEN BASELINE QUESTION PROMPT =====\n', contentgen);
  console.log('\n===== REVISED BASELINE QUESTION PROMPT =====\n', revised);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
