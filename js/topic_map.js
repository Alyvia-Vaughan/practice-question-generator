// Topic map: the generalized version of ContentGen's structure call.
//
// Adapted from ContentGen's PROMPT_NOTEBOOK (contentgen/handlers.py). It still
// extracts topics, concepts, functions, and datasets, but:
//   - It works for any file type files.js reads, not only notebooks. Notebook
//     wording ("markdown cells", "code cells", "Range Cell") is replaced with
//     fill-ins: the file list with each file's type and unit, and a short note
//     on where to look in each file type that is present.
//   - ContentGen's "Range Cell" becomes sources: a file number plus the first
//     and last unit numbers, so a topic can span files or appear twice.
//   - It runs once when files are uploaded. Both baselines reuse the same saved
//     topic map, so they start from identical topics.
//
// The model returns unit numbers. Code (not the model) turns them back into
// text with topicExcerpt and dataSetup below.

import { fillTemplate } from './template.js';

const PROMPT_TOPIC_MAP = `
# Task:
You are a course material structure analyzer. Your job is to read the provided course files and extract the topics, concepts, functions, and datasets into a structured JSON format, including where each topic is taught.

## Goal
Analyze the provided course material carefully and extract its underlying structure, so that later steps can find the material for any topic without rereading every file.

## The Files
Each file is split into numbered units. Every unit starts with a label in brackets that gives its file number, unit number, and location, like [File 1, unit 4, cell 4].
{file_list}

## Where to Look in Each File Type
{file_type_notes}

## Instructions
1. Read the explanatory text (headings, prose, comments) and identify:
- Major **topics** (e.g., lecture sections, key headings).
- Important **concepts** introduced or discussed.
2. Read the code and extract:
- **Functions** (or methods and classes) that are defined or heavily used.
- **Datasets** that are loaded or created (e.g., variables storing DataFrames, arrays, or example data structures).
3. For each topic:
- List where it is taught as **sources**. Each source is a file number with the first and last unit numbers of a continuous run of units. Use more than one source if the topic appears in separate places.
- Group associated **concepts**, **functions**, and **datasets** under that topic.
4. Give the material a **title** (from the files if known; otherwise a short descriptive title).
5. If a concept, function, or dataset is not clearly associated with a specific topic, group them under a topic called \`"Other"\`.
6. Number the topics 1, 2, 3, and so on, in the order they are taught.

Make sure the output strictly follows the requested JSON format without adding any extra explanation text.


## Output Format
Return ONLY a valid JSON object with the following structure:

{{
"title": "<Title of the material>",
"topics": [
    {{
    "id": <Topic number>,
    "topic": "<Topic name>",
    "sources": [
        {{ "file": <File number>, "start": <First unit number>, "end": <Last unit number> }}
    ],
    "concepts": [
        "<Concept 1>",
        "<Concept 2>"
    ],
    "functions": [
        "<Function name 1>",
        "<Function name 2>"
    ],
    "datasets": [
        "<Dataset name 1>",
        "<Dataset name 2>"
    ]
    }},
    ...
]
}}

- Use only file and unit numbers that appear in the labels.
- If no concepts, functions, or datasets are found for a topic, return an empty list [] for that field.
- Use dataset and function names exactly as they are written in the material.
- Make sure the output is a valid, parsable JSON object.
- Do NOT add any extra text or explanations outside the JSON object.


## Course Material
{course_content}
`;

