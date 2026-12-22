package cn.edu.bilibili.home;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.*;

@RestController
@RequestMapping("/api/interactions/me/danmaku-shield")
class DanmakuShieldController {
    record Rule(String kind, String text, boolean enabled, boolean deleted) {}
    record Changes(String uid, List<Rule> rules) {}
    private record Key(String kind, String text) {}
    private final AuthController auth;
    private final ObjectMapper mapper;
    private final Path directory;

    DanmakuShieldController(AuthController auth, ObjectMapper mapper,
                            @Value("${bili.shield-directory:.local/danmaku-shields}") Path directory) {
        this.auth = auth;
        this.mapper = mapper;
        this.directory = directory;
    }

    @PostMapping
    Changes sync(HttpServletRequest request, @RequestBody Changes changes) throws IOException {
        if (!auth.validCsrf(request)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var member = auth.currentMember(request);
        if (member == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        if (!member.uid().equals(changes.uid()) || !member.uid().matches("[0-9]+"))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return merge(changes);
    }

    // Apply only local edits so a stale device cannot overwrite unrelated changes.
    synchronized Changes merge(Changes changes) throws IOException {
        if (changes.rules() == null || changes.rules().size() > 4000)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        Path file = directory.resolve(changes.uid() + ".json");
        Map<Key, Rule> rules = new LinkedHashMap<>();
        if (Files.exists(file)) {
            for (Rule r : mapper.readValue(file.toFile(), Rule[].class))
                rules.put(new Key(r.kind(), r.text()), r);
        }
        for (Rule r : changes.rules()) {
            if (r == null || r.kind() == null || !Set.of("text", "regex", "user").contains(r.kind())
                    || r.text() == null || r.text().isBlank() || r.text().length() > 512
                    || ("regex".equals(r.kind()) && (r.text().length() < 3
                    || !r.text().startsWith("/") || !r.text().endsWith("/"))))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            Key key = new Key(r.kind(), r.text());
            if (r.deleted()) rules.remove(key);
            else rules.put(key, r);
        }
        if (rules.size() > 2000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if (!changes.rules().isEmpty()) {
            Files.createDirectories(directory);
            Path tmp = Files.createTempFile(directory, "rules-", ".tmp");
            try {
                mapper.writeValue(tmp.toFile(), rules.values());
                Files.move(tmp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } finally {
                Files.deleteIfExists(tmp);
            }
        }
        return new Changes(changes.uid(), List.copyOf(rules.values()));
    }
}
