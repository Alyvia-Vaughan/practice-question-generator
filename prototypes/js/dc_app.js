// Copy of app.js for testing the Structured + divergent-convergent (DC)
// strategy next to the structured baseline. app.js is unchanged. Differences:
// the strategy menu, the DC flow in generate(), the brainstormed ideas shown
// under each DC batch, and the strategy column in the usage log.

import { PROVIDERS } from '../../js/providers.js';
import { readCourseFile } from '../../js/files.js';
import { estimateCost, priceLabel } from '../../js/pricing.js';
import { QUESTION_SCHEMA, buildQuestionPrompt, buildStructurePrompt, parseBatch } from './prompts.js';
import {
  DC_QUESTION_SCHEMA, IDEA_SCHEMA, buildBrainstormPrompt, buildDcQuestionPrompt, parseDcBatch, parseIdeas,
} from './dc_prompts.js';

const element = (id) => document.getElementById(id);

const ui = {
  thread: element('thread'),
  emptyState: element('empty-state'),
  composer: element('composer'),
  prompt: element('prompt-input'),
  count: element('question-count'),
  generate: element('generate-button'),
  model: element('model-select'),
  remember: element('remember-keys'),
  forget: element('forget-keys'),
  dropzone: element('dropzone'),
  fileInput: element('file-input'),
  fileList: element('file-list'),
  fileError: element('file-error'),
  strategy: element('strategy-select'),
};

const state = {
  files: [],
  structure: null,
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
    if (lastRequest.cachedStructure) parts.unshift('structure cached');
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
async function callModel({ provider, key, model, prompt, schema, step, tracker }) {
  const result = await PROVIDERS[provider].generate({ key, model, prompt, schema });
  const usage = normalizeUsage(result.usage);
  const entry = {
    time: new Date().toISOString(),
    request: tracker?.id ?? '',
    provider,
    model,
    strategy: tracker?.strategy ?? '',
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
        state.structure = null;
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

async function addFiles(fileList) {
  const problems = [];

  for (const file of fileList) {
    try {
      const parsed = await readCourseFile(file);
      state.files = state.files.filter((other) => other.name !== parsed.name);
      state.files.push(parsed);
      state.structure = null;
    } catch (error) {
      problems.push(`${file.name}: ${error.message}`);
    }
  }

  ui.fileError.textContent = problems.join(' ');
  ui.fileError.hidden = problems.length === 0;
  renderFiles();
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
  item.append(label, richText(question.question ?? ''));

  const answer = document.createElement('div');
  answer.className = 'answer';

  const answerHeading = document.createElement('p');
  answerHeading.className = 'answer-heading';
  answerHeading.textContent = 'Answer';
  answer.append(answerHeading, richText(question.answer ?? ''));

  item.append(answer);
  return item;
}

function renderBatch(questions, { model, fileNames, strategyLabel, ideas }) {
  const sheet = document.createElement('article');
  sheet.className = 'sheet';

  const heading = document.createElement('h2');
  heading.textContent = strategyLabel ? `Practice questions (${strategyLabel})` : 'Practice questions';

  const source = document.createElement('p');
  source.className = 'sheet-source';
  source.textContent = fileNames.length
    ? `Made with ${model} from ${fileNames.join(', ')}`
    : `Made with ${model}`;

  const list = document.createElement('ol');
  list.className = 'questions';
  list.append(...questions.map(renderQuestion));

  sheet.append(heading, source, list);
  if (ideas) sheet.append(renderIdeas(ideas, questions));
  return sheet;
}

// Shows every brainstormed idea under a DC batch, marking the ones the model
// used, so you can check which ideas it picked and whether it favored the
// start of the list.
function renderIdeas(ideas, questions) {
  const used = new Set(questions.map((question) => question.ideaId));
  const details = document.createElement('details');
  details.className = 'ideas';

  const summary = document.createElement('summary');
  summary.textContent = `Brainstormed ideas (${ideas.length}, ${used.size} used)`;

  const list = document.createElement('ol');
  for (const idea of ideas) {
    const item = document.createElement('li');
    item.value = idea.id;
    item.textContent = `${used.has(idea.id) ? '[used] ' : ''}${idea.topic} / ${idea.dataset}: ${idea.idea}`;
    if (used.has(idea.id)) item.className = 'idea-used';
    list.append(item);
  }

  details.append(summary, list);
  return details;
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

// Stage 1 of the structured prompt. Like ContentGen, this runs once for a set of
// files and is reused. It runs again if the model changes, so comparisons between
// models stay separate.
async function getStructure({ provider, key, model, tracker }) {
  if (state.structure?.model === model) {
    tracker.cachedStructure = true;
    return state.structure.text;
  }

  const prompt = buildStructurePrompt(state.files);
  const text = prompt
    ? (await callModel({ provider, key, model, prompt, step: 'structure', tracker })).text
    : 'None';

  state.structure = { model, text };
  return text;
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

  const count = Number(ui.count.value) || 5;
  const fileNames = state.files.map((file) => file.name);

  setBusy(true, 'Reading course files');
  addToThread(requestNote(request || `Generate ${count} questions from the course files`));

  // Collects every call made for this request so the token box can show the
  // request's own cost next to the session total.
  const strategy = ui.strategy.value;
  const strategyLabel = strategy === 'dc' ? 'Structured + DC' : 'Structured';
  const tracker = { id: Date.now().toString(36), count, strategy, calls: [], cachedStructure: false };

  try {
    const structure = await getStructure({ provider, key, model, tracker });

    if (strategy === 'dc') {
      // Divergent call: brainstorm ideas per topic from the structure.
      setBusy(true, 'Brainstorming');
      const brainstorm = await callModel({
        provider, key, model, schema: IDEA_SCHEMA, step: 'brainstorm', tracker,
        prompt: buildBrainstormPrompt({ files: state.files, structure, count }),
      });
      const ideas = parseIdeas(brainstorm.text);

      // Convergent call: the model picks ideas and writes the questions.
      setBusy(true, 'Generating');
      const result = await callModel({
        provider, key, model, schema: DC_QUESTION_SCHEMA, step: 'questions', tracker,
        prompt: buildDcQuestionPrompt({ request, files: state.files, structure, count, ideas }),
      });
      const questions = parseDcBatch(result.text);
      console.log('Brainstormed ideas', ideas, 'Ideas used', questions.map((question) => question.ideaId));
      addToThread(renderBatch(questions, { model, fileNames, strategyLabel, ideas }));
    } else {
      const prompt = buildQuestionPrompt({ request, files: state.files, structure, count });
      setBusy(true, 'Generating');
      const result = await callModel({
        provider, key, model, prompt, schema: QUESTION_SCHEMA, step: 'questions', tracker,
      });
      addToThread(renderBatch(parseBatch(result.text), { model, fileNames, strategyLabel }));
    }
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

function restoreSettings() {
  const savedStrategy = storageGet('localStorage', 'pqg.strategy');
  if (savedStrategy && [...ui.strategy.options].some((option) => option.value === savedStrategy)) {
    ui.strategy.value = savedStrategy;
  }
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
  ui.strategy.addEventListener('change', () => storageSet('localStorage', 'pqg.strategy', ui.strategy.value));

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

renderModels();
restoreSettings();
connectEvents();
renderUsage();
