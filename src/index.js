/**
 * katex-safe-markdown
 *
 * Markdown 解析器会破坏 LaTeX：`_` 变斜体、`*` 变强调、相邻的 `$` 跨句错配。
 * 本库先把公式从文本中摘出并换成占位符，等 Markdown 解析完再原样交还 KaTeX。
 *
 * 行内公式采用手写扫描器而非正则配对，规则对齐 GitHub / KaTeX 约定：
 *   - 起始 `$` 后紧跟空白 → 视为普通字符，不是定界符
 *   - 结束 `$` 前是空白   → 视为普通字符
 *   - 内容不得跨行、不得为空
 *   - 前置反斜杠 `\$` 转义不生效
 * 因此 "$5 和 $10"、落单的 `$` 都不会吞掉后面的真公式。
 */

const PLACEHOLDER = (i) => `@@KATEX_${i}@@`;
const FENCE_TOKEN = (i) => `@@KSM_FENCE_${i}@@`;
const CODE_TOKEN = (i) => `@@KSM_CODE_${i}@@`;
const PH_RE = /@@KATEX_(\d+)@@/g;

const CJK_RE = /[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/;
const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

/**
 * 抽取公式。不依赖 marked / katex，可单独使用与测试。
 * @param {string} src Markdown 源码
 * @param {object} [opts]
 * @param {boolean} [opts.dollar=true]          处理 $...$ 与 $$...$$
 * @param {boolean} [opts.brackets=true]        处理 \(...\) 与 \[...\]
 * @param {boolean} [opts.protectCode=true]     跳过代码块与行内代码
 * @param {boolean} [opts.cjkGuard=true]        行内公式含中文且无 LaTeX 命令时判为误配
 * @returns {{ text: string, blocks: Array<{tex:string, display:boolean}> }} blocks 按原文顺序
 */
export function extractMath(src, opts = {}) {
  const o = {
    dollar: true, brackets: true, protectCode: true,
    cjkGuard: true, ...opts,
  };
  const found = []; // { tex, display, pos }
  let text = String(src ?? '');

  const accept = (tex, display, pos) => {
    const t = String(tex).trim();
    if (!t) return false;
    if (o.cjkGuard && !display && CJK_RE.test(t) && !t.includes('\\')) return false;
    found.push({ tex: t, display, pos });
    return true;
  };

  // 1) 保护代码
  const fences = [], inlines = [];
  if (o.protectCode) {
    text = text.replace(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g, (m) => {
      fences.push(m); return FENCE_TOKEN(fences.length - 1);
    });
    text = text.replace(/(`+)([^`\n]|[^`\n][\s\S]*?[^`\n])\1(?!`)/g, (m) => {
      inlines.push(m); return CODE_TOKEN(inlines.length - 1);
    });
  }

  // 2) 块级与 \[ \]（无歧义，用正则）
  if (o.dollar) {
    text = text.replace(/\$\$([\s\S]+?)\$\$/g, (m, tex, pos) =>
      accept(tex, true, pos) ? PLACEHOLDER(found.length - 1) : m);
  }
  if (o.brackets) {
    text = text.replace(/\\\[([\s\S]+?)\\\]/g, (m, tex, pos) =>
      accept(tex, true, pos) ? PLACEHOLDER(found.length - 1) : m);
  }

  // 3) 行内 \( \)
  if (o.brackets) {
    text = text.replace(/\\\(([\s\S]+?)\\\)/g, (m, tex, pos) =>
      accept(tex, false, pos) ? PLACEHOLDER(found.length - 1) : m);
  }

  // 4) 行内 $...$ —— 手写扫描器
  if (o.dollar) {
    let out = '';
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch !== '$' || text[i - 1] === '\\') { out += ch; i++; continue; }

      const start = i + 1;
      if (start >= text.length || isSpace(text[start])) { out += '$'; i++; continue; }

      let k = start, closed = -1;
      while (k < text.length) {
        const c = text[k];
        if (c === '\n') break;
        if (c === '$' && text[k - 1] !== '\\' && !isSpace(text[k - 1])) { closed = k; break; }
        k++;
      }
      if (closed === -1) { out += '$'; i++; continue; }

      const tex = text.slice(start, closed);
      const pos = i;
      i = closed + 1;
      if (accept(tex, false, pos)) out += PLACEHOLDER(found.length - 1);
      else { out += '$' + tex + '$'; }
    }
    text = out;
  }

  // 5) blocks 按原文位置排序；占位符按出现次序重编号，使编号与排序后的下标一致
  found.sort((a, b) => a.pos - b.pos);
  const blocks = found.map(({ tex, display }) => ({ tex, display }));
  let seq = -1;
  text = text.replace(PH_RE, () => PLACEHOLDER(++seq));

  // 6) 还原代码
  if (o.protectCode) {
    text = text.replace(/@@KSM_CODE_(\d+)@@/g, (_, i) => inlines[+i]);
    text = text.replace(/@@KSM_FENCE_(\d+)@@/g, (_, i) => fences[+i]);
  }
  return { text, blocks };
}

/**
 * 把占位符替换为 KaTeX 渲染结果。
 * @param {string} html 已解析的 HTML
 * @param {Array} blocks extractMath 返回的 blocks
 * @param {object} [katex] KaTeX 模块（需有 renderToString）
 * @param {object} [opts]
 * @param {object} [opts.katexOptions] 透传给 katex.renderToString
 * @param {(err:Error, block:object)=>string} [opts.onError] 失败兜底
 */
export function restoreMath(html, blocks, katex, opts = {}) {
  const kOpts = { throwOnError: false, strict: false, ...(opts.katexOptions || {}) };
  const fallback = opts.onError || ((err, b) =>
    `<code class="katex-fallback">${escapeHtml(b.tex)}</code>`);
  return String(html).replace(PH_RE, (_, i) => {
    const b = blocks[+i];
    if (!b) return '';
    if (!katex || typeof katex.renderToString !== 'function') return escapeHtml(b.tex);
    try {
      return katex.renderToString(b.tex, { ...kOpts, displayMode: b.display });
    } catch (err) {
      return fallback(err, b);
    }
  });
}

/**
 * 一步到位：抽取 -> Markdown 解析 -> 公式还原。
 * @param {string} src
 * @param {object} deps
 * @param {object} deps.marked 带 parse 方法的 Markdown 解析器
 * @param {object} [deps.katex] 带 renderToString 的 KaTeX 模块
 * @param {object} [deps.options] { extract, marked, katexOptions, onError }
 */
export function katexSafeMarkdown(src, deps = {}) {
  const { marked, katex, options = {} } = deps;
  const { text, blocks } = extractMath(src, options.extract);
  if (!marked || typeof marked.parse !== 'function') {
    throw new TypeError('katexSafeMarkdown: 需要传入带 parse 方法的 Markdown 解析器');
  }
  const html = marked.parse(text, { gfm: true, ...(options.marked || {}) });
  return restoreMath(html, blocks, katex, options);
}

/** 只抽取，供统计 / 校验场景 */
export function listMath(src, opts) {
  return extractMath(src, opts).blocks;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export const version = '0.1.0';
