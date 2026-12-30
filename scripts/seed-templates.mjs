// Seeds GuidePilot's 6 built-in templates. Safe to run again: rows are matched by slug.
// Run with: npm run db:seed
import pg from "pg";

const templates = [
  {
    slug: "quick-start",
    name: "Quick start",
    category: "Developer",
    description: "Get someone from zero to a working setup in a few minutes.",
    content: {
      tagline: "Get up and running in minutes",
      image: "/guidepilot/templates/quick-start.svg",
      steps: [
        { title: "Open the app", description: "Go to the sign-in page and log in.", action: "navigate" },
        { title: "Create your first project", description: "Click New project and give it a name.", action: "click" },
        { title: "Connect your data", description: "Pick a source and paste the connection details.", action: "type" },
        { title: "Run it once", description: "Press Run and wait for the green check.", action: "click" },
        { title: "Share the result", description: "Copy the link and send it to your team.", action: "other" },
      ],
    },
  },
  {
    slug: "product-tour",
    name: "Product tour",
    category: "Onboarding",
    description: "Walk new users through the features that matter most.",
    content: {
      tagline: "A guided tour of key features",
      image: "/guidepilot/templates/product-tour.svg",
      steps: [
        { title: "Start on the dashboard", description: "Point out where everything lives.", action: "navigate" },
        { title: "Show the main feature", description: "Open it and explain what problem it solves.", action: "click" },
        { title: "Customize a setting", description: "Change one option so they see it is theirs.", action: "select" },
        { title: "Find help", description: "Show the help menu and where to ask questions.", action: "hover" },
        { title: "Next steps", description: "Suggest what to try on their own.", action: "other" },
      ],
    },
  },
  {
    slug: "developer-guide",
    name: "Developer guide",
    category: "Developer",
    description: "Explain how to integrate, extend and build on your product.",
    content: {
      tagline: "Integrate, extend, and build",
      image: "/guidepilot/templates/developer-guide.svg",
      steps: [
        { title: "Create an API key", description: "Open Settings → API keys and create a new key.", action: "click" },
        { title: "Install the SDK", description: "Add the package to your project.", action: "type" },
        { title: "Make your first request", description: "Call the API and check the response.", action: "type" },
        { title: "Handle errors", description: "Show what a failed request looks like and how to retry.", action: "other" },
        { title: "Deploy", description: "Add the key to your production environment and ship.", action: "navigate" },
      ],
    },
  },
  {
    slug: "team-handbook",
    name: "Team handbook",
    category: "Onboarding",
    description: "People, processes, and how your team works together.",
    content: {
      tagline: "People, processes, and how we work",
      image: "/guidepilot/templates/team-handbook.svg",
      steps: [
        { title: "Meet the team", description: "Open the team directory and find your teammates.", action: "navigate" },
        { title: "Set up your tools", description: "Sign in to chat, email, and the shared drive.", action: "click" },
        { title: "Learn how we plan", description: "Open the planning board and read this week's goals.", action: "navigate" },
        { title: "Ask for help", description: "Post your first question in the team channel.", action: "type" },
      ],
    },
  },
  {
    slug: "workshop",
    name: "Workshop",
    category: "Training",
    description: "A hands-on session people can follow along with.",
    content: {
      tagline: "A hands-on guide for your next session",
      image: "/guidepilot/templates/workshop.png",
      steps: [
        { title: "Set the goal", description: "Say what everyone will build by the end.", action: "other" },
        { title: "Prepare the workspace", description: "Open the starter project everyone will use.", action: "navigate" },
        { title: "Build it together", description: "Do each step slowly while people follow along.", action: "click" },
        { title: "Practice on your own", description: "Give a small task to try without help.", action: "other" },
        { title: "Review and wrap up", description: "Compare results and answer questions.", action: "other" },
      ],
    },
  },
  {
    slug: "checklist",
    name: "Checklist",
    category: "Training",
    description: "A short list of actions to do in order.",
    content: {
      tagline: "A simple, actionable checklist",
      image: "/guidepilot/templates/checklist.svg",
      steps: [
        { title: "Open the page", description: "Go to where the task starts.", action: "navigate" },
        { title: "Fill in the details", description: "Enter the required fields.", action: "type" },
        { title: "Double-check", description: "Review everything before you continue.", action: "other" },
        { title: "Submit", description: "Click Save or Submit and wait for the confirmation.", action: "click" },
      ],
    },
  },
];

const pool = new pg.Pool({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL });

try {
  for (const t of templates) {
    await pool.query(
      `insert into templates (slug, name, category, description, content, is_public)
       values ($1, $2, $3, $4, $5, true)
       on conflict (slug) do update set
         name = excluded.name,
         category = excluded.category,
         description = excluded.description,
         content = excluded.content,
         is_public = true,
         updated_at = now()`,
      [t.slug, t.name, t.category, t.description, JSON.stringify(t.content)],
    );
  }
  console.log(`Seeded ${templates.length} templates.`);
} finally {
  await pool.end();
}
