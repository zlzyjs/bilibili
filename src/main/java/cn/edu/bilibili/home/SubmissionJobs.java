package cn.edu.bilibili.home;

import jakarta.annotation.PreDestroy;
import java.util.concurrent.*;
import java.util.function.Consumer;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Component
class SubmissionJobs {
    record Status(String state, String stage, String id, String message) {}
    record Details(String uid, String token, String title, String editId, String visibility) {}
    record Item(String token, String title, String editId, String visibility, java.time.LocalDateTime uploadTime,
                String state, String message, boolean hasCover) {}
    interface Work { String run(Consumer<String> stage); }
    private static class Job {
        volatile Status status = new Status("queued", "等待提交处理", "", "");
        final long created = System.currentTimeMillis();
        Details details;
        volatile byte[] cover;
    }
    private final ConcurrentHashMap<String, Job> jobs = new ConcurrentHashMap<>();
    private final ThreadPoolExecutor executor = new ThreadPoolExecutor(2, 2, 0, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(20), runnable -> {
                var thread = new Thread(runnable, "studio-submission");
                thread.setDaemon(true);
                return thread;
            });

    synchronized Status submit(String key, Work work) {
        return submit(key, null, null, work);
    }
    synchronized Status submit(String key, Details details, byte[] cover, Work work) {
        jobs.entrySet().removeIf(entry -> System.currentTimeMillis() - entry.getValue().created > 86400000L
                && !entry.getValue().status.state().equals("processing") && !entry.getValue().status.state().equals("queued"));
        Job previous = jobs.get(key);
        if (previous != null && !previous.status.state().equals("failed")) return previous.status;
        var job = new Job();
        job.details = details;
        job.cover = cover;
        jobs.put(key, job);
        try {
            executor.execute(() -> {
                try {
                    job.status = new Status("processing", "正在准备提交", "", "");
                    String id = work.run(stage -> job.status = new Status("processing", stage, "", ""));
                    job.status = new Status("submitted", "已提交审核", id, "");
                } catch (Exception error) {
                    String message = error instanceof ResponseStatusException response && response.getReason() != null
                            ? response.getReason() : "提交处理失败，请返回投稿页重试";
                    job.status = new Status("failed", "提交失败", "", message);
                } finally { job.cover = null; }
            });
        } catch (RejectedExecutionException error) {
            jobs.remove(key, job);
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "提交任务较多，请稍后重试");
        }
        return job.status;
    }
    Status status(String key) {
        Job job = jobs.get(key);
        if (job == null) throw new ResponseStatusException(NOT_FOUND, "提交任务不存在或服务已重启，请返回投稿页恢复任务并重试");
        return job.status;
    }
    java.util.List<Item> list(String uid) {
        return jobs.values().stream().filter(job -> job.details != null && job.details.uid().equals(uid))
                .filter(job -> !job.status.state().equals("submitted"))
                .sorted(java.util.Comparator.comparingLong((Job job) -> job.created).reversed())
                .map(job -> new Item(job.details.token(), job.details.title(), job.details.editId(), job.details.visibility(),
                        java.time.LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(job.created), java.time.ZoneId.of("Asia/Shanghai")),
                        job.status.state(), job.status.message(), job.cover != null)).toList();
    }
    byte[] cover(String key) {
        Job job = jobs.get(key);
        byte[] bytes = job == null ? null : job.cover;
        if (bytes == null) throw new ResponseStatusException(NOT_FOUND);
        return bytes;
    }
    synchronized void discardFailed(String key) {
        Job job = jobs.get(key);
        if (job == null) return;
        if (!job.status.state().equals("failed")) throw new ResponseStatusException(CONFLICT, "视频正在处理，请完成处理后再删除");
        jobs.remove(key, job);
    }
    @PreDestroy void close() { executor.shutdown(); }
}
