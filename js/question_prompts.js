// The question call for the two baselines.
//
// Both use the same prompt: ContentGen's PROMPT_QUESTION (contentgen/handlers.py)
// generalized from "Jupyter notebook" to any course material. Only the context
// they are given differs, so a difference in results comes from how the
// material is passed in:
//
//   contentgen  Generalized ContentGen baseline. Like ContentGen, it sends the
//               whole material (every unit), the code units again, the saved
//               outputs, and the topic map as JSON.
//   revised     Revised baseline (ours). Sends a list of topic summaries: each
//               topic's concepts, functions, datasets, where it is taught, and
//               an excerpt of only those units, plus the units that create the
//               datasets. The whole material is not sent again.
//
// In both, the model chooses which topics the questions cover.
//
// Changes from ContentGen's PROMPT_QUESTION, applied to both:
//   - "Jupyter notebook", "cell", and "notebook_*" wording is generalized to
//     course material and units. Python-only lines (numpy as np, pd vs bpd)
//     become "use the same language and libraries as the material".
//   - There is no selected cell or insertion point on a website, so the
//     response's indexToInsert is replaced by the topic name, which also lets
//     us measure topic coverage.
//   - "Follows a similar structure to the selected cell" and "Implements
//     related concepts with minor but relevant differences" are removed.
//     ContentGen writes code to insert beside a cell the instructor selected;
//     this tool writes standalone practice questions, so there is no selected
//     cell to imitate.
//   - "Uses existing datasets/DataFrames from the executed variables" is merged
//     into the step 1 scope line ("using only the concepts, functions, and
//     datasets or data structures tied to that topic"), which already covered it.
//   - Answers no longer have to be code. ContentGen's "Has your generated code
//     as the correct answer", "Generate a new code example", the code-only
//     answer template, and Question type "coding" are changed so the answer
//     matches the question: code when the student writes or fixes code, a
//     written explanation when the question asks why, how, or to compare.
//     Questions stay mostly coding. "Lecture question" became "practice
//     question" (standalone practice, not lecture insertion).
//   - The JSON escaping rules are dropped because the provider's structured
//     output enforces valid JSON (same as the current tool).
//   - The "# Batch Instructions" section and "Number of questions" line from
//     the current tool are kept, so one call returns the whole batch.
//
// Strategies (strategies.js) build on the revised baseline through these hooks
// and change nothing else in the prompt:
//   role         { perspective, style }: a "# Role & Pedagogical Style" block
//                placed right after ContentGen's unchanged opening line, worded
//                as a perspective so there is still one "You are" statement
//                (Roles strategy only)
//   addOn        a block placed just before the response format
//   extraFields  extra output fields (e.g. ideaId), added to the schema and to
//                the response format example

import { fillTemplate } from './template.js';
import { dataSetup, describeSources, topicExcerpt } from './topic_map.js';

const PROMPT_QUESTION = `
# Task Definition
{task_definition}

# Context
I will provide you with:
{context_list}

# Instructions
1. {step_one}

2. When a question involves code, write new code that:
   - Do not repeat the same code as the material!
   - Uses the same language and libraries as the material (for example, pandas (pd) or babypandas (bpd)), and assumes the libraries the material imports are already imported, so no import lines are needed

3. Create a concise practice question that:
   - Is directly related to the course material
   - Has a complete, correct answer that matches what the question asks: code if the question asks the student to write, complete, or fix code; a written explanation (with code if it helps) if the question asks why, how, what happens, or to compare or choose
   - Is appropriate for the specified question type

# Batch Instructions
Generate the number of questions listed under Number of questions, and follow the instructions above for each one. Make the questions different from each other: each question must cover a different concept, function, or dataset, or ask the student to do a different task. Do not write two questions with the same answer code.
{add_on}
# Response Format
Respond with ONLY a valid JSON string in this exact format (DO NOT add anything extra to the response):
{{
  "questions": [
    {{
  "topic": "Name of the topic from the structure this question is based on",
  "title": "Brief descriptive title for this question",
  "summary": "Question: [Your question here]\\n\\nAnswer:\\n[Your answer: code in a \`\`\`{language} block, a written explanation, or both]"{extra_format}
    }}
  ]
}}

# Material Details
{material_details}
`;

