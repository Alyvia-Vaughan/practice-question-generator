// Connects the page to the file reader, prompt builder, and model providers.

import { PROVIDERS } from '../../js/providers.js';
import { readCourseFile } from '../../js/files.js';
import { QUESTION_SCHEMA, ROLES, buildQuestionPrompt, parseBatch } from './role_prompts.js';

const element = (id) => document.getElementById(id);

const ui = {
  thread: element('thread'),
  emptyState: element('empty-state'),
  composer: element('composer'),
  prompt: element('prompt-input'),
  count: element('question-count'),
  generate: element('generate-button'),
  model: element('model-select'),
  role: element('role-select'),
  remember: element('remember-keys'),
  forget: element('forget-keys'),
  dropzone: element('dropzone'),
  fileInput: element('file-input'),
  fileList: element('file-list'),
  fileError: element('file-error'),
};

const state = {
  files: [],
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

function renderRoles() {
  const previous = ui.role.value || storageGet('localStorage', 'pqg.role') || 'professor';
  ui.role.replaceChildren();

  for (const [id, role] of Object.entries(ROLES)) {
    ui.role.append(new Option(role.label, id));
  }

  if (ROLES[previous]) ui.role.value = previous;
}

function renderModels() {
  const previous = ui.model.value || storageGet('localStorage', 'pqg.model');
  ui.model.replaceChildren();

  for (const [id, provider] of Object.entries(PROVIDERS)) {
    const group = document.createElement('optgroup');
    group.label = provider.label;
    for (const model of state.models[id]) {
      group.append(new Option(model, `${id}::${model}`));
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
        // state.structure = null;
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
      // state.structure = null;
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

// function renderBatch(questions, { model, fileNames }) {
//   const sheet = document.createElement('article');
//   sheet.className = 'sheet';

//   const heading = document.createElement('h2');
//   heading.textContent = 'Practice questions';

//   const source = document.createElement('p');
//   source.className = 'sheet-source';
//   source.textContent = fileNames.length
//     ? `Made with ${model} from ${fileNames.join(', ')}`
//     : `Made with ${model}`;

//   const list = document.createElement('ol');
//   list.className = 'questions';
//   list.append(...questions.map(renderQuestion));

//   sheet.append(heading, source, list);
//   return sheet;
// }

function renderBatch(questions, { model, roleLabel, fileNames }) {
  const sheet = document.createElement('article');
  sheet.className = 'sheet';

  const heading = document.createElement('h2');
  heading.textContent = 'Practice questions';

  const source = document.createElement('p');
  source.className = 'sheet-source';
  source.textContent = fileNames.length
    ? `Made with ${model} (${roleLabel}) from ${fileNames.join(', ')}`
    : `Made with ${model} (${roleLabel})`;

  const list = document.createElement('ol');
  list.className = 'questions';
  list.append(...questions.map(renderQuestion));

  sheet.append(heading, source, list);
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

// Stage 1 of the structured prompt. Like ContentGen, this runs once for a set of
// files and is reused. It runs again if the model changes, so comparisons between
// models stay separate.
// async function getStructure({ provider, key, model }) {
//   if (state.structure?.model === model) return state.structure.text;

//   const prompt = buildStructurePrompt(state.files);
//   const text = prompt ? (await PROVIDERS[provider].generate({ key, model, prompt })).text : 'None';

//   state.structure = { model, text };
//   return text;
// }

// async function generate(event) {
//   event.preventDefault();
//   if (state.busy) return;

//   const request = ui.prompt.value.trim();
//   if (!request && state.files.length === 0) {
//     addToThread(errorNote('Add a course file or describe the questions you want.'));
//     return;
//   }

//   const { provider, model } = selectedModel();
//   const key = getKey(provider);
//   if (!key) {
//     addToThread(errorNote(`Add your ${PROVIDERS[provider].label} key to use ${model}.`));
//     keyInput(provider).focus();
//     return;
//   }

//   const count = Number(ui.count.value) || 5;
//   const fileNames = state.files.map((file) => file.name);

//   setBusy(true, 'Reading course files');
//   addToThread(requestNote(request || `Generate ${count} questions from the course files`));

//   try {
//     const structure = await getStructure({ provider, key, model });
//     const prompt = buildQuestionPrompt({ request, files: state.files, structure, count });

//     setBusy(true, 'Generating');

//     // result.usage already holds the token counts. To connect the token box,
//     // write these values into #token-input, #token-output, and #token-total.
//     const result = await PROVIDERS[provider].generate({ key, model, prompt, schema: QUESTION_SCHEMA });
//     addToThread(renderBatch(parseBatch(result.text), { model, fileNames }));
//     ui.prompt.value = '';
//   } catch (error) {
//     addToThread(errorNote(error.message));
//   } finally {
//     setBusy(false);
//   }
// }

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

  const role = ui.role.value;
  const roleLabel = ROLES[role]?.label ?? role;
  const count = Number(ui.count.value) || 5;
  const fileNames = state.files.map((file) => file.name);

  setBusy(true, 'Generating');
  addToThread(requestNote(request || `Generate ${count} questions (${roleLabel})`));

  try {
    const prompt = buildQuestionPrompt({ role, request, files: state.files, count });

    const result = await PROVIDERS[provider].generate({ key, model, prompt, schema: QUESTION_SCHEMA });
    addToThread(renderBatch(parseBatch(result.text), { model, roleLabel, fileNames }));
    ui.prompt.value = '';
  } catch (error) {
    addToThread(errorNote(error.message));
  } finally {
    setBusy(false);
  }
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
  ui.role.addEventListener('change', () => storageSet('localStorage', 'pqg.role', ui.role.value));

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

  ui.composer.addEventListener('submit', generate);
  ui.prompt.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      ui.composer.requestSubmit();
    }
  });
}

renderModels();
renderRoles();
restoreSettings();
connectEvents();