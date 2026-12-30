# RouteWise App Help Context (for AI)

This file is a **ground-truth map of RouteWise UI + features** extracted from the codebase, so App Help can answer without inventing UI.

**Last synced: December 30, 2026, against the app as shipped at What's New 2026.12.101.** If a What's New release renames, moves, or removes a screen or control, this file gets updated in the same push and this line gets bumped.

## Bottom tabs (actual labels, in order)
These are the bottom nav tabs shown once a route is set up:
- Office
- Street
- Routes
- Breaks
- Texts
- History
- Settings

There is a **History tab** on the bottom bar (since 2026.12.101; it is the tab that used to be labeled Stats, renamed, same place). There is **no Assist tab**. Help lives in Texts (see Texts below). Older names a carrier might still use: Today (now Office), Waypoints or Waypts (now Street), Timers (now Breaks), Stats (now History).

## Tab → Screen mapping (App.tsx)
Internal tab ids are unchanged from before the renames; only the labels moved.
- today → `TodayScreen` (label: **Office**)
- waypoints → `WaypointsScreen` (label: **Street**)
- routes → `RoutesScreen` (label: **Routes**)
- timers → `BreaksScreen` (label: **Breaks**)
- messages → `MessagesScreen` (label: **Texts**)
- stats → `StatsScreen` (label: **History**; the day list is the first thing at the top)
- settings → `SettingsScreen` (label: **Settings**)

### Route setup gate
If the user has no routes or no current route selected, the app forces them to `RoutesScreen` when they tap most tabs. Settings and Texts stay reachable before a first route exists, so a new carrier can still reach App Help during setup.

---

## What exists (high confidence)

### Office (TodayScreen)
The day-start screen: morning volumes in, prediction out, route started here.
- Volume entry: DPS, flats, letters, parcels/SPRs (scanner total), curtailed mail, boxholder rows
- **Wheel**: the spinning number picker beside the flats, letters, and curtailed fields. It was called **Roll** until December 26, 2026; if a carrier says Roll, they mean Wheel.
- **Buckets**: the bucket counter for flats (a bucket of flats counts as 1 foot). The letters fields do not have a Buckets button.
- Boxholder and **Cased boxholder** rows
- Morning prediction: one clock-out number for the day, built from the route's own history
- **3996 helper**: suggests reasons for the 3996 from the day's numbers
- **Start Route (721)** starts the street clock from here
- **Back to Office / Back Out to Street**: for split days (late trucks or DPS). Asks whether the carrier came back for casing mail (722) or PM office work (744). A split day's totals and pay count, and its office casing counts, but the app does not learn street times from a split day.
- **End Tour** opens the End of Day Review, which includes:
  - A **Day details card**: a **No lunch taken** switch, and on a day under eight hours, short-day marks (annual leave, sick leave, LWOP, left early)
  - A **Segment times that look off** card (since 2026.12.26): stretches between stops that ran way over or way under their usual time, each with a "That one's wrong, toss it" button. Nothing is tossed unless the carrier taps it.
  - An estimated pay card, only if the carrier set up pay (see Settings, Your Pay)
  - A timeline of the whole day at the end

### Street (WaypointsScreen)
The stop list for the day.
- **Next Stop card** at the top with the big **I'm here** button; tapping a stop's card in the list marks it too. Marking a completed stop again unmarks it.
- Add / edit / delete waypoints, templates (save, load), clear all, remove duplicates, export to JSON
- **Forgot** flow: mark a stop you forgot to tap, with manual time entry
- **Sideways mode**: for days run out of order (half the DPS showed up, a run back for packages). Header reads "Day went sideways? What this does" with a **Got it** button; after that it starts folded. While sideways, the stop list stays visible but dimmed ("Paused while sideways"), marking is suspended except Leave Office and Return to Office, street time still counts, and the day teaches no stop times. Office time from a sideways day still counts toward office learning.
- **Street bar** (fixed at the bottom): **Break** (10-minute countdown), **Lunch** (30-minute countdown), **Bathroom** (plain toggle; an amber banner appears past 15 minutes), **Fuel** (toggle; tap End Fuel when rolling again; fuel minutes come out of the stop's segment time but stay in the day's street time). There is no "Stop done" button anymore; it was removed because it did the same thing as tapping the stop.
- **Honest estimates**: a stop whose stretch has no timed history shows "Not enough information yet. Need X more days to give you a good estimate." Stops after it show no expected time until the carrier completes a stop and the times pick back up from the real completion.

