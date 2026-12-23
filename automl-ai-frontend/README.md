# AutomatedML AI: frontend

The web app for AutomatedML AI. Upload a CSV or XLSX file, fill the gaps, convert the columns, then train and compare up to eight classifiers. No code.

Live at **[automated-ml-ai.vercel.app](https://automated-ml-ai.vercel.app/)**

<p align="center">
  <img src="./src/assets/AI-Robot.webp" alt="AutomatedML AI" width="400"/>
</p>

## What it does

- **Upload:** CSV and XLSX up to 100 MB (the server stops work after 30 seconds, so very large files can fail), with sample files, detected column types and a suggested target.
- **Explore:** distributions, missing values, rows and correlation.
- **Clean and Transform:** plan several changes, see their effect, then apply them together. Applied steps can be undone.
- **Train and Results:** eight classifiers on one split, five measures, and right and wrong predictions for each model.
- **Export:** the prepared table as CSV, plus a PDF report and a notebook made by the server.
- **Assistant:** streamed answers about the open dataset.

Missing values are always shown as missing, and filled values stay marked in every table and chart.

## Run it

```bash
npm install
npm run dev
```

The app expects the backend at `http://localhost:8000`. To use another address, set `VITE_API_BASE_URL`, for example in `.env.local`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Type check and production build |
| `npm run lint` | ESLint |
| `npm run preview` | Serves the production build |

## How it is organised

```text
src/
├── api/      Typed client for the backend, and readable errors
├── data/     Table operations, CSV reading, formatting, and the catalogue of steps and models
├── state/    Zustand stores: the open dataset, the assistant, the server's wake-up
├── ui/       Charts, data table, tabs, dialog, icons, theme
├── site/     Homepage and its 3D scene
├── app/      App shell and one file per screen
├── styles/   Colour and type tokens, then one stylesheet each for the site and the app
└── assets/   Fonts (see assets/fonts/LICENSES.md) and images
```

The server holds the real table. The browser keeps the uploaded file and repeats each step on it, so effects show at once, and compares its row count with the server after every change. Excel files with gaps and very large files are not repeated in the browser. They show summaries instead of rows.

Built with React, TypeScript, Vite, Zustand and three.js. `vercel.json` sends every page address to the app, so direct links and reloads work.

## License

MIT
