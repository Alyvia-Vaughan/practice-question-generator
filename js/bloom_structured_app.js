// Standalone app script for Bloom's Taxonomy strategy

import { PROVIDERS } from './providers.js';
import { readCourseFile } from './files.js';
import { estimateCost, priceLabel } from './pricing.js';
import { 
  BLOOMS_QUESTION_SCHEMA, 
  buildBloomsQuestionPrompt, 
  buildStructurePrompt, 
  parseBatch 
} from './bloom_structured_prompts.js';

const element = (id) => document.getElementById(id);

const ui = {
  thread: element('thread'),
  emptyState: element('empty-state'),
  composer: element('composer'),
  prompt: element('prompt-input'),
  count: element('question-count'),
  bloomsLevel: element('blooms-level-select'), // Dropdown for Bloom's tiers
  generate: element('generate-button'),
  model: element('model-select'),
  remember: element('remember-keys'),
  forget: element('forget-keys'),
  dropzone: element('dropzone'),
  fileInput: element('file-input'),
  fileList: element('file-list'),
  fileError: element('file-error'),
};

const state = {
  files: [],
  structure: null,
  models: Object.fromEntries(
    Object.entries(PROVIDERS).map(([id, provider]) => [id, [...provider.defaultModels]])
  ),
  busy: false,
};

function storageGet(area, name) {
  try { return window[area].getItem(name); } catch { return null; }
}

function storageSet(area, name, value) {
  try { window[area].setItem(name, value); } catch {}
}

function storageRemove(area, name) {
  try { window[area].removeItem(name); } catch {}
}

const USAGE_KEY = 'pqg.blooms.usage';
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
  try { return JSON.parse(storageGet('sessionStorage', USAGE_KEY)) ?? []; } catch { return []; }
}

const usageLog = loadUsageLog();
let lastRequest = null;

const formatCount = (n) => Number(n || 0).toLocaleString();

function formatCost(dollars) {
  if (dollars === 0) return '$0.00';
  if (dollars < 0.01) return `$${dollars.toFixed(4)}`;
  return `$${dollars.toFixed(2)}`;
}

function normalizeUsage(usage = {}) {
  const input = usage.input ?? 0;
  const output = usage.output ?? 0;
  const thinking = usage.thinking ?? 0;
  return { input, output, thinking, total: usage.total ?? input + output + thinking };
}

function recordUsage(entry) {
  usageLog.push(entry);
  storageSet('sessionStorage', USAGE_KEY, JSON.stringify(usageLog));
  renderUsage();
}

function renderUsage() {
  if (!tokenUi.total) return;
  const total = usageLog.reduce((sum, row) => sum + (row.total || 0), 0);
  const cost = usageLog.reduce((sum, row) => sum + (row.cost ?? 0), 0);
  const unpriced = [...new Set(usageLog.filter((row) => row.cost == null).map((row) => row.model))];

  tokenUi.total.textContent = formatCount(total);
  tokenUi.requests.textContent = formatCount(usageLog.length);
  tokenUi.cost.textContent = unpriced.length ? `${formatCost(cost)}+` : formatCost(cost);
  if (tokenUi.lastTotal) tokenUi.lastTotal.textContent = formatCount(lastRequest?.total ?? 0);
}

async function callModel({ provider, key, model, prompt, schema, step, tracker }) {
  const result = await PROVIDERS[provider].generate({ key, model, prompt, schema });
  const usage = normalizeUsage(result.usage);
  const entry = {
    time: new Date().toISOString(),
    request: tracker?.id ?? '',
    provider,
    model,
    step,
    questions: tracker?.count ?? '',
    ...usage,
    cost: estimateCost(model, usage),
  };
  tracker?.calls.push(entry);
  recordUsage(entry);
  return result;
}

const keyName = (provider) => `pqg.key.${provider}`;
const keyInput = (provider) => element(`key-${provider}`);
const keyStatus = (provider) => element(`status-${provider}`);
const getKey = (provider) => keyInput(provider)?.value.trim() || '';

function storeKey(provider) {
  storageRemove('sessionStorage', keyName(provider));
  storageRemove('localStorage', keyName(provider));
  const key = getKey(provider);
  if (key) storageSet(ui.remember?.checked ? 'localStorage' : 'sessionStorage', keyName(provider), key);
}

function setStatus(provider, message, isError = false) {
  const status = keyStatus(provider);
  if (!status) return;
  status.textContent = message;
  status.classList.toggle('is-error', isError);
}