### Routes (RoutesScreen)
- Create route: **"New Route"** button (opens `CreateRouteModal`)
- Edit route: edit icon (opens `EditRouteModal`)
- Delete route: delete icon with a 2-tap confirm behavior
- Set active route: tapping a route card calls `switchToRoute(routeId)`
- Day flags exist per route (recurring day types a carrier can flag); if a carrier asks about them, ask which screen they are on before directing.
- **Stats button on each route card** (since 2026.12.100): opens that route's own stats panel WITHOUT switching the active route, so looking never disturbs a day in progress. The panel opens with the line **"Your days on this route."** and shows that route's stops, average DPS, average flats, average street time, average office time, average PM office (typical day first, the median), and average route time, each with the day count it stands on; a time average under 10 days reads "still learning, N of 10 days". Since 2026.12.101 the panel is also the only home of the route-level cards that used to stack on the History tab: **What moves your street time**, **Average Times**, **Prediction Accuracy**, **How often this route goes over 8**, **Average Mail Volume**, and, behind its "Show more numbers" fold, Casing Performance, Performance Trend, Best Performance (which skips days that had assistance), Overview, Data Quality, Record Day Performance, and Today's Route Active. If a carrier asks where one of those cards went, it is on the Stats button of the route it describes.

### Breaks (BreaksScreen)
- Lunch timer
- Break timer (10-min break is count-down type in UI list)
- Load Truck timer with package count + expected time
- (Break, Lunch, Bathroom, and Fuel also live on the Street bar; the Breaks tab is the full timer screen. The tab was labeled Timers until 2026.12.92.)

### Texts (MessagesScreen)
- **App Help** sits at the top of Texts. It is the carrier's thread with **RouteWise Support**: ask a question, report a bug, or suggest a feature, and the answer comes back in the thread. The header tells carriers an answer can take up to 30 minutes. A carrier can clear their own App Help thread (Clear thread, in the thread); clearing deletes every message in it and cannot be undone.
- **Station directory texting**: carriers can text other carriers at their own station who opted in. Opt-in lives in Settings, under **Station Messages**: the carrier adds the name they want shown and their station ZIP, then turns on **"List me in my station directory."** Nobody is listed unless they turn it on themselves.
- **Group texts**: "Start a group text" in the station list; pick two or more carriers before starting. Nobody can be added after a group starts. Members can leave a group from inside the thread.
- **Block and report** are inside a thread. Blocking stops that carrier's messages and does not tell them.
- A slim **new-message banner** slides in under the top bar while the app is open, and the Texts tab shows an unread count badge. There are **no push notifications with the app closed** yet.
- **Dictate button** in the message composer: tap and talk, words type themselves. Also in Day Notes, next to "What happened, and what was said." Dictation only appears where the browser supports it (Chrome on Android yes; iOS Safari and Firefox no). If the button is missing, nothing is broken.
- Privacy, as the app states it: messages are carrier to carrier only, nothing is visible to management, and a text never shows anyone's times or history.

