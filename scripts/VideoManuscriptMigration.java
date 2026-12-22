import java.sql.*;
import java.util.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;

/** Explicitly approved, manual migration. Never runs during application startup. */
public class VideoManuscriptMigration {
    public static void main(String[] args) throws Exception {
        var properties = new Properties();
        for (String name : List.of(".local/application.properties", ".local/application.override.properties")) {
            if (Files.exists(Path.of(name))) try (var reader = Files.newBufferedReader(Path.of(name))) { properties.load(reader); }
        }
        try (var db = DriverManager.getConnection(properties.getProperty("spring.datasource.url", "jdbc:mysql://127.0.0.1:3306/bilibili?characterEncoding=UTF-8"),
                properties.getProperty("spring.datasource.username", "root"), properties.getProperty("spring.datasource.password", ""))) {
            String original;
            try (var statement = db.createStatement(); var result = statement.executeQuery("SHOW CREATE PROCEDURE sp_submit_video_audit_with_tags")) {
                result.next(); original = result.getString(3);
            }
            String updated = editablePendingProcedure(original);
            var changes = new ArrayList<String>();
            for (var entry : Map.of("coinrecordtable", "fk_coin_video", "experiencerecordtable", "fk_exp_video",
                    "videopendingaudittable", "fk_pending_video", "videoplaysessiontable", "fk_play_session_video").entrySet()) {
                String rule = entry.getKey().equals("coinrecordtable") || entry.getKey().equals("experiencerecordtable") ? "SET NULL" : "CASCADE";
                try (var statement = db.prepareStatement("SELECT CONSTRAINT_NAME,DELETE_RULE,UPDATE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME=? AND REFERENCED_TABLE_NAME='videotable'")) {
                    statement.setString(1, entry.getKey());
                    try (var rows = statement.executeQuery()) {
                        if (!rows.next()) throw new IllegalStateException("Video foreign key is missing: " + entry.getKey());
                        if (!rule.equals(rows.getString(2))) changes.add("ALTER TABLE " + entry.getKey() + " DROP FOREIGN KEY `" + rows.getString(1)
                                + "`, ADD CONSTRAINT " + entry.getValue() + "_owner_delete FOREIGN KEY (VideoID) REFERENCES videotable(VideoID) ON DELETE "
                                + rule + " ON UPDATE " + rows.getString(3));
                    }
                }
            }
            boolean auditMigrated;
            try (var statement = db.createStatement(); var rows = statement.executeQuery("SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='audittable' AND CONSTRAINT_NAME='chk_audit_status_owner_delete'")) {
                rows.next(); auditMigrated = rows.getInt(1) > 0;
            }
            if (!auditMigrated) changes.add("ALTER TABLE audittable DROP CHECK chk_audit_status, DROP CHECK ck_audit_completion, "
                    + "ADD CONSTRAINT chk_audit_status_owner_delete CHECK (AuditStatus IN (0,1,2,3)), "
                    + "ADD CONSTRAINT ck_audit_completion_owner_delete CHECK ((AuditStatus=0 AND AuditTime IS NULL) OR "
                    + "(AuditStatus IN (1,2) AND ReviewerUID IS NOT NULL AND AuditTime IS NOT NULL) OR (AuditStatus=3 AND AuditTime IS NOT NULL))");
            changes.add("DROP PROCEDURE IF EXISTS sp_delete_own_video");
            changes.add(deleteProcedure());
            changes.add("DROP PROCEDURE sp_submit_video_audit_with_tags");
            changes.add(updated);
            if (!List.of(args).contains("--apply")) { System.out.println("Migration validated. Re-run with --apply after explicit approval."); return; }
            Path backup = Path.of(".local", "video-manuscript-rules-" + System.currentTimeMillis() + ".sql");
            var backupText = new StringBuilder("-- Schema definitions before the approved migration.\nDELIMITER $$\n");
            for (String table : List.of("audittable", "coinrecordtable", "experiencerecordtable", "videopendingaudittable", "videoplaysessiontable")) {
                try (var statement = db.createStatement(); var result = statement.executeQuery("SHOW CREATE TABLE " + table)) {
                    result.next(); backupText.append(result.getString(2)).append("$$\n");
                }
            }
            backupText.append(original).append("$$\nDELIMITER ;\n");
            Files.writeString(backup, backupText, StandardCharsets.UTF_8);
            try {
                for (String sql : changes) try (var statement = db.createStatement()) { statement.execute(sql); }
            } catch (SQLException error) {
                // DDL is not transactional. At least restore the original submit routine if replacement failed.
                try (var statement = db.createStatement()) {
                    statement.execute("DROP PROCEDURE IF EXISTS sp_submit_video_audit_with_tags");
                    statement.execute(original);
                } catch (SQLException restore) { error.addSuppressed(restore); }
                throw error;
            }
            System.out.println("Applied video edit/delete rules. Definitions backed up at " + backup);
        }
    }

