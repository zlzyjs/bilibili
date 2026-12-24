package cn.edu.bilibili.home;

import java.time.LocalDateTime;
import java.util.List;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.*;

/** Only published manuscripts belonging to the signed-in creator. Closed threads stay readable here. */
final class StudioDiscussion {
    record Video(String id, String title) {}
    record DanmakuStyle(int timestamp, String mode, String size, String color) {}
    record Entry(String kind, String id, String uid, String name, String text, LocalDateTime time,
                 boolean image, boolean fan, boolean charged, String video, String title, boolean closed,
                 boolean liked, long likes, long replies, String parentKind, String parentId, String parentName,
                 String parentUid, DanmakuStyle danmaku) {}
    record Page(List<Entry> items, long total) {}

    private static final String OWN = """
            SELECT VideoID,VideoTitle,UID,CommentsClosed,DanmakuClosed FROM videotable
            WHERE UID=CAST(:uid AS UNSIGNED) AND VideoStatus='published'
            """;
    private final JdbcClient jdbc;

    StudioDiscussion(JdbcClient jdbc) { this.jdbc = jdbc; }

    List<Video> videos(String uid) {
        return jdbc.sql(OWN + " ORDER BY VideoID DESC").param("uid", uid)
                .query((rs, n) -> new Video(rs.getString(1),rs.getString(2))).list();
    }

    // Keep recursive rows narrow. A removed ancestor excludes its descendants, as on the watch page.
    private static final String THREAD = """
            thread AS (
              SELECT c.VideoID,c.CommentID AS item,2 AS kind,c.UID,c.CommentTime AS sent,
                     CAST(NULL AS UNSIGNED) AS parentId,0 AS parentKind,CAST(NULL AS UNSIGNED) AS parentUid,0 AS depth
              FROM commenttable c JOIN own USING(VideoID) WHERE c.CommentStatus='active'
              UNION ALL
              SELECT t.VideoID,r.ReplyID,3,r.UID,r.ReplyTime,t.item,t.kind,t.UID,t.depth+1
              FROM thread t JOIN replytable r ON r.ReplyTargetID=t.item AND r.ReplyTargetType=3-t.kind
              WHERE r.ReplyStatus='active' AND t.depth<30
            )
            """;
    private static final String DANMAKU = """
            thread AS (
              SELECT d.VideoID,d.DanmakuID AS item,1 AS kind,d.UID,d.SendTime AS sent,
                     NULL AS parentId,0 AS parentKind
              FROM danmakutable d JOIN own USING(VideoID) WHERE d.DanmakuStatus='active'
            )
            """;

