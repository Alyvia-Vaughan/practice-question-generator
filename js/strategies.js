// The conditions the page can run. Every strategy is built on the revised
// baseline and adds only its own block, so each one tests its own method:
//
//   contentgen  Generalized ContentGen baseline (question_prompts.js)
//   revised     Revised baseline: topic summaries, no strategy
//   dc          Revised baseline + divergent-convergent ideas (adapted from CreativeDC)
//   role-*      Revised baseline + one role (adapted from Peiling's role prototype)
//   blooms      Revised baseline + Bloom's level definitions and a preset number
//               of questions per level (adapted from Eric's prototype and AEQG)
//
// All conditions share the topic map made at upload. `call` sends one prompt
// and records its tokens and cost under a step name.

import { fillTemplate } from './template.js';
import { dataSetup } from './topic_map.js';
import { buildQuestionPrompt, parseQuestions, questionSchema } from './question_prompts.js';

// ---------- Baselines ----------

async function runBaseline(baseline, { files, topicMap, count, request, call }) {
  const prompt = buildQuestionPrompt({ baseline, files, topicMap, count, request });
  const result = await call({ prompt, schema: questionSchema(), step: 'questions' });
  return { questions: parseQuestions(result.text, { topicMap, files }) };
}

// ---------- DC: divergent-convergent (Nguyen, Tschiatschek & Singla 2025) ----------
//
// CreativeDC does both phases in one prompt, once per task, with a theme like
// "Cooking". Our adaptation:
//   - Two calls instead of one per question, because our tool writes the whole
//     batch in one call (separate calls gave similar questions).
//       Call 1 (divergent): brainstorm ideas for each topic.
//       Call 2 (convergent): the revised baseline question prompt, plus the
//       ideas and CreativeDC's convergent instructions.
//   - The "theme" is each topic's data: the brainstorm sees topic names, dataset
//     names, and the parts of the material that create the datasets (so ideas
//     fit the real columns), but not the topic excerpts or code examples. Like
//     CreativeDC, it ignores the programming concepts. A topic with no dataset
//     brainstorms around its subject matter instead.
//   - Ideas are numbered, and each question records the idea it used (ideaId),
//     so you can check whether the questions follow the ideas.
// The divergent and convergent wording is kept as close to CreativeDC's as the
// change from theme to topic data allows.

const PROMPT_BRAINSTORM = `
# Task
You are an educational content generator helping write practice questions for course material ({material_description}). In this step you only brainstorm ideas. You do not write questions yet.

# Divergent Thinking Phase
For each topic below, think about only the data the topic is taught with and list down wildly different and underexplored elements, objects, scenarios, or situations that are relevant. Ignore the required programming concepts in this phase. Push for unusual, surprising, unconventional, and diverse ideas. Explore the creative space related to the data as much as possible.
- If a topic has no dataset, think about the subject matter of the topic instead (for example, real situations where that idea or data structure would be used).
- Every idea must be possible with the columns, fields, and values shown in the data setup.
- Write each idea as one short sentence.
- Give at least {ideas_per_topic} ideas for each topic.

# Response Format
Respond with ONLY a valid JSON object in this format:
{{"ideas": [{{"id": 1, "topic": "<topic name exactly as listed>", "idea": "<one sentence>"}}]}}
Number the ideas 1, 2, 3, and so on across all topics.

# Topics
{topic_list}

# Data Setup
{data_setup}
`;

const DC_CONVERGENT = `
# Brainstormed Ideas
These ideas were brainstormed for each topic without looking at the code:
{idea_list}

# Convergent Thinking Phase
For each question, select one idea from the brainstormed ideas for that question's topic and connect it with the topic's concepts, functions, and datasets to create the question. Make sure the question does not require any concepts other than those of its topic. If an idea does not work, go back, select another idea, and try again. Select ideas that are as different from each other as possible, not just the first ideas listed. Put the id of the idea you used in ideaId, or 0 if no idea worked.
`;

const IDEA_SCHEMA = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          topic: { type: 'string' },
          idea: { type: 'string' },
        },
        required: ['id', 'topic', 'idea'],
        additionalProperties: false,
      },
    },
  },
  required: ['ideas'],
  additionalProperties: false,
};

const IDEA_FIELD = {
  ideaId: { schema: { type: 'integer' }, example: '<id of the brainstormed idea used, or 0>' },
};

// At least 4 ideas per topic, and about twice as many ideas as questions overall.
const ideasPerTopic = (count, topicCount) => Math.max(4, Math.ceil((2 * count) / Math.max(1, topicCount)));

