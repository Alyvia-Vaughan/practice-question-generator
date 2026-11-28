
// Main page. Connects the file reader, the topic map, the conditions
// (baselines and strategies, strategies.js), and the model providers.
// Every condition uses the same topic map (topic_map.js), made once when files
// are uploaded, and the same question prompt (question_prompts.js).
// Started as a copy of the original prototype's app (prototypes/js/app.js).
 
import { PROVIDERS } from './providers.js';
import { readCourseFile } from './files.js';
import { estimateCost, priceLabel } from './pricing.js';
import { TOPIC_MAP_SCHEMA, buildTopicMapPrompt, describeSources, parseTopicMap, uncoveredUnits } from './topic_map.js';
import { CONDITIONS } from './strategies.js';
import { assignBlindIds, batchUsage, batchesDocument, exportPrefix, fileNamesOf, keyCsv, questionsDocument } from './export.js';
 
const element = (id) => document.getElementById(id);
 
const ui = {
  thread: element('thread'),
  emptyState: element('empty-state'),
  composer: element('composer'),
  prompt: element('prompt-input'),
  count: element('question-count'),
  strategy: element('strategy-select'),
  generate: element('generate-button'),
  model: element('model-select'),
  remember: element('remember-keys'),
  forget: element('forget-keys'),
  dropzone: element('dropzone'),
  fileInput: element('file-input'),
  fileList: element('file-list'),
  gradingStatus: element('grading-status'),
  gradingList: element('grading-list'),
  gradingExport: element('grading-export'),
  gradingClear: element('grading-clear'),
  fileError: element('file-error'),
};
 
const state = {
  files: [],
  // { model, summary } for the current files. Cleared when files change.
  summary: null,
  summaryRun: null,
  models: Object.fromEntries(
    Object.entries(PROVIDERS).map(([id, provider]) => [id, [...provider.defaultModels]])
  ),
  busy: false,
};
 
// Storage can be blocked in private windows, and even reading window.localStorage
// can throw, so every access happens inside a try block.
function storageGet(area, name) {
  try {
    return window[area].getItem(name);
  } catch {
    return null;
  }
}
 
function storageSet(area, name, value) {
  try {
    window[area].setItem(name, value);
  } catch {
    // The page still works. The value just won't be remembered.
  }
}
 
function storageRemove(area, name) {
  try {
    window[area].removeItem(name);
  } catch {
    // Nothing to remove.
  }
}
 
// Usage tracking. Every model call goes through callModel, which records the
// token counts the provider sends back with each response, so no extra API
// calls are needed. The log lives in sessionStorage: it survives a page
// refresh and clears when the tab closes (or when Reset is clicked).
//
// Cost is estimated per call from that call's own model and price (see
// pricing.js), then summed, so a session that mixes Gemini and OpenAI calls
// adds up correctly.
const USAGE_KEY = 'pqg.usage';
 
const tokenUi = {
  total: element('token-total'),
  lastTotal: element('token-last-total'),
  requests: element('token-requests'),
  cost: element('token-cost'),
  note: element('token-note'),
  copy: element('token-copy'),
  reset: element('token-reset'),
};
 
function loadUsageLog() {
  try {
    return JSON.parse(storageGet('sessionStorage', USAGE_KEY)) ?? [];
  } catch {
    return [];
  }
}
 
const usageLog = loadUsageLog();
let lastRequest = null;
 
const formatCount = (n) => Number(n || 0).toLocaleString();
 
// Small costs need more decimal places to show anything at all.
function formatCost(dollars) {
  if (dollars === 0) return '$0.00';
  if (dollars < 0.01) return `$${dollars.toFixed(4)}`;
  return `$${dollars.toFixed(2)}`;
}
 
// Providers report total separately. If one leaves it out, add up the parts.
function normalizeUsage(usage = {}) {
  const input = usage.input ?? 0;
  const output = usage.output ?? 0;
  const thinking = usage.thinking ?? 0;
  return { input, output, thinking, total: usage.total ?? input + output + thinking };
}
 
function recordUsage(entry) {
  usageLog.push(entry);
  storageSet('sessionStorage', USAGE_KEY, JSON.stringify(usageLog));
  console.table([entry]);
  renderUsage();
}
 
