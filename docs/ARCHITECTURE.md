# Fallback: Architecture

How Fallback is built on Forge. What it does and why is in [PRD.md](PRD.md).

Status marks: ✅ checked in Forge docs (Dec 3, 2026) or confirmed by a risk check (#17 to #20) · ⚠️ not yet checked

## 1. Forge modules

| Part of Fallback | Forge module | Notes | Status |
| --- | --- | --- | --- |
| Command board, drills, reports, printable pack | `jira:globalPage` | Adds Fallback to the Apps menu in Jira. Only one per app. Supports unlicensed and anonymous users through `unlicensedAccess`, but not JSM customers, so the portal header is still needed for portal-only coordinators. | ✅ |
| Setup screens | `jira:adminPage` | Adds a page under Jira admin settings, reached from the sidebar under Jira admin settings → Marketplace apps (tested in #23 step 1). | ✅ |
| Incident panel | `jira:issuePanel` | Shows on the incident issue (new issue view only). `displayConditions` with `issueType` can limit it to incidents, but issue type names may change with the user's language (⚠️ not stated in the Forge docs), so the code should also check. | ✅ / ⚠️ |
| Portal banner and phone acknowledgements | `jiraServiceManagement:portalHeader` | Tested in #18 with `unlicensedAccess: [customer]`: a portal-only customer saw the header on a phone and acknowledged, with no consent pop-up. `unlicensed` wasn't needed. The resolver gets `accountType` ("customer" or "licensed") and the portal page (`extension.page`, e.g. `help_center`). | ✅ |
| Detect incidents and their resolution | `trigger` on `avi:jira:created:issue` and `avi:jira:updated:issue` | Needs `read:jira-work`. The updated event includes a changelog. | ✅ |
| Escalation and planned-downtime start | `scheduledTrigger`, interval `fiveMinute` | An app may have only **one** `fiveMinute` trigger, so one function does both jobs. That function is shared by #29 (escalation, Jace) and #30 (planned downtime, Fio). If it throws an error, that run is not retried. | ✅ |
| Downtime Coach | `rovo:agent` with `action` modules | Actions (#38, backend in src/resolvers/agent.js): `get-procedure` and `list-outstanding` (GET), `acknowledge-department` and `log-back-entry` (UPDATE). Each action gets the inputs in `payload` and the person chatting in `context.principal.accountId` (not `context.accountId`, which was empty in the #38 test); who someone is never comes from the inputs. Works in Rovo chat in Jira and in Jira Automation rules. Automation won't run create or update actions, so there it can only answer questions and list what's outstanding. #19: the agent didn't say the data was a sample, even though the action returned that label, so the prompt tells it to start with the procedure's label word for word. | ✅ |
| Close the Gaps | No module. Resolver calls the Jira REST API to create an "After-action review" task and one linked task per finding | Fallback is Jira-only: apps that need both Jira and Confluence are limited to one site, so judges couldn't install them. | ⚠️ |

## 2. Stored data

Forge Key-Value Store (`@forge/kvs`, needs the `storage:app` scope). Each record type has its own key prefix, so "list all departments" is a `beginsWith("dept:")` query. Key parts are separated by `:`, not `-`, because IDs like incident keys contain `-`. Always end a prefix with `:`: `ack:INC-12:` matches only INC-12, while `ack:INC-12` would also match INC-120. Keys may use letters, numbers and `: . _ - #`. Each value can be up to 240 KiB.

- IDs must never contain `:`. Setup creates department and system IDs from names: lowercase the name, turn spaces into `-`, then keep only letters, numbers and `-`. Accents are removed first ("Café" becomes `cafe`). Runs of `-` become one `-`, and a `-` at the start or end is removed ("Lab  orders" becomes `lab-orders`, " -Lab- " becomes `lab`). If that ID already exists, add `-2`, `-3` and so on (e.g. "Ward 3B" becomes `ward-3b`).
  Known limit: two admins saving the same name at the same moment could both get the same ID.
- Planned and drill activations use `plan-<n>` and `drill-<n>` as their ID (e.g. `act:drill-3`), so they can never clash with an incident key.
  A new planned downtime takes the highest plan number in use plus 1. A cancelled plan's number can be used again, but only once the cancel has deleted all its acknowledgements and then the activation, so an old acknowledgement never shows up in a new plan.
- Account IDs never go in keys: portal-only customer IDs contain `:`.

**No patient data. Fallback stores only staff names and account IDs, work extensions, timestamps, counts, and hospital setup.** The phone tree holds work extensions or department desk phones only, never personal numbers. Free-text fields (such as procedure steps and a finding's short text) show the hint "No patient details".

| Record | Key example | Holds |
| --- | --- | --- |
| System | `sys:lab-orders` | name, Jira service ID (optional) |
| Department | `dept:emergency` | name, coordinator (required) and backup coordinator (optional, null if none), each with account ID, display name and work extension. Portal-only customers' account IDs start with `qm:`; store them as plain text. |
| Procedure | `proc:emergency:lab-orders` | department, system, title, steps, version, approved by, approved on, label ("SAMPLE, NOT CLINICAL GUIDANCE" or empty) |
| Mapping | `map:lab-orders:emergency` | which procedure that department follows when that system is down |
| Settings | `settings` | ackDeadlineMinutes (acknowledgement deadline in minutes), backEntryDeadlineHours (back-entry deadline in hours), procedureReviewMonths (procedure review period in months, used by Close the Gaps #53 to flag outdated procedures), timeZone (hospital time zone, e.g. `Asia/Manila`), improvementOwner (a licensed Jira user: `{ accountId, name }`, or null if not chosen yet), improvementProjectId and improvementIssueTypeId (Jira project and issue type IDs for improvement tasks, empty if not chosen yet) |
| Phone tree | `phonetree` | name, role, work extension, order |
| Activation | `act:<incidentKey>` (unplanned, e.g. `act:INC-12`), `act:plan-<n>` (planned), `act:drill-<n>` (drill) | type (unplanned, planned, drill), systemIds (a list, because one incident can affect several systems), incident key (none for drills and planned downtimes), started at (planned: when the 5-minute check really started it), ended at, status (saving, scheduled, cancelling, active, recovering, closed; saving is used by planned downtimes and drills, cancelling by planned downtimes only, and both last only while a save or cancel is running). Planned only: `name`, `scheduledStart` and `scheduledEnd` (UTC; the end time starts recovery), `scheduledAt` (UTC, when the admin saved it), `scheduledByAccountId` (the admin who saved it), `departmentIds` (the departments it reaches, so a cancel deletes exactly their acknowledgements). Drill only: `ackDeadlineMinutes` (the acknowledgement deadline from settings when the drill started, so changing the setting later doesn't change its readiness report; older drills don't have it) |
| Acknowledgement | `ack:<activationId>:<deptId>` (e.g. `ack:INC-12:emergency`) | `status` (`waiting`, `acknowledged`, `overdue`, `stood down`; stood-down departments are left out of escalation and recovery), `acknowledgedAt` (time), `acknowledgedBy` (display name), `acknowledgedHow` (`'portal'` \| `'board'` \| `'advance'` \| `'agent'`), `recordedByAccountId` (account ID of the Jira user who pressed Acknowledge), `advanceFrom` (`'portal'` \| `'board'`, only when `acknowledgedHow` is `'advance'`), `escalatedAt`, `stoodDownAt` (time) and `stoodDownByAccountId` (who stood it down; both only while stood down). Acknowledging sets `status` to `acknowledged` and keeps `escalatedAt`. |
| Recovery task | `rec:<activationId>:<deptId>` (e.g. `rec:INC-12:emergency`) | `formsEntered` and `formsTotal` (whole numbers, both `null` until the first save), `deadline` (time), `doneAt` (time, `null` until forms entered reaches total forms; a done task can't be changed). Created only if it doesn't exist yet, so a second event can't reset it (#31). |
| Finding | `find:<activationId>:<n>` (e.g. `find:drill-3:1`) | Only drills get findings. `activationId`, `n` (the finding's number: 1, 2, 3...), `type` (`'late'` \| `'never-acknowledged'` \| `'no-backup'` \| `'outdated-procedure'`), `departmentId`, `departmentName` (as it was when the finding was saved), `systemId` (`'outdated-procedure'` only, otherwise `null`), `text` (one short line), `jiraTaskKey` (`null` until #54 creates a task), `createdAt` (time). Findings are read by number (1, 2, 3... until one is missing), not listed, because a list can be a moment out of date. #54 saves the whole record back with only `jiraTaskKey` changed. |
| After-action review | `review:<activationId>` (e.g. `review:drill-3`) | Saved when "Create improvement plan" is first pressed (#54). `activationId`, `jiraTaskKey` (the "After-action review" Jira task, `null` until Jira creates it), `createdAt` (time), `lockedUntil` (time, or `null`: while a press is creating tasks, others get "Someone else is creating this improvement plan right now"; after 1 minute the lock counts as gone, in case a run crashed). |

A report's numbers are worked out each time from activations, acknowledgements and recovery tasks, and aren't stored. Its findings are saved as Finding records the first time the report opens (task #53).

The storage helpers are in src/storage/index.js (#22). Jace confirms they match this section.

## 3. Main flows

Every flow must work on data entered by hand, not only on the demo loader's data.

Each department's acknowledgement deadline counts from the activation's "started at" time.

A department mapped to more than one affected system gets one acknowledgement per activation, but sees each matching procedure.

**Activate (unplanned)**
1. An incident is created in Jira Service Management. The trigger runs.
2. Ignore anything that isn't an incident.
3. Find the affected system: read the incident's "Affected services" field through the normal Jira issue API (decided in #17; the beta Incident API failed both as the user and as the app). The field's ID differs per site (e.g. `customfield_10039`), so the code finds it by its type. Jira returns a service ID, not a name. Each system has an optional Jira service ID set in setup. Detection matches the incident's Affected services against it. If nothing matches, the incident panel (#26) lets the team pick the system and offers "remember this service for <system>", which saves that system's `jiraServiceId`. Admins aren't expected to find the service ID themselves. Confirmed in #25 on a real site.
4. Create an activation, and one acknowledgement record per mapped department, set to "waiting". The activation key uses the incident key, so duplicate events don't create two activations.
5. The portal banner and command board pick it up on their next refresh.

**Activate (planned)**
1. A Jira admin presses "Schedule downtime" on the command board and fills in: name (optional, defaults to "<System> planned downtime"), systems (one or more), start and end, in the hospital's time zone from settings. The backend checks that they are a Jira admin. It refuses a start in the past, an end that isn't after the start, systems with no mapped departments, and times that overlap another scheduled downtime (one ending exactly when the next starts is fine). Each refusal names the form field it belongs to.
2. Fallback saves a "scheduled" activation with one "waiting" acknowledgement per mapped department. A department mapped to two of the systems gets only one. The save claims the plan number first (status "saving", hidden everywhere), then saves the acknowledgements, then sets "scheduled". If the save fails, it removes what it saved in the same order as a cancel.
3. Departments can acknowledge in advance, from the board or the portal. Before it starts, only its departments' coordinators and backups see it in the portal, and only while nothing else is active (including a drill) and nothing is in recovery.
4. The 5-minute check starts it once the start time has passed: status "active", started at = now. Advance acknowledgements stay. Departments still waiting get the normal deadline, counted from that real start. If an incident is active, the planned downtime still starts, but the board and portal keep showing the incident.
5. A Jira admin can cancel a scheduled downtime, but not edit it. Cancelling sets status "cancelling", deletes its acknowledgements, then deletes the activation. If it stops halfway, cancelling again finishes it. Once it has started, it can't be cancelled.
- Known limit: departments mapped after a downtime is scheduled aren't added to it. Cancel it and schedule it again.
- Known limit: while an incident is shown, a planned downtime that started during it still runs escalation in the background. Its departments can be marked overdue although the board and portal don't show it. There is no incident comment, because it has no incident.
- Known limit: the overlap check reads a list, which can be a moment out of date, so two saves at the very same moment could both go through.
- Known limit: someone with more than one scheduled downtime sees only the soonest in the help center, so they can't acknowledge a later one there until the first is over or cancelled. The board still can.

**Activate (drill)**
1. "Start drill" on the command board, then pick a system.
2. Same as an unplanned activation, but marked DRILL, with no incident.
- Known limit: the "is anything running" check reads a list, which can be a moment out of date, so two admins pressing Start drill at the very same moment could both start one.

**Acknowledge**
- From the portal header (coordinator's phone), the command board (incident team, for a department that phoned in), or Downtime Coach.
- Before writing, read the acknowledgement key with `get` (a direct read is always up to date; a query may not be). Only the first acknowledgement counts: the first write wins, and a later one doesn't overwrite it.
- Save who, when and how.
- Two presses at the same instant: the save gets back the record it replaced (like `markOverdue`), and if that was already acknowledged it puts it back, so exactly one press is told it succeeded and the other gets "just before you". Known limit: if the 5-minute check runs at that same moment, the record still ends up correct, but the second person can be told it succeeded.

**Stand down (incident panel, #26)**
- Jira admins and the incident team stand down a department that no longer needs paper, from the incident panel, only while the downtime is active. Works for waiting, overdue and acknowledged departments.
- Saves `status` "stood down", `stoodDownAt` and `stoodDownByAccountId`, and keeps every other field. Stood-down departments are left out of escalation and get no recovery task.
- "Activate again" removes those two fields and restores the earlier state: acknowledged if there is an `acknowledgedAt`, else overdue if there is an `escalatedAt`, else waiting. The original deadline still counts. If the downtime is no longer active after the save, the stood-down record is put back.
- Both save and get back the record they replaced (like `markOverdue`), so an acknowledgement or overdue mark saved at the same moment is kept, and pressing twice is harmless.
- Known limit: Activate again at the very moment the incident is resolved could leave the department without a back-entry task, so the downtime could not close.

**Escalate (every 5 minutes)**
1. End any active planned downtime whose end time has passed and start its recovery, with ended at = now, up to 5 minutes after the scheduled end (see Recover). Only active planned downtimes are touched, never scheduled, saving or cancelling ones, drills or incidents. Like the start, the check first claims the status change (active to recovering), so two checks at the same moment can't both end it; if recovery then fails, it's set back to active and the next check tries again.
2. Then start any scheduled planned downtimes whose start time has passed, setting started at to now (see Activate (planned)). Ends come first, so a downtime ending at 10:00 doesn't block the next one starting at 10:00.
3. For each active activation, find departments still waiting past the deadline. Before any notification, save their status as "overdue" and the "escalated at" time, so a duplicate run doesn't notify twice.
4. Then notify in this order:
   1. Mark the department overdue on the command board.
   2. Show "Overdue: backup coordinator, please acknowledge" in that department's portal banner.
   3. Add an incident comment naming the backup coordinator. Mention them only if they're a Jira user. Drills have no incident, so this step is skipped for drills.
   4. Fallback: the phone tree.
- The command board also works out "overdue" from timestamps, so departments turn red on time even if the check runs late.

**Recover**
1. When the incident is resolved (the updated event arrives and the incident's status category is now "done"), "End drill" is pressed, or a planned downtime's end time passes (seen by the 5-minute check), `startRecovery` in src/triggers/incident.js creates one recovery task per department, due `backEntryDeadlineHours` after the downtime ended. Stood-down departments get no recovery task. Then it saves the activation as "recovering" with "ended at", so escalation stops. If every department was stood down, the activation closes straight away. Reopening a resolved incident doesn't restart the downtime. (#30 and #36 call `startRecovery` too.)
2. Coordinators log progress as counts ("32 of 40 forms entered"): the incident team on the command board, and coordinators and backups in the portal header. Each save gives both numbers, because the total can grow as more forms turn up. A task is done when forms entered reaches total forms (0 of 0 counts). (Confirmed in task #31.)
3. The activation closes only when every department's recovery task is done: after a task is done, every task is read directly (not listed) and, if all are done, the activation is saved as "closed". Recovery time is "ended at" to the last "done at".
- Known limit: two saves for the same department at the same moment: the last one wins. If saving "closed" fails, the activation stays "recovering"; it isn't retried by itself.

**Review (Close the Gaps)**
1. The first time a drill's readiness report opens, the backend (src/resolvers/report.js) compares the drill with the setup rules and saves each problem as a finding. Finding 1 is saved last, because it shows that all of them are saved. After that, the saved findings are read back. A drill with no findings saves nothing and is worked out again next time. A department can have more than one finding. They are numbered by type, in this order, then by department name:
   1. LATE: the department acknowledged at or after the deadline, the same rule as the readiness report. The text says how late, and if the backup coordinator acknowledged.
   2. NEVER ACKNOWLEDGED: the department didn't acknowledge before the drill ended, even if the drill ended before the deadline.
   3. NO BACKUP: the department has no backup coordinator in setup. If it went overdue, the text says nobody could be asked. If the drill ended before the deadline, a department that never acknowledged didn't go overdue, so the text only says there is no backup coordinator in setup. Departments deleted from setup are skipped.
   4. OUTDATED PROCEDURE: the procedure's approval date plus `procedureReviewMonths` is on or before the day the drill started, in the hospital's time zone. If that month has no such day, its last day counts (31 Jan plus 1 month is 28 Feb, or 29 Feb in a leap year). Only procedures mapped for the drill's systems and departments are checked. Departments deleted from setup are skipped.

   (Confirmed in task #53.)
2. "Create improvement plan": one "After-action review" Jira task (timeline, numbers, findings) plus one linked Jira task per finding, in the project and issue type from settings. Each is assigned to the improvement owner from settings, with the department's coordinator named in it. The same summary shows in the app. Save the task keys. (Built in task #54, in src/resolvers/report.js.)
   - Only Jira admins see and may press the button. It shows under the finding boxes once the drill has ended, and only if the drill has findings. Until the improvement owner, project and issue type are chosen in setup, the button is turned off.
   - The Jira calls use `.asUser()`, so the admin needs permission to create, assign and link issues in the improvement project.
   - The review task's numbers and timeline are a snapshot from the moment of the press, so recovery time can still say "Pending".
   - Each finding task is linked to the review task with Jira's standard "Relates" link. Its coordinator comes from today's setup: mentioned if they are a Jira user, otherwise named with their work extension. A department deleted from setup gets "No coordinator in setup".
   - Each key is saved as soon as Jira gives it. If something fails, the button says "Try again" and creates only what is still missing (the review task, then findings without a `jiraTaskKey`), then links every finding again; Jira treats a repeated link as one.
   - Known limit: if Jira creates a task but saving its key fails, Try again creates that task a second time.
   - Known limit: an improvement project whose issue type has required fields other than summary, description and assignee makes Jira refuse the tasks. The error shows Jira's message.
   - Known limit: Jira sites without the "Relates" link type, or with issue linking turned off, can't link the tasks.
3. From the second drill of the same system or systems, the readiness report shows "Gaps from the last drill". It reads the last drill's saved findings (`readFindings`, which only reads), keeps those with a `jiraTaskKey`, and looks up each task live with `GET /rest/api/3/issue/{key}?fields=status` and `.asUser()`. A task is fixed when its status category is Done. Nothing is saved. There is no card when there is no last drill, no saved findings or no tasks. A task Jira can't return shows CAN'T CHECK and counts as not fixed. If none can be read, the card says "Couldn't check the tasks from the <date> drill. They may be deleted or hidden from you, or Jira may not be answering." (Built in task #55, in src/resolvers/report.js.)
   - Known limit: Jira returns the same error for a deleted task and one the viewer can't see, so a viewer without access to the improvement project sees CAN'T CHECK on every task.
   - Known limit: a department with outdated procedures for two systems shows two identical rows.
   - Known limit: if the last drill's plan stopped part-way, only the tasks that were created count.
   - Known limit: a repeated finding counts as fixed if its task is Done.
- Known limit: only the current procedure is saved, not its history, so OUTDATED PROCEDURE uses the procedure in setup when the report first opens.
- Known limit: the backup coordinator, review period and department name also come from setup when the report first opens, so opening an older drill's report for the first time judges it by today's setup.
- Known limit: saved findings don't change, but the rest of the report is worked out each time, so the two can differ after a setup change.
- Known limit: a drill with no findings is checked again each time its report opens, so a later setup change can give it findings.
- Known limit: findings exist only once someone has opened the drill's readiness report. This matters for #55, which looks back at the last drill.
- Known limit: two people opening a report for the first time at the same moment save the same findings, with slightly different `createdAt` times. If setup changes between those two saves, or between a failed save and the next try, the findings could mix both versions.
- Known limit: a very slow first opening could overwrite a task key that #54 had just saved. This is very unlikely.

**Readiness report**
- For one drill that has ended (status recovering or closed). An active drill has no report yet. The backend is src/resolvers/report.js (#37).
- The deadline is the drill's own `ackDeadlineMinutes`, or today's setting for older drills that don't have it.
- "Coverage" = the share of the drill's departments that acknowledged before the deadline. Exactly at the deadline counts as late, like on the command board. (Confirmed in task #37.)
- "Median response" = the middle value of the minutes from the drill's start to each acknowledgement. Departments that never acknowledged are left out. With an even number of acknowledgements, it is halfway between the two middle ones.
- Response times and the median are rounded down to whole minutes, and less than a minute shows as "Under 1 min". So a department that was on time never shows as many minutes as the deadline. How late a department was is rounded up. (Changed in task #42.)
- "Last drill" = the most recent earlier drill that has ended and had the same system or systems (the same set of `systemIds`, in any order). Never a different system's drill.
- Known limit: if the deadline setting changes while a drill is running, the board, portal, Downtime Coach and 5-minute check use the new setting, but the report uses the one the drill saved.
- Known limit: an acknowledgement recorded on the board always names the coordinator, even if the backup phoned in. "(backup)" only shows for acknowledgements made from the portal or through Downtime Coach.
- Known limit: who the backup was isn't saved with the drill, so changing a department's backup in setup changes who old reports show as the backup.

**Demo loader and reset**
- The loader fills in a demo hospital. On a new site, it uses the installing user for the coordinator, backup and improvement-owner roles.
- The loader puts the installing user only into roles that have a name in the demo content; a role left null stays empty.
- Reset clears Fallback's stored data and shows how many records were deleted. (Proposal, confirmed in task #24.)

**Phone tree**
- Edited in setup. (Proposal, confirmed in task #23.)

## 4. Permissions (scopes)

| Scope | Why | Status |
| --- | --- | --- |
| `storage:app` | Key-Value Store | ✅ |
| `read:jira-work` | Issue events, reading incidents, including the incident's Affected services field (#17) | ✅ |
| `write:jira-work` | Comments for escalation (tested in #29), Close the Gaps tasks and links (#54; covered by this scope according to Jira's REST API spec, not tested on a site yet) | ✅ / ⚠️ |
| `read:jira-user` | Showing coordinator names | ⚠️ |

Rule: as few scopes as possible. Adding a scope means redeploying and then `forge install --upgrade`. `forge lint` reports missing scopes.

## 5. Environments and deploys

| Environment | Who | Used for |
| --- | --- | --- |
| Own development environment (e.g. `fio-dev`, `eiks-dev`) | Each teammate | Daily work with `forge tunnel`, on their own demo site |
| `staging` | Jace | Full-flow test before release (#44) |
| `production` | Jace | The version judges install (#44). Frozen from submission until judging ends Feb 3 (#52) |

Each environment and each site has its own stored data. Tunnel only works in development environments. `forge logs` doesn't work in production, so debug on staging.

Adding a scope like `storage:app` makes Forge treat the deploy as a major version. In #18 this needed `forge deploy --approve MAJOR_VERSION_RULE`, then `forge install --upgrade`. ⚠️ (from #18, not checked in docs)

Deploying to production needs the right contributor role (#20).

Distribution: set to Sharing. Needed for portal customers and for the judges' installation link.

A judge's site needs: a JSM project with the Incident issue type, Rovo turned on, and one portal customer account.

## 6. Risky parts and fallbacks

| Risk | What could go wrong | Fallback | Checked in |
| --- | --- | --- | --- |
| Affected services field | Field ID differs per site; Jira gives a service ID, not a name | Find the field by its type; match against each system's Jira service ID; if nothing matches, the team picks the system on the incident panel (#26) | #17, #25 |
| Portal acknowledgements | Portal-only customers can't see or use the header | Coordinators acknowledge as Jira users from the command board | #18 (passed) |
| Rovo agent actions | The agent can't run its actions on the demo site | Keep the agent to answering from procedures; actions get done on the board | #19 (passed) |
| Printable pack | Print support in UI Kit is unclear | Select the pack and print with "Selection only", which prints all of it. Plain Ctrl+P prints only the first screen, because Jira scrolls its content inside a fixed-height area. The Back button and hint line print too, and a department's box can split across two pages. | #33 (checked on Chrome) |
| 5-minute check | Runs late, runs twice, or a failed run isn't retried | Save "escalated at" before notifying; only the run that changed the status from "waiting" notifies; board shows overdue from timestamps | #29 (passed: one comment on a real site; simultaneous runs only simulated) |
| Issue events | A new incident sometimes arrives as an "updated" event, or without a changelog | Treat an unknown incident in an update as new; check the issue's current status, not only the changelog | #25 |
| Admin page | Hard to reach: Jira Settings → Apps redirects to Connected apps | A Setup tab on the command board, shown only to Jira admins | #23 (passed: reachable from the sidebar under Jira admin settings → Marketplace apps, no `useAsConfig` needed) |
| Coordinator picker | UserPicker doesn't list portal-only customers | Admins type the account ID and display name instead | #23 step 3 |

## 7. Who can do what

Checked in the backend, in each resolver. Display conditions only hide things on screen; they aren't security.

The incident team means the service project's agents: users with permission to edit the incident, checked through Jira's permissions API.

| Action | Who |
| --- | --- |
| Setup, drills, planned downtime, reset | Jira admins |
| Activate or stand down a department | Jira admins and the incident team |
| Acknowledge | That department's coordinator or backup, or the incident team on the board for them. Drills and planned downtimes have no incident, so anyone who can open the board may acknowledge there for them. Through Downtime Coach, only the department's own coordinator or backup, and only once the downtime has started (no advance acknowledgements). |
| Log recovery counts | That department's coordinator or backup, or the incident team. Through Downtime Coach, only the department's own coordinator or backup. |
