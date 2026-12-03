# Fallback: Product Requirements

**Fallback: hospital downtime readiness, from drill to recovery.**

When a hospital's digital systems go down, every department has to switch to paper, and someone has to confirm each one actually did. When the systems come back, every paper record has to be typed back in. Fallback lets hospitals practise this with drills, coordinate it during planned and unplanned outages, and track recovery until every department is done. It also turns what each drill exposed into assigned fixes that get checked at the next drill.

Fallback gives teams the context they need: the right approved procedure for the right department, the moment a system goes down.

Codegeist 2026 entry. Category: Specialized Industries. Bonus: Best Agents.

## 1. The problem

All sources are from 2023 to 2026.

- **Outages are widespread.** After the faulty CrowdStrike update in July 2024, 759 of 2,232 US hospitals with available data (34.0%) lost network responsiveness. Most affected services recovered within 6 hours, but 43 services (7.8%) were down for more than 48 hours. (JAMA Network Open, 2025)
- **Plans exist but aren't tested, and departments can't reach each other.** At Massachusetts General Hospital, every department had a downtime plan, but only 77% had tested it, and only 33% had a backup for communicating with other departments. Staff reported problems with paper charting, handoffs without digital systems, reconciling data during recovery, and switching quickly to downtime procedures when an outage starts. (Prehospital and Disaster Medicine, 2026)
- **Even good procedures have gaps.** In a Sydney health district, staff feedback after a planned downtime found 24 areas to improve, including resources, downtime materials, downtime support, and communication about when downtime starts and ends. (Applied Clinical Informatics, 2023)
- **The stakes are high.** Among patients already admitted when a ransomware attack begins, in-hospital mortality rises by 34–38%. This is an association, not proof of cause. (American Economic Journal: Economic Policy, 2026)
- **Official guidance expects this planning.** The 2025 SAFER Guides include a Contingency Planning guide with recommended safety practices for planned or unplanned EHR unavailability. (HealthIT.gov)
- **Philippine example.** A 2023 ransomware attack forced PhilHealth, the national health insurer, to shift to manual operations. (Manila Bulletin)

### How Fallback is different

Existing downtime products, such as Taylor's iMedDowntime and eMedApps' CareFinity, mostly keep patient records readable during an outage. Fallback doesn't touch patient data at all. It coordinates the people: which departments must switch to paper, whether each one did, and whether each one finished recovering. It also closes the loop: drill findings become Jira tasks with owners, checked at the next drill. Fallback works alongside the hospital's paper procedures and records tools rather than replacing them, and it never claims to save lives.

## 2. Users

- **Hospital IT:** sets up systems, departments, the mapping, procedures and deadlines; schedules planned downtime; runs drills.
- **IT / incident team:** raises incidents in Jira Service Management and watches the command board during an outage.
- **Department coordinators:** get their department's procedure, acknowledge (from a phone if necessary), log back-entry progress, and are named in the improvement tasks for their department. They may use only the service portal (a customer account, with no Jira seat), so acknowledgements work from the portal. Downtime Coach is for staff who use Jira.
- **Backup coordinators:** notified when their department misses the acknowledgement deadline.
- **Improvement owner:** a licensed user who owns Close the Gaps tasks.

## 3. MVP features

Everything below is a must-have. Every flow must work on data entered by hand, not only on the demo loader's data.

### Prepare (one-time setup by hospital IT)
- Systems (e.g. Lab orders, Pharmacy, Patient records), and departments, each with a coordinator and a backup coordinator.
- Mapping: which departments depend on which system, and which approved procedure each one follows. Each procedure is stored with its version and who approved it.
- Rules: an acknowledgement deadline and a back-entry deadline, both set by the hospital.
- Improvement owner (a licensed user who owns Close the Gaps tasks).
- Offline pack: a printable procedure binder plus a phone tree (a call list for passing the news on), for when nothing digital works.
- Demo-hospital loader, so the app can be shown without setting everything up by hand, with a reset button to start over. On a new site, the loader uses the installing user for every coordinator, backup and improvement-owner role.

### Practice (drills)
- Run a simulated outage, clearly marked DRILL. Drills need no real incident.
- Track acknowledgement times, flag departments that don't respond, and run a practice recovery.
- Produce a readiness report that compares drills over time.

### Respond (planned or unplanned)
- **Planned downtime:** scheduled ahead of time. Departments acknowledge in advance, and it switches on automatically at the start time.
- **Unplanned downtime:** an incident is raised in Jira Service Management, and Fallback picks up the affected system from it. Each affected department gets its own procedure, and a banner appears on the service portal.
- An incident panel on each incident shows every affected department's status, with buttons to activate or stand down a department by hand.
- Coordinators acknowledge, from their phones if necessary.
- The incident team can also record an acknowledgement on the command board for a department that called in by phone.
- A check runs every 5 minutes to find departments past their deadline.
- Departments that miss the deadline turn red on the board and in the portal banner, and the backup coordinator is mentioned on the incident when there is one.
- A live command board shows every department's status.

