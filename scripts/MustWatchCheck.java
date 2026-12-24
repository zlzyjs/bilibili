package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.lang.reflect.Proxy;
import java.nio.file.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Offline regression checks: fake JDBC and isolated files under target/, never the live configuration or database. */
public class MustWatchCheck {
    static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    static void error(int code,Runnable action){
        try{action.run();throw new AssertionError("Expected HTTP "+code);}
        catch(ResponseStatusException failure){check(failure.getStatusCode().value()==code,"Wrong HTTP status: "+failure);}
    }
    static class FakeDb extends JdbcTemplate {
        int reads;boolean exists=true;String status="published",visibility="public";int approved=1;
        @Override public List<Map<String,Object>> queryForList(String sql,Object...args){
            check(sql.stripLeading().startsWith("SELECT"),"Only read video metadata");reads++;
            return exists?List.of(Map.of("VideoTitle","测试视频","VideoStatus",status,"VisibleStatus",visibility,"Approved",approved)):List.of();
        }
        @Override public <T>List<T> queryForList(String sql,Class<T>type,Object...args){return List.of(type.cast(240L),type.cast(241L),type.cast(242L),type.cast(243L));}
        @Override public int update(String sql,Object...args){throw new AssertionError("Unexpected database write");}
        @Override public void execute(String sql){throw new AssertionError("Unexpected database command");}
    }
    static class Access extends AdminAccess {
        boolean superAdmin=true;
        Access(FakeDb db){super(db);}
        @Override String current(HttpServletRequest request){return "1";}
        @Override boolean superUser(Object uid){return superAdmin;}
    }
    static class Auth extends AuthController {
        boolean csrf=true;
        Auth(){super(null);}
        @Override boolean validCsrf(HttpServletRequest request){return csrf;}
    }
    static MysqlVideoCatalog.Video video(String id){
        return new MysqlVideoCatalog.Video(id,"测试视频","","作者","12","1","测试",1,0,0,null,"cover","content",null,null,null,1);
    }
    public static void main(String[] args)throws Exception{
        Path root=Files.createTempDirectory(Path.of("target"),"must-watch-check-");
        Path file=root.resolve("picks.txt");
        var store=new MustWatchStore(file);var seed=store.snapshot();
        check(seed.picks().size()==8&&!Files.exists(file),"Keep the eight bundled picks without creating configuration on startup");
        var catalog=new MysqlVideoCatalog(null,store){@Override Optional<Video>findVideo(String id){return Optional.of(video(id));}};
        var db=new FakeDb();var access=new Access(db);var auth=new Auth();
        var controller=new AdminMustWatchController(access,auth,db,store);
        var attributes=new HashMap<String,Object>();
        var request=(HttpServletRequest)Proxy.newProxyInstance(MustWatchCheck.class.getClassLoader(),new Class<?>[]{HttpServletRequest.class},(proxy,method,values)->{
            check(method.getName().equals("setAttribute"),"Unexpected request access");attributes.put(values[0].toString(),values[1]);return null;
        });
        var metadata=controller.current(request);
        check(metadata.getHeaders().getCacheControl().contains("no-store"),"Do not cache editorial metadata");
        check(metadata.getBody().entries().size()==8,"Initial metadata must preserve existing labels");
        var added=controller.save("90001",new AdminMustWatchController.Selection(true," 新标签|完整保留 ",seed.revision()),request).getBody();
        check(added.entries().get("90001").equals("新标签|完整保留"),"Trim the label and preserve separator characters");
        check(catalog.isMustWatch("90001"),"The public video badge must update immediately");
        check(catalog.mustWatch().get(8).reason().equals("新标签|完整保留"),"The public list must read the edited label immediately");
        var publicController=new VideoController(catalog,".",null,auth,null);
        var publicResponse=publicController.popularMustWatch();
        check(publicResponse.getHeaders().getCacheControl().contains("no-store"),"Public picks must not retain stale cached labels");
        check(publicResponse.getBody().items().get(8).reason().equals("新标签|完整保留"),"Public API must return the current label");
        try(var context=new org.springframework.context.annotation.AnnotationConfigApplicationContext()){
            context.registerBean(org.springframework.jdbc.core.simple.JdbcClient.class,()->org.springframework.jdbc.core.simple.JdbcClient.create(db));
            context.registerBean(MustWatchStore.class,()->store);context.register(MysqlVideoCatalog.class);context.refresh();
            check(context.getBean(MysqlVideoCatalog.class).isMustWatch("90001"),"Spring must inject the shared live store");
        }
        check(attributes.get("log.description").toString().contains("入站必刷"),"Describe the operation for audit logging");
        var reloaded=new MustWatchStore(file);
        check(reloaded.snapshot().revision().equals(added.revision())&&MustWatchStore.asMap(reloaded.snapshot()).equals(added.entries()),"Persist selection and labels across restart");
        var unchanged=controller.save("90001",new AdminMustWatchController.Selection(true,"新标签|完整保留",added.revision()),request).getBody();
        check(unchanged.revision().equals(added.revision()),"Saving unchanged data must preserve the revision");
        String first=seed.picks().get(0).videoId();
        var edited=controller.save(first,new AdminMustWatchController.Selection(true,"更新后的推荐标签",added.revision()),request).getBody();
        check(catalog.mustWatch().get(0).reason().equals("更新后的推荐标签"),"Editing a label must retain the list order");
        byte[] persisted=Files.readAllBytes(file);
        error(409,()->controller.save("90002",new AdminMustWatchController.Selection(true,"不能覆盖",added.revision()),request));
        check(Arrays.equals(persisted,Files.readAllBytes(file)),"A stale revision must not overwrite newer content");
        for(String reason:List.of(" ","跨行\n内容","a".repeat(51),"控制\u0000字符"))
            error(400,()->controller.save("90002",new AdminMustWatchController.Selection(true,reason,edited.revision()),request));
        error(400,()->controller.save("0",new AdminMustWatchController.Selection(true,"推荐",edited.revision()),request));
        error(400,()->controller.save("90002",null,request));
        for(long permission:List.of(240L,241L,242L,243L))
            error(400,()->AdminPermissions.normalize(List.of(permission)));
        check(AdminPermissions.CATALOG.stream().anyMatch(entry->entry.id()==240&&entry.name().equals("入站必刷管理")&&entry.isSuperOnly()),"The page itself must be super-only");
        for(String action:List.of("create","edit","delete"))
            check(AdminPermissions.CATALOG.stream().anyMatch(entry->entry.id()==AdminPermissions.id("video-list",action)&&entry.parent()==240&&entry.isSuperOnly()),"Expose separate super-only add/edit/remove actions");
        db.status="removed";
        error(409,()->controller.save("90002",new AdminMustWatchController.Selection(true,"推荐",edited.revision()),request));
        db.status="published";db.visibility="private";
        error(409,()->controller.save("90002",new AdminMustWatchController.Selection(true,"推荐",edited.revision()),request));
        db.visibility="public";db.approved=0;
        error(409,()->controller.save("90002",new AdminMustWatchController.Selection(true,"推荐",edited.revision()),request));
        db.approved=1;db.exists=false;
        error(404,()->controller.save("90002",new AdminMustWatchController.Selection(true,"推荐",edited.revision()),request));
        db.exists=true;
        auth.csrf=false;int reads=db.reads;
        error(403,()->controller.save("90002",new AdminMustWatchController.Selection(true,"推荐",edited.revision()),request));
        check(reads==db.reads,"Reject invalid CSRF before reading video metadata");auth.csrf=true;
        access.superAdmin=false;
        error(403,()->controller.current(request));
        error(403,()->controller.save("90002",new AdminMustWatchController.Selection(true,"推荐",edited.revision()),request));
        for(String action:List.of("","create","edit","delete"))
            error(403,()->access.require("1","video-list",action));
        check(Collections.disjoint(access.effective("1"),Set.of(240L,241L,242L,243L)),"Even legacy grants must not expose the super-only page or actions");
        access.superAdmin=true;db.status="removed";
        var removed=controller.save("90001",new AdminMustWatchController.Selection(false,null,edited.revision()),request).getBody();
        check(!removed.entries().containsKey("90001")&&!catalog.isMustWatch("90001"),"Removed/private videos must still be removable from the list");
        for(var pick:List.copyOf(store.snapshot().picks()))store.update(pick.videoId(),false,null,store.snapshot().revision());
        check(new MustWatchStore(file).snapshot().picks().isEmpty(),"An explicitly empty list must not restore the bundled picks on restart");
        Path blocked=root.resolve("blocked");Files.writeString(blocked,"not a directory");
        var failed=new MustWatchStore(blocked.resolve("picks.txt"));var beforeFailure=failed.snapshot();
        error(503,()->failed.update("90003",true,"失败不能发布",beforeFailure.revision()));
        check(failed.snapshot()==beforeFailure,"A filesystem failure must not publish an unsaved in-memory change");
        System.out.println("PASS: existing picks, add/edit/remove, immediate public updates, restart persistence, list order, stale writes, label validation, eligibility, CSRF, super-only permissions, empty-list persistence and failed-write rollback (offline).");
    }
}
