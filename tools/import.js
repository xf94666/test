// 命令行试解析：node tools/import.js <docx 路径>
// 只打印统计和样例，不写库
import fs from 'node:fs';
import path from 'node:path';
import { docxToLines } from '../server/lib/docx.js';
import { parseExam } from '../server/lib/exam.js';

const file = process.argv[2];
if (!file) {
  console.error('用法：node tools/import.js <文件.docx>');
  process.exit(1);
}

const buf = fs.readFileSync(file);
const lines = docxToLines(buf);
const bank = parseExam(lines, { title: path.basename(file, path.extname(file)) });

console.log('行数:', lines.length);
console.log('题目:', bank.report.total, '题型:', JSON.stringify(bank.report.byType));
console.log('知识点:', bank.topics.length, '警告:', bank.report.warnings.length);
console.log('大题:', bank.report.sections);

const w = {};
for (const x of bank.report.warnings) w[x.kind] = (w[x.kind] || 0) + 1;
console.log('警告分布:', JSON.stringify(w));

for (const q of bank.questions.slice(0, 6)) {
  console.log('\n---', q.type, q.num, q.topic, '|', q.stem.slice(0, 60));
  if (q.options.length) console.log('  选项:', q.options.map((o) => o.k + '.' + o.t.slice(0, 20)).join(' | '));
  console.log('  答案:', JSON.stringify(q.answer), '解析:', (q.explain || '').slice(0, 50));
}
for (const q of bank.questions.filter((x) => x.type === 'essay').slice(0, 2)) {
  console.log('\n--- essay', q.num, q.stem.slice(0, 70));
  console.log('  答案:', (q.answer[0] || '(无)').slice(0, 120));
  console.log('  解析:', (q.explain || '').slice(0, 80));
}
console.log('\n警告样例:', bank.report.warnings.slice(0, 8));
