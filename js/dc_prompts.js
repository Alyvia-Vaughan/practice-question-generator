// Structured + Divergent-Convergent (DC) prompting.
//
// Adapts CreativeDC (Nguyen, Tschiatschek & Singla, 2025) to ContentGen's
// structured method. Where CreativeDC brainstorms around a theme, this
// brainstorms around the dataset each topic is taught with. One message makes
// three calls:
//   1. Structure (unchanged ContentGen PROMPT_NOTEBOOK, from prompts.js).
//      Cached per file set and model, like the baseline.
//   2. Divergent: for each topic in the structure, brainstorm many different
//      ideas using that topic's dataset, ignoring the programming concepts.
//   3. Convergent: the model picks the most different ideas from the list and
//      turns each into a question with ContentGen's question prompt, using only
//      the concepts of the idea's topic.
//
// prompts.js is not changed. PROMPT_QUESTION below is copied from it word for
// word, with three additions: the "# Convergent Instructions" section, the
// "Brainstormed ideas" line at the end, and ideaId in the response format, so
// you can see which ideas the model picked.

import { fillTemplate } from './prompts.js';

// Call 2. Wording follows CreativeDC's divergent phase.
const PROMPT_BRAINSTORM = `
# Task
You are helping write practice questions for a lecture. In this step you only brainstorm ideas. You do not write questions yet.

# Divergent thinking phase
For each topic in the notebook structure, look at the dataset(s) that topic is taught with. Think about only that dataset and list wildly different and underexplored scenarios, situations, or things someone might want to find out or do with the data. Ignore the programming concepts, functions, and code in this phase. Push for unusual, surprising, unconventional, and diverse ideas. Explore the creative space around each dataset as much as possible.
- If a topic has no dataset, brainstorm around the subject matter of that topic instead.
- Every idea must be possible with the columns and values that appear in the notebook.
- Write each idea as one short sentence.
- Give at least {idea_count} ideas in total, spread across the topics.

# Response Format
Respond with ONLY valid JSON in this format:
{{"ideas": [{{"id": 1, "topic": "<topic name from the structure>", "dataset": "<dataset name>", "idea": "<one sentence>"}}]}}

# Notebook Details
Notebook structure: {notebook_structure}
Code cells and saved outputs: {code_cells}
`;

// Call 3. Copied from PROMPT_QUESTION in prompts.js, plus the DC additions.
const PROMPT_QUESTION = `
# Task Definition
You are an educational content generator analyzing a Jupyter notebook lecture to create related practice exercises.

# Context
I will provide you with:
- The complete notebook content including text and code cells
- The currently selected cell that should serve as a reference
- Variables and outputs from executed code cells
- The question type being requested
- A structured summary of the notebook's organization (each topic includes: concepts, functions, and datasets)

# Instructions
1. Analyze the full notebook using both \`notebook_content\` and \`notebook_structure\` to determine the context of the selected cell:
   - Use the cell index to identify which topic (from the notebook structure) the selected cell belongs to.
   - Consider the surrounding markdown and code cells to understand the educational goal, concepts being taught, and the logical scope of the topic.
   - Ensure that any generated question remains within the bounds of that topic, leveraging relevant concepts, functions, or datasets tied to the selected topic only.

2. Generate a new code example that:
   - Do not repeat the same code as the selected cell!
   - Follows a similar structure to the selected cell
   - Implements related concepts with minor but relevant differences 
   - Uses existing datasets/DataFrames from the executed variables
   - No need to import any libraries, espeically pandas or numpy!!!!!!!!!!!!
   - Assume that numpy has been imported as np
   - Check whether the user is using pandas (pd) or babypandas (bpd), and use the same library (pd or bpd) for the generated code

3. Create a concise lecture question that:
   - Is directly related to the notebook content before the insertion point
   - Has your generated code as the correct answer
   - Is appropriate for the specified question type
   
4. JSON Formatting notes:
   - The summary portion of the response should be in one line, if there should be a line break somewhere, ONLY use 

   - In JSON, backslashes must be escaped, so each ' should be written as \\'.
   - Make sure that the JSON is valid and properly formatted to be able to be parsed

# Batch Instructions
Generate the number of questions listed under Number of questions, and follow the instructions above for each one. Make the questions different from each other: each question must cover a different concept, function, or dataset, or ask the student to do a different task. Do not write two questions with the same answer code.

# Convergent Instructions
From the Brainstormed ideas, select the ideas that are most different from each other, one per question. Do not pick ideas just because they appear early in the list. Connect each selected idea with the concepts and functions of the topic it belongs to, and turn it into the question. The question must not require any concepts outside that topic. If an idea does not work with that topic's concepts, go back and select another idea. Put the id of the idea you used in ideaId.

# Response Format
Respond with ONLY a valid JSON string in this exact format (DO NOT add anything extra to the response):
{{
  "questions": [
    {{
  "indexToInsert": notebook.activeCellIndex,
  "ideaId": <id of the brainstormed idea used>,
  "title": "Brief descriptive title for this question",
  "summary": "Question: [Your question here]\\n\\nAnswer:\\n\`\`\`python\\n[Your code here]\\n\`\`\`"
    }}
  ]
}}

#Generate valid JSON only. Follow these rules strictly for escaping characters and use double quotes for all keys and string values.

Use these valid escape sequences in all JSON strings:

\\ → backslash
" → double quote (needed because strings are enclosed in " in JSON)
\\/ → forward slash (optional; rarely needed)

 → newline
\t → tab

Do NOT use:
    1. ' (invalid — single quotes do not need escaping in JSON)
    2. \\ followed by any character not listed above (will throw a JSON parse error)

Wrap all string values and object keys in double quotes only.
Do not use single quotes (') for keys or string values.


# Notebook Details
Notebook content: {notebook_content}
Current Selected Cell: {selected_cell}
Code cells: {code_cells}
Executed code variables: {executed_variables}
Question type: {question_type}
Number of questions: {question_count}
User question: {user_input}
Notebook structure: {notebook_structure}
Brainstormed ideas: {brainstormed_ideas}
`;

