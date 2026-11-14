// const PROMPT_NOTEBOOK = `
//                 # Task: 
//                 You are a notebook structure analyzer. Your job is to read the provided notebook content and extract the topics, concepts, functions, and datasets into a structured JSON format.

//                 ## Goal
//                 Analyze the provided notebook content carefully and extract its underlying structure.

//                 ## Instructions
//                 1. Read all **markdown cells** and identify:
//                 - Major **topics** (e.g., lecture sections, key headings).
//                 - Important **concepts** introduced or discussed.
//                 2. Read all **code cells** and extract:
//                 - **Functions** that are defined (\`def function_name\`) or heavily used.
//                 - **Datasets** that are loaded or created (e.g., variables storing datasets like DataFrames).
//                 3. For each topic:
//                 - Indicate the **range of cell indices** that relate to this topic as \`"start_index-end_index"\`.
//                 - Group associated **concepts**, **functions**, and **datasets** under that topic.
//                 4. Summarize the entire notebook by including:
//                 - The notebook's **title** (if known; otherwise use a placeholder).
//                 - The **total number of cells**.
//                 5. If a concept, function, or dataset is not clearly associated with a specific topic, group them under a topic called \`"Other"\`.

//                 Make sure the output strictly follows the requested JSON format without adding any extra explanation text.


//                 ## Output Format
//                 Return ONLY a valid JSON object with the following structure:

//                 {{
//                 "Notebook": {{
//                     "Title": "<Title of the notebook>",
//                     "TotalCell": <Number of total cells>,
//                     "Structure": [
//                     {{
//                         "Topic": "<Topic name>",
//                         "Range Cell": "<Starting cell index>-<Ending cell index>",
//                         "concepts": [
//                         "<Concept 1>",
//                         "<Concept 2>"
//                         ],
//                         "functions": [
//                         "<Function name 1>",
//                         "<Function name 2>"
//                         ],
//                         "datasets": [
//                         "<Dataset name 1>",
//                         "<Dataset name 2>"
//                         ]
//                     }},
//                     ...
//                     ]
//                 }}
//                 }}

//                 - The field \`Range Cell\` should be a string like \`"0-5"\`, indicating the range of cells related to the topic.
//                 - If no concepts, functions, or datasets are found for a topic, return an empty list [] for that field.
//                 - Make sure the output is a valid, parsable JSON object.
//                 - Do NOT add any extra text or explanations outside the JSON object.

                
//                 ## Notebook Content
//                 {notebook_cells_content}
//                 `;

// Copied from prompt_question in contentgen/handlers.py.

export const ROLES = {
  middleSchool: {
    label: 'Middle School Teacher',
    instruction: `You are an encouraging, patient middle school teacher.
- Use clear, accessible language and relatable everyday analogies.
- Break complex ideas into concrete, bite-sized steps.
- Focus on foundational understanding and building confidence rather than trick questions.`,
  },
  highSchool: {
    label: 'High School Teacher',
    instruction: `You are a structured, AP-level high school teacher preparing students for exams.
- Balance conceptual understanding with procedural fluency.
- Point out common student misconceptions in your explanations.
- Ensure every question clearly connects back to core definitions in the material.`,
  },
  professor: {
    label: 'University Professor',
    instruction: `You are a rigorous university professor writing exam and problem-set questions.
- Emphasize deep conceptual synthesis, edge cases, and multi-step problem solving.
- Require students to apply principles to slightly novel scenarios rather than surface recall.
- Write concise, formal academic explanations in the answers.`,
  },
  researcher: {
    label: 'Academic Researcher',
    instruction: `You are a senior researcher mentoring graduate students.
- Focus on underlying assumptions, methodology, trade-offs, and limitations in the material.
- Ask analytical, debugging, or experimental-design questions ("What happens if X breaks?", "Why choose A over B?").
- Treat the student as a peer capable of critical evaluation.`,
  },
};

// const PROMPT_QUESTION = `
// # Task Definition
// You are an educational content generator analyzing a Jupyter notebook lecture to create related practice exercises.

// # Context
// I will provide you with:
// - The complete notebook content including text and code cells
// - The currently selected cell that should serve as a reference
// - Variables and outputs from executed code cells
// - The question type being requested
// - A structured summary of the notebook's organization (each topic includes: concepts, functions, and datasets)

// # Instructions
// 1. Analyze the full notebook using both \`notebook_content\` and \`notebook_structure\` to determine the context of the selected cell:
//    - Use the cell index to identify which topic (from the notebook structure) the selected cell belongs to.
//    - Consider the surrounding markdown and code cells to understand the educational goal, concepts being taught, and the logical scope of the topic.
//    - Ensure that any generated question remains within the bounds of that topic, leveraging relevant concepts, functions, or datasets tied to the selected topic only.

