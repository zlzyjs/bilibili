package cn.edu.bilibili.home;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
class MessageEvents {
    private static final String REPLY_TREE = """
            WITH RECURSIVE reply_tree AS (
                SELECT r.ReplyID,r.UID,r.Content,r.ReplyTime,r.ReplyTargetID,r.ReplyTargetType,c.VideoID,1 AS depth
                FROM replytable r JOIN commenttable c ON r.ReplyTargetType=1 AND r.ReplyTargetID=c.CommentID
                WHERE r.ReplyStatus='active' AND c.CommentStatus='active'
                UNION ALL
                SELECT r.ReplyID,r.UID,r.Content,r.ReplyTime,r.ReplyTargetID,r.ReplyTargetType,t.VideoID,t.depth+1
                FROM replytable r JOIN reply_tree t ON r.ReplyTargetType=0 AND r.ReplyTargetID=t.ReplyID
                WHERE r.ReplyStatus='active' AND t.depth<30
            ),
            mention_tree AS (
                SELECT r.ReplyID,r.UID,r.Content,r.ReplyTime,c.VideoID,1 AS depth
                FROM replytable r JOIN commenttable c ON r.ReplyTargetType=1 AND r.ReplyTargetID=c.CommentID
                UNION ALL
                SELECT r.ReplyID,r.UID,r.Content,r.ReplyTime,t.VideoID,t.depth+1
                FROM replytable r JOIN mention_tree t ON r.ReplyTargetType=0 AND r.ReplyTargetID=t.ReplyID
                WHERE t.depth<30
            )
            """;
    static final String LEGACY_MENTION = """
            REGEXP_LIKE(NotificationContent, CONCAT('^',CHAR(30 USING utf8mb4),'mention:(comment|reply):[0-9]{1,20}$'),'c')
            """.strip();
    private final JdbcClient jdbc;
    private final MessageStateStore state;

    MessageEvents(JdbcClient jdbc, MessageStateStore state) {
        this.jdbc = jdbc;
        this.state = state;
    }

    private String source(String category) {
        return switch (category) {
            case "replies" -> """
                SELECT CAST(r.ReplyID AS CHAR) AS id,r.UID AS actor,'reply' AS kind,r.ReplyID AS target,
                       %s AS body,COALESCE(%s,%s) AS context,r.ReplyTime AS sentAt,r.VideoID AS video,1 AS likers
                FROM reply_tree r
                LEFT JOIN commenttable c ON r.ReplyTargetType=1 AND r.ReplyTargetID=c.CommentID
                LEFT JOIN replytable p ON r.ReplyTargetType=0 AND r.ReplyTargetID=p.ReplyID
                WHERE COALESCE(c.UID,p.UID)=CAST(:uid AS UNSIGNED) AND r.UID<>CAST(:uid AS UNSIGNED)
                """.formatted(CommentContent.text("r"), CommentContent.text("c"), CommentContent.text("p"));
            case "mentions" -> """
                SELECT CONCAT('comment:',c.CommentID) AS id,c.UID AS actor,'comment' AS kind,c.CommentID AS target,
                       %s AS body,NULL AS context,c.CommentTime AS sentAt,c.VideoID AS video,1 AS likers
                FROM commenttable c WHERE %s
                UNION ALL
                SELECT CONCAT('reply:',r.ReplyID),r.UID,'reply',r.ReplyID,%s,NULL,r.ReplyTime,r.VideoID,1
                FROM mention_tree r WHERE %s
                """.formatted(CommentContent.text("c"), CommentContent.mentions("c"),
                        CommentContent.text("r"), CommentContent.mentions("r"));
            case "likes" -> """
                SELECT CONCAT('like:',t.LikeTargetType,':',t.LikeTargetID,':',UNIX_TIMESTAMP(t.lastAt)) AS id,
                       t.actor AS actor,ELT(t.LikeTargetType+1,'video','danmaku','comment','reply') AS kind,
                       t.LikeTargetID AS target,NULL AS body,t.context AS context,
                       t.lastAt AS sentAt,t.video AS video,t.likers AS likers
                FROM (
                  SELECT l.LikeTargetType,l.LikeTargetID,MAX(l.LikeTime) AS lastAt,COUNT(*) AS likers,
                         CAST(SUBSTRING_INDEX(GROUP_CONCAT(l.UID ORDER BY l.LikeTime DESC,l.UID DESC),',',1) AS UNSIGNED) AS actor,
                         MAX(COALESCE(v.VideoTitle,d.Content,%s,%s)) AS context,
                         MAX(COALESCE(v.VideoID,d.VideoID,c.VideoID,r.VideoID)) AS video
                  FROM liketable l
                  LEFT JOIN videotable v ON l.LikeTargetType=0 AND l.LikeTargetID=v.VideoID AND v.UID=CAST(:uid AS UNSIGNED)
                  LEFT JOIN danmakutable d ON l.LikeTargetType=1 AND l.LikeTargetID=d.DanmakuID AND d.UID=CAST(:uid AS UNSIGNED)
                      AND d.DanmakuStatus='active'
                  LEFT JOIN commenttable c ON l.LikeTargetType=2 AND l.LikeTargetID=c.CommentID AND c.UID=CAST(:uid AS UNSIGNED)
                      AND c.CommentStatus='active'
                  LEFT JOIN reply_tree r ON l.LikeTargetType=3 AND l.LikeTargetID=r.ReplyID AND r.UID=CAST(:uid AS UNSIGNED)
                  WHERE COALESCE(v.UID,d.UID,c.UID,r.UID) IS NOT NULL AND l.UID<>CAST(:uid AS UNSIGNED)
                  GROUP BY l.LikeTargetType,l.LikeTargetID
                ) t
                """.formatted(CommentContent.text("c"), CommentContent.text("r"));
            case "system" -> """
                SELECT CAST(NotificationID AS CHAR) AS id,NULL AS actor,NULL AS kind,NULL AS target,
                       NotificationContent AS body,NULL AS context,NotificationTime AS sentAt,NULL AS video,1 AS likers
                FROM systemnotificationtable WHERE ReceiverUID=CAST(:uid AS UNSIGNED) AND NOT %s
                  AND NotificationContent NOT LIKE CONCAT('昵称修改审核通过',CHAR(37))
                  AND NotificationContent NOT LIKE CONCAT('资料审核未通过',CHAR(37))
                """.formatted(LEGACY_MENTION);
            default -> throw new IllegalArgumentException(category);
        };
    }