export const IDEA_SCHEMA = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          topic: { type: 'string' },
          dataset: { type: 'string' },
          idea: { type: 'string' },
        },
        required: ['id', 'topic', 'dataset', 'idea'],
        additionalProperties: false,
      },
    },
  },
  required: ['ideas'],
  additionalProperties: false,
};

export const DC_QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          indexToInsert: { type: 'integer' },
          ideaId: { type: 'integer' },
          title: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['indexToInsert', 'ideaId', 'title', 'summary'],
        additionalProperties: false,
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
};

// The same values and helpers prompts.js uses. They aren't exported there, and
// prompts.js stays unchanged, so they are repeated here.
const QUESTION_TYPE = 'coding';
const NO_SELECTED_CELL = '(No cell selected. Use the User question to choose the relevant topic and cells.)';
const DEFAULT_REQUEST = 'Generate a practice question based on this notebook.';
const LOADS_DATA = /(pd\.read_(csv|excel|json|html)\(|sns\.load_dataset\(|pd\.DataFrame\(|pd\.DataFrame\.from_dict\(|pd\.DataFrame\.from_records\()/;
const DATAFRAME_NAME = /(\b\w+)\s*=\s*(?:pd\.read_\w+\(|sns\.load_dataset\(|pd\.DataFrame\()/;

function allCells(files) {
  return files.flatMap((file) => file.cells).map((cell, index) => ({ ...cell, index: index + 1 }));
}

function codeCellsOf(cells) {
  return cells
    .filter((cell) => cell.type === 'code')
    .map(({ index, content }) => ({
      index,
      content,
      isDataLoading: LOADS_DATA.test(content),
      dataframeVar: content.match(DATAFRAME_NAME)?.[1] ?? null,
    }));
}

function stripFences(text) {
  return text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

// At least 20 ideas, or two per question for bigger batches, so the
// convergent step always has more ideas than it needs.
export const ideaCountFor = (count) => Math.max(20, count * 2);

// Call 2. Sends the structure plus code cells with their saved outputs (where
// dataset columns show up), not the whole notebook, to keep this call cheap.
export function buildBrainstormPrompt({ files, structure, count }) {
  const cells = allCells(files);
  const codeCells = cells
    .filter((cell) => cell.type === 'code')
    .map(({ index, content, output }) => ({ index, content, output: output || '' }));

  return fillTemplate(PROMPT_BRAINSTORM, {
    idea_count: ideaCountFor(count),
    notebook_structure: structure,
    code_cells: JSON.stringify(codeCells),
  });
}

export function parseIdeas(text) {
  let response;
  try {
    response = JSON.parse(stripFences(text));
  } catch {
    throw new Error("The brainstorm response wasn't valid JSON. Try again, or switch models.");
  }
  const ideas = (response.ideas ?? []).filter((item) => item.idea?.trim());
  if (ideas.length === 0) throw new Error("The brainstorm response didn't include any ideas. Try again.");
  return ideas;
}

// Call 3. Same inputs as the baseline question prompt, plus the ideas.
export function buildDcQuestionPrompt({ request, files, structure, count, ideas }) {
  const cells = allCells(files);
  const notebookContent = cells.map(({ index, content }) => ({ index, content }));
  const executedVariables = Object.fromEntries(
    cells.filter((cell) => cell.output).map((cell) => [`cell_${cell.index}_output`, cell.output])
  );

  return fillTemplate(PROMPT_QUESTION, {
    notebook_content: JSON.stringify(notebookContent),
    selected_cell: NO_SELECTED_CELL,
    code_cells: JSON.stringify(codeCellsOf(cells)),
    executed_variables: JSON.stringify(executedVariables),
    question_type: QUESTION_TYPE,
    question_count: count,
    user_input: request || DEFAULT_REQUEST,
    notebook_structure: structure,
    brainstormed_ideas: JSON.stringify(ideas),
  });
}

export function parseDcBatch(text) {
  let response;
  try {
    response = JSON.parse(stripFences(text));
  } catch {
    throw new Error("The model's response wasn't valid JSON. Try again, or switch models.");
  }

  const questions = (response.questions ?? []).filter((item) => item.summary?.trim());
  if (questions.length === 0) {
    throw new Error("The model's response didn't include any questions. Try again, or switch models.");
  }

  return questions.map((item) => {
    const parts = item.summary.match(/^\s*Question:\s*([\s\S]*?)\s*Answer:\s*([\s\S]*)$/i);
    return {
      ideaId: item.ideaId,
      title: item.title,
      question: parts ? parts[1] : item.summary,
      answer: parts ? parts[2] : '',
    };
  });
}
