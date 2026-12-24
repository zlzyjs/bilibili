package cn.edu.bilibili.home;

import java.util.*;
import java.util.stream.IntStream;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.*;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Offline contract checks. No data source, SQL execution or running application required. */
public class ReportModerationCheck {
    static void check(boolean condition) {
        if (!condition) throw new AssertionError();
    }

    static final class Fake extends JdbcTemplate implements PlatformTransactionManager {
        String state="public";
        int size=33, changes, handles, closes, commits, rollbacks;
        boolean lostHandle, failedUpdate, lastAdmin, wrongAssignee, ineligible;
        final ReportModeration moderation=new ReportModeration(this,new TransactionTemplate(this));

        public TransactionStatus getTransaction(TransactionDefinition definition){return new SimpleTransactionStatus();}
        public void commit(TransactionStatus status){commits++;}
        public void rollback(TransactionStatus status){rollbacks++;}
        @Override public void execute(String sql){check(sql.equals("CALL sp_refresh_moderation_assignments()"));}
        @Override public <T>T queryForObject(String sql,Class<T> type,Object... args){
            if(sql.startsWith("SELECT CategoryID"))return type.cast(10009L);
            check(sql.startsWith("SELECT fn_moderator_eligible"));
            return type.cast(ineligible?0:1);
        }
        @Override public List<Map<String,Object>> queryForList(String sql){
            check(sql.contains("roletable WHERE RoleID=1 FOR UPDATE"));
            return List.of();
        }
        @Override public <T> List<T> queryForList(String sql, Class<T> type){
            return queryForList(sql,type,new Object[0]);
        }
        @Override public <T> List<T> queryForList(String sql, Class<T> type, Object... args){
            check(sql.contains("FOR UPDATE"));
            if(sql.contains("FROM userroletable"))return lastAdmin?List.of(type.cast("10003")):List.of();
            if(sql.contains("FROM reporttable")){
                check(sql.contains("TargetType=?")&&sql.contains("TargetID=")&&sql.contains("Status=0")&&(sql.contains("ORDER BY ReportID")||sql.contains("ORDER BY r.ReportID")));
                check(args[1].equals("10003"));
                if(sql.contains("h.HandlerUID"))return IntStream.rangeClosed(1,size).mapToObj(i->type.cast(wrongAssignee?"456":"123")).toList();
                return IntStream.rangeClosed(1,size).mapToObj(i->type.cast(String.valueOf(i))).toList();
            }
            check(args[0].equals("10003"));
            return state==null?List.of():List.of(type.cast(state));
        }
        @Override public int update(String sql, Object... args){
            if(sql.startsWith("UPDATE reporthandletable")){
                check(sql.contains("HandleResult IS NULL")&&args.length<=503);
                handles+=args.length-3;
                return args.length-3-(lostHandle?1:0);
            }
            if(sql.startsWith("UPDATE reporttable")){
                check(sql.contains("WHERE Status=0"));
                closes+=args.length;
                return args.length;
            }
            changes++;
            if(failedUpdate)return 0;
            if(sql.startsWith("UPDATE videotable"))check(sql.contains("VideoStatus='removed',VisibleStatus='private'"));
            state=sql.contains("AccountStatus")?"banned":"removed";
            return 1;
        }

        Map<String,String> request(){
            return new HashMap<>(Map.of("scope","group","targetId","10003","targetState",Objects.toString(state,"public"),
                    "id",String.valueOf(size),"pendingCount",String.valueOf(size),"confirmed","true"));
        }
        void reject(int type,int result,int expected,String... values){
            var input=request();
            for(int i=0;i<values.length;i+=2)input.put(values[i],values[i+1]);
            try {
                moderation.decide(type,input,"123",result,"已核实");
                throw new AssertionError("Unexpected success");
            } catch(ResponseStatusException e) {
                check(e.getStatusCode().value()==expected && commits==0);
                if(expected==409)check(rollbacks>0);
            }
        }
    }

    public static void main(String[] args){
        var unauthorized=new Fake();unauthorized.wrongAssignee=true;
        unauthorized.reject(0,2,403);
        check(unauthorized.changes==0&&unauthorized.handles==0);
        unauthorized=new Fake();unauthorized.ineligible=true;
        unauthorized.reject(0,2,403);
        check(unauthorized.changes==0&&unauthorized.handles==0);
        var f=new Fake();
        f.reject(0,2,400,"scope","single");
        f.reject(0,0,400,"scope","single");
        f.reject(0,2,400,"confirmed","false");
        f.reject(0,2,409,"id","32");
        f.reject(0,2,409,"pendingCount","32");
        f.reject(0,2,409,"targetState","removed");
        check(f.changes==0&&f.closes==0);
        f.state=null;
        f.reject(0,2,409);
        f.state="active";f.lastAdmin=true;
        f.reject(5,3,409);
        f=new Fake();f.failedUpdate=true;
        f.reject(0,2,409);
        check(f.handles==0);
        f=new Fake();f.lostHandle=true;
        f.reject(0,2,409);
        check(f.rollbacks==1);
        f=new Fake();f.state="removed";f.size=32;
        f.reject(0,0,409);
        f.moderation.decide(0,f.request(),"123",2,"已核实");
        check(f.changes==0&&f.handles==32&&f.closes==32&&f.commits==1);
        f=new Fake();
        f.moderation.decide(0,f.request(),"123",0,"已核实");
        check(f.changes==0&&f.closes==33&&f.commits==1);
        for(int type:new int[]{0,1,2,3,5}){
            for(int size:new int[]{1,33,1001}){
                f=new Fake();f.size=size;f.state=type==0?"public":"active";
                var result=f.moderation.decide(type,f.request(),"123",type==0?2:type==5?3:1,"已核实");
                check(result.count()==size&&f.changes==1&&f.handles==size&&f.closes==size&&f.commits==1);
            }
        }
        System.out.println("Report moderation checks passed");
    }
}
