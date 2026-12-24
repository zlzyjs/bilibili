package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ThreadLocalRandom;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.FORBIDDEN;
import static org.springframework.http.HttpStatus.UNAUTHORIZED;

@RestController
@RequestMapping("/api/wallet")
class WalletController {
    private static final BigDecimal MAX_PURCHASE = new BigDecimal("5000");
    private final AuthController auth;
    private final JdbcClient jdbc;

    WalletController(AuthController auth, JdbcClient jdbc) {
        this.auth = auth;
        this.jdbc = jdbc;
    }

    @ModelAttribute
    void noCache(HttpServletResponse response) {
        response.setHeader("Cache-Control", "private, no-store");
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> handleStatus(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode()).body(Map.of("message", ex.getReason()));
    }

    @ExceptionHandler(DataAccessException.class)
    ResponseEntity<Map<String, String>> handleData(DataAccessException ex) {
        Throwable root = ex.getMostSpecificCause();
        return ResponseEntity.status(BAD_REQUEST)
                .body(Map.of("message", "数据库操作失败：" + root.getMessage()));
    }

    @GetMapping("/purchases")
    List<PurchaseRow> purchases(@RequestParam(required = false) String from,
                                @RequestParam(required = false) String to,
                                HttpServletRequest request) {
        String uid = member(request, false).uid();
        StringBuilder sql = new StringBuilder("""
                SELECT OrderNo, PaymentAmount, BCoinAmount, PaymentChannel, OrderStatus, PurchaseTime
                FROM bcoinpurchasetable
                WHERE UID = CAST(:uid AS UNSIGNED)
                """);
        applyDateRange(sql, from, to, "PurchaseTime");
        sql.append(" ORDER BY PurchaseTime DESC, OrderNo DESC LIMIT 200");
        return jdbc.sql(sql.toString())
                .param("uid", uid)
                .param("from", dateOrNull(from))
                .param("to", dateOrNull(to))
                .query((rs, n) -> {
                    var ts = rs.getTimestamp("PurchaseTime");
                    return new PurchaseRow(
                            rs.getString("OrderNo"),
                            rs.getBigDecimal("PaymentAmount"),
                            rs.getBigDecimal("BCoinAmount"),
                            rs.getString("PaymentChannel"),
                            rs.getInt("OrderStatus"),
                            ts == null ? null : ts.toLocalDateTime());
                }).list();
    }

    @GetMapping("/consumptions")
    List<ConsumptionRow> consumptions(@RequestParam(required = false) String from,
                                     @RequestParam(required = false) String to,
                                     HttpServletRequest request) {
        String uid = member(request, false).uid();
        StringBuilder sql = new StringBuilder("""
                SELECT OrderNo, ProductName, PaymentAmount, BCoinAmount, OrderStatus, ConsumptionTime
                FROM bcoinconsumptiontable
                WHERE UID = CAST(:uid AS UNSIGNED)
                """);
        applyDateRange(sql, from, to, "ConsumptionTime");
        sql.append(" ORDER BY ConsumptionTime DESC, OrderNo DESC LIMIT 200");
        return jdbc.sql(sql.toString())
                .param("uid", uid)
                .param("from", dateOrNull(from))
                .param("to", dateOrNull(to))
                .query((rs, n) -> {
                    var ts = rs.getTimestamp("ConsumptionTime");
                    return new ConsumptionRow(
                            rs.getString("OrderNo"),
                            rs.getString("ProductName"),
                            rs.getBigDecimal("PaymentAmount"),
                            rs.getBigDecimal("BCoinAmount"),
                            rs.getInt("OrderStatus"),
                            ts == null ? null : ts.toLocalDateTime());
                }).list();
    }

    @PostMapping("/purchases")
    @Transactional(isolation = Isolation.READ_COMMITTED)
    PurchaseResult purchase(@RequestBody(required = false) PurchaseInput input, HttpServletRequest request) {
        AuthController.Member member = member(request, true);
        if (!"Lv2".equals(member.level())) {
            throw new ResponseStatusException(FORBIDDEN, "Lv2 账号才可购买B币");
        }
        if (input == null || !Boolean.TRUE.equals(input.validated())) {
            throw new ResponseStatusException(BAD_REQUEST, "页面版本已更新，请按 Ctrl+F5 刷新后重试");
        }
        BigDecimal raw = input.amount();
        if (raw == null || raw.stripTrailingZeros().scale() > 0
                || raw.compareTo(BigDecimal.ONE) < 0 || raw.compareTo(MAX_PURCHASE) > 0) {
            throw new ResponseStatusException(BAD_REQUEST, "只能输入1到5000的整数");
        }
        BigDecimal amount = raw.setScale(2, RoundingMode.HALF_UP);
        String channel = "模拟支付";
        String orderNo = orderNo("BP");
        jdbc.sql("""
                INSERT INTO bcoinpurchasetable
                    (OrderNo, UID, PaymentAmount, BCoinAmount, PaymentChannel, OrderStatus)
                VALUES (:orderNo, :uid, :amount, :amount, :channel, 0)
                """)
                .param("orderNo", orderNo)
                .param("uid", member.uid())
                .param("amount", amount)
                .param("channel", channel)
                .update();
        return new PurchaseResult(orderNo, bcoins(member.uid()));
    }

    private void applyDateRange(StringBuilder sql, String from, String to, String column) {
        if (dateOrNull(from) != null) sql.append(" AND DATE(").append(column).append(") >= :from");
        if (dateOrNull(to) != null) sql.append(" AND DATE(").append(column).append(") <= :to");
    }

    private String dateOrNull(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalDate.parse(value.trim()).format(DateTimeFormatter.ISO_LOCAL_DATE);
        } catch (Exception ex) {
            throw new ResponseStatusException(BAD_REQUEST, "日期格式不正确");
        }
    }

    private BigDecimal bcoins(String uid) {
        return jdbc.sql("""
                SELECT (SELECT COALESCE(SUM(p.BCoinAmount), 0) FROM bcoinpurchasetable p
                        WHERE p.UID = CAST(:uid AS UNSIGNED) AND p.OrderStatus = 0)
                     - (SELECT COALESCE(SUM(c.BCoinAmount), 0) FROM bcoinconsumptiontable c
                        WHERE c.UID = CAST(:uid AS UNSIGNED) AND c.OrderStatus = 0)
                """).param("uid", uid).query(BigDecimal.class).single();
    }

    private AuthController.Member member(HttpServletRequest request, boolean write) {
        AuthController.Member member = auth.currentMember(request);
        if (member == null) throw new ResponseStatusException(UNAUTHORIZED, "请先登录");
        if (write && !auth.validCsrf(request)) {
            throw new ResponseStatusException(FORBIDDEN, "页面会话已失效，请重试");
        }
        return member;
    }

    private static String orderNo(String prefix) {
        return prefix + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss"))
                + String.format("%06d", ThreadLocalRandom.current().nextInt(1_000_000));
    }

    record PurchaseRow(String orderNo, BigDecimal paymentAmount, BigDecimal bcoinAmount,
                       String channel, Integer status, LocalDateTime purchaseTime) {}

    record ConsumptionRow(String orderNo, String productName, BigDecimal paymentAmount,
                          BigDecimal bcoinAmount, Integer status, LocalDateTime consumptionTime) {}

    record PurchaseInput(BigDecimal amount, Boolean validated) {}

    record PurchaseResult(String orderNo, BigDecimal bcoins) {}
}
