package cn.edu.bilibili.home;

import cn.edu.bilibili.home.AdminRoleController.RoleInput;
import cn.edu.bilibili.home.AdminRoleController.StatusInput;
import jakarta.servlet.http.HttpServletRequest;
import java.lang.reflect.Proxy;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Offline checks: no database connections, schemas or stored data are used. */
public class AdminAccessCheck {
    static class FakeDb extends JdbcTemplate {
        final Set<Long> ids=new HashSet<>();
        boolean superUser;
        String status="active";
        int writes;
        @Override public <T>T queryForObject(String sql,Class<T> type,Object... args){
            if(type==String.class&&sql.startsWith("SELECT RoleStatus FROM roletable"))return type.cast(status);
            return type.cast(sql.contains("FROM userroletable")&&superUser?1:0);
        }
        @Override public <T>List<T> queryForList(String sql,Class<T> type,Object... args){return ids.stream().map(type::cast).toList();}
        @Override public List<Map<String,Object>> queryForList(String sql){
            check(sql.contains("RoleID=1 FOR UPDATE"));
            return List.of(Map.of("RoleID",1L));
        }
        @Override public List<Map<String,Object>> queryForList(String sql,Object... args){
            if(sql.startsWith("SELECT COALESCE(RoleName,"))return List.of(Map.of("RoleName","Reviewer"));
            check(sql.startsWith("SELECT RoleStatus FROM roletable"));
            if(args[0].equals(1L))return List.of(Map.of("RoleStatus","active"));
            return args[0].equals(3L)?List.of(Map.of("RoleStatus",status)):List.of();
        }
        @Override public Map<String,Object> queryForMap(String sql,Object... args){
            check(sql.startsWith("SELECT RoleName,COALESCE(RoleDescription"));
            return Map.of("RoleName","Reviewer","RoleDescription","","RoleStatus",status);
        }
        @Override public void execute(String sql){check(sql.equals("CALL sp_refresh_moderation_assignments()"));}
        @Override public int update(String sql,Object... args){
            writes++;
            if(sql.equals("UPDATE roletable SET RoleStatus=? WHERE RoleID=?")){
                check(args[1].equals(3L));
                status=(String)args[0];
            }else if(sql.startsWith("UPDATE roletable SET RoleName=")){
                check(args[3].equals(3L));
                status=(String)args[2];
            }else if(sql.startsWith("DELETE FROM rolepermissiontable")){
                check(args[0].equals(3L)&&ids.remove(args[1]));
            }else if(sql.startsWith("INSERT INTO rolepermissiontable")){
                check(args[0].equals(3L)&&ids.add((Long)args[1]));
            }else throw new AssertionError(sql);
            return 1;
        }
    }
    static void check(boolean value){if(!value)throw new AssertionError();}
    static void expectError(int code,Runnable fn){
        try{fn.run();throw new AssertionError("Expected HTTP "+code);}
        catch(ResponseStatusException e){check(e.getStatusCode().value()==code);}
    }
    static void denied(Runnable fn){expectError(403,fn);}
    static void checkRoleEditing(){
        FakeDb db=new FakeDb();
        var request=(HttpServletRequest)Proxy.newProxyInstance(AdminAccessCheck.class.getClassLoader(),
                new Class<?>[]{HttpServletRequest.class},(proxy,method,args)->{
                    check(method.getName().equals("setAttribute"));
                    return null;
                });
        var access=new AdminAccess(db){@Override String current(HttpServletRequest r){return "1";}};
        var auth=new AuthController(null){@Override boolean validCsrf(HttpServletRequest r){return r==request;}};
        var controller=new AdminRoleController(db,access,auth);
        var disable=new StatusInput("disabled");
        var partial=new RoleInput(3L,"Reviewer","",null,List.of(211L,310L),null);
        denied(()->controller.status(3L,disable,request));
        denied(()->controller.save(partial,request));
        db.superUser=true;
        denied(()->controller.status(3L,disable,null));
        expectError(400,()->controller.status(1L,disable,request));
        expectError(400,()->controller.save(new RoleInput(1L,"Super","","disabled",null,null),request));
        expectError(400,()->controller.status(3L,new StatusInput("invalid"),request));
        expectError(400,()->controller.status(99L,disable,request));
        check(db.writes==0);

        db.ids.addAll(Set.of(210L,212L));
        controller.status(3L,disable,request);
        controller.status(3L,disable,request);
        check(db.writes==1&&db.status.equals("disabled")&&db.ids.equals(Set.of(210L,212L)));
        controller.save(partial,request);
        check(db.status.equals("disabled")&&db.ids.equals(Set.of(210L,211L,310L)));
        controller.status(3L,new StatusInput("active"),request);
        check(db.status.equals("active")&&db.ids.equals(Set.of(210L,211L,310L)));
        controller.save(new RoleInput(3L,"Reviewer","",null,List.of(),null),request);
        check(db.ids.isEmpty());
    }
    public static void main(String[] args){
        check(AdminPermissions.CATALOG.stream().map(AdminPermissions.Entry::id).distinct().count()==50);
        check(AdminPermissions.CATALOG.stream().filter(e->e.type().equals("page")).count()==13);
        check(AdminPermissions.normalize(List.of(211L)).equals(Set.of(210L,211L)));
        for(long id:List.of(999L,200L,231L,240L,241L,242L,243L,410L,411L,420L,423L))
            expectError(400,()->AdminPermissions.normalize(List.of(id)));
        expectError(400,()->AdminPermissions.normalize(Collections.singletonList(null)));
        checkRoleEditing();
        FakeDb db=new FakeDb();AdminAccess access=new AdminAccess(db);
        db.ids.add(210L);access.require("1","videos","");denied(()->access.require("1","videos","approve"));
        db.ids.add(211L);access.require("1","videos","approve");denied(()->access.require("1","videos","reject"));
        db.ids.remove(210L);denied(()->access.require("1","videos","approve"));
        db.ids.clear();denied(()->access.require("1","users",""));denied(()->access.requireSuper("1"));
        db.superUser=true;access.requireSuper("1");for(var e:AdminPermissions.CATALOG)if(!e.type().equals("module"))access.require("1",e.section(),e.action());
        System.out.println("PASS: catalog IDs, role status isolation, partial grants, revocation, read-only access, separate approve/reject checks, super role");
    }
}
