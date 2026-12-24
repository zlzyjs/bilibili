package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
class AdminMustWatchController {
    record Selection(Boolean selected, String reason, String revision) {}
    record View(String revision, Map<String, String> entries) {}
    private final AdminAccess access;
    private final AuthController auth;
    private final JdbcTemplate db;
    private final MustWatchStore store;

    AdminMustWatchController(AdminAccess access, AuthController auth, JdbcTemplate db, MustWatchStore store) {
        this.access=access;this.auth=auth;this.db=db;this.store=store;
    }
    private String guard(HttpServletRequest request, boolean write) {
        String uid=access.current(request);
        if(!access.superUser(uid))throw new ResponseStatusException(FORBIDDEN,"仅超级管理员可管理入站必刷");
        access.require(uid,"video-list","");
        if(write&&!auth.validCsrf(request))throw new ResponseStatusException(FORBIDDEN,"页面会话已失效，请刷新重试");
        return uid;
    }
    private ResponseEntity<View> view(MustWatchStore.Snapshot snapshot) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new View(snapshot.revision(),MustWatchStore.asMap(snapshot)));
    }
    @GetMapping("/api/admin/video-list/must-watch")
    ResponseEntity<View> current(HttpServletRequest request) { guard(request,false);return view(store.snapshot()); }

    @PutMapping("/api/admin/video-list/{id}/must-watch")
    ResponseEntity<View> save(@PathVariable String id,@RequestBody Selection input,HttpServletRequest request) {
        String uid=guard(request,true);
        if(input==null||!AuthController.validUid(id)||input.selected()==null||input.revision()==null)
            throw new ResponseStatusException(BAD_REQUEST,"请检查视频编号及入选设置");
        String action=!input.selected()?"delete":MustWatchStore.asMap(store.snapshot()).containsKey(id)?"edit":"create";
        access.require(uid,"video-list",action);
        var rows=db.queryForList("""
                SELECT v.VideoTitle,v.VideoStatus,v.VisibleStatus,
                  EXISTS(SELECT 1 FROM videopendingaudittable p JOIN audittable a
                    ON a.TargetType=1 AND a.TargetID=p.PendingAuditID AND a.AuditStatus=1 WHERE p.VideoID=v.VideoID) Approved
                FROM videotable v WHERE v.VideoID=CAST(? AS UNSIGNED)
                """,id);
        if(input.selected()) {
            if(rows.isEmpty())throw new ResponseStatusException(NOT_FOUND,"视频不存在");
            var row=rows.get(0);
            boolean approved=Boolean.TRUE.equals(row.get("Approved"))
                    ||row.get("Approved") instanceof Number number&&number.intValue()>0;
            if(!"published".equals(row.get("VideoStatus"))||!"public".equals(row.get("VisibleStatus"))
                    ||!approved)
                throw new ResponseStatusException(CONFLICT,"仅可将已审核通过的公开视频设为入站必刷");
        }
        var saved=store.update(id,input.selected(),input.reason(),input.revision());
        String title=rows.isEmpty()?"视频 #"+id:Objects.toString(rows.get(0).get("VideoTitle"),"视频 #"+id);
        if(input.selected())AdminOperationLogs.describe(request,"设置视频「{}」为入站必刷，推荐标签：{}",title,MustWatchStore.validReason(input.reason()));
        else AdminOperationLogs.describe(request,"将视频「{}」移出入站必刷",title);
        return view(saved);
    }
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String,String>> error(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).cacheControl(CacheControl.noStore()).body(Map.of("message",Objects.requireNonNullElse(error.getReason(),"操作失败")));
    }
}
