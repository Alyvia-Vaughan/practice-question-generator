// Turns uploaded files into plain text the model can read.

const TEXT_EXTENSIONS = ['.py', '.java', '.md', '.txt', '.csv', '.json'];
export const ACCEPTED_EXTENSIONS = ['.ipynb', '.pdf', ...TEXT_EXTENSIONS];

// Long outputs, like big tables, use up tokens without adding much context.
const MAX_OUTPUT_CHARS = 1000;

function joinSource(source) {
  return Array.isArray(source) ? source.join('') : source ?? '';
}

function shorten(text) {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_OUTPUT_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_OUTPUT_CHARS)}\n[output shortened]`;
}

// Keeps text outputs saved in the notebook. Images are left out because they
// are large and take up space as text.
function outputToText(output) {
  if (output.output_type === 'stream') return shorten(joinSource(output.text));
  if (output.output_type === 'error') return `${output.ename}: ${output.evalue}`;

  const data = output.data ?? {};
  if (data['image/png'] || data['image/jpeg'] || data['image/svg+xml']) return '[image output not included]';
  if (data['text/plain']) return shorten(joinSource(data['text/plain']));
  return '';
}

export function notebookToText(rawText) {
  let notebook;
  try {
    notebook = JSON.parse(rawText);
  } catch {
    throw new Error("This file isn't a valid notebook.");
  }
  if (!Array.isArray(notebook.cells)) throw new Error("This file isn't a valid notebook.");

  let codeCells = 0;
  let savedOutputs = 0;

  const cells = notebook.cells.map((cell) => {
    const content = joinSource(cell.source);
    if (cell.cell_type !== 'code') return { type: cell.cell_type, content, output: '' };

    codeCells += 1;
    const outputs = (cell.outputs ?? []).map(outputToText).filter(Boolean);
    savedOutputs += outputs.length;
    return { type: 'code', content, output: outputs.join('\n') };
  });

  return {
    cells,
    text: cells.map((cell) => `${cell.content}\n${cell.output}`).join('\n\n'),
    detail: `${notebook.cells.length} cells, ${savedOutputs} saved outputs`,
    warning: codeCells > 0 && savedOutputs === 0
      ? 'No saved outputs. Run the notebook and save it for better context.'
      : '',
  };
}

async function pdfToText(file) {
  const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;

  const pages = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const content = await page.getTextContent();
    const text = content.items.map((item) => item.str + (item.hasEOL ? '\n' : ' ')).join('');
    pages.push(`Page ${number}:\n${text.trim()}`);
  }
  await pdf.destroy();

  const hasText = pages.some((page) => page.split('\n').slice(1).join('').trim());
  if (!hasText) throw new Error('This PDF has no selectable text. It may be a scan.');

  return {
    cells: pages.map((content) => ({ type: 'markdown', content, output: '' })),
    text: pages.join('\n\n'),
    detail: `${pdf.numPages} pages`,
    warning: '',
  };
}

export async function readCourseFile(file) {
  const dot = file.name.lastIndexOf('.');
  const extension = dot === -1 ? '' : file.name.slice(dot).toLowerCase();

  if (!ACCEPTED_EXTENSIONS.includes(extension)) {
    throw new Error(`Can't read this file type. Use ${ACCEPTED_EXTENSIONS.join(', ')}.`);
  }

  let result;
  if (extension === '.ipynb') result = notebookToText(await file.text());
  else if (extension === '.pdf') result = await pdfToText(file);
  else {
    const text = await file.text();
    // ContentGen expects notebook cells, so other files count as a single cell.
    const type = ['.py', '.java'].includes(extension) ? 'code' : 'markdown';
    result = { cells: [{ type, content: text, output: '' }], text, detail: '', warning: '' };
  }

  if (!result.text.trim()) throw new Error('This file is empty.');

  const characters = `${result.text.length.toLocaleString()} characters`;
  return {
    name: file.name,
    cells: result.cells,
    detail: result.detail ? `${result.detail}, ${characters}` : characters,
    warning: result.warning,
  };
}