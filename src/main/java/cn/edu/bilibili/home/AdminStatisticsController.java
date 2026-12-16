package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDate;
import java.time.ZonedDateTime;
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
        access.current(request);
        var params = range(start, end);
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
            var now = ZonedDateTime.now(ZoneId.of("Asia/Shanghai"));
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
                        + "ELSE IF(AuditStatus=1,'profileApproved','profileReturned') END", "AuditTime", "audittable",
                        "TargetType IN (0,1) AND AuditStatus IN (1,2)")
                + " UNION ALL " + daily("'reportsNew'", "r.ReportTime", "reporttable r", REPORT_TARGETS)
                + " UNION ALL " + daily("'reportsHandled'", "h.HandleTime",
                        "reporthandletable h JOIN reporttable r USING (ReportID)", REPORT_TARGETS + " AND r.Status=1");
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

        var pending = db.queryForObject("""
                SELECT COUNT(CASE WHEN TargetType=1 THEN 1 END) videos,
                       COUNT(CASE WHEN TargetType=0 THEN 1 END) profiles
                FROM audittable WHERE AuditStatus=0
                """, Map.of(), (rs, row) -> new PendingAudits(rs.getLong("videos"), rs.getLong("profiles")));
        var reports = db.query("""
                SELECT r.TargetType, COUNT(*) amount FROM reporttable r
                WHERE r.Status=0 AND %s GROUP BY r.TargetType
                """.formatted(REPORT_TARGETS), Map.of(),
                (rs, row) -> new PendingReport(rs.getInt("TargetType"), rs.getLong("amount")));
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
                .body(new Dashboard(pending, reports, totals, List.copyOf(periods.values()), growthHours, popular, audience(params, days), videoTags(params)));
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
                JOIN usertable u USING (UID)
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
        long platformUsers = db.getJdbcOperations().queryForObject("SELECT COUNT(*) FROM usertable", Long.class);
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

    record Dashboard(PendingAudits pending, List<PendingReport> reports, Map<String, Long> totals,
                     List<Period> periods, List<GrowthHour> growthHours, List<PopularVideo> popular, Audience audience, List<VideoTag> tags) {}
    record GrowthHour(int hour, Map<String, Long> metrics) {}
    record PendingAudits(long videos, long profiles) {}
    record PendingReport(int type, long count) {}
    record Period(LocalDate date, Map<String, Long> metrics) {}
    record PopularVideo(String id, String title, String author, String category, long plays) {}
    record Audience(long platformUsers, long viewers, Map<Integer, Long> gender, Map<String, Long> age, List<ViewingHour> hours) {}
    record ViewingHour(int hour, double averageViewers) {}
    record ViewerGroup(int gender, String age, long count) {}
    record VideoTag(String name, long publications) {}
}