    static String editablePendingProcedure(String original) {
        if (original.contains("UPDATE videopendingaudittable SET VideoTitle=TRIM(p_title)")) return original;
        String begin = " IF EXISTS(SELECT 1 FROM audittable a JOIN videopendingaudittable p ON a.TargetType=1 AND a.TargetID=p.PendingAuditID WHERE p.VideoID=v_video AND a.AuditStatus=0) THEN";
        int start = original.indexOf(begin);
        if (start < 0) throw new IllegalStateException("Unexpected submit routine. Manual review required.");
        int end = original.indexOf(" END IF;", start) + " END IF;".length();
        if (end < start) throw new IllegalStateException("Unexpected pending guard");
        String result = original.substring(0, start) + " SELECT p.PendingAuditID,a.AuditID INTO v_request,v_audit FROM videopendingaudittable p JOIN audittable a ON a.TargetType=1 AND a.TargetID=p.PendingAuditID WHERE p.VideoID=v_video AND a.AuditStatus=0 ORDER BY p.SubmitTime DESC LIMIT 1 FOR UPDATE;" + original.substring(end);
        String insert = " INSERT INTO videopendingaudittable(";
        int insertAt = result.indexOf(insert);
        int commitAt = result.indexOf(" COMMIT;", insertAt);
        if (insertAt < 0 || commitAt < 0) throw new IllegalStateException("Unexpected submit statements");
        return result.substring(0, insertAt) + "\n IF v_request IS NOT NULL THEN\n"
                + " UPDATE videopendingaudittable SET VideoTitle=TRIM(p_title),VideoDescription=p_description,CoverUrl=p_cover,VideoContent=p_content,Statement=p_statement,CategoryID=p_category,CompilationID=p_compilation,VideoDuration=p_duration,SubmitTime=NOW(),PendingTags=p_tags WHERE PendingAuditID=v_request;\n"
                + " ELSE\n" + result.substring(insertAt, commitAt) + " END IF;\n" + result.substring(commitAt);
    }

    static String deleteProcedure() {
        return """
            CREATE PROCEDURE sp_delete_own_video(IN p_uid BIGINT UNSIGNED, IN p_video BIGINT UNSIGNED)
            BEGIN
              DECLARE v_owner BIGINT UNSIGNED DEFAULT NULL;
              DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
              START TRANSACTION;
              SELECT UID INTO v_owner FROM videotable WHERE VideoID=p_video FOR UPDATE;
              IF v_owner IS NULL OR v_owner<>p_uid THEN
                SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Own video required';
              END IF;
              UPDATE audittable a JOIN videopendingaudittable p ON a.TargetType=1 AND a.TargetID=p.PendingAuditID
              SET a.AuditStatus=3,a.AuditReason='Video permanently deleted by its owner',a.AuditTime=NOW()
              WHERE p.VideoID=p_video AND a.AuditStatus=0;
              DELETE FROM liketable WHERE LikeTargetType=0 AND LikeTargetID=p_video;
              DELETE FROM videotable WHERE VideoID=p_video AND UID=p_uid;
              COMMIT;
            END
            """;
    }
}