const TYPE_NAMES = {
  notebook: 'a Jupyter notebook', pdf: 'a PDF', code: 'a source code file',
  markdown: 'a Markdown file', text: 'a text file', csv: 'a CSV data file', json: 'a JSON file',
};

function parseIdeas(text) {
  try {
    const ideas = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')).ideas ?? [];
    if (ideas.length) return ideas;
  } catch {
    // Falls through to the error below.
  }
  throw new Error("The brainstorm response didn't include any ideas. Try again, or switch models.");
}

export function buildBrainstormPrompt({ files, topicMap, count }) {
  // Same topics the revised baseline sends: every topic with a location.
  const topics = topicMap.topics.filter((topic) => topic.sources.length > 0);
  return fillTemplate(PROMPT_BRAINSTORM, {
    material_description: files.map((file) => `${file.name}, ${TYPE_NAMES[file.fileType]}`).join('; '),
    ideas_per_topic: ideasPerTopic(count, topics.length),
    topic_list: topics.map((topic) => `- ${topic.topic} (datasets: ${topic.datasets.join(', ') || 'none'})`).join('\n'),
    data_setup: dataSetup(topics, files, { includeExcerpts: true }) || '(No datasets are created in the material.)',
  });
}

// Groups the ideas under their topics, for the convergent step.
export function ideaList(ideas, topicMap) {
  const names = topicMap.topics.map((topic) => topic.topic);
  const key = (name) => (name ?? '').trim().toLowerCase();
  const groups = new Map(names.map((name) => [key(name), { name, lines: [] }]));
  for (const idea of ideas) {
    if (!groups.has(key(idea.topic))) groups.set(key(idea.topic), { name: idea.topic, lines: [] });
    groups.get(key(idea.topic)).lines.push(`  ${idea.id}. ${idea.idea}`);
  }
  return [...groups.values()]
    .filter((group) => group.lines.length)
    .map((group) => `${group.name}:\n${group.lines.join('\n')}`)
    .join('\n');
}

async function runDc({ files, topicMap, count, request, call }) {
  const brainstorm = await call({
    prompt: buildBrainstormPrompt({ files, topicMap, count }), schema: IDEA_SCHEMA, step: 'brainstorm',
  });
  const ideas = parseIdeas(brainstorm.text);

  const prompt = buildQuestionPrompt({
    baseline: 'revised', files, topicMap, count, request,
    addOn: fillTemplate(DC_CONVERGENT, { idea_list: ideaList(ideas, topicMap) }),
    extraFields: IDEA_FIELD,
  });
  const result = await call({ prompt, schema: questionSchema(IDEA_FIELD), step: 'questions' });

  const byId = new Map(ideas.map((idea) => [idea.id, idea.idea]));
  const questions = parseQuestions(result.text, { topicMap, files }).map((question) => ({
    ...question,
    idea: byId.get(question.ideaId) ?? '',
  }));
  return { questions, ideas };
}

// ---------- Roles (role prompting) ----------
//
// ContentGen's opening line stays unchanged, and one "# Role & Pedagogical
// Style" block is added after it: "Write these questions from the perspective
// of <role>" plus the role's three style lines. This matches the other
// strategies (base prompt unchanged + one added block). Nothing else changes:
// no brainstorm, no Bloom's levels. Each role is its own dropdown option, so a batch records which role
// made it.
// Professor and researcher are Peiling's wording from js/role_prompts.js, with
// her "You are a ..." line turned into a perspective. The group replaced her
// middle and high school teacher roles with a TA and a peer, written in the
// same format.

export const ROLES = {
  professor: {
    label: 'University Professor',
    perspective: 'a rigorous university professor writing exam and problem-set questions.',
    style: `- Emphasize deep conceptual synthesis, edge cases, and multi-step problem solving.
- Require students to apply principles to slightly novel scenarios rather than surface recall.
- Write concise, formal academic explanations in the answers.`,
  },
  researcher: {
    label: 'Academic Researcher',
    perspective: 'a senior researcher mentoring graduate students.',
    style: `- Focus on underlying assumptions, methodology, trade-offs, and limitations in the material.
- Ask analytical, debugging, or experimental-design questions ("What happens if X breaks?", "Why choose A over B?").
- Treat the student as a peer capable of critical evaluation.`,
  },
  ta: {
    label: 'Teaching Assistant',
    perspective: 'a teaching assistant for this course who runs discussion sections and office hours.',
    style: `- Write the kind of practice problems you would put on a discussion worksheet to prepare students for homework and exams.
- Target the steps where students in this course commonly get stuck or make mistakes.
- Keep questions concrete and closely tied to what was covered in lecture.`,
  },
  peer: {
    label: 'Peer (classmate)',
    perspective: 'a student in this course writing practice questions for your study group and project teammates.',
    style: `- Write questions you and your classmates would actually find useful when reviewing before an exam.
- Use plain, informal language, as one student explaining to another.
- Focus on the parts of the material that are easy to mix up or forget.`,
  },
};

