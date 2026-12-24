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
    // 分区授权复用现有权限表，使用预留高位ID存储分区范围，避免新增表和字段。
    static final long CATEGORY_PERMISSION_BASE=1_000_000_000L;
    private final JdbcTemplate db;
    private volatile boolean permissionSeedReady;
    AdminAccess(JdbcTemplate db){this.db=db;}
    static long categoryPermissionId(long categoryId){return CATEGORY_PERMISSION_BASE+categoryId;}
    static boolean isCategoryPermission(long permissionId){return permissionId>CATEGORY_PERMISSION_BASE;}
    void ready(){
        Integer tables=db.queryForObject("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('roletable','userroletable','rolepermissiontable','userrolepermissiontable')",Integer.class);
        if(tables==null||tables!=4)throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"角色权限数据库尚未完成迁移，请先完成管理员数据升级");
        if(!permissionSeedReady){
            synchronized(this){
                if(!permissionSeedReady){
                    db.update("INSERT IGNORE INTO permissiontable(PermissionID,PermissionName,ParentPermissionID,NodeType,SortOrder) VALUES(240,'视频列表',200,'page',240)");
                    permissionSeedReady=true;
                }
            }
        }
    }
    void ensureCategoryPermissions(Collection<Long> categoryIds){
        for(Long categoryId:categoryIds){
            db.update("INSERT IGNORE INTO permissiontable(PermissionID,PermissionName,ParentPermissionID,NodeType,SortOrder) VALUES(?,?,200,'page',?)",
                    categoryPermissionId(categoryId),"分区范围#"+categoryId,categoryId);
        }
    }
    Set<Long> roleCategories(long roleId){
        return new LinkedHashSet<>(db.queryForList("SELECT PermissionID-? FROM rolepermissiontable WHERE RoleID=? AND PermissionID>?",Long.class,CATEGORY_PERMISSION_BASE,roleId,CATEGORY_PERMISSION_BASE));
    }
    Set<Long> userRoleCategories(Object uid,long roleId){
        return new LinkedHashSet<>(db.queryForList("SELECT PermissionID-? FROM userrolepermissiontable WHERE UID=? AND RoleID=? AND PermissionID>?",Long.class,CATEGORY_PERMISSION_BASE,uid,roleId,CATEGORY_PERMISSION_BASE));
    }
    void removeCategoryPermission(long categoryId){
        long permissionId=categoryPermissionId(categoryId);
        db.update("DELETE FROM userrolepermissiontable WHERE PermissionID=?",permissionId);
        db.update("DELETE FROM rolepermissiontable WHERE PermissionID=?",permissionId);
        db.update("DELETE FROM permissiontable WHERE PermissionID=?",permissionId);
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
        ids.removeIf(AdminAccess::isCategoryPermission);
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
                SELECT DISTINCT up.PermissionID-? FROM userrolepermissiontable up
                JOIN userroletable ur ON ur.UID=up.UID AND ur.RoleID=up.RoleID
                JOIN roletable r ON r.RoleID=ur.RoleID AND r.RoleStatus='active'
                JOIN rolepermissiontable rp ON rp.RoleID=up.RoleID AND rp.PermissionID=up.PermissionID
                WHERE up.UID=? AND up.PermissionID>?
                """,Long.class,CATEGORY_PERMISSION_BASE,uid,CATEGORY_PERMISSION_BASE));
    }
    boolean categoryAllowed(Object uid,Object categoryId){
        if(superUser(uid))return true;
        if(categoryId==null||Objects.toString(categoryId,"").isBlank())return false;
        try{return categories(uid).contains(Long.valueOf(categoryId.toString()));}
        catch(NumberFormatException e){return false;}
    }
    void requireSuper(Object uid){if(!superUser(uid))throw new ResponseStatusException(HttpStatus.FORBIDDEN,"仅超级管理员可管理角色和授权");}
    static String requestedOperator(HttpServletRequest request){
        return request==null?"":Objects.requireNonNullElse(request.getParameter("operator"),"");
    }
    String recordOwner(Object uid,String requested){
        String operator=Objects.requireNonNullElse(requested,"").strip();
        boolean superAdmin=superUser(uid);
        if(!superAdmin){
            if(!operator.isEmpty()&&!operator.equals(uid.toString()))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,"仅超级管理员可筛选其他管理员的记录");
            return uid.toString();
        }
        if(!operator.isEmpty()&&!AuthController.validUid(operator))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"管理员编号无效");
        return operator;
    }
    void refreshAssignments(){db.execute("CALL sp_refresh_moderation_assignments()");}
    void requireAuditReviewer(Object uid,String auditId,boolean writing){
        var rows=db.queryForList("SELECT AuditStatus,CAST(ReviewerUID AS CHAR) ReviewerUID FROM audittable WHERE AuditID=?",auditId);
        if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"审核事项不存在");
        var row=rows.get(0);
        if((!superUser(uid)||(writing&&((Number)row.get("AuditStatus")).intValue()==0))
                && !Objects.toString(row.get("ReviewerUID"),"").equals(uid.toString()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"该审核事项未分配给你");
    }
    void requireReportHandler(Object uid,int type,String targetId){
        if(superUser(uid))return;
        Integer owned=db.queryForObject("SELECT COUNT(*) FROM reporttable r JOIN reporthandletable h USING(ReportID) WHERE r.TargetType=? AND r.TargetID=? AND h.HandlerUID=?",Integer.class,type,targetId,uid);
        if(owned==null||owned==0)throw new ResponseStatusException(HttpStatus.FORBIDDEN,"该举报事项未分配给你");
    }
}
