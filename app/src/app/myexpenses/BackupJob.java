package app.myexpenses;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Android runs this when there is internet, also when the app is closed and after the phone restarts. */
public final class BackupJob extends JobService {
    private static final int SOON = 1, DAILY = 2;

    /** After a change: a few seconds later, or as soon as there is internet. */
    static void soon(Context c) {
        if (Store.get(c).meta("link").isEmpty()) return;
        scheduler(c).schedule(info(c, SOON).setMinimumLatency(4000).setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
    }

    static void daily(Context c) {
        JobScheduler js = scheduler(c);
        for (int old = 3; old <= 4; old++) js.cancel(old); // version 8 had jobs for a file in Google Drive
        if (Store.get(c).meta("link").isEmpty()) js.cancelAll();
        else if (js.getPendingJob(DAILY) == null) js.schedule(info(c, DAILY).setPeriodic(24 * 3600_000L).build());
    }

    private static JobInfo.Builder info(Context c, int id) {
        return new JobInfo.Builder(id, new ComponentName(c, BackupJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true);
    }

    private static JobScheduler scheduler(Context c) { return (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE); }

    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> {
            Sync.Problem e;
            try {
                e = Sync.run(this, p.getJobId() == DAILY);
            } catch (RuntimeException broken) { // for example the phone's storage is full
                e = new Sync.Problem("net");
            }
            jobFinished(p, e != null && e.passing());
        }).start();
        return true;
    }

    /** Lost internet half way. Sending again is safe, so ask to be run again. */
    @Override public boolean onStopJob(JobParameters p) { return true; }
}
