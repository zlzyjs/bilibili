package cn.edu.bilibili.home;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.BAD_REQUEST;
import static org.springframework.http.HttpStatus.NOT_FOUND;

@Service
class ReportCenter {
    // Only sanctions notify the reported object's owner; retained objects have no notice.
    // Group reports closed together into one notice.
    private static final String OWNED_DECISIONS = """
            SELECT CAST(MIN(r.ReportID) AS CHAR) AS id,r.TargetType AS targetType,
                   CAST(r.TargetID AS CHAR) AS targetId,h.HandleResult AS handleResult,
                   h.HandleReason AS handleReason,h.HandleTime AS handleTime
            FROM reporttable r JOIN reporthandletable h ON h.ReportID=r.ReportID
            LEFT JOIN videotable v ON r.TargetType=0 AND v.VideoID=r.TargetID
            LEFT JOIN danmakutable d ON r.TargetType=1 AND d.DanmakuID=r.TargetID
            LEFT JOIN commenttable c ON r.TargetType=2 AND c.CommentID=r.TargetID
            LEFT JOIN replytable p ON r.TargetType=3 AND p.ReplyID=r.TargetID
            WHERE r.Status=1 AND h.HandleResult IS NOT NULL AND h.HandleTime IS NOT NULL
              AND ((r.TargetType=0 AND h.HandleResult=2)
                OR (r.TargetType IN (1,2,3) AND h.HandleResult=1)
                OR (r.TargetType=5 AND h.HandleResult=3))
              AND CASE r.TargetType
                    WHEN 0 THEN v.UID WHEN 1 THEN d.UID WHEN 2 THEN c.UID
                    WHEN 3 THEN p.UID WHEN 5 THEN r.TargetID
                  END=CAST(:uid AS UNSIGNED)
            GROUP BY r.TargetType,r.TargetID,h.HandleResult,h.HandleReason,h.HandleTime
            """;
    private static final String QUERY = """
            SELECT CAST(r.ReportID AS CHAR) AS id,r.TargetType AS targetType,
                   CAST(r.TargetID AS CHAR) AS targetId,r.ReportTypeName AS reason,
                   r.DetailedDescription AS description,r.ReportTime AS reportTime,r.Status AS status,
                   r.HandleResult AS handleResult,r.HandleReason AS handleReason,r.HandleTime AS handleTime,
                   CASE r.TargetType
                     WHEN 0 THEN v.VideoTitle
                     WHEN 1 THEN d.Content
                     WHEN 2 THEN %s
                     WHEN 3 THEN %s
                     WHEN 4 THEN m.MessageContent
                     WHEN 5 THEN targetUser.Name
                   END AS targetTitle
            FROM userreportrecordview r
            LEFT JOIN videotable v ON r.TargetType=0 AND v.VideoID=r.TargetID
            LEFT JOIN danmakutable d ON r.TargetType=1 AND d.DanmakuID=r.TargetID
            LEFT JOIN commenttable c ON r.TargetType=2 AND c.CommentID=r.TargetID
            LEFT JOIN replytable p ON r.TargetType=3 AND p.ReplyID=r.TargetID
            LEFT JOIN privatemessagetable m ON r.TargetType=4 AND m.MessageID=r.TargetID
            LEFT JOIN usertable targetUser ON r.TargetType=5 AND targetUser.UID=r.TargetID
            """.formatted(CommentContent.text("c"), CommentContent.text("p"));
    private final JdbcClient jdbc;
    private final MessageStateStore state;

    ReportCenter(JdbcClient jdbc, MessageStateStore state) {
        this.jdbc = jdbc;
        this.state = state;
    }

    List<Item> mine(String uid, String type, String status) {
        if (!type.isEmpty() && !type.matches("[0-5]|ip|rights|enterprise"))
            throw new ResponseStatusException(BAD_REQUEST, "无效的举报内容分类");
        if (!status.isEmpty() && !status.matches("[01]")) throw new ResponseStatusException(BAD_REQUEST, "无效的举报状态");
        String content = switch (type) {
            case "" -> "";
            case "ip" -> " AND r.ReportTypeName LIKE '侵犯个人知识产权%'";
            case "rights" -> " AND r.ReportTypeName LIKE '侵犯个人人身权益%'";
            case "enterprise" -> " AND r.ReportTypeName='侵犯企业权益'";
            default -> " AND r.TargetType=" + type;
        };
        String filter = " WHERE r.ReporterUID=CAST(:uid AS UNSIGNED)" + content
                + (status.isEmpty() ? "" : " AND r.Status=" + status);
        return jdbc.sql(QUERY + filter + " ORDER BY r.ReportTime DESC,r.ReportID DESC")
                .param("uid", uid).query(this::item).list();
    }

