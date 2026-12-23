package cn.edu.bilibili.home;

import java.time.LocalDateTime;
import java.util.List;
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

    MessageEvents(JdbcClient jdbc) {
        this.jdbc = jdbc;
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
        String visible = """
                NOT EXISTS(SELECT 1 FROM message_event_state s
                  WHERE s.uid=CAST(:uid AS UNSIGNED)
                    AND s.category=CONVERT(:category USING utf8mb4) COLLATE utf8mb4_unicode_ci
                    AND (s.event_id='*' OR s.event_id=CONVERT(e.id USING utf8mb4) COLLATE utf8mb4_unicode_ci)
                    AND s.dismissed=1)
                """;
        if (!category.equals("system")) visible = """
                EXISTS(SELECT 1 FROM videotable v WHERE v.VideoID=e.video
                    AND v.VideoStatus='published' AND v.VisibleStatus='public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1))
                AND %s
                """.formatted(visible);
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
        jdbc.sql("""
                INSERT INTO message_event_state(uid,category,event_id,dismissed)
                VALUES(CAST(:uid AS UNSIGNED),:category,:id,1)
                ON DUPLICATE KEY UPDATE dismissed=1
                """).param("uid", uid).param("category", category).param("id", eventId).update();
    }

    void mute(String uid, String category) {
        jdbc.sql("""
                INSERT INTO message_event_state(uid,category,event_id,dismissed)
                VALUES(CAST(:uid AS UNSIGNED),:category,'*',1)
                ON DUPLICATE KEY UPDATE dismissed=1
                """).param("uid", uid).param("category", category).update();
    }

    void unmute(String uid, String category) {
        jdbc.sql("""
                DELETE FROM message_event_state
                WHERE uid=CAST(:uid AS UNSIGNED) AND category=:category AND event_id='*'
                """).param("uid", uid).param("category", category).update();
    }

    boolean muted(String uid, String category) {
        return jdbc.sql("""
                SELECT EXISTS(SELECT 1 FROM message_event_state
                  WHERE uid=CAST(:uid AS UNSIGNED) AND category=:category AND event_id='*' AND dismissed=1)
                """).param("uid", uid).param("category", category).query(Boolean.class).single();
    }

    int unread(String uid, String category) {
        return jdbc.sql(events(category) + """
                SELECT COUNT(*) FROM events e
                WHERE e.sentAt > COALESCE(
                  (SELECT r.ReadUntil FROM notificationreadtable r
                   WHERE r.UID=CAST(:uid AS UNSIGNED)
                     AND r.Category=CONVERT(:category USING utf8mb4) COLLATE utf8mb4_unicode_ci),
                  (SELECT u.RegistrationTime FROM usertable u WHERE u.UID=CAST(:uid AS UNSIGNED)))
                """).param("uid", uid).param("category", category).query(Integer.class).single();
    }

    void markRead(String uid, String category) {
        jdbc.sql("""
                INSERT INTO notificationreadtable(UID,Category,ReadUntil)
                VALUES(CAST(:uid AS UNSIGNED),:category,NOW())
                ON DUPLICATE KEY UPDATE ReadUntil=NOW()
                """).param("uid", uid).param("category", category).update();
    }

    List<Event> list(String uid, String category, int offset) {
        return jdbc.sql(events(category) + """
                SELECT e.*, EXISTS(SELECT 1 FROM liketable l WHERE l.UID=CAST(:uid AS UNSIGNED)
                               AND l.LikeTargetID=e.target AND l.LikeTargetType=IF(e.kind='comment',2,3)) AS liked
                , %s AS contextKind, %s AS contextTarget
                FROM events e ORDER BY e.sentAt DESC,e.id DESC LIMIT 40 OFFSET :offset
                """.formatted(category.equals("replies") ? "(SELECT IF(r.ReplyTargetType=1,'comment','reply') FROM replytable r WHERE r.ReplyID=e.target)" : "e.kind",
                        category.equals("replies") ? "(SELECT r.ReplyTargetID FROM replytable r WHERE r.ReplyID=e.target)" : "e.target"))
                .param("uid", uid).param("category", category).param("offset", offset)
                .query((rs, row) -> new Event(rs.getString("id"), rs.getString("actor"), rs.getString("name"),
                        rs.getString("kind"), rs.getString("target"), rs.getString("body"), rs.getString("context"),
                        rs.getObject("sentAt", LocalDateTime.class), rs.getString("video"), rs.getBoolean("liked"),
                        rs.getString("contextKind"), rs.getString("contextTarget"), rs.getInt("likers"))).list();
    }

    record Event(String id, String actor, String name, String kind, String target, String body, String context,
                 LocalDateTime sentAt, String video, boolean liked, String contextKind, String contextTarget,
                 int likers) {}
}

