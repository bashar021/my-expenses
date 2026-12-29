package app.practicedrive;

import android.database.Cursor;
import android.database.MatrixCursor;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

/**
 * Stands in for the Drive app in test/file.js: a place in Android's file screen that takes a file in only after it is closed.
 * files/mode sets how it misbehaves: ok, late (8 s until the new contents can be read), half (keeps half of a write), empty (keeps nothing
 * of it), lost (says yes and drops it), refuse (cannot be opened). It never accepts "wt", as others report about Drive.
 */
public final class Files extends DocumentsProvider {
    private static final String[] ROOT = {Root.COLUMN_ROOT_ID, Root.COLUMN_TITLE, Root.COLUMN_FLAGS, Root.COLUMN_ICON, Root.COLUMN_DOCUMENT_ID, Root.COLUMN_MIME_TYPES};
    private static final String[] DOC = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_FLAGS, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED};
    private File dir;
    private Handler late;

    @Override public boolean onCreate() {
        dir = new File(getContext().getFilesDir(), "drive");
        dir.mkdirs();
        HandlerThread t = new HandlerThread("late");
        t.start();
        late = new Handler(t.getLooper());
        return true;
    }

    private String mode() {
        try { return new String(java.nio.file.Files.readAllBytes(new File(getContext().getFilesDir(), "mode").toPath())).trim(); } catch (IOException e) { return "ok"; }
    }

    private void row(MatrixCursor c, String id) throws FileNotFoundException {
        File f = new File(dir, id);
        boolean top = id.equals("top");
        if (!top && !f.exists()) throw new FileNotFoundException(id);
        c.newRow().add(Document.COLUMN_DOCUMENT_ID, id).add(Document.COLUMN_DISPLAY_NAME, top ? "Practice Drive" : id)
            .add(Document.COLUMN_MIME_TYPE, top ? Document.MIME_TYPE_DIR : "application/json")
            .add(Document.COLUMN_FLAGS, top ? Document.FLAG_DIR_SUPPORTS_CREATE : Document.FLAG_SUPPORTS_WRITE | Document.FLAG_SUPPORTS_DELETE)
            .add(Document.COLUMN_SIZE, f.length()).add(Document.COLUMN_LAST_MODIFIED, f.lastModified());
    }

    @Override public Cursor queryRoots(String[] p) {
        MatrixCursor c = new MatrixCursor(p == null ? ROOT : p);
        c.newRow().add(Root.COLUMN_ROOT_ID, "r").add(Root.COLUMN_TITLE, "Practice Drive").add(Root.COLUMN_FLAGS, Root.FLAG_SUPPORTS_CREATE)
            .add(Root.COLUMN_ICON, android.R.drawable.ic_menu_upload).add(Root.COLUMN_DOCUMENT_ID, "top").add(Root.COLUMN_MIME_TYPES, "*/*");
        return c;
    }

    @Override public Cursor queryDocument(String id, String[] p) throws FileNotFoundException {
        MatrixCursor c = new MatrixCursor(p == null ? DOC : p);
        row(c, id);
        return c;
    }

    @Override public Cursor queryChildDocuments(String id, String[] p, String order) throws FileNotFoundException {
        MatrixCursor c = new MatrixCursor(p == null ? DOC : p);
        for (String n : dir.list()) row(c, n);
        return c;
    }

    @Override public String createDocument(String parent, String mime, String name) throws FileNotFoundException {
        try { new File(dir, name).createNewFile(); } catch (IOException e) { throw new FileNotFoundException(name); }
        return name;
    }

    @Override public void deleteDocument(String id) { new File(dir, id).delete(); }

    @Override public ParcelFileDescriptor openDocument(String id, String how, CancellationSignal s) throws FileNotFoundException {
        File f = new File(dir, id);
        if (!f.exists() || mode().equals("refuse")) throw new FileNotFoundException(id);
        if (how.equals("r")) return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
        if (how.equals("wt")) throw new IllegalArgumentException("Bad mode: wt");
        File up = new File(getContext().getCacheDir(), "up" + System.nanoTime());
        try {
            return ParcelFileDescriptor.open(up, ParcelFileDescriptor.parseMode(how) | ParcelFileDescriptor.MODE_CREATE, late, e -> {
                String m = mode();
                if (m.equals("late")) late.postDelayed(() -> up.renameTo(f), 8000);
                else if (!m.equals("lost")) {
                    if (m.equals("half") || m.equals("empty")) cut(up, m.equals("half") ? up.length() / 2 : 0);
                    up.renameTo(f);
                }
            });
        } catch (IOException e) {
            throw new FileNotFoundException(e.toString());
        }
    }

    private static void cut(File f, long n) {
        try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(f, "rw")) { r.setLength(n); } catch (IOException e) { throw new IllegalStateException(e); }
    }
}
