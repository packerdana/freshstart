// What's New, once per RELEASE, not every build.
//
// To ship a new release: add a new entry at the TOP of RELEASES with a new
// id, date, and 3-5 bullets in carrier language. That id bump is the only
// manual step. Established carriers see it once after sign-in, tap Got it,
// and never see that release again. Brand-new carriers skip it. Everyone
// can reread it in Settings > About > What's new.
//
// Truth rule: only list what is actually in the build carriers are getting.

export const RELEASES = [
  {
    id: '2026.12.124',
    date: 'January 1, 2027',
    title: 'Shelf documents: the app reads the PDFs itself',
    bullets: [
      'Documents on the shelves now open in RouteWise\u2019s own built-in reader.',
      'Before, the viewer handed each PDF to your browser\u2019s built-in PDF reader, and some browsers refuse to show a PDF inside a page at all: Edge on Android is one, and it has no setting anywhere on the phone to change it. The document area just showed an error and a download button. Now the app draws the pages itself, so the document opens the same way in every browser.',
      'Links that jump to a chapter still land on that page, and the two NALC web pages for new carriers open the way they did. One exception: the Article 8 document (M-02011) still opens the old way, because the site that hosts it will not let the app load it directly.',
    ],
  },
  {
    id: '2026.12.123',
    date: 'January 1, 2027',
    title: 'Shelf documents: the right page, and a way back',
    bullets: [
      'New carrier resources: links now jump straight to the right page, and documents open with an X to close them and come back.',
      'That viewer is on both shelves now, Carrier resources and New carrier resources, and on the Article 8 document at the foot of the Paycheck card too. Tap a document and it opens right here in the app; tap the X at the top and you are back on the shelf, right where you were. No more restarting the app to get back from a document.',
      'The Letter Carrier Resource Guide links were checked against the guide itself, page by page: probation, pay, leave, holidays, and conversion each open at their chapter. NALC\u2019s two web pages for new carriers have no section markers to jump to, so those two still open at the top of the page.',
    ],
  },
  {
    id: '2026.12.122',
    date: 'January 1, 2027',
    title: 'Morning Inputs tidy-up: the day marks sit together',
    bullets: [
      'Morning Inputs tidy-up: the 1838-C and 3999 day marks now sit together at the top, and the two boxholder boxes are side by side again.',
      'The order now reads the way you would look for it: "1838-C today," then "3999 today," then Boxholder/ECRWSS, then Cased boxholder.',
      'Nothing about how any of them work changed. Same boxes, same taps, just in a tidier order.',
    ],
  },
  {
    id: '2026.12.121',
    date: 'January 1, 2027',
    title: 'New carrier resources: the CCA job in plain words',
    bullets: [
      'New to carrying mail? The Texts inbox now has a second shelf under Carrier resources: New carrier resources. It is written for CCAs and other brand-new carriers.',
      'Six cards explain the parts nobody tells you at the start, in plain words: your first 90 days and what probation means, getting converted to career, your paycheck and the six paid CCA holidays, days off and the 360-day appointment, how your steward can help you, and the overtime lists.',
      'Under the plain words on each card is the NALC document it comes from, opening on NALC\u2019s own site, most of them at the exact chapter. Carrier resources is unchanged.',
    ],
  },
  {
    id: '2026.12.120',
    date: 'December 31, 2026',
    title: 'Examination day: one less button',
    bullets: [
      'On a no-waypoints examination day, the Street screen no longer shows a Leave for route button. Start Route on the Office tab is the leave tap, like any day, and it lands you on the Street screen, where the one button waiting is Return to office.',
      'The reminder says it the same way now: two taps today, Start Route when you head out and Return to office when you get back.',
      'Nothing else about the examination day changed: the two taps still record your street time, the mistake doors still guard the taps, and the breaks and lunch questions still come at End Tour.',
    ],
  },
  {
    id: '2026.12.119',
    date: 'December 31, 2026',
    title: 'Piece Count: a shorter name, and the 1838-C box moves up',
    bullets: [
      'The hand count has a shorter name. The switch at the top of Morning Inputs now reads Footage / Piece Count, and Fix This Day and the Stats examination pull-out call it Piece Count too. How it works did not change: your pieces still turn into footage behind the scenes, and your predictions and grades work the same.',
      'The End of Day Report line for a piece-count day now reads "Volumes piece count today."',
      'The "1838-C today" box in Morning Inputs moved up, above Boxholder/ECRWSS. Checking it works exactly as before, red counting field and all.',
    ],
  },
  {
    id: '2026.12.118',
    date: 'December 31, 2026',
    title: 'Examination day: mark the 3999',
    bullets: [
      'Route examination coming? Check the new "3999 today" box in Morning Inputs. The app asks if you want your waypoints today. Either way the day is marked: its street time stays out of your street averages and your Prediction Accuracy average, because a watched day is not a normal one. Your morning estimate still runs off your volumes exactly like any other day.',
      'Said no to waypoints? The Street screen shows just the two taps, Leave for route and Return to office. And if a tap lands too soon, both street taps have a way back: void a Start Route that fired early, or undo a Return tap and your street clock picks up right where it was, with the whole day back to normal from there.',
      'At End Tour on a no-waypoints day, the app asks how many breaks you took while you were out on the route and whether you took your lunch, so the day still gets credit for them. Anything after you got back to the office does not count.',
      'Stats keeps a pull-out of every examination day: how long the route took, how far over its own morning number it ran, the office and street split, packages and volumes, and your typical day at that much mail laid beside it. Marked the wrong day? Fix This Day sets or clears the mark and the waypoints choice.',
    ],
  },
  {
    id: '2026.12.117',
    date: 'December 31, 2026',
    title: 'Count days: mark the 1838-C, and counting time comes out of your office time',
    bullets: [
      'Management counted your casing on an 1838-C? Check the new "1838-C today" box in Morning Inputs. The day is marked on its record, and it stays out of your office averages and your Prediction Accuracy average, because a watched morning is not a normal one. Your morning estimate still runs off your volumes exactly like any other day.',
      'Checking the box opens a red field by Safety/Training: your counting minutes. Time spent counting the mail and filling out the 1838-C worksheet is Line 23 time, and the Postal Service takes it out of the route\u2019s evaluated office time. Enter it and the app takes it out of your office time too, so the day shows your real casing time. The minutes are still paid time, and your leave and clock-out estimates carry them.',
      'Not sure what Line 23 means? Tap the ? beside the field and it explains it in plain words.',
      'Your End of Day Report names the minutes in Special Conditions, and History marks the day too. Marked the wrong day, or got the minutes wrong? Fix This Day edits the box and the minutes.',
    ],
  },
  {
    id: '2026.12.116',
    date: 'December 31, 2026',
    title: 'Carrier resources: the handbooks are back, and Article 8 opens the document',
    bullets: [
      'Handbook M-39 and Handbook M-41 are back in Carrier resources, at addresses that open. M-39 is on the clock rings card again, opening at its rule that clock rings must be accurate, and both handbooks are back on The documents themselves shelf.',
      'The Article 8 questions and answers (M-02011) now open the document itself, on the Overtime questions card and at the foot of the Paycheck card. No more landing on the MRS update page and hunting from there.',
      'Everything else in Carrier resources is unchanged.',
    ],
  },
  {
    id: '2026.12.115',
    date: 'December 31, 2026',
    title: 'Inspection week: count the mail by hand',
    bullets: [
      'Getting inspected? Morning Inputs now asks how today\'s mail was counted. Flip it to Counted by hand and the letters and flats boxes take the exact piece counts instead of feet. The app turns them into footage behind the scenes, so your predictions and grades work the same as any other day.',
      'Your End of Day Report notes it in Special Conditions: "Volumes hand counted today." And if you fix the day later in History, it opens in pieces, the way you counted it.',
      'The Daily Log link is gone from Carrier resources. RouteWise already records everything that form asks for as your day happens, so the link came off the I\'m being inspected card. The inspections guide, the PET guide, and the Resource Guide are still there.',
    ],
  },
  {
    id: '2026.12.114',
    date: 'December 31, 2026',
    title: 'Carrier resources: two handbook links removed',
    bullets: [
      'Two links in Carrier resources would not open: Handbook M-39 and Handbook M-41. They are removed from the shelf until working copies are available.',
      'Everything else in Carrier resources is unchanged: the situation cards and the remaining documents work as before.',
      'The documents themselves shelf now lists the National Agreement and the 2025 JCAM.',
    ],
  },
  {
    id: '2026.12.113',
    date: 'December 31, 2026',
    title: 'Carrier resources: three documents fixed, and links that open at the right page',
    bullets: [
      'Three documents on the I\'m being inspected card would not open: the route inspections guide, the daily log, and the PET guide. All three are fixed and open now.',
      'Carrier resource links now open at the section you need instead of the first page. The 3996 card opens the JCAM at the Form 3996 rule and the Resource Guide at its chapter on the form; the inspections guide opens at the week of count and inspection; the clock rings card opens the Resource Guide at its timekeeping chapter.',
      'The documents themselves shelf still opens each document from the start, for when you want the whole document.',
    ],
  },
  {
    id: '2026.12.112',
    date: 'December 31, 2026',
    title: 'Carrier resources: the contract documents, sorted by your situation',
    bullets: [
      'App Help on the Texts tab now has Carrier resources: NALC and Postal Service documents sorted by the situation you are in, not by document name. My 3996 was denied, I\'m being inspected, Management changed my clock rings, Overtime questions.',
      'Each one opens the document on NALC\'s or USPS\'s own site. RouteWise keeps no copies, and the shelf gives no advice of its own; the one exception is the 3996 card, which states the standing rule plainly: file it daily, keep your copies, the supervisor approves or denies on the form itself, obey now and grieve later.',
      'Under the situations sits the plain document shelf: the National Agreement, the 2025 JCAM, Handbook M-39, and Handbook M-41, for when you already know the document you want.',
      'The Paycheck card on the History tab now ends with a link to NALC\'s Article 8 questions and answers, so the overtime backup is one tap from the pay figures that raise the question.',
    ],
  },
  {
    id: '2026.12.111',
    date: 'December 30, 2026',
    title: 'Double cased? Now there is a timer for casing another route',
    bullets: [
      'Cased another route this morning? On the Office screen, check Double cased and the timer pops out. Pick the route from your routes or type its number, and start it, even before you start your own route.',
      'While it runs, your own morning is paused. Tap End casing and you are back on your own route; there is no second tap. The casing minutes are not your office time, and they do not teach your own route\'s numbers anything.',
      'Your leave and finish times move later by the casing minutes while your day is live. Your morning number is still graded on your own route only: the casing minutes come back out of the grade, so a long casing cannot make your number look late.',
      'Forgot to end it? Starting your route closes the timer at that moment, and your End of Day Report shows each block by name, like "Cased Route 24: 40 min," and flags the one the app closed for you. Cased two routes in one morning? Start the timer again for the second one; each block is recorded on its own.',
      'If you end up carrying the route you cased, those minutes count as your own office time for the day, the way they should. Either way the time is paid, and it shows under Helping other routes in your pay split.',
    ],
  },
  {
    id: '2026.12.110',
    date: 'December 30, 2026',
    title: 'Traps fixed: timers that could not be escaped, and days that could not be switched',
    bullets: [
      'Work off your route (collections or helping another route) can no longer run forever. At 3 times the expected time the app ends it for real and records the time, your End of Day Report flags it and lets you fix the minutes, ending your tour ends a timer you left running, and if you started one by mistake the timer screen now has a Started by mistake? Void it button. The forgot-to-end fix now records the expected minutes you see on the screen, not the hours that actually went by.',
      'Started 744 and need to go back out? The PM Office card now has a Back Out to Street button for every 744, not just ones started through Back to Office. And Back to Office no longer marks your day a split day until you actually pick office work; backing out leaves the day alone.',
      'Started the load truck timer or a break by mistake? Both cards now have a Started by mistake? Void it button, same as lunch. Voiding records nothing.',
      'You can no longer switch routes in the middle of a day, on either screen. The day belongs to the route it started on. Finish it or cancel it first, then switch. Cancelling your route now ends a running off-route timer as part of the cancel and says so up front.',
      'The screen that comes up when you tap your last stop now has a Cancel button: it puts the screen away with nothing changed and your street time still counting, and tapping the finished last stop again brings it back. Fixing a day in History got safer too: PM Office set to 0 clears the 744 off the day timeline, and moving a day only asks about overwriting when the other route really has a day there.',
    ],
  },
  {
    id: '2026.12.109',
    date: 'December 30, 2026',
    title: 'Break timers now show they are running',
    bullets: [
      'The Vehicle, Phone, Customer, and Other tiles on the Breaks tab now turn green while their timer is running, with the minutes counting up on the tile itself.',
      'Tap the green tile again to end the break, right there on the Breaks tab. It records the same way ending it on the Street screen always did.',
      'Before, those tiles started a real timer but nothing on the screen changed, so they looked broken.',
    ],
  },
  {
    id: '2026.12.108',
    date: 'December 30, 2026',
    title: 'Tapped your last stop by mistake? You can back out now',
    bullets: [
      'The screen that comes up when you tap your last stop now has a fourth choice: That tap was a mistake.',
      'Tap it and confirm, and the stop goes back to not delivered, with its time taken off. You land back on the Street screen and carry on with your route.',
      'The other three choices work the way they always did: Sent back out, Start 744, and End Tour.',
    ],
  },
  {
    id: '2026.12.107',
    date: 'December 30, 2026',
    title: 'Started lunch by mistake? Now you can void it',
    bullets: [
      'If you start the lunch timer by accident, the orange timer card on the Street screen now has a Started by mistake? Void it button next to End.',
      'Voiding throws the running lunch away completely. Nothing is recorded, lunch is not marked taken, and the rest of your day is untouched.',
      'End still works the way it always did. End the lunch for real and it records the time, just like before.',
    ],
  },
  {
    id: '2026.12.106',
    date: 'December 30, 2026',
    title: 'A finished break moves your times right away',
    bullets: [
      'When a break or comfort stop ends, your next stop time and your finish time now move later by the length of that stop, right away. Before, they waited until you tapped your next stop.',
      'Nothing gets counted twice. Hit the next stop at its new shown time and the finish stays right where it is.',
      'Void a break you started by mistake and the times move back, the same way the break itself unwinds.',
      'Your pace still works the way it did. Running ahead or behind between stops does not move the finish on its own; that still lands at your next tap.',
    ],
  },
  {
    id: '2026.12.105',
    date: 'December 30, 2026',
    title: 'Not now means the whole backlog, and there is a way back in',
    bullets: [
      'The Not now button on the Close Yesterday card now puts off every unfinished day you have, not just the one on the card. A long backlog no longer chains you through day after day in the morning.',
      'Closing a day still moves you to the next one, so if you want to work through the whole backlog in one sitting, you still can.',
      'While the days are put off, the Office screen keeps a quiet line where the card sits: how many unfinished days you have, and a Finish one now button. Tap it any time, at home or off the clock, and the same close-out opens, oldest day first.',
      'Nothing about the days themselves changed. The finish time the card suggests, the save, and your pay all work the same as before.',
    ],
  },
  {
    id: '2026.12.104',
    date: 'December 30, 2026',
    title: 'Your route day, in a picture',
    bullets: [
      'Open a route\'s Stats from the Routes tab and the panel now starts with a donut chart of your average day: AM office, street time, and PM office, each in its own color and named in a legend with its minutes and its share of the day.',
      'Your average overtime per day sits in the middle of the donut. Overtime is part of the street and PM office time, so it does not get its own slice. A slice would count those minutes twice.',
      'The chart draws the same averages the panel already showed, over the same days. Your pay and your morning number did not change.',
    ],
  },
  {
    id: '2026.12.103',
    date: 'December 30, 2026',
    title: 'A tidy-up under the hood',
    bullets: [
      'Nothing you tap works differently. This release only takes out code the app no longer uses, left behind by older versions, so the app stays lean and easier to fix.',
      'One change you can see: the "I\'m stuck" flags are retired. History no longer shows a stuck flag badge or section on a day, and the end-of-tour review no longer mentions them. Flags saved before are still in your records, they just do not show anymore.',
      'Everything else is untouched: your days, your times, and your pay figures are exactly as they were.',
    ],
  },
  {
    id: '2026.12.102',
    date: 'December 30, 2026',
    title: 'The Breaks timers drop two duplicates and gain a train and a road button',
    bullets: [
      'The Bathroom button on the Breaks tab timer card is gone. It recorded the same stop as the Comfort Stop button, so now there is one bathroom door: the Comfort Stop button on the Break Allocation card. The Bathroom toggle on the street bar works the same as always.',
      'The generic Break countdown button on that card is gone too. It started the same ten-minute break as Take Break #1 and Take Break #2, so those two buttons on the Break Allocation card are the doors for your breaks now. The Break button on the street bar is still there.',
      'Two new buttons took their place: Stop for train and Road blocked. Sitting at a crossing or behind a closed street is not your pace, so tap the button when the wait starts and tap it again when you roll. The minutes count in your day but stay out of the time the app learns for that stretch, the same as a fuel stop.',
      'Both new stops show in the comfort stop log on the Breaks tab, where you can end one or void one the same day if you tapped it by mistake.',
    ],
  },
  {
    id: '2026.12.101',
    date: 'December 30, 2026',
    title: 'The Stats tab is now History, and it covers every route',
    bullets: [
      'The bottom tab that said Stats now says History. Same place, same tab, new name, because what lives there is your days.',
      'History now shows every logged day on every route you have a record for, in one list, and each day shows its own route number. Work route 25 on Monday and route 30 on Tuesday and both days sit in the same list, labeled.',
      'The pay cards are still on History: This workweek so far, Hours by week, and Paycheck. They still count the days logged on the route you have selected, and each card now names that route so the scope is plain. The pay math did not change.',
      'The route numbers moved. What moves your street time, Average Times, Prediction Accuracy, how often a route goes over 8, and the rest now live on the Stats button on each route card on the Routes tab, one panel per route.',
      'One card is gone for good: the second card that was also titled Average Times, with different math behind it. Its street times by day type now sit with the route\'s own street numbers on that route\'s panel.',
    ],
  },
  {
    id: '2026.12.100',
    date: 'December 30, 2026',
    title: 'Every route now has its own stats',
    bullets: [
      'Each route on the Routes tab now has a Stats button beside Edit and Delete. It opens that route\'s own numbers without switching the route your day is running on.',
      'The screen shows your days on that route: stops, average DPS, average flats, average street time, average office time, average PM office, and average route time, over your last 90 logged days on it.',
      'Every average says how many days it stands on. A time average with fewer than 10 days behind it reads still learning instead of dressing up a guess as a settled number.',
      'PM office shows the typical day first, the median, with the plain average beside it, the same way the Average Times card has always shown it.',
    ],
  },
  {
    id: '2026.12.99',
    date: 'December 30, 2026',
    title: 'The last stop now asks what happens next',
    bullets: [
      'Finishing your last stop now brings up a screen on the spot with three choices: Sent back out, Start 744, and End Tour.',
      'Your street time keeps counting until you pick one, so the minutes after your route land where they belong instead of drifting into the wrong bucket.',
      'Sent back out opens the same Work Off Route choices as always, for help on another route or collections. When that work ends, the screen is waiting for you again.',
      'End Tour on that screen asks Are you sure first. Nothing saves until you tap Yes.',
    ],
  },
  {
    id: '2026.12.98',
    date: 'December 30, 2026',
    title: 'A PM office timer left on can no longer run all night',
    bullets: [
      'Left your PM office timer running? Cancel Route now stops it too, and if one is ever left on overnight, the app asks you about it in the morning instead of letting it run.',
      'When a PM office timer is open, the Cancel Route question names both timers, the 721 and the 744. The old timer is deleted, not just stopped, so none of its hours can land in your week totals.',
      'The morning card says Your PM office timer is still running, with when you started it and how long it has been going. Throw it away clears it out and today starts clean. Keep it running makes it today\'s timer, and the app will not ask about that timer again.',
      'Nothing is ever stopped by the clock. If you are really working late, even past midnight, your timer keeps running until you answer.',
    ],
  },
  {
    id: '2026.12.97',
    date: 'December 30, 2026',
    title: 'What moves your street time, in plainer words',
    bullets: [
      'The Stats card that shows what moves your street time now says what its numbers stand on. Everything on the card compares with your average day, and the averages at the bottom of the card are headed Your average day so the comparison has a home.',
      'Extra mail is written out in words. DPS reads 500 extra pieces, about so many minutes longer on the street, and parcels and SPRs say counted together, because their extra pieces are the two added up.',
      'A boxholder day now reads as what it is, a flat add-on for that day, instead of wearing the same shape as the extra-mail lines.',
      'The numbers themselves did not change. Same history, same fit, same minutes. Only the words moved.',
    ],
  },
  {
    id: '2026.12.96',
    date: 'December 30, 2026',
    title: 'Penalty time now says Penalty',
    bullets: [
      'The fourth figure on the Stats workweek card said Past 10/day. It now says Penalty, the post office\'s own word for that time.',
      'The number did not change at all. It is still your minutes past 10 paid hours in a day, added up over the days you logged that week.',
      'The Hours by week list now uses the same word for the same figure.',
    ],
  },
  {
    id: '2026.12.95',
    date: 'December 29, 2026',
    title: 'Your overtime now matches the clock too',
    bullets: [
      'The clock fix from the Daily Timeline now runs through your pay figures too. A finished day is paid from the clock, begin time to clock-out with lunch out, instead of adding up timer rows, and overtime and penalty time come off that same figure.',
      'The example that proved it: December 29 showed 2 minutes of overtime in the app against 24 on the post office time card. On this build it reads 24, and December 28 reads the same 2 hours of overtime and 25 minutes past ten that the time card shows.',
      'A day with no begin time or clock-out on record keeps the added-up figures, and days already saved keep the overtime stored with them. Only new saves store the clock figure.',
      'Leave days, hand-added days, and recovered days keep counting the way they always have.',
    ],
  },
  {
    id: '2026.12.94',
    date: 'December 29, 2026',
    title: 'Your day total now matches the clock',
    bullets: [
      'The total on your Daily Timeline now comes from the clock: your begin time to your clock-out, with lunch out. Before, it added up timer rows, so time before your street timer started never got counted and the total read short.',
      'Breaks and pickups inside your street time are inside that span, counted once, the way you worked them.',
      'A day that never recorded a clock-out keeps the old added-up total, so nothing goes blank.',
      'Only the timeline total changes. Your pay figures and the grading of your morning number figure themselves the same as before.',
    ],
  },
  {
    id: '2026.12.93',
    date: 'December 29, 2026',
    title: 'Load Truck count now fills the Scanner Total',
    bullets: [
      'Correction from your phone check: the package count you type into the Load Truck timer is your total package number, parcels and SPRs together, so it now fills in the Scanner Total under Morning Inputs instead of Parcels.',
      'The split follows exactly as if you typed the total yourself: with no parcels entered yet, the total splits at the estimate; with parcels you entered by hand, your parcels stay put and SPRs take the rest of the new total.',
      'A second load replaces the total with the new one, never adds, same as before.',
      'The other way around too: type a scanner total in Morning Inputs first, and the Load Truck count box already shows it when you open the card. If you already ran a load today, the box shows that load count instead.',
    ],
  },
  {
    id: '2026.12.92',
    date: 'December 29, 2026',
    title: 'The Timers tab is now just Breaks',
    bullets: [
      'The Timers tab is called Breaks now, and it holds what you actually use there: your Today\u2019s Breaks list with its Void buttons, the timer-finished alert, and your USPS break marks.',
      'The Vehicle, Phone, Customer, and Other timers stay, on the same card as before. They live nowhere else, so they kept their home.',
      'The duplicate timers are gone from the tab. Load Truck is on the Office page now, and pickups, lunch, and the break countdown are on the Street page, where the work happens.',
      'The forgotten-timer reminder at the top of the app no longer sends you to a Timers tab. Its End + Correct button still fixes the minutes right there.',
    ],
  },
  {
    id: '2026.12.91',
    date: 'December 29, 2026',
    title: 'Start Route lands you on the Street page',
    bullets: [
      'Tap Start Route, tap OK on the snapshot, and you are on the Street page, where your stops are. Your street clock is running in the slim line at the top.',
      'It works the same from the load fork: finish loading, choose Out to the street, and OK puts you on the Street page.',
      'Start 744 and End Tour still land on their timers on the Office page, the way they did. Only the street start moved.',
    ],
  },
  {
    id: '2026.12.90',
    date: 'December 29, 2026',
    title: 'Your load count fills in Parcels for you',
    bullets: [
      'Type your package count once. When you start Load Truck, the count you enter now also becomes your Parcels number under Morning Inputs, so the same count never gets typed in two places.',
      'It works from either Load Truck card, the one on the Office page or the one on the Timers tab. Load a second time and enter the new total, and Parcels updates to that new total.',
      'Your scanner total is not touched, and SPRs still come off it the usual way. Adjust Parcels by hand afterward and your number stands, until the next time you start a load.',
    ],
  },
  {
    id: '2026.12.89',
    date: 'December 29, 2026',
    title: 'One set of buttons while the 744 runs',
    bullets: [
      'While your 744 PM office timer is going, the Route In Progress card below it now shows just Cancel Route. Its Work Off Route and End Tour buttons step aside, because the 744 card right above already has both.',
      'Stop the 744 and the full card comes back: Work Off Route, Cancel Route, and End Tour, just like before.',
      'Nothing else about the 744 changed. Its timer, notes, Pause, and Work Off Route all work exactly as they did.',
    ],
  },
  {
    id: '2026.12.88',
    date: 'December 29, 2026',
    bullets: [
      'Done loading? Now the app asks. When you finish loading, you get two choices: back to casing, or out to the street. Out to the street starts your route, snapshot and all, and lands you on the Street page with your street clock running.',
      'Your street clock shows on the Street page now too. A slim line at the top shows your running 721 time while you are out, and says PAUSED when helping work has it paused. The full timer card stays on the Office page.',
      'Load Truck starts on the Office page. The same load timer from the Timers tab is on the Office page now, package count and all, so the morning flow stays in one place. The Timers tab card still works too.',
      'One wording fix: the loading screen used to say your 721 start would be backdated. It never was. Your load time folds into your 721 total, and the street clock starts when you head out.',
    ],
  },
  {
    id: '2026.12.87',
    date: 'December 29, 2026',
    bullets: [
      'Fixed a stop that vanished. A stop you added by hand in the evening could get stamped with tomorrow\'s date by the server clock, so it fell off today\'s list until morning. A stop you add today is on today\'s list now, and it stays there.',
      'A brand-new route gets its starter stops. Open a new route\'s stops and the four starters are there: Leave Post Office, 1st Stop, Last Stop, and Return to Post Office. Typing your mail counts in first no longer talks the app out of loading them.',
      'Routes you already run are untouched. Your saved stops load the same as always, and no starter stops are invented for a route that already has finished days.',
    ],
  },
  {
    id: '2026.12.86',
    date: 'December 29, 2026',
    bullets: [
      'Sent back out after you already started 744? The PM office card has Work Off Route now too. It pauses your 744, times the helping work, and your 744 picks back up when you come in. The helping minutes count the same as always.',
      'Start Route, Start 744, and End Tour now take you right to the timer on the Office page, with a ring around it, so you land looking at the clock you just started.',
      'Nothing else moved. Mid-route Work Off Route still pauses your street timer the way it always has.',
    ],
  },
  {
    id: '2026.12.85',
    date: 'December 29, 2026',
    bullets: [
      'The "Close yesterday" card now catches one more kind of forgotten day: you came back, ran your PM office time, and never tapped End Tour. Starting 744 stops your street timer, and that used to hide the day from the card, so it never got offered back to you.',
      'The card shows the last sign of that day, like your PM office work ending, and one tap closes the day at that time. It counts in your pay and stays out of your averages, same as closing any forgotten day.',
      'Days you already close are untouched. This only adds the morning question for a kind of day that used to slip by with no way to bring it back.',
    ],
  },
  {
    id: '2026.12.84',
    date: 'December 29, 2026',
    bullets: [
      'The last-stop card is now a choice, not just a note. When you tap your last stop done, the screen that meets you at the office offers the only two things left to do: Start 744, or End Tour.',
      '744 is optional, same as always. If you had no PM office time, tap End Tour and you go straight to the "Day looks right" review. No PM office pop-up in between.',
      'If you back out of the review without saving, the choice is waiting when you come back to the Office tab. Once the day is saved, it never shows again.',
    ],
  },
  {
    id: '2026.12.83',
    date: 'December 29, 2026',
    bullets: [
      'New: when you tap your last stop done, a card now says it plain: that\'s the last stop, but you\'re not done yet. It shows once a day, right at that moment, and never again that day.',
      'The card\'s "Take me there when I\'m back" button takes you to the End Tour button. "Got it" just closes the card.',
      'End Tour is the tap that saves today into your history and your pay, and it\'s what gets your morning number graded. Nothing about how your day runs, times, or saves has changed.',
    ],
  },
  {
    id: '2026.12.82',
    date: 'December 29, 2026',
    bullets: [
      'Started a timer by mistake? Void it from the Timers screen and it comes out of the day completely. A running pickup or lunch has a "Started by mistake? Void it" button, and every timer in Today\'s Breaks has a Void button.',
      'Voiding takes the timer out everywhere it landed: the record, the pause it added to your expected times, and the minutes it was holding out of a stretch\'s timing all come out, like it never started.',
      'It works the same day, up to End of Tour. The Undo buttons for lunch and the two breaks now remove the record too, not just the check mark.',
      'Load Truck is not part of this: a wrong load count still fixes itself when you enter the new total on the next load.',
    ],
  },
  {
    id: '2026.12.81',
    date: 'December 29, 2026',
    bullets: [
      'Your End of Tour time now moves the way you would expect. Hit a stop at the time the app showed you and the finish stays put. Hit it 5 minutes late and the finish moves about 5 minutes later. Hit it early and it moves earlier.',
      'Before, the finish was figured against an older plan for the stop, so it could move even when you hit the shown time right on, or barely move when you were late. Now the time on the stop card and the finish use the same yardstick.',
      'Breaks, lunch, bathroom and fuel stops still pause and adjust your expected times exactly as before, and how your stops are timed and learned has not changed.',
    ],
  },
  {
    id: '2026.12.80',
    date: 'December 29, 2026',
    bullets: [
      'The End of Tour card on the Street screen now remembers how you left it. Fold it once with the arrow at the top right, and it starts folded from then on, every day, so it stops covering your stop list.',
      'Never folded it? It still starts open, so you can see the break and lunch status and the rest of what is inside. Open it back up any time and it remembers that too.',
      'Folded is not gone: the finish time still shows on the one folded line, earliest to latest, the same as before.',
      'The choice lives on your phone only, like Glove Mode. It is not part of your account and does not follow you to a different phone.',
    ],
  },
  {
    id: '2026.12.79',
    date: 'December 29, 2026',
    bullets: [
      'The "About (live) expected times" sign on the Street screen now goes away on its own. Once you complete your first real stop, the schedule is adjusting, which is all the sign says, so it disappears instead of taking up space until you tap Hide.',
      'It still shows at the start of a fresh day, before your first stop, and the Hide link still works if you want it gone sooner.',
      'Nothing else on the Street screen changes: your stops, your expected times, and the End of Tour card all work the way they did.',
    ],
  },
  {
    id: '2026.12.78',
    date: 'December 28, 2026',
    bullets: [
      'Fixed: the Prediction Accuracy card in Stats now grades the number you were actually given in the morning. It used to grade a prediction saved at the end of the day, after the app had watched the whole day happen, so the card flattered itself.',
      'The card now reads your morning number, the one frozen when you left the office, and only days that have a frozen morning number are graded. Earlier days have none saved, so they are left out instead of graded against the wrong figure.',
      'The count at the top of the card is the real count of graded days. It starts small and grows as more frozen mornings pile up.',
      'The actual side did not change: recorded work off route (helping another route, collections) still comes out, because the morning number never included it.',
    ],
  },
  {
    id: '2026.12.77',
    date: 'December 28, 2026',
    bullets: [
      'Adjusted: in December, the day after Christmas now earns your own fitted price sooner. It needs 2 of those days in your December pool instead of 3, so once you have logged two Decembers, the day after Christmas prices off your own route history.',
      'Why: Christmas is December\'s only federal holiday, so your December pool gains just one of those days a year. At 3, your own number would not have priced until your fourth December in the app. One logged day still uses the pooled all-routes figure.',
      'Nothing else moves: Monday and Saturday still need 3 days in the pool in every month, and the day after a holiday still needs 3 outside December.',
    ],
  },
  {
    id: '2026.12.76',
    date: 'December 28, 2026',
    bullets: [
      'Fixed: a day type (Monday, Saturday, or the day after a holiday) can no longer set its own price off one or two days in your history. It now needs at least 3 days of that type in the pool before your own number is used; until then your estimate uses the pooled all-routes figure for that day type.',
      'Why: on December 28 the December pool held exactly one Monday, the heaviest day of the season, and that one day added 84 minutes to every Monday estimate. The prediction came in 66 minutes late. With this fix that same day would have been priced about 15 minutes late, inside the usual cushion.',
      'Nothing else about your numbers changes: your route average, mail volumes, boxholder, and day flags all price the way they did, and a day type with 3 or more days in the pool uses your fitted number exactly as before.',
    ],
  },
  {
    id: '2026.12.75',
    date: 'December 28, 2026',
    bullets: [
      'Fixed: a package pickup in your day\'s notes and in History now names the stretch it fell on: "Package pickup between 2809 Blackhawk and 1254 Heritage Ct," with the time it started and the time it ended.',
      'Before this fix, a pickup was named for your next stop. But a customer can ask for a pickup anywhere along the way, so that address could be wrong, and a wrong address in the record is worse than none. The record now claims only the stretch, which is always where the pickup happened.',
      'A pickup you start before finishing any stop on the stretch is listed as "Package pickup before" that next stop instead.',
    ],
  },
  {
    id: '2026.12.74',
    date: 'December 28, 2026',
    bullets: [
      'New: when you end your tour, your day\'s notes now carry a breaks and timers summary on their own, under anything you typed. Each break, lunch, fuel stop, package pickup, load, and stretch of work off your route is listed with the time it started and the time it ended.',
      'A usual break or lunch you took at its usual stop without running a timer is listed too, marked usual, at the standard minutes: 10 for a break, 30 for lunch.',
      'Fixed: break, lunch, comfort stop, and package pickup records were not reaching your day\'s timeline at all. They save now, so your History timeline shows them the way it already showed your street and office time.',
      'If a supervisor asks what you were doing at a place for that long, the answer is in that day\'s notes and timeline: the pickup, the place, and the minutes.',
    ],
  },
  {
    id: '2026.12.73',
    date: 'December 28, 2026',
    bullets: [
      'Fixed: the 30-Second Review at End Tour now counts your usual breaks and lunch, the way the End of Tour card already did. A usual break or lunch shows as taken once you have passed the stop it sits after, even when you never ran a timer for it.',
      'Before this fix, the review only believed a timer or a manual check-off, so a usual lunch taken at its usual stop still read Not taken at the end of the day.',
      'A break or lunch you did record still shows the minutes you recorded. One that counts from its usual mark shows the standard minutes: 10 for a break, 30 for lunch.',
      'The review is still just a check before you end the tour. Nothing about the day that gets saved changes.',
    ],
  },
  {
    id: '2026.12.72',
    date: 'December 28, 2026',
    bullets: [
      'Fixed: your usual breaks and lunch now count in the End of Tour late time once you have passed the stop they sit after, even when you never ran a timer for them.',
      'Before this fix, a usual break you had already taken stayed in the late number all day, so the late end ran long by that break: a first break taken before the first stop now drops the late end by its 10 minutes as soon as you leave the post office, and lunch drops it by 30 once you pass the lunch stop.',
      'The break and lunch status on the End of Tour card now shows a usual break or lunch as done once you have passed its stop.',
      'The early end of the range does not change: your usual pauses were already inside it.',
    ],
  },
  {
    id: '2026.12.71',
    date: 'December 28, 2026',
    bullets: [
      'New: a Package Pickup timer for big pickups. Tap Pickup on the Street bar or the Breaks tab when a pickup will take a while, and tap End Pickup when it is loaded.',
      'While it runs, the waypoint timer pauses for that stretch and your street time keeps counting, so a 12 minute pickup no longer makes the drive to that stop look 12 minutes longer.',
      'The pickup lands in your day\'s breaks and your day\'s record with its minutes and the stop\'s name, so if a supervisor asks what you were doing at that place for that long, the answer is right there.',
      'Two pickups in a day are two entries, each with its own time. Forget to end one and End Tour closes it for you.',
    ],
  },
  {
    id: '2026.12.70',
    date: 'December 28, 2026',
    bullets: [
      'Fixed: a stop could lose its expected time, and take your return-to-office estimate with it, over a stray space in its saved name. Stop names are matched the same with or without stray spaces now, and new stops are saved clean.',
      'If a stretch between stops has no time on your recent days but your route ran it before, that stretch is now figured from its own average across your route\'s whole history, so your times run all the way to Return to Post Office again. The Street screen says when a stop was priced that way.',
      'A stop your route has never timed gets your route\'s typical stretch time on a route with real history behind it, marked as the stand-in it is. On a brand-new route the app still says it does not know yet, the way it always has.',
    ],
  },
  {
    id: '2026.12.69',
    date: 'December 28, 2026',
    bullets: [
      'A second hamper of parcels after you already loaded? Start the Load Truck timer again and enter the new TOTAL package count for the day.',
      'Load time from both loads counts toward your street time now, all of it, not just the last load.',
      'Your load history learns the day once, at the full count and the combined time, so your expected load times stay honest.',
    ],
  },
  {
    id: '2026.12.68',
    date: 'December 27, 2026',
    bullets: [
      'Missed a day in the app? The Paycheck section in Stats now has Add a missed day: pick the date, pick what kind of day it was, and enter its hours.',
      'The day counts in your pay totals at the hours you enter, priced the way payroll prices it: a day off worked pays overtime rates, and a called-in day off pays at least 8 hours.',
      'A day added by hand is marked Added by hand in your History, and you can edit it or delete it there. It counts toward pay only; it never touches your averages, records, or predictions.',
    ],
  },
  {
    id: '2026.12.67',
    date: 'December 27, 2026',
    bullets: [
      'Stats has a Paycheck section now: your estimated gross pay for the pay period you are in, the period before it, and your year to date, all on one card.',
      'Pay periods run Saturday through the second Friday, and the card prints the dates it is counting, so you can check them against your pay stub.',
      'Every figure is an estimate from your logged hours, before taxes and deductions, figured the same way as the Estimated Pay card and the pay export. Your real check still comes from the Postal Service.',
    ],
  },
  {
    id: '2026.12.66',
    date: 'December 27, 2026',
    bullets: [
      'Some days bring two boxholders, once in a while three. RouteWise can record that now: check Boxholder in the morning and pick how many, and do the same on Cased boxholder.',
      'Your estimate credits each one. Two street boxholders add two of your route\'s learned boxholder time, and two cased boxholders credit two pieces per stop.',
      'A mixed day works the way you run it: case one and carry one out, and the day records one of each. Fix This Day and your History day cards show the counts too.',
    ],
  },
  {
    id: '2026.12.65',
    date: 'December 27, 2026',
    bullets: [
      'A fix on the Record Day Performance card: the SPRs record was missing, and the new Packages record was not counting your SPRs, so it just matched your Parcels record.',
      'Both read right now. Your SPRs record is back on the card, and Packages counts your parcels and SPRs together, the way it should.',
      'Nothing else on the card changed. Your other records are just as they were.',
    ],
  },
  {
    id: '2026.12.64',
    date: 'December 27, 2026',
    bullets: [
      'Record Day Performance now leaves out the days you excluded from your averages. A day you marked off no longer holds one of your records.',
      'There is a new Packages record on the same card: your biggest day for parcels and SPRs combined, with the date it happened.',
      'Your separate Parcels and SPRs records are still there, right under it.',
    ],
  },
  {
    id: '2026.12.63',
    date: 'December 27, 2026',
    bullets: [
      'Stats is shorter now. The Day History and Daily Volume Log cards are gone from it, because History already shows every day you have run, organized by month and year.',
      'The Daily Timeline in History is the one place for your day-by-day history now: your mail volumes, your 722, 721, and 744 times, and your day marks, all on the same day card.',
      'Edit this day moved with it. Open any day in the Timeline and tap Edit this day to fix that day\'s volumes or times. It is the same editor as before, just in its new home.',
    ],
  },
  {
    id: '2026.12.62',
    date: 'December 27, 2026',
    bullets: [
      'The morning number your day is measured against now freezes when you tap Leave Post Office, with your mail counts as they stand at that moment. It used to freeze at the first estimate of the morning, before late parcels had finished arriving.',
      'So if your package count keeps climbing while you case, keep updating it as often as you need. Your live estimate keeps moving all day, same as always. The frozen number simply waits until you actually leave.',
      'On a day you never tap Leave Post Office, the number freezes at End Tour instead, so every finished day still has exactly one. Nothing on your screens changes.',
    ],
  },
  {
    id: '2026.12.61',
    date: 'December 27, 2026',
    bullets: [
      'Tapping Start Route now shows you the morning in one glance: your projected leave time and your actual leave time, side by side. Tap OK and you land on the Street screen with your stops.',
      'The projected leave in that pop-up is the same number your Leave Office card shows, frozen at the moment you tapped Start Route, so the two always agree.',
      'On a morning with no estimate, the pop-up shows your actual leave time on its own. Same one tap, same move to your stops. Split days and trips back to the office never bring it up a second time.',
    ],
  },
  {
    id: '2026.12.60',
    date: 'December 27, 2026',
    bullets: [
      'Your morning parcel split is learned from your own route now. RouteWise used to split your scanner total at 56 percent SPRs for every route. Now it figures the split from your route\u2019s own saved days, and until you type the real parcel count in, the two lines say Estimated parcels and Estimated SPRs, because that is what they are.',
      'Route setup asks one new question: do you case your SPRs, or load them straight to the truck? If you load them straight, RouteWise stops giving office casing time for SPRs, in the morning estimate and in Percent to Standard alike. Routes that never answered count as casing them, same as before. You can change the answer any time in Edit Route.',
      'Your scanner total is saved with the day now. History and Stats show what the scanner actually said, next to the parcels and SPRs you ran, instead of a blank where that number should be.',
    ],
  },
  {
    id: '2026.12.59',
    date: 'December 27, 2026',
    bullets: [
      'The Leave Office card on the Office screen now agrees with itself. Its variance line is figured against the projected leave time printed right on the card, so if you do the subtraction from the two times in front of you, you get the same number it shows.',
      'Before, that line was quietly figured against a different estimate the card never showed, so it could read minutes off from what the printed times said.',
      'The labels on that card say Projected leave and Actual leave now. Nothing about your times or your predictions changed, just the counting on that one line.',
    ],
  },
  {
    id: '2026.12.58',
    date: 'December 27, 2026',
    bullets: [
      'Your pay numbers now agree with each other. The Estimated Pay card on your End of Day Report, and the pay file in Export Data, figure your paid time the same way Hours by Week does.',
      'That means lunch comes out the same way everywhere, and a day you marked annual leave or sick leave counts a full paid eight hours in the dollar figures too, not just in the hours totals.',
      'Days marked LWOP or left early still count only the hours you worked, everywhere. Nothing about your recorded times changed, just the counting, so it is the same on every screen.',
    ],
  },
  {
    id: '2026.12.57',
    date: 'December 27, 2026',
    bullets: [
      'The Report a problem link in the header is gone. It was an old leftover from before Texts existed, and anything sent through it landed in a place nobody works out of.',
      'If something is wrong, write to App Help in Texts instead. That is the channel that gets answered, by a person, as RouteWise Support.',
      'Nothing else in the header changed. Your signed in email still sits in the same spot.',
    ],
  },
  {
    id: '2026.12.56',
    date: 'December 27, 2026',
    bullets: [
      'History day details got quieter. The Annual leave, Sick leave, LWOP, and Left early marks now show only on a day that came in under eight hours. On a full day they just sat there, and it read like RouteWise was asking you to pick leave you did not take.',
      'A day you already marked keeps its buttons, so you can always tap the mark again to clear it.',
      'The No lunch taken button is right where it was, on every day. Nothing about your totals or your pay figures changed.',
    ],
  },
  {
    id: '2026.12.55',
    date: 'December 27, 2026',
    bullets: [
      'A day flag can now be a boxholder flag. When you add a flag, RouteWise asks if it is a boxholder. Say yes, and checking that flag on Today checks the day\'s boxholder for you, so the second check cannot be missed. It is a default, not a lock: you can still uncheck the boxholder by hand on a day it does not belong.',
      'Flags can now be deleted for good, next to Archive in Settings, under your route\'s day flags. Deleting tells you how many days carry the flag before anything happens. Days on a boxholder flag become normal boxholder days; days on any other flag become plain days. A flag you made before this update asks the boxholder question when you delete it.',
      'Settings Data Summary now says Days Tracked, and the number is your true total for the route, the same count your History summary shows. Before, it only counted the recent days the app had loaded, so it read low.',
      'The boxholder answer on a flag is kept on this phone right away. Saving it to your account takes a one-time update on our side that goes with this release.',
    ],
  },
  {
    id: '2026.12.54',
    date: 'December 27, 2026',
    bullets: [
      'A usual pause can now sit before your first stop. If your first break is right after loading, before you head out, there was no way to mark it: the marks only went after a stop. The waypoint list for your route now starts with a "Before your first stop" row. Set it to first break, lunch, or second break, the same as any stop.',
      'Nothing about your times changes. That stretch is before your first stop, so it never counted in your pace between stops. RouteWise just knows that slot is your usual one, so the day reads right.',
      'A day you record that pause somewhere else, the recorded one counts for that slot that day and the before-your-first-stop mark sits out, the same replacement rule as your other marks. Nothing doubles up.',
    ],
  },
  {
    id: '2026.12.53',
    date: 'December 27, 2026',
    bullets: [
      'Take your breaks and lunch at the same stops most days? Mark them once and skip the timer. In Settings, open your route\'s waypoints, edit a stop, and set its usual pause: first break, lunch, or second break. Leave Post Office and Last Stop are stops on that list too, so a break right after loading, or after your last delivery, marks the same way.',
      'RouteWise then knows that stretch holds your pause, so it does not read that stretch as slow going when it figures your pace for the rest of the route. Nothing is added to your times: your pause is already inside your times between stops, so the app adds nothing on top of it.',
      'A day you take a break or lunch somewhere else, just record it the way you always could. The recorded one counts for that slot that day, and your usual mark sits that day out. Nothing doubles up.',
      'The Day details card on your End of Day report now states your lunch as a fact, "Lunch: taken", instead of leading with the no-lunch question. The mark for a day you really did not take one is still there, one tap, same as before.',
      'Saving a usual pause mark needs a one-time update on our side that goes with this release. If a mark will not save yet, that is why, and your stops themselves always save fine.',
    ],
  },
  {
    id: '2026.12.52',
    date: 'December 27, 2026',
    bullets: [
      'Your Stats averages now figure lunch the same way your History totals do on days you helped on another route. Before, a day that passed six hours only because helping time counted could keep its lunch in the Stats averages while History took it out. Now both use your whole worked day.',
      'The 744 PM Office figure in Average Times is now your typical day, the middle value of your last 30 days, the same number your prediction uses. The P85 figure still shows, labeled as the cushion the safe headline adds, instead of quietly capping the average.',
      'The 3996 card now counts a day you marked annual or sick leave as a full paid day, the same as your workweek totals, instead of leaving that day out. Days marked LWOP or left early count the hours you worked.',
    ],
  },
  {
    id: '2026.12.51',
    date: 'December 27, 2026',
    bullets: [
      'Your End of Day report now shows a Fixed tasks row in the Office Performance table. Letters, flats, and pull-down are the casing standards. Fixed tasks is the rest of the standard used: the fixed office work inside your predicted office time, like the vehicle check, the hot case, and accountables, that does not grow with the mail.',
      'The rows add up now. Letters, flats, pull-down, and Fixed tasks together equal the standard total your percent to standard is figured against.',
      'Nothing about the math changed. Your predicted office time, your percent to standard, and your totals are figured exactly as before. This only names a piece that was already inside the number.',
    ],
  },
  {
    id: '2026.12.50',
    date: 'December 27, 2026',
    bullets: [
      'Your End of Day report shows your helping time in one place now. The old Work Off Route row in the time table is gone. The same minutes still show once, as "Helping other routes", in the Special Conditions card.',
      'Nothing about the math changed. Helping minutes still count in your hours and overtime exactly as before, and they still stay out of your own route\'s street time, averages, and morning number.',
      'Recording help works the same way it always did: the Work Off Route button on the street screen is still where you enter it.',
    ],
  },
  {
    id: '2026.12.49',
    date: 'December 27, 2026',
    bullets: [
      'Three Settings rows that used to say Coming Soon are real pages now. Notifications, Export Data, and Privacy & Security, all under Preferences in Settings, all working.',
      'Notifications has the one alert the app really has: the new text message banner and the count on the Texts tab. It is on unless you turn it off. The page also says plainly that alerts that buzz your lock screen come with the store version.',
      'Export Data builds spreadsheet files of your own days on your phone: your history, your day notes, and your pay estimates with ESTIMATED written into the file itself. Pick the dates and the route. Your text messages are never in an export, and your stop-by-stop times stay out unless you check that box yourself.',
      'Privacy & Security shows the email you are signed in with, lets you change your password, and prints the rule in plain words: your numbers are yours, and RouteWise never sends anything to management. Passwords now follow one rule everywhere, at least 8 characters, at sign-up, at reset, and here.',
    ],
  },
  {
    id: '2026.12.48',
    date: 'December 27, 2026',
    bullets: [
      'Adding a route is now the same guided setup new carriers get. Tap Add route on the Routes screen or in Settings and it walks you through three short steps, instead of the old short form.',
      'Step one is the route itself: the number, the type with CBU included, and your deliveries, because deliveries are how RouteWise knows what a cased boxholder is worth. Step two is the numbers that pay off: base parcels with a "Don\'t know" answer, evaluated office and street times if you know them, and the route ZIP, already filled in from your office ZIP. Everything but the route number can be skipped.',
      'When the route is created, you choose what happens next: switch to it, or stay on the route you are on. Adding a route no longer pulls you off the one you are working, and if today is already started on another route, staying is the suggested choice. The last step also tells you what the new route still needs and where to add it later.',
    ],
  },
  {
    id: '2026.12.47',
    date: 'December 27, 2026',
    bullets: [
      'Your Texts directory is now your whole office. If your office has more than one ZIP, like a north side and a south side or a satellite station, you will see the listed carriers from every ZIP in your office, and group texts can include them too. Each name shows the ZIP of the side that carrier works out of.',
      'You are listed in your office directory by default now, so carriers in your office can find you and text you. Do not want to be? Turn the listing off in Settings, under Station Messages. An office ZIP you enter is still just the side you work out of.',
      'New: Hide me from all carriers, at the top of Station Messages in Settings. Turn it on and nobody can find you or text you, not your office, not anybody, and your group texts end. Threads you already have pause for both sides. App Help still works while you are hidden, and you can turn Hide off any time.',
    ],
  },
  {
    id: '2026.12.46',
    date: 'December 27, 2026',
    bullets: [
      'Did your route change? If territory was added or taken away, tap "My route changed" on your route in Settings. Your office history, your pace, and your pay setup stay exactly as they are. Only your street learning starts over, from the day the change took effect.',
      'The flow asks for your new total stops, because boxholder credit is figured from that count. Have not counted them yet? Say so in the flow, and your boxholders are figured from the feet you measure instead, the way routes with no stop count on file already work.',
      'Your old days stay in your History, marked "before the change", and they stop feeding your street number. In December, your December pool earns its days again from the changed route: four December days after the change and your December numbers are yours again.',
    ],
  },
  {
    id: '2026.12.45',
    date: 'December 27, 2026',
    bullets: [
      'Deleting a route works now. The trash button on the Routes screen, and Delete in Settings, open one clear confirmation that says exactly what will be removed: the route, all of its history, its waypoints, its templates, and its day flags. Your day notes stay saved.',
      'The confirmation asks you to type the route number, right in the app, and it waits for you. No more tap that quietly expires, and no more prompt that can vanish without a word.',
      'Two protections come with it. You cannot delete the route you are on; switch to another route first. And a route with a day still open cannot be deleted until that day is finished or closed. If you delete your only route, the confirmation says up front that your account will have no routes until you create a new one.',
    ],
  },
  {
    id: '2026.12.44',
    date: 'December 27, 2026',
    bullets: [
      'Forgot to hit End Tour and cannot remember when you finished? The Close yesterday card can now save what is finished instead: tap "I don\'t know when I finished" and your office time, mail counts, and finished stops stay. Only the street time comes out, because nobody knows when it ended.',
      'A day saved that way still pays you for the office work you really did, and its office and stop times still teach your route\'s numbers. It stays out of your street averages, because its street time is not recorded.',
      'Deleting the whole day is still there, one step deeper, for a day that should not exist at all, and closing with a finish time works exactly as before.',
    ],
  },
  {
    id: '2026.12.43',
    date: 'December 27, 2026',
    bullets: [
      'Forgot to hit End Tour and cannot remember when you finished? The Close yesterday card now offers a way out: tap "I don\'t know when I finished" and you can delete that day instead of guessing a finish time.',
      'Deleting is a two-step: the card first tells you plainly that the day will not appear in your History, will not count in your pay, and cannot be brought back, and nothing is removed until you confirm.',
      'Closing the day with a finish time works exactly as before. Delete is only for a day you cannot account for, and it only exists on that card, never on a finished day.',
    ],
  },
  {
    id: '2026.12.42',
    date: 'December 27, 2026',
    bullets: [
      'Your morning number is now kept exactly as it was given. The first prediction of the day, the point estimate and the supervisor headline together, is saved with the mail volumes it was figured from, and nothing later in the day can rewrite it, so your day is judged against the real morning number.',
      'End Tour now always records your clock-out time. If the clock-out field in the End Tour form comes back blank, the time you tap End Tour is what gets saved, so a finished day no longer lands in your history without a finish time.',
      'The predictions themselves have not changed. This only makes the record of them honest, so accuracy checks from here on measure the number you actually got in the morning.',
    ],
  },
  {
    id: '2026.12.41',
    date: 'December 27, 2026',
    bullets: [
      'New to RouteWise? Your first load estimates just got more honest. Until you have recorded loads of your own, the app prices your morning load at about 0.2 minutes a package, the rate carriers with history actually run, instead of the old stand-in of 0.4 that ran about twice the real thing.',
      'On a typical package count that takes about 15 minutes of padding out of a new carrier\'s morning, so the leave and finish times start closer to real life from the first week.',
      'Once you have load history of your own, nothing changes. Your estimate already comes from your own recorded loads, and it still does.',
    ],
  },
  {
    id: '2026.12.40',
    date: 'December 27, 2026',
    bullets: [
      'Mondays and the day after a holiday run long in the office, and your morning office estimate now allows for it: about 8 extra minutes on a Monday and about 15 on the day after a holiday, figured into the office time before your leave and clock-out times are set.',
      'The team found this in a year of route history: those mornings genuinely take longer at the same mail volume, and allowing for the day brought the office estimate closer on the days tested.',
      'It applies whichever office basis you run, the standard or your own average, and nothing else about your predictions changed.',
    ],
  },
  {
    id: '2026.12.39',
    date: 'December 27, 2026',
    bullets: [
      'New routes get a more honest first number. In your first days on a route, your street estimate is now your own running average, the average of the days you have actually run, instead of a number matched to other days that merely look like yours.',
      'The team backtested the first weeks of routes over the year\'s history before making the change: at five days, a route\'s own average missed by about 24 minutes, the look-alike matching by about 26. The matching never won at any point, so it is gone.',
      'The full per-route model now takes over at 10 days of history instead of 15, because the backtest showed it is already the better number by then. Routes past their first days see no change.',
    ],
  },
  {
    id: '2026.12.38',
    date: 'December 27, 2026',
    bullets: [
      'The PM office time (744) in your estimate now uses your route\'s typical day, the middle value of your recent days, instead of a high-end figure. The team backtested it over the year\'s route history first: the middle value missed by about 2 minutes where the high-end figure missed by about 5 and a half, because the high end was padding every day for the worst ones.',
      'The number that changed is your point estimate, the expected finish. It should sit closer to how your days usually end.',
      'The later play-it-safe clock-out keeps its cushion on purpose, so the number you quote your supervisor does not move earlier. Nothing else about your predictions changed.',
    ],
  },
  {
    id: '2026.12.37',
    date: 'December 27, 2026',
    bullets: [
      'Your morning street number now leans on your recent days more than your old ones. In the fit behind the number, a day from 75 days ago counts half as much as yesterday, and a day from 150 days ago counts a quarter, because routes change over a season and the old fit kept answering for the route as it was months ago.',
      'The team backtested the change over almost a year of route history before it shipped: the typical street time miss trimmed from about 15 minutes to about 14, and every route tested got a little better, including the steady ones.',
      'Nothing else moved. December still figures from December days only, the office estimate is untouched, and your averages and learning work the same as before.',
    ],
  },
  {
    id: '2026.12.36',
    date: 'December 27, 2026',
    bullets: [
      'Your finish time is now figured from the real Return to Office stop, every time. Two parts of the app used to look for that stop two different ways, and the looser one could grab a mid-route stop with "return" in its name, like a return-to-sender stop, and anchor your clock-out to it.',
      'The Office headline and the Street screen now share one way of finding that stop: the stop numbered 99, or the one named Return to Post Office. They can no longer point at two different ends of your day.',
      'Nothing else about your predictions changed. When no stop matches, the app still shows no return estimate rather than guessing, same as before.',
    ],
  },
  {
    id: '2026.12.35',
    date: 'December 27, 2026',
    bullets: [
      'The typing box in Texts is always on the screen now. It used to sit too low in a thread, and you had to scroll down to find it, worst of all in App Help, where you land when something is already wrong.',
      'The box stays pinned at the bottom of the thread while the messages scroll above it, the way the messaging apps on your own phone work. It stays in reach when the keyboard opens, too.',
      'Nothing about how texting works changed. Same threads, same buttons, same dictation. Just no more hunting for the box.',
    ],
  },
  {
    id: '2026.12.34',
    date: 'December 27, 2026',
    bullets: [
      'Forgot to hit End Tour? The next morning, a Close yesterday card waits at the top of the Office screen, so the day you worked no longer goes missing from your history and your pay totals.',
      'The card fills in the finish time from the last sign of that day, a PM office start, a Return to Office tap, or your last stop, and names which one it used. A last-stop time does not include the drive back, and the card says so.',
      'Nothing closes on its own. You check the time, change it if it is off, and tap once to close the day. Not now puts the card away until tomorrow.',
      'A day closed this way is marked recovered. It counts in your pay in full, and it stays out of your averages, because a rebuilt finish time should not teach the model.',
    ],
  },
  {
    id: '2026.12.33',
    date: 'December 27, 2026',
    bullets: [
      'A short day you marked no longer vanishes from your paid-hours totals. Before, a day with under two hours of street time was thrown out of the workweek count completely, even when you had marked exactly why it was short.',
      'Marked annual or sick leave now counts a full paid 8 in the workweek totals, because the leave fills the rest of the day. Marked LWOP or left early counts the hours you worked, and that is all.',
      'A short day with no mark on it is still left out. That guard is what catches a forgotten timer, and it keeps its job.',
      'The leave fill is a pay figure only. Your averages and the model never see it; they keep learning from the hours you actually worked.',
    ],
  },
  {
    id: '2026.12.32',
    date: 'December 27, 2026',
    bullets: [
      'Texts has a new look, borrowed from the messaging apps on your own phone: soft round bubbles, blue for your messages and white for theirs, and the other carrier\u2019s initials beside what they send.',
      'Message times moved out of the bubbles. They now sit in quiet stamps between groups of messages, under a marker for the day, and your last message shows Read once the other carrier has seen it.',
      'App Help is pinned at the top of your inbox with a dark blue Support tag, so it never blends in with carrier threads.',
      'Nothing about how texting works changed. Same threads, same group texts, same dictation, same buttons, just easier to read.',
    ],
  },
  {
    id: '2026.12.31',
    date: 'December 26, 2026',
    bullets: [
      'The Cased boxholder option now shows up on every route. Before, it only appeared when the route had a total stops count entered. A carrier on a route without one could case a boxholder, get no credit for the work, and never be told why.',
      'No total stops on file? Tapping Cased boxholder now explains the stand-in: do a footage count of the boxholder and enter the feet, and you get a rough casing credit from that footage, figured as an estimate.',
      'Entering your total stops in setup still gives the more accurate count, figured by the piece. On routes with stops on file, cased boxholder credit works exactly as it did before.',
    ],
  },
  {
    id: '2026.12.30',
    date: 'December 26, 2026',
    bullets: [
      'Every screen now measures your day the same way before lunch is figured. History, the paid-hours cards, and the End of Day day details all count the whole worked day, including time you spent helping another route.',
      'Before, the screens used different rulers. A day could pass six hours in History and have lunch taken out, while the paid-hours cards counted only your own route, stayed under six hours, and left lunch in, so the same day read two different ways.',
      'The lunch rule itself did not change: at six hours or less nothing comes out, over six hours your route\u2019s lunch comes out once, and a day marked No lunch taken keeps its full time.',
    ],
  },
  {
    id: '2026.12.29',
    date: 'December 26, 2026',
    bullets: [
      'Your morning number can no longer be replaced by an older one. If you change a volume while the app is still figuring your finish time, the newest answer is the one that stays on the screen, and the one saved as your morning number for the day.',
      'Before, a slower first pass could finish after a faster second one and quietly put its older clock-out back up, even though you had already moved on to the newer answer.',
      'The same guard now covers the schedule times on the Street screen. Your estimates are figured exactly the same way as before; only the mix-up about which answer lands is fixed.',
    ],
  },
  {
    id: '2026.12.28',
    date: 'December 26, 2026',
    bullets: [
      'The End of Day stretch check now judges your times against the right days. In December it compares a stretch to your other December days, and in January it leaves December out, the same pool your estimates already use.',
      'Before, the check mixed the last 30 days together, so a normal December stretch could get flagged against easy November times, and a bad January tap could hide behind heavy December days.',
      'Nothing else about the check changed: it still only flags, you still decide what gets tossed, and a stretch still needs five timed days behind it before anything can be flagged.',
    ],
  },
  {
    id: '2026.12.27',
    date: 'December 26, 2026',
    bullets: [
      'Fixed day labels in your history. A day after a holiday is now recorded as a day after a holiday. Some of those days were quietly saved as normal days, and a wrong label can throw off the averages that learn from that day later on.',
      'Every day is now stamped with the right label the moment it is saved, figured from the date itself, so new history starts out correct.',
      'The app also re-checks your saved labels on its own and repairs any that are wrong, so your history stays honest without you having to do anything.',
    ],
  },
  {
    id: '2026.12.26',
    date: 'December 26, 2026',
    bullets: [
      'The app now spots a time between stops that looks wrong. If one stretch today took way longer, or way less time, than that stretch usually takes, the End of Day Review flags it for you instead of letting it quietly bend your averages.',
      'You decide what happens to it. Each flagged stretch shows today next to its usual time, with a button that reads: That one\u2019s wrong, toss it. Nothing is ever tossed on its own. A hard day that really happened stays in your numbers unless you say otherwise.',
      'Tossing a stretch also leaves out the one right after it, because that one started from the same tap. Everything you toss is listed in History, and you can put any of it back whenever you want.',
    ],
  },
  {
    id: '2026.12.25',
    date: 'December 26, 2026',
    bullets: [
      'Waypoint estimates are honest now. If a stop on your route does not have enough timed days behind it yet, the app says so, in plain words: Not enough information yet, with how many more days it needs. No guessed time stands in for it.',
      'Stops after a stop like that show no expected time either, until you complete a stop and the times pick back up from your real delivery time. One stop with no history no longer drags a made-up number down the rest of your route.',
      'Stops with real history behind them estimate the same as before, from your closest similar days. Only the stops that were quietly getting a flat guess changed.',
    ],
  },
  {
    id: '2026.12.24',
    date: 'December 25, 2026',
    bullets: [
      'Your day now shows help both ways. In the End of Day Review, the help you received and the help you gave sit side by side: a new line reads Helping other routes, with the time, and the route you helped when you entered it at the start of the relay.',
      'Your week does the same. On the Stats page, This workweek so far and Hours by week now split the paid total into two lines, On your route and Helping other routes. Both parts are paid, and together they add up to the same total as before. The total itself did not change.',
      'Your History shows it too. Open a day and each helping or collections stretch lists its times and the route you helped. If no route was entered, the stretch reads another route, and the time still counts.',
      'Time spent on your own route, even run out of order, still counts as your route\u2019s time, the way it always has. Only recorded relay assistance and collections count as helping other routes.',
    ],
  },
  {
    id: '2026.12.23',
    date: 'December 25, 2026',
    bullets: [
      'Your paid hours on the Stats page now follow the same lunch rule as everything else. The paid-hours count, the workweek card, and Hours by week take lunch out only on days over six hours, using your route\u2019s lunch, the same way your History totals already do.',
      'A day you marked No lunch taken now keeps its full time in those numbers too. Before, those cards always took 30 minutes out, so a no-lunch day read low and a short day lost time it never owed.',
      'Nothing else about those cards changed: the same days are counted, and the regular, overtime, and past-10 splits work the same. Only the lunch math caught up.',
    ],
  },
  {
    id: '2026.12.22',
    date: 'December 25, 2026',
    bullets: [
      'Day totals now read the way carriers think about a day: lunch is out. On any day over six hours, your route\u2019s lunch comes out of the day total in History and Stats, because lunch is not paid time. A day of six hours or less never has a lunch taken out of it.',
      'Did not take a lunch on a longer day? Mark it. The End of Day Review has a new Day details card with a No lunch taken switch, and you can change the mark later from the day in History. With the mark set, nothing comes out of that day\u2019s total.',
      'Short days get a card too. When a day comes in under eight hours, the End of Day Review says so and lets you mark why: annual leave, sick leave, LWOP, or left early. Sick leave has room for a short note, like a doctor\u2019s appointment, and the note saves with your day notes.',
      'Leave marks keep short days out of your averages on their own, so a sick day or a leave day no longer drags your numbers around. Your marks and notes stay on your account only.',
    ],
  },
  {
    id: '2026.12.21',
    date: 'December 25, 2026',
    bullets: [
      'Fixed: Best Performance on the Stats page no longer counts days where you had assistance. A day with help is not your own fastest day, so those days are skipped now, and Best Performance shows your quickest street day on your own.',
      'Nothing else on the Stats page changed. Your averages, your overtime, and your day history all read the same as before.',
      'If every day in your history had help, the Best Performance card does not show at all, rather than pointing at a day that was not yours alone.',
    ],
  },
  {
    id: '2026.12.20',
    date: 'December 24, 2026',
    bullets: [
      'Everything from the test build is now live for everyone. If you have been on the older build, this is one big jump: Texts with group texting and App Help, the pay estimator, sideways mode, Back to Office for split days, the Fuel timer, dictation, and the Office and Street tab names all arrived at once.',
      'You do not have to catch all of that up from this one popup. Every release\u2019s notes are saved in the app, so you can read through what changed at your own pace.',
      'Nothing about your days, your times, or your averages changed in this move. It is the same app, just caught up.',
    ],
  },
  {
    id: '2026.12.19',
    date: 'December 24, 2026',
    bullets: [
      'The sideways explainer on the Street screen folds up now. It sits behind a bar that says "Day went sideways? What this does", and the full explanation is inside, word for word, nothing cut.',
      'It stays open until you tap Got it at the bottom of it, or until you finish your first sideways day. After that it starts folded, so it stops taking up your screen.',
      'Tap the bar any time and it opens right back up. Nothing about sideways mode itself changed, just how much room the explanation takes.',
    ],
  },
  {
    id: '2026.12.18',
    date: 'December 24, 2026',
    bullets: [
      'Two tabs have new names. Today is now called Office, and Waypoints is now called Street. Same screens, same buttons, just the names carriers actually use for those parts of the day.',
      'The bottom tabs now run in the order you work: Office first, then Street, then Routes.',
      'History moved. It is not on the bottom bar anymore. Open Stats and History is the first thing at the top, with your stats below it. Your day list, your day details, and everything History did before all work the same in the new spot.',
      'Nothing about your days, your times, or your averages changed. Only the labels moved.',
    ],
  },
  {
    id: '2026.12.17',
    date: 'December 24, 2026',
    bullets: [
      'New: talk instead of typing in Texts. Tap the Dictate button next to the message box and say your message out loud. Your words type themselves into the box as you talk. Tap the button again to stop.',
      'The same Dictate button is in your day notes, next to "What happened, and what was said", so you can talk a note out while it is fresh instead of typing it.',
      'The button is big enough for gloves, and while it is listening it turns red and says Listening, so you can see at a glance that it hears you.',
      'Dictation runs through your browser and only shows where the browser supports it, like Chrome on Android. If you do not see the button, nothing is broken: your keyboard mic still works in every box, like it always has.',
    ],
  },
  {
    id: '2026.12.16',
    date: 'December 24, 2026',
    bullets: [
      'Fixed: on a split day, your leave office time moves like it should. When you tap Back to Office, the street time you already ran gets counted, so your projected leave, depart, and return times shift later by that run instead of sitting at the morning guess.',
      'Your office time still adds up the same way it did: the casing from the morning plus the casing you do when you come back in. The casing you still owe is what pushes the leave time out.',
      'Nothing changes on a normal day. This only kicks in after you use Back to Office.',
    ],
  },
  {
    id: '2026.12.15',
    date: 'December 24, 2026',
    bullets: [
      'New: a Fuel button in the street bar at the bottom of the Waypoints screen, where Stop done used to be. Tap Fuel when you pull in for gas, and tap End Fuel when you are rolling again.',
      'Fuel time does not count against the stop you are on, so a wait at the pump will not make that stop look slower than it is. It still counts in your street time for the day, like it should.',
      'Stop done is gone from the bar because it did the same thing as tapping a stop in the list, or the I’m here button on the Next Stop card. Marking stops works exactly like it always did, from the cards.',
      'On a sideways day, Leave Office and Return to PO are marked from their cards in the list, same as every other stop.',
    ],
  },
  {
    id: '2026.12.14',
    date: 'December 24, 2026',
    bullets: [
      'New: Back to Office, for days when the mail splits your day in two. The trucks or the DPS run late, you deliver packages first, then come back in to case. Tap Back to Office on the Today screen and your street time pauses while you are inside.',
      'The app asks what you came back for: casing mail (722) or PM office work (744). When you head out again, tap Back Out to Street and the street clock starts again. Both street runs add together into one street time for the day.',
      'Pausing makes today a split day. The app will not learn street times from a split day, because the day did not run the normal way. Your totals and pay still count, and your office casing time still counts like always.',
      'The End of Day Review now ends with a timeline of your day: every timer block with its start, end, and minutes, so you can see the whole day at a glance and spot anything you forgot to tap.',
    ],
  },
  {
    id: '2026.12.13',
    date: 'December 23, 2026',
    bullets: [
      'New: group texts. In the Texts tab, tap "Start a group text" in your station list, pick two or more carriers, and talk to everyone in one thread.',
      'Only carriers in your station directory can be in a group, and only members can read the thread. Carrier to carrier only, same as everything in Texts.',
      'A group shows in your inbox by its name, or by the members\u2019 names when it has no name. New group messages count toward the Texts tab badge and the new message banner, same as a one-to-one text.',
      'Pick everyone before you start: nobody can be added after a group starts. You can leave a group any time from inside the thread.',
    ],
  },
  {
    id: '2026.12.12',
    date: 'December 23, 2026',
    bullets: [
      'New message banner. When a carrier at your station texts you, or App Help answers, a slim banner slides in under the top bar while the app is open. Tap it to go straight to the message.',
      'Texts tab badge. The Texts tab at the bottom now shows how many messages you have not read yet, so a reply never sits there unnoticed.',
      'One banner at a time, and it never pops up over the conversation you are already reading. It fades away on its own after a few seconds.',
      'Still no alerts when the app is closed. That takes the phone app version, which comes later. Until then, the banner catches up when you open the app: it tells you how many messages came in while you were away.',
    ],
  },
  {
    id: '2026.12.11',
    date: 'December 23, 2026',
    bullets: [
      'New: sideways mode, for days that are not normal days: half your DPS shows up, or you have to go back to the office to pick up packages, or something just happens and you have to run your route out of order. Turn it on from the Waypoints screen, where the stops are. Marking stops on a day like that would screw up your waypoint averages.',
      'While it is on, every waypoint is dimmed out and there is nothing to mark. Your street time still counts: Start Route (721) starts your street clock, and starting PM office time (744) or hitting End Tour, both on the Today screen, stops it and records your street time for the day. Log breaks and lunch the way you always do.',
      'The day counts like any worked day, in your history and your hours. Its stop times are not learned, because they are not your route\'s real times.',
      'If you start marking stops out of order, the app offers to switch the day sideways. One tap, and you can turn it back off if the day recovers.',
    ],
  },
  {
    id: '2026.12.10',
    date: 'December 23, 2026',
    bullets: [
      'New: pick how your office time is figured. Your morning office estimate can run on the Standard 18/8 casing rates, or on Your % to Standard, your own pace figured from your logged days.',
      'Switch it right on Today, under Projected depart, or in Settings under Office Time Basis. The Today screen always says which basis the number is built on, and shows what the other basis would say.',
      'Your % to Standard needs at least 5 logged days on a route before it can take over. Until then the standard runs, and the app says your % to Standard is still learning.',
      'Case faster than standard? The standard builds in cushion. New to a route, or casing slower than standard? Your % to Standard keeps the morning number honest.',
    ],
  },
  {
    id: '2026.12.9',
    date: 'December 23, 2026',
    bullets: [
      'Pay estimates now follow the December rule. During the December penalty exclusion period there is no double time: estimated hours from 8 to 12 pay at time and a half.',
      'Past 12 hours in a day now pays an estimated two and a half times your rate, in December and the rest of the year too. That is Article 8 of the National Agreement.',
      'Outside December, the estimated split is: the first 8 hours straight, 8 to 10 at time and a half, 10 to 12 at double time, and past 12 at two and a half times.',
      'Every pay figure is still an estimate, before taxes and before deductions. Your real check still comes from the Postal Service.',
    ],
  },
  {
    id: '2026.12.8',
    date: 'December 23, 2026',
    bullets: [
      'New: estimated pay, if you want it. In setup or in Settings, under Your Pay, add your pay table, your step, and your anniversary date. It is optional, and skipping it changes nothing else. All three are needed: without the anniversary date, no estimate appears.',
      'At the end of the day, your End of Day Report can now finish with what the day paid: "Congratulations, you made an estimated amount today (before taxes)," plus your estimated week so far.',
      'The math is the NALC pay chart effective March 7, 2026 against your recorded hours: straight time for the first 8 hours, time and a half from 8 to 10, double time from 10 to 12, and two and a half times past 12.',
      'Every pay figure is an estimate, before taxes and before deductions. Your real check still comes from the Postal Service.',
    ],
  },
  {
    id: '2026.12.7',
    date: 'December 23, 2026',
    bullets: [
      'The Assist tab is retired. It is gone from the bottom bar.',
      'Help lives in Texts now. Open the Texts tab and tap App Help at the top to ask a question, report a bug, or suggest a feature, and get an answer right in the thread.',
      'The union chat that lived in Assist is retired with it. Everything else works the same, and your routes, times, and history are untouched.',
    ],
  },
  {
    id: '2026.12.6',
    date: 'December 23, 2026',
    bullets: [
      'New: Texts. There is a Texts tab at the bottom now. App Help lives there: ask how to do something in the app, report a bug, or suggest a feature, and get an answer right in the thread.',
      'New: text carriers at your own station. In Settings, under Station Messages, add the name you want shown and your station ZIP, then turn on "List me in my station directory." You only see carriers at your station who turned it on too, and nobody is listed unless they turn it on themselves.',
      'Private by design. Messages are carrier to carrier only, nothing is visible to management, and a text never shows anyone\'s times or history. You can block a carrier (their messages stop, and they are not told) and report a message from inside the thread.',
      'One limit to know: there are no push notifications yet. A thread updates live while you have it open, and new replies are waiting the next time you open Texts.',
    ],
  },
  {
    id: '2026.12.5',
    date: 'December 23, 2026',
    bullets: [
      'Count buckets instead of footage. Tap Buckets under any footage field on Today and count your full, three-quarter, half, and quarter buckets. The app turns the count into footage for you.',
      'One full bucket is one foot of mail. Stack the mail into full buckets and judge just the last one. Between two marks, call it the higher one.',
      'Roll and typing work exactly as before. Buckets is one more way in, and it lands as the same footage number.',
    ],
  },
  {
    id: '2026.12.4',
    date: 'December 23, 2026',
    bullets: [
      '3996 helper, upgraded. The reasons now carry your real numbers the way the form wants them: parcels against your route base, DPS and footage next to your normal, so the reason holds up.',
      'More of your logged day counts now: curtailed mail, whether the boxholder was cased and its size, your day flags by name, assistance minutes, and snow, ice, or extreme heat.',
      'Same button, same place. Tap the 3996 helper on Today, copy the reasons, and edit them to fit your day.',
    ],
  },
  {
    id: '2026.12.3',
    date: 'December 23, 2026',
    bullets: [
      'The I’m Stuck button is gone. If you miss a stop, Forgot on that stop is still the way to mark it.',
      'Street bar rebuilt. Break and Lunch buttons turn into countdowns while they run, there is a Bathroom Break button now (it taps on, taps off, and reminds you if you forget to end it), and Mark Stop Done is still there. The Parcels button is gone.',
      'Sunlight Mode now only makes the next stop card big and bold. Today goes back to normal size.',
      'Finish your last stop and the app takes you straight to Today, right at the Start 744 button.',
      'Smarter learning from missed stops. When you mark a stop Forgot, the app only learns from it when it had a real estimate for that stop. A guessed time never becomes your route’s average.',
    ],
  },
  {
    id: '2026.12.2',
    date: 'December 22, 2026',
    bullets: [
      'Breaks and lunch, fixed. Tap Take Break or Take Lunch on your current stop and the timer checks it off for you. A timed break counts once, never twice.',
      'Day flags. Name your own extra-load days, like newspaper day or ADVO day, and check them off in the morning. After 5 flagged days the app learns what that day costs your route.',
      'Volume drum wheel. Tap Roll under a footage field and roll to the quarter foot instead of tapping your way there.',
      'New things on trial: Glove Mode and Sunlight Mode, an I’m Stuck button, a Next Stop card, a one-thumb street bar, and a 30-second end-of-day review. Try them and tell us what you think.',
      'Boxholder EDDM is now labeled ECRWSS, the name carriers actually use.',
    ],
  },
  {
    id: '2026.12.1',
    date: 'December 18, 2026',
    bullets: [
      'A better morning number. One safe time learned from your route’s own days, load time included.',
      'Waypoints cleaned up. Your stops load by themselves each day. Set them up in Settings, My Routes, Waypoints.',
      'Private notes. Add a note on Today, find it in History under My Notes. Notes never go on a 3996.',
      'December numbers. In December, Today tells you when street time is using your December days only.',
      'Version in Settings. If something looks wrong, check the version at the bottom of Settings.',
    ],
  },
];

export const currentRelease = RELEASES[0];

export const seenKey = (userId, releaseId) => `rw-whats-new-seen:${userId}:${releaseId}`;

export function hasSeen(storage, userId, releaseId) {
  if (!storage || !userId) return true; // fail open: never block the app
  try { return storage.getItem(seenKey(userId, releaseId)) === '1'; } catch { return true; }
}

export function markSeen(storage, userId, releaseId) {
  if (!storage || !userId) return;
  try { storage.setItem(seenKey(userId, releaseId), '1'); } catch {}
}

// Established = has at least one route. No routes means no history can
// exist either (history hangs off a route), so that carrier is brand new.
export function shouldShowWhatsNew({ userId, seen, hasRoutes, checkFailed }) {
  if (!userId || seen || checkFailed) return false;
  return !!hasRoutes;
}