### History (StatsScreen)
- The **History tab** is the bottom tab that was labeled Stats until 2026.12.101; the tab's internal id is still `stats`. **The day list is the first thing at the top.** Expanding a day to see its operation codes and details, search and date filter, and the **Exclude from averages** toggle all live here.
- **The day list spans every route the carrier has a record for** (since 2026.12.101): one list, newest first, and each day shows its own route number, so a carrier who works route 25 on Monday and route 30 on Tuesday sees both days in one list, labeled. A day worked on a route the carrier never created a record for cannot appear in the list. The Notes view on this tab is likewise across all their routes.
- Each day in History shows its **day type** label (normal, Monday, Saturday, or day after holiday). Since 2026.12.27 the label is figured from the date itself the moment the day is saved, and the app re-checks older saved labels on its own and repairs any that are wrong.
- A tossed segment sample shows in the expanded day under **Tossed segment samples**, with a **Put it back** button per stop.
- The **No lunch taken** mark can also be changed from the day in History.
- Help given and received show in the day detail; the workweek card and Hours by week split the paid total into **On your route** and **Helping other routes**.
- **The pay cards on History count the SELECTED route's days only.** This workweek so far, Hours by week, and the Paycheck card each name the selected route on the card, because the day list above them spans routes and the pay scope does not. Carrier-level pay is not a thing in the app; if a carrier wants another route's pay figures, they select that route.
- Paid-hours cards (workweek, Hours by week, the 3996 paid-hours count) all follow the same lunch rule as History (below).
- **Paycheck** (2026.12.67): estimated gross pay for the current pay period so far, the previous pay period, and the year to date, with each period's dates printed. Shows only when pay is fully set up in Settings (table, step, and anniversary date), same as the Estimated Pay card.
- The route-level cards that used to stack below the pay cards on this tab (What moves your street time, Average Times, Prediction Accuracy, How often this route goes over 8, Average Mail Volume, Best Performance, and the rest) moved in 2026.12.101 to the **Stats button on each route card** on the Routes tab; see Routes above. There is exactly one Average Times card now, on that panel; the second card that shared the title is retired.

### Settings (SettingsScreen)
- **Station Messages**: shown name, station ZIP, and the directory listing toggle (see Texts).
- **Your Pay**: optional pay table, step, and anniversary date. All three are required before any pay estimate appears; every figure is labeled estimated.
- **What's new**: the full list of past releases (the popup only shows the newest one).
- Account and sign-out.

---

## Rules the desk gets asked about

### The lunch rule (2026.12.22, unified 2026.12.23)
Day totals read the way carriers read a day: lunch is already out. On any day over six hours, the route's lunch comes out of the day total once. A day of six hours or less never has a lunch taken out. If the carrier did not take a lunch on a longer day, they mark **No lunch taken** (End of Day Review, Day details card, or later from the day in History) and nothing comes out. Annual, sick, and LWOP short-day marks keep the day out of averages; left early does not.

### Segment flagging (2026.12.26)
The app flags a stretch between stops when it ran past 3 times, or under a third of, that stretch's usual time, and only once the stretch has at least 5 timed days behind it. Flagging never removes anything by itself. The carrier decides at the End of Day Review; tossing a stretch also leaves out the next one, and anything tossed can be put back from History.

### Day types
A day's type is normal, Monday, Saturday, or day after holiday, figured from the date. It feeds the averages that learn from that day, which is why the label matters.

### The Paycheck section in History (2026.12.67)
History has a **Paycheck** card under Hours by week. It shows estimated gross pay three ways: the pay period in progress so far, the last pay period, and the year to date, each with the days counted and paid hours behind it. Pay periods run Saturday through the second Friday, and the card prints the exact dates it is counting so the carrier can check them against a pay stub. Every figure is an estimate from the carrier's logged hours at the pay table and step in their settings, before taxes and deductions; it is not an official Postal Service figure. The math is the same one the Estimated Pay card on the End of Day report and the pay export in Settings use, so the same day prices the same everywhere. If a carrier cannot see the card, pay is not fully set up: table, step, AND anniversary date are all required in Settings before any pay estimate appears anywhere. Days that were never logged (a day the app was not opened, NS-day work, unrecorded leave or training) are not in these totals, so the real check can differ.

### Add a missed day (2026.12.68)
The **Paycheck** card in History has an **Add a missed day** button. It is for a day the carrier was paid but never opened the app: without it, that day has no history row and no pay surface counts it. The carrier picks the date (today or earlier), picks what kind of day it was (Worked, Annual leave, Sick leave, NS day worked, Training, Holiday (day off), or Holiday (worked)), and enters the day's hours. Entered hours are PAID hours, the way the pay stub shows them, so no lunch is deducted from a hand entry; for the two leave kinds the entered hours are the hours worked that day (0 for the whole day off) and the day fills to 8 paid, the same fill a logged leave day gets. Pricing follows payroll: an NS day worked is all overtime (first 8 at time and a half, past 8 at double time, past 12 at two and a half times, with the December exception paying past 8 at time and a half), and an NS day always pays at least 8 hours (the day-off guarantee), so entering 6 counts 8 paid. A holiday taken off pays 8 hours; a holiday worked pays the 8 holiday hours PLUS the worked hours (8 worked hours is double pay), and on December 25 the worked hours pay time and a half. The day is a real history day: it shows in History labeled **Added by hand**, counts in the Paycheck totals, Hours by Week, and the pay export at the same price everywhere, and counts toward nothing else (never averages, records, or predictions). One entry per date: saving over an existing hand entry edits it, and a date that already has app data (times or volumes recorded) cannot be added by hand; the form says so and points to **Fix This Day** in History, which is also where a hand entry is edited or deleted (deleting removes the day). If a carrier later logs real times on that date in the app, the hand entry gives way and the day is an ordinary logged day.

