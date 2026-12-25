package cn.edu.bilibili.home;

import java.lang.reflect.Proxy;
import java.sql.ResultSet;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Offline checks: no database connection or stored data changes. */
public class ReportOutcomeNoticeCheck {
    static final LocalDateTime TIME = LocalDateTime.of(2026, 12, 25, 8, 0);
    static void check(boolean value) { if (!value) throw new AssertionError(); }
    @SuppressWarnings("unchecked")
    static <T> T proxy(Class<T> type, java.lang.reflect.InvocationHandler handler) {
        return (T) Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type}, handler);
    }

    static class Fake implements JdbcClient {
        int type = 5, result = 3;
        LocalDateTime read = TIME.minusDays(1), hidden;
        final List<String> queries = new ArrayList<>();
        public StatementSpec sql(String sql) {
            check(sql.stripLeading().startsWith("SELECT"));
            queries.add(sql);
            Map<String, Object> params = new HashMap<>();
            return proxy(StatementSpec.class, (statement, method, args) -> {
                if (method.getName().equals("param")) { params.put((String) args[0], args[1]); return statement; }
                check(method.getName().equals("query"));
                boolean owned = sql.contains("CAST(MIN(r.ReportID)");
                if (owned) {
                    check(sql.contains("r.Status=1 AND h.HandleResult IS NOT NULL AND h.HandleTime IS NOT NULL"));
                    check(sql.contains("r.TargetType=0 AND h.HandleResult=2")
                            && sql.contains("r.TargetType IN (1,2,3) AND h.HandleResult=1")
                            && sql.contains("r.TargetType=5 AND h.HandleResult=3"));
                    check(sql.contains("WHEN 5 THEN r.TargetID") && sql.contains("WHEN 0 THEN v.UID"));
                    check(sql.contains("GROUP BY r.TargetType,r.TargetID,h.HandleResult,h.HandleReason,h.HandleTime"));
                }
                boolean mine = params.get("uid").equals("123");
                boolean sanction = result == (type == 0 ? 2 : type == 5 ? 3 : 1);
                boolean recent = !params.containsKey("since") || TIME.isAfter((LocalDateTime) params.get("since"));
                List<Object> rows = new ArrayList<>();
                if (args[0] instanceof Class<?> scalar) {
                    if (scalar == Boolean.class) rows.add(owned && mine && sanction && recent);
                    else if (scalar == Integer.class) rows.add(owned && mine && sanction && recent ? 1 : 0);
                    else if (scalar == LocalDateTime.class && mine && sanction) rows.add(TIME);
                    else check(scalar == LocalDateTime.class);
                } else if (owned && mine && sanction) {
                    Map<String, Object> values = Map.of("id", "91", "targetType", type, "targetId", "123",
                            "handleResult", result, "handleReason", "已核实", "handleTime", TIME);
                    ResultSet rs = proxy(ResultSet.class, (object, call, arguments) -> {
                        check(Set.of("getInt", "getString", "getObject").contains(call.getName()));
                        return values.get(arguments[0]);
                    });
                    rows.add(((RowMapper<?>) args[0]).mapRow(rs, 0));
                }
                return proxy(MappedQuerySpec.class, (query, call, arguments) -> switch (call.getName()) {
                    case "list" -> rows;
                    case "single" -> rows.get(0);
                    case "optional" -> rows.stream().findFirst();
                    default -> throw new AssertionError(call.getName());
                });
            });
        }
    }

    public static void main(String[] args) {
        Fake db = new Fake();
        MessageStateStore state = new MessageStateStore(db) {
            @Override synchronized LocalDateTime readUntil(String uid, String category) { return db.hidden; }
            @Override LocalDateTime readUntilOrRegistration(String uid, String category) { return db.read; }
        };
        ReportCenter center = new ReportCenter(db, state);
        check(center.communityVisible("123"));
        check(center.unread("123") == 1);
        check(TIME.equals(center.latestActivity("123")));
        check(center.latestTitle("123").equals("举报处理结果通知"));
        for (int type : new int[]{0, 1, 2, 3, 5}) {
            db.type = type;
            for (int result : new int[]{0, type == 0 ? 2 : type == 5 ? 3 : 1}) {
                db.result = result;
                var rows = center.notices("123");
                if (result == 0) {
                    check(rows.isEmpty());
                    check(!center.communityVisible("123"));
                    check(center.unread("123") == 0);
                    check(center.latestActivity("123") == null);
                    continue;
                }
                check(rows.size() == 1);
                var notice = rows.get(0);
                check(notice.type().equals("moderation") && notice.reportId() == null && notice.reason() == null);
                check(notice.content().contains("已核实") && notice.content().contains("123"));
                check(notice.content().contains("存在违规"));
                check(notice.sentAt().equals(TIME));
            }
        }
        check(center.notices("456").isEmpty());
        check(!center.communityVisible("456") && center.unread("456") == 0);
        db.read = TIME;
        check(center.unread("123") == 0);
        db.hidden = TIME;
        check(!center.communityVisible("123"));
        db.hidden = TIME.minusSeconds(1);
        check(center.communityVisible("123"));
        System.out.println("PASS: recipient notices, outcomes, privacy, unread counts, activity and hidden conversations (no database)");
    }
}