// 2. Generate a new code example that:
//    - Do not repeat the same code as the selected cell!
//    - Follows a similar structure to the selected cell
//    - Implements related concepts with minor but relevant differences 
//    - Uses existing datasets/DataFrames from the executed variables
//    - No need to import any libraries, espeically pandas or numpy!!!!!!!!!!!!
//    - Assume that numpy has been imported as np
//    - Check whether the user is using pandas (pd) or babypandas (bpd), and use the same library (pd or bpd) for the generated code

// 3. Create a concise lecture question that:
//    - Is directly related to the notebook content before the insertion point
//    - Has your generated code as the correct answer
//    - Is appropriate for the specified question type
   
// 4. JSON Formatting notes:
//    - The summary portion of the response should be in one line, if there should be a line break somewhere, ONLY use 

//    - In JSON, backslashes must be escaped, so each ' should be written as \\'.
//    - Make sure that the JSON is valid and properly formatted to be able to be parsed

// # Batch Instructions
// Generate the number of questions listed under Number of questions, and follow the instructions above for each one. Make the questions different from each other: each question must cover a different concept, function, or dataset, or ask the student to do a different task. Do not write two questions with the same answer code.

// # Response Format
// Respond with ONLY a valid JSON string in this exact format (DO NOT add anything extra to the response):
// {{
//   "questions": [
//     {{
//   "indexToInsert": notebook.activeCellIndex,
//   "title": "Brief descriptive title for this question",
//   "summary": "Question: [Your question here]\\n\\nAnswer:\\n\`\`\`python\\n[Your code here]\\n\`\`\`"
//     }}
//   ]
// }}

// #Generate valid JSON only. Follow these rules strictly for escaping characters and use double quotes for all keys and string values.

// Use these valid escape sequences in all JSON strings:

// \\ → backslash
// " → double quote (needed because strings are enclosed in " in JSON)
// \\/ → forward slash (optional; rarely needed)

//  → newline
// \t → tab

// Do NOT use:
//     1. ' (invalid — single quotes do not need escaping in JSON)
//     2. \\ followed by any character not listed above (will throw a JSON parse error)

// Wrap all string values and object keys in double quotes only.
// Do not use single quotes (') for keys or string values.


// # Notebook Details
// Notebook content: {notebook_content}
// Current Selected Cell: {selected_cell}
// Code cells: {code_cells}
// Executed code variables: {executed_variables}
// Question type: {question_type}
// Number of questions: {question_count}
// User question: {user_input}
// Notebook structure: {notebook_structure}
// `;

// The output format PROMPT_QUESTION asks for. Providers enforce this schema, which
// replaces ContentGen's extra LLM call for fixing JSON.

const MASTER_PROMPT = `
# Role & Pedagogical Style
{role_instruction}

# Task
Analyze the uploaded course material below and generate {question_count} practice questions.

# Guidelines
- Match the subject matter of the material: if it contains programming or data analysis, write coding exercises using the libraries and variables shown in the text; otherwise, write conceptual or applied problem-solving questions.
- Do not copy-paste examples verbatim from the material; create fresh variations.
- Make each question cover a distinct concept, skill, or section from the material.
- Provide a thorough, step-by-step answer written in the voice of your assigned role.

# Response Format
Respond with ONLY a valid JSON object matching the required schema:
- "title": Brief descriptive title for the question.
- "question": The practice question prompt for the student.
- "answer": The complete solution and explanation.

# User Focus
{user_input}

# Course Material
{course_content}
`;

export const QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          question: { type: 'string' },
          answer: {type: 'string'},
        },
        required: ['title', 'question', 'answer'],
        additionalProperties: false,
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
};

// ContentGen hard-codes this value in src/index.ts.
// const QUESTION_TYPE = 'coding';

// This website has no selected cell, so the model is pointed to the user's request.
// const NO_SELECTED_CELL = '(No cell selected. Use the User question to choose the relevant topic and cells.)';

const DEFAULT_REQUEST = 'Generate practice questions based on the key concepts in this material.';

// Same patterns ContentGen uses to find cells that load a dataset.
// const LOADS_DATA = /(pd\.read_(csv|excel|json|html)\(|sns\.load_dataset\(|pd\.DataFrame\(|pd\.DataFrame\.from_dict\(|pd\.DataFrame\.from_records\()/;
// const DATAFRAME_NAME = /(\b\w+)\s*=\s*(?:pd\.read_\w+\(|sns\.load_dataset\(|pd\.DataFrame\()/;

// Works like Python's str.format, so the templates can stay exactly as written.
export function fillTemplate(template, values) {
  return template.replace(/\{\{|\}\}|\{(\w+)\}/g, (match, name) => {
    if (match === '{{') return '{';
    if (match === '}}') return '}';
    return values[name];
  });
}

