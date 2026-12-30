# Insights (version 12)

Goal: useful advice without AI. Everything is plain arithmetic on the phone: no internet, no service, no cost.

**Where**: a fifth tab, Insights; two cards on Home (safe to spend, and the most important notice); a line under each savings goal that has a date; suggestions in the add form.

**The sums** are in the `<script id="smart">` block of `app/assets/index.html`. They touch no screen and no storage, so `test/smart.js` runs them alone with fixed dates.
- A usual month is the middle value (median) of the last six whole months, so one very large month does not distort it. Fewer than three months: no comparisons.
- Safe to spend = income − spent − bills still to come − savings still to put aside, divided by the days left. If the budget or the money in the accounts is lower, that counts instead. Income that comes every month and is not here yet is expected.
- A bill is something paid once in most months for about the same amount, known by its category or its note. Monthly entries count as themselves and never twice.
- Notices: ahead of the usual pace, over budget, a category above usual, a goal behind or past its date, a bill missing, entered twice or with a new amount, an amount far above usual. Money for family is never called missing or changed. "It's fine" hides a notice for good.
- A goal made after the 15th starts with the next month.
- "Clearer categories" suggests from the notes where an entry fits better. Nothing moves until the person presses Move, and Undo brings it back.

**Kept in the settings** (so in the sheet and the backup file too; the sheet script needs no change): `by` = `{goal id: 'YYYY-MM'}`, `fine` = the last 300 hidden notices.
