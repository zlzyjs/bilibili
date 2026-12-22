package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;


import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/interactions/videos/{id}/creator")
class CreatorInteractions {
    private final JdbcClient jdbc;
    private final AuthController auth;
    private final MysqlVideoCatalog catalog;

    CreatorInteractions(JdbcClient jdbc, AuthController auth, MysqlVideoCatalog catalog) {
        this.jdbc = jdbc;
        this.auth = auth;
        this.catalog = catalog;
    }

    record Flags(boolean danmakuClosed, boolean commentsClosed) {}
    record Change(String action, String kind, Boolean closed) {}

    Flags flags(String id) {
        return jdbc.sql("SELECT DanmakuClosed,CommentsClosed FROM videotable WHERE VideoID=:id")
                .param("id", id).query((rs,n) -> new Flags(rs.getBoolean(1), rs.getBoolean(2)))
                .optional().orElse(new Flags(false,false));
    }

    private String owner(String id, HttpServletRequest request) {
        var user = auth.currentMember(request);
        if (user == null) throw new ResponseStatusException(UNAUTHORIZED);
        if (!AuthController.validUid(id) || !id.matches("[1-9][0-9]*") ||
                !catalog.findVideo(id).map(v -> v.authorId().equals(user.uid())).orElse(false))
            throw new ResponseStatusException(FORBIDDEN, "只能管理自己的稿件");
        return user.uid();
    }

    @GetMapping
    Flags read(@PathVariable String id, HttpServletRequest request, jakarta.servlet.http.HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        owner(id, request);
        return flags(id);
    }

    @PostMapping
    @Transactional
    public Flags change(@PathVariable String id, @RequestBody Change change, HttpServletRequest request) {
        if (!auth.validCsrf(request)) throw new ResponseStatusException(FORBIDDEN);
        String uid = owner(id, request);
        if (!"toggle".equals(change.action()) || change.closed() == null || change.kind() == null)
            throw new ResponseStatusException(BAD_REQUEST);
        String field = switch (change.kind()) {
            case "danmaku" -> "DanmakuClosed";
            case "comment" -> "CommentsClosed";
            default -> throw new ResponseStatusException(BAD_REQUEST);
        };
        jdbc.sql("UPDATE videotable SET " + field + "=:closed WHERE VideoID=:id AND UID=:uid")
                .param("id", id).param("uid", uid).param("closed", change.closed()).update();
        return flags(id);
    }
}
