package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;

/** Offline regression checks. No database connection, migration or stored data is used. */
public class AdminStatisticsScopeCheck {
    record Query(String sql, Map<String, ?> params) {}

    static class FakeDb extends NamedParameterJdbcTemplate {
        final List<Query> queries = new ArrayList<>();

        FakeDb() { super(new org.springframework.jdbc.core.JdbcTemplate()); }

        void capture(String sql, Map<String, ?> params) {
            check(sql.stripLeading().startsWith("SELECT"), "Unexpected non-read query");
            queries.add(new Query(sql, new LinkedHashMap<>(params)));
        }

        @Override public void query(String sql, Map<String, ?> params, RowCallbackHandler handler) {
            capture(sql, params);
        }
        @Override public <T> List<T> query(String sql, Map<String, ?> params, RowMapper<T> mapper) {
            capture(sql, params);
            return List.of();
        }
        @Override public Map<String, Object> queryForMap(String sql, Map<String, ?> params) {
            capture(sql, params);
            return Map.of();
        }
        @Override public List<Map<String, Object>> queryForList(String sql, Map<String, ?> params) {
            capture(sql, params);
            return List.of();
        }
        @Override public <T> T queryForObject(String sql, Map<String, ?> params, Class<T> type) {
            capture(sql, params);
            return type.cast(0L);
        }
        @Override public <T> T queryForObject(String sql, Map<String, ?> params, RowMapper<T> mapper) {
            capture(sql, params);
            var rs = (java.sql.ResultSet) java.lang.reflect.Proxy.newProxyInstance(
                    getClass().getClassLoader(), new Class<?>[]{java.sql.ResultSet.class},
                    (proxy, method, args) -> {
                        check(method.getName().equals("getLong"), "Unexpected result access");
                        return 0L;
                    });
            try { return mapper.mapRow(rs, 0); }
            catch (java.sql.SQLException error) { throw new AssertionError(error); }
        }
    }

    static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    static void verify(String uid, boolean superUser, Set<Long> categories, String group, boolean singleDay) {
        var db = new FakeDb();
        var access = new AdminAccess(null) {
            @Override String current(HttpServletRequest request) { return uid; }
            @Override boolean superUser(Object id) {
                check(uid.equals(id), "Role lookup must use the session UID");
                return superUser;
            }
            @Override Set<Long> categories(Object id) {
                check(!superUser && uid.equals(id), "Category lookup must use the ordinary administrator");
                return categories;
            }
        };
        var controller = new AdminStatisticsController(access, db);
        var today = LocalDate.now(ZoneId.of("Asia/Shanghai"));
        var dashboard = controller.dashboard(null, singleDay ? today : today.minusDays(6), today, group).getBody();
        check(dashboard != null, "Dashboard missing");
        check(Boolean.valueOf(!superUser).equals(dashboard.insights().get("personal")), "Wrong dashboard scope label");
        check(dashboard.totals().values().stream().allMatch(value -> value == 0), "Empty scope must show zero totals");
        @SuppressWarnings("unchecked")
        var live = (Map<String, Object>) controller.live(null).getBody();
        check(live != null && Boolean.valueOf(!superUser).equals(live.get("personal")), "Wrong live scope label");

        int auditQueries = 0, reportQueries = 0;
        for (var query : db.queries) {
            String sql = query.sql();
            boolean audit = sql.contains("FROM audittable");
            boolean report = sql.contains("FROM reporttable") || sql.contains("JOIN reporttable");
            if (!audit && !report) {
                check(!sql.contains(":adminUid"), "Platform analytics must retain their existing scope");
                continue;
            }
            if (audit) auditQueries++;
            if (report) reportQueries++;
            if (superUser) {
                check(!sql.contains(":adminUid") && !sql.contains(":adminCategories"), "Super administrator must see all moderation records");
                check(!query.params().containsKey("adminUid"), "Super administrator must not receive an ownership filter");
                continue;
            }
            check(uid.equals(query.params().get("adminUid")), "Ownership filter must bind the session UID");
            if (audit) {
                check(sql.contains("a.ReviewerUID=:adminUid AND (a.TargetType<>1 OR "), "Audit ownership/category filter missing");
            }
            if (report) {
                check(sql.contains("owned.ReportID=r.ReportID AND owned.HandlerUID=:adminUid"), "Report ownership filter missing");
                check(sql.contains("AND (r.TargetType<>0 OR "), "Video report category filter missing");
            }
            if (categories.isEmpty()) {
                check(sql.contains("OR 1=0)"), "No category grants must exclude video tasks");
                check(!sql.contains(":adminCategories"), "Empty grants must not produce an empty IN clause");
            } else {
                check(categories.equals(query.params().get("adminCategories")), "Wrong category grants");
                if (audit) check(sql.contains("v.CategoryID IN (:adminCategories)"), "Video audit category missing");
                if (report) check(sql.contains("scopedVideo.CategoryID IN (:adminCategories)"), "Video report category missing");
            }
        }
        check(auditQueries == 3, "Activity, audit efficiency and live audits must all be checked");
        check(reportQueries == 3, "Activity, handling efficiency and live reports must all be checked");
    }

    public static void main(String[] args) {
        for (String group : List.of("day", "week", "month")) {
            for (boolean singleDay : List.of(false, true)) {
                verify("101", false, Set.of(2L, 4L), group, singleDay);
                verify("202", false, Set.of(7L), group, singleDay);
                verify("303", false, Set.of(), group, singleDay);
                verify("1", true, Set.of(), group, singleDay);
            }
        }
        System.out.println("PASS: 24 offline statistics scope cases (session ownership, category grants, empty grants, super administrator, daily/weekly/monthly and single-day ranges).");
    }
}