    private String events(String category) {
        String visible = category.equals("system") ? "TRUE" : """
                EXISTS(SELECT 1 FROM videotable v WHERE v.VideoID=e.video
                    AND v.VideoStatus='published' AND v.VisibleStatus='public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1))
                """;
        return (category.equals("system") ? "WITH " : REPLY_TREE + ", ") + """
                events AS (
                  SELECT e.*,u.Name AS name
                  FROM (%s) e
                  LEFT JOIN usertable u ON u.UID=e.actor
                  WHERE %s
                )
                """.formatted(source(category), visible);
    }

    void delete(String uid, String category, String eventId) {
        state.dismiss(uid, category, eventId);
    }

    void suppressLike(String uid, String eventId) {
        String[] parts = eventId.split(":", 4);
        if (parts.length != 4 || !parts[0].equals("like")) return;
        String kind = switch (parts[1]) {
            case "0" -> "video";
            case "1" -> "danmaku";
            case "2" -> "comment";
            case "3" -> "reply";
            default -> null;
        };
        if (kind != null) state.dismiss(uid, "likes", targetKey(kind, parts[2]));
    }

    private static String targetKey(String kind, String target) {
        return "target:" + kind + ":" + target;
    }

    private static boolean hidden(Set<String> dismissed, String id, String kind, String target) {
        return dismissed.contains(id) || (kind != null && target != null && dismissed.contains(targetKey(kind, target)));
    }

    int unread(String uid, String category) {
        LocalDateTime readUntil = state.readUntilOrRegistration(uid, category);
        Set<String> dismissed = state.dismissed(uid, category);
        List<String[]> rows = jdbc.sql(events(category) + """
                SELECT e.id,e.kind,e.target FROM events e
                WHERE e.sentAt > :readUntil
                """).param("uid", uid).param("readUntil", readUntil)
                .query((rs, row) -> new String[]{rs.getString("id"), rs.getString("kind"), rs.getString("target")}).list();
        return (int) rows.stream().filter(row -> !hidden(dismissed, row[0], row[1], row[2])).count();
    }

    void markRead(String uid, String category) {
        state.markRead(uid, category, LocalDateTime.now());
    }

    List<Event> list(String uid, String category, int offset) {
        Set<String> dismissed = state.dismissed(uid, category);
        List<Event> events = jdbc.sql(events(category) + """
                SELECT e.*, EXISTS(SELECT 1 FROM liketable l WHERE l.UID=CAST(:uid AS UNSIGNED)
                               AND l.LikeTargetID=e.target AND l.LikeTargetType=IF(e.kind='comment',2,3)) AS liked
                , %s AS contextKind, %s AS contextTarget
                FROM events e ORDER BY e.sentAt DESC,e.id DESC LIMIT %d
                """.formatted(category.equals("replies") ? "(SELECT IF(r.ReplyTargetType=1,'comment','reply') FROM replytable r WHERE r.ReplyID=e.target)" : "e.kind",
                        category.equals("replies") ? "(SELECT r.ReplyTargetID FROM replytable r WHERE r.ReplyID=e.target)" : "e.target",
                        offset + 40 + dismissed.size()))
                .param("uid", uid)
                .query((rs, row) -> new Event(rs.getString("id"), rs.getString("actor"), rs.getString("name"),
                        rs.getString("kind"), rs.getString("target"), rs.getString("body"), rs.getString("context"),
                        rs.getObject("sentAt", LocalDateTime.class), rs.getString("video"), rs.getBoolean("liked"),
                        rs.getString("contextKind"), rs.getString("contextTarget"), rs.getInt("likers"))).list();
        return events.stream().filter(event -> !hidden(dismissed, event.id(), event.kind(), event.target())).skip(offset).limit(40).toList();
    }

    record Event(String id, String actor, String name, String kind, String target, String body, String context,
                 LocalDateTime sentAt, String video, boolean liked, String contextKind, String contextTarget,
                 int likers) {}
}

