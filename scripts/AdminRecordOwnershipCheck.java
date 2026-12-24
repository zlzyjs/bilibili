package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.web.server.ResponseStatusException;

/** Offline authorization regression checks; never connects to or changes a database. */
public class AdminRecordOwnershipCheck {
    static void check(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }
    static void denied(Runnable action) {
        try { action.run(); throw new AssertionError("Expected HTTP 403"); }
        catch (ResponseStatusException error) { check(error.getStatusCode().value()==403, "Expected HTTP 403"); }
    }
    static class FakeDb extends JdbcTemplate {
        final List<String> queries = new ArrayList<>();
        String owner="101";
        int auditStatus;
        boolean ownsReport=true;
        @Override public Map<String,Object> queryForMap(String sql,Object... args) {
            queries.add(sql);
            return sql.contains("FROM usertable WHERE UID=?")
                    ? new HashMap<>(Map.of("UID","101")) : Map.of("objects",0L,"pendingReports",0L);
        }
        @Override public List<Map<String,Object>> queryForList(String sql,Object... args) {
            queries.add(sql);
            if (sql.startsWith("SELECT AuditStatus,"))
                return List.of(Map.of("AuditStatus",auditStatus,"ReviewerUID",owner));
            return List.of();
        }
        @Override public <T> T queryForObject(String sql,Class<T> type,Object... args) {
            queries.add(sql);
            if (sql.contains("h.HandlerUID=?")) {
                check(sql.contains("JOIN reporthandletable") && !sql.contains("r.Status=0"), "Ownership must cover completed reports too");
                check(args[2].equals("101"), "Use the authenticated UID");
                return type.cast(ownsReport?1:0);
            }
            return type.cast(0L);
        }
        @Override public <T> T query(String sql,ResultSetExtractor<T> extractor) {
            queries.add(sql);
            @SuppressWarnings("unchecked") T columns=(T)List.of("ReportID","AuditStatus","SubmitTime");
            return columns;
        }
        @Override public int update(String sql,Object... args) { throw new AssertionError("Database write attempted"); }
        @Override public void execute(String sql) { throw new AssertionError("Database command attempted"); }
    }
    static class Access extends AdminAccess {
        boolean superUser;
        Access(FakeDb db) { super(db); }
        @Override String current(HttpServletRequest request) { return "101"; }
        @Override boolean superUser(Object uid) { return superUser; }
        @Override Set<Long> categories(Object uid) { return Set.of(2L); }
        @Override void require(Object uid,String section,String action) {}
        @Override boolean categoryAllowed(Object uid,Object category) { return true; }
    }
    static void list(AdminController controller,String section,String state) {
        controller.list(section,1,"",state,"","","","","","",null,null,null);
    }
    static void verifyQueries(FakeDb db, boolean superUser, String section) {
        boolean reports=section.startsWith("report-");
        String scope=reports?"handler.ReportID=":"ReviewerUID=101";
        check(!db.queries.isEmpty(), "Expected queries");
        for (String sql:db.queries) {
            if (sql.contains("FROM usertable WHERE UID=?")) continue;
            check(superUser != sql.contains(scope), "Unexpected ownership scope: "+sql);
            if (reports && !superUser)
                check(sql.contains("handler.HandlerUID=101"), "Reports must filter each record by handler");
            check(!sql.contains("AuditStatus<>0 OR"), "Completed audits must not bypass ownership");
            check(!sql.contains("AND NOT EXISTS(SELECT 1 FROM reporttable task"), "Pending-only object filter must not expose history");
        }
    }
    public static void main(String[] args) throws Exception {
        var db=new FakeDb();
        var access=new Access(db);
        var controller=new AdminController(db,null,access,null,null,null);
        int cases=0;
        for (boolean superUser:List.of(false,true)) {
            access.superUser=superUser;
            for (String section:List.of("profiles","videos","report-users","report-videos","report-danmaku","report-comments","report-replies")) {
                for (String state:List.of("","0","1","overdue")) {
                    db.queries.clear();
                    list(controller,section,state);
                    verifyQueries(db,superUser,section);
                    cases++;
                }
            }
            for (String section:List.of("report-users","report-danmaku","report-comments","report-replies")) {
                db.queries.clear();
                controller.reportDetails(section,"42","",1,"",null);
                controller.reportDecisions(section,"42",1,null);
                var details=db.queries.stream().filter(sql->sql.contains("FROM userreportrecordview r")).toList();
                check(details.size()==2,"Both report detail endpoints must be checked");
                for (String sql:details) check(superUser != sql.contains("handler.HandlerUID=101"),"Report detail scope missing");
                cases+=2;
            }
            for (String section:List.of("users","video-list")) {
                db.queries.clear();
                list(controller,section,"");
                for (String sql:db.queries) {
                    if (sql.contains("HandleReason"))
                        check(superUser != sql.contains("handler.HandlerUID=101"), "Sanction reason must not expose another handler's record");
                }
                cases++;
            }
            var handlerMethod=AdminController.class.getDeclaredMethod("reportHandler",Map.class,Object.class);
            handlerMethod.setAccessible(true);
            db.queries.clear();
            handlerMethod.invoke(controller,Map.of("TargetType",2,"TargetID","42"),"101");
            check(superUser != db.queries.get(0).contains("handler.HandlerUID=101"), "Handler name lookup must use visible records");
            for (String section:List.of("report-users","report-videos")) {
                db.queries.clear();
                try {
                    controller.recordMedia(section,"42",section.equals("report-users")?"avatar":"cover",null,null);
                    throw new AssertionError("Empty scoped media result must return HTTP 404");
                } catch (ResponseStatusException error) {
                    check(error.getStatusCode().value()==404,"Expected scoped media not found");
                }
                String media=db.queries.stream().filter(sql->sql.contains("r.ReportID=?")).findFirst().orElseThrow();
                check(superUser != media.contains("handler.HandlerUID=101"),"Direct report media must be scoped by ownership");
                cases++;
            }
            for (int status:List.of(0,1,2)) {
                db.auditStatus=status;
                db.owner="101";
                access.requireAuditReviewer("101","42",false);
                access.requireAuditReviewer("101","42",true);
                db.owner="202";
                if (superUser) {
                    access.requireAuditReviewer("101","42",false);
                    if (status==0) denied(()->access.requireAuditReviewer("101","42",true));
                    else access.requireAuditReviewer("101","42",true);
                } else {
                    denied(()->access.requireAuditReviewer("101","42",false));
                    denied(()->access.requireAuditReviewer("101","42",true));
                    denied(()->controller.profileAvatar("42",null));
                    denied(()-> {
                        try { controller.recordMedia("videos","42","cover",null,null); }
                        catch (java.io.IOException error) { throw new AssertionError(error); }
                    });
                }
                cases++;
            }
            db.ownsReport=false;
            if (superUser) access.requireReportHandler("101",2,"42");
            else {
                denied(()->controller.reportDetails("report-comments","42","",1,"",null));
                denied(()->controller.reportDecisions("report-comments","42",1,null));
            }
            db.ownsReport=true;
        }
        System.out.println("PASS: "+cases+" offline ownership cases: lists, counts, report details/history, completed audits, direct media access and super administrator.");
    }
}
