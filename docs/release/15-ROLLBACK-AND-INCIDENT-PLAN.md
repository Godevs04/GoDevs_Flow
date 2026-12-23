# 15 · Rollback and incident plan

A store cannot put an older version back on people's phones. Stop the rollout, then release a fix with a higher version.

| Situation | First step | Then |
|---|---|---|
| Crash or broken flow in a new version | Apple: pause the phased release. Google: halt the staged rollout | Fix, test, submit; ask Apple for an expedited review if it is serious |
| Wrong amounts or double entries | Stop the rollout and stop the affected action on the server | Find the affected records and tell those businesses. Correct with returns or journals, never by editing the database |
| Data seen by the wrong business | Take the API offline | Keep the logs, find the cause, get legal advice on who must be told and by when |
| Leaked key or password | Replace it | End all sessions and check the audit log |
| Bad API release | Deploy the previous version | Database changes only add, so the older API should still run. Test this on staging |
| Lost signing key | Restore from EAS or the backup | Google can reset an upload key; Apple certificates can be made again |

**Rollout:** Google 10%, 50%, 100%, with at least two days between steps. Apple phased release over seven days.

**Not in place yet:** crash reporting, server monitoring and alerts, a named on-call person, and a tested restore on the production server.

| Role | Name |
|---|---|
| Decides to stop a release | To be named by the owner |
| Fixes the app and API | To be named by the owner |
| Talks to customers | To be named by the owner |
