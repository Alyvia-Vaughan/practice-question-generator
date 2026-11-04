# Practice Question Generator

A static website that generates practice questions and answers from course files. Users bring their own Gemini or OpenAI API key, and everything runs in the browser, so it can be hosted on GitHub Pages with no server.

This is the basic prototype for our DSC 180A project, which builds on ContentGen.

## Features

- Upload course files: `.ipynb`, `.pdf`, `.py`, `.java`, `.md`, `.txt`, `.csv`, `.json`
- Describe the questions you want in a prompt box
- Generate a batch of questions with answers (5 by default)
- Add Gemini and OpenAI keys, and switch between models
- Token usage box (placeholder, not connected yet)

## Run it on your computer

Pages that use JavaScript modules can't be opened by double-clicking `index.html`. Start a local server from this folder instead:

```powershell
py -m http.server 8000
```

Then open http://localhost:8000.

## Publish it on GitHub Pages

1. Push these files to the `main` branch of a GitHub repository.
2. In the repository, go to **Settings > Pages**.
3. Under **Source**, choose **Deploy from a branch**.
4. Choose `main` and `/ (root)`, then click **Save**.
5. After a minute or two, the site appears at `https://<username>.github.io/<repo>/`.

GitHub Pages on a private repository needs a paid plan or GitHub Education benefits. Public repositories work on any plan.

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
| `js/files.js` | Turns uploaded files into text |
| `js/prompts.js` | Prompt template and output format |
| `js/providers.js` | Gemini and OpenAI requests, plus default models |
| `vendor/pdfjs/` | Library for reading PDFs |

Common changes:

- **Edit the prompt:** change `SYSTEM_PROMPT` in `js/prompts.js`.
- **Change the default models:** edit the lists at the top of `js/providers.js`.
- **Connect the token box:** follow the comment in `generate()` in `js/app.js`. Both providers already return token counts.
- **Add a provider:** add an adapter to `js/providers.js`, then a key field to `index.html`.

## How it differs from ContentGen

- It reads saved notebook outputs instead of running notebook code.
- The user describes the focus in the prompt instead of selecting a cell.
- It uses the provider's structured output feature instead of a second LLM call to fix the JSON.
- Each request is independent, so follow-ups like "make it harder" don't see earlier questions.

## Troubleshooting

- **Blank page locally:** make sure you started the local server. If the browser console shows a MIME type error, the local server is sending JavaScript with the wrong file type, which happens on some Windows setups. Test on the GitHub Pages site instead.
- **Key rejected:** create a new key and paste it again. Make sure there are no extra characters.
- **Model isn't available:** choose another model. The list refreshes when you add a key.
- **Browser couldn't reach the provider:** check the browser console. A CORS error means the provider blocked the request from the web page, so it would need a small proxy server.

## Credits

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
