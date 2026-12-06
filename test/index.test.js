import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marked } from 'marked';
import katex from 'katex';
import { extractMath, restoreMath, katexSafeMarkdown, listMath } from '../src/index.js';

const dollars = (h) => (h.replace(/<[^>]+>/g, ' ').match(/\$/g) || []).length;

test('核心回归：下标不被 Markdown 变成斜体', () => {
  const html = katexSafeMarkdown('求 $f_{\\max}$ 的最大值', { marked, katex });
  assert.doesNotMatch(html, /<em>/, '_ 被 Markdown 当成斜体了');
  assert.match(html, /class="katex"/);
  assert.equal(dollars(html), 0, '不应残留 $');
});

test('核心回归：相邻多个 $ 不跨句错配', () => {
  const src = '参考答案：(1) $3\\sqrt3$；(2) 证明见下；(3) $3\\sqrt3$。';
  const { blocks } = extractMath(src);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].tex, '3\\sqrt3');
  assert.equal(blocks[1].tex, '3\\sqrt3');
  for (const b of blocks) assert.ok(!b.tex.includes('$'));
});

test('核心回归：连续三个公式各自独立', () => {
  const { blocks } = extractMath('当 $f\'(x)>0$、$x\\in\\left(0,\\dfrac{\\pi}{6}\\right)$ 时 $f$ 递增');
  assert.equal(blocks.length, 3);
  assert.equal(blocks[2].tex, 'f');
});

test('块级 $$ 支持多行', () => {
  const src = '$$\n\\begin{array}{r}\nf\'(x) = 10\\cos 3x \\cdot \\sin 2x\n\\end{array}\n$$';
  const { blocks } = extractMath(src);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].display, true);
  const html = katexSafeMarkdown(src, { marked, katex });
  assert.match(html, /katex-display/);
  assert.equal(dollars(html), 0);
});

test('\\[ \\] 与 \\( \\) 两种定界符', () => {
  const { blocks } = extractMath('甲 \\[a+b\\] 乙 \\(c+d\\) 丙');
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].display, true);
  assert.equal(blocks[1].display, false);
});

test('围栏代码块里的 $ 不当公式', () => {
  const src = '```sh\n$ echo $HOME\n```\n\n真公式 $x^2$';
  const { blocks } = extractMath(src);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].tex, 'x^2');
  const html = katexSafeMarkdown(src, { marked, katex });
  assert.match(html, /\$HOME/);
});

test('行内代码里的 $ 不当公式', () => {
  const { blocks } = extractMath('用 `$price` 变量，以及 $y^2$');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].tex, 'y^2');
});

test('纯金额不当公式（靠空格规则，不靠数字黑名单）', () => {
  const { blocks } = extractMath('售价 $5 与 $10 两种');
  assert.equal(blocks.length, 0);
});

test('回归：纯数字公式必须照常抽取（$1$ $5$ $3,2$）', () => {
  const { blocks } = extractMath('先升到 $1$（$x=\\dfrac{\\pi}{10}$），指数 $3,2$ 之和是 $5$，取 $0$');
  assert.equal(blocks.length, 5);
  assert.deepEqual(blocks.map((b) => b.tex), ['1', 'x=\\dfrac{\\pi}{10}', '3,2', '5', '0']);
});

test('中文误配防护：含中文但无 LaTeX 命令时不抽取', () => {
  const { blocks } = extractMath('花 $5 和 $10 元，找 中文 回来');
  assert.equal(blocks.length, 0);
});

test('中文防护不误伤：\\text{} 里的中文照常抽取', () => {
  const { blocks } = extractMath('记 $\\text{某系数}$ 为常数');
  assert.equal(blocks.length, 1);
  assert.match(blocks[0].tex, /\\text\{某系数\}/);
});

test('转义 \\$ 不作为定界符', () => {
  const { blocks } = extractMath('美元符号 \\$ 与公式 $a^2$');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].tex, 'a^2');
});

test('未闭合的 $ 原样保留，不吞后文', () => {
  const { blocks } = extractMath('这里有落单的 $ 符号，后面 $b^2$ 才是公式');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].tex, 'b^2');
});

test('listMath 只返回公式清单', () => {
  const list = listMath('$a$ 和 $$b$$');
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((x) => x.display), [false, true]);
});

test('无 katex 时降级为纯文本，不抛异常', () => {
  const { text, blocks } = extractMath('$E=mc^2$');
  const html = restoreMath('<p>' + text + '</p>', blocks, undefined);
  assert.match(html, /E=mc\^2/);
  assert.doesNotMatch(html, /@@KATEX/);
});

test('KaTeX 解析失败走 onError 兜底', () => {
  let called = 0;
  const html = katexSafeMarkdown('$\\badcommand{x}$', {
    marked,
    katex: {
      renderToString: () => { throw new Error('boom'); },
    },
    options: { onError: () => { called++; return '<i>ERR</i>'; } },
  });
  assert.equal(called, 1);
  assert.match(html, /ERR/);
});

test('表格中的公式正常渲染', () => {
  const src = '| x | f(x) |\n| --- | --- |\n| $\\dfrac{\\pi}{6}$ | $3\\sqrt3$ |\n';
  const html = katexSafeMarkdown(src, { marked, katex });
  assert.match(html, /<table>/);
  assert.equal((html.match(/class="katex"/g) || []).length, 2);
  assert.equal(dollars(html), 0);
});

test('空输入与纯文本不报错', () => {
  assert.equal(katexSafeMarkdown('', { marked, katex }).trim(), '');
  const html = katexSafeMarkdown('没有公式的一段话', { marked, katex });
  assert.match(html, /没有公式/);
});
