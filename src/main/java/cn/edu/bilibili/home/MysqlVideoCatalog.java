package cn.edu.bilibili.home;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Repository;

@Repository
class MysqlVideoCatalog {
    private static final String VIDEO_SELECT = """
            SELECT v.VideoID, v.VideoTitle, v.VideoDescription, v.Statement, u.UID, u.Name, v.CategoryID, c.CategoryName,
                   v.VideoDuration, COALESCE(p.PlayCount, 0) AS Plays, v.UploadTime,
                   v.CoverUrl, v.VideoContent, co.CompilationTitle, co.CompilationDescription, co.UID AS CompilationOwner,
                   (SELECT COUNT(*) FROM danmakutable d
                     WHERE d.VideoID = v.VideoID AND d.DanmakuStatus = 'active') AS Danmaku
            FROM videotable v
            JOIN usertable u ON u.UID = v.UID
            JOIN videocategorytable c ON c.CategoryID = v.CategoryID
            LEFT JOIN playcounttable p ON p.VideoID = v.VideoID
            LEFT JOIN compilationtable co ON co.CompilationID = v.CompilationID
            """;
    private static final String PUBLIC_VIDEO_FILTER = """
            WHERE v.VideoStatus = 'published' AND v.VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)
            """;
    private static final String PUBLIC_VIDEOS = VIDEO_SELECT + PUBLIC_VIDEO_FILTER;
    private static final String VIDEO_TAGS = """
            FROM videotagtable vt JOIN tagtable t ON t.TagID = vt.TagID
            """;
    private final JdbcClient jdbc;

