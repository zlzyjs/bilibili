package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.lang.reflect.Proxy;
import java.time.*;
import java.util.*;
import org.springframework.web.server.ResponseStatusException;

/** Offline regression checks. No database connection or stored data changes. */
public class AdminPersonnelFilterCheck {
    static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    static void error(int status,Runnable action){
        try{action.run();throw new AssertionError("Expected HTTP "+status);}
        catch(ResponseStatusException failure){check(failure.getStatusCode().value()==status,"Wrong status");}
    }
    static HttpServletRequest request(String operator){
        return (HttpServletRequest)Proxy.newProxyInstance(AdminPersonnelFilterCheck.class.getClassLoader(),
                new Class<?>[]{HttpServletRequest.class},(proxy,method,args)->{
                    check(method.getName().equals("getParameter")&&args[0].equals("operator"),"Unexpected request access");
                    return operator;
                });
    }
    static class FakeDb extends AdminRecordOwnershipCheck.FakeDb {
        final List<List<Object>> countArgs=new ArrayList<>();
        @Override public List<Map<String,Object>> queryForList(String sql){
            if(sql.contains("FROM (\n")&&sql.contains("SELECT UID FROM userroletable")){
                queries.add(sql);return List.of(Map.of("value","202","label","Reviewer"));
            }
            return super.queryForList(sql,new Object[0]);
        }
        @Override public <T>T queryForObject(String sql,Class<T> type,Object... args){
            countArgs.add(Arrays.asList(args));return super.queryForObject(sql,type,args);
        }
    }
    public static void main(String[] args)throws Exception{
        var db=new FakeDb();var access=new AdminRecordOwnershipCheck.Access(db);
        var controller=new AdminController(db,null,access,null,null,null);
        access.superUser=true;
        check(access.recordOwner("101","").isEmpty(),"Super default must retain all administrators");
        check(access.recordOwner("101","202").equals("202"),"Super must be able to choose another administrator");
        check(access.recordOwner("101","101").equals("101"),"Choosing the super administrator must still filter records");
        var people=controller.personnel(null);
        check(people.size()==1,"Personnel endpoint missing");
        String directorySql=db.queries.get(db.queries.size()-1);
        check(directorySql.contains("UNION SELECT ReviewerUID")&&directorySql.contains("UNION SELECT HandlerUID")
                &&directorySql.contains("UNION SELECT OperatorUID"),"Include historical administrators as well as current roles");
        int cases=0;
        for(String owner:List.of("101","202")){
            for(String section:List.of("profiles","videos","report-users","report-videos","report-danmaku","report-comments","report-replies")){
                for(String state:List.of("","0","1","overdue")){
                    db.queries.clear();
                    controller.list(section,1,"",state,owner,"","","","","",null,null,null);
                    for(String sql:db.queries){
                        if(sql.contains("FROM usertable WHERE UID=?"))continue;
                        check(sql.contains(section.startsWith("report-")?"handler.HandlerUID="+owner:"ReviewerUID="+owner),
                                "List, count and urgency queries must share the selected owner: "+sql);
                    }
                    cases++;
                }
            }
            for(String section:List.of("report-users","report-danmaku","report-comments","report-replies")){
                db.queries.clear();
                controller.reportDetails(section,"42","",1,"",request(owner));
                controller.reportDecisions(section,"42",1,request(owner));
                for(String sql:db.queries)if(sql.contains("FROM userreportrecordview r"))
                    check(sql.contains("handler.HandlerUID="+owner),"Evidence and decisions must retain the personnel filter");
                cases+=2;
            }
            db.countArgs.clear();
            controller.list("logs",1,"","",owner,"","","","","",null,null,null);
            check(db.countArgs.stream().anyMatch(values->values.contains(owner)),"Log query must bind the selected operator");
            var statsDb=new AdminStatisticsScopeCheck.FakeDb();
            var stats=new AdminStatisticsController(access,statsDb);
            var today=LocalDate.now(ZoneId.of("Asia/Shanghai"));
            for(String group:List.of("day","week","month")){
                var data=stats.dashboard(request(owner),today.minusDays(6),today,group).getBody();
                check(data!=null&&data.insights().get("operator").equals(owner),"Dashboard must identify the selected owner");
                stats.live(request(owner));
                cases+=2;
            }
            for(var query:statsDb.queries){
                String sql=query.sql();
                if(sql.contains("FROM audittable")||sql.contains("FROM reporttable")||sql.contains("JOIN reporttable")){
                    check(owner.equals(query.params().get("adminUid")),"All moderation statistics must bind the selected owner");
                    check(sql.contains(":adminUid"),"Missing statistics ownership predicate");
                    check(!sql.contains(":adminCategories"),"Super views must retain history beyond current category grants");
                }
            }
        }
        for(String invalid:List.of("0","-1","1 OR 1=1","abc"))error(400,()->access.recordOwner("101",invalid));
        access.superUser=false;
        check(access.recordOwner("101","").equals("101"),"Ordinary administrators must retain their own scope");
        error(403,()->controller.personnel(null));
        for(String section:List.of("profiles","videos","report-comments","logs"))
            error(403,()->controller.list(section,1,"","","202","","","","","",null,null,null));
        error(403,()->controller.reportDetails("report-comments","42","",1,"",request("202")));
        error(403,()->controller.reportDecisions("report-comments","42",1,request("202")));
        var statsDb=new AdminStatisticsScopeCheck.FakeDb();var stats=new AdminStatisticsController(access,statsDb);
        var today=LocalDate.now(ZoneId.of("Asia/Shanghai"));
        error(403,()->stats.dashboard(request("202"),today,today,"day"));
        error(403,()->stats.live(request("202")));
        check(statsDb.queries.isEmpty(),"Spoofed personnel requests must be rejected before reading statistics");
        System.out.println("PASS: "+cases+" personnel cases plus invalid-ID and ordinary-admin bypass checks (offline).");
    }
}
