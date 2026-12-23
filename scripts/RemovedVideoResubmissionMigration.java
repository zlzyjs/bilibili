import java.sql.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Explicitly approved, manual migration. Never executed on application startup. */
public class RemovedVideoResubmissionMigration {
    static final String SUBMIT="sp_submit_video_audit_with_tags", REVIEW="sp_admin_review_video_audit";
    public static void main(String[] args) throws Exception {
        var p=new Properties();
        for(String f:List.of(".local/application.properties",".local/application.override.properties"))
            if(Files.exists(Path.of(f)))try(var r=Files.newBufferedReader(Path.of(f))){p.load(r);}
        try(var db=DriverManager.getConnection(p.getProperty("spring.datasource.url","jdbc:mysql://127.0.0.1:3306/bilibili?characterEncoding=UTF-8"),p.getProperty("spring.datasource.username","root"),p.getProperty("spring.datasource.password",""))){
            var originals=new LinkedHashMap<String,String>();
            var modes=new HashMap<String,String>();
            for(String name:List.of(SUBMIT,REVIEW))try(var s=db.createStatement();var r=s.executeQuery("SHOW CREATE PROCEDURE "+name)){
                r.next(); originals.put(name,r.getString(3));modes.put(name,r.getString(2));
            }
            var changes=new LinkedHashMap<String,String>();
            changes.put(SUBMIT,submit(originals.get(SUBMIT)));
            changes.put(REVIEW,review(originals.get(REVIEW)));
            if(List.of(args).contains("--verify"))verify(db,changes,modes);
            if(!List.of(args).contains("--apply")){System.out.println("Validated; use --apply after explicit approval.");return;}
            if(changes.equals(originals)){System.out.println("Already applied.");return;}
            for(String name:originals.keySet())if(!routine(db,name).equals(originals.get(name)))throw new IllegalStateException("Concurrent routine change");
            Path backup=Path.of(".local","removed-video-before-"+System.currentTimeMillis()+".sql");
            var sql=new StringBuilder("-- Definitions before approved removed-video resubmission migration\nDELIMITER $$\n");
            for(String name:originals.keySet())sql.append("SET SESSION sql_mode='").append(modes.get(name)).append("'$$\nDROP PROCEDURE IF EXISTS ").append(name).append("$$\n").append(originals.get(name)).append("$$\n");
            Files.writeString(backup,sql.append("DELIMITER ;\n").toString(),StandardCharsets.UTF_8);
            try{
                for(String name:changes.keySet()){
                    run(db,"SET SESSION sql_mode='"+modes.get(name)+"'");
                    run(db,"DROP PROCEDURE "+name);run(db,changes.get(name));
                    if(!routine(db,name).equals(changes.get(name)))throw new SQLException("Routine verification failed: "+name);
                }
            }catch(SQLException e){
                for(String name:originals.keySet())try{run(db,"SET SESSION sql_mode='"+modes.get(name)+"'");run(db,"DROP PROCEDURE IF EXISTS "+name);run(db,originals.get(name));}catch(SQLException restore){e.addSuppressed(restore);}
                throw e;
            }
            System.out.println("Applied removed-video resubmission rules. Backup: "+backup);
        }
    }
    static String replace(String text,String from,String to){
        if(!text.contains(from)||text.indexOf(from)!=text.lastIndexOf(from))throw new IllegalStateException("Unexpected routine section: "+from);
        return text.replace(from,to);
    }
    static String submit(String original){
        if(original.contains("-- Removed video returns to the review queue"))return original;
        String changed=replace(original,"v_state NOT IN('draft','published')","v_state NOT IN('draft','published','removed')");
        changed=replace(changed,"Own draft or published video required","Own draft, published or removed video required");
        String anchor=" SELECT p.PendingAuditID,a.AuditID INTO v_request,v_audit";
        return replace(changed,anchor,"""
             -- Removed video returns to the review queue; it cannot become public before approval.
             IF v_state='removed' THEN
              UPDATE videotable SET VideoStatus='draft',VisibleStatus=COALESCE(p_visible,VisibleStatus) WHERE VideoID=v_video;
             END IF;
            """+anchor);
    }
    static String review(String original){
        if(original.contains("DECLARE v_original_upload DATETIME"))return original;
        String changed=replace(original," DECLARE v_gain TINYINT DEFAULT 0;"," DECLARE v_gain TINYINT DEFAULT 0;\n DECLARE v_original_upload DATETIME;");
        changed=replace(changed,"SELECT UID,VideoStatus,CompilationID INTO v_owner,v_state,v_oldcomp FROM videotable","SELECT UID,VideoStatus,CompilationID,UploadTime INTO v_owner,v_state,v_oldcomp,v_original_upload FROM videotable");
        changed=replace(changed,"v.UploadTime=IF(v_state='draft',NOW(),v.UploadTime)","v.UploadTime=COALESCE(v_original_upload,NOW())");
        return replace(changed,"IF v_state='draft' THEN CALL sp_grant_experience","IF v_state='draft' AND v_original_upload IS NULL THEN CALL sp_grant_experience");
    }
    static void verify(Connection db,Map<String,String> routines,Map<String,String> modes)throws SQLException{
        String production=scalar(db,"SELECT DATABASE()"),fixture="removed_video_check_"+UUID.randomUUID().toString().replace("-","");
        run(db,"CREATE DATABASE "+fixture);
        try{
            run(db,"USE "+fixture);
            for(String q:List.of(
                "CREATE TABLE userleveltable(LevelID INT PRIMARY KEY,LevelName VARCHAR(10))",
                "CREATE TABLE usertable(UID BIGINT UNSIGNED PRIMARY KEY,LevelID INT,AccountStatus VARCHAR(10))",
                "CREATE TABLE videocategorytable(CategoryID BIGINT UNSIGNED PRIMARY KEY)",
                "CREATE TABLE compilationtable(CompilationID BIGINT UNSIGNED PRIMARY KEY,UID BIGINT UNSIGNED,UpdateTime DATETIME)",
                "CREATE TABLE videotable(VideoID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,UID BIGINT UNSIGNED,VideoTitle VARCHAR(80),VideoDescription TEXT,CoverUrl VARCHAR(255),VideoContent VARCHAR(255),Statement TINYINT,CategoryID BIGINT UNSIGNED,CompilationID BIGINT UNSIGNED,VideoDuration INT,VideoStatus VARCHAR(10),VisibleStatus VARCHAR(10),UploadTime DATETIME)",
                "CREATE TABLE videopendingaudittable(PendingAuditID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,VideoID BIGINT UNSIGNED,UID BIGINT UNSIGNED,VideoTitle VARCHAR(80),VideoDescription TEXT,CoverUrl VARCHAR(255),VideoContent VARCHAR(255),Statement TINYINT,CategoryID BIGINT UNSIGNED,CompilationID BIGINT UNSIGNED,VideoDuration INT,SubmitTime DATETIME,PendingTags JSON)",
                "CREATE TABLE audittable(AuditID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,TargetID BIGINT UNSIGNED,TargetType TINYINT,AuditStatus TINYINT,ReviewerUID BIGINT UNSIGNED,AuditReason VARCHAR(255),AuditTime DATETIME)",
                "CREATE TABLE tagtable(TagID BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,TagName VARCHAR(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci UNIQUE)",
                "CREATE TABLE videotagtable(VideoID BIGINT UNSIGNED,TagID BIGINT UNSIGNED,PRIMARY KEY(VideoID,TagID))",
                "CREATE TABLE danmakutable(VideoID BIGINT UNSIGNED,VideoTimestamp INT)",
                "CREATE TABLE browsinghistorytable(VideoID BIGINT UNSIGNED,LastViewingPosition INT)",
                "CREATE TABLE fixture_experience(UID BIGINT UNSIGNED,VideoID BIGINT UNSIGNED)",
                "CREATE FUNCTION fn_admin_has_permission(admin BIGINT UNSIGNED,permission BIGINT) RETURNS INT DETERMINISTIC NO SQL RETURN IF(admin=99,1,0)",
                "CREATE PROCEDURE sp_grant_experience(IN owner BIGINT UNSIGNED,IN kind INT,IN video BIGINT UNSIGNED,OUT gain TINYINT) BEGIN INSERT INTO fixture_experience VALUES(owner,video); SET gain=1; END",
                "INSERT INTO userleveltable VALUES(1,'Lv2')",
                "INSERT INTO usertable VALUES(1,1,'active'),(2,1,'active')",
                "INSERT INTO videocategorytable VALUES(1)",
                "INSERT INTO videotable VALUES(1,1,'old','old-description','old.jpg','old.mp4',1,1,NULL,20,'removed','private','2026-01-01')"))run(db,q);
            for(String name:routines.keySet()){run(db,"SET SESSION sql_mode='"+modes.get(name)+"'");run(db,routines.get(name));}
            denied(db,"CALL "+SUBMIT+"(2,1,'edit','description','cover.jpg','edit.mp4',1,1,NULL,20,'public',JSON_ARRAY('tag'))");
            check("removed".equals(scalar(db,"SELECT VideoStatus FROM videotable WHERE VideoID=1")),"ownership enforced");
            submission(db,"edited");
            check("draft".equals(scalar(db,"SELECT VideoStatus FROM videotable WHERE VideoID=1")),"resubmitted video is unpublished");
            check("old".equals(scalar(db,"SELECT VideoTitle FROM videotable WHERE VideoID=1")),"content awaits review");
            submission(db,"edited-again");
            check("1".equals(scalar(db,"SELECT COUNT(*) FROM audittable")),"pending submission deduplicated");
            denied(db,"CALL "+REVIEW+"(1,2,1,'approve')");
            run(db,"CALL "+REVIEW+"(1,99,2,'revise')");
            check("draft".equals(scalar(db,"SELECT VideoStatus FROM videotable WHERE VideoID=1")),"rejected video stays unpublished");
            submission(db,"fixed");
            run(db,"CALL "+REVIEW+"(2,99,1,'approved')");
            check("published".equals(scalar(db,"SELECT VideoStatus FROM videotable WHERE VideoID=1")),"approval restores publication");
            check("fixed".equals(scalar(db,"SELECT VideoTitle FROM videotable WHERE VideoID=1")),"approved content applied");
            check("2026-01-01 00:00:00".equals(scalar(db,"SELECT UploadTime FROM videotable WHERE VideoID=1")),"original publication time preserved");
            check("0".equals(scalar(db,"SELECT COUNT(*) FROM fixture_experience")),"no duplicate experience");
            // A takedown after submission must still prevent approval of the stale request.
            submission(db,"later-edit");run(db,"UPDATE videotable SET VideoStatus='removed',VisibleStatus='private' WHERE VideoID=1");
            denied(db,"CALL "+REVIEW+"(3,99,1,'stale')");
            check("removed".equals(scalar(db,"SELECT VideoStatus FROM videotable WHERE VideoID=1")),"takedown blocks stale approval");
            run(db,"CALL "+SUBMIT+"(1,NULL,'new','description','cover.jpg','new.mp4',1,1,NULL,20,'public',JSON_ARRAY('tag'))");
            run(db,"CALL "+REVIEW+"(4,99,1,'new approved')");
            check("1".equals(scalar(db,"SELECT COUNT(*) FROM fixture_experience")),"first publication still earns experience");
            System.out.println("PASS: removed edit/resubmit, pending deduplication, rejection/retry/approval, ownership, reviewer permissions, stale approval protection, publication timestamp and experience.");
        }finally{run(db,"USE `"+production.replace("`","``")+"`");run(db,"DROP DATABASE "+fixture);}
    }
    static void submission(Connection db,String title)throws SQLException{run(db,"CALL "+SUBMIT+"(1,1,'"+title+"','description','cover.jpg','edit.mp4',1,1,NULL,20,'public',JSON_ARRAY('tag'))");}
    static void denied(Connection db,String q)throws SQLException{try{run(db,q);}catch(SQLException e){if("45000".equals(e.getSQLState()))return;throw e;}throw new AssertionError("Expected rejection");}
    static void check(boolean yes,String label){if(!yes)throw new AssertionError(label);}
    static void run(Connection db,String q)throws SQLException{try(var s=db.createStatement()){s.execute(q);}}
    static String scalar(Connection db,String q)throws SQLException{try(var s=db.createStatement();var r=s.executeQuery(q)){r.next();return r.getString(1);}}
    static String routine(Connection db,String name)throws SQLException{try(var s=db.createStatement();var r=s.executeQuery("SHOW CREATE PROCEDURE "+name)){r.next();return r.getString(3);}}
}