### Recover and review
- When the incident is resolved, Fallback creates back-entry tasks for each department, with deadlines.
- Progress is logged as counts only ("32 of 40 forms entered"), never patient details.
- Recovery closes only when every department's back-entry tasks are done.
- The final report covers acknowledgement times, coverage, overdue departments and recovery time.

### Close the Gaps
- **Findings:** after a drill, Fallback lists what went wrong, such as late departments, missing backup coordinators and outdated procedure versions.
- **Improvement plan:** one click creates an "After-action review" Jira task (timeline, numbers, findings) plus one linked Jira task per finding. Each is assigned to the improvement owner, with the department's coordinator named in it. The same summary shows in the app.
- **Follow-up:** the next drill checks the last drill's tasks and shows the trend, for example "3 of 4 gaps fixed".

### Downtime Coach (Rovo agent)
- Answers from approved procedures only, for example when a department (e.g. Ward 3B) asks "Lab is down. What do we do?" It never writes clinical instructions itself.
- Actions: acknowledge for my department, log back-entry progress, list what's outstanding.
- Works in Rovo chat in Jira, and in Jira Automation rules. In Automation it can only answer questions and list what's outstanding, because Automation won't run create or update actions.

## 4. What's left out

- Patient data of any kind. Fallback stores only staff names and account IDs, work extensions, timestamps, counts, and hospital setup.
- Integrations with real hospital systems
- SMS alerts
- AI-written instructions

## 5. Outage scenarios

| Outage | Does Fallback work? | What staff do |
| --- | --- | --- |
| Planned maintenance | Yes | Scheduled ahead; acknowledge beforehand |
| Records system or server failure | Yes | Normal flow |
| Hospital PCs crash (CrowdStrike-style) | Yes, from phones | Phones still work; during CrowdStrike, Mac and Linux hosts were unaffected (RSM, 2024) |
| Ransomware | Yes, from phones, if hospital policy allows | Fallback runs on Atlassian's cloud, outside the hospital network; avoid possibly infected PCs |
| Hospital network or internet down | Possibly, via phones on mobile data | Otherwise use the offline pack |
| Atlassian down, or no connectivity at all | No | Printed pack and phone tree; enter the timeline afterwards for recovery |

During CrowdStrike, facilities used alternative communication methods, such as phones and walkie-talkies, to coordinate care (AHIMA). Fallback gives that phone-based coordination a structure: who acknowledged, who's overdue, and what's still left to recover.

## 6. Demo story (4 minutes 30 seconds)

1. **(0:00)** Name and tagline: "Fallback: hospital downtime readiness, from drill to recovery." Then the problem: 759 hospitals disrupted by a faulty security update in July 2024, and only 33% of departments with a backup way to reach other departments.
2. **(0:35)** Setup: the mapping from systems to departments and procedures.
3. **(1:00)** Drill, "Lab orders down": departments light up, one goes overdue and escalates, and one acknowledges from a phone.
4. **(2:05)** Downtime Coach answers a department's question from its approved procedure.
5. **(2:35)** Recovery tasks and the readiness report.
6. **(3:15)** Close the Gaps: the "After-action review" Jira task and the linked task for each finding, then "3 of 4 gaps fixed" at the next drill.
7. **(4:00)** Close: what it adds beyond Jira Service Management, no patient data, the offline fallback, and use beyond hospitals. Ends at 4:30.

## Sources
- JAMA Network Open (2025), Patient Care Technology Disruptions Associated With the CrowdStrike Outage: https://pmc.ncbi.nlm.nih.gov/articles/PMC12276631/
- Applied Clinical Informatics (2023), Lyon et al., What Goes Up, Must Come Down: https://doi.org/10.1055/s-0043-1768995
- American Economic Journal: Economic Policy (2026), Neprash, McGlave and Nikpay, Hacked to Pieces?: https://doi.org/10.1257/pol.20240594
- HealthIT.gov, 2025 SAFER Guides (Contingency Planning): https://www.healthit.gov/topic/safety/safer-guides
- Manila Bulletin (2023), PhilHealth shifts to manual operations: https://mb.com.ph/2023/9/26/ransomware-attack-forces-phil-health-to-shift-to-manual-operations-eyes-full-restoration-of-systems-soon
- AHIMA Journal, What HI professionals can learn from a corrupted software update: https://journal.ahima.org/page/what-hi-professionals-can-learn-from-a-corrupted-software-update
- Prehospital and Disaster Medicine (2026), Garcia Dolagaray et al., Healthcare Downtime Readiness Pre and Post CrowdStrike (conference abstract): https://www.cambridge.org/core/journals/prehospital-and-disaster-medicine/article/healthcare-downtime-readiness-pre-and-post-crowdstrike/D45DAF802F83CCC43AB22F1423DE8A3A
- RSM US (2024), Health care organization resiliency in the face of CrowdStrike downtime: https://rsmus.com/insights/industries/health-care/health-care-organization-resiliency-in-the-face-of-crowdstrike-downtime.html

Technical design: see [ARCHITECTURE.md](ARCHITECTURE.md)
