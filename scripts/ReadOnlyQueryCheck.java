package cn.edu.bilibili.home;

import java.nio.file.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;

/** Exercises controller queries against the configured database inside a server-enforced read-only transaction. */
public class ReadOnlyQueryCheck {
    static void check(boolean condition,String description){if(!condition)throw new AssertionError(description);}
    static Map<String,Object> list(AdminController controller,String section,String state,String urgency){
        return list(controller,section,1,state,urgency);
    }
    static Map<String,Object> list(AdminController controller,String section,int page,String state,String urgency){
        var response=controller.list(section,page,"",state,"","",urgency,"","","",null,null,null);
        if(section.equals("profiles")||section.equals("videos")||(section.startsWith("report-")&&!section.equals("report-types"))) {
            @SuppressWarnings("unchecked") var items=(List<Map<String,Object>>)response.get("rows");
            for(var item:items)check(!Objects.toString(item.get(section.startsWith("report-")?"HandlerName":"ReviewerName"),"").isBlank(),"Missing responsible name in "+section+" / "+item);
        }
        return response;
    }
    public static void main(String[] args)throws Exception {
        var config=new Properties();
        for(String file:List.of(".local/application.properties",".local/application.override.properties"))if(Files.exists(Path.of(file)))try(var reader=Files.newBufferedReader(Path.of(file))){config.load(reader);}
        try(var connection=DriverManager.getConnection(config.getProperty("spring.datasource.url","jdbc:mysql://127.0.0.1:3306/bilibili?characterEncoding=UTF-8&connectionTimeZone=Asia/Shanghai"),config.getProperty("spring.datasource.username"),config.getProperty("spring.datasource.password"))) {
            connection.setAutoCommit(false);try(var s=connection.createStatement()){s.execute("START TRANSACTION READ ONLY");}
            var source=new SingleConnectionDataSource(connection,true);var db=new JdbcTemplate(source);var jdbc=JdbcClient.create(db);
            var catalog=new MysqlVideoCatalog(jdbc);var manager=new DataSourceTransactionManager(source);
            String superUid=db.queryForObject("SELECT CAST(u.UID AS CHAR) FROM usertable u JOIN userroletable ur USING(UID) JOIN roletable r USING(RoleID) WHERE u.AccountStatus='active' AND r.RoleID=1 AND r.RoleStatus='active' ORDER BY u.UID LIMIT 1",String.class);
            var superAccess=new AdminAccess(db){@Override String current(jakarta.servlet.http.HttpServletRequest r){return superUid;}};
            var statistics=new AdminStatisticsController(superAccess,new NamedParameterJdbcTemplate(db));
            LocalDate today=LocalDate.now(ZoneId.of("Asia/Shanghai"));int statisticsChecks=0,adminLists=0,personalChecks=0;
            for(int days:List.of(0,1,6,29))for(String group:List.of("day","week","month")) {
                var response=statistics.dashboard(null,today.minusDays(days),today,group);
                check(response.getStatusCode().value()==200&&response.getBody()!=null,"Dashboard failed");statisticsChecks++;
            }
            for(String metric:List.of("likes","coins","favorites","shares","comments","danmaku")) {
                check(statistics.ranking(null,today.minusDays(29),today,metric).getStatusCode().value()==200,"Ranking failed");statisticsChecks++;
            }
            check(statistics.live(null).getStatusCode().value()==200,"Live statistics failed");statisticsChecks++;
            var auth=new AuthController(null);
            var historyController=new AdminController(db,auth,superAccess,manager,null,null);
            for(String section:List.of("profiles","videos","report-users","report-videos","report-danmaku","report-comments","report-replies")) {
                var first=list(historyController,section,1,"1","");adminLists++;
                int pages=(int)((((Number)first.get("total")).longValue()+19)/20);
                for(int page=2;page<=pages;page++){list(historyController,section,page,"1","");adminLists++;}
            }
            var administrators=db.queryForList("SELECT DISTINCT CAST(u.UID AS CHAR) FROM usertable u JOIN userroletable ur USING(UID) JOIN roletable r USING(RoleID) WHERE u.AccountStatus='active' AND r.RoleStatus='active' ORDER BY 1",String.class);
            for(String uid:administrators) {
                var access=new AdminAccess(db){@Override String current(jakarta.servlet.http.HttpServletRequest r){return uid;}};
                var controller=new AdminController(db,auth,access,manager,null,null);
                var permissions=access.effective(uid);
                for(var page:AdminPermissions.CATALOG)if(page.type().equals("page")&&!page.isSuperOnly()&&permissions.contains(page.id())) {
                    String section=page.section();
                    list(controller,section,"","");adminLists++;
                    if(section.equals("videos")||section.equals("profiles")) {
                        for(String state:List.of("0","1","overdue")){list(controller,section,state,"");adminLists++;}
                    }else if(section.startsWith("report-")&&!section.equals("report-types")) {
                        for(String severity:List.of("normal","medium","high")) {
                            var response=list(controller,section,"0",severity);adminLists++;
                            @SuppressWarnings("unchecked") var items=(List<Map<String,Object>>)response.get("rows");
                            if(!access.superUser(uid))for(var item:items)check(uid.equals(Objects.toString(item.get("HandlerUID"),"")),"Another administrator's pending report exposed");
                        }
                    }
                }
                list(controller,"profile","","");list(controller,"logs","","");adminLists+=2;
            }
            for(String level:List.of("Lv0","Lv1","Lv2")) {
                var users=db.queryForList("SELECT CAST(u.UID AS CHAR) UID,u.Name,l.LevelName FROM usertable u JOIN userleveltable l USING(LevelID) WHERE u.AccountStatus='active' AND l.LevelName=? ORDER BY u.UID LIMIT 1",level);
                check(!users.isEmpty(),"Missing level fixture");var user=users.get(0);
                var member=new AuthController.Member(user.get("UID").toString(),user.get("Name").toString(),level);
                var personalAuth=new AuthController(null){@Override Member currentMember(jakarta.servlet.http.HttpServletRequest r){return member;}};
                var account=new AccountCenterController(personalAuth,jdbc,null);
                account.overview(null);account.profile(null);account.blocked(0,null);account.coins(0,false,null);account.coins(0,true,null);account.experience(0,null);personalChecks+=6;
                var interaction=new InteractionController(jdbc,personalAuth,catalog,null,null);
                interaction.history(null);interaction.favorites(null);interaction.spaceRecentVideos(null);interaction.spaceSummary(null);personalChecks+=4;
                for(String relationship:List.of("following","followers","mutual")){interaction.spacePeople(relationship,"",0,null);personalChecks++;}
                var reports=new ReportCenter(jdbc,null);reports.mine(member.uid(),"","");reports.notices(member.uid());personalChecks+=2;
            }
            connection.rollback();
            System.out.println("PASS read-only queries: "+statisticsChecks+" statistics cases, "+adminLists+" lists across "+administrators.size()+" active administrators, "+personalChecks+" personal/interaction/report cases across Lv0/Lv1/Lv2.");
        }
    }
}
