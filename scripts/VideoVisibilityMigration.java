import java.sql.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

/** Manual, explicitly approved migration; never runs on application startup. */
public class VideoVisibilityMigration {
    private static final String ROUTINE = "sp_submit_video_audit_with_tags";
    private static final String OLD_GUARD = """
         IF v_state='published' AND p_visible IS NOT NULL AND v_visible<>p_visible THEN
          SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Change published video visibility outside audit';
         END IF;
         IF v_state='draft' AND p_visible IS NOT NULL AND v_visible<>p_visible THEN
        """;
    private static final String NEW_GUARD = """
         IF v_state IN ('draft','published') AND p_visible IS NOT NULL AND v_visible<>p_visible THEN
        """;
    private static final String VISIBILITY_ONLY = """

         -- Visibility is an owner setting, not a change to reviewed content.
         IF v_state='published' AND (
          (v_request IS NOT NULL AND EXISTS (
           SELECT 1 FROM videopendingaudittable p WHERE p.PendingAuditID=v_request
            AND BINARY p.VideoTitle <=> BINARY TRIM(p_title)
            AND BINARY COALESCE(p.VideoDescription,'') <=> BINARY COALESCE(p_description,'')
            AND BINARY p.CoverUrl <=> BINARY p_cover
            AND BINARY p.VideoContent <=> BINARY p_content
            AND p.Statement <=> p_statement AND p.CategoryID <=> p_category
            AND p.CompilationID <=> p_compilation AND p.VideoDuration <=> p_duration
            AND (p_tags IS NULL OR (JSON_CONTAINS(p.PendingTags,p_tags) AND JSON_CONTAINS(p_tags,p.PendingTags)))
          )) OR
          (v_request IS NULL AND EXISTS (
           SELECT 1 FROM videotable v WHERE v.VideoID=v_video
            AND BINARY v.VideoTitle <=> BINARY TRIM(p_title)
            AND BINARY COALESCE(v.VideoDescription,'') <=> BINARY COALESCE(p_description,'')
            AND BINARY v.CoverUrl <=> BINARY p_cover
            AND BINARY v.VideoContent <=> BINARY p_content
            AND v.Statement <=> p_statement AND v.CategoryID <=> p_category
            AND v.CompilationID <=> p_compilation AND v.VideoDuration <=> p_duration
            AND (p_tags IS NULL OR (
             JSON_LENGTH(p_tags)=(SELECT COUNT(*) FROM videotagtable vt WHERE vt.VideoID=v_video)
             AND NOT EXISTS (
              SELECT 1 FROM JSON_TABLE(p_tags,'$[*]' COLUMNS(tag_name VARCHAR(200) PATH '$')) supplied
              WHERE NOT EXISTS (SELECT 1 FROM videotagtable vt JOIN tagtable t ON t.TagID=vt.TagID
               WHERE vt.VideoID=v_video AND BINARY t.TagName=BINARY supplied.tag_name)
             )
            ))
          ))
         ) THEN
          COMMIT;
          SELECT v_video AS VideoID,v_request AS RequestID,v_audit AS AuditID;
          LEAVE visibility_submission;
         END IF;
        """;

