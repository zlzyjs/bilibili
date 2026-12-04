package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.*;

@RestController
@RequestMapping("/api/admin")
class AdminController {
    private final JdbcTemplate db;
    private final AuthController auth;
    private final TransactionTemplate tx;
    private final VideoController media;
    private final OssMedia oss;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
    private final String dummy = passwords.encode(UUID.randomUUID().toString());
    private static final String FIELDS="CAST(AdministratorID AS CHAR) AdministratorID,AdministratorName,AdministratorType,AdministratorStatus,CreationTime,LastLoginTime";
    private static final Map<String,String> PERMISSIONS=Map.ofEntries(
        Map.entry("admins","普通管理员查询&管理"),Map.entry("permissions","权限类型管理"),Map.entry("grants","普通管理员权限管理"),
        Map.entry("users","用户查询&资料审核"),Map.entry("profiles","用户查询&资料审核"),Map.entry("videos","视频查询&审核"),Map.entry("categories","视频分区"),
        Map.entry("report-users","举报用户处理"),Map.entry("report-videos","举报视频处理"),Map.entry("report-danmaku","举报弹幕管理"),Map.entry("report-comments","举报评论管理"),Map.entry("report-replies","举报回复管理"),Map.entry("report-types","举报类型查询&处理"));
    private static final Map<String,Integer> TARGETS=Map.of("report-users",5,"report-videos",0,"report-danmaku",1,"report-comments",2,"report-replies",3);
    AdminController(JdbcTemplate db, AuthController auth, org.springframework.transaction.PlatformTransactionManager manager, VideoController media, OssMedia oss){this.db=db;this.auth=auth;this.tx=new TransactionTemplate(manager);this.media=media;this.oss=oss;}
    @ModelAttribute void noCache(jakarta.servlet.http.HttpServletResponse response){response.setHeader("Cache-Control","no-store");}
    @ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<Map<String,String>> error(ResponseStatusException e){return org.springframework.http.ResponseEntity.status(e.getStatusCode()).body(Map.of("message",Objects.requireNonNullElse(e.getReason(),"请求失败")));}
    private ResponseStatusException fail(HttpStatus status,String message){return new ResponseStatusException(status,message);}
    private void csrf(HttpServletRequest r){if(!auth.validCsrf(r))throw fail(HttpStatus.FORBIDDEN,"页面会话已失效，请刷新重试");}
    @PostMapping("/login")
    Map<String,Object> login(@RequestBody Map<String,String> input,HttpServletRequest r){
        csrf(r);String phone=input.get("phone"),password=input.get("password");
        if(!AuthController.validPhone(phone)||password==null||password.length()>72)throw fail(HttpStatus.BAD_REQUEST,"请输入有效手机号和密码");
        if(db.queryForObject("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='administratortable' AND column_name='Phone'",Integer.class)==0)
            throw fail(HttpStatus.SERVICE_UNAVAILABLE,"管理员手机号配置尚未完成");
        var rows=db.queryForList("SELECT "+FIELDS+",Password FROM administratortable WHERE Phone=?",phone);
        var a=rows.isEmpty()?null:rows.get(0);
        boolean matches=passwords.matches(password,a==null?dummy:String.valueOf(a.get("Password")));
        if(a==null||!matches)throw fail(HttpStatus.UNAUTHORIZED,"手机号或密码错误");
        if(!"active".equals(a.get("AdministratorStatus")))throw fail(HttpStatus.FORBIDDEN,"管理员账号已停用");
        db.update("UPDATE administratortable SET LastLoginTime=NOW() WHERE AdministratorID=?",a.get("AdministratorID"));
        r.changeSessionId();r.getSession().removeAttribute("auth.uid");r.getSession().removeAttribute("auth.csrf");
        r.getSession().setAttribute("admin.id",a.get("AdministratorID").toString());
        return me(r);
    }
    private Map<String,Object> current(HttpServletRequest r){
        Object id=r.getSession(false)==null?null:r.getSession(false).getAttribute("admin.id");
        if(id==null)throw fail(HttpStatus.UNAUTHORIZED,"请先登录管理员账号");
        var rows=db.queryForList("SELECT "+FIELDS+" FROM administratortable WHERE AdministratorID=? AND AdministratorStatus='active'",id);
        if(rows.isEmpty())throw fail(HttpStatus.UNAUTHORIZED,"管理员会话已失效");return rows.get(0);
    }
    @GetMapping("/me") Map<String,Object> me(HttpServletRequest r){var a=current(r);a.put("permissions",db.queryForList("SELECT p.PermissionName FROM permissiontable p JOIN administratorpermissiontable ap ON ap.PermissionID=p.PermissionID WHERE ap.AdministratorID=?",String.class,a.get("AdministratorID")));return a;}
    @PostMapping("/logout") void logout(HttpServletRequest r){csrf(r);current(r);r.getSession().invalidate();}
    private void allowed(Map<String,Object>a,String section){
        if(Set.of("profile","logs").contains(section))return;
        String p=PERMISSIONS.get(section);if(p==null)throw fail(HttpStatus.NOT_FOUND,"管理模块不存在");
        boolean superAdmin=((Number)a.get("AdministratorType")).intValue()==1;
        if(Set.of("admins","permissions","grants").contains(section)&&!superAdmin)throw fail(HttpStatus.FORBIDDEN,"仅超级管理员可访问");
        if(!superAdmin&&db.queryForObject("SELECT COUNT(*) FROM administratorpermissiontable ap JOIN permissiontable p ON p.PermissionID=ap.PermissionID WHERE ap.AdministratorID=? AND p.PermissionName=?",Integer.class,a.get("AdministratorID"),p)==0)throw fail(HttpStatus.FORBIDDEN,"没有此模块的管理权限");
    }
    @GetMapping("/profiles/{auditId}/avatar")
    org.springframework.http.ResponseEntity<org.springframework.core.io.Resource> profileAvatar(@PathVariable String auditId,HttpServletRequest r){
        allowed(current(r),"profiles");
        if(!AuthController.validUid(auditId))throw fail(HttpStatus.BAD_REQUEST,"??????");
        var records=db.queryForList("SELECT p.HeadUrl FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID WHERE a.TargetType=0 AND a.AuditID=?",auditId);
        if(records.isEmpty())throw fail(HttpStatus.NOT_FOUND,"???????");
        String path=Objects.toString(records.get(0).get("HeadUrl"),"");
        if(path.isBlank()||path.equals("media/avatars/default.png"))
            return org.springframework.http.ResponseEntity.ok().contentType(org.springframework.http.MediaType.IMAGE_GIF)
                    .body(new org.springframework.core.io.ClassPathResource("static/assets/guest-avatar.gif"));
        return media.image(path,"avatars/");
    }
    @GetMapping("/{section}/{id}/media/{kind}")
    org.springframework.http.ResponseEntity<org.springframework.core.io.Resource> recordMedia(
            @PathVariable String section,@PathVariable String id,@PathVariable String kind,
            HttpServletRequest request,jakarta.servlet.http.HttpServletResponse response) throws java.io.IOException {
        allowed(current(request),section);
        if(!AuthController.validUid(id))throw fail(HttpStatus.BAD_REQUEST,"记录编号无效");
        String sql=switch(section){
            case "videos" -> "SELECT p.CoverUrl,p.VideoContent FROM audittable a JOIN videopendingaudittable p ON p.PendingAuditID=a.TargetID WHERE a.TargetType=1 AND a.AuditID=?";
            case "profiles" -> "SELECT p.HeadUrl FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID WHERE a.TargetType=0 AND a.AuditID=?";
            case "users" -> "SELECT HeadUrl FROM usertable WHERE UID=?";
            case "report-videos" -> "SELECT v.CoverUrl,v.VideoContent FROM reporttable r JOIN videotable v ON v.VideoID=r.TargetID WHERE r.TargetType=0 AND r.ReportID=?";
            case "report-users" -> "SELECT u.HeadUrl FROM reporttable r JOIN usertable u ON u.UID=r.TargetID WHERE r.TargetType=5 AND r.ReportID=?";
            default -> throw fail(HttpStatus.NOT_FOUND,"该模块没有媒体资源");
        };
        var rows=db.queryForList(sql,id);
        if(rows.isEmpty())throw fail(HttpStatus.NOT_FOUND,"记录不存在");
        String column=switch(kind){case "cover" -> "CoverUrl";case "stream" -> "VideoContent";case "avatar" -> "HeadUrl";default -> throw fail(HttpStatus.NOT_FOUND,"媒体类型不存在");};
        if(!rows.get(0).containsKey(column))throw fail(HttpStatus.NOT_FOUND,"记录没有该媒体类型");
        String path=Objects.toString(rows.get(0).get(column),"");
        if(kind.equals("avatar")&&(path.isBlank()||path.equals("media/avatars/default.png")))
            return org.springframework.http.ResponseEntity.ok().contentType(org.springframework.http.MediaType.IMAGE_GIF)
                    .body(new org.springframework.core.io.ClassPathResource("static/assets/guest-avatar.gif"));
        if(path.isBlank())throw fail(HttpStatus.NOT_FOUND,"媒体文件不存在");
        if(kind.equals("stream")){
            if(path.startsWith("oss://")){oss.streamVideo(path,request,response);return null;}
            return media.videoFile(path);
        }
        return media.image(path,kind.equals("avatar")?"avatars/":"covers/");
    }
    @GetMapping("/{section}") Map<String,Object> list(@PathVariable String section,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="") String state,HttpServletRequest r){
        var a=current(r);allowed(a,section);String sql;
        switch(section){
            case "profile": sql="SELECT "+FIELDS+",Phone FROM administratortable WHERE AdministratorID="+a.get("AdministratorID");break;
            case "admins":sql="SELECT "+FIELDS+",Phone FROM administratortable";break;
            case "permissions":sql="SELECT p.*,(SELECT COUNT(*) FROM administratorpermissiontable ap WHERE ap.PermissionID=p.PermissionID) GrantedCount FROM permissiontable p";break;
            case "grants":sql="SELECT CAST(ap.AdministratorID AS CHAR) AdministratorID,a.AdministratorName,CAST(ap.PermissionID AS CHAR) PermissionID,p.PermissionName,ap.GrantAdministratorID,ap.GrantTime FROM administratorpermissiontable ap JOIN administratortable a USING(AdministratorID) JOIN permissiontable p USING(PermissionID)";break;
            case "users":sql="SELECT CAST(UID AS CHAR) UID,Name,Phone,AccountStatus,LevelID,RegistrationTime FROM usertable";break;
            case "profiles":sql="SELECT CAST(a.AuditID AS CHAR) AuditID,a.AuditStatus,a.AuditReason,a.AuditTime,p.* FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID WHERE a.TargetType=0";break;
            case "videos":sql="SELECT CAST(a.AuditID AS CHAR) AuditID,a.AuditStatus,a.AuditReason,a.AuditTime,p.* FROM audittable a JOIN videopendingaudittable p ON p.PendingAuditID=a.TargetID WHERE a.TargetType=1";break;
            case "categories":sql="SELECT * FROM videocategorytable";break;
            case "report-types":sql="SELECT t.*,(SELECT COUNT(*) FROM reporttable r WHERE r.ReportTypeID=t.ReportTypeID) UsageCount FROM reporttypetable t";break;
            case "logs":sql="SELECT * FROM operationlogtable"+(((Number)a.get("AdministratorType")).intValue()==1?"":" WHERE AdministratorID="+a.get("AdministratorID"))+" ORDER BY OperationTime DESC,OperationLogID DESC";break;
            default:
                Integer target=TARGETS.get(section);if(target==null)throw fail(HttpStatus.NOT_FOUND,"模块不存在");
                String content=switch(target){case 0->"SELECT VideoTitle FROM videotable WHERE VideoID=r.TargetID";case 1->"SELECT Content FROM danmakutable WHERE DanmakuID=r.TargetID";case 2->"SELECT Content FROM commenttable WHERE CommentID=r.TargetID";case 3->"SELECT Content FROM replytable WHERE ReplyID=r.TargetID";default->"SELECT Name FROM usertable WHERE UID=r.TargetID";};
                sql="SELECT CAST(r.ReportID AS CHAR) ReportID,r.TargetID,r.TargetType,r.UID,u.Name ReporterName,("+content+") TargetContent,t.ReportTypeName,r.DetailedDescription,r.Status,r.ReportTime,h.HandleResult,h.HandleReason,h.HandleTime FROM reporttable r JOIN usertable u ON u.UID=r.UID JOIN reporttypetable t USING(ReportTypeID) LEFT JOIN reporthandletable h USING(ReportID) WHERE r.TargetType="+target;
        }
        // Get trusted column names from the fixed query; bind all user search values.
        var names=db.query("SELECT * FROM ("+sql+") records LIMIT 0",(org.springframework.jdbc.core.ResultSetExtractor<List<String>>) rs->{
            List<String> result=new ArrayList<>();var metadata=rs.getMetaData();
            for(int i=1;i<=metadata.getColumnCount();i++)result.add("`"+metadata.getColumnLabel(i).replace("`","``")+"`");return result;
        });
        String stateKey=Set.of("profiles","videos").contains(section)?"AuditStatus":TARGETS.containsKey(section)?"Status":section.equals("report-types")?"ReportTypeStatus":section.equals("admins")?"AdministratorStatus":section.equals("users")?"AccountStatus":"";
        String filtered=" FROM ("+sql+") records WHERE LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',"+String.join(",",names)+")))>0";
        List<Object> args=new ArrayList<>();args.add(q.strip());
        if(!state.isEmpty()&&!stateKey.isEmpty()){filtered+=" AND `"+stateKey+"`=?";args.add(state);}
        long count=db.queryForObject("SELECT COUNT(*)"+filtered,Long.class,args.toArray());
        long offset=Math.max(0L,(long)page-1)*20;
        var result=db.queryForList("SELECT *"+filtered+" LIMIT 20 OFFSET "+offset,args.toArray());
        return Map.of("rows",result,"total",count,"page",page);
    }
    private String text(Map<String,String>b,String key,int max){String v=b.getOrDefault(key,"").strip();if(v.isEmpty()||v.codePointCount(0,v.length())>max)throw fail(HttpStatus.BAD_REQUEST,"请正确填写"+key);return v;}
    @PostMapping("/{section}") Map<String,String> change(@PathVariable String section,@RequestBody Map<String,String>b,HttpServletRequest r){
        csrf(r);var a=current(r);allowed(a,section);String id=b.getOrDefault("id","");String action=b.getOrDefault("action","save");
        if(!id.isEmpty()&&!AuthController.validUid(id))throw fail(HttpStatus.BAD_REQUEST,"编号无效");
        Object admin=a.get("AdministratorID");
        try{
            if(section.equals("profiles")||section.equals("videos")||TARGETS.containsKey(section)){
                String reason=text(b,"reason",255);int result=Integer.parseInt(b.getOrDefault("result","-1"));
                if(TARGETS.containsKey(section)){
                    if(db.queryForObject("SELECT COUNT(*) FROM reporttable WHERE ReportID=? AND TargetType=?",Integer.class,id,TARGETS.get(section))!=1)throw fail(HttpStatus.BAD_REQUEST,"举报不属于当前模块");
                    db.update("CALL sp_handle_report(?,?,?,?)",id,admin,result,reason);
                }else if(section.equals("profiles"))tx.executeWithoutResult(status->{
                    db.update("CALL sp_review_profile_audit(?,?,?,?)",id,admin,result,reason);
                    if(result==1)db.update("""
                            INSERT INTO systemnotificationtable(ReceiverUID,NotificationContent)
                            SELECT p.UID,CONCAT('昵称修改审核通过，你的昵称已更新为「',p.Name,'」')
                            FROM userprofileaudittable p JOIN audittable a
                              ON a.TargetType=0 AND a.TargetID=p.UserProfileAuditID
                            WHERE a.AuditID=?""",id);
                });else db.update("CALL sp_review_video_audit(?,?,?,?)",id,admin,result,reason);
            }else tx.executeWithoutResult(status->{
                switch(section){
                    case "profile":db.update("UPDATE administratortable SET AdministratorName=? WHERE AdministratorID=?",text(b,"AdministratorName",16),admin);break;
                    case "admins":
                        if(id.isEmpty())throw fail(HttpStatus.BAD_REQUEST,"管理员账号由系统分配");
                        if(!Set.of("active","banned").contains(b.get("status")))throw fail(HttpStatus.BAD_REQUEST,"状态无效");
                        if(db.update("UPDATE administratortable SET AdministratorStatus=? WHERE AdministratorID=? AND AdministratorType=0",b.get("status"),id)!=1)throw fail(HttpStatus.CONFLICT,"只能启用或禁用普通管理员");break;
                    case "grants":
                        if(!AuthController.validUid(b.get("PermissionID")))throw fail(HttpStatus.BAD_REQUEST,"权限编号无效");
                        if(db.queryForObject("SELECT COUNT(*) FROM administratortable WHERE AdministratorID=? AND AdministratorType=0",Integer.class,id)!=1)throw fail(HttpStatus.BAD_REQUEST,"请选择普通管理员");
                        if(action.equals("delete"))db.update("DELETE FROM administratorpermissiontable WHERE AdministratorID=? AND PermissionID=?",id,b.get("PermissionID"));
                        else db.update("INSERT INTO administratorpermissiontable(AdministratorID,PermissionID,GrantAdministratorID) VALUES(?,?,?)",id,b.get("PermissionID"),admin);break;
                    case "permissions":
                        if(action.equals("delete"))db.update("DELETE FROM permissiontable WHERE PermissionID=?",id);
                        else if(id.isEmpty())db.update("INSERT INTO permissiontable(PermissionName,PermissionType,PermissionDescription) VALUES(?,?,?)",text(b,"PermissionName",30),text(b,"PermissionType",30),b.get("PermissionDescription"));
                        else db.update("UPDATE permissiontable SET PermissionName=?,PermissionType=?,PermissionDescription=? WHERE PermissionID=?",text(b,"PermissionName",30),text(b,"PermissionType",30),b.get("PermissionDescription"),id);break;
                    case "categories":
                        if(action.equals("delete"))db.update("DELETE FROM videocategorytable WHERE CategoryID=?",id);
                        else if(id.isEmpty())db.update("INSERT INTO videocategorytable(CategoryName,CategoryDescription) VALUES(?,?)",text(b,"CategoryName",80),b.get("CategoryDescription"));
                        else db.update("UPDATE videocategorytable SET CategoryName=?,CategoryDescription=? WHERE CategoryID=?",text(b,"CategoryName",80),b.get("CategoryDescription"),id);break;
                    case "report-types":
                        if(action.equals("delete"))db.update("UPDATE reporttypetable SET ReportTypeStatus=0 WHERE ReportTypeID=?",id);
                        else if(id.isEmpty())db.update("INSERT INTO reporttypetable(ReportTypeName,ReportTypeDescription,TargetType,ReportTypeStatus) VALUES(?,?,?,?)",text(b,"ReportTypeName",30),text(b,"ReportTypeDescription",5000),b.get("TargetType"),b.get("ReportTypeStatus"));
                        else db.update("UPDATE reporttypetable SET ReportTypeName=?,ReportTypeDescription=?,TargetType=?,ReportTypeStatus=? WHERE ReportTypeID=?",text(b,"ReportTypeName",30),text(b,"ReportTypeDescription",5000),b.get("TargetType"),b.get("ReportTypeStatus"),id);break;
                    default:throw fail(HttpStatus.BAD_REQUEST,"不支持的操作");
                }
                db.update("CALL sp_write_admin_log(?,?,?,?,?)",admin,action,PERMISSIONS.getOrDefault(section,"个人资料"),1,"管理操作 ID="+id);
            });
            return Map.of("message","操作成功");
        }catch(org.springframework.dao.DataAccessException e){
            db.update("CALL sp_write_admin_log(?,?,?,?,?)",admin,action,PERMISSIONS.getOrDefault(section,"个人资料"),0,"操作失败 ID="+id);
            throw fail(HttpStatus.CONFLICT,"操作未完成：记录已处理、存在关联记录或输入不符合要求，请刷新检查");
        }
    }
}