    Page list(String uid, boolean bullet, String video, String q, String sort, int page,
              int focusKind, String focus, boolean children) {
        if (page < 0 || page >= 2500 || q.length() > 100) throw new ResponseStatusException(BAD_REQUEST);
        String newest = "sent DESC,kind DESC,item DESC";
        String order = switch (sort) {
            case "position", "positionDesc" -> {
                if (!bullet) throw new ResponseStatusException(BAD_REQUEST);
                yield (sort.equals("position") ? "e.VideoTimestamp ASC," : "e.VideoTimestamp DESC,") + newest;
            }
            case "fewest" -> "likes ASC," + newest;
            case "oldest" -> "sent ASC,kind ASC,item ASC";
            case "likes" -> "likes DESC," + newest;
            case "replies" -> "replies DESC," + newest;
            case "latest" -> newest;
            default -> throw new ResponseStatusException(BAD_REQUEST);
        };
        String scope = focus.isEmpty() ? "1=1" : children
                ? "parentKind=:kind AND parentId=CAST(:focus AS UNSIGNED)"
                : "kind=:kind AND item=CAST(:focus AS UNSIGNED)";
        String details = bullet ? """
                SELECT t.*,d.Content AS body,0 AS image,NULL AS parentName,NULL AS parentProfileUid,0 AS replies,
                       d.VideoTimestamp,d.DisplayMode,d.FontSize,d.Color
                FROM recent t JOIN danmakutable d ON d.DanmakuID=t.item
                """ : """
                SELECT t.*,IF(t.kind=2,%s,%s) AS body,c.ImageUrl IS NOT NULL AS image,
                       IF(p.AccountStatus='banned','账号已注销',p.Name) AS parentName,
                       IF(p.AccountStatus='banned',NULL,p.UID) AS parentProfileUid,
                       (SELECT COUNT(*) FROM replytable b WHERE b.ReplyTargetType=3-t.kind
                        AND b.ReplyTargetID=t.item AND b.ReplyStatus='active') AS replies
                FROM recent t
                LEFT JOIN commenttable c ON t.kind=2 AND c.CommentID=t.item
                LEFT JOIN replytable r ON t.kind=3 AND r.ReplyID=t.item
                LEFT JOIN usertable p ON p.UID=t.parentUid
                """.formatted(CommentContent.text("c"), CommentContent.text("r"));
        String sql = """
                WITH RECURSIVE own AS (%s AND (:video='' OR VideoID=CAST(NULLIF(:video,'') AS UNSIGNED))),
                %s, recent AS (
                  SELECT * FROM thread WHERE %s ORDER BY sent DESC,kind DESC,item DESC LIMIT 50000
                ), entries AS (%s), reactions AS (
                  SELECT l.LikeTargetType,l.LikeTargetID,COUNT(*) AS likes,
                         MAX(l.UID=CAST(:uid AS UNSIGNED)) AS liked
                  FROM liketable l JOIN recent t ON t.kind=l.LikeTargetType AND t.item=l.LikeTargetID
                  GROUP BY l.LikeTargetType,l.LikeTargetID
                )
                SELECT e.*,IF(u.AccountStatus='banned','账号已注销',u.Name) AS authorName,v.VideoTitle,
                  IF(e.kind=1,v.DanmakuClosed,v.CommentsClosed) AS closed,
                  EXISTS(SELECT 1 FROM relationtable f WHERE f.UID=e.UID AND f.TargetUID=v.UID AND f.RelationType=0) AS fan,
                  EXISTS(SELECT 1 FROM chargetable ch WHERE ch.UID=e.UID AND ch.UPUID=v.UID) AS charged,
                  COALESCE(a.liked,0) AS liked,COALESCE(a.likes,0) AS likes,
                  COUNT(*) OVER() AS total
                FROM entries e JOIN own v USING(VideoID) JOIN usertable u ON u.UID=e.UID
                LEFT JOIN reactions a ON a.LikeTargetType=e.kind AND a.LikeTargetID=e.item
                WHERE :q='' OR INSTR(e.body,:q)>0
                ORDER BY %s LIMIT 20 OFFSET :offset
                """.formatted(OWN, bullet ? DANMAKU : THREAD, scope, details, order);
        var query = jdbc.sql(sql).param("uid",uid).param("q",q).param("video",video).param("offset",page*20);
        if (!focus.isEmpty()) query = query.param("focus",focus).param("kind",focusKind);
        return query.query(rs -> {
            var items = new java.util.ArrayList<Entry>();
            long total = 0;
            while (rs.next()) {
                total = rs.getLong("total");
                items.add(new Entry(kind(rs.getInt("kind")),rs.getString("item"),rs.getString("UID"),
                        rs.getString("authorName"),rs.getString("body"),rs.getObject("sent",LocalDateTime.class),
                        rs.getBoolean("image"),rs.getBoolean("fan"),rs.getBoolean("charged"),
                        rs.getString("VideoID"),rs.getString("VideoTitle"),
                        rs.getBoolean("closed"),rs.getBoolean("liked"),rs.getLong("likes"),rs.getLong("replies"),
                        kind(rs.getInt("parentKind")),rs.getString("parentId"),rs.getString("parentName"),
                        rs.getString("parentProfileUid"),
                        bullet ? new DanmakuStyle(rs.getInt("VideoTimestamp"),rs.getString("DisplayMode"),
                                rs.getString("FontSize"),rs.getString("Color")) : null));
            }
            return new Page(items,total);
        });
    }

    private static String kind(int code) {
        return switch (code) { case 1 -> "danmaku"; case 2 -> "comment"; case 3 -> "reply"; default -> null; };
    }

    void remove(String uid, String kind, String id) {
        if (!AuthController.validUid(id)) throw new ResponseStatusException(BAD_REQUEST);
        String sql = switch (kind) {
            case "comment" -> """
                    UPDATE commenttable c JOIN videotable v USING(VideoID) SET c.CommentStatus='removed'
                    WHERE c.CommentID=CAST(:id AS UNSIGNED) AND c.CommentStatus='active'
                    """;
            case "danmaku" -> """
                    UPDATE danmakutable d JOIN videotable v USING(VideoID) SET d.DanmakuStatus='removed'
                    WHERE d.DanmakuID=CAST(:id AS UNSIGNED) AND d.DanmakuStatus='active'
                    """;
            case "reply" -> """
                    WITH RECURSIVE chain AS (
                      SELECT ReplyTargetType,ReplyTargetID,1 AS depth FROM replytable WHERE ReplyID=CAST(:id AS UNSIGNED)
                      UNION ALL
                      SELECT r.ReplyTargetType,r.ReplyTargetID,t.depth+1 FROM chain t JOIN replytable r
                        ON t.ReplyTargetType=0 AND t.ReplyTargetID=r.ReplyID WHERE r.ReplyStatus='active' AND t.depth<30
                    )
                    UPDATE replytable target JOIN chain t ON t.ReplyTargetType=1
                    JOIN commenttable c ON c.CommentID=t.ReplyTargetID JOIN videotable v ON v.VideoID=c.VideoID
                    SET target.ReplyStatus='removed' WHERE target.ReplyID=CAST(:id AS UNSIGNED)
                      AND target.ReplyStatus='active' AND c.CommentStatus='active'
                    """;
            default -> throw new ResponseStatusException(BAD_REQUEST);
        };
        if (jdbc.sql(sql + " AND v.UID=CAST(:uid AS UNSIGNED) AND v.VideoStatus='published'")
                .param("uid",uid).param("id",id).update() == 0) throw new ResponseStatusException(NOT_FOUND);
    }
}
