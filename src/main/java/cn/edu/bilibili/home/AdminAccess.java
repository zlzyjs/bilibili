package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

@Service
class AdminAccess {
    // RoleID 1 is reserved for the built-in super administrator; its name is editable.
    static final long SUPER_ROLE=1;
    private final JdbcTemplate db;
    private volatile boolean categorySchemaReady;
    AdminAccess(JdbcTemplate db){this.db=db;}
    void ready(){
        Integer tables=db.queryForObject("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('roletable','userroletable','rolepermissiontable','userrolepermissiontable')",Integer.class);
        if(tables==null||tables!=4)throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"角色权限数据库尚未完成迁移，请先完成管理员数据升级");
        if(!categorySchemaReady){
            synchronized(this){
                if(!categorySchemaReady){
                    db.execute("CREATE TABLE IF NOT EXISTS rolecategorytable (RoleID bigint UNSIGNED NOT NULL,CategoryID bigint UNSIGNED NOT NULL,PRIMARY KEY(RoleID,CategoryID),CONSTRAINT fk_rolecategory_role FOREIGN KEY(RoleID) REFERENCES roletable(RoleID) ON DELETE CASCADE,CONSTRAINT fk_rolecategory_category FOREIGN KEY(CategoryID) REFERENCES videocategorytable(CategoryID) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
                    db.execute("CREATE TABLE IF NOT EXISTS userrolecategorytable (UID bigint UNSIGNED NOT NULL,RoleID bigint UNSIGNED NOT NULL,CategoryID bigint UNSIGNED NOT NULL,PRIMARY KEY(UID,RoleID,CategoryID),CONSTRAINT fk_userrolecategory_userrole FOREIGN KEY(UID,RoleID) REFERENCES userroletable(UID,RoleID) ON DELETE CASCADE,CONSTRAINT fk_userrolecategory_rolecategory FOREIGN KEY(RoleID,CategoryID) REFERENCES rolecategorytable(RoleID,CategoryID) ON DELETE CASCADE) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
                    db.update("INSERT IGNORE INTO permissiontable(PermissionID,PermissionName,ParentPermissionID,NodeType,SortOrder) VALUES(240,'视频列表',200,'page',240)");
                    categorySchemaReady=true;
                }
            }
        }
    }
    boolean superUser(Object uid){return db.queryForObject("SELECT COUNT(*) FROM userroletable ur JOIN roletable r USING(RoleID) WHERE ur.UID=? AND r.RoleID=? AND r.RoleStatus='active'",Integer.class,uid,SUPER_ROLE)>0;}
    boolean member(Object uid){return db.queryForObject("SELECT COUNT(*) FROM usertable u JOIN userroletable ur USING(UID) JOIN roletable r USING(RoleID) WHERE u.UID=? AND u.AccountStatus='active' AND r.RoleStatus='active'",Integer.class,uid)>0;}
    String current(HttpServletRequest request){
        ready();
        Object uid=request.getSession(false)==null?null:request.getSession(false).getAttribute("admin.uid");
        if(uid==null||!(request.getSession(false).getAttribute(AuthController.PASSWORD_VERSION) instanceof String version)
                ||!member(uid)||db.queryForObject("SELECT COUNT(*) FROM usertable WHERE UID=? AND SHA2(Password,256)=?",Integer.class,uid,version)==0)
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"管理员会话已失效，请重新登录");
        return uid.toString();
    }
    Set<Long> effective(Object uid){
        if(superUser(uid)){Set<Long> ids=new LinkedHashSet<>();AdminPermissions.CATALOG.forEach(e->ids.add(e.id()));return ids;}
        Set<Long> ids=new LinkedHashSet<>(db.queryForList("SELECT DISTINCT up.PermissionID FROM userrolepermissiontable up JOIN userroletable ur ON ur.UID=up.UID AND ur.RoleID=up.RoleID JOIN roletable r ON r.RoleID=ur.RoleID JOIN rolepermissiontable rp ON rp.RoleID=up.RoleID AND rp.PermissionID=up.PermissionID WHERE up.UID=? AND r.RoleStatus='active'",Long.class,uid));
        // Older role configurations may still include pages protected by requireSuper.
        for(var entry:AdminPermissions.CATALOG)if(entry.isSuperOnly())ids.remove(entry.id());
        return ids;
    }
    void require(Object uid,String section,String action){
        if((section.equals("profile")||section.equals("logs"))&&action.isEmpty())return;
        Set<Long> ids=effective(uid);
        if(!ids.contains(AdminPermissions.id(section,""))||(!action.isEmpty()&&!ids.contains(AdminPermissions.id(section,action))))throw new ResponseStatusException(HttpStatus.FORBIDDEN,"没有此页面或操作的权限");
    }
    Set<Long> categories(Object uid){
        if(superUser(uid))return new LinkedHashSet<>(db.queryForList("SELECT CategoryID FROM videocategorytable",Long.class));
        return new LinkedHashSet<>(db.queryForList("""
                SELECT DISTINCT uc.CategoryID FROM userrolecategorytable uc
                JOIN roletable r ON r.RoleID=uc.RoleID AND r.RoleStatus='active'
                WHERE uc.UID=?
                """,Long.class,uid));
    }
    boolean categoryAllowed(Object uid,Object categoryId){
        if(superUser(uid))return true;
        if(categoryId==null||Objects.toString(categoryId,"").isBlank())return false;
        try{return categories(uid).contains(Long.valueOf(categoryId.toString()));}
        catch(NumberFormatException e){return false;}
    }
    void requireSuper(Object uid){if(!superUser(uid))throw new ResponseStatusException(HttpStatus.FORBIDDEN,"仅超级管理员可管理角色和授权");}
}
