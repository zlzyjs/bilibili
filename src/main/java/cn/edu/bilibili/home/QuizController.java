package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.List;
import java.util.Properties;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/quiz")
class QuizController {
    static final int POINTS = 5;
    static final int PASS_SCORE = 60;

    record Question(int id, String text, List<String> options, int answer) {}
    record AnswerInput(Integer questionId, Integer option) {}
    record GradeInput(List<AnswerInput> answers, Boolean finish) {}
    record PublicQuestion(int id, String text, List<String> options) {}
    record QuizView(String uid, String level, boolean passed, int total, int points, int passScore, Integer lastScore, List<PublicQuestion> questions) {}
    record GradeView(int score, boolean finished, boolean passed, boolean upgraded, String uid) {}

    private final AuthController auth;
    private final JdbcClient jdbc;

    QuizController(AuthController auth, JdbcClient jdbc) {
        this.auth = auth;
        this.jdbc = jdbc;
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<java.util.Map<String, String>> error(ResponseStatusException failure) {
        return ResponseEntity.status(failure.getStatusCode())
                .body(java.util.Map.of("message", java.util.Objects.requireNonNullElse(failure.getReason(), "操作失败")));
    }

    @GetMapping("/questions")
    QuizView questions(HttpServletRequest request) {
        AuthController.Member member = member(request, false);
        boolean passed = !"Lv0".equalsIgnoreCase(member.level());
        List<PublicQuestion> list = QUESTIONS.stream().map(q -> new PublicQuestion(q.id(), q.text(), q.options())).toList();
        return new QuizView(member.uid(), member.level(), passed, QUESTIONS.size(), POINTS, PASS_SCORE, readLastScore(member.uid()), list);
    }

    @PostMapping("/grade")
    @Transactional
    GradeView grade(@RequestBody(required = false) GradeInput input, HttpServletRequest request) {
        AuthController.Member member = member(request, true);
        List<AnswerInput> answers = input == null ? null : input.answers();
        if (answers == null || answers.isEmpty() || answers.size() > QUESTIONS.size()) throw bad("请完成答题后再提交");
        Set<Integer> seen = new HashSet<>();
        int score = 0;
        for (AnswerInput answer : answers) {
            if (answer == null || answer.questionId() == null || answer.option() == null) throw bad("答题数据无效");
            int questionId = answer.questionId();
            if (questionId < 1 || questionId > QUESTIONS.size()) throw bad("题目不存在，请刷新页面后重试");
            if (!seen.add(questionId)) throw bad("答题数据重复，请刷新页面后重试");
            Question question = QUESTIONS.get(questionId - 1);
            int option = answer.option();
            if (option < 0 || option >= question.options().size()) throw bad("答题选项无效");
            if (option == question.answer()) score += POINTS;
        }
        boolean finished = answers.size() == QUESTIONS.size() || Boolean.TRUE.equals(input.finish());
        boolean passed = finished && score >= PASS_SCORE;
        boolean upgraded = false;
        if (passed) {
            saveLastScore(member.uid(), score);
            Long lv1 = jdbc.sql("SELECT LevelID FROM userleveltable WHERE LevelName='Lv1'")
                    .query(Long.class).optional().orElse(null);
            if (lv1 != null) {
                int changed = jdbc.sql("""
                        UPDATE usertable u JOIN userleveltable l USING(LevelID)
                        SET u.LevelID=:level
                        WHERE u.UID=CAST(:uid AS UNSIGNED) AND u.AccountStatus='active' AND l.LevelName='Lv0'
                        """).param("level", lv1).param("uid", member.uid()).update();
                if (changed > 0) {
                    upgraded = true;
                    jdbc.sql("""
                            INSERT INTO systemnotificationtable(ReceiverUID,NotificationContent)
                            VALUES(CAST(:uid AS UNSIGNED),'转正成功，已解锁点赞、投币、收藏、私信等Lv1权益。')
                            """).param("uid", member.uid()).update();
                }
            }
        }
        return new GradeView(score, finished, passed, upgraded, member.uid());
    }

    private AuthController.Member member(HttpServletRequest request, boolean write) {
        AuthController.Member member = auth.currentMember(request);
        if (member == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        if (write && !auth.validCsrf(request)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "页面会话已失效，请重试");
        return member;
    }

    private static ResponseStatusException bad(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    private static final Path SCORE_FILE = Path.of(".local", "quiz-scores.properties");

    private static Integer readLastScore(String uid) {
        try {
            if (!Files.exists(SCORE_FILE)) return null;
            Properties scores = new Properties();
            try (InputStream in = Files.newInputStream(SCORE_FILE)) {
                scores.load(in);
            }
            String value = scores.getProperty(uid);
            return value == null ? null : Integer.valueOf(value);
        } catch (Exception ignored) {
            return null;
        }
    }

    private static synchronized void saveLastScore(String uid, int score) {
        try {
            Files.createDirectories(SCORE_FILE.getParent());
            Properties scores = new Properties();
            if (Files.exists(SCORE_FILE)) {
                try (InputStream in = Files.newInputStream(SCORE_FILE)) {
                    scores.load(in);
                }
            }
            scores.setProperty(uid, String.valueOf(score));
            try (OutputStream out = Files.newOutputStream(SCORE_FILE)) {
                scores.store(out, "quiz last scores");
            }
        } catch (Exception ignored) {
        }
    }

    private static final List<Question> QUESTIONS = List.of(
            new Question(1, "在B站社交环境下，看到“引战内容”（如挑拨不同作品粉丝对立、地域攻击、贬低他人喜好等）时，正确的做法是？",
                    List.of("加入对喷，捍卫立场", "举报该内容", "拉帮结派刷屏反击", "转发扩散"), 1),
            new Question(2, "在视频里刷屏属于以下哪种弹幕？",
                    List.of("情怀弹幕", "弹幕吐槽", "违规弹幕", "文明弹幕"), 2),
            new Question(3, "在B站搬运其他人的原创视频，怎么样做才对？",
                    List.of("反问我不搬你们看什么？", "在备注中写明转载来源即可", "事先取得原创视频作者的许可", "标注“我已侵权”即可"), 2),
            new Question(4, "当观看过程中发现有弹幕恶意黑自己喜欢的角色时，应该？",
                    List.of("一拳打穿屏幕", "举报该弹幕", "一起串起", "原神牛啊"), 1),
            new Question(5, "在发送弹幕时添加自己的ID和署名，这种弹幕属于？",
                    List.of("求勾搭的弹幕", "剧透弹幕", "影响观看的违规弹幕", "值得学习的弹幕"), 2),
            new Question(6, "下面哪条弹幕属于地域攻击？",
                    List.of("连我爸都没打过我", "陈睿，你（）什么时候（）啊", "某某地方的都是坏人", "貌似来自一个很寒冷的地方"), 2),
            new Question(7, "看到某系列视频更新了，以下哪种弹幕适合发送？",
                    List.of("死太监", "我有下一集，私", "文明吐槽", "高产似母猪"), 2),
            new Question(8, "以下哪一条符合弹幕礼仪？",
                    List.of("剧透弹幕", "合适的吐槽弹幕", "引战", "虚假宣传"), 1),
            new Question(9, "如何举报弹幕？",
                    List.of("鼠标右键", "拨打110", "复制粘贴", "对着屏幕大喊“举报”"), 0),
            new Question(10, "引战弹幕会造成什么影响？",
                    List.of("视频大火", "影响大家的观看体验", "增加弹幕量", "众宾欢也"), 1),
            new Question(11, "太阳系中体积和质量最大的行星是？",
                    List.of("地球", "土星", "木星", "海王星"), 2),
            new Question(12, "计算机存储中，1KB 等于多少字节（Byte）？",
                    List.of("100", "512", "1", "1024"), 3),
            new Question(13, "被称为我国“国球”的体育运动是？",
                    List.of("羽毛球", "乒乓球", "排球", "足球"), 1),
            new Question(14, "经典川菜“麻婆豆腐”的主要风味特点是？",
                    List.of("酸甜", "麻辣", "咸鲜", "清淡"), 1),
            new Question(15, "开放世界游戏《原神》的开发商是？",
                    List.of("腾讯", "网易", "米哈游", "苏州大学"), 2),
            new Question(16, "我国国歌《义勇军进行曲》的曲作者是？",
                    List.of("王艳兵", "聂耳", "贺绿汀", "刘炽"), 1),
            new Question(17, "现代奥林匹克运动会原则上每几年举办一届？",
                    List.of("1年", "3年", "4年", "5年"), 2),
            new Question(18, "“桂林山水甲天下”，桂林位于哪个省级行政区？",
                    List.of("巴黎", "广西壮族自治区", "湖南省", "加利福尼亚"), 1),
            new Question(19, "日本动画《名侦探柯南》中，江户川柯南的真实身份是？",
                    List.of("胖虎", "工藤新一", "怪盗基德", "毛利小五郎"), 1),
            new Question(20, "国产科幻电影《流浪地球》的导演是？",
                    List.of("冷锋", "何晨光", "郭帆", "吴京"), 2)
    );
}