    MysqlVideoCatalog(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    List<Category> categories() {
        return jdbc.sql("SELECT CategoryID, CategoryName FROM videocategorytable ORDER BY CategoryID")
                .query((rs, row) -> new Category(rs.getString(1), rs.getString(2))).list();
    }

    List<Video> recentlyCoinedVideos(String uid) {
        return recentPersonalVideos(uid, """
                SELECT VideoID, MAX(ChangeTime) AS InteractedAt, MAX(CoinRecordID) AS TieBreaker
                FROM coininformationview
                WHERE UID=CAST(:uid AS UNSIGNED) AND VideoID IS NOT NULL AND CoinChange<0
                GROUP BY VideoID
                """);
    }

    List<Video> recentlyLikedVideos(String uid) {
        return recentPersonalVideos(uid, """
                SELECT LikeTargetID AS VideoID, LikeTime AS InteractedAt, LikeTargetID AS TieBreaker
                FROM likeinformationview
                WHERE LikeUsersID=CAST(:uid AS UNSIGNED) AND LikeTargetTypeCode=0
                """);
    }

    private List<Video> recentPersonalVideos(String uid, String interactions) {
        return jdbc.sql(VIDEO_SELECT + " JOIN (" + interactions + ") recent ON recent.VideoID=v.VideoID\n"
                + PUBLIC_VIDEO_FILTER + " ORDER BY recent.InteractedAt DESC, recent.TieBreaker DESC LIMIT 10")
                .param("uid", uid).query(MysqlVideoCatalog::readVideo).list();
    }

    List<Video> findVideos(Query query) {
        return findVideos(query, false);
    }

    List<Video> findVideos(Query query, boolean unassignedOnly) {
        StringBuilder sql = new StringBuilder(PUBLIC_VIDEOS).append(videoFilters(query));
        if (unassignedOnly) sql.append(" AND v.CompilationID IS NULL");
        sql.append(switch (query.sort()) {
            case latest -> " ORDER BY v.UploadTime DESC, v.VideoID DESC";
            case popular -> " ORDER BY Plays DESC, v.VideoID ASC";
            case danmaku -> " ORDER BY Danmaku DESC, v.VideoID ASC";
            case favorites -> """
                 ORDER BY (SELECT COUNT(DISTINCT f.UID) FROM collectvideotable cv
                           JOIN favourittable f USING (FavouritID) WHERE cv.VideoID = v.VideoID) DESC, v.VideoID ASC
                """;
            case sequence -> " ORDER BY v.VideoID ASC";
            case reverse -> " ORDER BY v.VideoID DESC";
            case recommend -> query.keyword().isEmpty()
                    ? " ORDER BY CRC32(CONCAT(v.VideoID, ':', :day)), v.VideoID ASC"
                    : " ORDER BY (v.VideoTitle = :q) DESC, (LOCATE(:q, v.VideoTitle) > 0) DESC, Plays DESC, v.VideoID ASC";
        }).append(" LIMIT :limit OFFSET :offset");
        var statement = bindVideoFilters(jdbc.sql(sql.toString()), query)
                .param("limit", query.limit()).param("offset", query.offset());
        if (query.sort() == Sort.recommend && query.keyword().isEmpty()) {
            statement.param("day", today().toString());
        }
        return statement.query(MysqlVideoCatalog::readVideo).list();
    }

    long countVideos(Query query) {
        var statement = jdbc.sql("SELECT COUNT(*) FROM (" + PUBLIC_VIDEOS + videoFilters(query) + ") AS results");
        return bindVideoFilters(statement, query).query(Long.class).single();
    }

    private static String videoFilters(Query query) {
        return (query.authorId() == null ? "" : " AND v.UID = CAST(:author AS UNSIGNED)")
                + (query.compilationId() == null ? "" : " AND v.CompilationID = CAST(:compilation AS UNSIGNED)")
                + (query.categoryId() == null ? "" : " AND v.CategoryID = CAST(:category AS UNSIGNED)")
                + searchWhere(query.keyword(), query.tag());
    }

    private static JdbcClient.StatementSpec bindVideoFilters(JdbcClient.StatementSpec statement, Query query) {
        if (query.authorId() != null) {
            statement.param("author", query.authorId());
        }
        if (query.compilationId() != null) statement.param("compilation", query.compilationId());
        if (query.categoryId() != null) {
            statement.param("category", query.categoryId());
        }
        if (!query.keyword().isEmpty()) {
            statement.param("q", query.keyword());
        }
        if (!query.tag().isEmpty()) {
            statement.param("tag", query.tag());
        }
        return statement;
    }

    private static String searchWhere(String keyword, String tag) {
        return (keyword.isEmpty() ? "" : " AND (CAST(v.VideoID AS CHAR)=:q OR LOCATE(:q, v.VideoTitle) > 0 OR LOCATE(:q, v.VideoDescription) > 0"
                + " OR LOCATE(:q, u.Name) > 0 OR EXISTS (SELECT 1 " + VIDEO_TAGS
                + " WHERE vt.VideoID = v.VideoID AND LOCATE(:q, t.TagName) > 0))")
                + (tag.isEmpty() ? "" : " AND EXISTS (SELECT 1 " + VIDEO_TAGS
                + " WHERE vt.VideoID = v.VideoID AND t.TagName = :tag)");
    }

    SearchResult search(String keyword, String tag, UserSort userSort, int offset, int size) {
        var count = jdbc.sql("SELECT COUNT(*) FROM (" + PUBLIC_VIDEOS + searchWhere(keyword, tag) + ") results");
        if (!keyword.isEmpty()) count.param("q", keyword);
        if (!tag.isEmpty()) count.param("tag", tag);
        long totalVideos = count.query(Long.class).single();
        long totalCollections = countCollections(keyword, tag);
        String match = " FROM usertable u LEFT JOIN userleveltable l ON l.LevelID = u.LevelID WHERE u.AccountStatus = 'active' AND LOCATE(:q, u.Name) > 0";
        String userKeyword = keyword.isEmpty() ? tag : keyword;
        long totalUsers = jdbc.sql("SELECT COUNT(*)" + match).param("q", userKeyword).query(Long.class).single();
        var users = jdbc.sql("""
                SELECT u.UID, u.Name, u.Signature, l.LevelName,
                  (SELECT COUNT(*) FROM relationtable r WHERE r.TargetUID = u.UID AND r.RelationType = 0) AS Followers,
                  (SELECT COUNT(*) FROM videotable v WHERE v.UID = u.UID
                    AND v.VideoStatus = 'published' AND v.VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)) AS Videos
                """ + match + switch (userSort) {
                    case defaultOrder -> " ORDER BY (u.Name = :q) DESC, Followers DESC";
                    case followersDesc -> " ORDER BY Followers DESC";
                    case followersAsc -> " ORDER BY Followers ASC";
                    case levelDesc -> " ORDER BY CAST(SUBSTRING(l.LevelName, 3) AS UNSIGNED) DESC";
                    case levelAsc -> " ORDER BY CAST(SUBSTRING(l.LevelName, 3) AS UNSIGNED) ASC";
                } + ", u.UID ASC LIMIT :size OFFSET :offset")
                .param("q", userKeyword).param("size", size).param("offset", offset)
                .query((rs, row) -> new SearchUser(rs.getString("UID"), rs.getString("Name"),
                        rs.getString("Signature"), rs.getString("LevelName"), rs.getLong("Followers"), rs.getLong("Videos"))).list();
        return new SearchResult(totalVideos, totalUsers, totalCollections, users, offset + users.size() < totalUsers);
    }

    Optional<Video> findVideo(String id) {
        return jdbc.sql(PUBLIC_VIDEOS + " AND v.VideoID = CAST(:id AS UNSIGNED)").param("id", id)
                .query(MysqlVideoCatalog::readVideo).optional();
    }

    Optional<Author> findAuthor(String id) {
        return jdbc.sql("""
                SELECT u.UID, u.Name, u.Signature, u.HeadUrl, DATE_FORMAT(u.Birthday, '%m-%d') AS Birthday, l.LevelName,
                  (SELECT COUNT(*) FROM relationtable r WHERE r.UID = u.UID AND r.RelationType = 0) AS Following,
                  (SELECT COUNT(*) FROM relationtable r WHERE r.TargetUID = u.UID AND r.RelationType = 0) AS Followers,
                  (SELECT COUNT(*) FROM videotable v WHERE v.UID = u.UID
                    AND v.VideoStatus = 'published' AND v.VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)) AS Videos
                FROM usertable u JOIN userleveltable l ON l.LevelID = u.LevelID
                WHERE u.UID = CAST(:id AS UNSIGNED) AND u.AccountStatus = 'active'
                """).param("id", id).query((rs, row) -> new Author(rs.getString("UID"), rs.getString("Name"),
                        rs.getString("Signature"), rs.getString("HeadUrl"), rs.getString("Birthday"),
                        rs.getString("LevelName"), rs.getLong("Following"), rs.getLong("Followers"), rs.getLong("Videos"))).optional();
    }

    List<Compilation> compilations(String authorId) {
        return compilations(authorId, false);
    }

    List<Compilation> compilations(String authorId, boolean ownerView) {
        return jdbc.sql("""
                SELECT c.CompilationID, c.CompilationTitle, c.CompilationDescription, c.CoverUrl, COUNT(v.VideoID) AS Videos
                FROM compilationtable c LEFT JOIN videotable v ON v.CompilationID = c.CompilationID
                  AND v.UID = c.UID AND v.VideoStatus = 'published' AND v.VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)
                WHERE c.UID = CAST(:id AS UNSIGNED)
                  AND (:ownerView OR v.VideoID IS NOT NULL OR NOT EXISTS (
                      SELECT 1 FROM videotable member_video
                      WHERE member_video.CompilationID = c.CompilationID AND member_video.UID = c.UID
                  ))
                GROUP BY c.CompilationID, c.CompilationTitle, c.CompilationDescription, c.CoverUrl ORDER BY c.CompilationID
                """).param("id", authorId).param("ownerView", ownerView)
                .query((rs, row) -> new Compilation(rs.getString("CompilationID"),
                        rs.getString("CompilationTitle"), rs.getLong("Videos"),
                        rs.getString("CompilationDescription"), "/api/collections/" + rs.getString("CompilationID") + "/cover",
                        rs.getString("CoverUrl") != null && !rs.getString("CoverUrl").isBlank())).list();
    }

    List<String> tags(String id) {
        return jdbc.sql("SELECT t.TagName " + VIDEO_TAGS
                        + " WHERE vt.VideoID = CAST(:id AS UNSIGNED) ORDER BY t.TagID")
                .param("id", id).query(String.class).list();
    }

    List<CollectionEntry> collectionDirectory() {
        return findCollections("", "", CollectionSort.recommend, 0, Integer.MAX_VALUE);
    }

    private long countCollections(String keyword, String tag) {
        var statement = jdbc.sql("""
                SELECT COUNT(*) FROM compilationtable c JOIN usertable u ON u.UID = c.UID
                WHERE
                """ + publicCollectionMember("", "") + collectionSearchFilter(keyword, tag));
        if (!keyword.isEmpty()) statement.param("q", keyword);
        if (!tag.isEmpty()) statement.param("tag", tag);
        return statement.query(Long.class).single();
    }

    private static String publicCollectionMember(String keyword, String tag) {
        return """
                EXISTS (SELECT 1 FROM videotable v
                    WHERE v.CompilationID = c.CompilationID AND v.UID = c.UID
                      AND v.VideoStatus = 'published' AND v.VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)
                """ + searchWhere(keyword, tag) + ")";
    }

    private static String collectionSearchFilter(String keyword, String tag) {
        String keywordFilter = keyword.isEmpty() ? ""
                : " AND (LOCATE(:q, c.CompilationTitle) > 0 OR " + publicCollectionMember(keyword, "") + ")";
        return keywordFilter + (tag.isEmpty() ? "" : " AND " + publicCollectionMember("", tag));
    }

    List<CollectionEntry> findCollections(String keyword, String tag, CollectionSort sort, int offset, int limit) {
        StringBuilder sql = new StringBuilder("""
                WITH public_collections AS (
                    SELECT CompilationID, UID, COUNT(*) AS Videos, MIN(VideoID) AS CoverVideo,
                           MAX(UploadTime) AS Latest
                    FROM videotable
                    WHERE CompilationID IS NOT NULL AND VideoStatus = 'published' AND VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=videotable.VideoID AND approved_a.AuditStatus=1)
                    GROUP BY CompilationID, UID
                )
                SELECT c.CompilationID, c.CompilationTitle, u.UID, u.Name, p.Videos, p.CoverVideo,
                       first_video.VideoTitle AS FirstTitle,
                       (SELECT COUNT(*) FROM subscriptionsummarytable s
                         WHERE s.CollectionID = c.CompilationID) AS Subscribers
                FROM public_collections p
                JOIN compilationtable c ON c.CompilationID = p.CompilationID AND c.UID = p.UID
                JOIN usertable u ON u.UID = c.UID
                JOIN videotable first_video ON first_video.VideoID = p.CoverVideo
                WHERE 1=1
                """).append(collectionSearchFilter(keyword, tag));
        sql.append(" ORDER BY ");
        if (sort == CollectionSort.subscribers) {
            sql.append("Subscribers DESC, ");
        } else if (!keyword.isEmpty()) {
            sql.append("(c.CompilationTitle = :q) DESC, (LOCATE(:q, c.CompilationTitle) > 0) DESC, ");
        }
        sql.append("p.Latest DESC, c.CompilationID DESC LIMIT :limit OFFSET :offset");
        var statement = jdbc.sql(sql.toString()).param("limit", limit).param("offset", offset);
        if (!keyword.isEmpty()) statement.param("q", keyword);
        if (!tag.isEmpty()) statement.param("tag", tag);
        return statement.query((rs, row) -> new CollectionEntry(rs.getString("CompilationID"),
                rs.getString("CompilationTitle"), rs.getString("UID"), rs.getString("Name"),
                rs.getLong("Videos"), rs.getString("CoverVideo"), rs.getString("FirstTitle"),
                rs.getLong("Subscribers"))).list();
    }

    List<CreatorEntry> recommendedCreators() {
        return recommendedCreators(0, Integer.MAX_VALUE);
    }

    List<CreatorEntry> recommendedCreators(int offset, int limit) {
        return jdbc.sql("""
                WITH category_posts AS (
                    SELECT v.UID, v.CategoryID, COUNT(*) AS Posts, MAX(v.UploadTime) AS Latest,
                           SUM(COUNT(*)) OVER (PARTITION BY v.UID) AS TotalPosts,
                           ROW_NUMBER() OVER (PARTITION BY v.UID
                               ORDER BY COUNT(*) DESC, MAX(v.UploadTime) DESC, v.CategoryID) AS MainCategory
                    FROM videotable v
                    WHERE v.VideoStatus = 'published' AND v.VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)
                    GROUP BY v.UID, v.CategoryID
                ), picks AS (
                    SELECT p.*, ROW_NUMBER() OVER (PARTITION BY p.CategoryID
                        ORDER BY p.Latest DESC, p.Posts DESC, p.UID) AS CategoryPosition
                    FROM category_posts p WHERE p.MainCategory = 1
                )
                SELECT u.UID, u.Name, u.Signature, c.CategoryName, p.TotalPosts,
                       (SELECT COUNT(*) FROM relationtable r
                         WHERE r.TargetUID = u.UID AND r.RelationType = 0) AS Followers,
                       sample.VideoID AS SampleVideo, sample.VideoTitle AS SampleTitle
                FROM picks p JOIN usertable u ON u.UID = p.UID
                JOIN videocategorytable c ON c.CategoryID = p.CategoryID
                JOIN videotable sample ON sample.VideoID = (
                     SELECT v.VideoID FROM videotable v
                     WHERE v.UID = p.UID AND v.CategoryID = p.CategoryID
                       AND v.VideoStatus = 'published' AND v.VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)
                     ORDER BY v.UploadTime DESC, v.VideoID DESC LIMIT 1)
                ORDER BY p.CategoryPosition, p.Latest DESC, p.UID
                LIMIT :limit OFFSET :offset
                """).param("limit", limit).param("offset", offset)
                .query((rs, row) -> new CreatorEntry(rs.getString("UID"), rs.getString("Name"),
                        rs.getString("Signature"), rs.getString("CategoryName"), rs.getLong("TotalPosts"),
                        rs.getLong("Followers"), rs.getString("SampleVideo"), rs.getString("SampleTitle"))).list();
    }

    record CollectionEntry(String id, String title, String authorId, String author, long videos,
                           String coverVideoId, String firstTitle, long subscribers) {}
    record CreatorEntry(String id, String name, String signature, String category, long videos, long followers,
                        String sampleVideoId, String sampleVideoTitle) {}

    Optional<LocalDateTime> latestPopularIssue(String kind) {
        return jdbc.sql("""
                SELECT SettlementTime FROM videorankissuetable
                WHERE RankType=:kind ORDER BY SettlementTime DESC LIMIT 1
                """).param("kind", kind).query((rs, row) -> rs.getObject("SettlementTime", LocalDateTime.class)).optional();
    }

    List<PopularEntry> popularScores(String kind, LocalDateTime cutoff, String categoryId, int limit) {
        String categoryFilter = categoryId == null ? "" : " AND CategoryID = CAST(:category AS UNSIGNED)";
        var query = jdbc.sql("""
                WITH ranked AS (
                  SELECT VideoID, RankScore, ROW_NUMBER() OVER (ORDER BY RankScore DESC, VideoID) AS Position
                  FROM videorankscoretable WHERE RankType=:kind AND SettlementTime=:cutoff
                """ + categoryFilter + """
                )
                SELECT catalog.*, ranked.RankScore, ranked.Position FROM ranked
                JOIN (
                """ + PUBLIC_VIDEOS + """
                ) catalog USING (VideoID)
                WHERE ranked.Position <= :limit ORDER BY ranked.Position
                """).param("kind", kind).param("cutoff", cutoff).param("limit", limit);
        if (categoryId != null) query.param("category", categoryId);
        return query.query((rs, row) -> new PopularEntry(readVideo(rs, row), rs.getBigDecimal("RankScore"),
                rs.getLong("Position"), null)).list();
    }

    List<PopularEntry> mustWatch() {
        var items = new java.util.ArrayList<PopularEntry>();
        for (int i = 0; i < MUST_WATCH.size(); i++) {
            var pick = MUST_WATCH.get(i);
            long position = i + 1;
            findVideo(pick.videoId()).ifPresent(video -> items.add(new PopularEntry(video, null, position, pick.reason())));
        }
        return items;
    }

    boolean isMustWatch(String videoId) {
        return MUST_WATCH.stream().anyMatch(pick -> pick.videoId().equals(videoId));
    }

    Long bestSiteRank(String videoId, int limit) {
        // Use the same score and video ID tie-breaker as the public weekly chart.
        long position = jdbc.sql("""
                WITH positions AS (
                    SELECT 1 + (
                        SELECT COUNT(*) FROM videorankscoretable better
                        WHERE better.RankType = entry.RankType AND better.SettlementTime = entry.SettlementTime
                          AND (better.RankScore > entry.RankScore
                            OR (better.RankScore = entry.RankScore AND better.VideoID < entry.VideoID))
                    ) AS Position
                    FROM videorankscoretable entry
                    JOIN videorankissuetable issue
                      ON issue.RankType = entry.RankType AND issue.SettlementTime = entry.SettlementTime
                    WHERE entry.RankType = 'week' AND entry.VideoID = CAST(:id AS UNSIGNED)
                )
                SELECT COALESCE(MIN(Position), 0) FROM positions WHERE Position <= :limit
                """).param("id", videoId).param("limit", limit).query(Long.class).single();
        return position == 0 ? null : position;
    }

    private record MustWatchPick(String videoId, String reason) {}

    private static final List<MustWatchPick> MUST_WATCH = loadMustWatch();

    private static List<MustWatchPick> loadMustWatch() {
        try (var input = new ClassPathResource("must-watch.txt").getInputStream();
             var reader = new java.io.BufferedReader(new java.io.InputStreamReader(input, java.nio.charset.StandardCharsets.UTF_8))) {
            return reader.lines().filter(line -> !line.isBlank() && !line.startsWith("#"))
                    .map(line -> line.split("\\|", 2))
                    .map(parts -> new MustWatchPick(parts[0], parts[1]))
                    .toList();
        } catch (java.io.IOException error) {
            throw new java.io.UncheckedIOException("Could not load the fixed must-watch list", error);
        }
    }

    record PopularEntry(Video video, java.math.BigDecimal score, long position, String reason) {}

    List<Video> collectionVideos(String videoId) {
        return jdbc.sql(PUBLIC_VIDEOS + """
                 AND v.CompilationID = (SELECT CompilationID FROM videotable WHERE VideoID = CAST(:id AS UNSIGNED))
                 ORDER BY v.UploadTime, v.VideoID
                """).param("id", videoId).query(MysqlVideoCatalog::readVideo).list();
    }

    static String visibleComment(String alias, String idColumn, int targetType) {
        return """
                NOT EXISTS (SELECT 1 FROM relationtable b
                    WHERE b.UID=CAST(:viewer AS UNSIGNED) AND b.RelationType=1 AND b.TargetUID=%1$s.UID)
                AND NOT EXISTS (SELECT 1 FROM reporttable p
                    WHERE p.UID=CAST(:viewer AS UNSIGNED) AND p.TargetType=%3$d AND p.TargetID=%1$s.%2$s
                      AND p.ReportTime > CURRENT_TIMESTAMP - INTERVAL 24 HOUR)
                """.formatted(alias, idColumn, targetType).strip();
    }

    CommentPage comments(String videoId, boolean latest, int page, String viewer) {
        return comments(videoId, latest, page, viewer, null);
    }

    CommentPage comments(String videoId, boolean latest, int page, String viewer, String focus) {
        boolean member = viewer != null;
        long total = jdbc.sql("SELECT COUNT(*) FROM commenttable c WHERE VideoID=CAST(:id AS UNSIGNED) AND CommentStatus='active' AND "
                + visibleComment("c", "CommentID", 2)).param("id", videoId).param("viewer", viewer, java.sql.Types.VARCHAR).query(Long.class).single();
        if (jdbc.sql("SELECT EXISTS(SELECT 1 FROM videotable WHERE VideoID=:id AND CommentsClosed)")
                .param("id",videoId).query(Boolean.class).single()) return new CommentPage(total,List.of());
        var comments = jdbc.sql("""
                SELECT c.CommentID, c.UID, u.Name, l.LevelName, %s AS Content, %s AS Tags, c.CommentTime,
                  u.AccountStatus='banned' AS AuthorDeleted, c.UID=v.UID AS AuthorIsUploader,
                  EXISTS (SELECT 1 FROM liketable k WHERE k.UID=v.UID AND k.LikeTargetType=2
                    AND k.LikeTargetID=c.CommentID) AS UploaderLiked,
                  EXISTS (SELECT 1 FROM relationtable f WHERE f.UID=CAST(:viewer AS UNSIGNED)
                    AND f.TargetUID=c.UID AND f.RelationType=0) AS FollowingAuthor,
                  EXISTS (SELECT 1 FROM relationtable f WHERE f.UID=c.UID
                    AND f.TargetUID=CAST(:viewer AS UNSIGNED) AND f.RelationType=0) AS FollowedByAuthor,
                  (c.ImageUrl IS NOT NULL) AS HasImage,
                  (SELECT COUNT(*) FROM liketable k WHERE k.LikeTargetType=2 AND k.LikeTargetID=c.CommentID) AS Likes
                FROM commenttable c JOIN usertable u ON u.UID=c.UID
                JOIN videotable v ON v.VideoID=c.VideoID
                LEFT JOIN userleveltable l ON l.LevelID=u.LevelID
                WHERE c.VideoID=CAST(:id AS UNSIGNED) AND c.CommentStatus='active' AND %s
                AND (:focus IS NULL OR c.CommentID=CAST(:focus AS UNSIGNED))
                ORDER BY
                """.formatted(CommentContent.text("c"), CommentContent.tags("c"), visibleComment("c", "CommentID", 2))
                + (latest ? "" : " Likes DESC, ") + " c.CommentTime DESC, c.CommentID DESC LIMIT :size OFFSET :offset")
                .param("id", videoId).param("viewer", viewer, java.sql.Types.VARCHAR)
                .param("focus", focus, java.sql.Types.VARCHAR)
                .param("size", member ? 20 : 2).param("offset", member ? (page - 1) * 20 : 0)
                .query((rs, row) -> {
                    var replies = replies(rs.getString("CommentID"), focus == null ? 2 : Integer.MAX_VALUE, viewer, false);
                    boolean deleted = rs.getBoolean("AuthorDeleted");
                    return new CommentPreview(rs.getString("CommentID"), rs.getString("UID"),
                        deleted ? "账号已注销" : rs.getString("Name"), deleted ? "Lv0" : rs.getString("LevelName"),
                        rs.getString("Content"), rs.getObject("CommentTime", LocalDateTime.class),
                        rs.getLong("Likes"), rs.getBoolean("HasImage"), replies.isEmpty() ? 0 : replies.get(0).total(), replies,
                        CommentContent.storedTags(rs.getString("Tags")), deleted, !deleted && rs.getBoolean("AuthorIsUploader"),
                        rs.getBoolean("UploaderLiked"), !deleted && rs.getBoolean("FollowingAuthor"),
                        !deleted && rs.getBoolean("FollowedByAuthor"));
                }).list();
        return new CommentPage(total, comments);
    }

    CommentPage focusedComment(String videoId, String kind, String target, String viewer) {
        String root = target;
        if (kind.equals("reply")) {
            root = jdbc.sql("""
                WITH RECURSIVE chain AS (
                  SELECT ReplyID,ReplyTargetType,ReplyTargetID,1 AS depth FROM replytable
                  WHERE ReplyID=CAST(:target AS UNSIGNED) AND ReplyStatus='active'
                  UNION ALL
                  SELECT r.ReplyID,r.ReplyTargetType,r.ReplyTargetID,c.depth+1
                  FROM replytable r JOIN chain c ON c.ReplyTargetType=0 AND c.ReplyTargetID=r.ReplyID
                  WHERE r.ReplyStatus='active' AND c.depth<30
                ) SELECT CAST(ReplyTargetID AS CHAR) FROM chain WHERE ReplyTargetType=1
                """).param("target", target).query(String.class).optional().orElse("0");
        }
        return comments(videoId, false, 1, viewer, root);
    }

    List<ReplyPreview> replies(String commentId, int limit, String viewer, boolean recent) {
        var rows = jdbc.sql("""
                WITH RECURSIVE thread AS (
                  SELECT r.*, 1 AS depth FROM replytable r
                  WHERE r.ReplyTargetType=1 AND r.ReplyTargetID=CAST(:id AS UNSIGNED) AND r.ReplyStatus='active'
                    AND EXISTS (SELECT 1 FROM commenttable c WHERE c.CommentID=r.ReplyTargetID AND %s)
                  UNION ALL
                  SELECT r.*, t.depth+1 FROM replytable r JOIN thread t
                    ON r.ReplyTargetType=0 AND r.ReplyTargetID=t.ReplyID
                  WHERE r.ReplyStatus='active' AND t.depth<30
                )
                SELECT t.ReplyID, t.UID, u.Name, l.LevelName, %s AS Content, %s AS Tags, t.ReplyTime,
                  u.AccountStatus='banned' AS AuthorDeleted, t.UID=v.UID AS AuthorIsUploader,
                  CASE WHEN recipient.AccountStatus='active' THEN recipient.UID END AS ReplyToUserID,
                  CASE WHEN recipient.AccountStatus='banned' THEN '账号已注销' ELSE recipient.Name END AS ReplyToName,
                  (SELECT COUNT(*) FROM liketable k WHERE k.LikeTargetType=3 AND k.LikeTargetID=t.ReplyID) AS Likes,
                  COUNT(*) OVER() AS Total FROM thread t JOIN usertable u ON u.UID=t.UID
                JOIN commenttable root ON root.CommentID=CAST(:id AS UNSIGNED)
                JOIN videotable v ON v.VideoID=root.VideoID
                LEFT JOIN userleveltable l ON l.LevelID=u.LevelID
                LEFT JOIN replytable parent ON t.ReplyTargetType=0 AND parent.ReplyID=t.ReplyTargetID
                LEFT JOIN usertable recipient ON recipient.UID=parent.UID
                WHERE %s
                ORDER BY %s LIMIT :limit
                """.formatted(visibleComment("c", "CommentID", 2), CommentContent.text("t"), CommentContent.tags("t"),
                        visibleComment("t", "ReplyID", 3), recent ? "t.ReplyTime DESC, t.ReplyID DESC" : "t.ReplyTime, t.ReplyID"))
                .param("id", commentId).param("viewer", viewer, java.sql.Types.VARCHAR).param("limit", limit)
                .query((rs, row) -> {
                    boolean deleted = rs.getBoolean("AuthorDeleted");
                    return new ReplyPreview(rs.getString("ReplyID"), rs.getString("UID"),
                        deleted ? "账号已注销" : rs.getString("Name"), deleted ? "Lv0" : rs.getString("LevelName"),
                        rs.getString("Content"), rs.getObject("ReplyTime", LocalDateTime.class),
                        rs.getLong("Likes"), rs.getLong("Total"), CommentContent.storedTags(rs.getString("Tags")),
                        rs.getString("ReplyToUserID"), rs.getString("ReplyToName"), deleted,
                        !deleted && rs.getBoolean("AuthorIsUploader"));
                }).list();
        if (!recent) return rows;
        var chronological = new java.util.ArrayList<>(rows);
        java.util.Collections.reverse(chronological);
        return chronological;
    }

    record CommentPage(long total, List<CommentPreview> items) {}
    record CommentPreview(String id, String userId, String author, String level, String content,
                          LocalDateTime sentAt, long likes, boolean hasImage, long replyCount, List<ReplyPreview> replies,
                          List<CommentContent.Tag> tags, boolean authorDeleted, boolean authorIsUploader,
                          boolean uploaderLiked, boolean followingAuthor, boolean followedByAuthor) {}
    record ReplyPreview(String id, String userId, String author, String level, String content,
                        LocalDateTime sentAt, long likes, long total, List<CommentContent.Tag> tags,
                        String replyToUserId, String replyToName, boolean authorDeleted, boolean authorIsUploader) {}

    Engagement engagement(String id) {
        return jdbc.sql("""
                SELECT
                  (SELECT COUNT(*) FROM liketable WHERE LikeTargetID = CAST(:id AS UNSIGNED) AND LikeTargetType = 0) AS Likes,
                  (SELECT COALESCE(-SUM(CoinChange), 0) FROM coinrecordtable WHERE VideoID = CAST(:id AS UNSIGNED) AND CoinChange < 0) AS Coins,
                  (SELECT COUNT(DISTINCT f.UID) FROM collectvideotable cv
                   JOIN favourittable f USING (FavouritID) WHERE cv.VideoID = CAST(:id AS UNSIGNED)) AS Favorites,
                  (SELECT COUNT(*) FROM forwardtable WHERE VideoID = CAST(:id AS UNSIGNED)) AS Shares
                """).param("id", id).query((rs, row) -> new Engagement(rs.getLong("Likes"), rs.getLong("Coins"),
                        rs.getLong("Favorites"), rs.getLong("Shares"))).single();
    }

    List<Danmaku> danmaku(String id) {
        return jdbc.sql("""
                SELECT DanmakuID, SenderID AS UID, DanmakuContent AS Content, VideoTimeStamp AS VideoTimestamp, SendTime, DisplayMode, FontSize, Color
                FROM danmakuinformationview
                WHERE VideoID = CAST(:id AS UNSIGNED) AND DanmakuStatus = 'active'
                ORDER BY SendTime, DanmakuID
                """).param("id", id).query((rs, row) -> new Danmaku(rs.getString("DanmakuID"), rs.getString("UID"),
                        rs.getString("Content"), rs.getInt("VideoTimestamp"), rs.getObject("SendTime", LocalDateTime.class),
                        rs.getString("DisplayMode"), rs.getString("FontSize"), rs.getString("Color"))).list();
    }

    record Engagement(long like, long coin, long favorite, long share) {}
    record Danmaku(String id, String userId, String content, int timestamp, LocalDateTime sentAt,
                   String mode, String size, String color) {}

    private static Video readVideo(java.sql.ResultSet rs, int row) throws java.sql.SQLException {
        return new Video(rs.getString("VideoID"), rs.getString("VideoTitle"), rs.getString("VideoDescription"),
                rs.getString("Name"), rs.getString("UID"), rs.getString("CategoryID"), rs.getString("CategoryName"),
                rs.getInt("VideoDuration"), rs.getLong("Plays"), rs.getLong("Danmaku"),
                rs.getObject("UploadTime", LocalDateTime.class), rs.getString("CoverUrl"),
                rs.getString("VideoContent"), rs.getString("CompilationTitle"), rs.getString("CompilationOwner"),
                rs.getString("CompilationDescription"), rs.getInt("Statement"));
    }

    static LocalDate today() {
        return LocalDate.now(ZoneId.of("Asia/Shanghai"));
    }

    enum Sort { recommend, latest, popular, danmaku, favorites, sequence, reverse }
    enum UserSort { defaultOrder, followersDesc, followersAsc, levelDesc, levelAsc }
    enum CollectionSort { recommend, subscribers }
    record SearchUser(String id, String name, String signature, String level, long followers, long videos) {}
    record SearchResult(long totalVideos, long totalUsers, long totalCollections, List<SearchUser> users, boolean hasMore) {}
    record Category(String id, String name) {}
    record Author(String id, String name, String signature, String headUrl, String birthday,
                  String level, long following, long followers, long videos) {}
    record Compilation(String id, String title, long videos, String description, String coverUrl, boolean customCover) {
        Compilation(String id, String title, long videos) {
            this(id, title, videos, null, "/api/collections/" + id + "/cover", false);
        }
    }

    String compilationCover(String id, String viewer) {
        return jdbc.sql("""
                SELECT COALESCE(NULLIF(TRIM(c.CoverUrl), ''),
                    (SELECT v.CoverUrl FROM videotable v WHERE v.CompilationID=c.CompilationID
                      AND v.UID=c.UID AND v.VideoStatus='published' AND v.VisibleStatus='public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)
                     ORDER BY v.VideoID LIMIT 1)) AS Cover
                FROM compilationtable c WHERE c.CompilationID=CAST(:id AS UNSIGNED)
                  AND (c.UID=CAST(:viewer AS UNSIGNED) OR EXISTS
                    (SELECT 1 FROM videotable v WHERE v.CompilationID=c.CompilationID AND v.UID=c.UID
                       AND v.VideoStatus='published' AND v.VisibleStatus='public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)))
                """).param("id", id).param("viewer", viewer, java.sql.Types.VARCHAR)
                .query((rs, row) -> rs.getString("Cover")).list().stream().filter(java.util.Objects::nonNull)
                .findFirst().orElse(null);
    }
    String favoriteCover(String id, String viewer) {
        return jdbc.sql("""
                SELECT CoverUrl FROM favourittable WHERE FavouritID=CAST(:id AS UNSIGNED)
                  AND (VisibleState=1 OR UID=CAST(:viewer AS UNSIGNED))
                  AND NULLIF(TRIM(CoverUrl), '') IS NOT NULL
                """).param("id", id).param("viewer", viewer, java.sql.Types.VARCHAR)
                .query(String.class).optional().orElse(null);
    }

    record Video(String id, String title, String description, String author, String authorId, String categoryId,
                 String category, int duration, long plays, long danmaku, LocalDateTime publishedAt,
                 String coverPath, String videoPath, String compilation, String compilationOwner, String compilationDescription, int statement) {}
    record Query(String categoryId, String authorId, String compilationId, String keyword, String tag, Sort sort, int offset, int limit) {}
}
