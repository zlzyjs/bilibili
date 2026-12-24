package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.transaction.support.TransactionTemplate;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api/admin")
class AdminController {
    private final JdbcTemplate db;
    private final AuthController auth;
    private final AdminAccess access;
    private final TransactionTemplate tx;
    private final ReportModeration moderation;
    private final VideoController media;
    private final OssMedia oss;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
    private final String dummy = passwords.encode(UUID.randomUUID().toString());
    private static final String FIELDS="CAST(UID AS CHAR) UID,Name,AccountStatus,RegistrationTime,LastLoginTime";
    private static final Map<String,Integer> TARGETS=Map.of("report-users",5,"report-videos",0,"report-danmaku",1,"report-comments",2,"report-replies",3);
    AdminController(JdbcTemplate db, AuthController auth, AdminAccess access, org.springframework.transaction.PlatformTransactionManager manager, VideoController media, OssMedia oss){this.db=db;this.auth=auth;this.access=access;this.tx=new TransactionTemplate(manager);this.moderation=new ReportModeration(db,tx);this.media=media;this.oss=oss;}
    @ModelAttribute void noCache(jakarta.servlet.http.HttpServletResponse response){response.setHeader("Cache-Control","no-store");}
    @ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<Map<String,String>> error(ResponseStatusException e){return org.springframework.http.ResponseEntity.status(e.getStatusCode()).body(Map.of("message",Objects.requireNonNullElse(e.getReason(),"请求失败")));}
    private ResponseStatusException fail(HttpStatus status,String message){return new ResponseStatusException(status,message);}
    private String scalar(String sql,Object... args){var rows=db.queryForList(sql,args);return rows.isEmpty()||rows.get(0).isEmpty()?"":Objects.toString(rows.get(0).values().iterator().next(),"");}
    private static String targetLabel(String targetType){String[] names={"视频","弹幕","评论","回复","私信","用户"};try{return names[Integer.parseInt(Objects.toString(targetType,"-1"))];}catch(NumberFormatException|ArrayIndexOutOfBoundsException e){return "未指定";}}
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
        auth.startAdminSession(r,a.get("UID").toString(),String.valueOf(a.get("Password")));
        AdminOperationLogs.describe(r,"登录后台");
        return me(r);
    }
    private Map<String,Object> current(HttpServletRequest r){
        String uid=access.current(r);
        var a=db.queryForMap("SELECT "+FIELDS+",CONCAT(LEFT(Phone,3),'****',RIGHT(Phone,4)) Phone FROM usertable WHERE UID=?",uid);
        a.put("IsSuperAdmin",access.superUser(uid)?1:0);return a;
    }
    @GetMapping("/me") Map<String,Object> me(HttpServletRequest r){var a=current(r);var ids=access.effective(a.get("UID"));a.put("permissionIds",ids);a.put("roles",db.queryForList("SELECT CAST(r.RoleID AS CHAR) RoleID,r.RoleName FROM userroletable ur JOIN roletable r USING(RoleID) WHERE ur.UID=? AND r.RoleStatus='active' ORDER BY r.RoleID",a.get("UID")));a.put("permissions",AdminPermissions.CATALOG.stream().filter(e->ids.contains(e.id())&&e.type().equals("page")).map(AdminPermissions.Entry::section).toList());a.put("categoryIds",access.categories(a.get("UID")));return a;}
    @GetMapping("/personnel") List<Map<String,Object>> personnel(HttpServletRequest request){
        access.requireSuper(access.current(request));
        return db.queryForList("""
                SELECT CAST(people.UID AS CHAR) value,COALESCE(NULLIF(u.Name,''),CONCAT('UID ',people.UID)) label
                FROM (
                    SELECT UID FROM userroletable
                    UNION SELECT ReviewerUID FROM audittable WHERE ReviewerUID IS NOT NULL
                    UNION SELECT HandlerUID FROM reporthandletable WHERE HandlerUID IS NOT NULL
                    UNION SELECT OperatorUID FROM adminoperationlogview WHERE OperatorUID IS NOT NULL
                ) people LEFT JOIN usertable u ON u.UID=people.UID
                ORDER BY label COLLATE utf8mb4_zh_0900_as_cs,people.UID
                """);
    }
    @PostMapping("/logout") void logout(HttpServletRequest r){csrf(r);current(r);AdminOperationLogs.describe(r,"退出登录");r.getSession().invalidate();}
    private void allowed(Map<String,Object>a,String section){access.require(a.get("UID"),section,"");}
    private String allowedCategoryIds(Object uid){
        if(access.superUser(uid))return null;
        var ids=access.categories(uid);
        return ids.stream().map(String::valueOf).collect(java.util.stream.Collectors.joining(","));
    }
    private String categoryScope(String column,Object uid){
        if(access.superUser(uid))return "";
        String ids=allowedCategoryIds(uid);
        return ids.isEmpty()?" AND 1=0":" AND "+column+" IN ("+ids+")";
    }
    private String reviewerScope(String assignee,Object uid){
        return reviewerOwnerScope(assignee,access.recordOwner(uid,""));
    }
    private String reviewerOwnerScope(String assignee,String owner){
        return owner.isEmpty()?"":" AND "+assignee+"="+owner;
    }
    private String reportHandlerScope(String alias,Object uid){
        return reportOwnerScope(alias,access.recordOwner(uid,""));
    }
    private String reportOwnerScope(String alias,String owner){
        return owner.isEmpty()?"":" AND EXISTS(SELECT 1 FROM reporthandletable handler WHERE handler.ReportID="+alias+".ReportID AND handler.HandlerUID="+owner+")";
    }
    private String videoScope(String column,Object uid){
        if(access.superUser(uid))return "";
        String ids=allowedCategoryIds(uid);
        return ids.isEmpty()?" AND 1=0":" AND "+column+" IN (SELECT VideoID FROM videotable WHERE CategoryID IN ("+ids+"))";
    }
    private void requireCategory(Object uid,Object categoryId){
        if(!access.categoryAllowed(uid,categoryId))throw fail(HttpStatus.FORBIDDEN,"没有该分区的管理权限");
    }
    @GetMapping("/profiles/{auditId}/avatar")
    org.springframework.http.ResponseEntity<org.springframework.core.io.Resource> profileAvatar(@PathVariable String auditId,HttpServletRequest r){
        var admin=current(r);allowed(admin,"profiles");
        access.requireAuditReviewer(admin.get("UID"),auditId,false);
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
        var admin=current(request);allowed(admin,section);
        if(!AuthController.validUid(id))throw fail(HttpStatus.BAD_REQUEST,"记录编号无效");
        if(section.equals("videos")||section.equals("profiles"))access.requireAuditReviewer(admin.get("UID"),id,false);
        String sql=switch(section){
            case "videos" -> "SELECT p.CoverUrl,p.VideoContent,p.CategoryID FROM audittable a JOIN videopendingaudittable p ON p.PendingAuditID=a.TargetID WHERE a.TargetType=1 AND a.AuditID=?";
            case "profiles" -> "SELECT p.HeadUrl FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID WHERE a.TargetType=0 AND a.AuditID=?";
            case "users" -> "SELECT HeadUrl FROM usertable WHERE UID=?";
            case "report-videos" -> "SELECT v.CoverUrl,v.VideoContent,v.CategoryID FROM reporttable r JOIN videotable v ON v.VideoID=r.TargetID WHERE r.TargetType=0 AND r.ReportID=?";
            case "report-users" -> "SELECT u.HeadUrl FROM reporttable r JOIN usertable u ON u.UID=r.TargetID WHERE r.TargetType=5 AND r.ReportID=?";
            default -> throw fail(HttpStatus.NOT_FOUND,"该模块没有媒体资源");
        };
        if(section.equals("report-videos")||section.equals("report-users"))sql+=reportHandlerScope("r",admin.get("UID"));
        var rows=db.queryForList(sql,id);
        if(rows.isEmpty())throw fail(HttpStatus.NOT_FOUND,"记录不存在");
        if(section.equals("videos")||section.equals("report-videos"))requireCategory(admin.get("UID"),rows.get(0).get("CategoryID"));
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
            @RequestParam(defaultValue="") String urgency,@RequestParam(defaultValue="") String operatorName,
            @RequestParam(defaultValue="") String record, @RequestParam(defaultValue="") String categoryId,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate startDate,
            @RequestParam(required=false) @DateTimeFormat(iso=DateTimeFormat.ISO.DATE) LocalDate endDate,HttpServletRequest r){
        var a=current(r);allowed(a,section);Object adminUid=a.get("UID");String sql;
        String recordOwner=access.recordOwner(adminUid,operator);
        switch(section){
            case "profile": sql="SELECT "+FIELDS+","+a.get("IsSuperAdmin")+" IsSuperAdmin,CONCAT(LEFT(Phone,3),'****',RIGHT(Phone,4)) Phone FROM usertable WHERE UID="+a.get("UID");break;
            case "logs":sql="SELECT CAST(l.OperationLogID AS CHAR) OperationLogID,CAST(l.OperatorUID AS CHAR) OperatorUID,l.OperatorName,l.OperationType,l.TargetType,l.OperationResult,l.OperationDescription,l.OperationTime FROM adminoperationlogview l WHERE "+(Integer.valueOf(1).equals(a.get("IsSuperAdmin"))?"1=1":"l.OperatorUID="+a.get("UID"));break;
            case "users":sql="""
                    SELECT CAST(u.UID AS CHAR) UID,u.Name,u.Phone,u.AccountStatus,info.LevelName,u.RegistrationTime,
                           CASE WHEN u.AccountStatus='banned' THEN (
                               SELECT h.HandleReason FROM reporttable r JOIN reporthandletable h USING(ReportID)
                               WHERE r.TargetType=5 AND r.TargetID=u.UID AND h.HandleResult=3%s
                               ORDER BY h.HandleTime DESC,r.ReportID DESC LIMIT 1
                           ) END BanReason,
                           EXISTS(SELECT 1 FROM userroletable ur WHERE ur.UID=u.UID) IsAdmin
                    FROM usertable u LEFT JOIN userinfoview info ON info.UID=u.UID
                    """.formatted(reportHandlerScope("r",adminUid));break;
            case "profiles":sql="""
                    SELECT CAST(p.AuditID AS CHAR) AuditID,p.AuditStatus,p.AuditReason,p.AuditTime,u.AccountStatus,
                           p.UserProfileAuditID,p.UID,p.Name,p.HeadUrl,p.Signature,p.SubmitTime,
                           CAST(p.ReviewerUID AS CHAR) ReviewerUID,reviewer.Name ReviewerName
                    FROM userauditview p JOIN usertable u ON u.UID=p.UID
                    LEFT JOIN usertable reviewer ON reviewer.UID=p.ReviewerUID WHERE 1=1
                    """+reviewerOwnerScope("p.ReviewerUID",recordOwner);break;
            case "videos":sql="""
                    SELECT CAST(a.AuditID AS CHAR) AuditID,a.AuditStatus,a.AuditReason,a.AuditTime,
                           v.VideoStatus,v.VisibleStatus,u.Name UploaderName,c.CategoryName CategoryTitle,
                           co.CompilationTitle,p.*,CAST(a.ReviewerUID AS CHAR) ReviewerUID,reviewer.Name ReviewerName
                    FROM videoaudithistoryview a JOIN videopendingaudittable p ON p.PendingAuditID=a.PendingAuditID
                    LEFT JOIN videotable v ON v.VideoID=p.VideoID
                    JOIN usertable u ON u.UID=p.UID
                    LEFT JOIN videocategorytable c ON c.CategoryID=p.CategoryID
                    LEFT JOIN compilationtable co ON co.CompilationID=p.CompilationID
                    LEFT JOIN usertable reviewer ON reviewer.UID=a.ReviewerUID WHERE a.TargetType=1
                    """+categoryScope("p.CategoryID",adminUid)+reviewerOwnerScope("a.ReviewerUID",recordOwner);break;
            case "video-list":sql="""
                    SELECT CAST(v.VideoID AS CHAR) VideoID,v.VideoTitle,CAST(v.UID AS CHAR) UID,
                           u.Name UploaderName,CAST(v.CategoryID AS CHAR) CategoryID,c.CategoryName CategoryTitle,v.VideoStatus,v.VisibleStatus,
                           v.UploadTime,v.VideoDuration,v.VideoDescription,
                           CASE WHEN v.VideoStatus='removed' THEN (
                               SELECT h.HandleReason FROM reporttable r JOIN reporthandletable h USING(ReportID)
                               WHERE r.TargetType=0 AND r.TargetID=v.VideoID AND h.HandleResult=2%s
                               ORDER BY h.HandleTime DESC,r.ReportID DESC LIMIT 1
                           ) END RemovalReason
                    FROM videotable v JOIN usertable u ON u.UID=v.UID
                    LEFT JOIN videocategorytable c ON c.CategoryID=v.CategoryID
                    WHERE v.VideoStatus IN ('published','removed')
                    """.formatted(reportHandlerScope("r",adminUid))+categoryScope("v.CategoryID",adminUid);break;
            case "categories":sql="SELECT c.*,(SELECT COUNT(*) FROM videotable v "+MysqlVideoCatalog.PUBLIC_VIDEO_FILTER
                    +" AND v.CategoryID=c.CategoryID) VideoCount,(SELECT COUNT(*) FROM videotable v WHERE v.CategoryID=c.CategoryID) TotalVideoCount"
                    +" FROM videocategorytable c WHERE 1=1"+categoryScope("c.CategoryID",adminUid);break;
            case "report-types":sql=REPORT_TYPES;break;
            default:
                Integer target=TARGETS.get(section);if(target==null)throw fail(HttpStatus.NOT_FOUND,"模块不存在");
                String content=switch(target){case 0->"SELECT VideoTitle FROM videotable WHERE VideoID=r.TargetID";case 1->"SELECT Content FROM danmakutable WHERE DanmakuID=r.TargetID";case 2->"SELECT Content FROM commenttable WHERE CommentID=r.TargetID";case 3->"SELECT Content FROM replytable WHERE ReplyID=r.TargetID";default->"SELECT Name FROM usertable WHERE UID=r.TargetID";};
                String source = switch(target) {
                    case 1 -> "SELECT CONCAT('/video/',VideoID,'?danmaku=',DanmakuID,'&at=',VideoTimestamp) FROM danmakutable WHERE DanmakuID=r.TargetID";
                    case 2, 3 -> "NULL"; // Resolve visible comment links only for the current page.
                    case 5 -> "CONCAT('/space/',r.TargetID)";
                    default -> "CONCAT('/video/',r.TargetID)";
                };
                // Count only visible reports before classifying and paginating each object.
                String statusFilter = switch(state) {
                    case "" -> "";
                    case "overdue" -> "HAVING SUM(Overdue)>0";
                    case "0" -> "HAVING SUM(Pending)>0";
                    case "1" -> "HAVING SUM(Pending)=0";
                    default -> throw fail(HttpStatus.BAD_REQUEST,"无效的举报状态");
                };
                sql="""
                        SELECT CAST(COALESCE(MAX(PendingID), MAX(LastID)) AS CHAR) ReportID,
                               CAST(r.TargetID AS CHAR) TargetID, r.TargetType, (%s) TargetContent, (%s) ContentUrl, (%s) TargetState,
                               SUM(Amount) TotalCount, SUM(Pending) PendingCount, SUM(Overdue) OverdueCount,
                               CAST(COALESCE(MAX(IF(Pending>0,HandlerUID,NULL)),MAX(HandlerUID)) AS CHAR) HandlerUID,
                               CASE WHEN SUM(Pending)=0 THEN MAX(LastHandled) END HandleTime,
                               %s ReportCount,
                               JSON_ARRAYAGG(JSON_OBJECT('name',ReportTypeName,'count',Amount,'pending',Pending,'overdue',Overdue)) TypeCounts,
                               MIN(FirstTime) ReportTime, MIN(FirstPending) PendingSubmitTime,
                               IF(SUM(Pending)>0,0,1) Status
                        FROM (
                            SELECT p.TargetID,p.TargetType,t.ReportTypeName,COUNT(*) Amount,
                                   COALESCE(MAX(IF(p.Status=0,h.HandlerUID,NULL)),MAX(h.HandlerUID)) HandlerUID,
                                   SUM(IF(p.Status=0 AND p.ReportTime < %s,1,0)) Overdue,
                                   SUM(p.Status=0) Pending, MAX(IF(p.Status=1,h.HandleTime,NULL)) LastHandled,
                                   MAX(IF(p.Status=0,p.ReportID,NULL)) PendingID, MAX(p.ReportID) LastID,
                                   MIN(p.ReportTime) FirstTime, MIN(CASE WHEN p.Status=0 THEN p.ReportTime END) FirstPending
                            FROM reporttable p JOIN reporttypetable t USING(ReportTypeID)
                            LEFT JOIN reporthandletable h USING(ReportID)
                            WHERE p.TargetType=%d%s
                            GROUP BY p.TargetType,p.TargetID,t.ReportTypeName
                        ) r
                        GROUP BY r.TargetType,r.TargetID %s
                        """.formatted(content,source,ReportModeration.target(target).selectState("r.TargetID"),
                                switch (state) {
                                    case "overdue" -> "SUM(Overdue)";
                                    case "0" -> "SUM(Pending)";
                                    default -> "SUM(Amount)";
                                }, AdminStatisticsController.OVERDUE_CUTOFF, target,
                                (target==0?videoScope("p.TargetID",adminUid):"")+reportOwnerScope("p",recordOwner),statusFilter);
        }
        // Get trusted column names from the fixed query; bind all user search values.
        var names=db.query("SELECT * FROM ("+sql+") records LIMIT 0",(org.springframework.jdbc.core.ResultSetExtractor<List<String>>) rs->{
            List<String> result=new ArrayList<>();var metadata=rs.getMetaData();
            for(int i=1;i<=metadata.getColumnCount();i++)result.add("`"+metadata.getColumnLabel(i).replace("`","``")+"`");return result;
        });
        String stateKey=switch(section){
            case "profiles","videos" -> "AuditStatus";
            case "video-list" -> "VideoStatus";
            case "report-types" -> "ReportTypeStatus";
            case "admins","users" -> "AccountStatus";
            default -> "";
        };
        String filtered=" FROM ("+sql+") records WHERE LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',"+(section.equals("logs")?"`OperatorName`,`OperationType`":String.join(",",names))+")))>0";
        List<Object> args=new ArrayList<>();args.add(q.strip());
        if(!record.isEmpty()){
            String key=switch(section){
                case "users" -> "UID";
                case "profiles" -> "AuditID";
                case "video-list" -> "VideoID";
                default -> throw fail(HttpStatus.BAD_REQUEST,"不支持的详情页");
            };
            filtered+=" AND records."+key+"=?";
            args.add(record);
        }
        if ("overdue".equals(state) && "AuditStatus".equals(stateKey)) {
            filtered+=" AND records.AuditStatus=0 AND records.SubmitTime < "+AdminStatisticsController.OVERDUE_CUTOFF;
        } else if(!state.isEmpty()&&!stateKey.isEmpty()){filtered+=" AND `"+stateKey+"`=?";args.add(state);}
        if(TARGETS.containsKey(section)){
            filtered+=switch(urgency){
                case "" -> "";
                case "normal" -> " AND records.TotalCount BETWEEN 1 AND 50";
                case "medium" -> " AND records.TotalCount BETWEEN 51 AND 100";
                case "high" -> " AND records.TotalCount>100";
                default -> throw fail(HttpStatus.BAD_REQUEST,"无效的紧急程度");
            };
        }
        Map<String,Object> filters=new HashMap<>();
        if(section.equals("video-list")){
            if(!categoryId.isBlank()){
                filtered+=" AND records.CategoryID=?";
                args.add(categoryId);
            }
            filters.put("categories",db.queryForList(
                    "SELECT CAST(CategoryID AS CHAR) CategoryID,CategoryName FROM videocategorytable WHERE 1=1"
                    +categoryScope("CategoryID",adminUid)
                    +" ORDER BY CategoryName COLLATE utf8mb4_zh_0900_as_cs,CategoryID"));
        }
        if(section.equals("logs")){
            if(startDate!=null&&endDate!=null&&startDate.isAfter(endDate))throw fail(HttpStatus.BAD_REQUEST,"开始日期不能晚于结束日期");
            if(startDate!=null){filtered+=" AND OperationTime>=?";args.add(startDate);}
            if(endDate!=null){filtered+=" AND OperationTime<DATE_ADD(?,INTERVAL 1 DAY)";args.add(endDate);}
            if(!operator.isBlank()){filtered+=" AND OperatorUID=?";args.add(operator.strip());}
            if(!operatorName.isBlank()){filtered+=" AND LOCATE(LOWER(?),LOWER(OperatorName))>0";args.add(operatorName.strip());}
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
        String orderBy=switch(section){
            case "users" -> "ORDER BY records.Name COLLATE utf8mb4_zh_0900_as_cs, CAST(records.UID AS UNSIGNED)";
            case "logs" -> "ORDER BY records.OperationTime DESC,CAST(OperationLogID AS UNSIGNED) DESC";
            case "profiles", "videos" -> """
                    ORDER BY (records.AuditStatus=0) DESC,
                             CASE WHEN records.AuditStatus=0 THEN records.SubmitTime END DESC,
                             records.AuditTime DESC, CAST(records.AuditID AS UNSIGNED) DESC
                    """;
            case "video-list" -> "ORDER BY records.VideoTitle COLLATE utf8mb4_zh_0900_as_cs, CAST(records.VideoID AS UNSIGNED)";
            // 中文排序默认把“重”读作 zhòng，仅在排序时用同音字“崇”匹配“重复”的 chóng 读音。
            case "report-types" -> """
                    ORDER BY CASE WHEN records.ReportTypeName LIKE '重复%'
                                 THEN CONCAT('崇', SUBSTRING(records.ReportTypeName, 2))
                                 ELSE records.ReportTypeName
                            END COLLATE utf8mb4_zh_0900_as_cs, records.ReportTypeID
                    """;
            default -> TARGETS.containsKey(section)
                    ? "ORDER BY records.TotalCount DESC,records.ReportCount DESC,CAST(records.TargetID AS UNSIGNED) ASC"
                    : "";
        };
        var result=db.queryForList("SELECT "+projection+filtered+" "+orderBy+" LIMIT 20 OFFSET "+offset,args.toArray());
        if(TARGETS.containsKey(section))for(var row:result)
            row.putAll(reportHandler(row,adminUid,recordOwner));
        if(TARGETS.containsKey(section)){
            if(section.equals("report-comments") || section.equals("report-replies"))
                linkVisibleComments(result,section.equals("report-replies"),a.get("UID"));
            // The alert covers the entire queue even when the table is filtered or paged.
            var urgent=db.queryForMap("""
                    SELECT COUNT(*) objects, COALESCE(SUM(waiting),0) pendingReports
                    FROM (
                        SELECT SUM(Status=0) waiting FROM reporttable
                        WHERE TargetType=?%s GROUP BY TargetID
                        HAVING COUNT(*)>100 AND SUM(Status=0)>0
                    ) queue
                    """.formatted((TARGETS.get(section)==0?videoScope("TargetID",adminUid):"")+reportOwnerScope("reporttable",recordOwner)),TARGETS.get(section));
            return Map.of("rows",result,"total",count,"page",page,"filters",filters,"urgent",urgent);
        }
        return Map.of("rows",result,"total",count,"page",page,"filters",filters);
    }
    private Map<String,Object> reportHandler(Map<String,Object> row,Object adminUid){
        return reportHandler(row,adminUid,access.recordOwner(adminUid,""));
    }
    private Map<String,Object> reportHandler(Map<String,Object> row,Object adminUid,String owner){
        var handlers=db.queryForList("""
                SELECT CAST(h.HandlerUID AS CHAR) HandlerUID,u.Name HandlerName
                FROM reporttable r JOIN reporthandletable h USING(ReportID)
                LEFT JOIN usertable u ON u.UID=h.HandlerUID
                WHERE r.TargetType=? AND r.TargetID=?
                """+reportOwnerScope("r",owner)+"""
                ORDER BY (r.Status=0) DESC,COALESCE(h.HandleTime,r.ReportTime) DESC,r.ReportID DESC LIMIT 1
                """,row.get("TargetType"),row.get("TargetID"));
        return handlers.isEmpty()?Map.of():handlers.get(0);
    }
    // A blocked or recently reported comment is hidden for this viewer, not deleted.
    private void linkVisibleComments(List<Map<String,Object>> rows, boolean replies, Object viewer) {
        var ids=rows.stream().filter(row -> "active".equals(row.get("TargetState")))
                .map(row -> row.get("TargetID")).toList();
        if(ids.isEmpty())return;
        String query=replies ? """
                WITH RECURSIVE chain AS (
                    SELECT t.ReplyID id,t.ReplyTargetID,t.ReplyTargetType,1 depth
                    FROM replytable t WHERE t.ReplyID IN (:ids) AND t.ReplyStatus='active' AND %s
                    UNION ALL
                    SELECT a.id,t.ReplyTargetID,t.ReplyTargetType,a.depth+1
                    FROM chain a JOIN replytable t ON a.ReplyTargetType=0 AND t.ReplyID=a.ReplyTargetID
                    WHERE t.ReplyStatus='active' AND a.depth<30
                )
                SELECT a.id,c.VideoID FROM chain a
                JOIN commenttable c ON a.ReplyTargetType=1 AND c.CommentID=a.ReplyTargetID
                WHERE c.CommentStatus='active' AND %s
                """.formatted(MysqlVideoCatalog.visibleComment("t","ReplyID",3),MysqlVideoCatalog.visibleComment("c","CommentID",2))
                : "SELECT c.CommentID,c.VideoID FROM commenttable c WHERE c.CommentID IN (:ids) AND c.CommentStatus='active' AND "
                        +MysqlVideoCatalog.visibleComment("c","CommentID",2);
        Map<String,String> links=new HashMap<>();
        JdbcClient.create(db).sql(query).param("ids",ids).param("viewer",viewer).query(rs -> {
            String id=rs.getString(1);
            links.put(id,"/video/"+rs.getString(2)+(replies?"?reply=":"?comment=")+id);
        });
        for(var row:rows)row.put("ContentUrl",links.get(row.get("TargetID")));
    }

    @GetMapping("/categories/{categoryId}/videos")
    Map<String,Object> categoryVideos(@PathVariable String categoryId,@RequestParam(defaultValue="1") int page,
            @RequestParam(defaultValue="false") boolean moving,
            @RequestParam(defaultValue="") String q,HttpServletRequest r){
        var admin=current(r);allowed(admin,"categories");
        if(moving)access.require(admin.get("UID"),"categories","edit");
        if(!AuthController.validUid(categoryId))throw fail(HttpStatus.BAD_REQUEST,"分区编号无效");
        if(db.queryForList("SELECT CategoryID FROM videocategorytable WHERE CategoryID=?",categoryId).isEmpty())
            throw fail(HttpStatus.NOT_FOUND,"分区已不存在，请刷新列表");
        requireCategory(admin.get("UID"),categoryId);
        String records="""
                FROM (
                  SELECT CAST(v.VideoID AS CHAR) EntryID,CAST(v.VideoID AS CHAR) VideoID,
                    'video' Source,v.VideoTitle,CAST(v.UID AS CHAR) UID,v.VideoStatus RecordStatus,v.VisibleStatus
                  FROM videotable v %s v.CategoryID=?
                ) records WHERE LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',VideoID,VideoTitle,UID)))>0
                """.formatted(moving?"WHERE":MysqlVideoCatalog.PUBLIC_VIDEO_FILTER+" AND");
        Object[] values={categoryId,q.strip()};
        long count=db.queryForObject("SELECT COUNT(*) "+records,Long.class,values);
        int pageSize=15;
        long offset=(Math.max(1L,page)-1)*pageSize;
        var items=db.queryForList("SELECT records.*,(SELECT u.Name FROM usertable u WHERE u.UID=records.UID) UploaderName "+records+" ORDER BY Source,CAST(EntryID AS UNSIGNED) DESC LIMIT "+pageSize+" OFFSET "+offset,values);
        var destinations=db.queryForList("SELECT CAST(CategoryID AS CHAR) CategoryID,CategoryName FROM videocategorytable WHERE CategoryID<>?"+categoryScope("CategoryID",admin.get("UID"))+" ORDER BY CategoryID",categoryId);
        return Map.of("rows",items,"total",count,"categories",destinations,"pageSize",pageSize);
    }

    @GetMapping("/categories/{categoryId}/records/{source}/{entryId}/cover")
    org.springframework.http.ResponseEntity<org.springframework.core.io.Resource> categoryVideoCover(
            @PathVariable String categoryId,@PathVariable String source,@PathVariable String entryId,
            HttpServletRequest r) throws java.io.IOException {
        var admin=current(r);allowed(admin,"categories");
        if(!AuthController.validUid(categoryId)||!AuthController.validUid(entryId))throw fail(HttpStatus.BAD_REQUEST,"记录编号无效");
        requireCategory(admin.get("UID"),categoryId);
        String sql=switch(source){
            case "video"->"SELECT CoverUrl FROM videotable WHERE CategoryID=? AND VideoID=?";
            case "pending"->"SELECT p.CoverUrl FROM videopendingaudittable p WHERE p.CategoryID=? AND p.PendingAuditID=?"
                    +(access.superUser(admin.get("UID"))?"":" AND EXISTS(SELECT 1 FROM audittable a WHERE a.TargetType=1 AND a.TargetID=p.PendingAuditID"
                    +reviewerScope("a.ReviewerUID",admin.get("UID"))+")");
            default->throw fail(HttpStatus.BAD_REQUEST,"记录类型无效");
        };
        String path=scalar(sql,categoryId,entryId);
        if(path.isBlank())throw fail(HttpStatus.NOT_FOUND,"封面不存在");
        return media.image(path,"covers/");
    }

    @PostMapping("/categories/{categoryId}/move")
    Map<String,Object> moveCategoryVideos(@PathVariable String categoryId,@RequestBody CategoryMoveInput body,HttpServletRequest r){
        csrf(r);var admin=current(r);allowed(admin,"categories");access.require(admin.get("UID"),"categories","edit");
        String destination=Objects.requireNonNullElse(body.destination(),"");
        String source=Objects.requireNonNullElse(body.source(),"");
        String entryId=Objects.requireNonNullElse(body.entryId(),"");
        boolean all="all".equals(source);
        boolean selected="selected".equals(source);
        List<String> videoIds=body.videoIds()==null?List.of():new ArrayList<>(new LinkedHashSet<>(body.videoIds()));
        if(!AuthController.validUid(categoryId)||!AuthController.validUid(destination)||categoryId.equals(destination))
            throw fail(HttpStatus.BAD_REQUEST,"请选择其他目标分区");
        requireCategory(admin.get("UID"),categoryId);requireCategory(admin.get("UID"),destination);
        if(!Set.of("all","video","selected").contains(source)||(!all&&!selected&&!AuthController.validUid(entryId)))
            throw fail(HttpStatus.BAD_REQUEST,"请选择需要移动的记录");
        if(selected&&(videoIds.isEmpty()||videoIds.stream().anyMatch(value->value==null||!AuthController.validUid(value))))
            throw fail(HttpStatus.BAD_REQUEST,"请勾选需要移动的视频");
        return tx.execute(status->{
            db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
            allowed(admin,"categories");access.require(admin.get("UID"),"categories","edit");
            requireCategory(admin.get("UID"),categoryId);requireCategory(admin.get("UID"),destination);
            // Lock both categories in a stable order to coordinate moves with deletion and foreign-key checks.
            var categories=db.queryForList("SELECT CategoryID,CategoryName FROM videocategorytable WHERE CategoryID IN (?,?) ORDER BY CategoryID FOR UPDATE",categoryId,destination);
            if(categories.size()!=2)throw fail(HttpStatus.CONFLICT,"原分区或目标分区已不存在，请刷新重试");
            int moved=0;
            Object[] values=all?new Object[]{destination,categoryId}:new Object[]{destination,categoryId,entryId};
            if(selected){
                String placeholders=String.join(",",Collections.nCopies(videoIds.size(),"?"));
                List<Object> args=new ArrayList<>();args.add(categoryId);args.addAll(videoIds);
                var videos=db.queryForList("SELECT VideoID FROM videotable WHERE CategoryID=? AND VideoID IN ("+placeholders+") ORDER BY VideoID FOR UPDATE",args.toArray());
                if(videos.size()!=videoIds.size())throw fail(HttpStatus.CONFLICT,"部分所选视频的分区已变更，请重新选择后再试");
                args.add(0,destination);
                moved=db.update("UPDATE videotable SET CategoryID=? WHERE CategoryID=? AND VideoID IN ("+placeholders+")",args.toArray());
                if(moved!=videoIds.size())throw fail(HttpStatus.CONFLICT,"部分视频未能移动，请刷新后重试");
            }
            if(all||source.equals("video")){
                moved+=db.update("UPDATE videotable SET CategoryID=? WHERE CategoryID=?"+
                        (all?"":" AND VideoID=?"),values);
            }
            if(!all&&moved==0)throw fail(HttpStatus.CONFLICT,"记录的分区已变更，请刷新重试");
            String from=scalar("SELECT CategoryName FROM videocategorytable WHERE CategoryID=?",categoryId);
            String to=scalar("SELECT CategoryName FROM videocategorytable WHERE CategoryID=?",destination);
            access.refreshAssignments();
            AdminOperationLogs.describe(r,"将分区「{}」中的 {} 个视频移至「{}」",from,moved,to);
            return Map.of("message","已移动 "+moved+" 个视频","moved",moved);
        });
    }
    record CategoryMoveInput(String destination,String source,String entryId,List<String> videoIds){}

    @GetMapping("/{section}/reports/{targetId}")
    Map<String,Object> reportDetails(@PathVariable String section, @PathVariable String targetId,
            @RequestParam(defaultValue="") String state, @RequestParam(defaultValue="1") int page,
            @RequestParam(defaultValue="") String reasonName, HttpServletRequest request) {
        Integer type = TARGETS.get(section);
        if (type == null || !AuthController.validUid(targetId) || !Set.of("","0","1","overdue").contains(state))
            throw fail(HttpStatus.BAD_REQUEST,"无效的举报对象或状态");
        var admin=current(request);allowed(admin,section);
        access.requireReportHandler(admin.get("UID"),type,targetId);
        String recordOwner=access.recordOwner(admin.get("UID"),AdminAccess.requestedOperator(request));
        if(section.equals("report-videos"))requireCategory(admin.get("UID"),scalar("SELECT CategoryID FROM videotable WHERE VideoID=?",targetId));
        String filter = switch (state) {
            case "" -> "";
            case "overdue" -> " AND r.Status=0 AND r.ReportTime < " + AdminStatisticsController.OVERDUE_CUTOFF;
            default -> " AND r.Status="+state;
        };
        var rows = db.queryForList("""
                SELECT CAST(r.ReportID AS CHAR) ReportID,CAST(r.ReporterUID AS CHAR) ReporterUID,r.ReporterName,r.ReportTypeName,
                       r.DetailedDescription,r.ReportTime,r.Status
                FROM userreportrecordview r
                WHERE r.TargetType=? AND r.TargetID=CAST(? AS UNSIGNED) AND (?='' OR r.ReportTypeName=?)
                """+filter+reportOwnerScope("r",recordOwner)+" ORDER BY r.ReportTime DESC,r.ReportID DESC LIMIT 11 OFFSET ?",
                type,targetId,reasonName,reasonName,Math.max(0L,(long)page-1)*10);
        return Map.of("rows",rows.subList(0,Math.min(10,rows.size())),"hasMore",rows.size()>10);
    }

    @GetMapping("/{section}/decisions/{targetId}")
    Map<String,Object> reportDecisions(@PathVariable String section, @PathVariable String targetId,
            @RequestParam(defaultValue="1") int page, HttpServletRequest request) {
        Integer type=TARGETS.get(section);
        if(type==null || !AuthController.validUid(targetId)) throw fail(HttpStatus.BAD_REQUEST,"无效的举报对象");
        var admin=current(request);allowed(admin,section);
        access.requireReportHandler(admin.get("UID"),type,targetId);
        String recordOwner=access.recordOwner(admin.get("UID"),AdminAccess.requestedOperator(request));
        if(section.equals("report-videos"))requireCategory(admin.get("UID"),scalar("SELECT CategoryID FROM videotable WHERE VideoID=?",targetId));
        // No batch ID is stored. Summarize matching decisions per day before pagination.
        var rows=db.queryForList("""
                SELECT CAST(r.HandlerUID AS CHAR) HandlerUID,MAX(r.HandlerName) HandlerName,r.HandleResult,
                       MAX(r.HandleReason) HandleReason,COUNT(*) ReportCount,
                       MIN(r.HandleTime) FirstHandleTime,MAX(r.HandleTime) HandleTime
                FROM userreportrecordview r
                WHERE r.TargetType=? AND r.TargetID=CAST(? AS UNSIGNED) AND r.Status=1 AND r.HandleResult IS NOT NULL
                """+reportOwnerScope("r",recordOwner)+"""
                GROUP BY DATE(r.HandleTime),r.HandlerUID,r.HandleResult,CAST(r.HandleReason AS BINARY)
                ORDER BY MAX(r.HandleTime) DESC,MAX(r.ReportID) DESC LIMIT 11 OFFSET ?
                """,type,targetId,Math.max(0L,(long)page-1)*10);
        return Map.of("rows",rows.subList(0,Math.min(10,rows.size())),"hasMore",rows.size()>10);
    }

    private String text(Map<String,String>b,String key,int max){String v=b.getOrDefault(key,"").strip();if(v.isEmpty()||v.codePointCount(0,v.length())>max)throw fail(HttpStatus.BAD_REQUEST,"请正确填写"+key);return v;}
    @PostMapping("/{section}") Map<String,String> change(@PathVariable String section,@RequestBody Map<String,String>b,HttpServletRequest r){
        csrf(r);var a=current(r);allowed(a,section);String id=b.getOrDefault("id","");String action=b.getOrDefault("action","save");
        if(!id.isEmpty()&&!AuthController.validUid(id))throw fail(HttpStatus.BAD_REQUEST,"编号无效");
        Object admin=a.get("UID");
        String operation;
        if(section.equals("profile"))operation="";
        else if(Set.of("profiles","videos").contains(section)){operation=switch(b.getOrDefault("result","")){case "1"->"approve";case "2"->"reject";default->throw fail(HttpStatus.BAD_REQUEST,"Invalid review result");};}
        else if(TARGETS.containsKey(section)){String result=b.getOrDefault("result","");String removal=String.valueOf(ReportModeration.target(TARGETS.get(section)).result());if(!result.equals("0")&&!result.equals(removal))throw fail(HttpStatus.BAD_REQUEST,"Invalid handling result");operation=result.equals("0")?"keep":"remove";}
        else if(section.equals("report-types")){
            if(action.equals("enable")||action.equals("delete")){
                if(id.isEmpty())throw fail(HttpStatus.BAD_REQUEST,"请选择举报类型");
                operation=action.equals("enable")?"enable":"disable";
            }else operation=id.isEmpty()?"create":"edit";
        }
        else if(section.equals("users")){
            if(!action.equals("enable")||id.isEmpty())throw fail(HttpStatus.BAD_REQUEST,"请选择要启用的用户");
            operation="enable";
        }
        else operation=action.equals("delete")?"delete":id.isEmpty()?"create":"edit";
        if(Set.of("profiles","videos").contains(section))access.requireAuditReviewer(admin,id,true);
        if(section.equals("videos")&&!id.isEmpty())
            requireCategory(admin,scalar("SELECT p.CategoryID FROM audittable a JOIN videopendingaudittable p ON p.PendingAuditID=a.TargetID WHERE a.TargetType=1 AND a.AuditID=?",id));
        else if(section.equals("report-videos")&&AuthController.validUid(b.getOrDefault("targetId","")))
            requireCategory(admin,scalar("SELECT CategoryID FROM videotable WHERE VideoID=?",b.get("targetId")));
        else if(section.equals("categories")){
            if(id.isEmpty()){
                if(!access.superUser(admin))throw fail(HttpStatus.FORBIDDEN,"普通管理员只能管理已分配的分区");
            }else requireCategory(admin,id);
        }
        r.setAttribute("log.action",operation+" id="+id+" result="+b.getOrDefault("result",""));
        if(section.equals("users"))access.require(admin,"report-users","remove");
        else access.require(admin,section,operation);

        try{
            if(section.equals("profiles")||section.equals("videos")||TARGETS.containsKey(section)){
                String routine=section.equals("profiles")?"sp_admin_review_profile_audit":"sp_admin_review_video_audit";
                if(!TARGETS.containsKey(section) && db.queryForObject("SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema=DATABASE() AND routine_type='PROCEDURE' AND routine_name=?",Integer.class,routine)!=1)throw fail(HttpStatus.SERVICE_UNAVAILABLE,"审核与举报数据库过程尚未完成升级");
                String reason=text(b,"reason",255);int result=Integer.parseInt(b.getOrDefault("result","-1"));
                if(TARGETS.containsKey(section)){
                    var decision=moderation.decide(TARGETS.get(section),b,admin,result,reason);
                    AdminOperationLogs.describe(r,"{}。处理意见为{}",decision.message(),decision.reason());
                    return Map.of("message",decision.message(),"closedCount",String.valueOf(decision.count()));
                }else if(section.equals("profiles")){
                    String oldName=scalar("SELECT u.Name FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID JOIN usertable u ON u.UID=p.UID WHERE a.TargetType=0 AND a.AuditID=?",id);
                    String newName=scalar("SELECT p.Name FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID WHERE a.TargetType=0 AND a.AuditID=?",id);
                    boolean nameChanged=!Objects.equals(oldName,newName);
                    boolean charged=nameChanged&&db.queryForObject("""
                            SELECT EXISTS(SELECT 1 FROM coinrecordtable c
                              JOIN userprofileaudittable p ON p.UID=c.UID
                              JOIN audittable a ON a.TargetType=0 AND a.TargetID=p.UserProfileAuditID
                              WHERE a.AuditID=? AND c.CoinChange=? AND c.ChangeReason='修改昵称' AND c.ChangeTime>=p.SubmitTime)
                            """,Boolean.class,id,AccountCenterController.RENAME_COST.negate());
                    if(result==1&&nameChanged&&!charged){
                        BigDecimal balance=db.queryForObject("""
                                SELECT COALESCE(SUM(c.CoinChange),0) FROM coinrecordtable c
                                JOIN userprofileaudittable p ON p.UID=c.UID
                                JOIN audittable a ON a.TargetType=0 AND a.TargetID=p.UserProfileAuditID
                                WHERE a.AuditID=?
                                """,BigDecimal.class,id);
                        if(balance.compareTo(AccountCenterController.RENAME_COST)<0)throw fail(HttpStatus.CONFLICT,"用户当前硬币余额不足，无法通过昵称修改");
                    }
                    if(result==1)AdminOperationLogs.describe(r,"通过用户「{}」的昵称修改申请，新昵称「{}」，审核意见：{}",oldName,newName,reason);
                    else AdminOperationLogs.describe(r,"退回用户「{}」的昵称修改申请，审核意见：{}",oldName,reason);
                    db.update("CALL sp_admin_review_profile_audit(?,?,?,?)",id,admin,result,reason);
                    if(result==1&&nameChanged&&!charged)db.update("""
                            INSERT INTO coinrecordtable(UID,CoinChange,ChangeReason)
                            SELECT p.UID,?,'修改昵称' FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID
                            WHERE a.TargetType=0 AND a.AuditID=?
                            """,AccountCenterController.RENAME_COST.negate(),id);
                    else if(result==2&&nameChanged&&charged)db.update("""
                            INSERT INTO coinrecordtable(UID,CoinChange,ChangeReason)
                            SELECT p.UID,?,'修改昵称退回' FROM audittable a JOIN userprofileaudittable p ON p.UserProfileAuditID=a.TargetID
                            WHERE a.TargetType=0 AND a.AuditID=?
                            """,AccountCenterController.RENAME_COST,id);
                }else{
                    String title=scalar("SELECT p.VideoTitle FROM audittable a JOIN videopendingaudittable p ON p.PendingAuditID=a.TargetID WHERE a.TargetType=1 AND a.AuditID=?",id);
                    if(result==1)AdminOperationLogs.describe(r,"通过视频《{}》的投稿审核，审核意见：{}",title,reason);
                    else AdminOperationLogs.describe(r,"退回视频《{}》的投稿审核，审核意见：{}",title,reason);
                    db.update("CALL sp_admin_review_video_audit(?,?,?,?)",id,admin,result,reason);
                }
            }else tx.executeWithoutResult(status->{
                db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
                if(section.equals("users"))access.require(admin,"report-users","remove");
                else access.require(admin,section,operation);
                if(section.equals("categories")&&!id.isEmpty())requireCategory(admin,id);
                switch(section){
                    case "users"->{
                        if(db.update("UPDATE usertable SET AccountStatus='active' WHERE UID=? AND AccountStatus='banned'",id)!=1)
                            throw fail(HttpStatus.CONFLICT,"用户不存在或当前未被禁用，请刷新检查");
                        AdminOperationLogs.describe(r,"启用用户「{}」的账号",scalar("SELECT Name FROM usertable WHERE UID=?",id));
                    }
                    case "profile"->{
                        String next=text(b,"Name",16),old=scalar("SELECT Name FROM usertable WHERE UID=?",admin);
                        if(old.equals(next))AdminOperationLogs.describe(r,"保存个人资料，昵称未变更");
                        else AdminOperationLogs.describe(r,"将个人昵称由「{}」修改为「{}」",old,next);
                        db.update("UPDATE usertable SET Name=? WHERE UID=?",next,admin);
                    }
                    case "categories"->{
                        if(action.equals("delete")){
                            if(db.queryForList("SELECT CategoryID FROM videocategorytable WHERE CategoryID=? FOR UPDATE",id).isEmpty())throw fail(HttpStatus.CONFLICT,"分区已不存在，请刷新列表");
                            long references=db.queryForObject("SELECT COUNT(*) FROM videotable WHERE CategoryID=?",Long.class,id);
                            references+=db.queryForObject("SELECT COUNT(*) FROM videopendingaudittable p JOIN audittable a ON a.TargetType=1 AND a.TargetID=p.PendingAuditID AND a.AuditStatus=0 WHERE p.CategoryID=?",Long.class,id);
                            if(references>0)throw fail(HttpStatus.CONFLICT,"该分区仍有视频，请先通过「查看视频」将视频移至其他分区后再删除");
                            String name=scalar("SELECT COALESCE(CategoryName,'未知分区') FROM videocategorytable WHERE CategoryID=?",id);
                            AdminOperationLogs.describe(r,"删除视频分区「{}」",name);
                            access.removeCategoryPermission(Long.parseLong(id));
                            db.update("DELETE FROM videocategorytable WHERE CategoryID=?",id);
                        }else if(id.isEmpty()){
                            String name=text(b,"CategoryName",80);
                            AdminOperationLogs.describe(r,"新增视频分区「{}」",name);
                            db.update("INSERT INTO videocategorytable(CategoryName,CategoryDescription) VALUES(?,?)",name,b.get("CategoryDescription"));
                        }else{
                            String next=text(b,"CategoryName",80),nextDesc=Objects.toString(b.get("CategoryDescription"),"");
                            String old=scalar("SELECT COALESCE(CategoryName,'未知分区') FROM videocategorytable WHERE CategoryID=?",id);
                            String oldDesc=scalar("SELECT COALESCE(CategoryDescription,'') FROM videocategorytable WHERE CategoryID=?",id);
                            boolean renamed=!old.equals(next),descChanged=!oldDesc.equals(nextDesc);
                            if(!renamed&&!descChanged)AdminOperationLogs.describe(r,"保存视频分区「{}」，内容未变更",next);
                            else if(renamed&&descChanged)AdminOperationLogs.describe(r,"将视频分区「{}」修改为「{}」，并调整分区描述",old,next);
                            else if(renamed)AdminOperationLogs.describe(r,"将视频分区「{}」修改为「{}」",old,next);
                            else AdminOperationLogs.describe(r,"调整视频分区「{}」的分区描述",next);
                            db.update("UPDATE videocategorytable SET CategoryName=?,CategoryDescription=? WHERE CategoryID=?",next,b.get("CategoryDescription"),id);
                        }
                    }
                    case "report-types"->saveReportType(id,operation,b,admin,r);
                    default->throw fail(HttpStatus.BAD_REQUEST,"不支持的操作");
                }
            });
            return Map.of("message","操作成功");
        }catch(org.springframework.dao.DataAccessException e){
            throw fail(HttpStatus.CONFLICT,"操作未完成：记录已处理、存在关联记录或输入不符合要求，请刷新检查");
        }
    }

    // Historical reports reference (ReportTypeID, TargetType). Keep deselected rows
    // disabled with a reserved description so disabling the group preserves its scope.
    private static final String EXCLUDED = "[[report-target-excluded]]";
    private static final String REPORT_TYPES = """
            SELECT g.ReportTypeID,g.ReportTypeName,t.ReportTypeDescription,CAST(g.TargetType AS CHAR) TargetType,
                   g.ReportTypeStatus,g.UsageCount,DATE_FORMAT(g.CreationTime,'%Y-%m-%d %H:%i:%s') CreationTime
            FROM (
                SELECT MIN(ReportTypeID) ReportTypeID,ReportTypeName,MIN(CreationTime) CreationTime,
                       MAX(ReportTypeStatus) ReportTypeStatus,
                       COALESCE(MIN(IF(ReportTypeStatus=1,ReportTypeID,NULL)),
                                MIN(IF(LEFT(BINARY ReportTypeDescription,LENGTH(@excluded))<>@excluded,ReportTypeID,NULL))) DescriptionID,
                       COALESCE(GROUP_CONCAT(DISTINCT IF(ReportTypeStatus=1,TargetType,NULL) ORDER BY TargetType),
                                GROUP_CONCAT(DISTINCT IF(LEFT(BINARY ReportTypeDescription,LENGTH(@excluded))<>@excluded,TargetType,NULL) ORDER BY TargetType)) TargetType,
                       SUM((SELECT COUNT(*) FROM reporttable r WHERE r.ReportTypeID=x.ReportTypeID)) UsageCount
                FROM reporttypetable x GROUP BY ReportTypeName
            ) g JOIN reporttypetable t ON t.ReportTypeID=g.DescriptionID
            """.replace("@excluded", "'" + EXCLUDED + "'");

    private record ReasonRow(long id,String name,String description,int target,int status) {}

    private void saveReportType(String id,String operation,Map<String,String> body,Object admin,HttpServletRequest request){
        boolean toggle=operation.equals("enable")||operation.equals("disable");
        // Serialize changes to this small catalog, including concurrent same-name creates.
        var rows=db.query("""
                SELECT ReportTypeID,ReportTypeName,ReportTypeDescription,TargetType,ReportTypeStatus
                FROM reporttypetable ORDER BY ReportTypeID FOR UPDATE
                """,(rs,i)->new ReasonRow(rs.getLong(1),rs.getString(2),rs.getString(3),rs.getInt(4),rs.getInt(5)));
        var original=rows.stream().filter(row->Long.toString(row.id()).equals(id)).findFirst().orElse(null);
        if(!id.isEmpty()&&original==null)throw fail(HttpStatus.CONFLICT,"举报类型不存在，请刷新");
        String name=toggle?original.name():text(body,"ReportTypeName",30);
        var group=new ArrayList<ReasonRow>();
        if(original!=null){
            var ids=new HashSet<>(db.queryForList("SELECT ReportTypeID FROM reporttypetable WHERE ReportTypeName=?",Long.class,original.name()));
            for(var row:rows)if(ids.contains(row.id()))group.add(row);
        }
        boolean enabled=group.stream().anyMatch(row->row.status()==1);
        var selected=group.stream().filter(row->enabled?row.status()==1:!row.description().startsWith(EXCLUDED)).toList();
        if(toggle){
            for(var row:group){
                if(selected.contains(row)){
                    db.update("UPDATE reporttypetable SET ReportTypeStatus=? WHERE ReportTypeID=?",operation.equals("enable")?1:0,row.id());
                }else if(!row.description().startsWith(EXCLUDED)){
                    // Preserve the active subset of legacy groups with mixed statuses.
                    db.update("UPDATE reporttypetable SET ReportTypeDescription=? WHERE ReportTypeID=?",EXCLUDED+row.description(),row.id());
                }
            }
            AdminOperationLogs.describe(request,operation.equals("enable")?"启用举报类型「{}」":"停用举报类型「{}」",name);
            return;
        }
        if(db.queryForObject("SELECT COUNT(*) FROM reporttypetable WHERE ReportTypeName=? AND (? IS NULL OR ReportTypeName<>?)",
                Integer.class,name,original==null?null:original.name(),original==null?null:original.name())>0)
            throw fail(HttpStatus.CONFLICT,"举报类型已存在，请编辑已有类型的适用对象");
        String description=text(body,"ReportTypeDescription",5000);
        String targets=body.getOrDefault("TargetType",""),state=body.getOrDefault("ReportTypeStatus","");
        if(!targets.matches("[0-5](,[0-5]){0,5}")||!state.matches("[01]")||description.startsWith(EXCLUDED))
            throw fail(HttpStatus.BAD_REQUEST,"请检查适用对象、类型状态和说明");
        if(original!=null&&enabled!=state.equals("1"))access.require(admin,"report-types",enabled?"disable":"enable");
        Set<String> remaining=new LinkedHashSet<>(Arrays.asList(targets.split(",")));
        if(remaining.size()!=targets.split(",").length)throw fail(HttpStatus.BAD_REQUEST,"适用对象重复");
        boolean sameDescription=!selected.isEmpty()&&selected.get(0).description().equals(description);
        for(var row:group){
            boolean chosen=remaining.remove(String.valueOf(row.target()));
            String detail=row.description();
            if(detail.startsWith(EXCLUDED))detail=detail.substring(EXCLUDED.length());
            if(!sameDescription)detail=description;
            db.update("UPDATE reporttypetable SET ReportTypeName=?,ReportTypeDescription=?,ReportTypeStatus=? WHERE ReportTypeID=?",
                    name,chosen?detail:EXCLUDED+detail,chosen?state:"0",row.id());
        }
        for(String target:remaining)
            db.update("INSERT INTO reporttypetable(ReportTypeName,ReportTypeDescription,TargetType,ReportTypeStatus) VALUES(?,?,?,?)",
                    name,description,target,state);
        String scope=String.join("、",Arrays.stream(targets.split(",")).map(AdminController::targetLabel).toList());
        AdminOperationLogs.describe(request,"{}举报类型「{}」（适用对象：{}，状态：{}）",
                original==null?"新增":original.name().equals(name)?"修改":"将「"+original.name()+"」改为",name,scope,state.equals("1")?"启用":"禁用");
    }
}