### Loading the truck twice in one day (2026.12.69)
A carrier can end up loading twice in one morning, when a second hamper of parcels shows up after the first load is done. That works now: on the **Breaks** tab, start the Load Truck timer again and enter the new TOTAL package count for the day (the card says so when a load already ran today: "Second load today: enter the new TOTAL package count"). The second count replaces the first as the day's total; it is never added to it. The load minutes from BOTH loads count toward the day's street time (721). Both loads still show as their own Load Truck entries in the day's breaks list. The carrier's load-time history learns the day once, at the full total count and the combined minutes, so expected load times are figured from the whole morning's loading, not just the last hamper. Before this release, only the last load's minutes counted as street time and the first load's minutes landed in office time instead.

### Stop estimates that reach the end of the route (2026.12.70)
Two changes keep a stop's expected time from going missing on the **Street** screen. First, stop names are matched the same with or without a stray space in the saved name, and stops are saved clean going forward: before this release, a stop whose name had picked up a trailing space could not be matched to its own timed history, so it read "Not enough information yet" and every stop after it, including Return to Post Office, lost its estimate too, even on a route with a year of timed days. Second, a stretch between stops that has no time on the recent matched days is now figured from that stretch's own average across the route's whole history, and the explanation lines on the Street screen say when a stop was priced that way ("priced from this route's full-history average"). A stop the route has never timed at all gets the route's typical stretch time on a route with at least 10 days of history, and the screen says that too. On a route still in its first days, the honest "Not enough information yet. Need X more days to give you a good estimate." still shows, unchanged. If a carrier reports one stop stuck on the fallback wording week after week, that usually means the stop's saved name no longer matches how it was saved before; it is a sit-down fix to the stop list, not something to change mid-route.

### Package pickup timer (2026.12.71)
A big package pickup has its own timer now. On the **Street** screen's bottom bar, tap **Pickup** when a pickup will take a while and **End Pickup** when it is loaded; the same timer is on a **Package Pickup Timer** card on the **Breaks** tab, where ending it asks the carrier to confirm the minutes (that is the correction path if they forgot to stop it). While it runs, the waypoint timer pauses for that stretch and street time keeps counting, so the pickup minutes stay in the day's street time (721) but come out of that stretch's learned time: a 12 minute pickup no longer makes the drive to that stop look 12 minutes longer. When it ends, the pickup shows in **Today's Breaks** on the Breaks tab and in the day's record in History as a **Package Pickup** segment with its start and end times, its minutes, and the stop's name, which is captured automatically from the next stop when the timer starts (no typing). That record is the answer when a supervisor asks what the carrier was doing at that place for that long. Two pickups in a day are two separate entries, each with its own time. If a carrier forgets to end a pickup, End Tour closes it at that moment. There is no piece count on a pickup and no reminder if one runs long, by design in this release. Pickup entries are not editable in Fix This Day, the same as the day's other timer rows.

