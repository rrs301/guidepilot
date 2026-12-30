# GuidePilot

GuidePilot turns a goal into a step-by-step browser guide. It opens a real cloud browser, shows each step live, explains it with an AI voice teacher, and lets the learner practise the step.

Built with Next.js 16, React 19, TypeScript, Tailwind CSS, shadcn/ui, Drizzle ORM, Browserbase and Stagehand. CloudHike hosts the Postgres database, sign-in, file storage, AI models and voices.

## Prompts used in the course

Every Claude Code prompt from the course is in **[prompt.md](prompt.md)**, chapter by chapter and ready to copy: 43 prompts from the database to the Notion export. Use them to build the app yourself along with the video.

## Run it on your computer

1. Install the packages:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local`, then fill in your own values:

   ```bash
   cp .env.example .env.local
   ```

   | Values | Where to get them |
   | --- | --- |
   | `BROWSERBASE_API_KEY` | Browserbase |
   | `DATABASE_URL`, `DIRECT_URL` | CloudHike, Postgres |
   | `AUTH_…` | CloudHike, Auth |
   | `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | CloudHike AI, or OpenAI |
   | `S3_…` | CloudHike, Storage |
   | `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET` | A Notion integration, for saving guides to Notion |

3. Create the database tables and add the templates:

   ```bash
   npm run db:push
   npm run db:seed
   ```

4. Start the app and open http://localhost:3000:

   ```bash
   npm run dev
   ```

## Deploy

Deploy the project to Vercel and add the same values under Environment Variables. Never commit `.env.local`.
