# Accounts and savings (version 2)
Goals: put money aside and spend it once the amount is collected, and keep several wallets, one for each bank account.

**Approaches.** (a) Savings stay inside an account and are marked as set aside: balances match the bank. Chosen.
(b) Savings leave the account's balance: simpler sums, but the app disagrees with the bank. (c) A goal spread over several accounts: spending from it gets confusing; left out.

**Everything is a row in `item`**, so saving, backup, restore, deletes and files work unchanged. New fields: `t` type, `k` account, `k2` second account, `g` goal.
| t | meaning | a |
|---|---|---|
| e | expense (old rows have no t and no k) ; with g it is paid from savings | > 0 |
| i | income into k (k may be empty since version 3) | > 0 |
| m | move from k to k2 | > 0 |
| s / r | set aside for g / taken back from g | > 0 |
| W | account, name in n | starting amount, may be 0 or below |
| G | goal, name in n, kept in account k | target, 0 = none |

- balance(k) = start + in - expenses - moves out + moves in. Setting money aside does not change it. free(k) = balance - set aside in goals kept in k.
- saved(g) = s - r - expenses with g. An expense with g always uses the goal's account and cannot be more than saved(g). Setting aside, moving and money in never count as spending; the expense counts once, when made. The monthly budget ignores what savings paid for.
- "Balance now" edits the starting amount by the difference. Expenses from before accounts have no account and change no balance.
- An account that holds savings cannot be removed. Removing a goal frees its money. A goal's account can change only while nothing is saved.
- No accounts: the app looks and works as before; goals then have no account.
- Sheet: columns Type and Account are added after the hidden ones, so a sheet set up with the first script keeps working even if the script is not updated. File format is version 2; version 1 files still open.

# Income and charts (version 3)
Goals: an easy way to add income, and a chart view. Income existed as "Money in" on an account, which was too hidden.
- Income is called income everywhere, has its own button beside Add expense, and works without any account (then it changes no balance).
- Charts tab: income against expenses, expenses by day (1 month) or income and expenses by month (6 or 12 months), and expenses by category. Only types i and e count, so moves, money set aside and starting balances stay out. Buying from savings counts once, as an expense.
- Drawn with plain HTML, no library. Bars rather than a pie: close amounts are easier to compare.
- No change to storage, files or the sheet script. The sheet's Type column says Income; rows sent earlier keep the words Money in.