function renderUsage() {
  const total = usageLog.reduce((sum, row) => sum + (row.total || 0), 0);
  const cost = usageLog.reduce((sum, row) => sum + (row.cost ?? 0), 0);
  const unpriced = [...new Set(usageLog.filter((row) => row.cost == null).map((row) => row.model))];
 
  tokenUi.total.textContent = formatCount(total);
  tokenUi.requests.textContent = formatCount(usageLog.length);
  tokenUi.cost.textContent = unpriced.length ? `${formatCost(cost)}+` : formatCost(cost);
  tokenUi.lastTotal.textContent = formatCount(lastRequest?.total ?? 0);
 
  const notes = [];
  if (lastRequest) {
    const parts = lastRequest.calls.map((call) => `${call.step} ${formatCount(call.total)}`);
    if (lastRequest.cachedSummary) parts.unshift('topic map cached');
    if (parts.length) notes.push(`Last message: ${parts.join(', ')}.`);
  }
  notes.push(
    unpriced.length
      ? `No price on file for ${unpriced.join(', ')}, so the cost leaves those calls out.`
      : 'Cost is estimated from paid-tier prices.'
  );
  tokenUi.note.textContent = notes.join(' ');
}
 
// Wraps a provider call and records its usage and estimated cost. `step` names
// the stage (for example "structure" or "questions") so strategies with
// several calls can be compared call by call. `tracker` collects the calls
// made for one message.
async function callModel({ provider, key, model, prompt, schema, step, tracker, strategy = '' }) {
  const result = await PROVIDERS[provider].generate({ key, model, prompt, schema });
  const usage = normalizeUsage(result.usage);
  const entry = {
    time: new Date().toISOString(),
    request: tracker?.id ?? '',
    provider,
    model,
    strategy,
    step,
    questions: tracker?.count ?? '',
    ...usage,
    cost: estimateCost(model, usage),
  };
  tracker?.calls.push(entry);
  recordUsage(entry);
  return result;
}
 
function usageCsv() {
  const columns = ['time', 'request', 'provider', 'model', 'strategy', 'step', 'questions', 'input', 'output', 'thinking', 'total', 'cost'];
  const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [columns.join(','), ...usageLog.map((row) => columns.map((c) => escape(row[c])).join(','))].join('\n');
}
 
async function copyUsageLog() {
  try {
    await navigator.clipboard.writeText(usageCsv());
    tokenUi.copy.textContent = 'Copied';
  } catch {
    console.log(usageCsv());
    tokenUi.copy.textContent = 'Printed to console';
  }
  setTimeout(() => (tokenUi.copy.textContent = 'Copy log'), 1500);
}
 
function resetUsage() {
  usageLog.length = 0;
  lastRequest = null;
  storageRemove('sessionStorage', USAGE_KEY);
  renderUsage();
}
 
const keyName = (provider) => `pqg.key.${provider}`;
const keyInput = (provider) => element(`key-${provider}`);
const keyStatus = (provider) => element(`status-${provider}`);
const getKey = (provider) => keyInput(provider).value.trim();
 
function storeKey(provider) {
  storageRemove('sessionStorage', keyName(provider));
  storageRemove('localStorage', keyName(provider));
  const key = getKey(provider);
  if (key) storageSet(ui.remember.checked ? 'localStorage' : 'sessionStorage', keyName(provider), key);
}
 
function setStatus(provider, message, isError = false) {
  const status = keyStatus(provider);
  status.textContent = message;
  status.classList.toggle('is-error', isError);
}
 
function renderModels() {
  const previous = ui.model.value || storageGet('localStorage', 'pqg.model');
  ui.model.replaceChildren();
 
  for (const [id, provider] of Object.entries(PROVIDERS)) {
    const group = document.createElement('optgroup');
    group.label = provider.label;
    for (const model of state.models[id]) {
      group.append(new Option(`${model} (${priceLabel(model)})`, `${id}::${model}`));
    }
    ui.model.append(group);
  }
 
  const exists = [...ui.model.options].some((option) => option.value === previous);
  if (exists) ui.model.value = previous;
}
 
// Uses the list endpoint to check a key, since listing models costs no tokens.
// Keys are not format-checked here because providers change their key formats.
async function checkKey(provider) {
  const key = getKey(provider);
  if (!key) {
    setStatus(provider, 'Not added');
    return;
  }
 
  setStatus(provider, 'Checking key');
  try {
    const models = await PROVIDERS[provider].listModels(key);
    if (getKey(provider) !== key) return;
 
    if (models.length) {
      const defaults = PROVIDERS[provider].defaultModels.filter((model) => models.includes(model));
      state.models[provider] = [...defaults, ...models.filter((model) => !defaults.includes(model))];
      renderModels();
    }
    setStatus(provider, `Key works, ${state.models[provider].length} models available`);
  } catch (error) {
    if (getKey(provider) === key) setStatus(provider, error.message, true);
  }
}
 
