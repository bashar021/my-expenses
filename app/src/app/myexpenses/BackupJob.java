package app.myexpenses;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Each backup has its own jobs, so one that fails does not hold up the other. Android runs them when there is internet, also when the app is closed and after the phone restarts. */
public final class BackupJob extends JobService {
    /** After a change: a few seconds later, or as soon as there is internet. */
    static void soon(Context c) {
        for (Way w : Way.values()) if (Store.get(c).on(w)) scheduler(c).schedule(info(c, w.soon).setMinimumLatency(4000).setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build());
    }

    static void daily(Context c) {
        JobScheduler js = scheduler(c);
        for (Way w : Way.values()) if (!Store.get(c).on(w)) { js.cancel(w.soon); js.cancel(w.daily); }
        else if (js.getPendingJob(w.daily) == null) js.schedule(info(c, w.daily).setPeriodic(24 * 3600_000L).build());
    }

    private static JobInfo.Builder info(Context c, int id) {
        return new JobInfo.Builder(id, new ComponentName(c, BackupJob.class)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true);
    }

    private static JobScheduler scheduler(Context c) { return (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE); }

    @Override public boolean onStartJob(JobParameters p) {
        Way w = p.getJobId() < Way.FILE.soon ? Way.SHEET : Way.FILE;
        if (!Store.get(this).on(w)) { // the update to version 8 gave the file its own jobs
            soon(this);
            daily(this);
            return false;
        }
        new Thread(() -> {
            Sync.Problem e;
            try {
                e = Sync.run(this, w, p.getJobId() == w.daily);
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
