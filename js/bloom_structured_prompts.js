
// The ContentGen "structured + Bloom's Taxonomy" prompting strategy, which extends
// the two-stage prompting flow to target specific cognitive levels for generated questions.
//
// Combines PROMPT_NOTEBOOK from the base strategy with an extended PROMPT_QUESTION_BLOOMS
// template that enforces cognitive rigor according to Bloom's Taxonomy.
 
import { fillTemplate } from './prompts.js';
 
// Local copies of helpers that prompts.js keeps private (same approach as dc_prompts.js).
// Same patterns ContentGen uses to find cells that load a dataset.
const LOADS_DATA = /(pd\.read_(csv|excel|json|html)\(|sns\.load_dataset\(|pd\.DataFrame\(|pd\.DataFrame\.from_dict\(|pd\.DataFrame\.from_records\()/;
const DATAFRAME_NAME = /(\b\w+)\s*=\s*(?:pd\.read_\w+\(|sns\.load_dataset\(|pd\.DataFrame\()/;
 
// Puts every file's cells in one list, numbered from 1 like ContentGen.
function allCells(files) {
  return files.flatMap((file) => file.cells).map((cell, index) => ({ ...cell, index: index + 1 }));
}
 
// Extended prompt template incorporating Bloom's Taxonomy targeting.
const PROMPT_QUESTION_BLOOMS = `
# Task Definition
You are an advanced educational content generator analyzing a Jupyter notebook lecture to create rigorous practice exercises mapped to specific levels of Bloom's Taxonomy.
 
# Context
I will provide you with:
- The complete notebook content including text and code cells
- The currently selected cell that should serve as a reference
- Variables and outputs from executed code cells
- The question type being requested
- The target Bloom's Taxonomy level and its pedagogical focus
- A structured summary of the notebook's organization (each topic includes: concepts, functions, and datasets)
 
# Bloom's Taxonomy Level & Pedagogical Goal
Target Level: {blooms_level}
Level Guidelines:
- Remember: Retrieve, recall, or recognize baseline facts, function names, or syntax.
- Understand: Explain ideas, interpret code behavior, or summarize data transformations.
- Apply: Execute or implement a function/method in a similar or slightly modified context.
- Analyze: Break information into parts, inspect intermediate variables, compare outputs, or debug anomalies.
- Evaluate: Justify a decision, select the optimal approach among alternatives, or critique a methodology.
- Create: Design a novel data pipeline, combine multiple functions, or build an original transformation from scratch.
 
# Instructions
1. Analyze the full notebook using both \`notebook_content\` and \`notebook_structure\` to determine the context of the selected cell:
   - Use the cell index to identify which topic (from the notebook structure) the selected cell belongs to.
   - Consider the surrounding markdown and code cells to understand the educational goal and logical scope.
   - Ensure the generated question strictly matches the cognitive demand of the target **Bloom's Taxonomy level ({blooms_level})**.
 
2. Generate a new code example that:
   - Does not repeat the exact code as the selected cell!
   - Follows a structure appropriate for the Bloom's level (e.g., scaffolding for Apply vs. open-ended synthesis for Create).
   - Implements related concepts with relevant differences.
   - Uses existing datasets/DataFrames from the executed variables.
   - Assumes numpy has been imported as \`np\`.
   - Uses the same library (\`pd\` or \`bpd\`) as the user's notebook.
 
3. Create a concise lecture question that:
   - Is directly related to the notebook content and targeted at the specified Bloom's level.
   - Has your generated code as the correct answer.
   
4. JSON Formatting notes:
   - The summary portion of the response should be in one line (use \\n for line breaks).
   - Escape backslashes and double quotes properly to ensure valid JSON parsing.
 
# Batch Instructions
Generate the number of questions listed under Number of questions, following the instructions above. Each question must target the specified Bloom's level while covering different concepts, functions, or datasets.
 
# Response Format
Respond with ONLY a valid JSON string in this exact format (DO NOT add anything extra to the response):
{{
  "questions": [
    {{
      "indexToInsert": notebook.activeCellIndex,
      "title": "Brief descriptive title for this question",
      "summary": "Question: [Your question here]\\n\\nAnswer:\\n\`\`\`python\\n[Your code here]\\n\`\`\`"
    }}
  ]
}}
 
# Generate valid JSON only. Follow these rules strictly for escaping characters and use double quotes for all keys and string values.
 
Use these valid escape sequences in all JSON strings:
\\ → backslash
" → double quote
\\/ → forward slash (optional)
\\n → newline
\\t → tab
 
Do NOT use single quotes (') for keys or string values.
 
# Notebook Details
Notebook content: {notebook_content}
Current Selected Cell: {selected_cell}
Code cells: {code_cells}
Executed code variables: {executed_variables}
Question type: {question_type}
Target Bloom's Level: {blooms_level}
Number of questions: {question_count}
User question: {user_input}
Notebook structure: {notebook_structure}
`;
 
// Schema for validating the output response format
export const BLOOMS_QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          indexToInsert: { type: 'integer' },
          title: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['indexToInsert', 'title', 'summary'],
        additionalProperties: false,
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
};
 
const QUESTION_TYPE = 'coding';
const NO_SELECTED_CELL = '(No cell selected. Use the User question to choose the relevant topic and cells.)';
const DEFAULT_REQUEST = 'Generate a practice question based on this notebook.';
 
// Stage 1: Re-exported structure prompt builder from base implementation
export { buildStructurePrompt } from './prompts.js';
 
// Stage 2: Question prompt builder incorporating Bloom's Taxonomy metadata
export function buildBloomsQuestionPrompt({ request, files, structure, count, bloomsLevel = 'Apply' }) {
  const cells = allCells(files);
 
  const notebookContent = cells.map(({ index, content }) => ({ index, content }));
 
  const codeCells = cells
    .filter((cell) => cell.type === 'code')
    .map(({ index, content }) => ({
      index,
      content,
      isDataLoading: LOADS_DATA.test(content),
      dataframeVar: content.match(DATAFRAME_NAME)?.[1] ?? null,
    }));
 
  const executedVariables = Object.fromEntries(
    cells.filter((cell) => cell.output).map((cell) => [`cell_${cell.index}_output`, cell.output])
  );
 
  return fillTemplate(PROMPT_QUESTION_BLOOMS, {
    notebook_content: JSON.stringify(notebookContent),
    selected_cell: NO_SELECTED_CELL,
    code_cells: JSON.stringify(codeCells),
    executed_variables: JSON.stringify(executedVariables),
    question_type: QUESTION_TYPE,
    blooms_level: bloomsLevel,
    question_count: count,
    user_input: request || DEFAULT_REQUEST,
    notebook_structure: structure,
  });
}
 
// Re-export batch parser logic
export { parseBatch } from './prompts.js';
 