function selectedModel() {
  const [provider, ...rest] = ui.model.value.split('::');
  return { provider, model: rest.join('::') };
}
 
function renderFiles() {
  ui.fileList.replaceChildren(
    ...state.files.map((file) => {
      const item = document.createElement('li');
 
      const name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = file.name;
 
      const detail = document.createElement('small');
      detail.textContent = file.detail;
 
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'quiet-button';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${file.name}`);
      remove.addEventListener('click', () => {
        state.files = state.files.filter((other) => other !== file);
        clearSummary();
        renderFiles();
      });
 
      item.append(name, detail);
      if (file.warning) {
        const warning = document.createElement('small');
        warning.className = 'file-warning';
        warning.textContent = file.warning;
        item.append(warning);
      }
      item.append(remove);
      return item;
    })
  );
}
 
function clearSummary() {
  state.summary = null;
  state.summaryRun = null;
  renderSummary();
}

// Shows what the summary found, so you can check topics and locations before
// generating. Built with textContent only, like the rest of the page.
function renderSummary(status = '') {
  let panel = document.getElementById('summary-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.id = 'summary-panel';
    panel.className = 'summary-panel';
    ui.fileList.after(panel);
  }
  panel.replaceChildren();

  if (status) {
    const note = document.createElement('small');
    note.textContent = status;
    panel.append(note);
  }
  if (!state.summary) return;

  const { summary, model } = state.summary;
  const details = document.createElement('details');
  const label = document.createElement('summary');
  label.textContent = `Topic map: ${summary.topics.length} topics (${model})`;
  details.append(label);

  // One entry per topic: its name, where it is taught (what the revised
  // baseline sends as the excerpt), and what the topic map found in it.
  const list = document.createElement('ol');
  for (const topic of summary.topics) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'topic-name';
    name.textContent = topic.topic;
    const where = document.createElement('span');
    where.textContent = `${describeSources(topic, state.files) || 'no location'}. ` +
      `${topic.concepts.length} concepts, ${topic.functions.length} functions; datasets: ${topic.datasets.join(', ') || 'none'}`;
    item.append(name, where);
    list.append(item);
  }

  const raw = document.createElement('details');
  const rawLabel = document.createElement('summary');
  rawLabel.textContent = 'Raw topic map JSON';
  raw.append(rawLabel, codeBlock(JSON.stringify(summary, null, 2)));
  const gaps = uncoveredUnits(summary, state.files);
  const gapNote = document.createElement('p');
  gapNote.textContent = gaps.length
    ? `Not in any topic (the revised baseline never sends these): ${gaps.join('; ')}`
    : 'Every part of the files is in a topic.';
  details.append(list, gapNote, raw);
  panel.append(details);
}

// Runs the summary once per set of files and model, and reuses it. Called when
// files are added (if a key is ready) and again before generating if needed.
async function getSummary({ provider, key, model, tracker }) {
  if (state.summary?.model === model) {
    if (tracker) tracker.cachedSummary = true;
    return state.summary.summary;
  }
  if (state.summaryRun?.model === model) return state.summaryRun.promise;

  const files = state.files;
  const promise = (async () => {
    renderSummary('Making the topic map');
    const result = await callModel({
      provider, key, model, prompt: buildTopicMapPrompt(files), schema: TOPIC_MAP_SCHEMA, step: 'topic map', tracker,
      strategy: tracker?.strategy ?? '',
    });
    const summary = parseTopicMap(result.text, files);
    if (state.files === files) {
      state.summary = { model, summary };
      renderSummary();
    }
    return summary;
  })();

  state.summaryRun = { model, promise };
  try {
    return await promise;
  } catch (error) {
    renderSummary(`Topic map failed: ${error.message}`);
    throw error;
  } finally {
    if (state.summaryRun?.promise === promise) state.summaryRun = null;
  }
}

// Starts the summary right after upload, so it's ready when you generate.
function summarizeOnUpload() {
  if (state.files.length === 0) return;
  const { provider, model } = selectedModel();
  const key = getKey(provider);
  if (!key) {
    renderSummary('The topic map will be made when you add a key and generate.');
    return;
  }
  const tracker = { id: Date.now().toString(36), count: '', calls: [] };
  getSummary({ provider, key, model, tracker }).catch(() => {});
}

async function addFiles(fileList) {
  const problems = [];
 
  for (const file of fileList) {
    try {
      const parsed = await readCourseFile(file);
      state.files = state.files.filter((other) => other.name !== parsed.name);
      state.files.push(parsed);
      clearSummary();
    } catch (error) {
      problems.push(`${file.name}: ${error.message}`);
    }
  }
 
  ui.fileError.textContent = problems.join(' ');
  ui.fileError.hidden = problems.length === 0;
  renderFiles();
  summarizeOnUpload();
}
 
// Model output and course files are untrusted, so text is only ever added with
// textContent and never as HTML.
function appendInline(parent, text) {
  text.split(/(`[^`\n]+`)/g).forEach((piece) => {
    if (piece.length > 2 && piece.startsWith('`') && piece.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = piece.slice(1, -1);
      parent.append(code);
    } else if (piece) {
      parent.append(document.createTextNode(piece));
    }
  });
}
 
function codeBlock(text) {
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.textContent = text.replace(/\n$/, '');
  pre.append(code);
  return pre;
}
 
function richText(text) {
  const container = document.createElement('div');
  container.className = 'rich';
 
  text.split(/(```[^\n]*\n[\s\S]*?```)/g).forEach((piece) => {
    const fence = piece.match(/^```[^\n]*\n([\s\S]*?)```$/);
    if (fence) {
      container.append(codeBlock(fence[1]));
      return;
    }
    piece.split(/\n{2,}/).forEach((paragraph) => {
      if (!paragraph.trim()) return;
      const p = document.createElement('p');
      appendInline(p, paragraph.trim());
      container.append(p);
    });
  });
 
  return container;
}
 
function renderQuestion(question) {
  const item = document.createElement('li');
  item.className = 'question';
 
  const label = document.createElement('p');
  label.className = 'question-type';
  label.textContent = question.title || 'Question';

  const meta = document.createElement('p');
  meta.className = 'sheet-source';
  meta.textContent = `Topic: ${question.topic} | ${question.source}`;
  item.append(label, meta);
  // Bloom's questions show their target level.
  if (question.bloomLevel) {
    const level = document.createElement('p');
    level.className = 'sheet-source';
    level.textContent = `Target Bloom's level: ${question.bloomLevel}`;
    item.append(level);
  }
  // DC questions show the brainstormed idea they used.
  if (question.ideaId !== undefined) {
    const idea = document.createElement('p');
    idea.className = 'sheet-source';
    idea.textContent = question.idea ? `Idea ${question.ideaId}: ${question.idea}` : 'Idea: none used';
    item.append(idea);
  }
  item.append(richText(question.question ?? ''));
 
  const answer = document.createElement('div');
  answer.className = 'answer';
 
  const answerHeading = document.createElement('p');
  answerHeading.className = 'answer-heading';
  answerHeading.textContent = 'Answer';
  answer.append(answerHeading, richText(question.answer ?? ''));
 
  item.append(answer);
  return item;
}
 
function renderBatch(questions, { model, fileNames, record }) {
  const sheet = document.createElement('article');
  sheet.className = 'sheet';
 
  const heading = document.createElement('h2');
  heading.textContent = `Practice questions (${CONDITIONS[record.condition].label})`;
 
  const source = document.createElement('p');
  source.className = 'sheet-source';
  source.textContent = fileNames.length
    ? `Made with ${model} from ${fileNames.join(', ')}`
    : `Made with ${model}`;
  // Bloom's: how many questions the model wrote per target level.
  if (record.levelCounts) {
    source.textContent += `. Questions per target level: ${Object.entries(record.levelCounts)
      .map(([level, n]) => `${level} ${n}`).join(', ')}`;
  }
 
  const list = document.createElement('ol');
  list.className = 'questions';
  list.append(...questions.map(renderQuestion));
 
  // The full record (settings, plan, questions) for checking or saving.
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'quiet-button';
  copy.textContent = 'Copy JSON';
  copy.addEventListener('click', async () => {
    const json = JSON.stringify(record, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      copy.textContent = 'Copied';
    } catch {
      console.log(json);
      copy.textContent = 'Printed to console';
    }
    setTimeout(() => (copy.textContent = 'Copy JSON'), 1500);
  });

  sheet.append(heading, source, list, copy);
  return sheet;
}
 
function addToThread(node) {
  ui.emptyState.hidden = true;
  ui.thread.append(node);
  node.scrollIntoView({ block: 'start' });
}
 
function requestNote(text) {
  const note = document.createElement('p');
  note.className = 'request';
  note.textContent = text;
  return note;
}
 
function errorNote(message) {
  const note = document.createElement('p');
  note.className = 'request-error';
  note.setAttribute('role', 'alert');
  note.textContent = message;
  return note;
}
 
function setBusy(busy, message = 'Generating') {
  state.busy = busy;
  ui.generate.disabled = busy;
  ui.generate.textContent = busy ? message : 'Generate questions';
}
 
async function generate(event) {
  event.preventDefault();
  if (state.busy) return;
 
  const request = ui.prompt.value.trim();
  if (!request && state.files.length === 0) {
    addToThread(errorNote('Add a course file or describe the questions you want.'));
    return;
  }
 
  const { provider, model } = selectedModel();
  const key = getKey(provider);
  if (!key) {
    addToThread(errorNote(`Add your ${PROVIDERS[provider].label} key to use ${model}.`));
    keyInput(provider).focus();
    return;
  }
 
  const count = Number(ui.count.value) || 12;
  const fileNames = state.files.map((file) => file.name);
 
  setBusy(true, 'Reading course files');
  addToThread(requestNote(request || `Generate ${count} questions from the course files`));
 
  // Collects every call made for this request so the token box can show the
  // request's own cost next to the session total.
  const tracker = { id: Date.now().toString(36), count, calls: [], cachedSummary: false };
 
  try {
    if (state.files.length === 0) throw new Error('Add a course file first, so the topic map can be made.');
    const files = state.files;
    const condition = ui.strategy.value;
    tracker.strategy = condition;
    const topicMap = await getSummary({ provider, key, model, tracker });
 
    setBusy(true, 'Generating');
 
    const call = ({ prompt, schema, step }) =>
      callModel({ provider, key, model, prompt, schema, step, tracker, strategy: condition });
    const { questions, ideas, levelCounts } = await CONDITIONS[condition].run({ files, topicMap, count, request, call });
    const record = {
      request: tracker.id, time: new Date().toISOString(), condition, provider, model, count, fileNames,
      userRequest: request, topicMap, ...(ideas ? { ideas } : {}), ...(levelCounts ? { levelCounts } : {}), questions,
    };
    console.log('Batch', record);
    saveBatch(record, tracker);
    addToThread(renderBatch(questions, { model, fileNames, record }));
    ui.prompt.value = '';
  } catch (error) {
    addToThread(errorNote(error.message));
  } finally {
    if (tracker.calls.length) {
      tracker.total = tracker.calls.reduce((total, call) => total + call.total, 0);
      lastRequest = tracker;
      renderUsage();
    }
    setBusy(false);
  }
}
 
// ---------- Saved batches and export for grading (export.js) ----------
//
// Every generated batch is saved in localStorage, so a page refresh doesn't
// lose it. "Export for grading" downloads the blind grading documents and the
// key for all saved batches; "Clear saved batches" starts over (one export per
// course file).

const SAVED_KEY = 'pqg.savedBatches';

function loadSaved() {
  try {
    return JSON.parse(storageGet('localStorage', SAVED_KEY) ?? '[]');
  } catch {
    return [];
  }
}

let savedBatches = loadSaved();

function persistSaved() {
  storageSet('localStorage', SAVED_KEY, JSON.stringify(savedBatches));
}

function saveBatch(record, tracker) {
  savedBatches.push({
    request: record.request,
    time: record.time,
    condition: record.condition,
    conditionLabel: CONDITIONS[record.condition].label,
    provider: record.provider,
    model: record.model,
    count: record.count,
    fileNames: record.fileNames,
    userRequest: record.userRequest,
    ...(record.levelCounts ? { levelCounts: record.levelCounts } : {}),
    usage: batchUsage(tracker.calls),
    questions: record.questions.map(({ title, topic, source, question, answer, bloomLevel, ideaId, idea }) => ({
      title, topic, source, question, answer,
      ...(bloomLevel !== undefined ? { bloomLevel } : {}),
      ...(ideaId !== undefined ? { ideaId, idea } : {}),
    })),
  });
  persistSaved();
  renderSaved();
}

function renderSaved() {
  const questionCount = savedBatches.reduce((total, batch) => total + batch.questions.length, 0);
  const files = fileNamesOf(savedBatches);
  ui.gradingStatus.textContent = savedBatches.length
    ? `${savedBatches.length} ${savedBatches.length === 1 ? 'batch' : 'batches'}, ${questionCount} questions, from ${files.join(', ')}`
    : 'No batches saved yet.';
  ui.gradingList.replaceChildren(
    ...savedBatches.map((batch) => {
      const item = document.createElement('li');
      const short = batch.questions.length < batch.count ? ` (asked for ${batch.count})` : '';
      item.textContent = `${batch.conditionLabel}: ${batch.questions.length} questions${short}`;
      return item;
    })
  );
  ui.gradingExport.disabled = savedBatches.length === 0;
  ui.gradingClear.disabled = savedBatches.length === 0;
}

function download(name, text, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function exportForGrading() {
  if (savedBatches.length === 0) return;
  const rows = assignBlindIds(savedBatches);
  const renderMarkdown = (text) => richText(text).outerHTML;
  const prefix = exportPrefix(savedBatches);
  download(`${prefix}_questions_for_grading.html`, questionsDocument(savedBatches, rows, renderMarkdown), 'text/html');
  download(`${prefix}_batches_for_grading.html`, batchesDocument(savedBatches, rows, renderMarkdown), 'text/html');
  // The BOM lets Excel open the CSV as UTF-8.
  download(`${prefix}_grading_key.csv`, `\uFEFF${keyCsv(rows)}`, 'text/csv');
}

function clearSaved() {
  if (!window.confirm('Clear all saved batches? Export first if you still need them.')) return;
  savedBatches = [];
  persistSaved();
  renderSaved();
}

function renderStrategies() {
  ui.strategy.replaceChildren(
    ...Object.entries(CONDITIONS).map(([id, condition]) => new Option(condition.label, id))
  );
  const saved = storageGet('localStorage', 'pqg.strategy');
  if (saved in CONDITIONS) ui.strategy.value = saved;
  ui.strategy.addEventListener('change', () => storageSet('localStorage', 'pqg.strategy', ui.strategy.value));
}

function restoreSettings() {
  ui.remember.checked = storageGet('localStorage', 'pqg.remember') === 'true';
 
  for (const provider of Object.keys(PROVIDERS)) {
    const saved = storageGet('sessionStorage', keyName(provider)) ?? storageGet('localStorage', keyName(provider));
    if (saved) {
      keyInput(provider).value = saved;
      checkKey(provider);
    }
  }
}
 
function connectEvents() {
  for (const provider of Object.keys(PROVIDERS)) {
    keyInput(provider).addEventListener('change', () => {
      storeKey(provider);
      checkKey(provider);
    });
  }
 
  ui.remember.addEventListener('change', () => {
    storageSet('localStorage', 'pqg.remember', String(ui.remember.checked));
    Object.keys(PROVIDERS).forEach(storeKey);
  });
 
  ui.forget.addEventListener('click', () => {
    for (const provider of Object.keys(PROVIDERS)) {
      keyInput(provider).value = '';
      storeKey(provider);
      setStatus(provider, 'Not added');
    }
  });
 
  ui.model.addEventListener('change', () => storageSet('localStorage', 'pqg.model', ui.model.value));
 
  ui.fileInput.addEventListener('change', async () => {
    await addFiles([...ui.fileInput.files]);
    ui.fileInput.value = '';
  });
 
  ui.dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    ui.dropzone.classList.add('is-over');
  });
  ui.dropzone.addEventListener('dragleave', () => ui.dropzone.classList.remove('is-over'));
  ui.dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    ui.dropzone.classList.remove('is-over');
    addFiles([...event.dataTransfer.files]);
  });
 
  tokenUi.copy.addEventListener('click', copyUsageLog);
  tokenUi.reset.addEventListener('click', resetUsage);
 
  ui.composer.addEventListener('submit', generate);
  ui.prompt.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      ui.composer.requestSubmit();
    }
  });
}
 
ui.gradingExport.addEventListener('click', exportForGrading);
ui.gradingClear.addEventListener('click', clearSaved);

renderModels();
renderSaved();
renderStrategies();
restoreSettings();
connectEvents();
renderUsage();
 