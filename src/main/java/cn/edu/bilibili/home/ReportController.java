package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.UNAUTHORIZED;

@RestController
@RequestMapping("/api/reports")
class ReportController {
    private final ReportCenter reports;
    private final AuthController auth;

    ReportController(ReportCenter reports, AuthController auth) {
        this.reports = reports;
        this.auth = auth;
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> rejected(ResponseStatusException failure) {
        return ResponseEntity.status(failure.getStatusCode())
                .body(Map.of("message", Objects.requireNonNullElse(failure.getReason(), "操作失败")));
    }

    @ModelAttribute
    void noCache(HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
    }

    @GetMapping("/mine")
    List<ReportCenter.Item> mine(@RequestParam(defaultValue = "") String type,
                                 @RequestParam(defaultValue = "") String status,
                                 HttpServletRequest request) {
        return reports.mine(user(request), type, status);
    }

    @GetMapping("/mine/{id}")
    ReportCenter.Item detail(@PathVariable String id, HttpServletRequest request) {
        if (!id.matches("[0-9]{1,20}")) throw new ResponseStatusException(BAD_REQUEST, "无效的举报编号");
        return reports.detail(user(request), id);
    }

    private String user(HttpServletRequest request) {
        var account = auth.currentMember(request);
        if (account == null) throw new ResponseStatusException(UNAUTHORIZED, "请先登录");
        return account.uid();
    }
}
