# Fallback

## 1. Fallback in a few lines

Fallback is a Forge app for Jira Service Management. It helps hospitals get through system downtime, from drill to recovery. It runs in Jira only.

When a hospital system goes down, each department has to switch to paper. Fallback helps the hospital to:

- give each affected department its approved paper procedure
- see which departments have acknowledged, which means they have switched to paper
- ask a backup coordinator when a department is late
- track recovery, when the paper forms are typed back into the system
- practise all of this with drills, and see what to fix in a readiness report

Fallback never stores patient data. It stores only staff names and account IDs, work extensions, timestamps, counts and hospital setup.

The sample procedures are made up. They are labelled "SAMPLE, NOT CLINICAL GUIDANCE".

## 2. What you need

- An Atlassian site where you are a site admin.
- Jira Service Management on that site, with a service project that has the **Incident** work type.
- On a new site, you can create the service space from the free **Basic IT service management** template.
- At least one resolution in Jira. New sites can start with none. To add one, open Jira **Settings** → **Work items** → **Resolutions**, type "Done" and press **Add**.
- Rovo Chat, for the Downtime Coach agent. Some new free sites don't have it. If you don't see **Chat**, everything else in Fallback still works, and the demo video shows Downtime Coach.
- Optional: one portal-only customer account, to see the help center side. This is a person who can log in to the help center but has no Jira account. You can add one on the **Customers** page of your service project. Use an email address that has no Atlassian account yet. You can skip this, because your own account can also acknowledge in the help center.

## 3. Install

