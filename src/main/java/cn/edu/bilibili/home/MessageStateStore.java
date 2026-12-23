package cn.edu.bilibili.home;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Base64;
import java.util.Properties;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class MessageStateStore {
    private static final Path FILE = Path.of(".local", "message-center-state.properties");
    private final JdbcClient jdbc;
    private final ConcurrentHashMap<String, LocalDateTime> readUntil = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<String>> dismissed = new ConcurrentHashMap<>();

    MessageStateStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
        load();
    }

    private static String key(String uid, String category) {
        return uid + "\u0001" + category;
    }

    synchronized LocalDateTime readUntil(String uid, String category) {
        return readUntil.get(key(uid, category));
    }

    LocalDateTime readUntilOrRegistration(String uid, String category) {
        LocalDateTime value = readUntil(uid, category);
        if (value != null) return value;
        return jdbc.sql("SELECT RegistrationTime FROM usertable WHERE UID=CAST(:uid AS UNSIGNED)")
                .param("uid", uid).query(LocalDateTime.class).optional()
                .orElse(LocalDateTime.of(1970, 1, 1, 0, 0));
    }

    synchronized void markRead(String uid, String category, LocalDateTime time) {
        readUntil.put(key(uid, category), time);
        save();
    }

    synchronized void dismiss(String uid, String category, String eventId) {
        dismissed.computeIfAbsent(key(uid, category), name -> ConcurrentHashMap.newKeySet()).add(eventId);
        save();
    }

    void mute(String uid, String category) {
        dismiss(uid, category, "*");
    }

    synchronized void unmute(String uid, String category) {
        Set<String> ids = dismissed.get(key(uid, category));
        if (ids != null && ids.remove("*")) save();
    }

    boolean muted(String uid, String category) {
        Set<String> ids = dismissed.get(key(uid, category));
        return ids != null && ids.contains("*");
    }

    Set<String> dismissed(String uid, String category) {
        Set<String> ids = dismissed.get(key(uid, category));
        return ids == null ? Set.of() : Set.copyOf(ids);
    }

    private void load() {
        if (!Files.exists(FILE)) return;
        Properties properties = new Properties();
        try (InputStream input = Files.newInputStream(FILE)) {
            properties.load(input);
        } catch (IOException ignored) {
            return;
        }
        for (String name : properties.stringPropertyNames()) {
            String value = properties.getProperty(name);
            try {
                if (name.startsWith("read.")) {
                    String[] parts = name.split("\\.", 3);
                    if (parts.length == 3) {
                        LocalDateTime time = LocalDateTime.ofInstant(
                                Instant.ofEpochMilli(Long.parseLong(value)), ZoneId.systemDefault());
                        readUntil.put(key(parts[1], parts[2]), time);
                    }
                } else if (name.startsWith("dismiss.")) {
                    String[] parts = name.split("\\.", 4);
                    if (parts.length == 4) {
                        String eventId = new String(Base64.getUrlDecoder().decode(parts[3]), java.nio.charset.StandardCharsets.UTF_8);
                        dismissed.computeIfAbsent(key(parts[1], parts[2]), ignoredKey -> ConcurrentHashMap.newKeySet())
                                .add(eventId);
                    }
                }
            } catch (RuntimeException ignored) {
                // Ignore malformed entries and keep the rest of the state.
            }
        }
    }

    private synchronized void save() {
        Properties properties = new Properties();
        readUntil.forEach((name, time) -> {
            String[] parts = name.split("\u0001", 2);
            properties.setProperty("read." + parts[0] + "." + parts[1],
                    String.valueOf(time.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()));
        });
        dismissed.forEach((name, ids) -> {
            String[] parts = name.split("\u0001", 2);
            for (String eventId : ids) {
                String encoded = Base64.getUrlEncoder().withoutPadding()
                        .encodeToString(eventId.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                properties.setProperty("dismiss." + parts[0] + "." + parts[1] + "." + encoded, "1");
            }
        });
        try {
            Files.createDirectories(FILE.getParent());
            try (OutputStream output = Files.newOutputStream(FILE)) {
                properties.store(output, "Message center state");
            }
        } catch (IOException ignored) {
            // Keep the in-memory state when the optional local file is unavailable.
        }
    }

}
