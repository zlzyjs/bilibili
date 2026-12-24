package cn.edu.bilibili.home;

import java.nio.file.*;
import java.sql.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

/** Server-enforced read-only checks. Virtual fixtures use SELECT/CTEs, never tables or stored data. */
public class CollectionCoverReadOnlyCheck {
    static void check(boolean condition,String message){if(!condition)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        var config=new Properties();
        for(String file:List.of(".local/application.properties",".local/application.override.properties"))
            if(Files.exists(Path.of(file)))try(var reader=Files.newBufferedReader(Path.of(file))){config.load(reader);}
        try(var connection=DriverManager.getConnection(config.getProperty("spring.datasource.url","jdbc:mysql://127.0.0.1:3306/bilibili?characterEncoding=UTF-8&connectionTimeZone=Asia/Shanghai"),config.getProperty("spring.datasource.username"),config.getProperty("spring.datasource.password"))){
            connection.setAutoCommit(false);try(var statement=connection.createStatement()){statement.execute("START TRANSACTION READ ONLY");}
            var db=new JdbcTemplate(new SingleConnectionDataSource(connection,true));
            var jdbc=JdbcClient.create(db);var catalog=new MysqlVideoCatalog(jdbc);
            var collections=db.queryForList("""
                    SELECT CAST(c.CompilationID AS CHAR) id,CAST(c.UID AS CHAR) owner,NULLIF(TRIM(c.CoverUrl),'') custom,
                      (SELECT v.CoverUrl FROM videotable v WHERE v.CompilationID=c.CompilationID AND v.UID=c.UID
                        AND v.VideoStatus='published' AND v.VisibleStatus='public' AND EXISTS(SELECT 1 FROM videopendingaudittable p
                        JOIN audittable a ON a.TargetType=1 AND a.TargetID=p.PendingAuditID AND a.AuditStatus=1 WHERE p.VideoID=v.VideoID)
                       ORDER BY v.VideoID LIMIT 1) firstCover
                    FROM compilationtable c
                    """);
            int defaults=0,firstVideos=0,custom=0;
            for(var item:collections){
                String selected=(String)item.get("custom");
                if(MysqlVideoCatalog.customCompilationCover(selected))custom++;
                else if(item.get("firstCover")!=null){selected=(String)item.get("firstCover");firstVideos++;}
                else{selected=MysqlVideoCatalog.DEFAULT_COMPILATION_COVER;defaults++;}
                check(Objects.equals(selected,catalog.compilationCover(item.get("id").toString(),item.get("owner").toString())),"Wrong existing collection cover");
            }
            String fixtures="""
                    WITH compilationtable(CompilationID,UID,CoverUrl) AS (
                      SELECT 1,12,CAST(NULL AS CHAR(255)) UNION ALL SELECT 2,12,NULL
                      UNION ALL SELECT 3,12,'assets/collection-default.svg'
                      UNION ALL SELECT 4,12,'media/compilation_covers/custom.jpg'
                      UNION ALL SELECT 5,12,'assets/collection-default.svg'
                      UNION ALL SELECT 6,12,NULL UNION ALL SELECT 7,12,' '
                    ), videotable(VideoID,CompilationID,UID,CoverUrl,VideoStatus,VisibleStatus) AS (
                      SELECT 21,2,12,'media/covers/second.jpg','published','public'
                      UNION ALL SELECT 20,2,12,'media/covers/first.jpg','published','public'
                      UNION ALL SELECT 30,3,12,'media/covers/after-upload.jpg','published','public'
                      UNION ALL SELECT 40,4,12,'media/covers/ignored.jpg','published','public'
                      UNION ALL SELECT 60,6,12,'media/covers/private.jpg','published','private'
                      UNION ALL SELECT 70,7,12,'media/covers/from-blank.jpg','published','public'
                    ), videopendingaudittable(PendingAuditID,VideoID) AS (
                      SELECT VideoID,VideoID FROM videotable
                    ), audittable(TargetID,TargetType,AuditStatus) AS (
                      SELECT VideoID,1,1 FROM videotable
                    )
                    """;
            JdbcClient virtual=sql->jdbc.sql(fixtures+sql);
            var samples=new MysqlVideoCatalog(virtual);
            check(MysqlVideoCatalog.DEFAULT_COMPILATION_COVER.equals(samples.compilationCover("1","12")),"Old empty collections need the TV cover");
            String first=samples.compilationCover("2","12");
            check("media/covers/first.jpg".equals(first),"Use the first video, not an arbitrary video: "+first);
            check("media/covers/after-upload.jpg".equals(samples.compilationCover("3","12")),"A placeholder must yield to the first video after upload");
            check("media/compilation_covers/custom.jpg".equals(samples.compilationCover("4","12")),"Retain custom covers");
            check(MysqlVideoCatalog.DEFAULT_COMPILATION_COVER.equals(samples.compilationCover("5","12")),"New empty collections need the TV cover");
            check(MysqlVideoCatalog.DEFAULT_COMPILATION_COVER.equals(samples.compilationCover("6","12")),"Do not use private video covers in the public fallback");
            check("media/covers/from-blank.jpg".equals(samples.compilationCover("7","12")),"Whitespace defaults must fall back to the first video");
            check(samples.compilationCover("1",null)==null&&samples.compilationCover("6",null)==null,"Do not expose private or empty collections to anonymous viewers");
            check("media/covers/first.jpg".equals(samples.compilationCover("2",null)),"Public collections must retain public access");
            connection.rollback();
            System.out.println("PASS READ ONLY: "+collections.size()+" existing collections ("+firstVideos+" first-video, "+defaults+" TV default, "+custom+" custom) and 10 virtual transition/visibility checks. No stored data changed.");
        }
    }
}
