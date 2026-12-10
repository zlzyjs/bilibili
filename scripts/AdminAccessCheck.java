package cn.edu.bilibili.home;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Offline checks: no database connections, schemas or stored data are used. */
public class AdminAccessCheck {
    static class FakeDb extends JdbcTemplate {
        Set<Long> ids=new HashSet<>();boolean superUser;
        @Override public <T>T queryForObject(String sql,Class<T> type,Object... args){return type.cast(superUser?1:0);}
        @Override public <T>List<T> queryForList(String sql,Class<T> type,Object... args){return ids.stream().map(type::cast).toList();}
    }
    static void check(boolean value){if(!value)throw new AssertionError();}
    static void denied(Runnable fn){try{fn.run();throw new AssertionError("Expected denial");}catch(ResponseStatusException e){check(e.getStatusCode().value()==403);}}
    public static void main(String[] args){
        check(AdminPermissions.CATALOG.stream().map(AdminPermissions.Entry::id).distinct().count()==46);
        check(AdminPermissions.CATALOG.stream().filter(e->e.type().equals("page")).count()==12);
        check(AdminPermissions.normalize(List.of(211L)).equals(Set.of(210L,211L)));
        try{AdminPermissions.normalize(List.of(999L));throw new AssertionError();}catch(ResponseStatusException expected){}
        FakeDb db=new FakeDb();AdminAccess access=new AdminAccess(db);
        db.ids.add(210L);access.require("1","videos","");denied(()->access.require("1","videos","approve"));
        db.ids.add(211L);access.require("1","videos","approve");denied(()->access.require("1","videos","reject"));
        db.ids.remove(210L);denied(()->access.require("1","videos","approve"));
        db.ids.clear();denied(()->access.require("1","users",""));denied(()->access.requireSuper("1"));
        db.superUser=true;access.requireSuper("1");for(var e:AdminPermissions.CATALOG)if(!e.type().equals("module"))access.require("1",e.section(),e.action());
        System.out.println("PASS: catalog IDs, 12 pages, action parents, read-only access, separate approve/reject checks, revocation, super role");
    }
}
