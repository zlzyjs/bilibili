package cn.edu.bilibili.home;

import java.lang.reflect.*;
import java.sql.*;
import java.util.*;
import org.springframework.core.io.Resource;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.web.server.ResponseStatusException;

/** Offline checks only. JDBC writes are captured by a fake; no database exists here. */
public class CollectionDefaultCoverCheck {
    static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    static class FakeDb extends JdbcTemplate {
        String sql;
        final Map<Integer,Object> values=new HashMap<>();
        @Override public int update(PreparedStatementCreator creator,KeyHolder keys){
            values.clear();
            var statement=(PreparedStatement)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{PreparedStatement.class},(proxy,method,args)->{
                if(method.getName().startsWith("set")){
                    values.put((Integer)args[0],method.getName().equals("setNull")?null:args[1]);return null;
                }
                throw new AssertionError("Unexpected JDBC execution: "+method.getName());
            });
            var connection=(Connection)Proxy.newProxyInstance(getClass().getClassLoader(),new Class<?>[]{Connection.class},(proxy,method,args)->{
                check(method.getName().equals("prepareStatement"),"Unexpected connection access");sql=(String)args[0];return statement;
            });
            try{creator.createPreparedStatement(connection);}catch(SQLException error){throw new AssertionError(error);}
            keys.getKeyList().add(Map.of("CompilationID",42L));return 1;
        }
    }
    public static void main(String[] args)throws Exception{
        var db=new FakeDb();
        var controller=new InteractionController(JdbcClient.create(db),null,null,null,null);
        var create=InteractionController.class.getDeclaredMethod("createCollection",InteractionController.CollectionDraft.class,
                String.class,org.springframework.web.multipart.MultipartFile.class,String.class);
        create.setAccessible(true);
        var draft=new InteractionController.CollectionDraft("投稿合集",null,null);
        var created=(MysqlVideoCatalog.Compilation)create.invoke(controller,draft,"12",null,MysqlVideoCatalog.DEFAULT_COMPILATION_COVER);
        check(db.sql.contains("INSERT INTO compilationtable"),"Use the existing collection table");
        check(db.values.containsValue(MysqlVideoCatalog.DEFAULT_COMPILATION_COVER),"Persist the placeholder path on creation");
        check(!created.customCover()&&created.coverUrl().equals("/api/collections/42/cover"),"Default cover metadata incorrect");
        create.invoke(controller,draft,"12",null,null);
        check(db.sql.contains("DEFAULT")&&!db.values.containsValue(MysqlVideoCatalog.DEFAULT_COMPILATION_COVER),"Other creation paths must keep their defaults");
        check(!MysqlVideoCatalog.customCompilationCover(null)&&!MysqlVideoCatalog.customCompilationCover(" "),"Empty cover is not custom");
        check(!MysqlVideoCatalog.customCompilationCover(MysqlVideoCatalog.DEFAULT_COMPILATION_COVER),"Placeholder is not an uploaded cover");
        check(MysqlVideoCatalog.customCompilationCover("media/compilation_covers/12/custom.jpg"),"Uploaded covers must retain their metadata");
        var stored=new String[]{MysqlVideoCatalog.DEFAULT_COMPILATION_COVER};
        var catalog=new MysqlVideoCatalog(null){@Override String compilationCover(String id,String viewer){return stored[0];}};
        var auth=new AuthController(null){@Override Member currentMember(jakarta.servlet.http.HttpServletRequest request){return null;}};
        var routed=new ArrayList<String>();
        var media=new VideoController(catalog,".",null,auth,null){
            @Override ResponseEntity<Resource> image(String path,String directory){routed.add(directory);return ResponseEntity.ok().build();}
        };
        var response=media.compilationCover("42",null);
        check(response.getHeaders().getContentType().toString().equals("image/svg+xml"),"Serve the correct image type");
        check(response.getBody()!=null&&response.getBody().exists(),"Bundled placeholder missing");
        String svg=new String(response.getBody().getContentAsByteArray(),java.nio.charset.StandardCharsets.UTF_8);
        check(svg.contains("viewBox=\"0 0 960 540\"")&&svg.contains("#000")&&svg.contains("#5c5c5c"),"Expected black 16:9 cover and gray television");
        stored[0]="media/compilation_covers/12/custom.jpg";media.compilationCover("42",null);
        check(routed.get(0).equals("compilation_covers/"),"Custom image routing must still work");
        stored[0]="media/covers/video.jpg";media.compilationCover("42",null);
        check(routed.get(1).equals("covers/"),"Existing first-video covers must still work");
        stored[0]=null;
        try{media.compilationCover("42",null);throw new AssertionError("Expected unavailable cover rejection");}
        catch(ResponseStatusException failure){check(failure.getStatusCode().value()==404,"Unavailable/private covers must remain unavailable");}
        System.out.println("PASS: persistent upload default, other creation defaults, custom cover metadata, bundled SVG response, existing image routes and unavailable-cover protection (offline).");
    }
}