    public static void main(String[] args) throws Exception {
        var options = List.of(args);
        var p = new Properties();
        for (String file : List.of(".local/application.properties", ".local/application.override.properties")) {
            if (Files.exists(Path.of(file))) try (var reader = Files.newBufferedReader(Path.of(file))) { p.load(reader); }
        }
        try (var db = DriverManager.getConnection(p.getProperty("spring.datasource.url", "jdbc:mysql://127.0.0.1:3306/bilibili?characterEncoding=UTF-8"),
                p.getProperty("spring.datasource.username", "root"), p.getProperty("spring.datasource.password", ""))) {
            try (var s = db.createStatement(); var r = s.executeQuery("SHOW CREATE PROCEDURE " + ROUTINE)) {
                r.next();
                String routineMode = r.getString("sql_mode");
                try (var settings = db.createStatement()) {
                    settings.execute("SET SESSION sql_mode='" + routineMode.replace("'", "''") + "'");
                }
            }
            String original = routine(db);
            String candidate = updated(original);
            if (options.contains("--verify")) verify(db, candidate);
            if (!options.contains("--apply")) {
                System.out.println("Validated visibility change. Use --apply only after explicit approval.");
                return;
            }
            if (candidate.equals(original)) {
                System.out.println("Visibility rule already applied.");
                return;
            }
            // Refuse to overwrite a concurrent change made since inspection/verification.
            if (!routine(db).equals(original)) throw new IllegalStateException("Routine changed during verification");
            Path backup = Path.of(".local", "video-visibility-before-" + System.currentTimeMillis() + ".sql");
            String mode = scalar(db, "SELECT @@SESSION.sql_mode");
            Files.writeString(backup, "-- Definition before approved visibility migration\nSET SESSION sql_mode='"
                    + mode.replace("'", "''") + "';\nDELIMITER $$\nDROP PROCEDURE IF EXISTS " + ROUTINE + "$$\n"
                    + original + "$$\nDELIMITER ;\n", StandardCharsets.UTF_8);
            try {
                run(db, "DROP PROCEDURE " + ROUTINE);
                run(db, candidate);
                if (!routine(db).equals(candidate)) throw new SQLException("Routine verification failed");
            } catch (SQLException error) {
                try { run(db, "DROP PROCEDURE IF EXISTS " + ROUTINE); run(db, original); }
                catch (SQLException restore) { error.addSuppressed(restore); }
                throw error;
            }
            System.out.println("Applied visibility rule; backup: " + backup);
        }
    }

    static String updated(String original) {
        if (original.contains("LEAVE visibility_submission;")) return original;
        String result = original;
        if (!result.contains(NEW_GUARD)) {
            if (!result.contains(OLD_GUARD) || result.indexOf(OLD_GUARD) != result.lastIndexOf(OLD_GUARD)) {
                throw new IllegalStateException("Unexpected visibility guard; manual review required");
            }
            result = result.replace(OLD_GUARD, NEW_GUARD);
        }
        String update = "  UPDATE videotable SET VisibleStatus=p_visible WHERE VideoID=v_video;\n END IF;";
        if (!result.contains(update) || !result.contains("\nBEGIN\n")) throw new IllegalStateException("Unexpected submission body");
        return result.replace("\nBEGIN\n", "\nvisibility_submission: BEGIN\n").replace(update, update + "\n" + VISIBILITY_ONLY);
    }

