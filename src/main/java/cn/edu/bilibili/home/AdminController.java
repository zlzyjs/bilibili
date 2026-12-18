package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api/admin")
class AdminController {
    private final JdbcTemplate db;
    private final AuthController auth;
    private final AdminAccess access;
    private final TransactionTemplate tx;
    private final VideoController media;
    private final OssMedia oss;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
    private final String dummy = passwords.encode(UUID.randomUUID().toString());
    private static final String FIELDS="CAST(UID AS CHAR) UID,Name,AccountStatus,RegistrationTime,LastLoginTime";
    private static final Map<String,Integer> TARGETS=Map.of("report-users",5,"report-videos",0,"report-danmaku",1,"report-comments",2,"report-replies",3);
    AdminController(JdbcTemplate db, AuthController auth, AdminAccess access, org.springframework.transaction.PlatformTransactionManager manager, VideoController media, OssMedia oss){this.db=db;this.auth=auth;this.access=access;this.tx=new TransactionTemplate(manager);this.media=media;this.oss=oss;}
    @ModelAttribute void noCache(jakarta.servlet.http.HttpServletResponse response){response.setHeader("Cache-Control","no-store");}
    @ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<Map<String,String>> error(ResponseStatusException e){return org.springframework.http.ResponseEntity.status(e.getStatusCode()).body(Map.of("message",Objects.requireNonNullElse(e.getReason(),"请求失败")));}
    private ResponseStatusException fail(HttpStatus status,String message){return new ResponseStatusException(status,message);}
    private void csrf(HttpServletRequest r){if(!auth.validCsrf(r))throw fail(HttpStatus.FORBIDDEN,"页面会话已失效，请刷新重试");}

    @PostMapping("/phone")
    org.springframework.http.ResponseEntity<?> changePhone(@RequestBody AuthController.PhoneChange input, HttpServletRequest request) {
        csrf(request);
        return auth.updateOwnPhone(input, access.current(request), request.getSession(false));
    }

    @GetMapping("/password/puzzle")
    PasswordPuzzle.Images passwordPuzzle(HttpServletRequest request) throws java.io.IOException {
        String uid = access.current(request);
        return PasswordPuzzle.create(request.getSession(false), uid);
    }

    @PostMapping("/password/verify")
    org.springframework.http.ResponseEntity<?> verifyPasswordChange(@RequestBody AuthController.PasswordCheck input, HttpServletRequest request) {
        csrf(request);
        return auth.verifyPhone(input, access.current(request), request);
    }

    @PostMapping("/password")
    org.springframework.http.ResponseEntity<?> changePassword(@RequestBody AuthController.PasswordChange input, HttpServletRequest request) {
        csrf(request);
        String uid = access.current(request);
        return auth.updateOwnPassword(input, uid, request.getSession(false));
    }

