TRADING SENTINEL AI — VERCEL-READY WEB / PC SOURCE
===================================================

This package contains the web/PC source code prepared for Vercel hosting.
It does not include the separate Android application.

PROJECT STRUCTURE
-----------------
public/                  Frontend: HTML, CSS and browser JavaScript
server.js                Express backend and Gemini/Groq chart analysis
api/[...path].js         Vercel serverless entry point for /api/* requests
vercel.json              Vercel function configuration
package.json             Node.js dependencies and local start command
.env                     Local-only API configuration (blank placeholders)
.env.example             Safe configuration template
START-SENTINEL.bat       Windows local launcher
.gitignore               Excludes API keys and dependencies from Git

DEPLOY TO VERCEL
----------------
1. Extract this ZIP.
2. Open the project folder and confirm you can see public, api, server.js,
   package.json and vercel.json.
3. Keep .env private. Do NOT upload .env to GitHub.
4. Create a private GitHub repository for this project.
5. Upload the project files and folders to the repository, except .env.
   The .gitignore file is included to help prevent accidental secret uploads.
6. Sign in to Vercel and choose Add New -> Project.
7. Import the GitHub repository.
8. Use the project folder as the Root Directory. Choose Framework Preset:
   Other. Leave Build Command and Output Directory empty unless Vercel asks
   for a setting.
9. Before deploying, open Project Settings -> Environment Variables.
   Add these variables for Production (and Preview if desired):
      GEMINI_API_KEY       your Gemini API key
      GEMINI_MODEL         gemini-3.8-flash
      GROQ_API_KEY         your Groq API key
      GROQ_MODEL           qwen/qwen3.8-27b
10. Save the variables and deploy. If you change environment variables later,
    redeploy so the new values are applied.
11. Open the deployed website and test /api/health.

IMPORTANT: Never paste API keys into GitHub, public source files, screenshots
or chat messages. Add them only in Vercel Environment Variables or your
private local .env file.

RUN LOCALLY ON WINDOWS
----------------------
1. For local testing, add your own keys to .env.
2. Double-click START-SENTINEL.bat, or open Command Prompt in this folder.
3. Run:
      npm install
      npm start
4. Open http://localhost:3000.
Keep the Command Prompt window open while using the local app.

WHAT IS INCLUDED
----------------
- Gemini as primary chart-image analysis provider.
- Groq as automatic backup if Gemini fails.
- 12 requested OTC markets plus common forex/crypto choices.
- Screenshot upload and client-side image compression for Vercel's request limit.
- BUY / SELL / WAIT signals, direction and visual confidence.
- Suggested contract durations: 1m, 2m, 3m, 5m, 10m and 15m.
- Market/timeframe mismatch warning.
- Browser-local analysis history and user feedback.
- Help guide.

LIMITATIONS
-----------
- The app analyses uploaded screenshots; it does not monitor live charts.
- It does not connect to Rubik Trade or place trades.
- History is stored in the browser on that device.
- Feedback is passed as context to future analyses; it does not retrain the AI.
- Visual confidence is not win probability. Signals are estimates, not guarantees.
- Provider quotas, availability and charges depend on your API accounts.

VALIDATION
----------
The source edits were checked for JavaScript syntax. A live Vercel deployment
and real API calls still need to be tested from your own Vercel account.
