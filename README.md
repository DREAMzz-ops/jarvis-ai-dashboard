# Jarvis AI Dashboard

The public dashboard is hosted at <https://dreamzz-ops.github.io/jarvis-ai-dashboard/>.
Open **Settings** in the dashboard and enter your Cloudflare Worker URL to connect
OpenAI. The OpenAI API key belongs only in the Worker secret, never in this
repository or the dashboard.

## Deploy the OpenAI Worker

From a terminal with Node.js installed and Wrangler available:

1. Install Wrangler with `npm install --global wrangler`.
2. From this folder, run `npx wrangler login`.
3. Add your OpenAI key as a Worker secret with `npx wrangler secret put OPENAI_API_KEY`.
   Paste the key only into the secure terminal prompt.
4. Deploy with `npx wrangler deploy`.
5. Copy the `workers.dev` URL printed by Wrangler.
6. Open the dashboard, choose **Settings**, enter that URL, then select **Save and test connection**.

`wrangler.toml` configures a per-IP limit of 10 chat requests per minute and
the Worker permits browser requests only from the published dashboard origin.
The API key is sent to OpenAI from the Worker; it is not delivered to browsers.
The Worker sends `store: false` to the OpenAI Responses API.

## Voice

Jarvis uses the device browser's built-in speech recognition and speech
synthesis. Microphone access requires HTTPS and user permission. Recognition
availability varies by browser; when it is unsupported, use the text input.

## Local checks

Use `npx wrangler dev` to run the Worker locally. Add a local `.dev.vars` file
containing `OPENAI_API_KEY=...` only for local testing, and never commit that
file. The production API key should be set with `wrangler secret put`.
