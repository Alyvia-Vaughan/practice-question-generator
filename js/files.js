// Turns uploaded files into plain text the model can read.
//
// Every file comes back with two views of its content:
//   cells  The ContentGen view: notebook cells, one "cell" per PDF page, or the
//          whole file as one cell. The Roles, DC, and Bloom's pages use this.
//   units  The generalized view used by topic_map.js and question_prompts.js.
//          Each unit is a numbered piece of the file with a locator that says
//          where it is (cell 4, page 2, lines 41-80, section "Heaps"), so the
//          topic map call can record where each topic is taught.
// The file-type "if, then" lives here, so the prompts only need fileType and
// unitLabel filled in.

const TEXT_EXTENSIONS = ['.py', '.java', '.md', '.txt', '.csv', '.json'];
export const ACCEPTED_EXTENSIONS = ['.ipynb', '.pdf', ...TEXT_EXTENSIONS];

// Long outputs, like big tables, use up tokens without adding much context.
const MAX_OUTPUT_CHARS = 1000;

// Line-based files are cut into chunks of about this many lines, at a blank
// line when one is close, so a chunk rarely splits a function in half.
const CHUNK_LINES = 40;
const MIN_CHUNK_LINES = 20;

// A CSV is one unit: the header plus this many rows, which is enough for the
// model to see the columns and kinds of values.
const CSV_PREVIEW_ROWS = 20;

const LANGUAGES = { '.py': 'python', '.java': 'java' };

// What a unit is called in each file type. The prompts use these words.
export const UNIT_LABELS = {
  notebook: 'cell',
  pdf: 'page',
  code: 'lines',
  markdown: 'section',
  text: 'lines',
  csv: 'rows',
  json: 'lines',
};

// Splits lines into chunks of about CHUNK_LINES, preferring to end a chunk at a
// blank line once it has at least MIN_CHUNK_LINES.
function chunkLines(text) {
  const lines = text.split('\n');
  const chunks = [];
  let start = 0;

  while (start < lines.length) {
    let end = Math.min(start + CHUNK_LINES, lines.length);
    if (end < lines.length) {
      for (let i = end; i > start + MIN_CHUNK_LINES; i -= 1) {
        if (!lines[i - 1].trim()) {
          end = i;
          break;
        }
      }
    }
    const content = lines.slice(start, end).join('\n');
    if (content.trim()) chunks.push({ content, locator: `lines ${start + 1}-${end}` });
    start = end;
  }
  return chunks;
}

// Splits Markdown at headings. A section longer than CHUNK_LINES is split
// again by lines so no unit gets too large.
function markdownSections(text) {
  const sections = [];
  let current = { heading: '(start)', lines: [] };

  for (const line of text.split('\n')) {
    const heading = line.match(/^#{1,6}\s+(.*)/);
    if (heading && current.lines.join('').trim()) {
      sections.push(current);
      current = { heading: heading[1].trim(), lines: [] };
    } else if (heading) {
      current.heading = heading[1].trim();
    }
    current.lines.push(line);
  }
  if (current.lines.join('').trim()) sections.push(current);

  return sections.flatMap((section) => {
    const content = section.lines.join('\n');
    if (section.lines.length <= CHUNK_LINES) return [{ content, locator: `section "${section.heading}"` }];
    return chunkLines(content).map((chunk) => ({
      content: chunk.content,
      locator: `section "${section.heading}", ${chunk.locator}`,
    }));
  });
}

function csvPreview(text) {
  const lines = text.split('\n').filter((line) => line.trim());
  const shown = lines.slice(0, CSV_PREVIEW_ROWS + 1);
  const note = lines.length > shown.length ? `\n[${lines.length - 1} rows in total, first ${CSV_PREVIEW_ROWS} shown]` : '';
  return [{ content: shown.join('\n') + note, locator: `header and rows 1-${shown.length - 1}` }];
}

// Numbers pieces from 1 and adds the fields every unit has.
function numberUnits(pieces, type) {
  return pieces.map((piece, index) => ({
    n: index + 1,
    type: piece.type ?? type,
    content: piece.content,
    output: piece.output ?? '',
    locator: piece.locator,
  }));
}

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

  const units = numberUnits(
    cells.map((cell, index) => ({ ...cell, locator: `cell ${index + 1}` })),
    'markdown'
  );

  return {
    cells,
    units,
    fileType: 'notebook',
    language: notebook.metadata?.kernelspec?.language ?? notebook.metadata?.language_info?.name ?? 'python',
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
    // Pages with no text (image-only slides) are dropped from units but keep
    // their real page numbers in the locator.
    units: numberUnits(
      pages
        .map((content, index) => ({ content: content.replace(/^Page \d+:\n/, ''), locator: `page ${index + 1}` }))
        .filter((piece) => piece.content.trim()),
      'markdown'
    ),
    fileType: 'pdf',
    language: '',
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
    const text = (await file.text()).replace(/\r\n/g, '\n');
    // ContentGen expects notebook cells, so other files count as a single cell.
    const type = ['.py', '.java'].includes(extension) ? 'code' : 'markdown';
    result = { cells: [{ type, content: text, output: '' }], text, detail: '', warning: '', ...textUnits(text, extension) };
  }

  if (!result.text.trim()) throw new Error('This file is empty.');

  const characters = `${result.text.length.toLocaleString()} characters`;
  const units = `${result.units.length} ${result.units.length === 1 ? 'unit' : 'units'}`;
  return {
    name: file.name,
    cells: result.cells,
    units: result.units,
    fileType: result.fileType,
    unitLabel: UNIT_LABELS[result.fileType],
    language: result.language,
    detail: [result.detail, units, characters].filter(Boolean).join(', '),
    warning: result.warning,
  };
}

// Units for the line-based types: code, Markdown, plain text, CSV, JSON.
function textUnits(text, extension) {
  if (extension in LANGUAGES) {
    return { fileType: 'code', language: LANGUAGES[extension], units: numberUnits(chunkLines(text), 'code') };
  }
  if (extension === '.md') return { fileType: 'markdown', language: '', units: numberUnits(markdownSections(text), 'markdown') };
  if (extension === '.csv') return { fileType: 'csv', language: '', units: numberUnits(csvPreview(text), 'data') };
  if (extension === '.json') return { fileType: 'json', language: '', units: numberUnits(chunkLines(text), 'data') };
  return { fileType: 'text', language: '', units: numberUnits(chunkLines(text), 'markdown') };
}