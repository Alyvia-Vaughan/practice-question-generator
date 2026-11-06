# Practice Question Generator

Practice Question Generator is a website that creates practice questions and answers from course files. It is the basic prototype for our DSC 180A capstone project, which builds on [ContentGen](https://github.com/dstl-lab/ContentGen-public).

Our project studies how to generate better practice questions for introductory computing courses, starting with data science coursework. For this checkpoint, we built a prototype for thetool which we plan to test on various coursework from DSC 10, 30, and 80 and score each batch on correctness, variety, contextual git, and answerability for the Quarter 1 Project. 

The site runs entirely in the browser, so it can be hosted on GitHub Pages with no server. Each user brings their own API key and can upload their own files.

## Features

- Upload course files: `.ipynb`, `.pdf`, `.py`, `.java`, `.md`, `.txt`, `.csv`, `.json`
- Describe the questions you want in a prompt box
- Generate 1 to 10 coding questions with answers (5 by default)
- Add Gemini and OpenAI keys, and switch between models
- See a token usage box (placeholder, not connected yet)

## AI and human contributions

This project used Claude (Anthropic) for implementation, under our group's direction.

- **Our group** developed the project idea, narrowed the research questions and tool scope through our proposal, and wrote the prototype outline, feature list, and scoring rubric.
- **Alyvia** gave Claude the ContentGen repository and our outline, directed the changes through prompts, chose the structured prompting approach as the baseline, published the site, and tested the functionality with real API keys and code notebooks.
- **Claude** wrote the site's code by reworking ContentGen's Python approach into JavaScript. This covers the HTML, CSS and visual design, file reading, prompt building, and Gemini and OpenAI requests. Claude also drafted this README and ran automated browser checks against simulated API responses.

The prompts in `js/prompts.js` come from ContentGen, with the changes listed under [Prompting approach](#prompting-approach). Our report's appendix documents the prompts used and how the code was tested.

## Run it on your computer

Pages that use JavaScript modules can't be opened by double-clicking `index.html`. Start a local server from this folder instead:

```powershell
py -m http.server 8000
```

Then open http://localhost:8000.

## API keys

- Never put a key in this repository. Paste it into the website instead.
- Each person uses their own key.
- Keys are saved for the current browser tab by default. Tick **Remember keys on this device** to keep them after you close it.
- Set a spending limit on your provider account. Don't use the remember option on a shared computer.

Get a key from [Google AI Studio](https://aistudio.google.com/apikey) or the [OpenAI dashboard](https://platform.openai.com/api-keys).

## Prompting approach

The tool uses ContentGen's structured prompting strategy, which has two stages:

1. `prompt_notebook` extracts the file's topics, concepts, functions, and datasets. This runs once for each set of files and model.
2. `prompt_question` uses that structure to write the batch of questions. A batch takes 2 API calls the first time and 1 after that.

`prompt_notebook` is unchanged. `prompt_question` has three additions so one call returns a whole batch:

- A batch instructions section
- A `questions` list in the response format
- A number of questions line

The values placed into the prompt also differ from ContentGen:

| Input | ContentGen | This tool |
| --- | --- | --- |
| Selected cell | The cell the user clicked | A note telling the model to use the user's request |
| Notebook content | Cells around the selected cell | All cells from all uploaded files |
| Executed variables | Variables from running the code | Outputs saved in the notebook |
| Lists of cells | Python text format | JSON |
| JSON output | A separate LLM call to fix the format | The provider's structured output |

Each request is independent, so follow-ups like "make it harder" don't see earlier questions.

## Code guide

| File | What it does |
| --- | --- |
| `index.html` | Page layout |
| `css/style.css` | Page styling |
| `js/app.js` | Connects the page to everything else |
| `js/files.js` | Turns uploaded files into cells of text |
| `js/prompts.js` | Prompt templates and output format |
| `js/providers.js` | Gemini and OpenAI requests, plus default models |
| `vendor/pdfjs/` | Library for reading PDFs |

## Troubleshooting

- **Blank page locally:** make sure you started the local server. If the browser console shows a MIME type error, the local server is sending JavaScript with the wrong file type, which happens on some Windows setups. Test on the GitHub Pages site instead.
- **Key rejected:** create a new key and paste it again. Make sure there are no extra characters.
- **Model isn't available:** choose another model. The list refreshes when you add a key.
- **Browser couldn't reach the provider:** check the browser console. A CORS error means the provider blocked the request from the web page, so it would need a small proxy server.

## Credits

The prompts are from ContentGen. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the citation and licenses.
