# Earlier prototypes

These are the group's earlier prototypes, kept for reference. The current tool is the main page (`../index.html`). None of these pages are linked from it, but they still work from a local server at `localhost:8000/prototypes/<page>.html`, or on GitHub Pages at the same path.

| Page | What it was |
| --- | --- |
| `index_original.html` | The checkpoint 1 tool: ContentGen's two structured prompts, sent almost unchanged, notebook-focused |
| `index_roles.html` | Peiling's role prompting prototype (middle school teacher, high school teacher, professor, researcher) |
| `index_dc.html` | Alyvia's first divergent-convergent prototype (structure, brainstorm, and question calls) |
| `index_blooms.html` | Eric's Bloom's taxonomy prototype (one target level per request) |

Their code is in `js/`. They share the file reader, providers, and pricing with the current tool (`../js/`). `js/prompts.js` holds ContentGen's original prompts; the offline checks (`../tests/check_baselines.mjs`) compare the current prompts against it.