// One note per file type, included only for the types that were uploaded.
// {language} is filled from the file.
const FILE_TYPE_NOTES = {
  notebook: 'Jupyter notebook (units are cells): markdown cells hold explanations and section headings; code cells hold function calls and the cells that load or create datasets.',
  pdf: 'PDF (units are pages): usually lecture slides or notes. Slide titles and large headings mark topics. Code appears as plain text and may have lost its indentation.',
  code: '{language} source file (units are chunks of about 40 lines, with line numbers): comments and docstrings explain concepts; class, method, and function definitions are the functions; fields, arrays, and example objects built in main or in tests are the datasets.',
  markdown: 'Markdown (units are sections split at headings): headings mark topics; fenced code blocks hold code.',
  text: 'Plain text (units are chunks of about 40 lines): look for headings, numbered sections, or blank-line breaks between topics.',
  csv: 'CSV data file (one unit with the header and the first rows): treat the whole file as one dataset named after the file; its columns are the available fields.',
  json: 'JSON file (units are chunks of about 40 lines): treat it as a dataset or configuration named after the file.',
};

const FILE_TYPE_NAMES = {
  notebook: 'Jupyter notebook',
  pdf: 'PDF',
  code: 'source code',
  markdown: 'Markdown',
  text: 'plain text',
  csv: 'CSV data',
  json: 'JSON data',
};

export const TOPIC_MAP_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    topics: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          topic: { type: 'string' },
          sources: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                file: { type: 'integer' },
                start: { type: 'integer' },
                end: { type: 'integer' },
              },
              required: ['file', 'start', 'end'],
              additionalProperties: false,
            },
          },
          concepts: { type: 'array', items: { type: 'string' } },
          functions: { type: 'array', items: { type: 'string' } },
          datasets: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'topic', 'sources', 'concepts', 'functions', 'datasets'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'topics'],
  additionalProperties: false,
};

// Long saved outputs are already shortened in files.js. Excerpts get a cap too,
// so one very long topic can't crowd out the rest of a question prompt.
const MAX_EXCERPT_CHARS = 8000;

function unitLabel(fileNumber, unit) {
  return `[File ${fileNumber}, unit ${unit.n}, ${unit.locator}]`;
}

// The topic map call sees code and text but not saved outputs, like ContentGen's
// PROMPT_NOTEBOOK. Outputs are added later, in the excerpts.
function renderUnit(fileNumber, unit, { withOutput = false } = {}) {
  const kind = unit.type === 'code' ? ' (code)' : '';
  const output = withOutput && unit.output ? `\nOutput:\n${unit.output}` : '';
  return `${unitLabel(fileNumber, unit)}${kind}\n${unit.content}${output}`;
}

export function buildTopicMapPrompt(files) {
  const fileList = files
    .map((file, index) => {
      const language = file.language ? `, ${file.language}` : '';
      return `- File ${index + 1}: ${file.name} (${FILE_TYPE_NAMES[file.fileType]}${language}; ${file.units.length} units, each a ${file.unitLabel})`;
    })
    .join('\n');

  const fileTypeNotes = [...new Set(files.map((file) => file.fileType))]
    .map((type) => {
      const language = files.find((file) => file.fileType === type)?.language || 'Code';
      const note = FILE_TYPE_NOTES[type].replace('{language}', language[0].toUpperCase() + language.slice(1));
      return `- ${note}`;
    })
    .join('\n');

  const content = files
    .map((file, index) => file.units.map((unit) => renderUnit(index + 1, unit)).join('\n\n'))
    .join('\n\n');

  return fillTemplate(PROMPT_TOPIC_MAP, {
    file_list: fileList,
    file_type_notes: fileTypeNotes,
    course_content: content,
  });
}

// Parses the model's topic map and drops sources that point outside the files,
// so a wrong unit number can't break the question step. Ranges are clamped to
// the file's real unit numbers.
export function parseTopicMap(text, files) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

  let summary;
  try {
    summary = JSON.parse(cleaned);
  } catch {
    throw new Error("The topic map wasn't valid JSON. Try again, or switch models.");
  }

  const topics = (summary.topics ?? [])
    .map((topic, index) => ({
      id: Number.isInteger(topic.id) ? topic.id : index + 1,
      topic: topic.topic ?? `Topic ${index + 1}`,
      concepts: topic.concepts ?? [],
      functions: topic.functions ?? [],
      datasets: topic.datasets ?? [],
      sources: (topic.sources ?? [])
        .filter((source) => files[source.file - 1])
        .map((source) => {
          const count = files[source.file - 1].units.length;
          const start = Math.min(Math.max(1, source.start), count);
          const end = Math.min(Math.max(start, source.end), count);
          return { file: source.file, start, end };
        }),
    }));

  if (topics.length === 0) throw new Error("The topic map didn't include any topics. Try again, or switch models.");
  return { title: summary.title ?? 'Course material', topics };
}