async function runRole(roleId, { files, topicMap, count, request, call }) {
  const prompt = buildQuestionPrompt({ baseline: 'revised', files, topicMap, count, request, role: ROLES[roleId] });
  const result = await call({ prompt, schema: questionSchema(), step: 'questions' });
  return { questions: parseQuestions(result.text, { topicMap, files }) };
}

// ---------- Bloom's taxonomy (target levels) ----------
//
// Replicates the AEQG approach (arXiv 2408.04394): every question has a preset
// target level, the prompt explains the six levels, and the model must write
// to the target. The batch is split evenly across the six levels, so the
// question count must be a multiple of 6 (12 = 2 per level).
// The level guidelines are Eric's wording from js/bloom_structured_prompts.js.
// Left out of his prompt so Bloom's tests only Bloom's: "advanced ... rigorous"
// (role-like wording), and his scaffolding / "relevant differences" lines
// (his versions of the insertion lines removed from the shared prompt).
// No example questions per level: deferred to Q2, to be taken from lecture
// materials or written by instructors.
// Each question returns its target level in bloomLevel, so scorers' level
// sorting can be compared with the target.

export const BLOOM_LEVELS = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'];

const BLOOMS_BLOCK = `
# Bloom's Taxonomy Level & Pedagogical Goal
Level Guidelines:
- Remember: Retrieve, recall, or recognize baseline facts, function names, or syntax.
- Understand: Explain ideas, interpret code behavior, or summarize data transformations.
- Apply: Execute or implement a function/method in a similar or slightly modified context.
- Analyze: Break information into parts, inspect intermediate variables, compare outputs, or debug anomalies.
- Evaluate: Justify a decision, select the optimal approach among alternatives, or critique a methodology.
- Create: Design a novel data pipeline, combine multiple functions, or build an original transformation from scratch.

Target Levels: write exactly {per_level} questions for each of the six levels (Remember, Understand, Apply, Analyze, Evaluate, Create), {count} questions in total. Ensure each generated question strictly matches the cognitive demand of its target Bloom's Taxonomy level. Put the target level of each question in bloomLevel.
`;

const BLOOM_FIELD = {
  bloomLevel: {
    schema: { type: 'string', enum: BLOOM_LEVELS },
    example: '"Remember" | "Understand" | "Apply" | "Analyze" | "Evaluate" | "Create"',
  },
};

export function buildBloomsBlock(count) {
  if (!Number.isInteger(count) || count % BLOOM_LEVELS.length !== 0) {
    throw new Error(`Bloom's needs a question count that is a multiple of 6 (6, 12, 18, ...), one share per level. You asked for ${count}.`);
  }
  return fillTemplate(BLOOMS_BLOCK, { per_level: count / BLOOM_LEVELS.length, count });
}

async function runBlooms({ files, topicMap, count, request, call }) {
  const prompt = buildQuestionPrompt({
    baseline: 'revised', files, topicMap, count, request,
    addOn: buildBloomsBlock(count),
    extraFields: BLOOM_FIELD,
  });
  const result = await call({ prompt, schema: questionSchema(BLOOM_FIELD), step: 'questions' });
  const questions = parseQuestions(result.text, { topicMap, files });

  // How many questions the model actually wrote per target level, to check
  // against the preset split.
  const levelCounts = Object.fromEntries(BLOOM_LEVELS.map((level) => [level, 0]));
  for (const question of questions) {
    if (question.bloomLevel in levelCounts) levelCounts[question.bloomLevel] += 1;
  }
  return { questions, levelCounts };
}

// ---------- The dropdown ----------

export const CONDITIONS = {
  contentgen: { label: 'ContentGen baseline (generalized)', run: (args) => runBaseline('contentgen', args) },
  revised: { label: 'Revised baseline (topic summaries)', run: (args) => runBaseline('revised', args) },
  dc: { label: 'Revised + DC (divergent-convergent)', run: runDc },
  blooms: { label: "Revised + Bloom's (target levels)", run: runBlooms },
  ...Object.fromEntries(
    Object.entries(ROLES).map(([id, role]) => [
      `role-${id}`,
      { label: `Revised + Role: ${role.label}`, run: (args) => runRole(id, args) },
    ])
  ),
};
