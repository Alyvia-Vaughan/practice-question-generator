# Practice Question Generator

Practice Question Generator is a website that creates practice questions and answers from course files. It is the tool for our DSC 180A capstone Quarter 1 project, which builds on [ContentGen](https://github.com/dstl-lab/ContentGen-public).

Our project studies how prompting strategies affect the variety and quality of generated practice questions for introductory computing courses. The tool generalizes ContentGen's structured prompting to any course file, and compares two baselines and three prompting strategies (divergent-convergent, role prompting, and Bloom's taxonomy) on material from DSC 10, 30, and 80.

The site runs entirely in the browser, so it can be hosted on GitHub Pages with no server. Each user brings their own API key and uploads their own files.

## Features

- Upload course files: `.ipynb`, `.pdf`, `.py`, `.java`, `.md`, `.txt`, `.csv`, `.json`
- A topic map of the files is made once at upload and shown in the sidebar, with where each topic is taught
- Choose a condition (baseline or strategy) and generate 1 to 30 questions with answers (12 by default)
- Questions are mostly coding; conceptual questions get written answers
- Each question shows its topic and where in the files that topic is taught
- Add Gemini and OpenAI keys, and switch between models
- A usage box shows tokens and estimated cost per request, with a copyable log
- Copy JSON on each batch saves its settings, topic map, and questions
- Every batch is saved in the browser for grading; **Export for grading** downloads blind grading documents and a key (see below)

## How it works

Every condition makes the same first call and shares its result:

1. **Topic map** (`js/topic_map.js`): ContentGen's structure prompt, generalized for any file type. The file is split into numbered units (notebook cells, PDF pages, ~40-line chunks of code or text, Markdown sections), and the model lists the topics with their concepts, functions, datasets, and which units teach them. It runs once per set of files and model.

2. **Questions** (`js/question_prompts.js`, `js/strategies.js`): one call writes the whole batch. The conditions differ only as shown:

| Condition | Material sent | Added to the prompt | Calls after the topic map |
| --- | --- | --- | --- |
| ContentGen baseline (generalized) | Whole material, code units, saved outputs, topic map JSON | Nothing | 1 |
| Revised baseline (topic summaries) | One summary per topic with only that topic's excerpt, plus the units that create its datasets | Nothing | 1 |
| Revised + DC (divergent-convergent) | Same as revised | A brainstorm call first (ideas per topic, ignoring programming concepts), then the ideas and convergent instructions; each question records the idea it used | 2 |
| Revised + Role (Professor, Researcher, TA, Peer) | Same as revised | A role and style block after the opening line | 1 |
| Revised + Bloom's (target levels) | Same as revised | Definitions of the six levels and an even split of questions across them (count must be a multiple of 6); each question records its target level | 1 |

In every condition the model chooses which topics to cover. Each request is independent, so follow-ups like "make it harder" don't see earlier questions.

### Changes from ContentGen's prompts

These apply to every condition, so the comparison stays fair:

- Notebook and cell wording is generalized to any course material, with a short note on where to look in each uploaded file type.
- Topic locations are recorded as a file number plus first and last unit, so a topic can span files.
- ContentGen writes questions to insert beside a cell the instructor selected. This tool writes standalone practice, so the insertion-specific lines ("follows a similar structure to the selected cell", "minor but relevant differences") are removed.
- Answers match the question: code when the student writes or fixes code, a written explanation when the question asks why, how, or to compare. Questions stay mostly coding.
- The JSON-fixing call is replaced by the provider's structured output, and a batch section lets one call return the whole batch.

## Export for grading

Every generated batch is saved in the browser (it survives a page refresh) and listed under **Saved for grading** in the sidebar. **Export for grading** downloads three files, named after the course file:

| File | For | Contents |
| --- | --- | --- |
| `<file>_questions_for_grading.html` | Graders | Every question, shuffled across batches, numbered 1 to N, with its answer. No condition, target Bloom's level, DC idea, or topic. |
| `<file>_batches_for_grading.html` | Graders, after individual grading | The same questions grouped into their batches, each under a blind letter, for grading variety. Question numbers match the first file. |
| `<file>_grading_key.csv` | Whoever generated the questions | One row per question number: its batch letter, condition, model, topic and location, target Bloom's level, DC idea, and the batch's tokens and cost. Use it to match grades back to conditions. |

Each document shows the file(s) the questions came from at the top. Export once per course file: generate every condition for that file, export, then **Clear saved batches** before the next file. Batch tokens and cost count only that batch's question calls; a topic map made in the same request is listed separately.

## Reproducing our Quarter 1 results

**Data.** Course files are in `data/lecture_files/`. We generated questions from one lecture per course:

- DSC 10: `data/lecture_files/dsc10/lec25/lec25.ipynb`
- DSC 30: `data/lecture_files/dsc30/Lecture18-hash table-SU26.pdf`
- DSC 80: `data/lecture_files/dsc80/lec18/lec18-live.ipynb`