// Puts every file's cells in one list, numbered from 1 like ContentGen.
// function allCells(files) {
//   return files.flatMap((file) => file.cells).map((cell, index) => ({ ...cell, index: index + 1 }));
// }

// Stage 1. Returns null for 2 cells or fewer, where ContentGen also skips this step.

function formatCourseMaterial(files) {
  return files
    .map((file) => {
      // Supports normalized sections (PDF pages / slides)
      if (Array.isArray(file.sections)) {
        const body = file.sections
          .map((sec) => `[${sec.label}]\n${sec.content}`)
          .join('\n\n');
        return `=== File: ${file.name ?? 'Uploaded Document'} ===\n${body}`;
      }

      // Backwards-compatible fallback if Jupyter files still pass `.cells`
      if (Array.isArray(file.cells)) {
        const body = file.cells
          .map((cell, idx) => `[Cell ${idx + 1} (${cell.type ?? 'text'})]\n${cell.content}`)
          .join('\n\n');
        return `=== File: ${file.name ?? 'Notebook'} ===\n${body}`;
      }

      // Fallback if a file parser just passes a single `.content` string
      return `=== File: ${file.name ?? 'Document'} ===\n${file.content ?? ''}`;
    })
    .join('\n\n');
}

// export function buildStructurePrompt(files) {
//   const cells = allCells(files);
//   if (cells.length <= 2) return null;

//   const content = cells.map((cell) => `Cell ${cell.index}:\n${cell.content}\n\n`).join('');
//   return fillTemplate(PROMPT_NOTEBOOK, { notebook_cells_content: content });
// }

// Stage 2.

export function buildStructurePrompt() {
  return null;
}

// export function buildQuestionPrompt({ request, files, structure, count }) {
//   const cells = allCells(files);

//   const notebookContent = cells.map(({ index, content }) => ({ index, content }));

//   const codeCells = cells
//     .filter((cell) => cell.type === 'code')
//     .map(({ index, content }) => ({
//       index,
//       content,
//       isDataLoading: LOADS_DATA.test(content),
//       dataframeVar: content.match(DATAFRAME_NAME)?.[1] ?? null,
//     }));

//   // ContentGen runs the code to get variables. A static site can't, so this uses
//   // the outputs saved in the notebook.
//   const executedVariables = Object.fromEntries(
//     cells.filter((cell) => cell.output).map((cell) => [`cell_${cell.index}_output`, cell.output])
//   );

//   return fillTemplate(PROMPT_QUESTION, {
//     notebook_content: JSON.stringify(notebookContent),
//     selected_cell: NO_SELECTED_CELL,
//     code_cells: JSON.stringify(codeCells),
//     executed_variables: JSON.stringify(executedVariables),
//     question_type: QUESTION_TYPE,
//     question_count: count,
//     user_input: request || DEFAULT_REQUEST,
//     notebook_structure: structure,
//   });
// }

// Turns the model's response into the fields the page displays.

export function buildQuestionPrompt({ role = 'professor', request, files, count }) {
  const selectedRole = ROLES[role] ?? ROLES.professor;

  return fillTemplate(MASTER_PROMPT, {
    role_instruction: selectedRole.instruction,
    question_count: count,
    user_input: request || DEFAULT_REQUEST,
    course_content: formatCourseMaterial(files),
  });
}

// export function parseBatch(text) {
//   const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

//   let response;
//   try {
//     response = JSON.parse(cleaned);
//   } catch {
//     throw new Error("The model's response wasn't valid JSON. Try again, or switch models.");
//   }

//   const questions = (response.questions ?? []).filter((item) => item.summary?.trim());
//   if (questions.length === 0) {
//     throw new Error("The model's response didn't include any questions. Try again, or switch models.");
//   }

//   // The prompt asks for: Question: ... Answer: ...
//   return questions.map((item) => {
//     const parts = item.summary.match(/^\s*Question:\s*([\s\S]*?)\s*Answer:\s*([\s\S]*)$/i);
//     return {
//       title: item.title,
//       question: parts ? parts[1] : item.summary,
//       answer: parts ? parts[2] : '',
//     };
//   });
// }

export function parseBatch(text) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

  let response;
  try {
    response = JSON.parse(cleaned);
  } catch {
    throw new Error("The model's response wasn't valid JSON. Try again, or switch models.");
  }

  const questions = (response.questions ?? []).filter((item) => item.question?.trim());
  if (questions.length === 0) {
    throw new Error("The model's response didn't include any questions. Try again, or switch models.");
  }

  return questions.map((item) => ({
    title: item.title,
    question: item.question,
    answer: item.answer ?? '',
  }));
}