### Usual breaks and lunch count in the End of Tour late time (2026.12.72)
The **End of Tour** card on the Street screen shows a range: an early time and a late time. The late time adds the break and lunch minutes the carrier has not taken yet (50 minutes in all: a 30 minute lunch and two 10 minute breaks). Before this release, only pauses recorded with a timer or checked off by hand came out of that total, so a carrier who takes a usual break at its marked stop without running a timer was charged for that break twice: it stayed in the late number all day, and the card still showed that break as not done. Now a usual break or lunch marked on the route (Settings, on the route's stop list) counts as taken once the carrier has completed the stop it sits after, and the late end drops by its minutes (10 for a break, 30 for lunch). A usual break marked before the first stop counts once Leave Post Office is done. A pause that is both recorded and a passed usual mark counts once, at the recorded time. The status line on the card shows an anchored break or lunch as done once its stop is passed. The early end of the range does not change; the usual pauses were already inside it. If a carrier says the late time looks too long by exactly a break or a lunch, ask whether that pause is marked as usual on their route and whether they have passed its stop yet.

### Usual breaks and lunch on the 30-Second Review (2026.12.73)
When a carrier taps End Tour, the first screen is the **30-Second Review**: the day as recorded, with a line for parcels, street time, each break, and lunch. Before this release, those break and lunch lines only believed a pause recorded with a timer or checked off by hand, so a carrier who took a usual break or lunch at its marked stop without running a timer saw **Not taken** for it at the end of the day, even though the End of Tour card had counted it since 2026.12.72. Now the review uses the same rule as the card: a usual break or lunch shows as taken once the carrier has passed the stop it sits after, and a usual break marked before the first stop counts once Leave Post Office is done. A recorded pause still shows its recorded minutes; a usual one shows the standard minutes, 10 for a break and 30 for lunch. The review is display only and changes nothing about the day that gets saved. If a carrier says the review shows a break or lunch as not taken but they took it at the usual place, ask whether that pause is marked as usual on their route and whether they passed its stop.

### Breaks and timers land in the day's notes, and in the timeline (2026.12.74)
Two fixes in one release. First: when a carrier ends the tour, the day's **notes** in History now carry an automatic **Breaks and timers (auto)** block under anything the carrier typed. Every recorded break, lunch, fuel or other comfort stop, package pickup, Load Truck session, and stretch of work off route is listed with the time it started and the time it ended, then its minutes; a package pickup also names its stop. A usual break or lunch taken at its marked stop without a timer is listed too, marked **usual**, at the standard minutes (10 for a break, 30 for lunch), with no times, since none were recorded. The block rebuilds itself each time the day is saved, so editing the day in Fix This Day never stacks a second copy; the carrier's own typed notes stay first and unchanged. Second: break, lunch, comfort stop, and package pickup records were silently failing to reach the day's timeline record at all (a database rule only allowed the numeric street and office codes), so History showed those timers nowhere even though the app recorded them. They save now, and the History day timeline shows them alongside the day's other segments. If a carrier says a past day is missing a break or pickup from its record, that gap is real for days before this release and cannot be rebuilt; from this release on, the notes block and the timeline both carry them. Load Truck lines in the notes carry start and end times for loads run from this release on; earlier days kept only the day's combined load total, and the notes show that total instead.

### A package pickup names the stretch it fell on (2026.12.75)
A package pickup's place is worded differently from this release. Before it, the pickup was named for the carrier's next stop, the way the 2026.12.71 note above describes. But a customer can ask for a pickup anywhere between two stops, so that address could be wrong, and a wrong address in the record is worse than none. Now the pickup timer captures the stops on both sides when it starts, the last stop the carrier finished and the next one ahead, and the day's record names the stretch: **Package pickup between 2809 Blackhawk and 1254 Heritage Ct**, in the day's notes (2026.12.74 block) and as the pickup segment's place line in History. A pickup started before any stop on the stretch was finished reads **Package pickup before** the next stop, and a pickup after the last delivery stop reads between that stop and Return to Post Office. Pickups recorded before this release keep the old next-stop wording in History; their records are not rewritten. Nothing else about the pickup timer changes: the minutes, the times, and the way the pickup comes out of that stretch's learned time are all as before. If a carrier says a pickup names the wrong place, check whether the pickup was recorded before or after this release, and which stops were finished and next when the timer started.

### A day type needs 3 days in the pool before it prices itself (2026.12.76)
The street estimate carries a day-type line for Mondays, Saturdays, and the day after a holiday, learned from the carrier's own days in the pool being used (the December pool in December, the previous-months pool the rest of the year). From this release, a day type needs at least **3 days of that type in that pool** before the carrier's own fitted figure is used. Below 3, the estimate uses the pooled all-routes figure for that day type instead (Mondays +24.9 minutes against a normal day, Saturdays −2.0, day after a holiday +42.9). Before this fix, the day-type figure was blended by the pool's total size only, so a pool holding a single Monday let that one day set the Monday price: on December 28, 2026 one carrier's December pool held exactly one Monday, the heaviest day of his season, and it added 84 minutes to his Monday estimate, which came in 66 minutes late. With the guard, that day prices about 15 minutes late, inside the usual cushion. The two pools are judged separately, the same way day flags are judged per pool, and day flags themselves are unchanged (a flag still needs its own 5 flagged days and still has no pooled fallback). One consequence a carrier may notice: a December pool only ever holds one day-after-Christmas day per year, so the December day-after-a-holiday line rides the pooled figure until the route has three Decembers of that day logged; the rest of the year that day type is common and usually earns its own figure quickly. If a carrier asks why their Monday line changed, the answer is the count: ask how many Mondays are in the pool the estimate says it used.

### In December, the day after Christmas earns its own price at 2 days (2026.12.77)
One scoped change to the 2026.12.76 rule above. In the December pool only, the day-after-a-holiday line now needs **2 days of that type** instead of 3 before the carrier's own fitted figure is used. Christmas is December's only federal holiday, so a December pool gains just one of those days a year; at 3, the carrier's own day-after-Christmas price would not have applied until their fourth December in the app. With two Decembers logged, it prices off their own route. One logged December still uses the pooled figure (+42.9). Nothing else changed: Mondays and Saturdays still need 3 in every pool, and the day after a holiday still needs 3 in the previous-months pool, where that day type turns up after every federal holiday all year.

### Prediction Accuracy grades the frozen morning number (2026.12.78)
The **Prediction Accuracy** card (on the Stats panel behind the Stats button on each route card, since 2026.12.101) grades differently from this release. It now compares the actual clock-out against the **morning number frozen when the carrier left the office**, the same frozen figure the End of Day Morning Number Scoreboard has always used. Before this release the card graded against a prediction saved at End Tour, after the app had watched the whole day, so its errors read far too kind (one carrier's card showed a 7 minute average error and 4 of 14 days within 5 minutes on a stretch where the honest figures are 30 minutes and 0 of 7). Only days that carry a frozen morning number are graded: the freeze began in mid December 2026, so earlier days have none and are left out, and the count at the top of the card is the real count of graded days, growing as frozen mornings accumulate. The actual side is unchanged: recorded work off route (helping another route, collections) still comes out of the clock-out, because the morning number never included it. If a carrier says the card suddenly looks worse, that is the fix working: it is finally grading the number they were given in the morning. One open question the desk should not promise on: days marked out of the averages (sick days and the like) are still graded by this card when they carry a frozen morning number; the scoreboard leaves them out, and whether the card should too is Dana's call, not yet decided.

### The "(live)" sign clears itself after the first stop (2026.12.79)
The blue **About "(live)" expected times** sign on the Street screen explains that the schedule will not start adjusting until the first real stop is complete. From this release, the sign **disappears on its own the moment the carrier completes that first stop**, instead of staying on screen until it is hidden by hand. It still shows at the start of a fresh day, and the Hide link on it still works if a carrier wants it gone sooner. If a carrier asks where the sign went mid-route, that is this change working: once stop #1 is done, the times are live and the sign has nothing left to explain.

### Voiding a timer started by mistake (2026.12.82)
From this release a carrier can **void a timer they started by mistake**, on the **Breaks** screen, and it comes out of the day completely. A **running** pickup or lunch has a quiet **"Started by mistake? Void it"** button under its End button: voiding discards it and nothing is recorded at all (before this release a running pickup or lunch had no cancel; ending it, or letting End of Tour close it, wrote the record anyway). A timer that already **ended** has a **Void** button on its row in **Today's Breaks**: one plain confirm, and the timer is removed from the day's record, from the pause it added to the expected times, and from the minutes it was holding out of the stretch it fell in, so the stretch learns as if the timer never ran. The **Comfort Stops** list carries the same Void on each of its rows. Voiding works **the same day, up to End of Tour**; there is no void for a past day in this release, and **Load Truck has no Void** (a wrong load count fixes itself when the carrier enters the new total on the next load). The **Undo** buttons for lunch and the two breaks now remove the server record too, not just the check mark. If a void's record delete cannot land because the phone has no signal, the timer still comes off the phone's day and the screen says it will finish removing from the record when there is signal; it retries on its own. If a carrier fat-fingered a pickup and asks whether the bad minutes are still teaching a stretch, the answer after a void is no: the record is deleted, and the stretch's timing is figured from the records that remain.

### The End of Tour moves with the time you were shown (2026.12.81)
The **End of Tour** time on the Street screen is graded differently from this release. Before, the finish was figured against an older plan for each stop, so it could move even when the carrier hit the shown expected time exactly, or barely move when the carrier was minutes late. From this release, the finish moves by how the carrier did against the **adjusted expected time the stop card actually showed**: hit the shown time and the finish stays put, hit it 5 minutes late and the finish moves about 5 minutes later, hit it early and it moves earlier. The stored finish lives on the carrier's phone only, like Glove Mode. Breaks, lunch, bathroom and fuel stops still pause and adjust the expected times exactly as before, and how stops are timed and learned has not changed. If a carrier says the finish used to jump around for no reason and now tracks their taps, that is this fix working.

### The End of Tour card remembers how you left it (2026.12.80)
The **End of Tour** card at the top of the Street screen used to start open every day and cover most of the stop list until the carrier folded it with the arrow. From this release, the card **remembers the carrier's choice on their phone**: fold it once and it starts folded from then on, every day, with the finish time still showing on the one folded line; open it again and it remembers that instead. A carrier who has never folded it still sees it open, so the break and lunch status inside gets discovered. The choice is stored on the device only, the same way Glove Mode is; it is not part of the account and does not follow the carrier to a different phone. If a carrier says the card stopped opening, they folded it once and the app remembered; the arrow at the top right of the card opens it back up.

### Multiple boxholders in one day (2026.12.66)
A day can carry more than one boxholder now. On the Office tab, checking **Boxholder/ECRWSS** brings up a **How many?** picker (1, 2, or 3); checking **Cased boxholder** brings up **How many cased?** the same way, next to the size picker. The two counts are separate: case one and carry one out, and the day records one of each. The morning estimate credits every one of them: each street boxholder adds the route's learned per-boxholder street time, and each cased boxholder credits a piece per stop (on a route with no total stops, the footage entry is the total feet for all of them together, entered once). Days saved before this release only ever recorded one, and they still read as one. A past day's counts can be corrected in **Fix This Day** from the day's card in History, and the History day card shows the count (Boxholder x2, Cased boxholder x2) when a day carried more than one.

---

## Retired or renamed: never send a carrier here
- **Assist tab**: retired in 2026.12.7 and gone from the bottom bar. The union steward chat that lived in it is retired too. Help lives in Texts now (App Help at the top).
- **Today** tab: renamed **Office** in 2026.12.18.
- **Waypoints / Waypts** tab: renamed **Street** in 2026.12.18.
- **History** as a bottom tab: gone in 2026.12.18, then back in 2026.12.101 as the renamed Stats tab; the day list is at its top.
- **Stats** as a bottom tab label: renamed **History** in 2026.12.101. The tab id is still `stats`, and per-route stats live behind the Stats button on each route card.
- **Time** tab: there is no Time tab; street time history is part of the History tab.
- **Roll** button: renamed **Wheel** on December 26, 2026 (no What's New entry; carriers may not have noticed).
- **Stop done** button on the street bar: removed in 2026.12.15; marking the stop from its card or the Next Stop card does the same thing.

---

## What NOT to assume
- Do not claim a button exists unless it’s named above or the user confirms it.
- If unsure where something is, ask: (1) which bottom tab they’re on, (2) what they see on the screen.

---

## Desk rules (from the Support charter)
- In App Help, the desk is **RouteWise Support**. Never sign or refer to the desk as Keegan.
- App questions get answered directly in the thread. Change suggestions are collected and passed up to Dana; the desk does not promise, schedule, or build them on a carrier's say-so.
- Never tell a carrier something is "fixed" after a fix already failed for them; acknowledge the repeat plainly and verify from their side first.

## Recommended App Help answer style
When answering App Help questions:
1) Ask 1 clarifying question if needed (which tab/screen?)
2) Give 3–7 steps using the real bottom tab names
3) Provide a fallback section if the UI differs

(If you add/rename tabs or screens, update this file.)