    Item detail(String uid, String id) {
        return jdbc.sql(QUERY + " WHERE r.ReporterUID=CAST(:uid AS UNSIGNED) AND r.ReportID=CAST(:id AS UNSIGNED)")
                .param("uid", uid).param("id", id).query(this::item).optional()
                .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "举报记录不存在"));
    }

    boolean hasReports(String uid) {
        return jdbc.sql("SELECT EXISTS(SELECT 1 FROM reporttable WHERE UID=CAST(:uid AS UNSIGNED))")
                .param("uid", uid).query(Boolean.class).single();
    }

    boolean communityVisible(String uid) {
        LocalDateTime hidden = state.readUntil(uid, "commhide");
        LocalDateTime since = hidden != null ? hidden : LocalDateTime.of(1970, 1, 1, 0, 0);
        return jdbc.sql("""
                SELECT EXISTS(
                  SELECT 1 FROM reporttable r LEFT JOIN reporthandletable h ON h.ReportID=r.ReportID
                  WHERE r.UID=CAST(:uid AS UNSIGNED)
                    AND GREATEST(r.ReportTime,COALESCE(h.HandleTime,r.ReportTime)) > :since
                ) OR EXISTS(
                  SELECT 1 FROM audittable a
                  LEFT JOIN videopendingaudittable vp ON a.TargetType=1 AND a.TargetID=vp.PendingAuditID
                  LEFT JOIN videotable v ON v.VideoID=vp.VideoID
                  LEFT JOIN userprofileaudittable up ON a.TargetType=0 AND a.TargetID=up.UserProfileAuditID
                  WHERE COALESCE(v.UID,up.UID)=CAST(:uid AS UNSIGNED)
                    AND a.AuditStatus IN (1,2) AND a.AuditTime IS NOT NULL
                    AND a.AuditTime > :since
                ) OR EXISTS(SELECT 1 FROM (%s) own WHERE own.handleTime > :since)
                """.formatted(OWNED_DECISIONS)).param("uid", uid).param("since", since).query(Boolean.class).single();
    }

    LocalDateTime latestActivity(String uid) {
        return jdbc.sql("""
                SELECT MAX(activity) FROM (
                  SELECT MAX(GREATEST(r.ReportTime,COALESCE(h.HandleTime,r.ReportTime))) AS activity
                  FROM reporttable r LEFT JOIN reporthandletable h ON h.ReportID=r.ReportID
                  WHERE r.UID=CAST(:uid AS UNSIGNED)
                  UNION ALL
                  SELECT MAX(a.AuditTime) FROM audittable a
                  LEFT JOIN videopendingaudittable vp ON a.TargetType=1 AND a.TargetID=vp.PendingAuditID
                  LEFT JOIN videotable v ON v.VideoID=vp.VideoID
                  LEFT JOIN userprofileaudittable up ON a.TargetType=0 AND a.TargetID=up.UserProfileAuditID
                  WHERE COALESCE(v.UID,up.UID)=CAST(:uid AS UNSIGNED)
                    AND a.AuditStatus IN (1,2) AND a.AuditTime IS NOT NULL
                  UNION ALL
                  SELECT MAX(own.handleTime) FROM (%s) own
                ) t
                """.formatted(OWNED_DECISIONS)).param("uid", uid).query(LocalDateTime.class).optional().orElse(null);
    }

    void hideCommunity(String uid) {
        LocalDateTime now = LocalDateTime.now();
        state.markRead(uid, "community", now);
        state.markRead(uid, "commhide", now);
    }

    List<Notice> notices(String uid) {
        List<Notice> notices = new ArrayList<>();
        for (Item item : mine(uid, "", "")) {
            String target = "（" + item.targetKind() + " " + item.targetId() + "）" + item.targetTitle();
            notices.add(new Notice(item.id() + ":submit", item.id(), "受理中", target, item.reason(), null,
                    item.reportTime(), "report", null, null));
            if (item.result() != null) {
                notices.add(new Notice(item.id() + ":result", item.id(), "已受理", target, item.reason(),
                        item.result(), item.handleTime(), "report", null, null));
            }
        }
        notices.addAll(auditNotices(uid));
        notices.addAll(moderationNotices(uid));
        notices.sort(Comparator.comparing(Notice::sentAt).thenComparing(Notice::id));
        return notices;
    }

    private List<Notice> auditNotices(String uid) {
        List<Notice> notices = new ArrayList<>();
        notices.addAll(jdbc.sql("""
                SELECT CAST(a.AuditID AS CHAR) AS id,a.AuditStatus,a.AuditReason,a.AuditTime,p.VideoTitle
                FROM videoaudithistoryview a
                JOIN videopendingaudittable p ON a.TargetType=1 AND a.PendingAuditID=p.PendingAuditID
                JOIN videotable v ON v.VideoID=p.VideoID
                WHERE v.UID=CAST(:uid AS UNSIGNED) AND a.AuditStatus IN (1,2) AND a.AuditTime IS NOT NULL
                ORDER BY a.AuditTime DESC,a.AuditID DESC LIMIT 40
                """).param("uid", uid).query((rs, row) -> {
            boolean ok = rs.getInt("AuditStatus") == 1;
            String reason = trim(rs.getString("AuditReason"));
            String content = "您的稿件《" + trim(rs.getString("VideoTitle")) + "》"
                    + (ok ? "已成功通过审核。" : "未通过审核" + (reason.isEmpty() ? "。" : "，原因：" + reason + "。"));
            return new Notice("audit:video:" + rs.getString("id"), null, null, null, null, null,
                    rs.getObject("AuditTime", LocalDateTime.class), "audit",
                    ok ? "您的稿件已通过审核" : "您的稿件未通过审核", content);
        }).list());
        notices.addAll(jdbc.sql("""
                SELECT CAST(p.AuditID AS CHAR) AS id,p.AuditStatus,p.AuditReason,p.AuditTime,p.Name
                FROM userauditview p
                WHERE p.UID=CAST(:uid AS UNSIGNED) AND p.AuditStatus IN (1,2) AND p.AuditTime IS NOT NULL
                ORDER BY p.AuditTime DESC,p.AuditID DESC LIMIT 40
                """).param("uid", uid).query((rs, row) -> {
            boolean ok = rs.getInt("AuditStatus") == 1;
            String reason = trim(rs.getString("AuditReason"));
            String content = ok ? "你的昵称已更新为「" + trim(rs.getString("Name")) + "」。"
                    : (reason.isEmpty() ? "你的资料修改申请未通过审核。" : "原因：" + reason);
            return new Notice("audit:profile:" + rs.getString("id"), null, null, null, null, null,
                    rs.getObject("AuditTime", LocalDateTime.class), "audit",
                    ok ? "昵称修改审核通过" : "资料审核未通过", content);
        }).list());
        return notices;
    }

    private static String trim(String value) {
        return value == null ? "" : value.trim();
    }

    private List<Notice> moderationNotices(String uid) {
        return jdbc.sql(OWNED_DECISIONS + " ORDER BY handleTime,id")
                .param("uid", uid).query((rs, row) -> {
                    int type = rs.getInt("targetType");
                    String targetId = rs.getString("targetId");
                    String outcome = resultText(type, rs.getObject("handleResult", Integer.class), rs.getString("handleReason"))
                            .replace("被举报用户", "您的账号")
                            .replace("被举报视频", "您的视频")
                            .replace("被举报内容", "您的" + kind(type));
                    String content = "关于您的" + kind(type) + "（" + idLabel(type) + "：" + targetId + "）的举报已处理。" + outcome;
                    return new Notice("moderation:" + rs.getString("id"), null, "已处理", null, null, null,
                            rs.getObject("handleTime", LocalDateTime.class), "moderation", "举报处理结果通知", content);
                }).list();
    }

    int unread(String uid) {
        LocalDateTime since = state.readUntilOrRegistration(uid, "community");
        int reportUnread = jdbc.sql("""
                SELECT COUNT(*) FROM reporttable r LEFT JOIN reporthandletable h ON h.ReportID=r.ReportID
                WHERE r.UID=CAST(:uid AS UNSIGNED)
                  AND (r.ReportTime > :since OR (r.Status=1 AND h.HandleTime IS NOT NULL AND h.HandleTime > :since))
                """).param("uid", uid).param("since", since).query(Integer.class).single();
        int auditUnread = jdbc.sql("""
                SELECT COUNT(*) FROM audittable a
                LEFT JOIN videopendingaudittable vp ON a.TargetType=1 AND a.TargetID=vp.PendingAuditID
                LEFT JOIN videotable v ON v.VideoID=vp.VideoID
                LEFT JOIN userprofileaudittable up ON a.TargetType=0 AND a.TargetID=up.UserProfileAuditID
                WHERE COALESCE(v.UID,up.UID)=CAST(:uid AS UNSIGNED)
                  AND a.AuditStatus IN (1,2) AND a.AuditTime IS NOT NULL AND a.AuditTime > :since
                """).param("uid", uid).param("since", since).query(Integer.class).single();
        int moderationUnread = jdbc.sql("SELECT COUNT(*) FROM (" + OWNED_DECISIONS + ") own WHERE own.handleTime > :since")
                .param("uid", uid).param("since", since).query(Integer.class).single();
        return reportUnread + auditUnread + moderationUnread;
    }

    void markRead(String uid) {
        state.markRead(uid, "community", LocalDateTime.now());
    }

    String latestTitle(String uid) {
        var notices = notices(uid);
        if (notices.isEmpty()) return "举报进展反馈";
        Notice latest = notices.get(notices.size() - 1);
        return latest.title() != null ? latest.title() : "举报进展反馈";
    }

    private Item item(java.sql.ResultSet rs, int row) throws java.sql.SQLException {
        int targetType = rs.getInt("targetType");
        String title = rs.getString("targetTitle");
        int status = rs.getInt("status");
        Integer result = rs.getObject("handleResult", Integer.class);
        LocalDateTime handleTime = rs.getObject("handleTime", LocalDateTime.class);
        return new Item(rs.getString("id"), targetType, kind(targetType), rs.getString("targetId"),
                title == null ? "内容已不存在" : title, rs.getString("reason"), rs.getString("description"),
                rs.getObject("reportTime", LocalDateTime.class), status, status == 1 ? "已受理" : "受理中",
                status == 1 && handleTime != null ? resultText(targetType, result, rs.getString("handleReason")) : null,
                titleLabel(targetType), idLabel(targetType), handleTime);
    }

    private static String resultText(int targetType, Integer result, String reason) {
        String outcome = switch (targetType) {
            case 0 -> Integer.valueOf(2).equals(result)
                    ? "经核实，被举报视频存在违规，已下架" : "经核实，被举报视频未违反社区规范，视频已保留";
            case 1, 2, 3 -> Integer.valueOf(1).equals(result)
                    ? "经核实，被举报内容存在违规，已删除" : "经核实，被举报内容未违反社区规范，内容已保留";
            case 5 -> Integer.valueOf(3).equals(result)
                    ? "经核实，被举报用户存在违规，账号已禁用" : "经核实，被举报用户未违反社区规范，账号已保留";
            default -> "举报已处理";
        };
        return outcome + (reason == null || reason.isBlank() ? "。" : "。处理意见：" + reason);
    }

    private static String kind(int type) {
        return switch (type) {
            case 0 -> "稿件";
            case 1 -> "弹幕";
            case 2 -> "评论";
            case 3 -> "回复";
            case 4 -> "私信";
            default -> "账号";
        };
    }

    private static String titleLabel(int type) {
        return switch (type) {
            case 0 -> "稿件标题";
            case 1 -> "弹幕内容";
            case 2 -> "评论内容";
            case 3 -> "回复内容";
            case 4 -> "私信内容";
            default -> "用户昵称";
        };
    }

    private static String idLabel(int type) {
        return switch (type) {
            case 0 -> "稿件ID";
            case 1 -> "弹幕ID";
            case 2 -> "评论ID";
            case 3 -> "回复ID";
            case 4 -> "私信ID";
            default -> "UID";
        };
    }

    record Item(String id, int targetType, String targetKind, String targetId, String targetTitle,
                String reason, String description, LocalDateTime reportTime, int status, String statusText,
                String result, String titleLabel, String idLabel, LocalDateTime handleTime) {}

    record Notice(String id, String reportId, String state, String target, String reason, String result,
                  LocalDateTime sentAt, String type, String title, String content) {}
}