[Install Fallback on your Jira site](https://developer.atlassian.com/console/install/87240701-ec6b-4c1d-9af4-b189e3a8a4fd?signature=AYABeNh%2BEFmM4Bm%2BorZoMt4Cq%2FUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBAfFUf5rrSiBISMb3x%2FF%2BCgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGXQNPbWym3WL5xdwQIBEIA7oj%2BIYIxxwEwdQ%2Bu7VZXLyoUUz5Z%2Fqc70pcf8%2B4cloza%2FOUKC8341kOcWLXtSv7Uk3NHz3OTPXy9JC8wAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgE0M3TYR6DbiwdIlfLPtqMpAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMYHvbBtN5Kxzn6IZ%2FAgEQgDuEVilDBDEteJ4HBVyMU9pOSTqK4YGq2fGKaheR7TuveOg6B%2FShvTeOzmC83%2FqeC%2F4fh8dQGn0EV2RnjQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAWx4LiC1m3qyzfROoouRO7MAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAz6EaZlm1BaVUkSOZcCARCAOy626Z84Xc458Zlc%2BHPxcNeoWnEKPA9%2FZQnZ1e1Zgu9FzIUbDe4U8QWECtd6d0S6lPAa57ixj2Ogp8o0AgAAAAAMAAAQAAAAAAAAAAAAAAAAADIvTqR0U7wKgT5k4kHIfyT%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADL%2FdfcVHaMbG0AF6eo%2FybuVu9OEpza7Pa7FqQH%2B3OTMwEfsLIWJFYne24%2FTtp02PgpxxmdGbLyrEtyMdjuqYhc%2B1Lo%3D&product=jira)

1. Open the installation link.
2. Press **Get app**.
3. Choose your site.
4. Check the permissions and press **Install**. It takes about a minute, then shows "Installation successful".

## 4. Load the demo hospital

### Load the sample data

1. In Jira, open **Jira admin settings**, then **Marketplace apps**.
2. In the sidebar, choose **Fallback setup**.
3. Open the **Demo** tab.
4. Press **Load demo hospital**.
5. Wait for the message "Sample hospital loaded: 3 systems, 6 departments and 6 procedures, plus the phone tree and settings."

You are now the coordinator and backup for the sample departments, shown under sample names. ICU has no backup on purpose, so you can see how Fallback points out that gap.

To start over later, press **Reset** on the same tab, then **Delete everything**. This deletes everything Fallback has saved on your site.

### Give one department to your portal customer (optional)

This lets your portal customer acknowledge for Ward 3B.

1. Find the customer's account ID. While logged in as the site admin, open this address in your browser, with your own site name and the customer's email address:

   `https://<your-site>.atlassian.net/rest/api/3/user/search?query=<customer-email>`

   If the page shows only [], wait a minute or two and reload. Jira needs a moment to find a new customer.

2. Copy the value after `accountId`. For a portal-only customer it starts with `qm:`. Copy that part too.
3. In **Fallback setup**, open the **Departments** tab.
4. Find Ward 3B and press **Edit**.
5. Clear the person in the **Coordinator** box. Fallback accepts a chosen person or a typed account ID, not both.
6. Paste the account ID into **Coordinator's account ID**.
7. Type a name into **Coordinator's display name**.
8. Press **Save**.

## 5. Try it in about 10 minutes

Good to know before you start:

- Each department has a deadline to acknowledge. The demo uses 10 minutes. You can change it in **Fallback setup** → **Settings** → **Acknowledgement deadline (minutes)**.
- A check runs every 5 minutes. It asks the backup coordinator of each department that missed the deadline. So the backup can be asked up to about 5 minutes after the deadline.
- The command board and the help center banner refresh by themselves every 30 seconds.

### Run a drill

1. In Jira, open the **Apps** menu and choose **Fallback**. The **Command board** opens.
2. Press **Start drill**.
3. Under **System**, choose Lab orders. You see the four departments the drill will reach.
4. Press **Start drill**.

The board now shows a DRILL badge. Emergency, ICU, Laboratory and Ward 3B are under **Waiting**.

### Acknowledge a department on the board

Imagine that Emergency phoned in to say they are on paper.

1. On the Emergency card, press **View procedure** to see its paper procedure lower on the page.
2. On the same card, press **Acknowledge**.

Emergency moves to **Acknowledged**.

### Acknowledge from the help center

1. Use your own account in the same browser, or your portal customer in a private window or on your phone.
2. Go to `https://<your-site>.atlassian.net/servicedesk/customer/portals`. Log in if asked.
3. Scroll down. The Fallback banner is near the bottom of the page. It shows DRILL and "Lab orders is down". Ward 3B is under **Needs you now**.
4. Press **Open procedure** to read the steps, then **Close**.
5. Press **Acknowledge for Ward 3B**. With your own account, acknowledge only Ward 3B and leave ICU waiting.

Ward 3B moves to **On paper**. The command board shows it as acknowledged after its next refresh.

### Ask Downtime Coach

Use your own Jira account for this part, not the portal customer.

1. In Jira, open **Chat** in the navigation bar. This is Rovo.
2. Choose **Agents**, search for Downtime Coach, and select it.
3. Ask: "Lab orders is down. What do we do in ICU?" It answers with the approved procedure, starting with the sample label.
4. Ask: "What's still outstanding?" It lists the departments that haven't acknowledged.
5. Type: "Acknowledge for Laboratory". Confirm when it asks.

Leave ICU waiting, so the report has something to show.

To see a late department, leave Laboratory waiting too, and wait until the deadline passes. Both move to **Overdue · call now**. After the next 5-minute check, Laboratory shows "Backup asked". ICU shows "No backup".

### End the drill

1. On the command board, press **End drill**.
2. In the pop-up, press **End drill** again.

The readiness report opens by itself. Practice recovery starts at the same time.

### Log back-entry

Back-entry means typing the paper forms back into the system. Fallback stores only the counts.

1. Press **Back to command board**.
2. Next to a department, press **Update**.
3. Enter 32 in **Forms entered** and 40 in **Total forms**, then press **Save**. The board shows "32 of 40 forms entered".
4. Press **Update** again, enter 40 and 40, and press **Save**. The department is done.
5. Finish the other departments the same way. Your portal customer can also do it for Ward 3B in the help center.

When every department is done, the drill closes and the board shows "No active downtime".

### Open the readiness report and its findings

1. On the command board, find **Past drills** and press **Open report**. While back-entry is still going on, press **Open readiness report** at the top instead.
2. Look at the four numbers: **Overdue departments**, **Coverage**, **Median response** and **Recovery time**.
3. Look at the findings below them. They say what to fix before the next drill.

If you acknowledged every department except ICU before the deadline, you see three findings:

- NEVER ACKNOWLEDGED: ICU didn't acknowledge before the drill ended.
- NO BACKUP: ICU has no backup coordinator.
- OUTDATED PROCEDURE: Laboratory's procedure is past its review date.

If you run a second Lab orders drill, its report compares the two.

### Print the offline pack

The offline pack is for when nothing digital works. Press **Printable pack** at the top of the command board. It shows the phone tree and every saved procedure, grouped by department. Print it before a downtime.

To print it in Chrome or Edge, select from the title down to the last step. Press Ctrl+P (Cmd+P on Mac), open **More settings** and tick **Selection only**. If you print without a selection, you get only the first screen.

## 6. A real downtime

Use a test incident for this. Don't type any patient details.

1. In your service project, create a work item with the type **Incident**.
2. In **Affected services**, choose the service that is down. If your site has no services, or your plan doesn't include them, leave it empty. The next steps still work.
3. Open the incident and find the **Fallback** panel. If the panel isn't on the incident at all, open it from the Fallback button under the incident's title. If the Fallback panel only shows on some incidents, open the panel's ⋯ menu and choose **Show for all work items**. Only Jira admins see this option.
4. The first time, Fallback doesn't know which system your service belongs to. Under **Which system is down?**, choose Lab orders.
5. If you chose one service, keep **Remember this service for Lab orders** ticked.
6. Press **Activate**.

The panel now shows LIVE and the status of each department.

- Departments acknowledge in the same ways as in the drill.
- If a department no longer needs paper, press **Stand down** next to it. **Activate again** brings it back.
- If departments miss the deadline, the 5-minute check adds an internal comment to the incident. It asks their backup coordinators to acknowledge.
- **Open command board** takes you to the full board.

To finish:

1. Resolve the incident. If the resolution list is empty, see section 8. Recovery starts by itself, but Jira can take a few minutes to tell Fallback.
2. Log back-entry on the command board, like in the drill. The downtime closes when every department is done.

If Fallback remembered your service, the next incident with that service starts its downtime by itself, usually within a few minutes. To start it straight away, press **Activate now** on the panel.

## 7. Close the Gaps improvement plan

Close the Gaps turns a drill's findings into Jira tasks, so each fix has an owner. Only Jira admins can create the plan.

**Set it up once**

1. In **Fallback setup**, open the **Settings** tab.
2. Choose an **Improvement owner** (the Jira user who gets the tasks), an **Improvement project** and an **Improvement issue type**, such as Task.
3. Press **Save**.

You need permission to create, assign and link work items in that project.

**Create the plan**

1. Open the drill's readiness report (see "Open the readiness report and its findings").
2. Under the findings, press **Create improvement plan**. The line under the button says what it will create.

Fallback creates one "After-action review" task with the drill's numbers, timeline and findings, plus one task per finding. Each finding task names the department's coordinator and is linked to the review. All of them are assigned to the improvement owner. The report then shows "Improvement plan created", and each finding shows its task key. Press **Open review task**, or a task key, to open it in Jira. If something fails, press **Try again**: it creates only what's still missing.

At the next drill of the same system, its readiness report shows how many of those tasks are Done, for example "3 of 5 gaps fixed".

## 8. Troubleshooting

**The portal customer's invite email doesn't arrive**

Set a password for them yourself:

1. Go to `admin.atlassian.com`.
2. Open **Apps** → **Sites** → your site → **Jira Service Management** → **Portal-only customers**. On some sites, **Jira Service Management** is called **Service Collection** here.
3. Next to the customer, open the **More actions** menu and choose **Change password**.

**The help center shows no Fallback banner, or no Acknowledge button**

- The banner only shows while a downtime or drill is running.
- The button only shows for the department's coordinator or backup. Check that you saved the customer's account ID for Ward 3B, including `qm:` (see section 4).

**The incident panel doesn't show**

- If the panel isn't on the incident at all, open it from the Fallback button under the incident's title.
- If the Fallback panel only shows on some incidents, open the panel's ⋯ menu and choose **Show for all work items**. You need to be a Jira admin.
- Check the work type. Fallback only works with types named "Incident" or "[System] Incident". Renamed or translated types don't work.

**The incident can't be resolved because the resolution list is empty**

New Jira sites can start with no resolutions. You need to be a Jira admin.

1. Open Jira **Settings** → **Work items** → **Resolutions**.
2. Add one, for example "Done".
3. Go back to the incident and resolve it. Recovery then starts by itself.

**Downtime Coach doesn't appear in Rovo**

- Check that Rovo is turned on for the site where you installed Fallback.
- In **Chat**, choose **Agents** and search for "Downtime Coach" by name.
- Log in with a Jira account. Portal-only customers can't use it.

**Nothing happens at the deadline**

- The board marks late departments as overdue at its next refresh, within about 30 seconds.
- The backup is asked by a check that runs every 5 minutes. Until then, the board shows "Backup not asked yet". Wait a few minutes.
- A drill never adds a comment to an incident. Only a real downtime does.

**Start drill is turned off**

Only one downtime or drill can run at a time. Finish the back-entry for every department first.

**The times look wrong**

Fallback shows times in the hospital's time zone. The demo uses Asia/Manila. You can change it in **Fallback setup** → **Settings** → **Time zone**.

## 9. Data and privacy

Fallback never stores patient data. This is what it stores:

- **Hospital setup:** systems, departments, approved procedures, deadlines, other settings, and which department follows which procedure when a system is down.
- **Staff:** names, account IDs and work extensions of coordinators and backups, the improvement owner's name and account ID, and the phone tree (names, roles and work extensions). Never personal phone numbers.
- **Downtimes and drills:** which systems were down, when each one started and ended, who acknowledged, when and how, and who stood a department down or scheduled a planned downtime.
- **Recovery:** the number of forms entered, the total number of forms, and when each department finished.
- **Findings:** what went wrong in each drill, as one short line each.

Please don't type patient details into any text box.

Fallback runs on Forge, Atlassian's own app platform, and keeps its data in Forge storage. It sends nothing to outside services.

Fallback is free to run. It uses no paid services.

## 10. For developers

You need the Forge CLI, Atlassian's command line tool for building apps. Replace `<your-env>` with your own development environment.

Run `forge register` first to create your own app ID, because the manifest has the team's app ID.

```
forge deploy -e <your-env>
forge install -e <your-env>
```

- `forge deploy` uploads the app.
- `forge install` installs it on your site.

The technical design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
