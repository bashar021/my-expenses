# Reminders (version 13)

Goal: a notification the day before a bill, when spending runs too fast, and when nothing was added for a few days. It works without internet and when the app is closed. Off until the person turns it on in Settings, Reminders.

**What and when**
- Bill: 9 AM the day before. Bills are the monthly entries that are expenses, and the bills that Insights knows from the past months. Money for family is left out.
- Spending: 9 AM the next morning, once for each warning. The warnings are the ones in Insights: more than there is for the month, 80% of the budget, faster than usual, a category far above usual. "It's fine" there also stops the reminder.
- Nothing added: 8 PM after 1, 3 or 7 quiet days, three times at most. Entries the app adds by itself do not count.
- Reminders for the same time come as one.

**How it works**
- `Smart.remind` in `app/assets/index.html` plans the next 60 days with the same sums as Insights. It runs after every change and hands the list to `Remind.java`. So the sums are in one place, and `test/remind.js` runs them alone with fixed dates.
- `Remind.java` keeps the list, sets one alarm for the next reminder, shows it, and remembers its key so that it never comes twice. It is also called after a restart, an app update and a clock or time zone change, because Android forgets alarms.
- The alarm is `setAndAllowWhileIdle`, which needs no permission. It can come late: up to an hour on Android 12 and newer, and later while the phone saves battery. Some phone makers stop apps in the background, so Settings has a test button and help.
- A reminder from an earlier day is dropped, because "tomorrow" would be wrong.
- If the app is not opened for 60 days, reminders stop until it is opened.

**Settings**: `remind` = `{bill, over, quiet: days}`, kept with the other settings, so in the sheet too. A new phone has to allow notifications once; until then Settings says that they are blocked.

**Lock screen**: when the phone is set to hide private content, only "You have a reminder" shows. Otherwise the phone shows the whole text.

**Not used on purpose**: permission to read SMS or other apps' notifications. Google Play Protect blocks installing such apps from a file in some countries, India included.
