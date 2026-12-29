package app.myexpenses;

/**
 * The two places a backup can go. Both can be on at once and neither knows about the other: each has its own connection, its own
 * list of what it already has (a column in the table `item`), its own last time and problem, its own jobs, and its own lock.
 */
enum Way {
    /** A Google Sheet, by email or by sheet address. */
    SHEET("acked", 1),
    /** One backup file, for example in Google Drive. */
    FILE("filed", 3);

    /** The last version of each entry that this place confirmed. */
    final String column;
    final int soon, daily;
    volatile boolean busy;

    Way(String column, int job) { this.column = column; soon = job; daily = job + 1; }

    /** The name in Store's small values: link, last, err and setSent for the sheet; fileLink, fileLast and so on for the file. */
    String key(String k) { return this == SHEET ? k : "file" + Character.toUpperCase(k.charAt(0)) + k.substring(1); }

    static Way of(String name) { return name.equals("file") ? FILE : SHEET; }

    @Override public String toString() { return this == FILE ? "file" : "sheet"; }
}