// Where a topic is taught, in words a person can check: "lecture.ipynb cells 4-9".
export function describeSources(topic, files) {
  return topic.sources
    .map((source) => {
      const file = files[source.file - 1];
      const first = file.units[source.start - 1].locator;
      const last = file.units[source.end - 1].locator;
      return `${file.name}: ${first === last ? first : `${first} to ${last}`}`;
    })
    .join('; ');
}

// The text of a topic's units, with saved outputs, capped at MAX_EXCERPT_CHARS.
export function topicExcerpt(topic, files) {
  const text = topic.sources
    .flatMap((source) =>
      files[source.file - 1].units
        .slice(source.start - 1, source.end)
        .map((unit) => renderUnit(source.file, unit, { withOutput: true }))
    )
    .join('\n\n');

  if (text.length <= MAX_EXCERPT_CHARS) return text;
  return `${text.slice(0, MAX_EXCERPT_CHARS)}\n[excerpt shortened]`;
}

// A topic's excerpt may not include the unit where its dataset is loaded (that
// is often near the top of a lecture). This finds the first unit that assigns
// each dataset name, like "exo = bpd.read_csv(...)" or "int[] heap = ...", and
// returns those units once, so the question step knows the columns or fields.
// With includeExcerpts, units already inside the topics' excerpts are kept too
// (the DC brainstorm sends no excerpts, only these units).
export function dataSetup(topics, files, { includeExcerpts = false } = {}) {
  const names = [...new Set(topics.flatMap((topic) => topic.datasets))];
  const inExcerpts = new Set(
    topics.flatMap((topic) =>
      topic.sources.flatMap((source) =>
        Array.from({ length: source.end - source.start + 1 }, (_, i) => `${source.file}:${source.start + i}`)
      )
    )
  );

  const found = new Map();
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const assigns = new RegExp(`(^|[^\\w.])${escaped}\\s*=(?!=)`, 'm');

    files.some((file, fileIndex) =>
      file.units.some((unit) => {
        if (!assigns.test(unit.content)) return false;
        const key = `${fileIndex + 1}:${unit.n}`;
        if ((includeExcerpts || !inExcerpts.has(key)) && !found.has(key)) found.set(key, renderUnit(fileIndex + 1, unit, { withOutput: true }));
        return true;
      })
    );
  }
  return [...found.values()].join('\n\n');
}

// Units that no topic covers, as readable ranges per file, e.g.
// "lecture.ipynb: cell 17 to cell 27". The revised baseline never sends these,
// so the page shows them to check that nothing important was left out.
export function uncoveredUnits(topicMap, files) {
  return files.flatMap((file, i) => {
    const covered = new Set();
    for (const topic of topicMap.topics) {
      for (const source of topic.sources.filter((s) => s.file === i + 1)) {
        for (let n = source.start; n <= source.end; n += 1) covered.add(n);
      }
    }
    const ranges = [];
    for (const unit of file.units) {
      if (covered.has(unit.n)) continue;
      const last = ranges[ranges.length - 1];
      if (last && last.end === unit.n - 1) last.end = unit.n;
      else ranges.push({ start: unit.n, end: unit.n });
    }
    return ranges.map(({ start, end }) => {
      const first = file.units[start - 1].locator;
      const lastLoc = file.units[end - 1].locator;
      return `${file.name}: ${start === end ? first : `${first} to ${lastLoc}`}`;
    });
  });
}
