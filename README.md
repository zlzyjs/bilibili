# dilidili 课程项目

Spring Boot、MySQL 和原生 HTML/CSS/JavaScript 实现首页、分区、搜索、周榜、作者空间和视频播放。数据库中的互动记录是课堂演示样本，搜索和排序均由数据库查询产生。

## 运行

保留本机已配置的 MySQL 数据库，以及 `.local/application.properties`。上传前自行隐去配置中的密码和密钥，下载项目后填写本机实际配置。在项目目录运行：

```powershell
.\start.ps1
```

默认地址为 http://127.0.0.1:8080/，按 Ctrl+C 停止。修改源码后可运行 `.\start.ps1 -Rebuild`。切换端口使用 `-Port 8081`。启动脚本优先使用 `.build-tools` 中的 JDK、Maven 和依赖缓存；缺少这些工具时需要本机安装 JDK 17 或更新版本、Maven。

## 文件用途

- `src/main/java/`：页面路由、数据库查询、媒体接口、在线观看人数。
- `src/main/resources/static/`：页面、样式、脚本和内置图片。
- `src/main/resources/application.properties`：通用配置。
- `.local/application.properties`：本机数据库和 OSS 配置，上传前需要隐去密码和密钥。
- `.build-tools/`：本机启动及构建工具。
- `target/bilibili-home-1.0.0.jar`：构建后的可执行网站。
- `scripts/`：维护检查与 OSS 只读权限示例。

仓库不包含数据库备份和 SQL 安装脚本。组员使用单独发放的数据库文件，导入时需包含表结构、数据和存储过程，然后配置本机的数据库连接与 OSS 参数。

页面读取已接入数据库现有视图，分发数据库时也需包含以下视图。接口保留原有字段、分页、用户隔离和管理员分区授权。

| 页面或功能 | 使用的视图 |
| --- | --- |
| 后台用户列表、操作日志 | `userinfoview`、`adminoperationlogview` |
| 后台资料审核、视频审核及审核结果通知 | `userauditview`、`videoaudithistoryview` |
| 我的举报、后台举报明细及处理记录 | `userreportrecordview` |
| 个人中心硬币记录、空间最近投币和点赞 | `coininformationview`、`likeinformationview` |
| 黑名单、关注、粉丝及互相关注列表 | `userrelationview` |
| 历史记录、视频弹幕 | `browsinghistoryview`、`danmakuinformationview` |

视图缺少的账号状态、投稿字段等仍通过关联基础表补充。视频信息视图按标签展开，同一视频可能有多行，视频卡片查询暂保留原实现。回复相关视图的目标类型和层级规则还需与现有回复查询核对，因此回复列表暂保留原实现。角色和个人授权查询继续使用现有权限校验逻辑。

## 数据与媒体

默认数据库为 `bilibili`。连接可通过 `BILI_DB_URL`、`BILI_DB_USER`、`BILI_DB_PASSWORD` 环境变量或本地配置调整。

OSS 媒体路径使用 `oss://bilibili-media/media/videos/分区名视频/文件.mp4`、对应的 `media/covers/分区名视频封面/` 和 `media/avatars/`。后端生成一小时有效的 V4 签名链接，响应不缓存，Bucket 保持私有。`scripts/oss-read-policy.json` 中的 `media/*` 自动覆盖后续新增子目录。

个人中心位于 `/account`。更换头像读取本地 JPG 或 PNG，后端居中裁成 180 × 180 的 PNG 后写入当前 OSS Bucket 的 `media/avatars/uploads/`，再更新 MySQL 的头像地址。项目的只读权限示例适用于浏览媒体。更换头像还需要为后端使用的 RAM 身份授予该前缀的 `oss:PutObject`，例如默认 Bucket 对应资源 `acs:oss:*:*:bilibili-media/media/avatars/uploads/*`。

媒体接口也支持 `media/videos/...` 本地相对路径；`app.media-root` 默认指向项目上一层，可用 `BILI_MEDIA_ROOT` 调整。既有公开视频使用 OSS。

Lv2 用户可以在 `/studio/upload` 提交 MP4 视频（最多 5 GB，时长不超过 10 小时）。视频按 8 MB 分片上传到 OSS 的 `media/videos/studio/`，支持暂停和断点续传。整页刷新后可恢复任务及表单，重新选择原视频并校验分片后继续上传。封面可从视频画面生成，也可以上传不超过 5 MB 的 JPG 或 PNG，处理后保存到 `media/covers/studio/`。后台通过 OSS 范围读取校验视频，再提交现有审核流程；「稿件管理 → 进行中」以灰色标签显示正在提交审核和等待审核状态。后端 RAM 身份需拥有投稿目录的 `oss:GetObject`、`oss:PutObject`、`oss:ListParts` 和 `oss:AbortMultipartUpload` 权限。已有本地稿件仍可从 `BILI_MEDIA_ROOT` 读取。

稿件管理支持编辑待审核稿件，修改会更新同一条待审核申请。视频删除需要两次确认，确认后通过 `sp_delete_own_video` 永久删除稿件；投币和经验流水保留，视频关联置空，未完成的审核记录标为已取消（`AuditStatus=3`）。数据库分发需包含这些存储过程、外键和审核状态约束。已有数据库可由管理员明确批准后使用 `scripts/VideoManuscriptMigration.java --apply` 手动更新，该工具会先将原始定义备份到 `.local/`。

