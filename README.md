# katex-safe-markdown

在 Markdown 里安全渲染 LaTeX —— **先把公式摘出来，再让 Markdown 解析**。

`_` 不会变成斜体，`*` 不会变成强调，相邻公式的 `$` 不会跨句错配。零依赖核心，marked / KaTeX 由你注入。

## 为什么需要它

Markdown 解析器和 LaTeX 抢同一批字符：`_` `*` `\` `{}` `[]`。常见后果是 `$f_{\max}$` 渲染成 `f<em>{</em>max}`。

主流做法（`marked-katex-extension`、`rehype-katex`）把公式交给解析器的扩展去识别，但在**中文技术文档**里会失效：中文正文里 `$` 密度高、句子短，扩展会把**上一个公式的结束 `$` 和下一个公式的开始 `$` 配成一对**，于是整段中文被当成公式吞掉。

实测样本 —— 5 篇真实高考/强基数学物理化学生文档，共 926 个公式：

| 渲染器 | 成功渲染 | 解析错误 | 残留未渲染 `$` |
| --- | --- | --- | --- |
| **katex-safe-markdown** | **926/926 (100%)** | **0** | **0** |
| marked-katex-extension | 690/926 (74.5%) | 53 | 372 |

典型失败输出（现成方案产生）：

```
KaTeX parse error: Can't use function '$' in math mode
  at position 8: 3\sqrt3$；(2) 证明见下；(3) $
```

原文是 `(1) $3\sqrt3$；(2) 证明见下；(3) $3\sqrt3$。` —— 两个公式被合并成了一个。

## 安装

```bash
npm install katex-safe-markdown marked katex
```

`marked` 与 `katex` 是 peer dependency，本库不锁定版本，也不依赖任何特定解析器。

## 用法

### 一步到位

```js
import { marked } from 'marked';
import katex from 'katex';
import { katexSafeMarkdown } from 'katex-safe-markdown';

const html = katexSafeMarkdown('求 $f_{\\max}$ 的最大值', { marked, katex });
```

### 只要公式清单（做统计、做校验）

```js
import { listMath } from 'katex-safe-markdown';

listMath('当 $x>0$ 时 $$y=x^2$$');
// [ { tex: 'x>0', display: false }, { tex: 'y=x^2', display: true } ]
```

`blocks` 始终按**原文出现顺序**返回。

### 分两步（需要自定义解析流程时）

```js
import { extractMath, restoreMath } from 'katex-safe-markdown';

const { text, blocks } = extractMath(source);   // 不依赖任何解析器
const html = myRenderer(text);                  // 你自己决定怎么解析
const final = restoreMath(html, blocks, katex); // 占位符换回 KaTeX 结果
```

### 浏览器 / CDN

```html
<script type="module">
  import { marked } from 'https://esm.sh/marked@12';
  import katex from 'https://esm.sh/katex@0.16.11';
  import { katexSafeMarkdown } from 'https://esm.sh/katex-safe-markdown';
  document.body.innerHTML = katexSafeMarkdown(md, { marked, katex });
</script>
```

## 支持的定界符

| 写法 | 模式 |
| --- | --- |
| `$...$` | 行内 |
| `$$...$$` | 块级（支持跨行） |
| `\(...\)` | 行内 |
| `\[...\]` | 块级（支持跨行） |

## 行内 `$` 的判定规则

扫描器逐字符判定，规则对齐 GitHub 与 KaTeX 约定，因此**不会**误吞正文：

| 情形 | 处理 |
| --- | --- |
| 起始 `$` 后紧跟空白 | 视为普通字符 |
| 结束 `$` 前是空白 | 视为普通字符 |
| 内容跨行 | 不配对，保留原样 |
| `\$` | 转义，不作定界符 |
| 落单的 `$` | 原样保留，**不会**抢走后面真公式的开头 `$` |
| `售价 $5 与 $10` | 0 个公式（靠空格规则识别，不用数字黑名单） |
| `$1$`、`$5$`、`$3,2$` | 正常抽取为公式 |

最后一行是刻意的设计：早期版本用「纯数字即金额」的黑名单，结果把 `$1$`、`$3,2$` 这类合法数学式误杀了 14 处，现已移除。

## 选项

```js
extractMath(src, {
  dollar: true,      // 处理 $ 与 $$
  brackets: true,    // 处理 \( \) 与 \[ \]
  protectCode: true, // 跳过 ``` 围栏与 `行内代码`
  cjkGuard: true,    // 行内内容含中日韩文字且不含 \ 命令时判为误配，不抽取
});
```

`cjkGuard` 只作用于行内公式；`$\text{某系数}$` 这类含 LaTeX 命令的正常抽取。

渲染失败兜底：

```js
katexSafeMarkdown(src, {
  marked, katex,
  options: { onError: (err, block) => `<code>${block.tex}</code>` },
});
```

## 测试

```bash
npm test
```

18 个用例，覆盖下标保护、相邻公式、跨行块级、代码保护、金额、转义、未闭合 `$`、表格内公式、无 KaTeX 降级、解析失败兜底。

## 与同类库的取舍

如果你写的是**英文为主、`$` 稀疏**的文档，`marked-katex-extension` 完全够用，生态也更成熟。

本库针对的是**中文数学/物理文档**这一类 `$` 高密度场景 —— 那里正则配对会真的丢公式。判断标准很简单：渲染后如果正文里还留着 `$`，你就需要它。

## License

MIT