function renderModels() {
  if (!ui.model) return;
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
  if (!ui.fileList) return;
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
      remove.addEventListener('click', () => {
        state.files = state.files.filter((other) => other !== file);
        state.structure = null;
        renderFiles();
      });

      item.append(name, detail);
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
  if (ui.fileError) {
    ui.fileError.textContent = problems.join(' ');
    ui.fileError.hidden = problems.length === 0;
  }
  renderFiles();
}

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

function renderBatch(questions, { model, fileNames, bloomsLevel }) {
  const sheet = document.createElement('article');
  sheet.className = 'sheet';

  const heading = document.createElement('h2');
  heading.textContent = `Practice questions (${bloomsLevel} level)`;

  const source = document.createElement('p');
  source.className = 'sheet-source';
  source.textContent = fileNames.length
    ? `Made with ${model} from ${fileNames.join(', ')}`
    : `Made with ${model}`;

  const list = document.createElement('ol');
  list.className = 'questions';
  list.append(...questions.map(renderQuestion));

  sheet.append(heading, source, list);
  return sheet;
}

function addToThread(node) {
  if (ui.emptyState) ui.emptyState.hidden = true;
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
  if (ui.generate) {
    ui.generate.disabled = busy;
    ui.generate.textContent = busy ? message : 'Generate questions';
  }
}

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
  const bloomsLevel = ui.bloomsLevel?.value || 'Apply';

  if (!request && state.files.length === 0) {
    addToThread(errorNote('Add a course file or describe the questions you want.'));
    return;
  }

  const { provider, model } = selectedModel();
  const key = getKey(provider);
  if (!key) {
    addToThread(errorNote(`Add your ${PROVIDERS[provider].label} key to use ${model}.`));
    return;
  }

  const count = Number(ui.count.value) || 5;
  const fileNames = state.files.map((file) => file.name);

  setBusy(true, 'Reading course files');
  addToThread(requestNote(request || `Generate ${count} questions (${bloomsLevel} level)`));

  const tracker = { id: Date.now().toString(36), count, calls: [], cachedStructure: false };

  try {
    const structure = await getStructure({ provider, key, model, tracker });
    const prompt = buildBloomsQuestionPrompt({ 
      bloomsLevel, 
      request, 
      files: state.files, 
      structure, 
      count 
    });

    setBusy(true, 'Generating');

    const result = await callModel({
      provider, key, model, prompt, schema: BLOOMS_QUESTION_SCHEMA, step: 'questions', tracker,
    });
    
    addToThread(renderBatch(parseBatch(result.text), { model, fileNames, bloomsLevel }));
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
  if (ui.remember) ui.remember.checked = storageGet('localStorage', 'pqg.remember') === 'true';

  for (const provider of Object.keys(PROVIDERS)) {
    const saved = storageGet('sessionStorage', keyName(provider)) ?? storageGet('localStorage', keyName(provider));
    if (saved && keyInput(provider)) {
      keyInput(provider).value = saved;
      checkKey(provider);
    }
  }
}

function connectEvents() {
  for (const provider of Object.keys(PROVIDERS)) {
    const input = keyInput(provider);
    if (input) {
      input.addEventListener('change', () => {
        storeKey(provider);
        checkKey(provider);
      });
    }
  }

  if (ui.remember) {
    ui.remember.addEventListener('change', () => {
      storageSet('localStorage', 'pqg.remember', String(ui.remember.checked));
      Object.keys(PROVIDERS).forEach(storeKey);
    });
  }

  if (ui.forget) {
    ui.forget.addEventListener('click', () => {
      for (const provider of Object.keys(PROVIDERS)) {
        const input = keyInput(provider);
        if (input) input.value = '';
        storeKey(provider);
        setStatus(provider, 'Not added');
      }
    });
  }

  if (ui.model) ui.model.addEventListener('change', () => storageSet('localStorage', 'pqg.model', ui.model.value));
  if (ui.bloomsLevel) ui.bloomsLevel.addEventListener('change', () => storageSet('localStorage', 'pqg.blooms', ui.bloomsLevel.value));

  if (ui.fileInput) {
    ui.fileInput.addEventListener('change', async () => {
      await addFiles([...ui.fileInput.files]);
      ui.fileInput.value = '';
    });
  }

  if (ui.dropzone) {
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
  }

  if (tokenUi.copy) tokenUi.copy.addEventListener('click', () => {});
  if (tokenUi.reset) tokenUi.reset.addEventListener('click', () => {
    usageLog.length = 0;
    lastRequest = null;
    storageRemove('sessionStorage', USAGE_KEY);
    renderUsage();
  });

  if (ui.composer) ui.composer.addEventListener('submit', generate);
  if (ui.prompt) {
    ui.prompt.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        ui.composer.requestSubmit();
      }
    });
  }
}

renderModels();
restoreSettings();
connectEvents();
renderUsage();