新评论图片和私信图片分别上传到 OSS 的 `media/comment/` 和 `media/message/`。评论正文必填，图片地址保存在可空的 `commenttable.ImageUrl`，类型与 `videotable.VideoContent` 一致。新版启动时会迁移旧图片地址。私信图片仍用 `MessageType=1`，OSS 地址存入 `MessageContent`，经会话访问权限校验后由后端读取。后端的 RAM 身份需要对相应前缀拥有 `oss:PutObject` 和 `oss:GetObject`，Bucket 保持私有。

首页分区直接读取分区表；尚无视频的分区保留入口。用户搜索支持昵称关键词、粉丝与等级排序、分页；可用“小满”“星河”“晚风”展示多条匹配，用“的”展示分页。公开视频按数据库中的标签、合集、上传者与互动记录展示。

可用唯一昵称和密码注册，系统会分配 UID、自动登录并显示 UID。再次登录时使用 UID 和密码。账号菜单提供个人空间和退出入口。注册复用数据库中的默认收藏夹触发器，密码登录调用 `sp_record_login_exp` 记录登录和奖励。游客可试看，登录后播放器可继续播放完整视频。弹幕偏好、屏蔽、全屏和小窗由前端控制，偏好保存在浏览器中。在线观看人数通过匿名心跳维护。

`@` 提醒保存在评论或回复的 `Content` 中。发布时解析被提及者的 UID，展示正文时只读取文字。新版启动时会把旧提及记录迁到原评论或回复。私信删除通过 `SenderDel` 和 `ReceiverDel` 各自控制可见性，发送者三分钟内可撤回。数据库的举报保留规则继续生效。使用同一数据库的实例全部升级后，先备份并核对迁移结果，再移除旧辅助表和旧字段。

## 检查

### 管理员角色与三级权限（2026-12-09）

后台使用统一用户 UID 和手机号登录，内置角色为超级管理员、用户管理员、视频管理员、互动管理员。角色 ID 1 固定表示超级管理员，角色名称可修改。权限目录使用 `AdminPermissions` 中的固定编号，共 4 个模块、12 个页面、30 项操作；页面权限包含查询、详情和媒体预览，操作权限由服务端按提交结果单独校验。

角色管理位于 `/admin/roles`，用户授权位于 `/admin/grants`。角色权限定义个人授权的可选范围，分配角色时默认勾选全部，保存后记录个人实际权限；多角色权限取并集。角色新增权限不会自动扩散到成员，删除权限则通过组合外键级联撤销个人授权。角色与授权管理仅向超级管理员开放。

数据库由组内单独分发修改后的版本，本次后台改造的一次性迁移脚本、备份及数据调整工具已清理，不随代码分发。组员直接导入最新数据库，再填写本机连接配置；数据库导出文件需包含表结构、数据、存储过程、函数和触发器。

当前后台为 3 名超级管理员和 15 名业务管理员。超管为站务负责人、内容值班小林、稿件复核阿岚；业务管理员分为用户管理 4 人、视频管理 5 人、互动管理 6 人。后台账号与普通用户统一使用 `usertable` 的 UID，角色及个人授权保存在角色关联表中。

所有后台管理员的侧栏固定底部都有“操作日志”（`/admin/logs`）。`operationlogtable` 通过 `OperatorUID` 关联操作人；超管可查看所有管理员的日志，其他管理员只能查看本人记录。日志记录登录、退出和修改操作的成功或失败，不包含密码及完整请求体，也不记录日志页面自身的查询。

离线勾选联动检查使用 `node scripts/verify-admin-rbac.cjs`。`scripts/AdminAccessCheck.java` 使用替身数据库检查鉴权，不连接数据库。

```powershell
node scripts/verify-watch.cjs
node scripts/verify-comments.cjs
node scripts/verify-presence.cjs
python scripts/verify-site.py
```

最后一项需要网站已启动；其他端口可传入 `--base-url http://127.0.0.1:8082`。检查工具不依赖旧迁移报告，也不会修改数据库。`ViewerRegistryCheck.java` 用于检查观看人数的去重、离开与过期逻辑。

用户等级权限可通过 `python scripts/check-level-permissions.py` 检查，需要本机数据库配置。检查依据课程权限表：Lv0 可浏览、搜索、关注等；Lv1 可点赞、投币、收藏、转发、订阅、拉黑、举报和私信；Lv2 才可评论、回复、发弹幕、投稿、建合集和充电。系统自动创建的默认收藏夹和系统奖励收入不算用户主动行为。发现越权记录时检查命令返回非零状态。

该工具的 `--repair` 参数用于修复演示数据：先在被 Git 忽略的 `target/permission-repair/` 备份，将支持修复的越权行为重新分配给有权限的活跃演示账号，并验证等级、视频信息和互动记录总数。修复同时检查投币数量上限；不支持自动修复的越权类型会在写入前终止。普通检查不会修改数据。

## 本地开发记录

- zimr654：课程项目本地开发与功能测试
