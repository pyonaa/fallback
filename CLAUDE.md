# Fallback

Fallback is a Forge app for Jira Service Management that helps hospitals handle system downtime, from drill to recovery.
When a system goes down, it switches on each affected department's approved paper procedure, tracks acknowledgements, escalates late departments and tracks recovery.
It also runs practice drills with a readiness report, and "Close the Gaps" turns drill findings into Jira tasks.

## Docs

- [docs/PRD.md](docs/PRD.md): what we're building, who it's for, and what's in the MVP
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): Forge modules, stored data, main flows, permissions and environments
- Forge docs: https://developer.atlassian.com/platform/forge/
  Forge changes often. Check the Forge docs before relying on a module, API, scope or command, and say when something is unverified.

## Forge commands

Each teammate has their own development environment (for example fio-dev or eiks-dev). Replace `<your-env>` with yours.

- `forge deploy -e <your-env>`: upload the app to your environment
- `forge install --demo-site -e <your-env>`: install it on your demo site (first time only)
- `forge install --upgrade -e <your-env>`: update an existing install, e.g. after adding a permission (scope) to manifest.yml
- `forge tunnel -e <your-env>`: show code changes on your site without redeploying (development environments only)
- `forge logs -e <your-env>`: show the app's logs, e.g. `-s 15m` for the last 15 minutes or `-n 50` for the last 50 lines
- `forge lint`: check the code for common Forge mistakes. Only report what it finds; don't run `forge lint --fix` unless asked.

## Working rules

- Do exactly what is asked, nothing more or less: no extra features, refactors, cleanups, renames, formatting changes or "improvements".
- If you notice other problems, report them; don't fix them.
- If unsure about anything, stop and ask first. Never guess.
- Don't edit, create, delete, rename or move any file unless asked. A question gets only an answer, no code changes.
- For a requested change, touch only the files needed. Say which files will change before editing, and ask before touching any file that wasn't mentioned.
- Never create a new file unless explicitly asked (this includes .md/README/notes/summaries, tests, configs, scripts, examples and backups). Put summaries in chat.
- Never commit or push, and never run git commands that change files, history or the remote (add, commit, push, merge, rebase, reset, checkout, stash, tag, branch). Teammates do all commits and pushes themselves.
- Keep code simple and readable. Write comments in plain everyday language a beginner understands; avoid jargon and briefly explain any technical term you need.
- No attribution: never add "Co-Authored-By: Claude", "Generated with Claude Code" or any mention of Claude/AI to code, comments, commit messages, PR text or files.

## Project rules

- No patient data. Fallback stores only staff names and account IDs, work extensions, timestamps, counts, and hospital setup.
- The Rovo agent answers only from approved procedures and never writes clinical instructions.
- Keep everything cost-free: no Forge LLM module, no Forge Containers, no paid outside services. AI goes only through the Rovo agent.
- Sample procedures must be clearly labelled "SAMPLE, NOT CLINICAL GUIDANCE".
- Never ask anyone to paste a Forge API token or any password into a chat.

## Shared Claude account

- Fio and Eiks share one Claude account. Jace uses his own.
- At the start of every session, the person says who they are and which task number they're on. Treat the session as that person's work, and don't mix in the other person's tasks.
- Never run two Claude Code sessions on the same branch or files at the same time.

## Forge UI rules
- Build screens only with UI Kit components from @forge/react.
- For tables, use DynamicTable, never Table.
- Never use plain HTML elements like <div>, or the deprecated @forge/ui package. UI Kit can't render them.

## Forge backend rules
- Storage (Forge KVS/SQL) can only be called from backend resolvers, never from the frontend.
- Jira API calls: use .asUser() when a person triggered the action (a click or a form). Event triggers and scheduled triggers have no user, so they must use .asApp(). Keep scopes to the minimum.

## Forge workflow
- After any manifest.yml change, run forge lint. If scopes changed, redeploy, then reinstall with forge install --upgrade.
- While tunnelling, code changes reload by themselves. A manifest.yml change needs a redeploy and a tunnel restart.

## AGENTS.md
- forge create added an AGENTS.md. If it disagrees with this file, this file wins. Never edit or delete AGENTS.md unless asked.
- Known clashes, where this file wins:
  - AGENTS.md asks for puns and a "Let's Forge ahead" greeting. Don't use either.
  - AGENTS.md asks for verbose comments for intermediate developers. Comments follow the beginner rule in Working rules above.
