package cn.edu.bilibili.home;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class SubmissionJobCheck {
    public static void main(String[] args) throws Exception {
        var jobs = new SubmissionJobs();
        var release = new CountDownLatch(1);
        var calls = new AtomicInteger();
        try {
            jobs.submit("owner:task", new SubmissionJobs.Details("owner", "task", "test-video", "", "public"), new byte[]{1}, stage -> {
                calls.incrementAndGet();
                stage.accept("checking");
                try { if (!release.await(3, TimeUnit.SECONDS)) throw new IllegalStateException("timeout"); }
                catch (InterruptedException error) { throw new IllegalStateException(error); }
                return "video-id";
            });
            if (jobs.status("owner:task").state().equals("submitted")) throw new AssertionError("premature success");
            if (jobs.list("owner").size() != 1 || !jobs.list("other").isEmpty()) throw new AssertionError("owner-scoped list");
            if (!jobs.list("owner").get(0).title().equals("test-video")) throw new AssertionError("task metadata");
            if (jobs.cover("owner:task")[0] != 1) throw new AssertionError("task cover");
            jobs.submit("owner:task", stage -> { throw new AssertionError("duplicate execution"); });
            release.countDown();
            await(jobs, "owner:task", "submitted");
            if (!jobs.list("owner").isEmpty()) throw new AssertionError("completed task should use audit entry");
            if (calls.get() != 1 || !jobs.status("owner:task").id().equals("video-id")) throw new AssertionError("receipt");
            jobs.submit("owner:failed", stage -> { throw new IllegalStateException("failed"); });
            await(jobs, "owner:failed", "failed");
            jobs.submit("owner:failed", stage -> "retry-id");
            await(jobs, "owner:failed", "submitted");
            System.out.println("Submission checks passed: background execution, status, deduplication, failure and retry.");
        } finally { release.countDown(); jobs.close(); }
    }
    static void await(SubmissionJobs jobs, String key, String state) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
        while (!jobs.status(key).state().equals(state)) {
            if (System.nanoTime() >= deadline) throw new AssertionError("status timeout");
            Thread.sleep(10);
        }
    }
}
