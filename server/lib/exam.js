// 试卷类 docx 的切题器：按「卷 → 大题 → 小题 → 选项」切，答案从答案区回收
// 只依赖文本行，不认识 Word 样式；目标是「题号 + 选项字母 + 【n】答案」这类常见卷面
import crypto from 'node:crypto';

const PAPER_BY_ORDINAL = { 一: 'A', 二: 'B', 三: 'C', 四: 'D' };
const SECTION_TYPES = [
  { re: /多项选择/, type: 'multiple' },
  { re: /单项选择|选择题/, type: 'single' },
  { re: /填空/, type: 'fill' },
  { re: /判断/, type: 'judge' },
  { re: /简答|问答|论述|综合|计算|关系代数|SQL|E-R|ER\s*图|事务|恢复|范式|设计/, type: 'essay' },
];

function typeOfSection(title) {
  for (const s of SECTION_TYPES) if (s.re.test(title)) return s.type;
  return null;
}

function hashId(s) {
  return crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);
}

/** 大题归并键：同一卷里「一、二、三」的序号是稳定的，标题措辞可能不同（答案区常省略说明） */
function sectionKey(title) {
  const m = String(title || '').match(/^([一二三四五六七八九十]+)、/);
  return m ? m[1] : String(title || '').replace(/\s+/g, '');
}

function normalizeJudge(v) {
  const t = String(v || '').trim().replace(/^[。.\s]+/, '');
  if (/^(√|对|正确|T|true)/i.test(t)) return 'T';
  if (/^(×|错|错误|F|false)/i.test(t)) return 'F';
  return '';
}

/** 答案区 → Map(大题标题 → {type, choiceAnswers, items:Map(n → {answer, explain})}) */
function parseAnswerRegion(lines) {
  const sections = new Map();
  let cur = null;
  let pending = null;

  const ensure = (title) => {
    const key = sectionKey(title);
    if (!sections.has(key)) {
      sections.set(key, { title, type: typeOfSection(title), choiceAnswers: [], items: new Map() });
    }
    return sections.get(key);
  };

  const flush = () => {
    if (!pending || !cur) { pending = null; return; }
    const text = pending.lines.join('\n').trim();
    if (!text) { pending = null; return; }
    let body = text;
    let explain = '';
    const scoreIdx = body.search(/\n(?:【?评分(?:要点)?】?[：:]|【?评分(?:要点)?】?)/);
    if (scoreIdx >= 0) {
      explain = body.slice(scoreIdx + 1).trim();
      body = body.slice(0, scoreIdx).trim();
    }
    body = body.replace(/^参考答案[：:]\s*/, '').replace(/^答[：:]\s*/, '');
    let answer = body;

    if (cur.type === 'judge') {
      answer = normalizeJudge(body.slice(0, 3)) || body;
      const rest = body.replace(/^(√|×|对|错|正确|错误)[。.、\s]*/, '');
      if (rest && rest !== body) explain = rest + (explain ? '\n' + explain : '');
    } else if (cur.type === 'single' || cur.type === 'multiple') {
      const m = body.match(/^([A-H](?:\s*[,，、]?\s*[A-H])*)/);
      answer = m ? m[1].replace(/[^A-H]/g, '').split('') : [];
      if (m && body.length > m[0].length) {
        explain = body.slice(m[0].length).replace(/^[。.、]\s*/, '') + (explain ? '\n' + explain : '');
      }
    } else if (cur.type === 'fill') {
      answer = body.replace(/[。.]$/, '');
    }

    cur.items.set(pending.n, { answer, explain, raw: text });
    pending = null;
  };

  for (const line of lines) {
    const sec = line.match(/^([一二三四五六七八九十]+)、\s*(.+)$/);
    if (sec) {
      flush();
      cur = ensure(line);
      continue;
    }
    if (/^【?评分(?:要点)?】?/.test(line) && !/^【\d/.test(line)) {
      if (pending) pending.lines.push(line);
      else if (cur && cur.items.size) {
        const last = [...cur.items.values()].pop();
        last.explain = (last.explain ? last.explain + '\n' : '') + line;
      }
      continue;
    }
    const item = line.match(/^【(?:第\s*)?(\d+)\s*题?(?:（(\d+)）)?】\s*(.*)$/) ||
                 line.match(/^【（(\d+)）】\s*(.*)$/);
    if (item) {
      flush();
      const n = Number(item[1] || item[2] || 0);
      const rest = item[item.length - 1] || '';
      pending = { n, lines: [rest] };
      continue;
    }
    if (pending) pending.lines.push(line);
  }
  flush();

  // 选择题答案表：定位「答案」行，后面连续的单字母即 1..N
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== '答案') continue;
    const letters = [];
    for (let j = i + 1; j < lines.length; j++) {
      const t = lines[j].trim();
      if (/^[A-H]$/.test(t)) letters.push(t);
      else break;
    }
    if (!letters.length) continue;
    let title = null;
    for (let j = i; j >= 0; j--) {
      if (/^[一二三四五六七八九十]+、/.test(lines[j])) { title = lines[j]; break; }
    }
    if (!title) continue;
    const s = ensure(title);
    if (!s.choiceAnswers.length) s.choiceAnswers = letters;
  }

  return sections;
}

