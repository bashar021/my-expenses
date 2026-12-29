# Redesign (version 4)
Goal: a clearer, friendlier design, based on published research. The choices below follow from it.

**What the research says**
- Android's guide: a navigation bar holds 3 to 5 places; the most important action gets one large, always visible button; side actions go in the top bar; no bottom bar on large screens. https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns
- A review of 45 budgeting apps (Lancaster University): people give up because entering expenses is hard; one simple interaction for income and expenses may help; use the same words everywhere; budget bars that go from neutral to orange to red. It checked features, not real users. https://eprints.lancs.ac.uk/222780/3/Creating_and_Managing_Transactions_and_Budgets-PURE.pdf
- App reviews praise few steps (Monefy, Money Manager) and complain about crowded screens and hidden functions (Wallet, Money Lover, Spendee). https://blog.orangedog.net/posts/top-android-apps-for-expense-tracking/
- From version 2 of this app: income was hard to find when it was only inside Accounts.

**What we do**
1. Four places in a bar at the bottom, each with an icon and a word: Home, Accounts, Savings, Charts. On wide screens the bar moves to the side.
2. Expense and Income are two named buttons above that bar on Home. Never behind a plus.
3. Adding is one screen without scrolling on a normal phone: amount on our own number pad, category pictures, date and account keys in the pad, Save. The last category and account are already chosen, so it is Expense, amount, Save.
4. Home answers three questions at the top: spent, income, left. The categories under it are also the filter.
5. Tapping an account or goal shows its money and history first. Changing its name or amount is one step further in.
6. Colour: deep green, marigold for "look here", red only for trouble. Every colour is backed by a word, sign or icon.
Money rules, storage, backup, files and the sheet did not change.

## Adding an entry (version 10)
Asked 2026-12-29: add categories outside Settings, choose the date and "paid from" inside the number pad. Shown first as a prototype with two layouts; the keys beside the numbers were chosen.
- The calendar key and the account key always show what will be saved. The calendar key turns yellow when the day is not today. A new entry always starts at today.
- For a move, the account key shows both accounts, and two cards show the balances after it. Choosing the other account's name swaps the two, so they are never the same.
- New and Edit are beside the categories. A category has a picture and a colour, guessed from its name until one is picked.
- Renaming a category changes its entries too. Renaming to a name that exists asks, then joins the two. Removing keeps the entries as they are.
- Settings hold `cats` (own names), `look` (name to picture and colour) and `hide` (built-in names that were removed). They go to the sheet and the backup file.
