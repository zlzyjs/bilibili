import java.sql.*;
import java.util.*;
import java.nio.file.*;

/** Uses synthetic data in an isolated schema and removes that schema on completion. */
public class VideoManuscriptDatabaseCheck {
    public static void main(String[] args) throws Exception {
        if (!List.of(args).contains("--run-fixture")) throw new IllegalArgumentException("Explicit --run-fixture required");
        var properties = new Properties();
        for (String path : List.of(".local/application.properties", ".local/application.override.properties")) {
            if (Files.exists(Path.of(path))) try (var reader = Files.newBufferedReader(Path.of(path))) { properties.load(reader); }
        }
        try (var db = DriverManager.getConnection(properties.getProperty("spring.datasource.url", "jdbc:mysql://127.0.0.1:3306/bilibili?characterEncoding=UTF-8"),
                properties.getProperty("spring.datasource.username", "root"), properties.getProperty("spring.datasource.password", ""))) {
            String submit = routine(db, "sp_submit_video_audit_with_tags");
            String delete = routine(db, "sp_delete_own_video");
            String schema = "video_manuscript_check_" + UUID.randomUUID().toString().replace("-", "");
            run(db, "CREATE DATABASE " + schema);
            try {
                run(db, "USE " + schema);
                for (String sql : List.of(
                    "CREATE TABLE userleveltable(LevelID INT PRIMARY KEY,LevelName VARCHAR(10))",
                    "CREATE TABLE usertable(UID BIGINT UNSIGNED PRIMARY KEY,LevelID INT,AccountStatus VARCHAR(10))",
                    "CREATE TABLE videocategorytable(CategoryID BIGINT UNSIGNED PRIMARY KEY)",
                    "CREATE TABLE compilationtable(CompilationID BIGINT UNSIGNED PRIMARY KEY,UID BIGINT UNSIGNED)",
                    "CREATE TABLE videotable(VideoID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,UID BIGINT UNSIGNED,VideoTitle VARCHAR(80),CategoryID BIGINT UNSIGNED,VideoDuration INT,VideoStatus VARCHAR(10),VisibleStatus VARCHAR(10),VideoContent VARCHAR(255),UploadTime DATETIME)",
                    "CREATE TABLE videopendingaudittable(PendingAuditID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,VideoID BIGINT UNSIGNED,UID BIGINT UNSIGNED,VideoTitle VARCHAR(80),VideoDescription TEXT,CoverUrl VARCHAR(255),VideoContent VARCHAR(255),Statement TINYINT,CategoryID BIGINT UNSIGNED,CompilationID BIGINT UNSIGNED,VideoDuration INT,SubmitTime DATETIME,PendingTags JSON,FOREIGN KEY(VideoID) REFERENCES videotable(VideoID) ON DELETE CASCADE)",
                    "CREATE TABLE audittable(AuditID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,TargetID BIGINT UNSIGNED,TargetType TINYINT,AuditStatus TINYINT,ReviewerUID BIGINT UNSIGNED,AuditReason VARCHAR(255),AuditTime DATETIME,CHECK(AuditStatus IN(0,1,2,3)),CHECK((AuditStatus=0 AND AuditTime IS NULL) OR (AuditStatus IN(1,2) AND ReviewerUID IS NOT NULL AND AuditTime IS NOT NULL) OR (AuditStatus=3 AND AuditTime IS NOT NULL)))",
                    "CREATE TABLE coinrecordtable(ID INT PRIMARY KEY,VideoID BIGINT UNSIGNED NULL,Amount INT,FOREIGN KEY(VideoID) REFERENCES videotable(VideoID) ON DELETE SET NULL)",
                    "CREATE TABLE experiencerecordtable(ID INT PRIMARY KEY,VideoID BIGINT UNSIGNED NULL,Amount INT,FOREIGN KEY(VideoID) REFERENCES videotable(VideoID) ON DELETE SET NULL)",
                    "CREATE TABLE videoplaysessiontable(ID INT PRIMARY KEY,VideoID BIGINT UNSIGNED,FOREIGN KEY(VideoID) REFERENCES videotable(VideoID) ON DELETE CASCADE)",
                    "CREATE TABLE liketable(LikeTargetType INT,LikeTargetID BIGINT UNSIGNED)",
                    "CREATE TRIGGER guard_pending_delete BEFORE DELETE ON videopendingaudittable FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Direct withdrawal forbidden'",
                    "INSERT INTO userleveltable VALUES(1,'Lv2')",
                    "INSERT INTO usertable VALUES(1,1,'active'),(2,1,'active')",
                    "INSERT INTO videocategorytable VALUES(1)")) run(db, sql);
                run(db, submit);
                run(db, delete);
                String arguments = "1,NULL,'initial','description','cover.jpg','video.mp4',1,1,NULL,20,'public',JSON_ARRAY('tag')";
                run(db, "CALL sp_submit_video_audit_with_tags(" + arguments + ")");
                run(db, "CALL sp_submit_video_audit_with_tags(1,1,'edited','new description','new.jpg','new.mp4',1,1,NULL,30,'public',JSON_ARRAY('new-tag'))");
                check(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable") == 1, "duplicate pending request");
                check(scalar(db, "SELECT COUNT(*) FROM audittable") == 1, "duplicate audit");
                check(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable WHERE VideoTitle='edited' AND VideoDuration=30 AND JSON_CONTAINS(PendingTags,JSON_QUOTE('new-tag'))") == 1, "pending edit not saved");
                run(db, "INSERT INTO coinrecordtable VALUES(1,1,2)");
                run(db, "INSERT INTO experiencerecordtable VALUES(1,1,5)");
                run(db, "INSERT INTO videoplaysessiontable VALUES(1,1)");
                boolean denied = false;
                try { run(db, "CALL sp_delete_own_video(2,1)"); } catch (SQLException expected) { denied = true; }
                check(denied && scalar(db, "SELECT COUNT(*) FROM videotable") == 1, "ownership protection");
                run(db, "CALL sp_delete_own_video(1,1)");
                check(scalar(db, "SELECT COUNT(*) FROM videotable") == 0, "video deletion");
                check(scalar(db, "SELECT COUNT(*) FROM videopendingaudittable") == 0, "audit content deletion");
                check(scalar(db, "SELECT COUNT(*) FROM coinrecordtable WHERE VideoID IS NULL AND Amount=2") == 1, "coin history preservation");
                check(scalar(db, "SELECT COUNT(*) FROM experiencerecordtable WHERE VideoID IS NULL AND Amount=5") == 1, "experience history preservation");
                check(scalar(db, "SELECT COUNT(*) FROM audittable WHERE AuditStatus=3") == 1, "audit cancellation history");
                check(scalar(db, "SELECT COUNT(*) FROM videoplaysessiontable") == 0, "play session cleanup");
                System.out.println("Database fixture passed: pending editing, ownership, deletion, audit history and financial history.");
            } finally { run(db, "DROP DATABASE " + schema); }
        }
    }
    static String routine(Connection db, String name) throws SQLException {
        try (var statement = db.createStatement(); var result = statement.executeQuery("SHOW CREATE PROCEDURE " + name)) { result.next(); return result.getString(3); }
    }
    static void run(Connection db, String sql) throws SQLException { try (var statement = db.createStatement()) { statement.execute(sql); } }
    static long scalar(Connection db, String sql) throws SQLException { try (var statement = db.createStatement(); var result = statement.executeQuery(sql)) { result.next(); return result.getLong(1); } }
    static void check(boolean valid, String name) { if (!valid) throw new AssertionError(name); }
}