    @PostMapping("/login")
    Map<String,Object> login(@RequestBody Map<String,String> input,HttpServletRequest r){
        access.ready();
        csrf(r);String phone=input.get("phone"),password=input.get("password");
        if(!AuthController.validPhone(phone)||password==null||password.length()>72)throw fail(HttpStatus.BAD_REQUEST,"请输入有效手机号和密码");
        var rows=db.queryForList("SELECT "+FIELDS+",Password FROM usertable WHERE Phone=?",phone);
        var a=rows.isEmpty()?null:rows.get(0);
        boolean matches=passwords.matches(password,a==null?dummy:String.valueOf(a.get("Password")));
        if(a==null||!matches)throw fail(HttpStatus.UNAUTHORIZED,"手机号或密码错误");
        if(!"active".equals(a.get("AccountStatus")))throw fail(HttpStatus.FORBIDDEN,"管理员账号已停用");
        if(!access.member(a.get("UID")))throw fail(HttpStatus.FORBIDDEN,"账号没有有效的后台管理角色");
        db.update("UPDATE usertable SET LastLoginTime=NOW() WHERE UID=?",a.get("UID"));
        r.changeSessionId();r.getSession().removeAttribute("auth.uid");r.getSession().removeAttribute("auth.csrf");
        r.getSession().removeAttribute("admin.id");r.getSession().setAttribute("admin.uid",a.get("UID").toString());
        r.getSession().setAttribute(AuthController.PASSWORD_VERSION,AuthController.passwordVersion(String.valueOf(a.get("Password"))));
        return me(r);
    }
    private Map<String,Object> current(HttpServletRequest r){
        String uid=access.current(r);
        var a=db.queryForMap("SELECT "+FIELDS+",CONCAT(LEFT(Phone,3),'****',RIGHT(Phone,4)) Phone FROM usertable WHERE UID=?",uid);
        a.put("IsSuperAdmin",access.superUser(uid)?1:0);return a;
    }
    @GetMapping("/me") Map<String,Object> me(HttpServletRequest r){var a=current(r);var ids=access.effective(a.get("UID"));a.put("permissionIds",ids);a.put("roles",db.queryForList("SELECT CAST(r.RoleID AS CHAR) RoleID,r.RoleName FROM userroletable ur JOIN roletable r USING(RoleID) WHERE ur.UID=? AND r.RoleStatus='active' ORDER BY r.RoleID",a.get("UID")));a.put("permissions",AdminPermissions.CATALOG.stream().filter(e->ids.contains(e.id())&&e.type().equals("page")).map(AdminPermissions.Entry::section).toList());return a;}
    @PostMapping("/logout") void logout(HttpServletRequest r){csrf(r);current(r);r.getSession().invalidate();}
    private void allowed(Map<String,Object>a,String section){access.require(a.get("UID"),section,"");}
    @GetMapping("/profiles/{auditId}/avatar")
    org.springframework.http.ResponseEntity<org.springframework.core.io.Resource> profileAvatar(@PathVariable String auditId,HttpServletRequest r){
        allowed(current(r),"profiles");
        if(!AuthController.validUid(auditId))throw fail(HttpStatus.BAD_REQUEST,"审核编号无效");
        var records=db.queryForList("SELECT p.HeadUrl FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID WHERE a.TargetType=0 AND a.AuditID=?",auditId);
        if(records.isEmpty())throw fail(HttpStatus.NOT_FOUND,"审核记录不存在");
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
    @GetMapping("/{section}") Map<String,Object> list(@PathVariable String section,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="") String state,@RequestParam(defaultValue="") String operator,@RequestParam(defaultValue="") String type,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate startDate,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate endDate,HttpServletRequest r){
        var a=current(r);allowed(a,section);String sql;
        switch(section){
            case "profile": sql="SELECT "+FIELDS+","+a.get("IsSuperAdmin")+" IsSuperAdmin,CONCAT(LEFT(Phone,3),'****',RIGHT(Phone,4)) Phone FROM usertable WHERE UID="+a.get("UID");break;
            case "logs":sql="SELECT CAST(l.OperationLogID AS CHAR) OperationLogID,CAST(l.OperatorUID AS CHAR) OperatorUID,u.Name OperatorName,l.OperationType,l.TargetType,l.OperationResult,l.OperationDescription,l.OperationTime FROM operationlogtable l JOIN usertable u ON u.UID=l.OperatorUID WHERE "+(Integer.valueOf(1).equals(a.get("IsSuperAdmin"))?"1=1":"l.OperatorUID="+a.get("UID"));break;
            case "users":sql="SELECT CAST(u.UID AS CHAR) UID,u.Name,u.Phone,u.AccountStatus,u.LevelID,u.RegistrationTime,EXISTS(SELECT 1 FROM userroletable ur WHERE ur.UID=u.UID) IsAdmin FROM usertable u";break;
            case "profiles":sql="SELECT CAST(a.AuditID AS CHAR) AuditID,a.AuditStatus,a.AuditReason,a.AuditTime,p.* FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID WHERE a.TargetType=0";break;
            case "videos":sql="SELECT CAST(a.AuditID AS CHAR) AuditID,a.AuditStatus,a.AuditReason,a.AuditTime,p.* FROM audittable a JOIN videopendingaudittable p ON p.PendingAuditID=a.TargetID WHERE a.TargetType=1";break;
            case "categories":sql="SELECT * FROM videocategorytable";break;
            case "report-types":sql="SELECT t.*,(SELECT COUNT(*) FROM reporttable r WHERE r.ReportTypeID=t.ReportTypeID) UsageCount FROM reporttypetable t";break;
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
        String stateKey=Set.of("profiles","videos").contains(section)?"AuditStatus":TARGETS.containsKey(section)?"Status":section.equals("report-types")?"ReportTypeStatus":section.equals("admins")?"AccountStatus":section.equals("users")?"AccountStatus":"";
        String filtered=" FROM ("+sql+") records WHERE LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',"+(section.equals("logs")?"`OperatorName`,`OperationType`":String.join(",",names))+")))>0";
        List<Object> args=new ArrayList<>();args.add(q.strip());
        if(!state.isEmpty()&&!stateKey.isEmpty()){filtered+=" AND `"+stateKey+"`=?";args.add(state);}
        Map<String,Object> filters=new HashMap<>();
        if(section.equals("logs")){
            if(startDate!=null&&endDate!=null&&startDate.isAfter(endDate))throw fail(HttpStatus.BAD_REQUEST,"开始日期不能晚于结束日期");
            if(startDate!=null){filtered+=" AND OperationTime>=?";args.add(startDate);}
            if(endDate!=null){filtered+=" AND OperationTime<DATE_ADD(?,INTERVAL 1 DAY)";args.add(endDate);}
            if(!operator.isBlank()){filtered+=" AND OperatorUID=?";args.add(operator.strip());}
            if(!type.isBlank()){filtered+=" AND OperationType=?";args.add(type.strip());}
            filters.put("operator",db.queryForList("SELECT DISTINCT OperatorUID value,OperatorName label FROM ("+sql+") records ORDER BY OperatorName,OperatorUID"));
            filters.put("type",db.queryForList("SELECT DISTINCT OperationType value,OperationType label FROM ("+sql+") records ORDER BY OperationType"));
        }
        long count=db.queryForObject("SELECT COUNT(*)"+filtered,Long.class,args.toArray());
        long offset=Math.max(0L,(long)page-1)*20;
        // Format only after filtering so display and date boundaries use the same database clock.
        String projection=section.equals("logs")
                ?"OperationLogID,OperatorUID,OperatorName,OperationType,TargetType,OperationResult,OperationDescription,DATE_FORMAT(OperationTime,'%Y-%m-%d %H:%i:%s') OperationTime"
                :"*";
        var result=db.queryForList("SELECT "+projection+filtered+(section.equals("logs")?" ORDER BY records.OperationTime DESC,CAST(OperationLogID AS UNSIGNED) DESC":"")+" LIMIT 20 OFFSET "+offset,args.toArray());
        return Map.of("rows",result,"total",count,"page",page,"filters",filters);
    }
    private String text(Map<String,String>b,String key,int max){String v=b.getOrDefault(key,"").strip();if(v.isEmpty()||v.codePointCount(0,v.length())>max)throw fail(HttpStatus.BAD_REQUEST,"请正确填写"+key);return v;}
    @PostMapping("/{section}") Map<String,String> change(@PathVariable String section,@RequestBody Map<String,String>b,HttpServletRequest r){
        csrf(r);var a=current(r);allowed(a,section);String id=b.getOrDefault("id","");String action=b.getOrDefault("action","save");
        if(!id.isEmpty()&&!AuthController.validUid(id))throw fail(HttpStatus.BAD_REQUEST,"编号无效");
        Object admin=a.get("UID");
        String operation;
        if(section.equals("profile"))operation="";
        else if(Set.of("profiles","videos").contains(section)){operation=switch(b.getOrDefault("result","")){case "1"->"approve";case "2"->"reject";default->throw fail(HttpStatus.BAD_REQUEST,"Invalid review result");};}
        else if(TARGETS.containsKey(section)){String result=b.getOrDefault("result","");String removal=section.equals("report-users")?"3":section.equals("report-videos")?"2":"1";if(!result.equals("0")&&!result.equals(removal))throw fail(HttpStatus.BAD_REQUEST,"Invalid handling result");operation=result.equals("0")?"keep":"remove";}
        else if(section.equals("report-types")){
            if(action.equals("enable")||action.equals("delete")){
                if(id.isEmpty())throw fail(HttpStatus.BAD_REQUEST,"请选择举报类型");
                operation=action.equals("enable")?"enable":"disable";
            }else operation=id.isEmpty()?"create":"edit";
        }
        else operation=action.equals("delete")?"delete":id.isEmpty()?"create":"edit";
        r.setAttribute("log.action",operation+" id="+id+" result="+b.getOrDefault("result",""));
        access.require(admin,section,operation);
        if(section.equals("report-types")&&operation.equals("edit")){
            Integer previous=db.queryForObject("SELECT ReportTypeStatus FROM reporttypetable WHERE ReportTypeID=?",Integer.class,id);
            String next=b.get("ReportTypeStatus");if(next!=null&&!next.equals(String.valueOf(previous)))access.require(admin,section,next.equals("1")?"enable":"disable");
        }
        try{
            if(section.equals("profiles")||section.equals("videos")||TARGETS.containsKey(section)){
                String routine=TARGETS.containsKey(section)?"sp_admin_handle_report":section.equals("profiles")?"sp_admin_review_profile_audit":"sp_admin_review_video_audit";
                if(db.queryForObject("SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema=DATABASE() AND routine_type='PROCEDURE' AND routine_name=?",Integer.class,routine)!=1)throw fail(HttpStatus.SERVICE_UNAVAILABLE,"审核与举报数据库过程尚未完成升级");
                String reason=text(b,"reason",255);int result=Integer.parseInt(b.getOrDefault("result","-1"));
                if(TARGETS.containsKey(section)){
                    if(db.queryForObject("SELECT COUNT(*) FROM reporttable WHERE ReportID=? AND TargetType=?",Integer.class,id,TARGETS.get(section))!=1)throw fail(HttpStatus.BAD_REQUEST,"举报不属于当前模块");
                    db.update("CALL sp_admin_handle_report(?,?,?,?)",id,admin,result,reason);
                }else if(section.equals("profiles")){
                    db.update("CALL sp_admin_review_profile_audit(?,?,?,?)",id,admin,result,reason);
                    if(result==1)db.update("""
                            INSERT INTO systemnotificationtable(ReceiverUID,NotificationContent)
                            SELECT p.UID,CONCAT('昵称修改审核通过，你的昵称已更新为「',p.Name,'」')
                            FROM userprofileaudittable p JOIN audittable a
                              ON a.TargetType=0 AND a.TargetID=p.UserProfileAuditID
                            WHERE a.AuditID=?""",id);
                }else db.update("CALL sp_admin_review_video_audit(?,?,?,?)",id,admin,result,reason);
            }else tx.executeWithoutResult(status->{
                switch(section){
                    case "profile":db.update("UPDATE usertable SET Name=? WHERE UID=?",text(b,"Name",16),admin);break;
                    case "categories":
                        if(action.equals("delete"))db.update("DELETE FROM videocategorytable WHERE CategoryID=?",id);
                        else if(id.isEmpty())db.update("INSERT INTO videocategorytable(CategoryName,CategoryDescription) VALUES(?,?)",text(b,"CategoryName",80),b.get("CategoryDescription"));
                        else db.update("UPDATE videocategorytable SET CategoryName=?,CategoryDescription=? WHERE CategoryID=?",text(b,"CategoryName",80),b.get("CategoryDescription"),id);break;
                    case "report-types":
                        if(action.equals("enable")||action.equals("delete"))
                            db.update("UPDATE reporttypetable SET ReportTypeStatus=? WHERE ReportTypeID=?",action.equals("enable")?1:0,id);
                        else if(id.isEmpty())db.update("INSERT INTO reporttypetable(ReportTypeName,ReportTypeDescription,TargetType,ReportTypeStatus) VALUES(?,?,?,?)",text(b,"ReportTypeName",30),text(b,"ReportTypeDescription",5000),b.get("TargetType"),b.get("ReportTypeStatus"));
                        else db.update("UPDATE reporttypetable SET ReportTypeName=?,ReportTypeDescription=?,TargetType=?,ReportTypeStatus=? WHERE ReportTypeID=?",text(b,"ReportTypeName",30),text(b,"ReportTypeDescription",5000),b.get("TargetType"),b.get("ReportTypeStatus"),id);break;
                    default:throw fail(HttpStatus.BAD_REQUEST,"不支持的操作");
                }
            });
            return Map.of("message","操作成功");
        }catch(org.springframework.dao.DataAccessException e){
            throw fail(HttpStatus.CONFLICT,"操作未完成：记录已处理、存在关联记录或输入不符合要求，请刷新检查");
        }
    }
}