    static void verify(Connection db, String candidate) throws SQLException {
        String production = scalar(db, "SELECT DATABASE()");
        String fixture = "video_visibility_check_" + UUID.randomUUID().toString().replace("-", "");
        run(db, "CREATE DATABASE " + fixture);
        try {
            run(db, "USE " + fixture);
            for (String sql : List.of(
                "CREATE TABLE userleveltable(LevelID INT PRIMARY KEY,LevelName VARCHAR(10))",
                "CREATE TABLE usertable(UID BIGINT UNSIGNED PRIMARY KEY,LevelID INT,AccountStatus VARCHAR(10))",
                "CREATE TABLE videocategorytable(CategoryID BIGINT UNSIGNED PRIMARY KEY)",
                "CREATE TABLE compilationtable(CompilationID BIGINT UNSIGNED PRIMARY KEY,UID BIGINT UNSIGNED)",
                "CREATE TABLE videotable(VideoID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,UID BIGINT UNSIGNED,VideoTitle VARCHAR(80),CategoryID BIGINT UNSIGNED,VideoDuration INT,VideoStatus VARCHAR(10),VisibleStatus VARCHAR(10),VideoContent VARCHAR(255),UploadTime DATETIME,VideoDescription TEXT,CoverUrl VARCHAR(255),Statement TINYINT,CompilationID BIGINT UNSIGNED)",
                "CREATE TABLE tagtable(TagID BIGINT UNSIGNED PRIMARY KEY,TagName VARCHAR(200))",
                "CREATE TABLE videotagtable(VideoID BIGINT UNSIGNED,TagID BIGINT UNSIGNED,PRIMARY KEY(VideoID,TagID))",
                "CREATE TABLE videopendingaudittable(PendingAuditID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,VideoID BIGINT UNSIGNED,UID BIGINT UNSIGNED,VideoTitle VARCHAR(80),VideoDescription TEXT,CoverUrl VARCHAR(255),VideoContent VARCHAR(255),Statement TINYINT,CategoryID BIGINT UNSIGNED,CompilationID BIGINT UNSIGNED,VideoDuration INT,SubmitTime DATETIME,PendingTags JSON)",
                "CREATE TABLE audittable(AuditID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,TargetID BIGINT UNSIGNED,TargetType TINYINT,AuditStatus TINYINT,ReviewerUID BIGINT UNSIGNED,AuditReason VARCHAR(255),AuditTime DATETIME)",
                "INSERT INTO userleveltable VALUES(1,'Lv2')",
                "INSERT INTO usertable VALUES(1,1,'active'),(2,1,'active')",
                "INSERT INTO videocategorytable VALUES(1)")) run(db, sql);
            run(db, candidate);
            call(db, "NULL", "private", "private-new");
            check("private".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=1")), "new private upload");
            call(db, "NULL", "public", "public-new");
            check("public".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=2")), "new public upload");
            // A published original must stay intact while edited content enters audit.
            run(db, "INSERT INTO videotable VALUES(3,1,'original',1,20,'published','public','original.mp4',NOW(),'description','cover.jpg',1,NULL)");
            run(db, "INSERT INTO tagtable VALUES(1,'tag')");
            run(db, "INSERT INTO videotagtable VALUES(3,1)");
            call(db, "3", "private", "original");
            check("private".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=3")), "visibility-only public to private");
            call(db, "3", "public", "original");
            check("public".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=3")), "visibility-only private to public");
            check("published".equals(scalar(db, "SELECT VideoStatus FROM videotable WHERE VideoID=3")), "visibility-only remains published");
            check("0".equals(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable WHERE VideoID=3")), "visibility-only has no pending request");
            check("2".equals(scalar(db, "SELECT COUNT(*) FROM audittable")), "visibility-only adds no audit");
            call(db, "3", "private", "private-edit");
            check("private".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=3")), "published public to private");
            check("original".equals(scalar(db, "SELECT VideoTitle FROM videotable WHERE VideoID=3")), "original title preserved");
            check("original.mp4".equals(scalar(db, "SELECT VideoContent FROM videotable WHERE VideoID=3")), "original content preserved");
            check("private-edit".equals(scalar(db, "SELECT VideoTitle FROM videopendingaudittable WHERE VideoID=3")), "edited title pending review");
            run(db, "UPDATE videopendingaudittable SET SubmitTime='2020-01-01' WHERE VideoID=3");
            call(db, "3", "public", "private-edit");
            check("2020-01-01 00:00:00".equals(scalar(db, "SELECT SubmitTime FROM videopendingaudittable WHERE VideoID=3")), "visibility-only preserves an existing pending review");
            call(db, "3", "public", "public-edit");
            check("public".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=3")), "published private to public");
            check("1".equals(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable WHERE VideoID=3")), "pending edit deduplication");
            check("3".equals(scalar(db, "SELECT COUNT(*) FROM audittable WHERE AuditStatus=0")), "review still required");
            expectDenied(db, "CALL " + ROUTINE + "(2,3,'intruder','description','cover.jpg','edit.mp4',1,1,NULL,20,'private',JSON_ARRAY('tag'))");
            check("public".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=3")), "ownership enforced");
            run(db, "INSERT INTO compilationtable VALUES(1,2)");
            expectDenied(db, "CALL " + ROUTINE + "(1,3,'invalid','description','cover.jpg','edit.mp4',1,1,1,20,'private',JSON_ARRAY('tag'))");
            check("public".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=3")), "invalid submission preserves visibility");
            run(db, "CREATE TRIGGER reject_fixture_edit BEFORE UPDATE ON videopendingaudittable FOR EACH ROW BEGIN IF NEW.VideoTitle='force-reject' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Fixture rejection'; END IF; END");
            expectDenied(db, "CALL " + ROUTINE + "(1,3,'force-reject','description','cover.jpg','edit.mp4',1,1,NULL,20,'private',JSON_ARRAY('tag'))");
            check("public".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=3")), "later failure rolls back visibility update");
            check("public-edit".equals(scalar(db, "SELECT VideoTitle FROM videopendingaudittable WHERE VideoID=3")), "later failure preserves previous pending content");
            call(db, "1", "public", "draft-edit");
            check("public".equals(scalar(db, "SELECT VisibleStatus FROM videotable WHERE VideoID=1")), "draft visibility change");
            run(db, "INSERT INTO videotable VALUES(4,1,'empty-description',1,20,'published','public','empty-description.mp4',NOW(),NULL,'cover.jpg',1,NULL)");
            run(db, "INSERT INTO videotagtable VALUES(4,1)");
            run(db, "CALL " + ROUTINE + "(1,4,'empty-description','','cover.jpg','empty-description.mp4',1,1,NULL,20,'private',JSON_ARRAY('tag'))");
            check("0".equals(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable WHERE VideoID=4")), "empty description does not trigger review");
            run(db, "CALL " + ROUTINE + "(1,4,'empty-description','','cover.jpg','empty-description.mp4',1,1,NULL,20,'public',JSON_ARRAY('changed-tag'))");
            check("1".equals(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable WHERE VideoID=4")), "tag-only content edit requires review");
            run(db, "INSERT INTO videotable VALUES(5,1,'ordered-tags',1,20,'published','public','ordered-tags.mp4',NOW(),'description','cover.jpg',1,NULL)");
            run(db, "INSERT INTO tagtable VALUES(2,'other-tag')");
            run(db, "INSERT INTO videotagtable VALUES(5,1),(5,2)");
            run(db, "CALL " + ROUTINE + "(1,5,'ordered-tags','description','cover.jpg','ordered-tags.mp4',1,1,NULL,20,'private',JSON_ARRAY('other-tag','tag'))");
            check("0".equals(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable WHERE VideoID=5")), "tag order does not trigger review");
            run(db, "UPDATE videotable SET VideoStatus='removed' WHERE VideoID=5");
            run(db, "CALL " + ROUTINE + "(1,5,'ordered-tags','description','cover.jpg','ordered-tags.mp4',1,1,NULL,20,'public',JSON_ARRAY('other-tag','tag'))");
            check("draft".equals(scalar(db, "SELECT VideoStatus FROM videotable WHERE VideoID=5")), "removed video requires fresh review");
            check("1".equals(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable WHERE VideoID=5")), "removed visibility change cannot bypass review");
            System.out.println("PASS: visibility-only changes in both directions create no audit, preserve published status and existing pending review; content edits still require audit; ownership and rollback enforced.");
        } finally {
            run(db, "USE `" + production.replace("`", "``") + "`");
            run(db, "DROP DATABASE " + fixture);
        }
    }

    static void call(Connection db, String id, String visibility, String title) throws SQLException {
        run(db, "CALL " + ROUTINE + "(1," + id + ",'" + title + "','description','cover.jpg','" + title
                + ".mp4',1,1,NULL,20,'" + visibility + "',JSON_ARRAY('tag'))");
    }
    static void expectDenied(Connection db, String sql) throws SQLException {
        try { run(db, sql); } catch (SQLException error) { if ("45000".equals(error.getSQLState())) return; throw error; }
        throw new AssertionError("Expected submission rejection");
    }
    static void check(boolean condition, String label) { if (!condition) throw new AssertionError(label); }
    static String routine(Connection db) throws SQLException {
        try (var s = db.createStatement(); var r = s.executeQuery("SHOW CREATE PROCEDURE " + ROUTINE)) {
            r.next(); return r.getString(3);
        }
    }
    static String scalar(Connection db, String sql) throws SQLException {
        try (var s = db.createStatement(); var r = s.executeQuery(sql)) { r.next(); return r.getString(1); }
    }
    static void run(Connection db, String sql) throws SQLException { try (var s = db.createStatement()) { s.execute(sql); } }
}
