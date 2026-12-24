package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import java.util.*;

@RestController
@RequestMapping("/api/admin/access")
class AdminRoleController {
    private final JdbcTemplate db; private final AdminAccess access; private final AuthController auth;
    AdminRoleController(JdbcTemplate db,AdminAccess access,AuthController auth){this.db=db;this.access=access;this.auth=auth;}
    record RoleInput(Long id,String name,String description,String status,List<Long> permissions,List<Long> categories){}
    record StatusInput(String status){}
    record GrantInput(String uid,Long roleId,List<Long> permissions,List<Long> categories){}
    private ResponseStatusException bad(String message){return new ResponseStatusException(HttpStatus.BAD_REQUEST,message);}
    private String scalar(String sql,Object... args){var rows=db.queryForList(sql,args);return rows.isEmpty()?"":Objects.toString(rows.get(0).values().iterator().next(),"");}
    @ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<Map<String,String>> error(ResponseStatusException e){return org.springframework.http.ResponseEntity.status(e.getStatusCode()).body(Map.of("message",Objects.requireNonNullElse(e.getReason(),"操作失败")));}
    @ExceptionHandler(org.springframework.dao.DataAccessException.class)
    org.springframework.http.ResponseEntity<Map<String,String>> conflict(){return org.springframework.http.ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("message","配置存在关联记录或已发生变化，请刷新后重试"));}
    private String guard(HttpServletRequest r,String page,String action,boolean write){
        if(write&&!auth.validCsrf(r))throw new ResponseStatusException(HttpStatus.FORBIDDEN,"页面会话已失效");
        String uid=access.current(r);access.requireSuper(uid);access.require(uid,page,action);return uid;
    }
    @GetMapping("/catalog") Object catalog(HttpServletRequest r){guard(r,"roles","",false);return AdminPermissions.CATALOG;}
    @GetMapping("/categories") Object categories(HttpServletRequest r){guard(r,"roles","",false);return db.queryForList("SELECT CAST(CategoryID AS CHAR) CategoryID,CategoryName FROM videocategorytable ORDER BY CategoryName COLLATE utf8mb4_zh_0900_as_cs,CategoryID");}
    @GetMapping("/roles") Object roles(HttpServletRequest r){guard(r,"roles","",false);return db.queryForList("SELECT CAST(RoleID AS CHAR) RoleID,RoleName,RoleDescription,RoleStatus,CreationTime FROM roletable ORDER BY RoleID");}
    @GetMapping("/roles/{id}/permissions") Object rolePermissions(@PathVariable long id,HttpServletRequest r){guard(r,"roles","",false);return db.queryForList("SELECT PermissionID FROM rolepermissiontable WHERE RoleID=? AND PermissionID<?",Long.class,id,AdminAccess.CATEGORY_PERMISSION_BASE);}
    @GetMapping("/roles/{id}/categories") Object roleCategories(@PathVariable long id,HttpServletRequest r){guard(r,"roles","",false);return new ArrayList<>(access.roleCategories(id));}
    private List<Long> normalizeCategories(List<Long> ids){
        Set<Long> selected=new LinkedHashSet<>();
        for(Long id:ids){if(id==null)throw bad("分区无效，请刷新后重试");selected.add(id);}
        if(selected.isEmpty())return List.of();
        String placeholders=String.join(",",Collections.nCopies(selected.size(),"?"));
        Integer count=db.queryForObject("SELECT COUNT(*) FROM videocategorytable WHERE CategoryID IN ("+placeholders+")",Integer.class,selected.toArray());
        if(count==null||count!=selected.size())throw bad("所选分区不存在，请刷新后重试");
        return new ArrayList<>(selected);
    }
    private void validateStatus(String status){
        if(!"active".equals(status)&&!"disabled".equals(status))throw bad("角色状态无效");
    }
    private String lockRole(long id){
        var rows=db.queryForList("SELECT RoleStatus FROM roletable WHERE RoleID=? FOR UPDATE",id);
        if(rows.isEmpty())throw bad("角色不存在");
        return (String)rows.get(0).get("RoleStatus");
    }
    @PostMapping("/roles/{id}/status") @Transactional(isolation=Isolation.READ_COMMITTED)
    void status(@PathVariable long id,@RequestBody StatusInput b,HttpServletRequest r){
        guard(r,"roles","active".equals(b.status())?"enable":"disable",true);
        validateStatus(b.status());
        if(id==AdminAccess.SUPER_ROLE)throw bad("内置超级管理员角色始终启用");
        db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
        String previous=lockRole(id);
        String roleName=scalar("SELECT COALESCE(RoleName,'未知角色') FROM roletable WHERE RoleID=?",id);
        AdminOperationLogs.describe(r,"active".equals(b.status())?"启用角色「{}」":"停用角色「{}」",roleName);
        if(!previous.equals(b.status())){
            db.update("UPDATE roletable SET RoleStatus=? WHERE RoleID=?",b.status(),id);
            access.refreshAssignments();
        }
    }
    @PostMapping("/roles") @Transactional(isolation=Isolation.READ_COMMITTED)
    Object save(@RequestBody RoleInput b,HttpServletRequest r){
        String uid=guard(r,"roles",b.id()==null?"create":"edit",true);
        if(b.name()==null||b.name().isBlank()||b.name().strip().length()>50||b.description()!=null&&b.description().length()>255)throw bad("请检查角色名称和职责长度");
        if(b.id()==null||b.status()!=null)validateStatus(b.status());
        // Serialize changes to built-in role and assignments to protect the final administrator.
        db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
        if(db.queryForObject("SELECT COUNT(*) FROM roletable WHERE RoleName=? AND RoleID<>?",Integer.class,b.name().strip(),b.id()==null?0:b.id())>0)throw bad("角色名称已存在");
        Long id=b.id();boolean created=id==null;String name=b.name().strip(),desc=Objects.toString(b.description(),"");
        String oldName="",oldDesc="",oldStatus="";Set<Long> had=new HashSet<>();
        if(created){
            db.update("INSERT INTO roletable(RoleName,RoleDescription,RoleStatus) VALUES(?,?,?)",name,b.description(),b.status());
            id=db.queryForObject("SELECT LAST_INSERT_ID()",Long.class);
        }else{
            // An edit of the role or its permissions must preserve the latest independent switch change.
            String previous=lockRole(id);
            var old=db.queryForMap("SELECT RoleName,COALESCE(RoleDescription,'') RoleDescription,RoleStatus FROM roletable WHERE RoleID=?",id);
            oldName=Objects.toString(old.get("RoleName"),"");oldDesc=Objects.toString(old.get("RoleDescription"),"");oldStatus=Objects.toString(old.get("RoleStatus"),"");
            had=new HashSet<>(db.queryForList("SELECT PermissionID FROM rolepermissiontable WHERE RoleID=? AND PermissionID<?",Long.class,id,AdminAccess.CATEGORY_PERMISSION_BASE));
            String next=Objects.requireNonNullElse(b.status(),previous);
            if(id==AdminAccess.SUPER_ROLE&&!next.equals("active"))throw bad("内置超级管理员角色不能禁用");
            if(!previous.equals(next))access.require(uid,"roles",next.equals("active")?"enable":"disable");
            db.update("UPDATE roletable SET RoleName=?,RoleDescription=?,RoleStatus=? WHERE RoleID=?",name,b.description(),next,id);
        }
        if(b.permissions()!=null){
            access.require(uid,"roles","permissions");
            if(id==1)throw bad("超级管理员权限固定为全部权限");
            Set<Long> selected=AdminPermissions.normalize(b.permissions());
            // Delete only removed permissions; FK cascades revoke affected personal grants.
            Set<Long> previous=new HashSet<>(db.queryForList("SELECT PermissionID FROM rolepermissiontable WHERE RoleID=? AND PermissionID<?",Long.class,id,AdminAccess.CATEGORY_PERMISSION_BASE));
            for(Long old:previous)if(!selected.contains(old))db.update("DELETE FROM rolepermissiontable WHERE RoleID=? AND PermissionID=?",id,old);
            for(Long p:selected)if(!previous.contains(p))db.update("INSERT INTO rolepermissiontable(RoleID,PermissionID) VALUES(?,?)",id,p);
        }
        if(b.categories()!=null){
            access.require(uid,"roles","permissions");
            if(id==1)throw bad("超级管理员固定拥有全部分区管理权限");
            List<Long> selected=normalizeCategories(b.categories());
            access.ensureCategoryPermissions(selected);
            Set<Long> previous=access.roleCategories(id);
            for(Long old:previous)if(!selected.contains(old))db.update("DELETE FROM rolepermissiontable WHERE RoleID=? AND PermissionID=?",id,AdminAccess.categoryPermissionId(old));
            for(Long category:selected)if(!previous.contains(category))db.update("INSERT INTO rolepermissiontable(RoleID,PermissionID) VALUES(?,?)",id,AdminAccess.categoryPermissionId(category));
        }
        access.refreshAssignments();
        Set<Long> now=new HashSet<>(db.queryForList("SELECT PermissionID FROM rolepermissiontable WHERE RoleID=? AND PermissionID<?",Long.class,id,AdminAccess.CATEGORY_PERMISSION_BASE));
        if(created){
            if(now.isEmpty())AdminOperationLogs.describe(r,"新增角色「{}」，暂未分配权限",name);
            else AdminOperationLogs.describe(r,"新增角色「{}」，分配 {} 项权限",name,now.size());
            return Map.of("id",id);
        }
        List<String> changes=new ArrayList<>();
        if(!oldDesc.equals(desc))changes.add("调整职责说明");
        String newStatus=db.queryForObject("SELECT RoleStatus FROM roletable WHERE RoleID=?",String.class,id);
        if(!oldStatus.equals(newStatus))changes.add("active".equals(newStatus)?"将状态改为启用":"将状态改为停用");
        Set<Long> added=new TreeSet<>(now);added.removeAll(had);
        Set<Long> removed=new TreeSet<>(had);removed.removeAll(now);
        if(!added.isEmpty()&&!removed.isEmpty())changes.add("新增权限 "+added.size()+" 项、移除权限 "+removed.size()+" 项（现共 "+now.size()+" 项）");
        else if(!removed.isEmpty())changes.add("移除权限 "+removed.size()+" 项（现共 "+now.size()+" 项）");
        else if(!added.isEmpty())changes.add("新增权限 "+added.size()+" 项（现共 "+now.size()+" 项）");
        boolean renamed=!oldName.equals(name);
        if(renamed&&changes.isEmpty())AdminOperationLogs.describe(r,"将角色「{}」修改为「{}」",oldName,name);
        else if(renamed)AdminOperationLogs.describe(r,"将角色「{}」修改为「{}」：{}",oldName,name,String.join("，",changes));
        else if(!changes.isEmpty())AdminOperationLogs.describe(r,"修改角色「{}」：{}",name,String.join("，",changes));
        else AdminOperationLogs.describe(r,"保存角色「{}」，内容未变更",name);
        return Map.of("id",id);
    }
    @DeleteMapping("/roles/{id}") @Transactional(isolation=Isolation.READ_COMMITTED)
    void delete(@PathVariable long id,HttpServletRequest r){guard(r,"roles","delete",true);db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");if(id==1)throw bad("不能删除超级管理员角色");
        String roleName=scalar("SELECT COALESCE(RoleName,'未知角色') FROM roletable WHERE RoleID=?",id);
        AdminOperationLogs.describe(r,"删除角色「{}」",roleName);
        if(db.queryForObject("SELECT COUNT(*) FROM userroletable WHERE RoleID=?",Integer.class,id)>0)throw bad("请先撤销该角色的用户分配");
        db.update("DELETE FROM rolepermissiontable WHERE RoleID=?",id);db.update("DELETE FROM roletable WHERE RoleID=?",id);}
    @GetMapping("/users")
    Object users(@RequestParam(defaultValue="") String q,HttpServletRequest r){
        guard(r,"grants","",false);
        String search=q.strip();
        return db.queryForList("""
                SELECT CAST(u.UID AS CHAR) UID,u.Name,u.Phone,u.AccountStatus,
                       GROUP_CONCAT(r.RoleName ORDER BY r.RoleID SEPARATOR ' / ') RoleNames
                FROM usertable u LEFT JOIN userroletable ur ON ur.UID=u.UID
                LEFT JOIN roletable r ON r.RoleID=ur.RoleID
                WHERE CAST(u.UID AS CHAR)=? OR u.Phone=? OR LOCATE(?,u.Name)>0
                GROUP BY u.UID,u.Name,u.Phone,u.AccountStatus ORDER BY u.UID LIMIT 50
                """,search,search,search);
    }
    @GetMapping("/members")
    Object members(@RequestParam(required=false) Long roleId,@RequestParam(defaultValue="") String q,HttpServletRequest r){
        guard(r,"grants","",false);
        String search=q.strip();
        // Match the requested assignment separately so the list still shows every role of a member.
        return db.queryForList("""
                SELECT CAST(u.UID AS CHAR) UID,u.Name,u.AccountStatus,
                       GROUP_CONCAT(r.RoleName ORDER BY r.RoleID SEPARATOR ' / ') RoleNames
                FROM usertable u JOIN userroletable ur USING(UID) JOIN roletable r USING(RoleID)
                WHERE (? IS NULL OR EXISTS (
                    SELECT 1 FROM userroletable m WHERE m.UID=u.UID AND m.RoleID=?
                ))
                  AND (?='' OR CAST(u.UID AS CHAR)=? OR u.Phone=? OR LOCATE(?,u.Name)>0)
                GROUP BY u.UID,u.Name,u.AccountStatus ORDER BY u.UID
                """,roleId,roleId,search,search,search,search);
    }
    @GetMapping("/users/{uid}") Object grants(@PathVariable String uid,HttpServletRequest r){guard(r,"grants","",false);return Map.of("roles",db.queryForList("SELECT CAST(ur.RoleID AS CHAR) RoleID,r.RoleName,r.RoleStatus FROM userroletable ur JOIN roletable r USING(RoleID) WHERE ur.UID=?",uid),"permissions",db.queryForList("SELECT CAST(RoleID AS CHAR) RoleID,PermissionID FROM userrolepermissiontable WHERE UID=? AND PermissionID<?",uid,AdminAccess.CATEGORY_PERMISSION_BASE),"categories",db.queryForList("SELECT CAST(RoleID AS CHAR) RoleID,PermissionID-? AS CategoryID FROM userrolepermissiontable WHERE UID=? AND PermissionID>?",AdminAccess.CATEGORY_PERMISSION_BASE,uid,AdminAccess.CATEGORY_PERMISSION_BASE));}
    record RoleGrantInput(Long roleId,List<Long> permissions,List<Long> categories){}
    record BatchGrantInput(String uid,List<RoleGrantInput> roles){}
    @PostMapping("/grants/batch") @Transactional(isolation=Isolation.READ_COMMITTED)
    void batchGrant(@RequestBody BatchGrantInput b,HttpServletRequest r){
        guard(r,"grants","permissions",true);
        if(!AuthController.validUid(b.uid())||b.roles()==null)throw bad("请选择用户与角色");
        db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
        if(db.queryForObject("SELECT COUNT(*) FROM usertable WHERE UID=? AND AccountStatus='active'",Integer.class,b.uid())!=1)throw bad("用户不存在或已禁用");
        Set<Long> selected=new LinkedHashSet<>();
        for(var role:b.roles())if(role==null||role.roleId()==null||!selected.add(role.roleId()))throw bad("角色无效或重复");
        Set<Long> previous=new HashSet<>(db.queryForList("SELECT RoleID FROM userroletable WHERE UID=?",Long.class,b.uid()));
        for(var role:b.roles()){
            String status=scalar("SELECT RoleStatus FROM roletable WHERE RoleID=? FOR UPDATE",role.roleId());
            // Existing disabled roles remain viewable; their grants must remain unchanged.
            if("disabled".equals(status)&&previous.contains(role.roleId()))continue;
            grant(new GrantInput(b.uid(),role.roleId(),role.permissions(),role.categories()),r);
        }
        for(Long id:previous)if(!selected.contains(id))revoke(b.uid(),id,r);
        AdminOperationLogs.describe(r,"更新用户 UID {} 的管理员授权，共分配 {} 个角色",b.uid(),selected.size());
    }
    @PostMapping("/grants") @Transactional(isolation=Isolation.READ_COMMITTED)
    void grant(@RequestBody GrantInput b,HttpServletRequest r){
        guard(r,"grants","permissions",true);if(!AuthController.validUid(b.uid())||b.roleId()==null)throw bad("请选择用户与角色");
        db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
        var role=db.queryForList("SELECT RoleStatus FROM roletable WHERE RoleID=? FOR UPDATE",b.roleId());if(role.isEmpty()||!role.get(0).get("RoleStatus").equals("active"))throw bad("角色不存在或已停用");
        if(db.queryForObject("SELECT COUNT(*) FROM usertable WHERE UID=? AND AccountStatus='active'",Integer.class,b.uid())!=1)throw bad("用户不存在或已禁用");
        boolean assigned=db.queryForObject("SELECT COUNT(*) FROM userroletable WHERE UID=? AND RoleID=?",Integer.class,b.uid(),b.roleId())>0;
        if(!assigned)access.require(access.current(r),"grants","assign");
        Set<Long> selected=AdminPermissions.normalize(Objects.requireNonNullElse(b.permissions(),List.of()));
        List<Long> selectedCategories=List.of();
        if(b.roleId()!=1){
            Set<Long> allowed=new HashSet<>(db.queryForList("SELECT PermissionID FROM rolepermissiontable WHERE RoleID=? AND PermissionID<?",Long.class,b.roleId(),AdminAccess.CATEGORY_PERMISSION_BASE));
            if(!allowed.containsAll(selected))throw bad("个人授权不能超出角色权限范围");
            selectedCategories=normalizeCategories(Objects.requireNonNullElse(b.categories(),List.of()));
            access.ensureCategoryPermissions(selectedCategories);
            Set<Long> allowedCategories=access.roleCategories(b.roleId());
            if(!allowedCategories.containsAll(selectedCategories))throw bad("个人分区不能超出角色分区范围");
        }
        String userName=scalar("SELECT COALESCE(Name,'未知用户') FROM usertable WHERE UID=?",b.uid());
        String roleName=scalar("SELECT COALESCE(RoleName,'未知角色') FROM roletable WHERE RoleID=?",b.roleId());
        Set<Long> had=new HashSet<>(db.queryForList("SELECT PermissionID FROM userrolepermissiontable WHERE UID=? AND RoleID=? AND PermissionID<?",Long.class,b.uid(),b.roleId(),AdminAccess.CATEGORY_PERMISSION_BASE));
        if(b.roleId()==1)AdminOperationLogs.describe(r,assigned?"保存用户「{}」角色「{}」的授权，权限未变更":"为用户「{}」授予角色「{}」",userName,roleName);
        else if(!assigned){
            if(selected.isEmpty())AdminOperationLogs.describe(r,"为用户「{}」授予角色「{}」",userName,roleName);
            else AdminOperationLogs.describe(r,"为用户「{}」授予角色「{}」，附加权限 {} 项",userName,roleName,selected.size());
        }else{
            Set<Long> added=new TreeSet<>(selected);added.removeAll(had);
            Set<Long> removed=new TreeSet<>(had);removed.removeAll(selected);
            if(added.isEmpty()&&removed.isEmpty())AdminOperationLogs.describe(r,"保存用户「{}」角色「{}」的授权，未修改附加权限（共 {} 项）",userName,roleName,selected.size());
            else if(removed.isEmpty())AdminOperationLogs.describe(r,"将用户「{}」角色「{}」的附加权限由 {} 项增加为 {} 项",userName,roleName,had.size(),selected.size());
            else if(added.isEmpty())AdminOperationLogs.describe(r,"将用户「{}」角色「{}」的附加权限由 {} 项减少为 {} 项",userName,roleName,had.size(),selected.size());
            else AdminOperationLogs.describe(r,"调整用户「{}」角色「{}」的附加权限：新增 {} 项、移除 {} 项（共 {} 项）",userName,roleName,added.size(),removed.size(),selected.size());
        }
        db.update("INSERT IGNORE INTO userroletable(UID,RoleID) VALUES(?,?)",b.uid(),b.roleId());
        db.update("DELETE FROM userrolepermissiontable WHERE UID=? AND RoleID=?",b.uid(),b.roleId());
        if(b.roleId()!=1){
            for(Long p:selected)db.update("INSERT INTO userrolepermissiontable(UID,RoleID,PermissionID) VALUES(?,?,?)",b.uid(),b.roleId(),p);
            for(Long category:selectedCategories)db.update("INSERT INTO userrolepermissiontable(UID,RoleID,PermissionID) VALUES(?,?,?)",b.uid(),b.roleId(),AdminAccess.categoryPermissionId(category));
        }
        access.refreshAssignments();
    }
    @DeleteMapping("/users/{uid}/roles/{role}") @Transactional(isolation=Isolation.READ_COMMITTED)
    void revoke(@PathVariable String uid,@PathVariable long role,HttpServletRequest r){guard(r,"grants","revoke",true);db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
        String userName=scalar("SELECT COALESCE(Name,'未知用户') FROM usertable WHERE UID=?",uid);
        String roleName=scalar("SELECT COALESCE(RoleName,'未知角色') FROM roletable WHERE RoleID=?",role);
        AdminOperationLogs.describe(r,"撤销用户「{}」的角色「{}」",userName,roleName);
        if(role==1&&access.superUser(uid)&&db.queryForObject("SELECT COUNT(*) FROM userroletable ur JOIN usertable u USING(UID) WHERE ur.RoleID=1 AND u.AccountStatus='active'",Integer.class)<=1)throw bad("至少保留一名有效超级管理员");db.update("DELETE FROM userroletable WHERE UID=? AND RoleID=?",uid,role);access.refreshAssignments();}
}