// ---------- What differs between the two baselines ----------

const CONTEXT = {
  contentgen: `- The complete course material, split into numbered units (each labeled with its file, unit number, and location)
- A note that no unit is selected, so the user's request is the reference instead
- The code units, and outputs saved in the material
- The question type being requested
- A structured summary of the material's organization (each topic includes: concepts, functions, datasets, and where it is taught)`,
  revised: `- A list of topic summaries for the material. Each topic includes its concepts, functions, and datasets, where it is taught, and an excerpt of that part of the material
- The parts of the material that create the datasets the topics use
- The question type being requested`,
};

const STEP_ONE = {
  contentgen: `Analyze the full material using both \`material_content\` and \`material_structure\` to determine the context for the questions:
   - Use the user's request and the structure to identify which topic (from the material structure) each question belongs to.
   - Consider the surrounding text and code units to understand the educational goal, concepts being taught, and the logical scope of the topic.
   - Ensure that any generated question remains within the bounds of that topic, using only the concepts, functions, and datasets or data structures tied to that topic.`,
  revised: `Use the topic summaries to determine the context for the questions:
   - Use the user's request and the topic summaries to identify which topic each question belongs to.
   - Consider the topic's excerpt to understand the educational goal, concepts being taught, and the logical scope of the topic.
   - Ensure that any generated question remains within the bounds of that topic, using only the concepts, functions, and datasets or data structures tied to that topic.`,
};


// ContentGen hard-codes 'coding' in src/index.ts. Changed so the answer can
// match the question (see the header notes).
const QUESTION_TYPE = 'mostly coding; some conceptual questions are allowed';
const NO_SELECTED_UNIT = '(No unit selected. Use the User question to choose the relevant topic and units.)';
const DEFAULT_REQUEST = 'Generate practice questions based on this material.';

