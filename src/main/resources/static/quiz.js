function initQuiz() {
  const root = el('quiz-page');
  let version = 0, activeUid = currentAccount?.uid || null, busy = false, settled = false;
  let uid = '', total = 20, points = 5, passScore = 60, lastScore = null;
  let questions = [], answers = [], index = 0, score = 0, passPromptShown = false;

  const panel = (className, title, text) => {
    const box = node('section', 'quiz-message ' + className);
    if (title) box.append(node('h1', '', title));
    if (text) box.append(node('p', '', text));
    return box;
  };

  function renderLogin() {
    const box = panel('quiz-login', '登录后参加转正答题', '完成 20 道转正答题，达到 60 分即可成为正式会员。');
    const button = node('button', 'quiz-main-button', '登录 / 注册');
    button.type = 'button';
    button.onclick = () => openLogin(button);
    box.append(button);
    root.replaceChildren(box);
  }

  function renderError(message) {
    const box = panel('quiz-error', '题目加载失败', message);
    const button = node('button', 'quiz-main-button', '重新加载');
    button.type = 'button';
    button.onclick = () => load();
    box.append(button);
    root.replaceChildren(box);
  }

  function renderLoading() {
    root.classList.remove('quiz-result');
    root.replaceChildren(panel('quiz-loading', '正在加载题目…'));
  }

  function closePassPrompt() {
    document.querySelector('.quiz-pass-mask')?.remove();
  }

  function showPassPrompt() {
    closePassPrompt();
    const mask = node('div', 'quiz-pass-mask');
    Object.assign(mask.style, {position: 'fixed', inset: '0', zIndex: '200', display: 'grid', placeItems: 'center', padding: '20px', background: 'rgba(2, 11, 38, .72)'});
    const box = node('section', 'quiz-pass-dialog');
    Object.assign(box.style, {width: 'min(420px, 100%)', padding: '28px 26px 24px', border: '2px solid #34bdf2', borderRadius: '12px', background: 'linear-gradient(160deg, rgba(23, 92, 183, .98), rgba(8, 36, 114, .99))', boxShadow: '0 16px 42px #020b26cc', textAlign: 'center'});
    const title = node('h2', '', '已达到及格线');
    Object.assign(title.style, {margin: '0 0 12px', color: '#fff', fontSize: '22px'});
    const text = node('p', '', '当前已经及格，可以不用继续答题直接转正；也可以选择继续答题。');
    Object.assign(text.style, {margin: '0', color: '#cfe2fa', fontSize: '14px', lineHeight: '1.7'});
    box.append(title, text);
    const actions = node('div', 'quiz-pass-actions');
    Object.assign(actions.style, {display: 'flex', justifyContent: 'center', gap: '14px', marginTop: '22px'});
    const keepGoing = node('button', 'quiz-pass-continue', '继续答题');
    keepGoing.type = 'button';
    Object.assign(keepGoing.style, {minWidth: '120px', height: '42px', padding: '0 20px', border: '1px solid #7fc9ff', borderRadius: '21px', background: 'rgba(15, 59, 135, .6)', color: '#dff4ff', font: 'inherit', fontSize: '15px', cursor: 'pointer'});
    keepGoing.onclick = closePassPrompt;
    const end = node('button', 'quiz-main-button', '结束答题');
    end.type = 'button';
    Object.assign(end.style, {minWidth: '140px', height: '42px', padding: '0 22px', border: '1px solid #8ee2ff', borderRadius: '21px', background: 'linear-gradient(180deg, #1d87f0, #0e55b6)', color: '#fff', font: 'inherit', fontSize: '15px', fontWeight: '600', cursor: 'pointer', boxShadow: '0 8px 22px #031b52'});
    end.onclick = () => {
      closePassPrompt();
      finishQuiz();
    };
    actions.append(keepGoing, end);
    box.append(actions);
    mask.append(box);
    document.body.append(mask);
  }

  function finishButton() {
    const finish = node('button', 'quiz-finish-btn', '结束答题');
    finish.type = 'button';
    Object.assign(finish.style, {position: 'static', right: 'auto', bottom: 'auto', display: 'block', width: '100%', height: '46px', marginTop: '14px', padding: '0 18px', border: '2px solid #7fc9ff', borderRadius: '10px', background: 'linear-gradient(180deg, #2d73dc, #164bac)', color: '#fff', font: 'inherit', fontSize: '16px', fontWeight: '500', letterSpacing: '2px', cursor: 'pointer', boxShadow: '0 8px 20px #020b2866'});
    finish.onclick = finishQuiz;
    return finish;
  }

  function renderQuestion() {
    root.classList.remove('quiz-result');
    const question = questions[index];
    const fullScore = total * points || 100;
    const stage = node('div', 'quiz-stage');
    const layout = node('div', 'quiz-layout');
    const main = node('section', 'quiz-question-panel');
    main.append(node('span', 'quiz-progress', `第 ${index + 1}/${total} 题`),
      node('h1', 'quiz-question-text', question.text));
    const options = node('div', 'quiz-options');
    question.options.forEach((text, i) => {
      const option = node('button', 'quiz-option');
      option.type = 'button';
      option.append(node('span', 'quiz-option-key', 'ABCD'[i] || String(i + 1)),
        node('span', 'quiz-option-text', text));
      option.onclick = () => choose(question.id, i, option);
      options.append(option);
    });
    main.append(options);

    const side = node('aside', 'quiz-side');
    const scorePanel = node('section', 'quiz-score-panel');
    const scoreHead = node('div', 'quiz-panel-head');
    const scoreValue = node('div', 'quiz-score-line');
    scoreValue.append(node('strong', 'quiz-score-now', String(score)),
      node('span', 'quiz-score-total', '/ ' + fullScore));
    scoreHead.append(node('h2', '', '当前得分'), scoreValue);
    const track = node('div', 'quiz-score-track');
    const bar = node('div', 'quiz-score-bar');
    const fill = node('div', 'quiz-score-fill');
    fill.style.width = Math.min(100, Math.max(0, score / fullScore * 100)) + '%';
    bar.append(fill);
    const mark = node('span', 'quiz-score-mark', passScore + '分');
    mark.style.left = passScore / fullScore * 100 + '%';
    track.append(bar, mark);
    scorePanel.append(scoreHead, track,
      node('p', 'quiz-score-hint', `满分${fullScore}分，达到${passScore}分即可转正哦~`));

    const rulePanel = node('section', 'quiz-rule-panel');
    rulePanel.append(node('h2', '', '规则说明'));
    const rules = node('ul', 'quiz-rule-list');
    [`共${total}题，每题${points}分，满分${fullScore}分，达到${passScore}分即可成为正式用户`,
      '成为正式用户后，即可解锁弹幕、评论、投币等特权'].forEach(text => rules.append(node('li', '', text)));
    rulePanel.append(rules);
    side.append(scorePanel, rulePanel);
    if (score >= passScore) side.append(finishButton());
    layout.append(main, side);
    stage.append(layout, node('span', 'quiz-mascot-tag', '小电视校长'));
    root.replaceChildren(stage);
  }

  function renderSuccess(finalScore) {
    closePassPrompt();
    root.classList.add('quiz-result');
    const stage = node('div', 'quiz-success-stage');
    const art = node('div', 'quiz-success-art');
    const hero = node('img', 'quiz-success-hero');
    hero.src = '/assets/quiz-success-hero.jpg';
    hero.alt = '';
    let shownScore = finalScore ?? lastScore;
    if (shownScore == null) {
      try { shownScore = Number(localStorage.getItem('quiz-score:' + (activeUid || ''))) || null; } catch {}
    }
    const scoreText = node('div', 'quiz-score-overlay');
    scoreText.append(shownScore == null ? '≥60' : String(shownScore), node('small', '', '分'));
    art.append(hero, scoreText);

    const success = node('section', 'quiz-success-panel');
    const seal = node('img', 'quiz-success-seal');
    seal.src = '/assets/quiz-seal.svg';
    seal.alt = '';
    success.append(seal,
      node('h1', 'quiz-success-title', '晋级大成功'),
      node('p', 'quiz-success-subtitle', '恭喜你成为哔哩哔哩正式用户'),
      node('div', 'quiz-success-divider', '获得以下特权'));
    const perks = node('div', 'quiz-perks');
    [['coin', '视频投币'], ['star', '收藏视频'], ['mail', '发送私信']].forEach(([symbol, text]) => {
      const perk = node('div', 'quiz-perk');
      const holder = node('div', 'quiz-perk-icon');
      holder.append(icon(symbol));
      perk.append(holder, node('span', '', text));
      perks.append(perk);
    });
    const more = node('div', 'quiz-perk quiz-perk-more');
    const moreIcon = node('div', 'quiz-perk-icon');
    moreIcon.append(node('span', 'quiz-perk-dots', '…'));
    more.append(moreIcon);
    perks.append(more);
    success.append(perks);
    const exit = link('/', '退出答题', 'quiz-exit-btn');
    exit.target = '_self';
    stage.append(art, success, exit);
    if (shownScore == null) {
      const retake = link('/quiz?retake=1', '重新答题记录真实分数', 'quiz-retake-link');
      retake.target = '_self';
      stage.append(retake);
    }
    root.replaceChildren(stage);
  }

  function renderFailure(finalScore) {
    closePassPrompt();
    root.classList.add('quiz-result');
    const stage = node('div', 'quiz-fail-stage');
    const box = node('section', 'quiz-fail-panel');
    box.append(node('span', 'quiz-fail-badge', '未通过'),
      node('h1', '', '很遗憾，未通过转正答题'),
      node('p', 'quiz-fail-score', `你的得分：${finalScore} 分`),
      node('p', 'quiz-fail-hint', `达到${passScore}分即可成为正式会员，再接再厉！`));
    const actions = node('div', 'quiz-fail-actions');
    const retry = node('button', 'quiz-main-button', '重新答题');
    retry.type = 'button';
    retry.onclick = () => {
      answers = [];
      index = 0;
      score = 0;
      settled = false;
      passPromptShown = false;
      renderQuestion();
    };
    const exit = link('/', '退出答题', 'quiz-quit-link');
    exit.target = '_self';
    actions.append(retry, exit);
    box.append(actions);
    stage.append(box);
    root.replaceChildren(stage);
  }

  async function choose(questionId, option, button) {
    if (busy || settled) return;
    busy = true;
    for (const item of root.querySelectorAll('.quiz-option')) item.disabled = true;
    button.classList.add('is-selected');
    const nextAnswers = answers.concat({questionId, option});
    try {
      const { token } = await authApi('csrf');
      const response = await fetch('/api/quiz/grade', {
        method: 'POST', cache: 'no-store',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': token},
        body: JSON.stringify({answers: nextAnswers})
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || '提交答案失败，请稍后重试');
      answers = nextAnswers;
      score = Number(result.score) || 0;
      uid = result.uid || uid;
      if (result.finished) {
        settled = true;
        if (result.passed) {
          lastScore = score;
          try { localStorage.setItem('quiz-score:' + (activeUid || ''), String(score)); } catch {}
          renderSuccess(score);
          if (result.upgraded) refreshAccount();
        } else {
          renderFailure(score);
        }
      } else {
        index++;
        renderQuestion();
        if (score >= passScore && !passPromptShown) {
          passPromptShown = true;
          showPassPrompt();
        }
      }
    } catch (error) {
      accountNotice(error.message || '提交答案失败，请稍后重试');
      for (const item of root.querySelectorAll('.quiz-option')) item.disabled = false;
      button.classList.remove('is-selected');
    } finally {
      busy = false;
    }
  }

  async function finishQuiz() {
    if (busy || settled || !answers.length) return;
    busy = true;
    for (const item of root.querySelectorAll('.quiz-option')) item.disabled = true;
    try {
      const { token } = await authApi('csrf');
      const response = await fetch('/api/quiz/grade', {
        method: 'POST', cache: 'no-store',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': token},
        body: JSON.stringify({answers, finish: true})
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || '提交答案失败，请稍后重试');
      uid = result.uid || uid;
      score = Number(result.score) || score;
      if (result.finished) {
        settled = true;
        if (result.passed) {
          lastScore = score;
          try { localStorage.setItem('quiz-score:' + (activeUid || ''), String(score)); } catch {}
          renderSuccess(score);
          if (result.upgraded) refreshAccount();
        } else {
          renderFailure(score);
        }
      }
    } catch (error) {
      accountNotice(error.message || '提交答案失败，请稍后重试');
      for (const item of root.querySelectorAll('.quiz-option')) item.disabled = false;
    } finally {
      busy = false;
    }
  }

  async function load() {
    closePassPrompt();
    const current = ++version;
    const retake = new URLSearchParams(location.search).get('retake') === '1';
    if (retake) history.replaceState(null, '', '/quiz');
    renderLoading();
    try {
      const response = await fetch('/api/quiz/questions', {cache: 'no-store'});
      if (current !== version) return;
      if (response.status === 401) {
        renderLogin();
        return;
      }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || '题目加载失败，请稍后重试');
      if (current !== version) return;
      questions = result.questions || [];
      total = result.total || questions.length;
      points = result.points || 5;
      passScore = result.passScore || 60;
      lastScore = result.lastScore == null ? null : Number(result.lastScore);
      uid = result.uid || '';
      activeUid = uid || activeUid;
      answers = [];
      index = 0;
      score = 0;
      settled = false;
      passPromptShown = false;
      if (result.passed && !retake) renderSuccess(null);
      else if (!questions.length) renderError('暂无可用题目');
      else renderQuestion();
    } catch (error) {
      if (current === version) renderError(error.message || '题目加载失败，请稍后重试');
    }
  }

  window.addEventListener('accountchange', event => {
    const nextUid = event.detail?.uid || null;
    if (nextUid === activeUid) return;
    activeUid = nextUid;
    load();
  });
  load();
}