/** 题目区 → 题目块（尚未挂答案） */
function splitQuestions(lines, paper) {
  const out = [];
  let curSection = null;
  let q = null;

  const close = () => {
    if (!q) return;
    q.stem = q.stemLines.join('\n').trim();
    delete q.stemLines;
    if (q.stem) out.push(q);
    q = null;
  };

  for (const line of lines) {
    const sec = line.match(/^([一二三四五六七八九十]+)、\s*(.+)$/);
    if (sec) {
      close();
      const type = typeOfSection(line);
      curSection = type ? { title: line, type } : null;
      continue;
    }
    if (!curSection) continue;

    const qi = line.match(/^(\d{1,3})[．.、]\s*(.+)$/);
    if (qi) {
      close();
      q = { paper, section: curSection, num: Number(qi[1]), stemLines: [qi[2]], options: [] };
      continue;
    }
    if (!q) continue;

    const op = line.match(/^([A-H])[．.、]\s*(.*)$/);
    if (op) {
      q.options.push({ k: op[1], t: op[2].trim() });
      continue;
    }
    q.stemLines.push(line);
  }
  close();
  return out;
}

export function parseExam(lines, opts = {}) {
  const title = String(opts.title || '未命名题库').replace(/\.docx?$/i, '');
  const sourceName = opts.sourceName || title;

  const answerStarts = [];
  lines.forEach((l, i) => {
    const m = l.match(/^([ABCD])\s*卷参考答案/);
    if (m) answerStarts.push({ paper: m[1], index: i });
  });

  const paperMarkers = [];
  lines.forEach((l, i) => {
    const m = l.match(/^第([一二三四五六七八九十])卷/);
    if (m) paperMarkers.push({ paper: PAPER_BY_ORDINAL[m[1]], index: i });
  });

  const answersByPaper = new Map();
  const questions = [];
  const sections = [];

  if (!answerStarts.length) {
    questions.push(...splitQuestions(lines, 'A'));
  } else {
    for (let k = 0; k < answerStarts.length; k++) {
      const a = answerStarts[k];
      const qStart = (paperMarkers.find((p) => p.paper === a.paper) || { index: 0 }).index;
      const nextMarker = k + 1 < answerStarts.length
        ? (paperMarkers.find((p) => p.paper === answerStarts[k + 1].paper) || { index: lines.length }).index
        : lines.length;
      const qLines = lines.slice(qStart + 1, a.index);
      const aLines = lines.slice(a.index + 1, nextMarker);
      const qs = splitQuestions(qLines, a.paper);
      questions.push(...qs);
      sections.push(...qs.map((q) => q.section.title));
      answersByPaper.set(a.paper, parseAnswerRegion(aLines));
    }
  }

  const warnings = [];
  const topics = [];
  const topicIds = new Map();
  const stemSeen = new Map();
  const out = [];

  const ensureTopic = (paper, secTitle) => {
    const key = paper + '|' + secTitle;
    if (!topicIds.has(key)) {
      const id = 't_' + paper + '_' + hashId(secTitle).slice(0, 6);
      topicIds.set(key, id);
      topics.push({
        id,
        title: `${paper}卷 · ${secTitle.replace(/^[一二三四五六七八九十]+、\s*/, '')}`,
        parent: 't_' + paper,
        order: topics.length + 1,
      });
    }
    return topicIds.get(key);
  };

  for (const q of questions) {
    const secKey = sectionKey(q.section.title);
    const ans = answersByPaper.get(q.paper);
    const ansSec = ans && ans.get(secKey);
    const item = ansSec && ansSec.items.get(q.num);

    let answer = [];
    let explain = '';

    if (q.section.type === 'single' || q.section.type === 'multiple') {
      const letters = ansSec && ansSec.choiceAnswers.length ? ansSec.choiceAnswers : [];
      if (letters[q.num - 1]) answer = [letters[q.num - 1]];
      else if (item && Array.isArray(item.answer)) answer = item.answer;
      if (item && item.explain) explain = item.explain;
    } else if (q.section.type === 'judge') {
      answer = item && item.answer ? [normalizeJudge(item.answer)].filter(Boolean) : [];
      explain = (item && item.explain) || '';
    } else if (q.section.type === 'fill') {
      answer = item && item.answer ? String(item.answer).split(/[；;]/).filter(Boolean) : [];
      explain = (item && item.explain) || '';
    } else {
      answer = item && item.answer ? [String(item.answer)] : [];
      explain = (item && item.explain) || '';
    }

    if (!answer.length && q.section.type !== 'essay') {
      warnings.push({ kind: 'missing_answer', paper: q.paper, num: q.num, section: q.section.title, stem: q.stem.slice(0, 40) });
    }
    if ((q.section.type === 'single' || q.section.type === 'multiple') && q.options.length < 2) {
      warnings.push({ kind: 'bad_options', paper: q.paper, num: q.num, section: q.section.title, stem: q.stem.slice(0, 40) });
    }
    if (q.section.type === 'single' && q.options.length && answer.length && !q.options.some((o) => o.k === answer[0])) {
      warnings.push({ kind: 'answer_not_in_options', paper: q.paper, num: q.num, answer: answer.join('') });
    }

    const norm = q.stem.replace(/\s+/g, '').replace(/[（(]\s*[)）]/g, '');
    if (norm) {
      if (stemSeen.has(norm)) warnings.push({ kind: 'duplicate', paper: q.paper, num: q.num, dupOf: stemSeen.get(norm) });
      else stemSeen.set(norm, `${q.paper}-${q.num}`);
    }

    out.push({
      id: 'q_' + hashId(`${title}|${q.paper}|${q.section.title}|${q.num}|${q.stem}`).slice(0, 10),
      type: q.section.type,
      topic: ensureTopic(q.paper, q.section.title),
      tags: [q.paper + '卷'],
      difficulty: 2,
      stem: q.stem,
      options: q.section.type === 'single' || q.section.type === 'multiple' ? q.options : [],
      answer: answer,
      explain,
      maxScore: q.section.type === 'essay' ? (opts.essayScore || 5) : undefined,
      source: `${sourceName} · ${q.paper}卷`,
      num: q.num,
    });
  }

  for (const p of [...new Set(out.map((q) => q.tags[0].replace('卷', '')))]) {
    topics.unshift({ id: 't_' + p, title: p + ' 卷', parent: null, order: 0 });
  }

  return {
    schema: 'qbank/1',
    id: 'bank_' + hashId(title).slice(0, 8),
    title,
    subject: '',
    ownerId: 'u1',
    version: 1,
    updatedAt: new Date().toISOString(),
    topics,
    questions: out,
    report: {
      total: out.length,
      byType: out.reduce((a, q) => (a[q.type] = (a[q.type] || 0) + 1, a), {}),
      warnings,
      sections: [...new Set(sections)],
    },
  };
}

export { parseAnswerRegion, splitQuestions };
export default { parseExam };
