package cn.edu.bilibili.home;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/** Ordered editorial picks. Local overrides preserve the bundled list until the first explicit save. */
@Component
class MustWatchStore {
    record Pick(String videoId, String reason) {}
    record Snapshot(String revision, List<Pick> picks) {}
    private final Path file;
    private volatile Snapshot current;

    MustWatchStore() { this(Path.of(".local", "must-watch.txt")); }
    MustWatchStore(Path file) {
        this.file = file.toAbsolutePath().normalize();
        try {
            List<String> lines;
            if (Files.exists(this.file)) lines = Files.readAllLines(this.file, StandardCharsets.UTF_8);
            else try (var input = new ClassPathResource("must-watch.txt").getInputStream()) {
                lines = new String(input.readAllBytes(), StandardCharsets.UTF_8).lines().toList();
            }
            var entries = new LinkedHashMap<String, String>();
            String revision = "bundled";
            for (String line : lines) {
                if (line.startsWith("# revision=")) { revision = line.substring(11).strip(); continue; }
                if (line.isBlank() || line.startsWith("#")) continue;
                String[] parts = line.split("\\|", 2);
                if (parts.length != 2 || !AuthController.validUid(parts[0])) throw new IOException("Invalid must-watch entry");
                String reason = validReason(parts[1]);
                if (entries.putIfAbsent(parts[0], reason) != null) throw new IOException("Duplicate must-watch video");
            }
            current = snapshot(revision, entries);
        } catch (IOException error) { throw new UncheckedIOException("Cannot read must-watch configuration", error); }
    }

    Snapshot snapshot() { return current; }
    static String validReason(String value) {
        String reason = Objects.requireNonNullElse(value, "").strip();
        if (reason.isEmpty() || reason.codePointCount(0, reason.length()) > 50
                || reason.codePoints().anyMatch(Character::isISOControl))
            throw new ResponseStatusException(BAD_REQUEST, "推荐标签须为 1–50 字，不能包含换行或控制字符");
        return reason;
    }
    private static Snapshot snapshot(String revision, LinkedHashMap<String, String> entries) {
        return new Snapshot(revision, entries.entrySet().stream().map(entry -> new Pick(entry.getKey(), entry.getValue())).toList());
    }
    synchronized Snapshot update(String videoId, boolean selected, String reason, String revision) {
        if (!AuthController.validUid(videoId)) throw new ResponseStatusException(BAD_REQUEST, "视频编号无效");
        if (!Objects.equals(current.revision(), revision))
            throw new ResponseStatusException(CONFLICT, "入站必刷配置已更新，请关闭弹窗并刷新列表后重试");
        var entries = new LinkedHashMap<String, String>();
        current.picks().forEach(pick -> entries.put(pick.videoId(), pick.reason()));
        if (selected) entries.put(videoId, validReason(reason)); else entries.remove(videoId);
        if (entries.equals(asMap(current))) return current;
        Snapshot next = snapshot(UUID.randomUUID().toString(), entries);
        Path temporary = null;
        try {
            Files.createDirectories(file.getParent());
            temporary = Files.createTempFile(file.getParent(), "must-watch-", ".tmp");
            var lines = new ArrayList<String>();
            lines.add("# revision=" + next.revision());
            lines.add("# VideoID|推荐标签，行的顺序即展示顺序");
            next.picks().forEach(pick -> lines.add(pick.videoId() + "|" + pick.reason()));
            Files.write(temporary, lines, StandardCharsets.UTF_8);
            try { Files.move(temporary, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING); }
            catch (AtomicMoveNotSupportedException ignored) { Files.move(temporary, file, StandardCopyOption.REPLACE_EXISTING); }
            current = next;
            return next;
        } catch (IOException error) {
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "入站必刷配置保存失败，请稍后重试", error);
        } finally {
            if (temporary != null) try { Files.deleteIfExists(temporary); } catch (IOException ignored) {}
        }
    }
    static Map<String, String> asMap(Snapshot snapshot) {
        var entries = new LinkedHashMap<String, String>();
        snapshot.picks().forEach(pick -> entries.put(pick.videoId(), pick.reason()));
        return Collections.unmodifiableMap(entries);
    }
}