// Same patterns ContentGen uses to flag cells that load a dataset. They only
// recognize pandas-style loading, as in ContentGen.
const LOADS_DATA = /(pd\.read_(csv|excel|json|html)\(|sns\.load_dataset\(|pd\.DataFrame\(|pd\.DataFrame\.from_dict\(|pd\.DataFrame\.from_records\()/;
const DATAFRAME_NAME = /(\b\w+)\s*=\s*(?:pd\.read_\w+\(|sns\.load_dataset\(|pd\.DataFrame\()/;

const TYPE_NAMES = {
  notebook: 'a Jupyter notebook', pdf: 'a PDF', code: 'a source code file',
  markdown: 'a Markdown file', text: 'a text file', csv: 'a CSV data file', json: 'a JSON file',
};

function describeMaterial(files) {
  return files.map((file) => `${file.name}, ${TYPE_NAMES[file.fileType]}`).join('; ');
}

function allUnits(files) {
  return files.flatMap((file, i) => file.units.map((unit) => ({ file: i + 1, ...unit })));
}

// Generalized ContentGen: the same inputs ContentGen sends, built from units.
function contentgenDetails({ files, topicMap, count, request }) {
  const units = allUnits(files);
  const materialContent = units.map((u) => ({ file: u.file, unit: u.n, location: u.locator, content: u.content }));
  const codeUnits = units
    .filter((u) => u.type === 'code')
    .map((u) => ({
      file: u.file, unit: u.n, content: u.content,
      isDataLoading: LOADS_DATA.test(u.content),
      dataframeVar: u.content.match(DATAFRAME_NAME)?.[1] ?? null,
    }));
  const outputs = Object.fromEntries(
    units.filter((u) => u.output).map((u) => [`file_${u.file}_unit_${u.n}_output`, u.output])
  );

  return [
    `Material content: ${JSON.stringify(materialContent)}`,
    `Current Selected Unit: ${NO_SELECTED_UNIT}`,
    `Code units: ${JSON.stringify(codeUnits)}`,
    `Executed code variables: ${JSON.stringify(outputs)}`,
    `Question type: ${QUESTION_TYPE}`,
    `Number of questions: ${count}`,
    `User question: ${request || DEFAULT_REQUEST}`,
    `Material structure: ${JSON.stringify(topicMap)}`,
  ].join('\n');
}

// Revised: topic summaries with only their own units, no full material.
function revisedDetails({ files, topicMap, count, request }) {
  const list = (items) => (items.length ? items.join(', ') : '(none)');
  const topics = topicMap.topics.filter((topic) => topic.sources.length > 0);

  const summaries = topics
    .map((topic) =>
      [
        `## Topic: ${topic.topic}`,
        `Taught in: ${describeSources(topic, files)}`,
        `Concepts: ${list(topic.concepts)}`,
        `Functions: ${list(topic.functions)}`,
        `Datasets: ${list(topic.datasets)}`,
        'Excerpt:',
        topicExcerpt(topic, files),
      ].join('\n')
    )
    .join('\n\n');

  return [
    `Question type: ${QUESTION_TYPE}`,
    `Number of questions: ${count}`,
    `User question: ${request || DEFAULT_REQUEST}`,
    '',
    '# Topic Summaries',
    summaries,
    '',
    '# Data Setup',
    dataSetup(topics, files) || '(Everything needed is in the excerpts above.)',
  ].join('\n');
}

// extraFields: { name: { schema, example } }, e.g.
//   { ideaId: { schema: { type: 'integer' }, example: '<id of the idea used>' } }
export function buildQuestionPrompt({ baseline, files, topicMap, count, request, role = null, addOn = '', extraFields = {} }) {
  const material = describeMaterial(files);
  // ContentGen's opening is always kept as is. The Roles strategy adds one block after it.
  const opening = `You are an educational content generator analyzing course material (${material}) to create related practice exercises.`;
  const taskDefinition = role
    ? `${opening}\n\n# Role & Pedagogical Style\nWrite these questions from the perspective of ${role.perspective}\n${role.style}`
    : opening;
  const details = baseline === 'revised' ? revisedDetails : contentgenDetails;
  const extraFormat = Object.entries(extraFields)
    .map(([name, field]) => `,\n  "${name}": ${field.example}`)
    .join('');
  return fillTemplate(PROMPT_QUESTION, {
    add_on: addOn ? `\n${addOn.trim()}\n` : '',
    extra_format: extraFormat,
    task_definition: taskDefinition,
    context_list: CONTEXT[baseline],
    step_one: STEP_ONE[baseline],
    language: files.find((file) => file.language)?.language ?? 'python',
    material_details: details({ files, topicMap, count, request }),
  });
}

export function questionSchema(extraFields = {}) {
  const properties = {
    topic: { type: 'string' },
    title: { type: 'string' },
    summary: { type: 'string' },
    ...Object.fromEntries(Object.entries(extraFields).map(([name, field]) => [name, field.schema])),
  };
  return {
    type: 'object',
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties,
          required: Object.keys(properties),
          additionalProperties: false,
        },
      },
    },
    required: ['questions'],
    additionalProperties: false,
  };
}

export const QUESTION_SCHEMA = questionSchema();

// Splits each "Question: ... Answer: ..." summary, like the current tool, and
// looks up the topic in the topic map so each question carries where its
// material is (for checking contextual fit and topic coverage).
export function parseQuestions(text, { topicMap, files }) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

  let response;
  try {
    response = JSON.parse(cleaned);
  } catch {
    throw new Error("The model's response wasn't valid JSON. Try again, or switch models.");
  }

  const items = (response.questions ?? []).filter((item) => item.summary?.trim());
  if (items.length === 0) {
    throw new Error("The model's response didn't include any questions. Try again, or switch models.");
  }

  const byName = new Map(topicMap.topics.map((topic) => [topic.topic.trim().toLowerCase(), topic]));
  return items.map((item) => {
    const parts = item.summary.match(/^\s*Question:\s*([\s\S]*?)\s*Answer:\s*([\s\S]*)$/i);
    const topic = byName.get((item.topic ?? '').trim().toLowerCase());
    const { topic: _topic, title: _title, summary: _summary, ...extra } = item;
    return {
      ...extra,
      title: item.title,
      topic: item.topic,
      source: topic ? describeSources(topic, files) : '(topic not in the topic map)',
      question: parts ? parts[1] : item.summary,
      answer: parts ? parts[2] : '',
    };
  });
}
