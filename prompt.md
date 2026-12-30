# GuidePilot: all the prompts, chapter by chapter

These are the 43 prompts typed into Claude Code in the course, word for word and in the same order. Copy a prompt, paste it into Claude Code in your project folder, and test the result before you send the next one.

**Before you start**

- Follow the video for the steps between the prompts, such as installing packages, adding keys and changing files by hand. The prompts expect those steps to be done.
- Some prompts name a picture, such as `mockups/06-create-guide.jpg`, or the artwork in `public/guidepilot`. Copy the `mockups` and `public/guidepilot` folders from this repo into your project first.
- Claude Code writes slightly different code each time. If something doesn't work, describe what you see and ask for a fix, or compare your code with this repo.
- Never paste a secret key into a prompt. Keep your keys in `.env.local`.

| Chapter | Title | Prompts |
| --- | --- | --- |
| 1 | [Next.js App Router Setup, Tailwind CSS, and Design System](#chapter-1-nextjs-app-router-setup-tailwind-css-and-design-system) | By hand |
| 2 | [Meet Browserbase: Cloud Browsers, API Key, and First Live Session](#chapter-2-meet-browserbase-cloud-browsers-api-key-and-first-live-session) | By hand |
| 3 | [CloudHike Backend, Drizzle Schemas, and Authentication](#chapter-3-cloudhike-backend-drizzle-schemas-and-authentication) | 3 |
| 4 | [Dashboard Navigation, Guide Management, and Settings](#chapter-4-dashboard-navigation-guide-management-and-settings) | 6 |
| 5 | [AI Guide Generator and Step Decomposition](#chapter-5-ai-guide-generator-and-step-decomposition) | 3 |
| 6 | [Browserbase Cloud Sessions and Three-Column Workspace](#chapter-6-browserbase-cloud-sessions-and-three-column-workspace) | 8 |
| 7 | [Bonus: Use Your Own OpenAI API Key](#chapter-7-bonus-use-your-own-openai-api-key) | By hand |
| 8 | [AI Voice Teacher with CloudHike Voices and Synchronized Clicks](#chapter-8-ai-voice-teacher-with-cloudhike-voices-and-synchronized-clicks) | 4 |
| 9 | [Interactive Practice Mode and DOM Assertion](#chapter-9-interactive-practice-mode-and-dom-assertion) | 3 |
| 10 | [Automatic Screenshot Capture and Cloud Storage](#chapter-10-automatic-screenshot-capture-and-cloud-storage) | 3 |
| 11 | [Video Recording Studio and WebAssembly FFmpeg Pipeline](#chapter-11-video-recording-studio-and-webassembly-ffmpeg-pipeline) | 6 |
| 12 | [Tutorial Editor and Client-Side PDF Generation Engine](#chapter-12-tutorial-editor-and-client-side-pdf-generation-engine) | 3 |
| 13 | [Notion OAuth Integration and Page Synchronization](#chapter-13-notion-oauth-integration-and-page-synchronization) | 4 |
| 14 | [Going Live: Direct Uploads and Vercel Deployment](#chapter-14-going-live-direct-uploads-and-vercel-deployment) | By hand |

## Chapter 1: Next.js App Router Setup, Tailwind CSS, and Design System

Initialize a clean Next.js TypeScript project with Tailwind CSS, shadcn/ui primitives, and brand styling.

No prompts in this chapter: the Next.js project, the brand colors and the first button, input and card components are typed step by step.

## Chapter 2: Meet Browserbase: Cloud Browsers, API Key, and First Live Session

Understand what Browserbase is and why GuidePilot needs it, run a first cloud browser from the Browserbase Playground without writing code, and save the Browserbase API key in the project.

No prompts in this chapter: we run the first cloud browser in the Browserbase Playground and save the API key.

## Chapter 3: CloudHike Backend, Drizzle Schemas, and Authentication

Deploy CloudHike PostgreSQL, connect Drizzle ORM, and build email and Google authentication.

### 3.1 Set up the CloudHike services

```text
In our CloudHike account, make a new project named guidepilot with Postgres, Auth and AI models. Wait until they run, then put their settings in .env.local. Show me only the names of the settings, never their values.
```

### 3.2 Create the database tables

```text
Set up our database with Drizzle ORM. Create tables for users, guides, steps, browser_sessions, screenshots, recordings, transcripts, templates, exports, and notion_connections, connect to our database with a pooled connection, and push the schema.
```

### 3.3 Build sign-in and sign-up

```text
Add user authentication and build the split-screen sign-in and sign-up screens. Support email registration, login with HTTP-only cookies, and Google sign-in using our Auth service. Use the artwork in public/guidepilot with illustrations/auth-sky.png on the right. After signing in, show a simple /dashboard page with the user's name and a Sign out button.
```

## Chapter 4: Dashboard Navigation, Guide Management, and Settings

Build the main dashboard views, guide management tables, template gallery, and user settings.

### 4.1 Dashboard and home screen

```text
Build the dashboard sidebar and the home screen. Show the signed-in user's name and their 3 most recent guides. When there are none yet, invite them to create the first one. Use the artwork in public/guidepilot.
```

### 4.2 My guides page

```text
Build the My guides page. Users can create, rename, favorite and delete their own guides, search and sort them, and switch the tabs. Use TanStack Query, and make deleting feel instant. Use the artwork in public/guidepilot. Create guide in the sidebar opens a small form with only a title for now.
```

### 4.3 Templates page

```text
Build the Templates page with category filter tabs including Developer. Keep the 6 templates in our database. Use template creates a draft guide with those steps and opens My guides. Use artwork in public/guidepilot.
```

### 4.4 Recordings page

```text
Build the Recordings page. List the user's own recordings from our database, with search. When there are none, say so in one friendly sentence. Use the artwork in public/guidepilot.
```

### 4.5 Settings page

```text
Build the Settings page with Profile and Voice & recording tabs. On Voice & recording add voice, language, speaking speed slider, and blur sensitive fields toggle. Save choices in our database.
```

### 4.6 Fix the step count and polish the page

_A fix we asked for after testing the app in this chapter._

```text
Guides made from a template show 0 steps. Find the cause and fix the count. Keep the open state of the Create guide form in a Zustand store, and let the blue line under the tabs slide with Framer Motion.
```

## Chapter 5: AI Guide Generator and Step Decomposition

Implement an AI-powered guide planner that generates structured multi-step browser workflows.

### 5.1 AI route that writes the steps

```text
Create a POST route at app/api/guides/generate/route.ts with the openai package, AI_BASE_URL, AI_API_KEY and the model openai/gpt-5-mini. Split a goal into browser steps that fit the chosen language and level. Each step has a title, one plain browser instruction and an expected result. Save all to our database.
```

### 5.2 Create Guide screen

```text
Build the Create Guide screen at app/dashboard/guides/new/page.tsx like mockups/06-create-guide.jpg, connected to our generate route. AI demo and From URL both create a guide. Leave out what cannot work yet: Record myself, the voice and the export switches. Use the artwork in public/guidepilot.
```

### 5.3 Guide page and error messages

```text
After a guide is created, open its page at /dashboard/guides/[id] with its title, starting URL and all steps in order. Only its owner can open it. When the AI fails, show a clear message and keep what the user typed. Create guide in the sidebar and the box on the home screen, with its text, open this form.
```

## Chapter 6: Browserbase Cloud Sessions and Three-Column Workspace

Launch remote Browserbase browser sessions, embed live views, and automate page navigation with Stagehand.

### 6.1 Keep the packages on the server

```text
Configure Next.js to treat @browserbasehq/stagehand and @browserbasehq/sdk as server external packages so they are not bundled.
```

### 6.2 Start and stop a cloud browser

```text
Create lib/browserbase.ts with @browserbasehq/sdk and @browserbasehq/stagehand; read their installed types first. Start a session at a guide's starting URL, return its Live View address, and stop it. Sessions end after 10 minutes. Add POST and DELETE at app/api/browser/route.ts, only for the guide's owner.
```

### 6.3 Do one step in the browser

```text
Add app/api/browser/step/route.ts. It does one step of the guide in the running browser. When the instruction has a web address, open it with page.goto. Give every other instruction to stagehand.act. When a step fails, return a clear message and keep the browser running.
```

### 6.4 Live demo screen

```text
Build the live demo at /demo?guide= with three columns: steps with progress on the left, the live browser in the center, and current step on the right. Add Start demo, Play, Pause, Replay step, End session, and link it from each guide.
```

### 6.5 Fix the Stagehand import

_A fix we asked for after testing the app in this chapter._

```text
Fix the server error starting a browser session by importing @browserbasehq/stagehand dynamically so its ES module runs cleanly.
```

### 6.6 Attach Stagehand first

_A fix we asked for after testing the app in this chapter._

```text
In lib/browserbase.ts, attach the browser using Stagehand.create before accessing browser.context in startGuideSession and runGuideStep.
```

### 6.7 Take control button

```text
Add a Take control button. It pauses the steps and lets the learner use the mouse in the live browser. Give back control turns the mouse off again. When the session ends or the connection is lost, show a message with Start again. End the session also when the learner leaves the page.
```

### 6.8 Start the browser only on request

_A fix we asked for after testing the app in this chapter._

```text
Open the cloud browser only when the user clicks Start demo, never when the page loads. After the start, wait until the user clicks Play.
```

## Chapter 7: Bonus: Use Your Own OpenAI API Key

Run the guide generator with an own OpenAI key by replacing three values, see what it costs, and learn who gets free daily tokens.

No prompts in this chapter: we only replace three values in `.env.local`: the API address, the API key and the model name.

## Chapter 8: AI Voice Teacher with CloudHike Voices and Synchronized Clicks

Give the live demo a voice teacher that explains each step, clicks at the moment it says the word, and answers questions by voice.

### 8.1 Voice teacher

```text
Give the live demo a voice teacher that explains each step aloud with cartesia/sonic-3.6, in the user's voice, language and speed. Use cartesia/ink-whisper to find out when each word is spoken. Replace the sample voices in Settings with real ones from /audio/voices, and limit the speed to 0.6 to 1.5.
```

### 8.2 Match the click with the voice

```text
Make the click match the voice. Find the button in the live browser before the teacher speaks, show a blue ring around it, and click when its name is spoken. Do not use fixed waiting times.
```

### 8.3 Orb, conversation and questions

```text
Finish the voice teacher like mockups/07-live-demo.jpg, with orb, waveform and conversation. Learners ask by typing or by voice, also in the middle of a step: cartesia/ink-whisper writes down their words, cartesia/sonic-3.6 speaks the answer. In Settings, let them hear each voice. Use the artwork in public/guidepilot.
```

### 8.4 Make the orb and waveform follow the real sound

_A fix we asked for after testing the app in this chapter._

```text
Make the waveform and the orb follow the real sound. Use the Web Audio API: an AnalyserNode measures the teacher's audio, and the microphone while the learner speaks. Draw the waveform as bars from these numbers and scale the orb with the loudness. They stand still when nobody speaks. The voice must stay audible.
```

## Chapter 9: Interactive Practice Mode and DOM Assertion

Build the 'Try It Yourself' practice mode that listens to user interactions and validates correct actions.

### 9.1 Practice mode

```text
Add a practice mode to the live demo. The learner does the current step in the live browser and our server checks it: find the right element with Stagehand, listen for clicks inside the cloud browser, and compare them. The right click completes the step. A wrong one gives a short hint about this step.
```

### 9.2 Practice screen

```text
Finish the practice screen: Watch demo and Try it yourself, a dashed blue box around the right element in the live browser, and Show me, which does one step and gives control back. The voice teacher says the hints.
```

### 9.3 Fix steps that only scroll

_A fix we asked for after testing the app in this chapter._

```text
When a step only scrolls the page, the teacher reads the text of the whole page as if it was a button name. In lib/browserbase.ts give a name only when the element is a button, link or form field, else null, and draw no ring then. The teacher explains such a step without a name.
```

## Chapter 10: Automatic Screenshot Capture and Cloud Storage

Capture automated viewport screenshots before and after actions, redact sensitive data, and store them in S3.

### 10.1 Private file storage

```text
Create lib/storage.ts with the S3 packages and our S3_ settings. It uploads private files and makes links that work for one hour. The bucket needs forcePathStyle and requestChecksumCalculation WHEN_REQUIRED. Add storageKey and imageHash to the screenshots table, and apply it to the database.
```

### 10.2 Screenshot after each step

```text
After each step of the live demo, take a screenshot of the cloud browser and save it. When Blur sensitive fields is on, mask passwords, card numbers and one-time codes. Skip a picture that looks the same as the last one: compare small gray fingerprints made with Sharp. A failed picture must not stop the demo.
```

### 10.3 Row of captured steps

```text
Show the captured steps in a row under the live browser, like the bottom of mockups/08-interactive-practice.jpg: small pictures with their titles and the real number of captured steps. A click opens the picture large. Only the owner of the guide can get the links. New pictures appear after each step.
```

## Chapter 11: Video Recording Studio and WebAssembly FFmpeg Pipeline

Get the real MP4 of a live demo from Browserbase, put the teacher's voice on it with FFmpeg in the browser, and play it with a transcript.

### 11.1 Save the recording and transcript

```text
When a live demo ends, make a recording of it. Ask Browserbase for the session's MP4 with bb.sessions.recording.downloads, wait until it is ready, and save it privately with lib/storage.ts. While the demo runs, keep every sentence of the teacher with its sound and start time, and save them as the transcript.
```

### 11.2 Linter setting

```text
Ignore all files in the public directory in our linter configuration so vendor assets are not checked.
```

### 11.3 Make the final video in the browser

```text
Render the final video in the browser using @ffmpeg/ffmpeg and single-thread @ffmpeg/core from our app. Add each teacher sentence to the silent MP4 at its time, copying video. Show progress, save, and redirect to /dashboard/recordings/[id].
```

### 11.4 Recording page

```text
Build the recording page at /dashboard/recordings/[id] with the player, captions, and a transcript where a click jumps to that moment. Download MP4 saves the file. Leave out the PDF side. Show all real recordings on the Recordings page.
```

### 11.5 Fix the memory use of FFmpeg

```text
In render-narrated-video.ts the silence from apad has no end, so FFmpeg fills the memory of the browser and the tab crashes with a longer recording. Make the sound exactly as long as the video: use apad=whole_dur and -t with the length of the video instead of -shortest.
```

### 11.6 Fix the error after End session

_A fix we asked for after testing the app in this chapter._

```text
When End session is clicked while a step is still running, that step shows a red error, because its browser is closed. That is not an error. In live-demo.tsx ignore every answer that arrives after the session has ended, and set the running step back to pending without a message.
```

## Chapter 12: Tutorial Editor and Client-Side PDF Generation Engine

Build an annotated step editor with Tiptap and React Konva, and generate multi-page PDF documents.

### 12.1 Guide editor

```text
Build the guide editor at /dashboard/guides/[id]/edit: the steps on the left and a Tiptap editor in the center. Save changes by itself and show Saved only when it is true. Only the owner can open it. Add an Edit button to the guide page.
```

### 12.2 Screenshot drawing tools

```text
Add the screenshot tools with React Konva: arrow, box, number, blur and text, with color and line width. Draw on the real screenshot of the step, loaded through our server. Shapes can be moved and deleted. Save them in the annotations column of screenshots, not in the picture. Leave out crop.
```

### 12.3 PDF preview

```text
Build the PDF preview at /dashboard/guides/[id]/pdf with @react-pdf/renderer: cover, steps, screenshots, live export settings, Download PDF. Use PNG art from public/guidepilot. Add an Export PDF button in the editor that links to the preview.
```

## Chapter 13: Notion OAuth Integration and Page Synchronization

Connect Notion with OAuth and save a guide as a real Notion page with its steps and pictures.

### 13.1 Connect Notion

```text
Add an Integrations tab to Settings. Connect Notion starts Notion's OAuth login and comes back to /api/notion/callback on the same address the app runs on. Keep the token on the server. When connected, show the workspace and a Disconnect button. Leave out Privacy and Billing.
```

### 13.2 Save to Notion page

```text
Add a Save to Notion page for a guide, opened from the guide page. Choose the parent page and what to include, with a live preview. Create a real page with @notionhq/client. Upload the screenshots to Notion with our drawings on them. Leave out recording link and auto-save.
```

### 13.3 Update instead of making a copy

```text
Remember which Notion page belongs to each guide. Saving the same guide again updates its page instead of making a second one.
```

### 13.4 Result page

```text
After saving, show the result page in place of the form: how many steps and screenshots were saved, the real Notion link with Copy link and Open in Notion, and our steps with Previous and Next.
```

## Chapter 14: Going Live: Direct Uploads and Vercel Deployment

Prepare the app for the internet and put it online with Vercel.

No prompts in this chapter: the front page, the direct uploads and the Vercel deployment are done step by step.

## After the course

The code in this repo also has three updates made after the recording, so it differs a little from the videos:

- A guide without a starting URL now finds its website by itself.
- The voice teacher writes and speaks its answers while they are being made.
- New steps are drafts, because the AI writes them without seeing the website. The live demo checks each step on the real page and corrects it with the real button names, and it can add a missing step or skip one that isn't needed.
