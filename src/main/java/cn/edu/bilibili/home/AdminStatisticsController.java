package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import static java.time.DayOfWeek.MONDAY;
import static org.springframework.format.annotation.DateTimeFormat.ISO.DATE;

@RestController
class AdminStatisticsController {
    private static final String PUBLIC_VIDEO = "v.VideoStatus='published' AND v.VisibleStatus='public'";
    private static final String REPORT_TARGETS = "r.TargetType IN (0,1,2,3,5)";
    private static final List<String> METRICS = List.of("registrations", "publications", "plays",
            "videoApproved", "videoReturned", "profileApproved", "profileReturned", "reportsNew", "reportsHandled");
    private final AdminAccess access;
    private final NamedParameterJdbcTemplate db;

    AdminStatisticsController(AdminAccess access, NamedParameterJdbcTemplate db) {
        this.access = access;
        this.db = db;
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> error(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).cacheControl(CacheControl.noStore())
                .body(Map.of("message", error.getReason()));
    }

    @GetMapping("/api/admin/statistics/dashboard")
    ResponseEntity<Dashboard> dashboard(HttpServletRequest request,
            @RequestParam @DateTimeFormat(iso = DATE) LocalDate start,
            @RequestParam @DateTimeFormat(iso = DATE) LocalDate end,
            @RequestParam(defaultValue = "day") String group) {
        String uid = access.current(request);
        var params = range(start, end);
        var scope = moderationScope(uid, AdminAccess.requestedOperator(request), params);
        var now = java.time.LocalDateTime.now(ZoneId.of("Asia/Shanghai"));
        params.put("now", now);
        params.put("cutoff", end.equals(now.toLocalDate()) ? now : params.get("end"));
        if (!List.of("day", "week", "month").contains(group)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请选择有效的统计粒度");
        }
        Map<LocalDate, Period> periods = new LinkedHashMap<>();
        for (LocalDate day = start; !day.isAfter(end); day = day.plusDays(1)) {
            LocalDate key = periodStart(day, group);
            periods.computeIfAbsent(key, ignored -> new Period(key, new LinkedHashMap<>()));
        }
        periods.values().forEach(period -> METRICS.forEach(metric -> period.metrics().put(metric, 0L)));
        Map<String, Long> totals = new LinkedHashMap<>();
        METRICS.forEach(metric -> totals.put(metric, 0L));

        boolean singleDay = start.equals(end);
        List<GrowthHour> growthHours = new java.util.ArrayList<>();
        if (singleDay) {
            int lastHour = start.equals(now.toLocalDate()) ? now.getHour() : 23;
            for (int hour = 0; hour <= lastHour; hour++) {
                var counts = new LinkedHashMap<String, Long>();
                counts.put("registrations", 0L);
                counts.put("publications", 0L);
                counts.put("plays", 0L);
                growthHours.add(new GrowthHour(hour, counts));
            }
        }
        String activity = aggregate("'registrations'", "RegistrationTime", "usertable", "1 = 1", singleDay)
                + " UNION ALL " + aggregate("'publications'", "v.UploadTime", "videotable v", PUBLIC_VIDEO, singleDay)
                + " UNION ALL " + aggregate("'plays'", "CountTime", "videoplaysessiontable", "1 = 1", singleDay)
                + " UNION ALL " + daily("CASE WHEN TargetType=1 THEN IF(AuditStatus=1,'videoApproved','videoReturned') "
                        + "ELSE IF(AuditStatus=1,'profileApproved','profileReturned') END", "AuditTime", "(" + AUDITS + scope.audit() + ") tasks",
                        "TargetType IN (0,1) AND AuditStatus IN (1,2)")
                + " UNION ALL " + daily("'reportsNew'", "r.ReportTime", "reporttable r", REPORT_TARGETS + scope.report())
                + " UNION ALL " + daily("'reportsHandled'", "h.HandleTime",
                        "reporthandletable h JOIN reporttable r USING (ReportID)", REPORT_TARGETS + " AND r.Status=1" + scope.report());
        db.query(activity, params, rs -> {
            LocalDate day = rs.getDate("activityDate").toLocalDate();
            LocalDate key = periodStart(day, group);
            String metric = rs.getString("metric");
            long count = rs.getLong("amount");
            int hour = rs.getInt("activityHour");
            if (hour >= 0 && hour < growthHours.size()) {
                growthHours.get(hour).metrics().put(metric, count);
            }
            periods.get(key).metrics().merge(metric, count, Long::sum);
            totals.merge(metric, count, Long::sum);
        });

        var popular = db.query("""
                SELECT CAST(v.VideoID AS CHAR) videoId, v.VideoTitle, u.Name, c.CategoryName, p.amount
                FROM (
                    SELECT VideoID, COUNT(*) amount FROM videoplaysessiontable
                    WHERE CountTime >= :start AND CountTime < :end GROUP BY VideoID
                ) p
                JOIN videotable v USING (VideoID)
                LEFT JOIN usertable u ON u.UID=v.UID
                LEFT JOIN videocategorytable c ON c.CategoryID=v.CategoryID
                WHERE %s ORDER BY p.amount DESC, v.VideoID ASC LIMIT 10
                """.formatted(PUBLIC_VIDEO), params,
                (rs, row) -> new PopularVideo(rs.getString("videoId"), rs.getString("VideoTitle"),
                        rs.getString("Name"), rs.getString("CategoryName"), rs.getLong("amount")));
        long days = ChronoUnit.DAYS.between(start, end) + 1;
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new Dashboard(insights(params, days, group, scope), totals, List.copyOf(periods.values()), growthHours, popular, audience(params, days), videoTags(params)));
    }


    static final String OVERDUE_CUTOFF = "(CURRENT_TIMESTAMP - INTERVAL 24 HOUR)";
    private static final String AUDITS = """
            SELECT a.TargetType, a.AuditStatus, a.AuditTime, COALESCE(v.SubmitTime, u.SubmitTime) submitted
            FROM audittable a
            LEFT JOIN videopendingaudittable v ON a.TargetType=1 AND a.TargetID=v.PendingAuditID
            LEFT JOIN userprofileaudittable u ON a.TargetType=0 AND a.TargetID=u.UserProfileAuditID
            """;

    // The session determines ownership; request parameters cannot select another administrator.
    private ModerationScope moderationScope(String uid, String operator, Map<String, Object> params) {
        String owner = access.recordOwner(uid, operator);
        if (owner.isEmpty()) return new ModerationScope("", "", false, "");
        params.put("adminUid", owner);
        if (access.superUser(uid)) return new ModerationScope(
                " WHERE a.ReviewerUID=:adminUid",
                " AND EXISTS (SELECT 1 FROM reporthandletable owned WHERE owned.ReportID=r.ReportID"
                        + " AND owned.HandlerUID=:adminUid)", false, owner);
        var categories = access.categories(uid);
        String auditCategory = "1=0";
        String reportCategory = "1=0";
        if (!categories.isEmpty()) {
            params.put("adminCategories", categories);
            auditCategory = "v.CategoryID IN (:adminCategories)";
            reportCategory = "EXISTS (SELECT 1 FROM videotable scopedVideo WHERE scopedVideo.VideoID=r.TargetID"
                    + " AND scopedVideo.CategoryID IN (:adminCategories))";
        }
        return new ModerationScope(
                " WHERE a.ReviewerUID=:adminUid AND (a.TargetType<>1 OR " + auditCategory + ")",
                " AND EXISTS (SELECT 1 FROM reporthandletable owned WHERE owned.ReportID=r.ReportID"
                        + " AND owned.HandlerUID=:adminUid) AND (r.TargetType<>0 OR " + reportCategory + ")", true, "");
    }

    private record ModerationScope(String audit, String report, boolean personal, String operator) {}

    @GetMapping("/api/admin/statistics/live")
    ResponseEntity<?> live(HttpServletRequest request) {
        String uid = access.current(request);
        Map<String, Object> params = new LinkedHashMap<>();
        var scope = moderationScope(uid, AdminAccess.requestedOperator(request), params);
        var pending = db.queryForObject("""
                SELECT COUNT(CASE WHEN TargetType=1 THEN 1 END) videos,
                       COUNT(CASE WHEN TargetType=0 THEN 1 END) profiles,
                       COUNT(CASE WHEN TargetType=1 AND submitted < %s THEN 1 END) overdueVideos,
                       COUNT(CASE WHEN TargetType=0 AND submitted < %s THEN 1 END) overdueProfiles
                FROM (%s) tasks WHERE AuditStatus=0
                """.formatted(OVERDUE_CUTOFF, OVERDUE_CUTOFF, AUDITS + scope.audit()), params,
                (rs, row) -> new PendingAudits(rs.getLong("videos"), rs.getLong("profiles"),
                        rs.getLong("overdueVideos"), rs.getLong("overdueProfiles")));
        // Match the list: lifetime reports in the selected scope determine urgency; only open reports add workload.
        var reports = db.query("""
                SELECT TargetType, SUM(waiting) amount, SUM(overdue) overdueCount,
                       SUM(IF(total>100,waiting,0)) urgentReports,
                       SUM(total>100) urgentObjects
                FROM (
                    SELECT r.TargetType,r.TargetID,COUNT(*) total,
                           SUM(r.Status=0) waiting,
                           SUM(IF(r.Status=0 AND r.ReportTime < %s,1,0)) overdue
                    FROM reporttable r WHERE %s
                    GROUP BY r.TargetType,r.TargetID HAVING SUM(r.Status=0)>0
                ) queue
                GROUP BY TargetType ORDER BY TargetType
                """.formatted(OVERDUE_CUTOFF, REPORT_TARGETS + scope.report()), params,
                (rs, row) -> new PendingReport(rs.getInt("TargetType"), rs.getLong("amount"),
                        rs.getLong("urgentReports"), rs.getLong("urgentObjects"), rs.getLong("overdueCount")));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("pending", pending, "reports", reports, "personal", scope.personal(), "operator", scope.operator()));
    }

    // Keep all selectable event sources server-side. Only surviving records are counted.
    private static final Map<String, String> EVENTS = Map.of(
            "likes", "SELECT LikeTargetID VideoID, LikeTime happened, 1 weightValue FROM liketable WHERE LikeTargetType=0",
            "coins", "SELECT VideoID, ChangeTime, -CoinChange FROM coinrecordtable WHERE CoinChange<0 AND VideoID IS NOT NULL",
            "favorites", "SELECT VideoID, CollectTime, 1 FROM collectvideotable",
            "shares", "SELECT VideoID, ForwardTime, 1 FROM forwardtable",
            "comments", "SELECT VideoID, CommentTime, 1 FROM commenttable WHERE CommentStatus='active'",
            "danmaku", "SELECT VideoID, SendTime, 1 FROM danmakutable WHERE DanmakuStatus='active'");

    @GetMapping("/api/admin/statistics/ranking")
    ResponseEntity<?> ranking(HttpServletRequest request, @RequestParam @DateTimeFormat(iso = DATE) LocalDate start,
            @RequestParam @DateTimeFormat(iso = DATE) LocalDate end, @RequestParam String metric) {
        access.current(request);
        if (!EVENTS.containsKey(metric)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "无效的排行指标");
        var rows = db.query("""
                WITH events(VideoID,happened,amount) AS (%s)
                SELECT CAST(v.VideoID AS CHAR) videoId, v.VideoTitle, u.Name, c.CategoryName, SUM(e.amount) amount
                FROM events e JOIN videotable v USING(VideoID)
                LEFT JOIN usertable u ON u.UID=v.UID LEFT JOIN videocategorytable c ON c.CategoryID=v.CategoryID
                WHERE e.happened >= :start AND e.happened < :end AND %s
                GROUP BY v.VideoID,v.VideoTitle,u.Name,c.CategoryName ORDER BY amount DESC,v.VideoID LIMIT 10
                """.formatted(EVENTS.get(metric), PUBLIC_VIDEO), range(start,end),
                (rs, i) -> new PopularVideo(rs.getString(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getLong(5)));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(rows);
    }

    private Map<String,Object> insights(Map<String,Object> params, long days, String group, ModerationScope scope) {
        var result = new LinkedHashMap<String,Object>();
        result.put("personal", scope.personal());
        result.put("operator", scope.operator());
        var start = (java.time.LocalDateTime) params.get("start");
        var cutoff = (java.time.LocalDateTime) params.get("cutoff");
        params.put("previous", start.minusDays(days));
        params.put("previousEnd", cutoff.minusDays(days));
        params.put("week", ((LocalDate) params.get("endDate")).minusDays(6).atStartOfDay());
        params.put("month", ((LocalDate) params.get("endDate")).minusDays(29).atStartOfDay());
        result.put("summary", db.queryForMap("""
                SELECT (SELECT COUNT(*) FROM usertable) users,
                  (SELECT COUNT(*) FROM videotable v WHERE %1$s) videos,
                  (SELECT COUNT(DISTINCT UID) FROM videotable v WHERE %1$s) creators,
                  (SELECT COUNT(CountTime) FROM videoplaysessiontable) allPlays,
                  (SELECT COUNT(*) FROM usertable WHERE RegistrationTime >= :previous AND RegistrationTime < :previousEnd) registrations,
                  (SELECT COUNT(*) FROM videotable v WHERE %1$s AND UploadTime >= :previous AND UploadTime < :previousEnd) publications,
                  (SELECT COUNT(*) FROM videoplaysessiontable WHERE CountTime >= :previous AND CountTime < :previousEnd) plays,
                  (SELECT COUNT(DISTINCT p.UID) FROM videoplaysessiontable p JOIN usertable u USING(UID)
                    WHERE CountTime >= :previous AND CountTime < :previousEnd AND RegistrationTime < :previousEnd) viewers,
                  (SELECT COUNT(DISTINCT p.UID) FROM videoplaysessiontable p JOIN usertable u USING(UID)
                    WHERE CountTime >= :start AND CountTime < :end AND RegistrationTime >= :start AND RegistrationTime < :end) fresh,
                  COUNT(DISTINCT CASE WHEN CountTime >= :endDate THEN p.UID END) dau,
                  COUNT(DISTINCT CASE WHEN CountTime >= :week THEN p.UID END) wau, COUNT(DISTINCT p.UID) mau
                FROM videoplaysessiontable p JOIN usertable u USING(UID) WHERE CountTime >= :month AND CountTime < :end
                """.formatted(PUBLIC_VIDEO), params));
        result.put("audit", db.queryForMap("""
                SELECT COUNT(CASE WHEN submitted >= :start AND submitted < :end THEN 1 END) incoming,
                  AVG(CASE WHEN AuditTime >= :start AND AuditTime < :end AND AuditTime >= submitted
                      THEN TIMESTAMPDIFF(SECOND,submitted,AuditTime) END) secondsAvg
                FROM (%s) tasks
                """.formatted(AUDITS + scope.audit()), params));
        result.put("handling", db.queryForMap("""
                SELECT AVG(TIMESTAMPDIFF(SECOND,r.ReportTime,h.HandleTime)) secondsAvg,
                    COUNT(CASE WHEN h.HandleResult IN (1,2,3) THEN 1 END) actionsTaken
                FROM reporthandletable h JOIN reporttable r USING(ReportID)
                WHERE r.Status=1 AND h.HandleTime >= :start AND h.HandleTime < :end AND %s
                """.formatted(REPORT_TARGETS + scope.report()),params));
        String bucket = switch (group) {
            case "month" -> "DATE_SUB(DATE(CountTime), INTERVAL (DAYOFMONTH(CountTime)-1) DAY)";
            case "week" -> "DATE_SUB(DATE(CountTime), INTERVAL WEEKDAY(CountTime) DAY)";
            default -> "DATE(CountTime)";
        };
        result.put("active", db.queryForList("SELECT CAST(" + bucket + " AS CHAR) " + """
                 AS bucket, COUNT(DISTINCT p.UID) viewers FROM videoplaysessiontable p JOIN usertable u USING(UID)
                WHERE CountTime >= :start AND CountTime < :end GROUP BY bucket ORDER BY bucket
                """, params));
        result.put("heat", db.queryForList("""
                SELECT WEEKDAY(d) weekdayIndex, h, SUM(n) viewers FROM (
                  SELECT DATE(CountTime) d,HOUR(CountTime) h,COUNT(DISTINCT p.UID) n
                  FROM videoplaysessiontable p JOIN usertable u USING(UID)
                  WHERE CountTime >= :start AND CountTime < :end GROUP BY d,h
                ) hourly GROUP BY WEEKDAY(d),h
                """, params));
        String events = EVENTS.entrySet().stream().map(entry -> "SELECT '" + entry.getKey()
                + "' kind, happened, amount FROM (" + entry.getValue() + ") e(id,happened,amount)")
                .collect(java.util.stream.Collectors.joining(" UNION ALL "));
        result.put("interactions", db.queryForList("""
                SELECT kind, CAST(DATE(happened) AS CHAR) eventDay, SUM(CASE WHEN happened >= :start THEN amount ELSE 0 END) amount,
                  SUM(CASE WHEN happened < :previousEnd THEN amount ELSE 0 END) prior
                FROM (%s) events WHERE happened >= :previous AND happened < :end GROUP BY kind,eventDay
                """.formatted(events), params));
        String top = """
                SELECT %s label, COUNT(*) amount FROM videoplaysessiontable p JOIN videotable v USING(VideoID)
                %s WHERE p.CountTime >= :start AND p.CountTime < :end AND %s
                GROUP BY %s ORDER BY amount DESC,label LIMIT 10
                """;
        result.put("categories", db.queryForList(top.formatted("c.CategoryName",
                "JOIN videocategorytable c USING(CategoryID)", PUBLIC_VIDEO,"c.CategoryID,c.CategoryName"),params));
        result.put("authors", db.queryForList(top.formatted("u.Name",
                "JOIN usertable u ON u.UID=v.UID", PUBLIC_VIDEO,"u.UID,u.Name"),params));
        result.put("retention", db.queryForList("""
                SELECT n, COUNT(DISTINCT u.UID) eligible, COUNT(DISTINCT p.UID) returnedUsers
                FROM usertable u CROSS JOIN (SELECT 1 n UNION ALL SELECT 7 UNION ALL SELECT 30) horizon
                LEFT JOIN videoplaysessiontable p ON p.UID=u.UID AND p.CountTime >= DATE(u.RegistrationTime)+INTERVAL n DAY
                     AND p.CountTime < DATE(u.RegistrationTime)+INTERVAL (n+1) DAY
                WHERE u.RegistrationTime >= :start AND u.RegistrationTime < :end
                  AND DATE(u.RegistrationTime)+INTERVAL (n+1) DAY <= :now GROUP BY n
                """,params));
        return result;
    }

    private Audience audience(Map<String, Object> params, long days) {
        var viewers = db.query("""
                SELECT u.Gender,
                    CASE WHEN u.Birthday IS NULL OR u.Birthday >= :end THEN 'unknown'
                         WHEN TIMESTAMPDIFF(YEAR, u.Birthday, :endDate) < 16 THEN 'under16'
                         WHEN TIMESTAMPDIFF(YEAR, u.Birthday, :endDate) < 26 THEN '16to25'
                         WHEN TIMESTAMPDIFF(YEAR, u.Birthday, :endDate) < 41 THEN '26to40'
                         ELSE 'over40' END AS ageBand,
                    COUNT(*) amount
                FROM (SELECT DISTINCT UID FROM videoplaysessiontable WHERE CountTime >= :start AND CountTime < :end) p
                JOIN usertable u USING (UID) WHERE u.RegistrationTime < :end
                GROUP BY u.Gender, ageBand
                """, params, (rs, row) -> new ViewerGroup(rs.getInt("Gender"), rs.getString("ageBand"), rs.getLong("amount")));
        var hours = db.query("""
                SELECT hourOfDay, SUM(viewerCount) viewerDays
                FROM (
                    SELECT HOUR(p.CountTime) hourOfDay, COUNT(DISTINCT p.UID) viewerCount
                    FROM videoplaysessiontable p JOIN usertable u USING (UID)
                    WHERE p.CountTime >= :start AND p.CountTime < :end
                    GROUP BY DATE(p.CountTime), HOUR(p.CountTime)
                ) dailyHours
                GROUP BY hourOfDay ORDER BY hourOfDay
                """, params, (rs, row) -> new ViewingHour(rs.getInt("hourOfDay"), rs.getLong("viewerDays") / (double) days));
        Map<Integer, Long> gender = new LinkedHashMap<>();
        Map<String, Long> age = new LinkedHashMap<>();
        long total = 0;
        for (var viewer : viewers) {
            gender.merge(viewer.gender(), viewer.count(), Long::sum);
            age.merge(viewer.age(), viewer.count(), Long::sum);
            total += viewer.count();
        }
        long platformUsers = db.queryForObject("SELECT COUNT(*) FROM usertable WHERE RegistrationTime < :end", params, Long.class);
        return new Audience(platformUsers, total, gender, age, hours);
    }

    private List<VideoTag> videoTags(Map<String, Object> params) {
        return db.query("""
                SELECT t.TagName, COUNT(*) publications
                FROM videotable v JOIN videotagtable vt USING (VideoID) JOIN tagtable t USING (TagID)
                WHERE v.UploadTime >= :start AND v.UploadTime < :end AND %s
                GROUP BY t.TagID, t.TagName ORDER BY publications DESC, t.TagID LIMIT 10
                """.formatted(PUBLIC_VIDEO), params,
                (rs, row) -> new VideoTag(rs.getString("TagName"), rs.getLong("publications")));
    }

    private static Map<String, Object> range(LocalDate start, LocalDate end) {
        LocalDate today = LocalDate.now(ZoneId.of("Asia/Shanghai"));
        if (start.getYear() < 1000 || start.isAfter(end) || end.isAfter(today) || ChronoUnit.DAYS.between(start, end) >= 366) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请选择不超过 366 天且截至今天的日期范围");
        }
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("start", start.atStartOfDay());
        params.put("end", end.plusDays(1).atStartOfDay());
        params.put("endDate", end);
        return params;
    }

    private static String daily(String metric, String time, String source, String conditions) {
        return aggregate(metric, time, source, conditions, false);
    }

    private static String aggregate(String metric, String time, String source, String conditions, boolean hourly) {
        String hour = hourly ? "HOUR(" + time + ")" : "-1";
        return "SELECT " + metric + " AS metric, DATE(" + time + ") AS activityDate, "
                + hour + " AS activityHour, COUNT(*) AS amount FROM "
                + source + " WHERE " + time + " >= :start AND " + time + " < :end AND " + conditions
                + " GROUP BY activityDate, activityHour, metric";
    }

    private static LocalDate periodStart(LocalDate day, String group) {
        return switch (group) {
            case "week" -> day.with(TemporalAdjusters.previousOrSame(MONDAY));
            case "month" -> day.withDayOfMonth(1);
            default -> day;
        };
    }

    record Dashboard(Map<String, Object> insights, Map<String, Long> totals,
                     List<Period> periods, List<GrowthHour> growthHours, List<PopularVideo> popular, Audience audience, List<VideoTag> tags) {}
    record GrowthHour(int hour, Map<String, Long> metrics) {}
    record PendingAudits(long videos, long profiles, long overdueVideos, long overdueProfiles) {}
    record PendingReport(int type, long count, long urgentReports, long urgentObjects, long overdue) {}
    record Period(LocalDate date, Map<String, Long> metrics) {}
    record PopularVideo(String id, String title, String author, String category, long plays) {}
    record Audience(long platformUsers, long viewers, Map<Integer, Long> gender, Map<String, Long> age, List<ViewingHour> hours) {}
    record ViewingHour(int hour, double averageViewers) {}
    record ViewerGroup(int gender, String age, long count) {}
    record VideoTag(String name, long publications) {}
}