The generated questions we graded are in `data/q1_generated_questions/` (one questions document and one batches document per course).

**Dependencies.** A web browser, Python 3 (only to run the local server), Node.js 20+ (only for the offline checks), and a Gemini API key. No packages need to be installed.

**Steps.** For each of the three files:

1. Start the site with `py -m http.server 8000` and open http://localhost:8000.
2. Add a Gemini key and choose the model `gemini-3.5-flash-lite`.
3. Upload the lecture file and wait for the topic map.
4. Set Questions to 6 and generate once with each of the 8 conditions: ContentGen baseline, Revised baseline, Revised + DC, the four Revised + Role conditions, and Revised + Bloom's.
5. Click **Export for grading**, then **Clear saved batches** before the next file.

Model output varies between runs, so rerunning produces different questions. The files in `data/q1_generated_questions/` are the exact questions we graded.

## Run it on your computer

Pages that use JavaScript modules can't be opened by double-clicking `index.html`. Start a local server from this folder instead:

```powershell
py -m http.server 8000
```

Then open http://localhost:8000.

## Check the prompts without an API key

Requires [Node.js](https://nodejs.org) 20 or newer. From this folder:

```powershell
node tests/check_baselines.mjs
node tests/check_export.mjs
```

The first reads the sample files in `tests/fixtures/`, builds every prompt from a hand-written topic map, and checks that each condition differs from the revised baseline only by its own block. Add `--print` to see the full prompts. The second checks that the grading export numbers questions without gaps, hides the condition, target level, DC idea, and topic from the grading documents, and keeps them in the key. Both end with `All checks passed` and don't call a model.

## API keys

- Never put a key in this repository. Paste it into the website instead.
- Each person uses their own key.
- Keys are saved for the current browser tab by default. Tick **Remember keys on this device** to keep them after you close it.
- Set a spending limit on your provider account. Don't use the remember option on a shared computer.

Get a key from [Google AI Studio](https://aistudio.google.com/apikey) or the [OpenAI dashboard](https://platform.openai.com/api-keys).

## Code guide

| File | What it does |
| --- | --- |
| `index.html` | Page layout |
| `css/style.css` | Page styling |
| `js/app.js` | Connects the page to everything else |
| `js/files.js` | Splits uploaded files into numbered units with locations |
| `js/topic_map.js` | Topic map prompt, plus the excerpt and data setup helpers |
| `js/question_prompts.js` | The shared question prompt for both baselines, with hooks for strategies |
| `js/strategies.js` | The conditions: baselines, DC, roles, and Bloom's |
| `js/export.js` | Builds the grading documents and key from saved batches |
| `js/template.js` | Fills placeholders in prompt templates |
| `js/providers.js` | Gemini and OpenAI requests, plus default models |
| `js/pricing.js` | Estimated cost per call |
| `tests/` | Offline prompt checks and sample files |
| `prototypes/` | Earlier prototypes, kept for reference (see its README) |
| `vendor/pdfjs/` | Library for reading PDFs |

## Troubleshooting

- **Blank page locally:** make sure you started the local server. If the browser console shows a MIME type error, the local server is sending JavaScript with the wrong file type, which happens on some Windows setups. Test on the GitHub Pages site instead.
- **Key rejected:** create a new key and paste it again. Make sure there are no extra characters.
- **Model isn't available:** choose another model. The list refreshes when you add a key.
- **"Server problem" or "high demand":** the provider is overloaded. Wait a minute and try again; the topic map is kept, so only the question call is repeated.
- **Bloom's count error:** Bloom's needs a multiple of 6 questions (6, 12, 18, ...).
- **Browser couldn't reach the provider:** check the browser console. A CORS error means the provider blocked the request from the web page, so it would need a small proxy server.

## AI and human contributions

This project used Claude (Anthropic) for implementation, under our group's direction.

- **Our group** developed the project idea, research questions, tool scope, and evaluation rubric, and chose the prompting strategies from our literature review.
- **Peiling** designed the role prompting prototype; the professor and researcher roles are her wording. **Eric** designed the Bloom's taxonomy prototype; the level guidelines are his wording.
- **Alyvia** directed the tool's design through prompts: the generalized topic map, sending only each topic's material, the divergent-convergent adaptation of CreativeDC, the prompt changes from ContentGen, and the conditions to compare. She reviewed the prompt wording, tested each condition with real API keys and course files, and published the site.
- **Claude** wrote the site's code by reworking ContentGen's Python approach into JavaScript, then built the topic map, the conditions, and the offline checks. Claude also drafted this README and ran automated browser checks against simulated API responses.

## Credits

The structure and question prompts are adapted from ContentGen. The divergent-convergent prompts are adapted from CreativeDC (Nguyen, Tschiatschek & Singla, 2025). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the citation and licenses.
