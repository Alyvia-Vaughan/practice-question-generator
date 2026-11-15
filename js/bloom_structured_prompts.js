// Modular prompt strategy for Bloom's Taxonomy + Structured Outputs

export const BLOOMS_TAXONOMY_TIERS = {
  remember: {
    label: 'Remember',
    instruction: 'Recall facts, terms, and basic concepts. Verbs: Define, list, state, identify, memorize. Questions must rely strictly on direct retrieval of facts explicitly stated in the source text.'
  },
  understand: {
    label: 'Understand',
    instruction: 'Explain ideas or concepts. Verbs: Classify, describe, discuss, explain, paraphrase, summarize. Require translating concepts into alternative wording or interpreting relationships.'
  },
  apply: {
    label: 'Apply',
    instruction: 'Use information in new situations. Verbs: Calculate, solve, execute, demonstrate, implement. MUST introduce a novel scenario, dataset, or problem not explicitly solved in the source material.'
  },
  analyze: {
    label: 'Analyze',
    instruction: 'Draw connections among ideas. Verbs: Differentiate, deconstruct, diagnose, compare, contrast, inspect. Present a multi-variable structure, system, or flawed argument and ask students to isolate root causes or components.'
  },
  evaluate: {
    label: 'Evaluate',
    instruction: 'Justify a stand or decision. Verbs: Critique, judge, defend, prioritize, assess validity. Require weighing competing approaches or methodologies against explicit criteria.'
  },
  create: {
    label: 'Create',
    instruction: 'Produce new or original work. Verbs: Design, construct, formulate, propose, synthesize. Require building an original framework, script, experiment, or architectural solution.'
  }
};

const BLOOMS_MASTER_PROMPT = `
# Task Definition
You are an expert instructional designer and psychometrician analyzing course material to build rigorous practice exercises.

# Target Cognitive Tier: {blooms_label}
{blooms_instruction}

# Strict Constraints & Anti-Drift Rules
1. Cognitive Alignment: Match the cognitive demand to the requested tier ({blooms_label}). NEVER use high-level action verbs on shallow recall tasks (e.g., do not write "Analyze the definition of X").
2. Contextual Grounding: Questions must draw strictly from the provided notebook structure and course material. Do not introduce external concepts outside the scope.
3. Quality: Avoid verbatim copying from source text; create clean conceptual or code variations.

# Response Format
Respond with ONLY a valid JSON object matching the required schema:
- "title": A concise descriptive title for the question.
- "question": The practice exercise prompt for the student.
- "answer": The complete solution, correct code/value, and a brief explanation proving why it satisfies the {blooms_label} cognitive tier.

# Inputs
User Request: {user_input}
Notebook Structure: {notebook_structure}
Course Material Content: {course_content}
Number of Questions: {question_count}
`;

export const BLOOMS_QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          question: { type: 'string' },
          answer: { type: 'string' },
        },
        required: ['title', 'question', 'answer'],
        additionalProperties: false,
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
};

export function fillTemplate(template, values) {
  return template.replace(/\{\{|\}\}|\{(\w+)\}/g, (match, name) => {
    if (match === '{{') return '{';
    if (match === '}}') return '}';
    return values[name];
  });
}

function formatCourseMaterial(files) {
  return files.map((file) => `=== File: ${file.name} ===\n${file.text}`).join('\n\n');
}

export function buildStructurePrompt(files) {
  return null; 
}

export function buildBloomsQuestionPrompt({ bloomsLevel = 'apply', request, files, structure, count }) {
  const tier = BLOOMS_TAXONOMY_TIERS[bloomsLevel.toLowerCase()] || BLOOMS_TAXONOMY_TIERS.apply;

  return fillTemplate(BLOOMS_MASTER_PROMPT, {
    blooms_label: tier.label,
    blooms_instruction: tier.instruction,
    question_count: count,
    user_input: request || 'Generate practice questions.',
    notebook_structure: structure || 'None provided',
    course_content: formatCourseMaterial(files),
  });
}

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
